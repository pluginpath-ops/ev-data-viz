/**
 * A range test's pace: average speed driven and drive time.
 *
 * Sources give one, the other, or both. The curator leaves one blank to say
 * which to trust; the other is computed from it and the distance. When both
 * are filled, the entered average speed wins over the one computed from time
 * and distance.
 */

const pos = (v) => {
    if (v === '' || v == null) return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
};

/** Average speed (mph) from distance (mi) and drive time (min), or null. */
export function speedFromTime(distanceMiles, driveTimeMin) {
    const d = pos(distanceMiles), t = pos(driveTimeMin);
    return d && t ? d / (t / 60) : null;
}

/** Drive time (min) from distance (mi) and average speed (mph), or null. */
export function timeFromSpeed(distanceMiles, avgSpeedMph) {
    const d = pos(distanceMiles), s = pos(avgSpeedMph);
    return d && s ? (d / s) * 60 : null;
}

/** The average speed to use: entered, else computed from time + distance. */
export function effectiveAvgSpeed(run) {
    const entered = pos(run?.avg_speed_mph);
    if (entered) return { value: entered, computed: false };
    const c = speedFromTime(run?.distance_miles, run?.drive_time_min);
    return c ? { value: c, computed: true } : null;
}

/** The drive time to use: entered, else computed from avg speed + distance. */
export function effectiveDriveTime(run) {
    const entered = pos(run?.drive_time_min);
    if (entered) return { value: entered, computed: false };
    const c = timeFromSpeed(run?.distance_miles, run?.avg_speed_mph);
    return c ? { value: c, computed: true } : null;
}

/** 95 → "1 h 35 min"; 42 → "42 min". */
export function fmtMinutes(min) {
    const m = Math.round(min);
    return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}
