-- ─────────────────────────────────────────────────────────────────────────────
-- 104: average speed, drive time and efficiency on runs.
--
-- speed_mph is the SET speed: what the cruise control was held at. No test
-- holds it exactly (traffic, turnarounds, grades), so a range test also records
-- what was actually driven:
--
--   avg_speed_mph   the average over the drive (distance / moving time)
--   drive_time_min  how long the drive took
--
-- efficiency_mi_kwh  the efficiency as the source stated it (stored in mi/kWh).
--                  Energy is saved too, computed from it when the source gave
--                  none; the card's efficiency still derives from energy ÷ distance.
--
-- Held for now, shown with the conditions. A later change can use the gap
-- between set and average speed as a correction or a confidence factor.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE runs ADD COLUMN IF NOT EXISTS avg_speed_mph  numeric;
ALTER TABLE runs ADD COLUMN IF NOT EXISTS drive_time_min numeric;
ALTER TABLE runs ADD COLUMN IF NOT EXISTS efficiency_mi_kwh numeric;

COMMENT ON COLUMN runs.speed_mph IS
    'Set speed (mph): what the car was held at. See avg_speed_mph for what was driven.';
COMMENT ON COLUMN runs.avg_speed_mph IS
    'Average speed actually driven (mph). Differs from the set speed (speed_mph) by traffic, turnarounds, grades.';
COMMENT ON COLUMN runs.drive_time_min IS
    'Drive time (minutes).';
COMMENT ON COLUMN runs.efficiency_mi_kwh IS
    'Efficiency as the source stated it (mi/kWh). energy_kwh is filled from it and distance when the source gave no energy.';
