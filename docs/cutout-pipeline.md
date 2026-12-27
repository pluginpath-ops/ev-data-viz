# Cutout pipeline

Removes the background from a vehicle's front, side or rear view so it can go on as a **size photo**
(the Size chart takes a PNG with transparency as is; see [size-photos-plan.md](size-photos-plan.md)).
Built and chosen 2026-11-22 from a comparison on TELO MT1, Slate Truck, BMW i3 and Tesla Model 3 images.

Code: [scripts/cutout/](../scripts/cutout/). macOS only (it uses Apple Vision). Nothing here ships in the app.

## Use

Automatic. Saving a `*-front`, `*-profile`, `*-rear`, `*-side` or `*-back` image into
`LocalDev/curation/photos/` that has no alpha channel cuts it out:

- The cutout is written as `<name>.png`, full size, in place.
- The original moves to `photos/originals/` (never deleted), so the cutout can be redone.
- Images that already have a cutting alpha channel are left alone.

Two triggers: a Claude Code `PostToolUse` hook (`scripts/cutout/hook.sh`, in the personal
`.claude/settings.local.json`) runs it after any Bash command that touches the photos folder; and
`scripts/cutout/cutout.sh scan` runs it by hand, for files saved any other way. `cutout.sh one IMAGE`
cuts out a single file anywhere. The first run builds `LocalDev/.cutout-venv` (about 15 s) and installs
[requirements.txt](../scripts/cutout/requirements.txt) from PyPI. The hook setting is not committed; each
machine adds its own.

## What it does

1. **Mask.** Apple Vision's foreground mask, the engine behind Preview's Remove Background.
2. **Alpha** is that mask snapped to the image's own edges (guided filter), smoothed, re-thresholded
   and anti-aliased: a smooth, ~1 px edge.
3. **Edge colors only.** In a 2-3 px edge zone the backdrop is un-mixed from the edge pixels using colors read from
   just outside and just inside (grown ring by ring, so nothing blurs). This removes the pale outline that
   would otherwise show on dark parts. It never changes alpha.

**The rule:** alpha must not come from a color key. Keying is trustworthy only where body and backdrop
differ a lot in color, and the edges that matter most (dark tire on dark floor, pale roof rail on a pale wall,
tread lugs) are where they do not.

## Alternatives tried

Seven images, 1.1-3.8 kpx, compared at the places where the methods disagree most, on dark and light
backdrops, plus edge-noise metrics (contour roughness, stray specks).

| Approach | Result |
|---|---|
| Raw Vision mask | 4-8 px soft edge with a backdrop-colored halo |
| Geometric alpha only | Smoothest, fewest specks; faint pale outline on dark parts. **Chosen, plus edge colors** |
| Keyed alpha, thin edge zone (first version) | Clean on high-contrast edges; stippled alpha, specks and ragged edges on soft or low-contrast ones |
| Wider key zone (6 px) | Fixed one roof; blotchy garbage at tire/floor boundaries, haze, worst on every image. Rejected |
| Adaptive zone (widen where color says "object") | Did not fix the roof; star artefacts at tires. Rejected |
| Color (RGB) guided filter | Same edge metrics as the gray guide on all seven; slower. Not adopted |
| Blur-filled edge colors, mixed with the raw alpha | Smeared dark trim into paint. Rejected |
| Hard vector silhouette (trace, smooth, supersample) | Crisp on clean edges, but drops thin or semi-transparent structure and stair-steps soft edges. "Great until it doesn't" (owner). Kept out |
| Vector where it agrees with the key, key elsewhere | Scalloped outlines. Rejected |

The scripts for these are kept in the owner's `LocalDev/obsolete/cutout-experiments-2026-11-22/`, not in the repo.

## Limits

- **Contact shadows** are kept when they touch dark tires or the underbody: Vision treats them as part of the
  vehicle (a high three-quarter Model 3 photo keeps a wedge by the rear wheel; the Slate front and rear keep
  the dark area under the bumper). Nothing tried separates them.
- **Contour misplaced by more than a few px** where light paint meets a light backdrop (a roof rail): the edge
  cleanup hides it better than before, but cannot fix it. Look at roofs and the tops of light vehicles.
- **Fine edge texture** (tread lugs) is smoothed off.
- Glass stays opaque, with whatever is visible through it.

Ideas not tried: a color-aware repair of the mask itself; a shadow rule (shadow is the backdrop darkened,
same hue and texture); a hand touch-up step for the last stretches.

## Checking a result

View the cutout on a flat magenta or a checkerboard, not the page background, at the edges that matter: the
bottom of both tires, the underbody, mirrors, the top edge. A wrong cutout is easy to miss on white.
