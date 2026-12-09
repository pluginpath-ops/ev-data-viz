import { MI_TO_KM } from '../constants/units';

/**
 * Efficiency as a source states it, and the energy it implies.
 *
 * Stored in one unit, mi/kWh; entered in whichever a source uses. Like a
 * test's pace (runPace.js), a curator may give the energy, the efficiency, or
 * both: energy entered is used as is; with only an efficiency, the energy is
 * computed from it and the distance.
 */

export const EFFICIENCY_UNITS = [
    { key: 'mi_kwh',    label: 'mi/kWh',    system: 'imperial' },
    { key: 'wh_mi',     label: 'Wh/mi',     system: 'imperial' },
    { key: 'km_kwh',    label: 'km/kWh',    system: 'metric' },
    { key: 'wh_km',     label: 'Wh/km',     system: 'metric' },
    { key: 'kwh_100km', label: 'kWh/100 km', system: 'metric' },
];

/** The unit a system opens on. */
export const defaultEfficiencyUnit = (system) => (system === 'metric' ? 'wh_km' : 'mi_kwh');

const pos = (v) => {
    if (v === '' || v == null) return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
};

/** An efficiency in `unit` → mi/kWh, or null. */
export function toMiPerKwh(value, unit) {
    const x = pos(value);
    if (!x) return null;
    switch (unit) {
        case 'wh_mi':     return 1000 / x;
        case 'km_kwh':    return x / MI_TO_KM;
        case 'wh_km':     return 1000 / (x * MI_TO_KM);
        case 'kwh_100km': return 100 / (x * MI_TO_KM);
        default:          return x;
    }
}

/** mi/kWh → an efficiency in `unit`, or null. */
export function fromMiPerKwh(miPerKwh, unit) {
    const m = pos(miPerKwh);
    if (!m) return null;
    switch (unit) {
        case 'wh_mi':     return 1000 / m;
        case 'km_kwh':    return m * MI_TO_KM;
        case 'wh_km':     return 1000 / (m * MI_TO_KM);
        case 'kwh_100km': return 100 / (m * MI_TO_KM);
        default:          return m;
    }
}

/** Energy (kWh) from distance (mi) and efficiency (mi/kWh), or null. */
export function energyFromEfficiency(distanceMiles, miPerKwh) {
    const d = pos(distanceMiles), e = pos(miPerKwh);
    return d && e ? d / e : null;
}

/** Efficiency (mi/kWh) from distance (mi) and energy (kWh), or null. */
export function efficiencyFromEnergy(distanceMiles, energyKwh) {
    const d = pos(distanceMiles), e = pos(energyKwh);
    return d && e ? d / e : null;
}

/**
 * The energy (kWh) to save for a run form: what was entered, else what the
 * stated efficiency and the distance imply (to 0.01 kWh), else null.
 * @param {{energyKwh?: *, distanceMiles?: *, efficiencyMiKwh?: *}} f
 */
export function energyToSave(f) {
    const entered = pos(f?.energyKwh);
    if (entered) return entered;
    const computed = energyFromEfficiency(f?.distanceMiles, f?.efficiencyMiKwh);
    return computed ? Math.round(computed * 100) / 100 : null;
}
