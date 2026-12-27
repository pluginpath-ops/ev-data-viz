/**
 * The reader's correction setting: one for the whole site.
 *
 * What to correct for (the mode, a CORRECTION_MODES key) and what to correct
 * TO (speed, temperature, altitude and accessory load, in calm air on a dry road). Every chart that re-prices a
 * range test and the vehicle table's composite range read this one setting, so
 * a reader who sets 65 mph at 1,000 ft sees every corrected figure on that
 * basis, and a shared link carries it.
 *
 * It lives in App's chartConfig, beside the color settings, so it rides the
 * pop-out sync; it is written to the URL in one place (App) under `corr`,
 * `c_spd`, `c_tmp`, `c_alt` and `c_acc`, each only when it differs from the
 * default.
 *
 * The target defaults to the site's standard conditions (constants/epa.js,
 * an Admin knob), so an untouched setting is what every corrected figure used
 * before the reader could set it.
 *
 * The mode defaults to CORRECTED, for everything the model can (owner's call,
 * 2026-10-21). It used to default to none, on the argument that correcting
 * should be a deliberate act; but uncorrected, two tests read differently for
 * reasons that have nothing to do with the cars, and a reader who never opens
 * the control was comparing days, not vehicles. Turning it off is now the
 * deliberate act, and a link that turned it off says `corr=none`.
 *
 * Not conditionCorrection's DEFAULT_CORRECTION_MODE, which stays none: that is
 * what correctionFactor does when a caller names no mode, and a function that
 * silently corrected would be the opposite of its rule.
 *
 * The accessory load is `accessoryW`, and `null` means AUTO: the load the
 * temperature implies (accessoryLoad.js effectiveAccessoryW). The auto value is
 * never stored — only what the reader set — so moving the temperature slider
 * keeps moving the load until they take it over, and `c_acc` is written only
 * then.
 *
 * Temperature is corrected for air density and for the heating or cooling a
 * test is assumed to have used. Neither is a measurement, so a figure corrected
 * to or from an extreme is a rough one, and roughest below freezing; the sliders
 * reach 0–100°F and 8,000 ft all the same, because the reader is entitled to ask
 * and the controls say what the answer is worth.
 *
 * Pure module — no React.
 */
import { STANDARD_CONDITIONS } from '../constants/epa';
import { CORRECTION_MODES, correctionCaveats } from './conditionCorrection';
import { convValue } from './unitConversions';

/** Each target's slider, in mph, °F, ft and W whatever the reader's units. */
export const CORRECTION_TARGET_RANGES = {
    speedMph:     { min: 45,  max: 90,   step: 5 },
    temperatureF: { min: 0,   max: 100,  step: 5 },
    altitudeFt:   { min: 0,   max: 8000, step: 250 },
    accessoryW:   { min: 250, max: 5000, step: 50 },
};

/** The standard conditions, with the accessory load on auto. */
export const DEFAULT_CORRECTION_TARGET = { ...STANDARD_CONDITIONS, accessoryW: null };

/** The mode an untouched page corrects for: everything the model can. */
export const DEFAULT_READER_MODE = 'aero_wind';

const PARAMS = { speedMph: 'c_spd', temperatureF: 'c_tmp', altitudeFt: 'c_alt', accessoryW: 'c_acc' };

/**
 * A target held to its sliders, missing or unreadable values defaulted — for
 * the accessory load that is auto (`null`), so `c_acc=auto` and `c_acc=abc` are
 * auto. Held to the step too, so a hand-edited link cannot ask for 67.3 mph.
 * The default itself is not clamped: an Admin who publishes a standard outside
 * a slider still gets it on an untouched page.
 */
export function normalizeCorrectionTarget(target = DEFAULT_CORRECTION_TARGET) {
    return Object.fromEntries(Object.entries(CORRECTION_TARGET_RANGES).map(([key, { min, max, step }]) => {
        const raw = target?.[key];
        const n = Number(raw);
        if (raw == null || raw === '' || !Number.isFinite(n) || n === DEFAULT_CORRECTION_TARGET[key]) {
            return [key, DEFAULT_CORRECTION_TARGET[key]];
        }
        return [key, Math.min(max, Math.max(min, Math.round(n / step) * step))];
    }));
}

const normalizeMode = (mode) => (CORRECTION_MODES.some(m => m.key === mode) ? mode : DEFAULT_READER_MODE);

/** Whether the target differs from the standard conditions, for a control's "reset". */
export const targetDiffers = (target) => {
    const t = normalizeCorrectionTarget(target);
    return Object.keys(PARAMS).some(k => t[k] !== DEFAULT_CORRECTION_TARGET[k]);
};

/** The setting as query parameters: only what differs from the default. */
export function encodeCorrection({ mode, target } = {}) {
    const out = [];
    const m = normalizeMode(mode);
    if (m !== DEFAULT_READER_MODE) out.push(['corr', m]);
    const t = normalizeCorrectionTarget(target);
    for (const [key, param] of Object.entries(PARAMS)) {
        if (t[key] !== DEFAULT_CORRECTION_TARGET[key]) out.push([param, String(t[key])]);
    }
    return out;
}

// Rounds to a whole number, never -0: Math.round(-0.3) is -0, which prints "-0"
// (a test a few inches below sea level read "−0→0 ft").
const whole = (x) => Math.round(x) + 0;

// The target is held in mph, °F and ft, and shown in the reader's units.
export const speedText = (mph, units) => `${whole(convValue(mph, 'speed', units))} ${units === 'metric' ? 'km/h' : 'mph'}`;
export const tempText = (f, units) => (units === 'metric' ? `${whole((f - 32) * 5 / 9)}°C` : `${f}°F`);
export const altitudeText = (ft, units) => `${whole(convValue(ft, 'feet', units)).toLocaleString('en-US')} ${units === 'metric' ? 'm' : 'ft'}`;
export const accessoryText = (w) => `${Math.round(w).toLocaleString('en-US')} W`;

/** "+3.1%", "-6.0%", and "0%" for anything that rounds to nothing. */
export const signedPct = (pct) => (Math.abs(pct) < 0.05 ? '0%' : `${pct > 0 ? '+' : '-'}${Math.abs(pct).toFixed(1)}%`);

const BOX_SHORT = { speed: 'speed', altitude: 'alt.', temperature: 'temp', wind: 'wind', rain: 'rain' };
// The rain row's full label: "rain light 60% of drive", "wet road".
const RAIN_BOX = { wet_road: 'wet road', light: 'rain light', heavy: 'rain heavy' };

/**
 * The Correction box a range bar draws, as text, in two widths (the chart
 * picks the widest that fits the bar): `full` names each condition from→to
 * ("51→70°F  +3.1%"), `compact` only which one ("temp  +3.1%"). `net` is the
 * whole correction, also drawn alone when the bar is too narrow for either.
 * Each row is that condition on its own — see correctionBreakdown.
 * An assumed (not recorded) starting value is marked "~". `tested` — the
 * figure as measured, "342 mi" — leads the rows when given, so the corrected
 * figure always has its uncorrected one beside it.
 *
 * @param {{ factor: number, rows: Array }} breakdown  correctionBreakdown's result
 */
export function correctionBoxText({ factor, rows }, units = 'imperial', tested = null) {
    const metric = units === 'metric';
    const speed = mph => whole(convValue(mph, 'speed', units));
    const temp  = f => whole(metric ? (f - 32) * 5 / 9 : f);
    const alt   = ft => whole(convValue(ft, 'feet', units)).toLocaleString('en-US');
    const fullLabel = (r) => {
        const mark = r.assumed ? '~' : '';
        switch (r.axis) {
            case 'speed':       return `${mark}${speed(r.from)}→${speed(r.to)} ${metric ? 'km/h' : 'mph'}`;
            case 'altitude':    return `${mark}${alt(r.from)}→${alt(r.to)} ${metric ? 'm' : 'ft'}`;
            case 'temperature': return `${mark}${temp(r.from)}→${temp(r.to)}${metric ? '°C' : '°F'}`;
            case 'rain':        return `${RAIN_BOX[r.rain] ?? 'rain'}${r.sharePct != null && r.sharePct < 100 ? ` ${Math.round(r.sharePct)}% of drive` : ''}`;
            default:            return `wind ${mark}${speed(r.from)}→${speed(r.to)}`;
        }
    };
    const lead = tested ? [{ label: 'Tested', pct: tested }] : [];
    return {
        net: signedPct((factor - 1) * 100),
        full:    { total: 'Correction', rows: [...lead, ...rows.map(r => ({ axis: r.axis, dirDeg: r.dirDeg, label: fullLabel(r), pct: signedPct(r.pct) }))] },
        compact: { total: 'Corr.',      rows: [...lead, ...rows.map(r => ({ label: `${r.assumed ? '~' : ''}${BOX_SHORT[r.axis]}`, pct: signedPct(r.pct) }))] },
    };
}

/**
 * The bar's Correction box as tooltip lines — the same figures, in words, plus
 * what the box has no room for: the wind's direction, that the rows are each on
 * their own, and what the correction could not do. The tested conditions are the
 * rows' left-hand sides, so the tooltip does not list them a second time.
 */
export function correctionTooltipLines(correction, tested = null, units = 'imperial') {
    const box = correctionBoxText(correction.breakdown, units);
    return [
        tested ? `Tested: ${tested}` : null,
        ...box.full.rows.map(r => `  ${r.label}${r.axis === 'wind' && r.dirDeg != null ? ` @ ${r.dirDeg}°` : ''}: ${r.pct}`),
        `Correction: ${box.net}`,
        'Each condition on its own; they need not add up to the net',
        ...correctionCaveats(correction),
    ].filter(Boolean);
}

/**
 * "70 mph · 70°F · 0 ft" — the target as a summary or an exported caption
 * states it. The accessory load is named only when the reader set it: on auto
 * it follows the temperature, which the text already gives.
 */
export function correctionTargetText(target, units = 'imperial') {
    const t = normalizeCorrectionTarget(target);
    const parts = [speedText(t.speedMph, units), tempText(t.temperatureF, units), altitudeText(t.altitudeFt, units)];
    if (t.accessoryW != null) parts.push(accessoryText(t.accessoryW));
    return parts.join(' · ');
}

/**
 * The correction as a chart's caption states it: "no correction", or what was
 * corrected and to what, so an exported image never passes a corrected figure
 * off as measured, nor hides the conditions it was moved to.
 */
export function correctionCaption(mode, target, units = 'imperial') {
    if (!mode || mode === 'none') return 'no correction';
    const label = CORRECTION_MODES.find(m => m.key === mode)?.label ?? mode;
    return `corrected for ${label.replace(/ \(aero\)$/, '').toLowerCase()} to ${correctionTargetText(target, units)}`;
}

/**
 * The correction in a few words, for a collapsed sidebar section: closing the
 * section must never hide that the figures have been moved.
 */
export function correctionSummary(mode, target, units = 'imperial') {
    if (!mode || mode === 'none') return 'no correction';
    return `to ${correctionTargetText(target, units)}`;
}

/** The reverse. Total: anything unreadable is the default. */
export function decodeCorrection(search) {
    const p = new URLSearchParams(search ?? '');
    return {
        mode: normalizeMode(p.get('corr')),
        target: normalizeCorrectionTarget(Object.fromEntries(
            Object.entries(PARAMS).map(([key, param]) => [key, p.get(param)]),
        )),
    };
}
