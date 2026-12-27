import { describe, it, expect } from 'vitest';
import { speedFromTime, timeFromSpeed, effectiveAvgSpeed, effectiveDriveTime, fmtMinutes } from '../runPace';

describe('runPace', () => {
    it('computes each from distance and the other', () => {
        expect(speedFromTime(120, 120)).toBeCloseTo(60);
        expect(timeFromSpeed(120, 60)).toBeCloseTo(120);
        expect(speedFromTime(120, '')).toBeNull();
        expect(timeFromSpeed(0, 60)).toBeNull();
    });
    it('entered average speed beats the computed one', () => {
        const run = { distance_miles: 120, drive_time_min: 120, avg_speed_mph: 64 };
        expect(effectiveAvgSpeed(run)).toEqual({ value: 64, computed: false });
    });
    it('falls back to computed when one is blank', () => {
        expect(effectiveAvgSpeed({ distance_miles: 120, drive_time_min: 120 })).toEqual({ value: 60, computed: true });
        expect(effectiveDriveTime({ distance_miles: 120, avg_speed_mph: 60 })).toEqual({ value: 120, computed: true });
        expect(effectiveDriveTime({ distance_miles: 120, avg_speed_mph: 60, drive_time_min: 118 }).computed).toBe(false);
        expect(effectiveAvgSpeed({})).toBeNull();
    });
    it('formats minutes', () => {
        expect(fmtMinutes(42)).toBe('42 min');
        expect(fmtMinutes(95)).toBe('1 h 35 min');
    });
});

import { fullChargeRangeMi, estimatedEnergyKwh } from '../testedRange';

describe('full charge range and estimated energy', () => {
    const run = { distance_miles: 145, start_soc: 100, end_soc: 12 };
    it('scales distance to a full pack, only for a practical window', () => {
        expect(fullChargeRangeMi(run)).toBeCloseTo(164.77, 1);
        expect(fullChargeRangeMi({ distance_miles: 50, start_soc: 56, end_soc: 10 })).toBeNull();
        expect(fullChargeRangeMi({ start_soc: 100, end_soc: 12 })).toBeNull();
    });
    it('estimates energy from window × capacity', () => {
        expect(estimatedEnergyKwh(run, { socWindowKwh: 80 }).kwh).toBeCloseTo(70.4);
        expect(estimatedEnergyKwh(run, {})).toBeNull();
    });
});

import { toMiPerKwh, fromMiPerKwh, energyToSave, efficiencyFromEnergy } from '../runEfficiency';

describe('runEfficiency', () => {
    it('round-trips every unit', () => {
        for (const u of ['mi_kwh', 'wh_mi', 'km_kwh', 'wh_km', 'kwh_100km']) {
            expect(toMiPerKwh(fromMiPerKwh(3.2, u), u)).toBeCloseTo(3.2);
        }
    });
    it('reads the source sheet: 214 Wh/km is 344 Wh/mi', () => {
        expect(fromMiPerKwh(toMiPerKwh(214, 'wh_km'), 'wh_mi')).toBeCloseTo(344.4, 0);
        expect(efficiencyFromEnergy(144.2, 49.65)).toBeCloseTo(2.904, 2);
    });
    it('entered energy wins; else computed from efficiency; else null', () => {
        expect(energyToSave({ energyKwh: '49.65', distanceMiles: 144.2, efficiencyMiKwh: 3 })).toBe(49.65);
        expect(energyToSave({ energyKwh: '', distanceMiles: 150, efficiencyMiKwh: 3 })).toBe(50);
        expect(energyToSave({ energyKwh: '', distanceMiles: 150 })).toBeNull();
    });
});
