-- ─────────────────────────────────────────────────────────────────────────────
-- 105: rain on range tests.
--
--   rain            'none' | 'light' | 'heavy'; NULL = not recorded (taken as dry)
--   rain_share_pct  the share of the drive that was wet; NULL = all of it
--
-- Rain costs range (anecdotally 2–5% light, 5–10% heavy). Recorded here; held
-- for now, shown with the conditions. A later change can correct for it.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE runs ADD COLUMN IF NOT EXISTS rain text;
ALTER TABLE runs ADD COLUMN IF NOT EXISTS rain_share_pct numeric;

DO $$ BEGIN
    ALTER TABLE runs ADD CONSTRAINT runs_rain_check CHECK (rain IS NULL OR rain IN ('none', 'light', 'heavy'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE runs ADD CONSTRAINT runs_rain_share_check CHECK (rain_share_pct IS NULL OR (rain_share_pct >= 0 AND rain_share_pct <= 100));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMENT ON COLUMN runs.rain IS
    'Rain during the test: none, light or heavy. NULL = not recorded (taken as dry).';
COMMENT ON COLUMN runs.rain_share_pct IS
    'Share of the drive that was wet (0–100). NULL = all of it, when rain is light or heavy.';
