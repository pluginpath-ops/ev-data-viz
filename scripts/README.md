# scripts/

## `localdb.sh` — a local mirror for testing migrations and permissions

A throwaway Postgres restored from a production dump, with a stubbed auth layer,
so two things can be tested without touching the live database:

1. **Migrations**, before they are pasted into the Supabase SQL editor.
2. **Role-gated behavior** — RLS policies, and anything that depends on being
   an admin or contributor.

The second is the one that has been missing. The browser preview is signed out,
so every contributor- and admin-gated path has been unverifiable locally; here a
session picks its own identity and the *real* policies decide.

### Why it earns its keep

Migration 057 was run against a local cluster before production and four defects
came out of it:

- A contributor calling `merge_manufacturers` would have repointed every vehicle
  and then silently failed to delete the source brand — RLS filters `UPDATE` and
  `DELETE` without raising, so a half-applied merge would have looked like a
  success.
- Brands with no vehicles returned no usage row at all, so the admin panel could
  not tell "none" from "could not find out" — and the Delete button keyed off it.
- `DISTINCT ON` without a matching `ORDER BY` seeded an arbitrary casing.
- `CREATE POLICY` has no `IF NOT EXISTS`, so a **second** application aborted.
  That one is invisible on the first run and could not have been found by
  reading the file.

### Prerequisites

`postgresql@18` (Homebrew). No Docker — deliberately, matching
`LocalDev/backup-and-apply.md`.

A dump in `LocalDev/`, produced by `./LocalDev/backup-evbench.command`. Those are
public-schema only: no `auth` schema, so no emails and no session tokens. That
is also why this script has to supply the auth stub itself.

### Use

```bash
scripts/localdb.sh up                 # create, restore the newest dump, seed
scripts/localdb.sh migrate 057        # apply migration(s) by number or path
scripts/localdb.sh psql --as admin    # a shell as admin/contributor/user/anon
scripts/localdb.sh status
scripts/localdb.sh down
scripts/localdb.sh reset              # destroy and rebuild from the dump
```

Three seeded users, one per role, with fixed UUIDs:

| Role | UUID |
|---|---|
| `admin` | `00000000-0000-4000-a000-000000000001` |
| `contributor` | `00000000-0000-4000-a000-000000000002` |
| `user` (signed-in viewer) | `00000000-0000-4000-a000-000000000003` |

Inside a session, switch identity with `SET test.user_id = '…';` or `RESET
test.user_id;` for anonymous.

### Serving it to the app — the standard for database and privileged work

Anything that changes the database (a migration, a backfill, a new write path)
or needs a privileged role (admin or contributor UI) is tested this way before
it reaches production:

```bash
scripts/localdb.sh up                          # the newest complete backup
scripts/localdb.sh migrate 081 082             # the migrations under test
scripts/localdb.sh serve                       # PostgREST + local sign-in + .env.local
scripts/localdb.sh env ../path/to/worktree     # point another checkout's app at it
```

`serve` starts PostgREST on `127.0.0.1:3999` and, in front of it on
`localhost:3998`, a small stand-in for Supabase
([localdb-auth-proxy.mjs](localdb-auth-proxy.mjs)): `/rest/v1` goes to
PostgREST, and `/auth/v1` fakes Supabase Auth's OAuth flow with a local page
offering the three seeded users. It then writes `.env.local` (git-ignored) so
`npm run dev` and the browser preview read the local database. Sign in from the
account menu as usual — GitHub or Google opens the local page instead; pick
**Local admin**, **Local contributor** or **Local viewer**. No real account and
no password is involved.

The tokens are HS256 JWTs signed with a local-only secret. PostgREST verifies
them and `auth.uid()` reads their `sub`, so — as everywhere in this tool — only
the identity is stubbed and the real RLS policies decide.

**Leave it running.** The owner's standing preference is that the cluster,
`serve` and `.env.local` stay up between sessions unless they say otherwise.
`scripts/localdb.sh unserve` stops serving and removes `.env.local`; restart the
dev server afterwards so it points back at production.

Requires `brew install postgrest` (16.x) and Node.

### How the fidelity works, and where it stops

**`auth.uid()` is stubbed. Authorization is not.** `public.current_user_role()`
arrives from the dump exactly as migration 001 defines it, and every RLS policy
that calls it is the real one. A test therefore exercises the actual
authorization logic and only lies about who is asking.

Two settings make that work, and both are required:

- `test.user_id` — who the policies think you are.
- `role` — who Postgres thinks you are. Without it the connection is `postgres`,
  a **superuser**, and superusers bypass RLS entirely: every policy silently
  passes, a denied write appears to succeed, and the tool would report that a
  permission check passed when it never ran.

Signed-in roles map to `authenticated` and anonymous to `anon`, mirroring
Supabase, where the app-level role lives in `profiles` and Postgres only
distinguishes signed-in from not.

**Not covered:** GoTrue itself — its login, refresh and session handling are
Supabase's code, not ours. `serve` replaces it with a stand-in that issues the
same kind of token, so everything from the token onward (PostgREST, `auth.uid()`,
RLS) is the real path. The
`auth.users` stub carries only the columns something in `public` actually reads.

### Notes

- The cluster lives in `$TMPDIR/evbench-localdb`, never in the repo. Override
  with `EVBENCH_PGDATA`.
- It listens on a unix socket only — a database holding a copy of production has
  no business accepting TCP.
- `reset` is cheap. Treat the local database as disposable and never as a second
  source of truth; rebuild it from a fresh dump rather than fixing it in place.
- Re-dump when you are about to write a migration, and after a significant
  import. There is no continuous replication and there should not be: that would
  need a standing production credential and would sync the personal data the
  backup script deliberately excludes.

## `correctionCheck.js` — the correction against a vehicle's own tests (#475)

A report, not a page: how well the condition correction predicts a vehicle's
own range tests. Every pair of a vehicle's usable tests is corrected, one to
the other's conditions, three ways (uncorrected, the site's aero fraction, and
the vehicle's EPA road-load curve as a candidate), and the miss is reported
with how many vehicles and tests stand behind every figure.

```bash
npm run correction-check                         # production (public key, listed tests), published constants
npm run correction-check -- --mirror             # the local mirror as admin: unlisted tests too
npm run correction-check -- --defaults           # the repo's defaults instead of the published constants
npm run correction-check -- --set AERO_FRACTION=0.62 --set ACCESSORY_COOL_W_AT_95F=800
npm run correction-check -- --fit                # plus a fit of the constants, scored on held-out vehicles
```

The report lands in `LocalDev/correction-check/` of the main checkout; a second
run on one day is numbered, never written over the first. It bundles the site's
own modules with esbuild and calls `correctionFactor` itself, so it cannot
disagree with the charts. Constants resolve when those modules load, so `--set`
is a fresh run, not a slider. The fit suggests; nothing it finds is written
anywhere.

## `fetchEpaCsi.py` — pull EPA Certificate Summary Information PDFs

```
python3 scripts/fetchEpaCsi.py 2021 2022
```

Downloads the CSI PDFs the importer reads (Admin → EPA → Import lab PDF) for the
given model years, into `LocalDev/epa-csi/<year>/<docid>_<testgroup>.pdf`, and
appends to `LocalDev/epa-csi/manifest.txt`. Standard library only.

It replays the search at <https://dis.epa.gov/otaqpub/publist1.jsp> — document
type *Certificate Summary Information*, keyword `not listed liter engine`, which
is how EVs are found — and pages through every result, so it is not held to the
site's 100-per-page limit. It keeps electric vehicles **including** heavy-duty
and commercial ones, drops gas and diesel (Bin above 0) and fuel cells, and keeps
only the **latest filing** per (year, test group, vehicle list), since EPA
re-files the same certificate as it revises it. Re-running skips files already
downloaded.

Known-bad documents live in the script's `EXCLUDE` table (a 2022 docid EPA serves
as an HTML error page, and the Honda Clarity Fuel Cell, whose abstract does not
say "fuel cell"). Every download is checked for a `%PDF` marker, and one that is
not is deleted and reported so it can be added there.

The PDFs are EPA's and are not committed; `LocalDev/` is git-ignored.

## `cutout/` — background removal for size photos

Cuts the background off front / side / rear vehicle photos (macOS, Apple Vision). Automatic for new files in
`LocalDev/curation/photos/` via a hook; `cutout/cutout.sh scan` by hand. See [docs/cutout-pipeline.md](../docs/cutout-pipeline.md).
