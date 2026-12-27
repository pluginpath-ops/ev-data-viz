import { describe, it, expect } from 'vitest';
import {
    VEHICLE_COLUMNS, DEFAULT_VEHICLE_COLUMNS, vehicleColumnByKey, unitFor, needsPerformance,
    buildVehicleRows, formatVehicleCell, sortVehicleRows,
    vehicleBarMaxima, vehicleBarPercent, firstSortDir,
    encodeVehicleTableParams, decodeVehicleTableParams,
    vehicleTableStartSearch, vehicleTableMemory, PRESETS, vehiclePresetByKey, presetMatching,
    DEFAULT_ASSUMPTIONS, labeledColumn, needsAssumptions, assumptionsFor,
} from '../vehicleTable';
import { CHARGE_SUMMARY_VERSION } from '../chargeWindows';
import { VEHICLE_TABLE_PRESETS } from '../vehicleTablePresets';
import { ASSUMED_CHARGER_EFF, DC_FAST_LOSS, CHARGE_10_80_PER_20_80 } from '../../constants/epa';

const vehicle = (over = {}) => ({
    id: over.id ?? 1, name: 'R1S', make: 'Rivian', model: 'R1S', trim: 'Quad', year: 2025,
    specs: {}, tags: [], epa_mappings: [], ...over,
});

describe('columns', () => {
    it('has one column per key, and every default exists', () => {
        const keys = VEHICLE_COLUMNS.map(c => c.key);
        expect(new Set(keys).size).toBe(keys.length);
        for (const key of DEFAULT_VEHICLE_COLUMNS) expect(vehicleColumnByKey(key), key).toBeTruthy();
        expect(DEFAULT_VEHICLE_COLUMNS[0]).toBe('name');
    });

    it('draws bars only where a better direction is a fact', () => {
        expect(vehicleColumnByKey('powertrain.horsepower_hp').bar).toBe(true);
        expect(vehicleColumnByKey('powertrain.motors').bar).toBe(false);
        expect(vehicleColumnByKey('interior.sound_system_speakers').bar).toBe(false);
        expect(vehicleColumnByKey('tested.zero_to_60_rollout_sec')).toMatchObject({ bar: true, better: 'lower' });
    });

    it('states a column\'s unit on the column, shortens its name, and converts the unit by system', () => {
        expect(vehicleColumnByKey('charging.max_ac_kw')).toMatchObject({ label: 'Max AC charge', fullLabel: 'Max AC Charge Rate', unit: 'kW' });
        expect(vehicleColumnByKey('performance.elk_test_mph').fullLabel).toMatch(/Moose Test/);
        expect(unitFor(vehicleColumnByKey('dimensions.length_in'), 'imperial')).toBe('in');
        expect(unitFor(vehicleColumnByKey('dimensions.length_in'), 'metric')).toBe('mm');
    });

    it('knows which keys need performance results', () => {
        expect(needsPerformance(DEFAULT_VEHICLE_COLUMNS)).toBe(true);
        expect(needsPerformance(['name', 'powertrain.drive_type'])).toBe(false);
    });
});

describe('rows', () => {
    it('reads specs through inheritance', () => {
        const parent = vehicle({ id: 1, specs: { dimensions: { length_in: 200 }, interior: { seating: 7 } } });
        const child = vehicle({ id: 2, name: 'R1S Dual', spec_source_vehicle_id: 1, specs: { interior: { seating: 5 } } });
        const [, row] = buildVehicleRows([parent, child]);
        expect(row.values['dimensions.length_in']).toBe(200);
        expect(row.values['interior.seating']).toBe(5);
    });

    it('builds only the rows asked for (#500), the same rows the whole fleet gives', () => {
        const parent = vehicle({ id: 1, specs: { dimensions: { length_in: 200 } } });
        const child = vehicle({ id: 2, name: 'R1S Dual', spec_source_vehicle_id: 1 });
        const other = vehicle({ id: 3, name: 'Other' });
        const fleet = [parent, child, other];
        const whole = buildVehicleRows(fleet);
        // Another array of the same vehicles, in another order: matched by id.
        const some = buildVehicleRows(fleet, { only: [{ ...other }, { ...child }] });
        expect(some.map(r => r.id)).toEqual([3, 2]);
        expect(some[1]).toEqual(whole[1]);
        expect(some[0].index).toBe(2);
        // The fleet is still the lookup: the child reads its source's length.
        expect(some[1].values['dimensions.length_in']).toBe(200);
        expect(buildVehicleRows(fleet, { only: [vehicle({ id: 99 })] })).toEqual([]);
    });

    it('carries the resolved figures with their basis', () => {
        const [row] = buildVehicleRows([vehicle({
            socWindowKwh: 140, socWindowBasis: 'usable', epaRangeMi: 300, epaRangeBasis: 'expected',
            epaRange: { expectedSource: 'Manufacturer', cityMi: null, hwyMi: null },
        })]);
        expect(row.values['figures.socWindowKwh']).toBe(140);
        expect(row.notes['figures.socWindowKwh']).toBe('Est.');
        expect(row.notes['figures.epaRangeMi']).toBe('Est. (Manufacturer)');
    });

    it('takes the best tested figure and names its source; empty until results load', () => {
        const v = vehicle({ id: 5 });
        expect(buildVehicleRows([v])[0].values['tested.zero_to_60_rollout_sec']).toBeNull();
        const performance = { 5: { sessions: [], summaries: [
            { source_name: 'Car and Driver', zero_to_60_rollout_sec: 3.1 },
            { source_name: 'Out of Spec', zero_to_60_rollout_sec: 2.9 },
        ] } };
        const [row] = buildVehicleRows([v], { performance });
        expect(row.values['tested.zero_to_60_rollout_sec']).toBe(2.9);
        expect(row.notes['tested.zero_to_60_rollout_sec']).toBe('Out of Spec');
    });

    it('formats absent, boolean and converted figures', () => {
        const [row] = buildVehicleRows([vehicle({ specs: { dimensions: { length_in: 200 }, charging: { v2l: true } } })]);
        expect(formatVehicleCell(row, vehicleColumnByKey('dimensions.width_in'))).toBe('—');
        expect(formatVehicleCell(row, vehicleColumnByKey('charging.v2l'))).toBe('Yes');
        expect(formatVehicleCell(row, vehicleColumnByKey('dimensions.length_in'), 'metric')).toBe('5,080');
    });
});

describe('filtering, sorting, bars', () => {
    const rows = buildVehicleRows([
        vehicle({ id: 1, name: 'R1S', make: 'Rivian', year: 2025, specs: { powertrain: { drive_type: 'AWD', horsepower_hp: 665 } }, tags: [{ name: 'suv' }] }),
        vehicle({ id: 2, name: 'Model 3', make: 'Tesla', year: 2026, specs: { powertrain: { drive_type: 'RWD', horsepower_hp: 286 } }, tags: [{ name: 'sedan' }] }),
        vehicle({ id: 3, name: 'Lyriq', make: 'Cadillac', year: 2026, specs: {} }),
    ]);

    it('sorts with absences last in both directions, best first on the first click', () => {
        const hp = vehicleColumnByKey('powertrain.horsepower_hp');
        expect(sortVehicleRows(rows, hp.key, 'desc').map(r => r.id)).toEqual([1, 2, 3]);
        expect(sortVehicleRows(rows, hp.key, 'asc').map(r => r.id)).toEqual([2, 1, 3]);
        expect(firstSortDir(hp)).toBe('desc');
        expect(firstSortDir(vehicleColumnByKey('tested.quarter_mile_sec'))).toBe('asc');
    });

    it('scales a bar against the filtered rows, and draws none for an absence', () => {
        const hp = vehicleColumnByKey('powertrain.horsepower_hp');
        const maxima = vehicleBarMaxima(rows, [hp]);
        expect(vehicleBarPercent(rows[1], hp, maxima)).toBeCloseTo(43.0, 1);
        expect(vehicleBarPercent(rows[2], hp, maxima)).toBeNull();
        expect(vehicleBarPercent(rows[0], vehicleColumnByKey('powertrain.motors'), maxima)).toBeNull();
    });
});

describe('URL', () => {
    it('writes nothing for the defaults and round-trips the rest', () => {
        expect(encodeVehicleTableParams({ columns: DEFAULT_VEHICLE_COLUMNS, sortKey: 'name', sortDir: 'asc' }).toString()).toBe('');
        const state = { columns: ['name', 'powertrain.horsepower_hp'], sortKey: 'powertrain.horsepower_hp', sortDir: 'desc', modifiedFrom: null, assumptions: DEFAULT_ASSUMPTIONS };
        expect(decodeVehicleTableParams(encodeVehicleTableParams(state).toString())).toEqual(state);
    });

    it('drops unknown columns, keeps the name, and falls back on a bad sort', () => {
        const out = decodeVehicleTableParams('vt_cols=bogus,powertrain.motors&vt_sort=bogus');
        expect(out.columns).toEqual(['name', 'powertrain.motors']);
        expect(out.sortKey).toBe('name');
        expect(decodeVehicleTableParams('vt_cols=bogus').columns).toEqual(DEFAULT_VEHICLE_COLUMNS);
    });
});

describe('vehicle table memory', () => {
    const state = {
        columns: ['name', 'powertrain.horsepower_hp'],
        sortKey: 'powertrain.horsepower_hp',
        sortDir: 'desc',
        modifiedFrom: null,
        assumptions: { ...DEFAULT_ASSUMPTIONS, addDistance: 200 },
    };

    it('remembers columns and sort, and no filters: those are Vehicles & Specs\' own (#338)', () => {
        const memory = vehicleTableMemory(state);
        expect(memory.view).toContain('vt_cols=');
        expect(Object.keys(memory)).toEqual(['view']);
    });

    it('restores the whole state from memory when the URL carries none of it', () => {
        const search = vehicleTableStartSearch('?tab=specifications&v=1,2', vehicleTableMemory(state));
        expect(decodeVehicleTableParams(search)).toEqual(state);
    });

    it('lets a link with any table parameter win over memory', () => {
        const search = vehicleTableStartSearch('?tab=specifications&vt_sort=powertrain.drive_type', vehicleTableMemory(state));
        const decoded = decodeVehicleTableParams(search);
        expect(decoded.sortKey).toBe('powertrain.drive_type');
        expect(decoded.columns).toEqual(DEFAULT_VEHICLE_COLUMNS);
    });

    it('drops a remembered column that no longer exists', () => {
        const search = vehicleTableStartSearch('', { view: 'vt_cols=name,specs.retired_field,powertrain.horsepower_hp' });
        expect(decodeVehicleTableParams(search).columns).toEqual(['name', 'powertrain.horsepower_hp']);
    });
});

describe('column widths', () => {
    it('narrows yes/no, bar-less counts and short enums, widens free text, and leaves figures alone', () => {
        const holds = (key) => vehicleColumnByKey(key)?.holds ?? null;
        expect(holds('compute.lidar')).toBe('short-values');
        expect(holds('compute.ultrasonics')).toBe('short-values');
        expect(holds('compute.processing_chip')).toBe('long-text');
        expect(holds('powertrain.horsepower_hp')).toBeNull();
        expect(holds('powertrain.drive_type')).toBe('short-values');   // FWD / RWD / AWD
        expect(holds('powertrain.motor_type')).toBeNull();             // "Switched Reluctance"
        expect(holds('charging.charge_port')).toBe('short-values');   // CHAdeMO is the longest
        expect(holds('tags')).toBe('long-text');
    });
});

describe('flags', () => {
    it('lands a community flag on its spec cell, and ignores keys that are not spec columns', () => {
        const [row] = buildVehicleRows([vehicle({
            flagged_specs: ['powertrain.horsepower_hp', 'figures.epaRangeMi', 'powertrain.no_such_field'],
        })]);
        expect([...row.flagged]).toEqual(['powertrain.horsepower_hp']);
    });

    it('has no flags for a vehicle that was never flagged', () => {
        expect(buildVehicleRows([vehicle()])[0].flagged.size).toBe(0);
    });
});

describe('calculated columns (#335)', () => {
    const full = vehicle({
        socWindowKwh: 100, epaRangeMi: 300,
        specs: {
            pricing: { base_price_usd: 60000 },
            powertrain: { horsepower_hp: 500, battery_gross_kwh: 105 },
            performance: { weight_lbs: 5000 },
            charging: { charge_time_10_to_80_pct_min: 20, max_dc_kw: 250, battery_usable_kwh: 100, battery_nominal_voltage_v: 800 },
            interior: { cargo_cuft: 30, frunk_cuft: 5 },
        },
    });
    const value = (row, key) => row.values[key];

    it('works each ratio out from the row, with the resolved battery', () => {
        const [row] = buildVehicleRows([full]);
        expect(value(row, 'calc.efficiency')).toBe(3);
        expect(value(row, 'calc.rangePerChargeMin')).toBeCloseTo(10.5);   // 300 × 0.7 ÷ 20
        expect(value(row, 'calc.avgChargeKw')).toBeCloseTo(210);          // 70 kWh in a third of an hour
        expect(value(row, 'calc.peakCRate')).toBe(2.5);
        expect(value(row, 'calc.pricePerMile')).toBe(200);
        expect(value(row, 'calc.pricePerKwh')).toBe(600);
        expect(value(row, 'calc.weightPerHp')).toBe(10);
        expect(value(row, 'calc.totalCargo')).toBe(35);
        expect(value(row, 'calc.batteryBuffer')).toBeCloseTo(4.76, 2);
        // The 800-volt yes/no gave way to the voltage class (#318).
        expect(value(row, 'figures.voltageClass')).toBe(800);
        expect(row.notes['figures.voltageClass']).toBe('from 800 V nominal');
    });

    it('blanks a ratio when an input is missing or zero, rather than guessing', () => {
        const [row] = buildVehicleRows([vehicle({ socWindowKwh: 0, epaRangeMi: 300, specs: {} })]);
        expect(value(row, 'calc.efficiency')).toBeNull();
        expect(value(row, 'calc.pricePerMile')).toBeNull();
        expect(value(row, 'figures.voltageClass')).toBeNull();
        expect(formatVehicleCell(row, vehicleColumnByKey('calc.efficiency'))).toBe('—');
    });

    it('counts cargo without a frunk figure, and says so', () => {
        const [row] = buildVehicleRows([vehicle({ specs: { interior: { cargo_cuft: 30 } } })]);
        expect(value(row, 'calc.totalCargo')).toBe(30);
        expect(row.notes['calc.totalCargo']).toBe('no frunk figure');
    });

    it('converts a rate by one factor in metric, and draws bars only with a direction', () => {
        const [row] = buildVehicleRows([full]);
        const eff = vehicleColumnByKey('calc.efficiency');
        expect(unitFor(eff, 'metric')).toBe('km/kWh');
        expect(formatVehicleCell(row, eff, 'metric')).toBe('4.83');
        expect(unitFor(vehicleColumnByKey('calc.pricePerMile'), 'metric')).toBe('$/km');
        expect(formatVehicleCell(row, vehicleColumnByKey('calc.pricePerMile'), 'metric')).toBe('124');
        expect(eff.bar).toBe(true);
        expect(vehicleColumnByKey('calc.batteryBuffer').bar).toBe(false);
        expect(formatVehicleCell(row, vehicleColumnByKey('figures.voltageClass'))).toBe('800');
        expect(vehicleColumnByKey('calc.is800v')).toBeNull();
    });
});

describe('presets (#335)', () => {
    it('refers only to columns that exist, leads with the name, and sorts by one of its own', () => {
        for (const p of VEHICLE_TABLE_PRESETS) {
            for (const key of p.columns) expect(vehicleColumnByKey(key), `${p.key}: ${key}`).toBeTruthy();
            expect(p.columns[0]).toBe('name');
            expect(p.columns, `${p.key} sorts by a column it shows`).toContain(p.sortKey);
        }
        expect(new Set(PRESETS.map(p => p.key)).size).toBe(PRESETS.length);
    });

    it('opens on Overview, and a URL with no table parameters is Overview', () => {
        expect(DEFAULT_VEHICLE_COLUMNS).toEqual(vehiclePresetByKey('overview').columns);
        expect(presetMatching(decodeVehicleTableParams('').columns)?.key).toBe('overview');
    });

    it('writes a preset as its name, and implies its sort', () => {
        const rt = vehiclePresetByKey('road-trips');
        const state = { columns: rt.columns, sortKey: rt.sortKey, sortDir: rt.sortDir };
        const search = encodeVehicleTableParams(state).toString();
        expect(search).toBe('vt_preset=road-trips');
        expect(decodeVehicleTableParams(search)).toEqual({ ...state, modifiedFrom: null, assumptions: DEFAULT_ASSUMPTIONS });
    });

    it('re-sorting a preset keeps it the preset', () => {
        const rt = vehiclePresetByKey('road-trips');
        const search = encodeVehicleTableParams({ columns: rt.columns, sortKey: 'figures.epaRangeMi', sortDir: 'desc' }).toString();
        const out = decodeVehicleTableParams(search);
        expect(presetMatching(out.columns)?.key).toBe('road-trips');
        expect(out).toMatchObject({ sortKey: 'figures.epaRangeMi', sortDir: 'desc', modifiedFrom: null });
    });

    it('carries "modified from" with a changed column set', () => {
        const columns = [...vehiclePresetByKey('value').columns, 'dimensions.length_in'];
        const search = encodeVehicleTableParams({ columns, sortKey: 'name', sortDir: 'asc', modifiedFrom: 'value' }).toString();
        expect(search).toContain('vt_cols=');
        expect(search).toContain('vt_preset=value');
        expect(decodeVehicleTableParams(search)).toMatchObject({ columns, modifiedFrom: 'value' });
        // Hand-built columns with no origin say nothing about one.
        expect(decodeVehicleTableParams('vt_cols=name,powertrain.motors').modifiedFrom).toBeNull();
    });

    it('ignores an unknown preset rather than breaking', () => {
        expect(decodeVehicleTableParams('vt_preset=bogus').columns).toEqual(DEFAULT_VEHICLE_COLUMNS);
    });
});

describe('assumptions (#335)', () => {
    const car = (range, min) => vehicle({ epaRangeMi: range, specs: { charging: { charge_time_10_to_80_pct_min: min } } });
    const time = (row) => row.values['calc.timeToAdd'];

    it('times a stop to add the reader\'s distance at the 10→80% average rate', () => {
        const [row] = buildVehicleRows([car(300, 21)]);                        // 210 mi in 21 min
        expect(time(row)).toBeCloseTo(15);                                     // 150 mi at 10 mi/min
        const [far] = buildVehicleRows([car(300, 21)], { assumptions: { addDistance: 200 } });
        expect(time(far)).toBeCloseTo(20);
    });

    it('leaves a stop blank, and says why, when 10→80% adds less than asked', () => {
        const [row] = buildVehicleRows([car(250, 20)], { assumptions: { addDistance: 200 } });  // 175 mi window
        expect(time(row)).toBeNull();
        expect(row.notes['calc.timeToAdd']).toBe('more than a 10→80% stop adds');
        expect(buildVehicleRows([car(null, 20)])[0].notes['calc.timeToAdd']).toBeNull();
    });

    it('reads the distance in the reader\'s units, and names the column from it', () => {
        const [row] = buildVehicleRows([car(300, 21)], { assumptions: { addDistance: 150 }, units: 'metric' });
        expect(time(row)).toBeCloseTo(150 / 1.60934 / 10);
        const col = vehicleColumnByKey('calc.timeToAdd');
        expect(labeledColumn(col, { addDistance: 200 }, 'imperial').label).toBe('Time to add 200 mi');
        expect(labeledColumn(col, { addDistance: 250 }, 'metric').label).toBe('Time to add 250 km');
        expect(needsAssumptions(['name', 'calc.timeToAdd'])).toBe(true);
        expect(needsAssumptions(['name', 'calc.efficiency'])).toBe(false);
    });

    it('round-trips through the URL only when changed, snapped to the slider\'s steps', () => {
        const base = { columns: DEFAULT_VEHICLE_COLUMNS, sortKey: 'name', sortDir: 'asc' };
        expect(encodeVehicleTableParams({ ...base, assumptions: DEFAULT_ASSUMPTIONS }).toString()).toBe('');
        expect(encodeVehicleTableParams({ ...base, assumptions: { addDistance: 200 } }).toString()).toBe('vt_add=200');
        expect(decodeVehicleTableParams('vt_add=210').assumptions.addDistance).toBe(200);
        expect(decodeVehicleTableParams('vt_add=9999').assumptions.addDistance).toBe(300);
        expect(decodeVehicleTableParams('vt_add=nope').assumptions.addDistance).toBe(150);
    });
});

describe('a renamed column (#352)', () => {
    it('keeps an old link\'s 400 V charging column under its new key', () => {
        const d = decodeVehicleTableParams('vt_cols=name,figures.dc400Charging&vt_sort=figures.dc400Charging');
        expect(d.columns).toEqual(['name', 'charging.dc_400v_charging']);
        expect(d.sortKey).toBe('charging.dc_400v_charging');
    });
});

describe('tested charging columns (#346)', () => {
    const best = { kw: 187.4, startSoc: 9, endSoc: 48, temperatureF: 41, timeDerived: true };
    it('reads the vehicle\'s best window, with where it sat and how warm it was beneath', () => {
        const [row] = buildVehicleRows([vehicle({ chargeBest: { 5: null, 10: null, 15: best } })]);
        expect(row.values['tested.charge_best_15min_kw']).toBe(187.4);
        expect(row.notes['tested.charge_best_15min_kw']).toBe('9→48% · 41°F · time derived');
        expect(row.values['tested.charge_best_5min_kw']).toBeNull();
        const [metric] = buildVehicleRows([vehicle({ chargeBest: { 15: best } })], { units: 'metric' });
        expect(metric.notes['tested.charge_best_15min_kw']).toBe('9→48% · 5°C · time derived');
        expect(formatVehicleCell(row, vehicleColumnByKey('tested.charge_best_15min_kw'))).toBe('187');
    });

    it('says when a session a little short of the window stood in for it', () => {
        const [row] = buildVehicleRows([vehicle({ chargeBest: { 15: { kw: 150, startSoc: 10, endSoc: 52, spanMin: 14.7 } } })]);
        expect(row.notes['tested.charge_best_15min_kw']).toBe('10→52% · over 14.7 min');
    });

    it('arrives with the vehicle, so it never triggers the performance fetch', () => {
        expect(needsPerformance(['name', 'tested.charge_best_15min_kw'])).toBe(false);
        expect(needsPerformance(['name', 'tested.quarter_mile_sec'])).toBe(true);
    });
});

describe('tested range columns (#335)', () => {
    const test = (over = {}) => ({
        id: 7, kind: 'range', distance_miles: 280, energy_kwh: 90, start_soc: 100, end_soc: 5,
        speed_mph: 70, temperature_f: 70, altitude_ft: 0, date: '2025-05-01', ...over,
    });
    // The target is the test's own conditions unless a test says otherwise, so
    // a figure reads as measured; the correction has its own test below.
    const AT_TEST = { speedMph: 70, temperatureF: 70, altitudeFt: 0 };
    const row = (runs, opts) => buildVehicleRows([vehicle({ socWindowKwh: 95, runs })], { correctionTarget: AT_TEST, ...opts })[0];

    it('shows the range scaled to a full pack, with its conditions and window beneath', () => {
        const r = row([test()]);
        expect(r.values['tested.range_mi']).toBeCloseTo(294.7, 1);   // 280 over 95 points
        expect(r.notes['tested.range_mi']).toBe('70 mph · 70°F · scaled from 100→5%');
        const metric = row([test()], { units: 'metric' });
        expect(metric.notes['tested.range_mi']).toBe('112.7 km/h · 21°C · scaled from 100→5%');
    });

    it('works out % of EPA hwy over the composite range, saying what it rests on', () => {
        // 70 mph at 70°F, sea level: already at standard conditions, so no correction.
        const r = buildVehicleRows([vehicle({ socWindowKwh: 95, runs: [test({ temperature_f: 70 })], epaRange: { hwyMi: 280 } })])[0];
        expect(r.values['tested.composite_range_mi']).toBeCloseTo(294.7, 1);
        expect(r.notes['tested.composite_range_mi']).toBe('composite of 1 test');
        expect(r.values['calc.pctOfEpaHwy']).toBeCloseTo(105.3, 1);   // 294.7 ÷ 280
        expect(r.notes['calc.pctOfEpaHwy']).toBe('composite of 1 test');
        // No highway figure: blank, with no note.
        const noHwy = row([test()]);
        expect(noHwy.values['calc.pctOfEpaHwy']).toBeNull();
        expect(noHwy.notes['calc.pctOfEpaHwy']).toBeNull();
    });

    it('reads Highway range from the test, else EPA hwy, and marks the fallback stated', () => {
        const tested = buildVehicleRows([vehicle({ socWindowKwh: 95, runs: [test()], epaRange: { hwyMi: 280 } })], { correctionTarget: AT_TEST })[0];
        expect(tested.values['calc.highwayRange']).toBeCloseTo(294.7, 1);
        expect(tested.notes['calc.highwayRange']).toBe(tested.notes['tested.range_mi']);
        expect(tested.tests['calc.highwayRange']).toBe(tested.tests['tested.range_mi']);
        expect(tested.stated['calc.highwayRange']).toBeUndefined();
        const epa = buildVehicleRows([vehicle({ epaRange: { hwyMi: 280 } })])[0];
        expect(epa.values['calc.highwayRange']).toBe(280);
        expect(epa.notes['calc.highwayRange']).toBe('EPA hwy');
        expect(epa.tests['calc.highwayRange']).toBeNull();
        expect(epa.stated['calc.highwayRange']).toBe(true);
        const neither = buildVehicleRows([vehicle()])[0];
        expect(neither.values['calc.highwayRange']).toBeNull();
        expect(neither.notes['calc.highwayRange']).toBeNull();
    });

    it('corrects the composite to the site-wide correction target', () => {
        // Altitude moves only a test that recorded one; an unrecorded one is not invented.
        const v = vehicle({ socWindowKwh: 95, runs: [test({ temperature_f: 70, altitude_ft: 0 })] });
        const at = (target) => buildVehicleRows([v], { correctionTarget: { speedMph: 70, temperatureF: 70, altitudeFt: 0, ...target } })[0]
            .values['tested.composite_range_mi'];
        expect(at({ speedMph: 60 })).toBeGreaterThan(at({}));
        expect(at({ altitudeFt: 5000 })).toBeGreaterThan(at({}));   // thinner air
        expect(labeledColumn(vehicleColumnByKey('tested.composite_range_mi'), DEFAULT_ASSUMPTIONS, 'imperial', { speedMph: 65 }).label)
            .toBe('Composite range, 65 mph');
        expect(assumptionsFor(['calc.pctOfEpaHwy']).has('conditions')).toBe(true);
        // The target is not the table's to write: no vt_ parameter carries it.
        expect(encodeVehicleTableParams({ columns: DEFAULT_VEHICLE_COLUMNS, sortKey: 'name', sortDir: 'asc' }).toString()).toBe('');
    });

    it('says why a composite is blank', () => {
        const cold = row([test({ temperature_f: -10 })]);
        expect(cold.values['tested.composite_range_mi']).toBeNull();
        expect(cold.notes['tested.composite_range_mi']).toBe('1 test: outside the temperature band');
        const narrow = row([test({ temperature_f: 70, start_soc: 56, end_soc: 10 })]);
        expect(narrow.values['tested.composite_range_mi']).toBeNull();
        expect(narrow.notes['tested.composite_range_mi']).toBe('no test wide enough to scale');
        expect(narrow.values['tested.composite_efficiency_mi_kwh']).not.toBeNull();
    });

    it('corrects the tested range, efficiency and when-new range to the target, saying so', () => {
        const slow = test({ speed_mph: 80, start_soc: 100, end_soc: 0, distance_miles: 280, energy_kwh: 90 });
        const v = vehicle({ socWindowKwh: 100, socWindowBasis: 'epa-tested', runs: [slow] });
        const at = (speedMph) => buildVehicleRows([v], { correctionTarget: { ...AT_TEST, speedMph } })[0];
        // A harder test (80 mph) re-priced to 70 reads better than it measured.
        expect(at(70).values['tested.range_mi']).toBeGreaterThan(280);
        expect(at(70).values['tested.efficiency_mi_kwh']).toBeGreaterThan(280 / 90);
        expect(at(70).values['tested.when_new_range_mi']).toBeGreaterThan(311);
        expect(at(70).notes['tested.range_mi']).toMatch(/% corrected$/);
        // At its own speed it is as measured, and says nothing about a correction.
        expect(at(80).values['tested.range_mi']).toBeCloseTo(280, 5);
        expect(at(80).notes['tested.range_mi']).not.toMatch(/corrected/);
        // The reader's conditions are offered with them, and name the header.
        expect(assumptionsFor(['tested.range_mi', 'tested.efficiency_mi_kwh', 'tested.when_new_range_mi']).has('conditions')).toBe(true);
        expect(labeledColumn(vehicleColumnByKey('tested.range_mi'), DEFAULT_ASSUMPTIONS, 'imperial', { speedMph: 65 }).label).toBe('Tested range, 65 mph');
    });

    it('leaves the range blank, and says why, when the window was too narrow to scale', () => {
        const r = row([test({ start_soc: 56, end_soc: 10, distance_miles: 120, energy_kwh: 40 })]);
        expect(r.values['tested.range_mi']).toBeNull();
        expect(r.notes['tested.range_mi']).toBe('70 mph · 70°F · 56→10% only');
        // Efficiency needs no full pack.
        expect(r.values['tested.efficiency_mi_kwh']).toBe(3);
        expect(r.notes['tested.efficiency_mi_kwh']).toBe('70 mph · 70°F · over 56→10%');
    });

    it('marks a mixed cycle, and an efficiency estimated from the window', () => {
        const r = row([test({ speed_basis: 'mixed', energy_kwh: null, start_soc: 100, end_soc: 0, distance_miles: 285 })]);
        expect(r.values['tested.efficiency_mi_kwh']).toBeCloseTo(3);
        expect(r.notes['tested.efficiency_mi_kwh']).toBe('70 mph · mixed cycle · 70°F · est. from SoC');
    });

    it('prices the test at the new-car capacity, and says nothing without measured energy', () => {
        const aged = (over = {}, vOver = {}) => buildVehicleRows([vehicle({
            socWindowKwh: 100, socWindowBasis: 'epa-tested', ...vOver,
            runs: [test({ distance_miles: 280, energy_kwh: 90, start_soc: 100, end_soc: 0, ...over })],
        })], { correctionTarget: AT_TEST })[0];
        const r = aged();
        expect(r.values['tested.when_new_range_mi']).toBeCloseTo(311.1, 1);   // 3.11 mi/kWh × 100 kWh
        expect(r.values['tested.capacity_retention']).toBeCloseTo(90, 5);
        expect(r.notes['tested.capacity_retention']).toBe('90.0 of 100 kWh (EPA)');
        expect(r.tests['tested.capacity_retention']).toMatchObject({ runId: 7 });
        const estimated = aged({ energy_kwh: null });
        expect(estimated.values['tested.when_new_range_mi']).toBeNull();
        expect(estimated.values['tested.capacity_retention']).toBeNull();
        expect(aged({}, { socWindowBasis: 'gross' }).values['tested.capacity_retention']).toBeNull();
        // The tested range's peek carries the when-new range, and the row says so
        // (the table draws an asterisk from `whenNew`); a near-new pack has neither.
        expect(r.whenNew).not.toBeNull();
        expect(r.tests['tested.range_mi'].facts).toContainEqual({ label: 'Capacity retention', value: '90%' });
        expect(r.tests['tested.range_mi'].facts.map(f => f.label)).toContain('When new');
        expect(aged({ energy_kwh: 98, distance_miles: 304 }).whenNew).toBeNull();
        expect(aged({ energy_kwh: 98, distance_miles: 304 }).tests['tested.range_mi'].facts.map(f => f.label)).not.toContain('When new');
        // Within five points of the rating there is nothing to report.
        expect(aged({ energy_kwh: 98, distance_miles: 304 }).values['tested.capacity_retention']).toBeNull();
    });

    it('names the test behind each figure, so its note can link to it', () => {
        const r = row([test()]);
        expect(r.tests['tested.range_mi']).toMatchObject({ runId: 7, sub: 'tests' });
        expect(r.tests['tested.efficiency_mi_kwh']).toMatchObject({ runId: 7 });
        expect(r.tests['figures.epaRangeMi']).toBeUndefined();
        expect(row([]).tests['tested.range_mi']).toBeNull();
    });

    it('shares its bar scale with EPA range, and efficiency with Efficiency', () => {
        expect(vehicleColumnByKey('tested.range_mi').scale).toBe(vehicleColumnByKey('figures.epaRangeMi').scale);
        expect(vehicleColumnByKey('tested.efficiency_mi_kwh').scale).toBe(vehicleColumnByKey('calc.efficiency').scale);
        expect(needsPerformance(['tested.range_mi', 'tested.efficiency_mi_kwh'])).toBe(false);
    });
});

describe('EPA efficiency and electricity cost (#335)', () => {
    const labeled = vehicle({ socWindowKwh: 100, epaRangeMi: 300, epaRange: { combinedMpge: 101.115 } });
    const unlabeled = vehicle({ id: 2, socWindowKwh: 100, epaRangeMi: 300, epaRange: {} });

    it('turns the label\'s MPGe into miles per kWh from the wall', () => {
        const [r] = buildVehicleRows([labeled]);
        expect(r.values['figures.epaEfficiency']).toBeCloseTo(3);   // 101.115 ÷ 33.705
        expect(r.notes['figures.epaEfficiency']).toBe('101 MPGe');
    });

    it('shows the charger efficiency as a percent with its basis, blank where none was measured', () => {
        const measured = vehicle({ socWindowKwh: 100, epaRangeMi: 300, chargerEfficiency: { value: 0.9, basis: 'epa' } });
        const [r] = buildVehicleRows([measured]);
        expect(r.values['figures.chargerEfficiency']).toBeCloseTo(90);
        expect(r.notes['figures.chargerEfficiency']).toBe('EPA');
        const gn = vehicle({ socWindowKwh: 100, epaRangeMi: 300, chargerEfficiency: { value: 0.8745, basis: 'green-ncap' } });
        expect(buildVehicleRows([gn])[0].notes['figures.chargerEfficiency']).toBe('Green NCAP');
        const [blank] = buildVehicleRows([unlabeled]);
        expect(blank.values['figures.chargerEfficiency']).toBeNull();
        expect(blank.notes['figures.chargerEfficiency']).toBe(`${Math.round(ASSUMED_CHARGER_EFF * 1000) / 10}% assumed`);
    });

    it('prices 100 miles at each assumed price, on EPA efficiency where there is one', () => {
        const [r] = buildVehicleRows([labeled]);
        expect(r.values['calc.costPer100Home']).toBeCloseTo(0.17 * 100 / 3);
        expect(r.notes['calc.costPer100Home']).toBeNull();
        const [cheap] = buildVehicleRows([labeled], { assumptions: { homePrice: 0.1 } });
        expect(cheap.values['calc.costPer100Home']).toBeCloseTo(10 / 3);
    });

    describe('a DC fast session pays the car\'s own loss, not the AC charging loss (#506)', () => {
        const withCharger = (chargerEfficiency) => vehicle({
            socWindowKwh: 100, epaRangeMi: 300, epaRange: { combinedMpge: 101.115 }, chargerEfficiency: { value: chargerEfficiency, basis: 'epa' },
        });

        it('takes the assumed AC loss out of the label, then adds the DC session loss, and says the DC loss is an assumed average', () => {
            const [r] = buildVehicleRows([labeled]);
            const battery = 3 / ASSUMED_CHARGER_EFF;
            expect(r.values['calc.costPer100Fast']).toBeCloseTo(0.42 * 100 / (battery * (1 - DC_FAST_LOSS)));
            expect(r.notes['calc.costPer100Fast']).toBe('est.');
        });

        it('takes out the cert\'s own measured charging efficiency where it has one', () => {
            const [r] = buildVehicleRows([withCharger(0.9)]);
            expect(r.values['calc.costPer100Fast']).toBeCloseTo(0.42 * 100 / (3 / 0.9 * (1 - DC_FAST_LOSS)));
            expect(r.notes['calc.costPer100Fast']).toBe('est.');
        });

        it('costs less than the wall basis it replaced, and the home figure keeps the wall basis', () => {
            const [r] = buildVehicleRows([labeled]);
            expect(r.values['calc.costPer100Fast']).toBeLessThan(0.42 * 100 / 3);
            expect(r.values['calc.costPer100Home']).toBeCloseTo(0.17 * 100 / 3);
        });

        it('prices an unlabeled vehicle on range ÷ battery, grossed up by the DC loss alone', () => {
            const [r] = buildVehicleRows([unlabeled]);
            expect(r.values['calc.costPer100Fast']).toBeCloseTo(0.42 * 100 / (3 * (1 - DC_FAST_LOSS)));
            expect(r.notes['calc.costPer100Fast']).toBe('est.');
        });

        it('links every fast figure\'s estimate note to the explainer, with the takeaway as its tooltip', () => {
            for (const v of [labeled, unlabeled]) {
                const [r] = buildVehicleRows([v]);
                expect(r.links['calc.costPer100Fast']).toMatchObject({ explainer: 'dc-fast-charging-loss' });
                expect(r.links['calc.costPer100Fast'].title).toContain(`${Math.round(DC_FAST_LOSS * 100)}%`);
            }
            const [home] = buildVehicleRows([labeled]);
            expect(home.links['calc.costPer100Home']).toBeUndefined();
        });

        it('is blank with neither a label nor a battery', () => {
            const [r] = buildVehicleRows([vehicle({ id: 3 })]);
            expect(r.values['calc.costPer100Fast']).toBeNull();
            expect(r.notes['calc.costPer100Fast']).toBeNull();
        });
    });

    it('estimates from the battery-side efficiency, less charging losses, without a label — and says so', () => {
        const [r] = buildVehicleRows([unlabeled]);
        expect(r.values['calc.costPer100Home']).toBeGreaterThan(0.17 * 100 / 3);   // losses cost more
        expect(r.notes['calc.costPer100Home']).toBe('est. recharge efficiency');
    });

    it('names the cost per 100 km for a metric reader, and converts it', () => {
        const col = vehicleColumnByKey('calc.costPer100Home');
        expect(labeledColumn(col, DEFAULT_ASSUMPTIONS, 'metric').label).toBe('Cost/100 km, home');
        const [r] = buildVehicleRows([labeled]);
        expect(Number(formatVehicleCell(r, col, 'metric'))).toBeCloseTo(0.17 * 100 / 3 / 1.60934, 2);
    });

    it('keeps "DC fast" in the fast column\'s full name, and follows the unit system', () => {
        const fast = labeledColumn(vehicleColumnByKey('calc.costPer100Fast'), DEFAULT_ASSUMPTIONS, 'metric');
        expect(fast.label).toBe('Cost/100 km, fast');
        expect(fast.fullLabel).toBe('Cost per 100 km, DC fast');
        const weight = vehicleColumnByKey('calc.weightPerHp');
        expect(labeledColumn(weight, DEFAULT_ASSUMPTIONS, 'imperial')).toMatchObject({ label: 'Weight per hp', fullLabel: 'Weight per horsepower' });
        // Its cells are kg/kW in metric, so the name says kW.
        expect(labeledColumn(weight, DEFAULT_ASSUMPTIONS, 'metric')).toMatchObject({ label: 'Weight per kW', fullLabel: 'Weight per kilowatt' });
    });
});

describe('the charge window (#335)', () => {
    // A session covering 5→90%, taking `m` minutes over 10→80% at a flat rate.
    const session = (m, over = {}) => {
        const socMin = new Array(101).fill(null);
        for (let p = 5; p <= 90; p++) socMin[p] = Math.round((((p - 10) * m) / 70 + 5) * 10) / 10;
        return { id: 11, kind: 'charging', date: '2025-01-01', source: 'Out of Spec', temperature_f: 50,
            charge_summary: { version: CHARGE_SUMMARY_VERSION, peakKw: 240, windows: {}, socMin }, ...over };
    };
    const car = (runs, specMin = 30) => vehicle({
        socWindowKwh: 100, epaRangeMi: 300, runs,
        specs: { charging: { charge_time_10_to_80_pct_min: specMin, max_dc_kw: 250 } },
    });
    const row = (v, assumptions) => buildVehicleRows([v], { assumptions })[0];
    const W = 'tested.charge_window_min';

    it('reads the vehicle\'s own test over the spec, and says whose', () => {
        const r = row(car([session(21)]));
        expect(r.values[W]).toBeCloseTo(21);
        expect(r.notes[W]).toBe('Out of Spec · 50°F');
        expect(r.values['calc.rangePerChargeMin']).toBeCloseTo(10);    // 210 mi in 21 min
        expect(r.notes['calc.rangePerChargeMin']).toBe('EPA range');   // names the range it was priced at
        expect(r.values['calc.avgChargeKw']).toBeCloseTo(200);         // 70 kWh in 21 min
    });

    it('links a charge time, and every calculation from it, to the test', () => {
        const r = row(car([session(21)]));
        expect(r.tests[W]).toMatchObject({ runId: 11, reason: 'The newest charging test that covers 10→80%' });
        expect(r.tests['calc.rangePerChargeMin']).toBe(r.tests[W]);
        expect(r.tests['calc.timeToAdd']).toMatchObject({ runId: 11 });
        // From the spec there is no test to open.
        const spec = row(car([]));
        expect(spec.tests[W]).toBeNull();
        expect(spec.tests['calc.rangePerChargeMin']).toBeNull();
    });

    it('says beneath a tested charge time whether the battery was preconditioned (#352)', () => {
        expect(row(car([session(21, { preconditioned: true })])).notes[W]).toBe('Out of Spec · 50°F · preconditioned');
        expect(row(car([session(21, { preconditioned: false })])).notes[W]).toBe('Out of Spec · 50°F · not preconditioned');
        expect(row(car([session(21, { preconditioned: null })])).notes[W]).toBe('Out of Spec · 50°F');
        const [best] = buildVehicleRows([vehicle({ chargeBest: { 15: { kw: 150, startSoc: 10, endSoc: 52, preconditioned: false } } })]);
        expect(best.notes['tested.charge_best_15min_kw']).toBe('10→52% · not preconditioned');
    });

    it('falls back to the spec at 10→80%, and says so', () => {
        const r = row(car([]));
        expect(r.values[W]).toBe(30);
        expect(r.notes[W]).toBe('spec');
        expect(r.notes['calc.rangePerChargeMin']).toBe('EPA range');
    });

    it('drops a spec time that needs more average power than the peak kW', () => {
        // 70 kWh in 10 min is 420 kW average; the car peaks at 250.
        const r = row(car([], 10));
        expect(r.values[W]).toBeNull();
        expect(r.notes[W]).toBe('spec time beats the peak kW');
        expect(r.values['calc.rangePerChargeMin']).toBeNull();
        expect(r.values['calc.avgChargeKw']).toBeNull();
        expect(r.values['calc.timeToAdd']).toBeNull();
        expect(r.notes['calc.timeToAdd']).toBe('spec time beats the peak kW');
    });

    it('judges a stated 20→80% time over its own window', () => {
        const only20 = (min) => row(vehicle({ socWindowKwh: 100, epaRangeMi: 300, runs: [],
            specs: { charging: { charge_time_20_to_80_pct_min: min, max_dc_kw: 250 } } }));
        expect(only20(14.5).values[W]).toBeCloseTo(14.5 * 1.11);    // 248 kW stated
        expect(only20(10).notes[W]).toBe('spec time beats the peak kW'); // 360 kW
    });

    it('answers any window from a test, and none from a spec', () => {
        const wide = { windowFrom: 5, windowTo: 90 };
        const tested = row(car([session(21)]), wide);
        expect(tested.values[W]).toBeCloseTo(25.5);                     // 85 points at 0.3 min each
        expect(tested.values['calc.rangePerChargeMin']).toBeCloseTo(300 * 0.85 / 25.5);
        const spec = row(car([]), wide);
        expect(spec.values[W]).toBeNull();
        expect(spec.notes[W]).toBe('spec gives 10→80% only');
        expect(spec.values['calc.rangePerChargeMin']).toBeNull();
    });

    it('reads a maker\'s 20→80% as 10→80% by the fleet ratio, at 10→80% only', () => {
        const only20 = (min) => vehicle({ socWindowKwh: 100, epaRangeMi: 300, runs: [],
            specs: { charging: { charge_time_20_to_80_pct_min: min, max_dc_kw: 250 } } });
        const r = row(only20(30));
        expect(r.values[W]).toBeCloseTo(30 * CHARGE_10_80_PER_20_80);
        expect(r.notes[W]).toBe('spec, from 20→80%');
        expect(r.stated[W]).toBe(true);
        expect(r.values['calc.rangePerChargeMin']).toBeCloseTo(210 / (30 * CHARGE_10_80_PER_20_80));
        // A stated 10→80% wins; any other window has none.
        const both = vehicle({ runs: [], specs: { charging: { charge_time_10_to_80_pct_min: 33, charge_time_20_to_80_pct_min: 30 } } });
        expect(row(both).values[W]).toBe(33);
        expect(row(only20(30), { windowFrom: 20, windowTo: 80 }).values[W]).toBeNull();
        // A tested time is not stated.
        expect(row(car([session(21)])).stated[W]).toBeUndefined();
        expect(row(car([])).stated[W]).toBe(true);
    });

    it('sets aside a charger-limited test, and says so when that leaves nothing', () => {
        const limited = session(40, { charge_summary: { ...session(40).charge_summary, peakKw: 100 } });
        expect(row(car([limited]), { windowFrom: 20, windowTo: 80 }).notes[W]).toBe('tests charger-limited');
        expect(row(car([limited])).notes[W]).toBe('spec');
    });

    it('times a stop along the tested curve, past 80% where the test went', () => {
        // 3 mi per percent; 240 mi from 10% is 80 points, to 90% — beyond the
        // spec's window, inside the test's.
        const r = row(car([session(21)]), { addDistance: 225 });   // 75 points, to 85%
        expect(r.values['calc.timeToAdd']).toBeCloseTo(22.5);
        const far = row(car([session(21)]), { addDistance: 300 }); // 100 points: past 90%
        expect(far.values['calc.timeToAdd']).toBeNull();
        expect(far.notes['calc.timeToAdd']).toBe('more than the test charged');
    });

    it('names its columns from the window, and asks only for what is shown', () => {
        const w = { ...DEFAULT_ASSUMPTIONS, windowFrom: 20, windowTo: 90 };
        expect(labeledColumn(vehicleColumnByKey(W), w).label).toBe('Charge 20→90%');
        expect(labeledColumn(vehicleColumnByKey('calc.avgChargeKw'), w).label).toBe('Avg charge 20→90%');
        expect([...assumptionsFor(['name', 'calc.timeToAdd'])].sort()).toEqual(['addDistance', 'conditions', 'rangeBasis', 'window']);
        expect([...assumptionsFor(['name', 'calc.costPer100Fast'])]).toEqual(['fastPrice']);
        expect(assumptionsFor(['name', 'calc.efficiency']).size).toBe(0);
    });

    it('round-trips the window and prices through the URL only when changed', () => {
        const base = { columns: DEFAULT_VEHICLE_COLUMNS, sortKey: 'name', sortDir: 'asc' };
        const changed = { ...DEFAULT_ASSUMPTIONS, windowFrom: 20, windowTo: 90, homePrice: 0.12, fastPrice: 0.6 };
        const search = encodeVehicleTableParams({ ...base, assumptions: changed }).toString();
        expect(search).toBe('vt_win=20-90&vt_home=0.12&vt_fast=0.6');
        expect(decodeVehicleTableParams(search).assumptions).toEqual(changed);
        // Held to the sliders: the ends cannot cross, a price stays a price.
        expect(decodeVehicleTableParams('vt_win=70-30').assumptions).toMatchObject({ windowFrom: 40, windowTo: 50 });
        expect(decodeVehicleTableParams('vt_win=junk&vt_home=-3').assumptions)
            .toMatchObject({ windowFrom: 10, windowTo: 80, homePrice: 0 });
    });
});

describe('Time to add prices a percent at the reader\'s range basis', () => {
    const car = () => vehicle({ epaRangeMi: 300, specs: { charging: { charge_time_10_to_80_pct_min: 21 } } });

    it('round-trips the basis through the URL, the default omitted', () => {
        expect(encodeVehicleTableParams({ columns: ['name'], sortKey: 'name', sortDir: 'asc' }).has('vt_basis')).toBe(false);
        const epa = encodeVehicleTableParams({ columns: ['name'], sortKey: 'name', sortDir: 'asc', assumptions: { ...DEFAULT_ASSUMPTIONS, rangeBasis: 'epa' } });
        expect(epa.get('vt_basis')).toBe('epa');
        expect(decodeVehicleTableParams(epa.toString()).assumptions.rangeBasis).toBe('epa');
        expect(decodeVehicleTableParams('vt_basis=nonsense').assumptions.rangeBasis).toBe('tested');
    });

    it('defaults to tested, falls back to EPA when a car has no tested range, and says which it used', () => {
        expect(DEFAULT_ASSUMPTIONS.rangeBasis).toBe('tested');
        const [row] = buildVehicleRows([car()]);
        expect(row.values['calc.timeToAdd']).toBeCloseTo(15);
        expect(row.notes['calc.timeToAdd']).toBe('EPA range');
        const [epa] = buildVehicleRows([car()], { assumptions: { rangeBasis: 'epa' } });
        expect(epa.notes['calc.timeToAdd']).toBe('EPA range');
    });

    it('offers the basis in the Assumptions menu with Time to add and Range per minute', () => {
        expect(assumptionsFor(['name', 'calc.timeToAdd']).has('rangeBasis')).toBe(true);
        expect(assumptionsFor(['name', 'calc.rangePerChargeMin']).has('rangeBasis')).toBe(true);
    });

    it('does not blank a stop because the window\'s end is past the test', () => {
        const socMin = new Array(101).fill(null);
        for (let p = 5; p <= 85; p++) socMin[p] = (p - 10) * 0.4 + 5;
        const run = { id: 11, kind: 'charging', date: '2025-01-01', source: 'x', temperature_f: 50,
            charge_summary: { version: CHARGE_SUMMARY_VERSION, peakKw: 240, windows: {}, socMin } };
        const v = vehicle({ epaRangeMi: 300, runs: [run], specs: { charging: { max_dc_kw: 250 } } });
        const [r] = buildVehicleRows([v], { assumptions: { windowFrom: 10, windowTo: 90, addDistance: 150 } });
        expect(r.values['calc.timeToAdd']).toBeGreaterThan(0);
        expect(r.notes['calc.timeToAdd']).toBe('EPA range');
    });
});

describe('the reported test follows the reader\'s correction mode', () => {
    const run = { id: 7, kind: 'range', distance_miles: 280, energy_kwh: 90, start_soc: 100, end_soc: 5,
        speed_mph: 80, temperature_f: 70, altitude_ft: 0, date: '2025-05-01' };
    const rowAt = (correctionMode) => buildVehicleRows([vehicle({ socWindowKwh: 95, runs: [run] })], { correctionMode })[0];

    it('shows the test as measured when correction is off, and corrected otherwise', () => {
        const off = rowAt('none'), on = rowAt('aero_wind');
        expect(off.values['tested.range_mi']).toBeCloseTo(294.7, 1);            // 280 over 95 points, untouched
        expect(on.values['tested.range_mi']).toBeGreaterThan(off.values['tested.range_mi']);   // an 80 mph test, lifted to 70
        expect(off.notes['tested.range_mi']).not.toMatch(/corrected/);
    });

    it('keeps the composite corrected either way', () => {
        expect(rowAt('none').values['tested.composite_range_mi']).toBeCloseTo(rowAt('aero_wind').values['tested.composite_range_mi'], 6);
    });

    it('drops the target speed from the header when nothing is corrected to it', () => {
        const col = vehicleColumnByKey('tested.range_mi');
        expect(labeledColumn(col, DEFAULT_ASSUMPTIONS, 'imperial', undefined, 'none').label).toBe('Tested range');
        expect(labeledColumn(col, DEFAULT_ASSUMPTIONS, 'imperial').label).toBe('Tested range, 70 mph');
        // The full name, for the tooltip and the column picker, drops it too.
        const eff = labeledColumn(vehicleColumnByKey('tested.efficiency_mi_kwh'), DEFAULT_ASSUMPTIONS, 'imperial', undefined, 'none');
        expect([eff.label, eff.fullLabel]).toEqual(['Tested eff.', 'Tested efficiency']);
    });
});
