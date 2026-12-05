import { fmtSpeed, fmtTemp, fmtDistance } from './unitConversions';

/**
 * Builds the afterLabel lines array for Chart.js tooltips.
 * Sections: Run specifics → Chart specifics (caller-provided).
 * Returns a flat array of strings; empty strings act as spacers.
 *
 * @param {object|null} run  - Run object with optional: source, speed_mph, temperature_f, avg_wind_speed_mph, wind_direction_deg
 * @param {string[]} chartLines - Additional lines for the chart-specifics section.
 * @param {string} units - 'imperial' | 'metric'
 * @param {{source?: boolean, omit?: string[]}} [opts] - `omit` leaves out conditions ('speed', 'temperature', 'wind')
 *        that the chart's own lines already give, as a corrected figure's Correction rows do.
 *        `source: false` leaves the "Source:" line out, for the
 *        readout (#455), which shows the source as a link instead.
 */
export function runTooltipLines(run, chartLines = [], units = 'imperial', { source = true, omit = [] } = {}) {
    const lines = [];

    // ── Run specifics ──────────────────────────────────────────────────────────
    const runSection = [];
    if (source && run?.source)      runSection.push(`Source: ${run.source}`);
    if (run?.speed_mph     != null && !omit.includes('speed')) runSection.push(`Speed: ${fmtSpeed(run.speed_mph, units)}`);
    if (run?.temperature_f != null && !omit.includes('temperature')) runSection.push(`Temp: ${fmtTemp(run.temperature_f, units)}`);
    if (run?.avg_wind_speed_mph != null && !omit.includes('wind')) {
        const dir = run.wind_direction_deg != null ? ` @ ${run.wind_direction_deg}°` : '';
        runSection.push(`Wind: ${fmtSpeed(run.avg_wind_speed_mph, units)}${dir}`);
    }
    if (runSection.length) lines.push(...runSection);

    // ── Chart specifics ────────────────────────────────────────────────────────
    if (chartLines.length) {
        if (lines.length) lines.push('');
        lines.push(...chartLines);
    }

    return lines;
}
