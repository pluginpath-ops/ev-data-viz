import { MI_TO_KM, FT_TO_M } from '../constants/units';

/**
 * Entry units for the run form. The form holds imperial (mi, mph, °F, ft); a
 * curator may type in metric. Each kind converts stored → shown and back.
 */
const K = MI_TO_KM;
export const ENTRY_KINDS = {
    distance: {
        imperial: { unit: 'miles', toShown: x => x,                toStored: x => x },
        metric:   { unit: 'km',    toShown: x => x * K,            toStored: x => x / K },
    },
    speed: {
        imperial: { unit: 'mph',   toShown: x => x,                toStored: x => x },
        metric:   { unit: 'km/h',  toShown: x => x * K,            toStored: x => x / K },
    },
    temperature: {
        imperial: { unit: '°F',    toShown: x => x,                toStored: x => x },
        metric:   { unit: '°C',    toShown: x => (x - 32) * 5 / 9, toStored: x => x * 9 / 5 + 32 },
    },
    length: {
        imperial: { unit: 'ft',    toShown: x => x,                toStored: x => x },
        metric:   { unit: 'm',     toShown: x => x * FT_TO_M,      toStored: x => x / FT_TO_M },
    },
};

/** The system a form is being typed in: its own choice, else the site's. */
export const entrySystemOf = (form, units) => form?.entrySystem ?? units ?? 'imperial';
