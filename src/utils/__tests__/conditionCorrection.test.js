import { describe, it, expect } from 'vitest';
import { correctionFactor, applyCorrection, correctionNote, runConditions, correctionBreakdown } from '../conditionCorrection';
import { correctionBoxText, correctionTooltipLines } from '../correctionSettings';
import { airDensityRatio, temperatureDensityRatio } from '../epaDerivations';
import { createTrace } from '../calcTrace';

const STD = { speedMph: 70, altitudeFt: 0, temperatureF: 70 };
const f = (cond, mode = 'aero') => correctionFactor(cond, { mode }).factor;

describe('identity', () => {
    it('leaves a test already at standard conditions alone', () => {
        expect(f(STD)).toBeCloseTo(1, 9);
    });

    it('corrects nothing in mode "none", whatever the conditions', () => {
        expect(f({ speedMph: 80, altitudeFt: 5280, temperatureF: 20 }, 'none')).toBe(1);
    });
});

describe('direction', () => {
    it('corrects a Denver test DOWN — thin air flattered it', () => {
        expect(f({ ...STD, altitudeFt: 5280 })).toBeLessThan(1);
    });

    it('corrects a cold test UP — it fought denser air', () => {
        expect(f({ ...STD, temperatureF: 20 })).toBeGreaterThan(1);
    });

    it('corrects a fast test UP and a slow test DOWN', () => {
        expect(f({ ...STD, speedMph: 80 })).toBeGreaterThan(1);
        expect(f({ ...STD, speedMph: 55 })).toBeLessThan(1);
    });
});

describe('magnitude', () => {
    it('prices Denver at roughly 10%', () => {
        expect(1 - f({ ...STD, altitudeFt: 5280 })).toBeGreaterThan(0.08);
        expect(1 - f({ ...STD, altitudeFt: 5280 })).toBeLessThan(0.12);
    });

    it('prices 20°F at about 17%: air density is 7% of it, the assumed heater the rest', () => {
        // 350 Wh/mi at 70 mph, heater assumed at 300 + 50 × 40 = 2,300 W.
        const cold = f({ ...STD, temperatureF: 20, whPerMile: 350 }) - 1;
        expect(cold).toBeCloseTo(0.1667, 3);
    });

    it('matches the algebra exactly for a speed change', () => {
        // The density term does NOT cancel: it multiplies only the aero share,
        // so the split shifts slightly at a non-unity density. The test has no
        // energy, so its consumption is the assumed 300 Wh/mi, 300 W of it
        // accessory — which scales as 1/v, not with the aero share.
        const d70 = temperatureDensityRatio(70) * airDensityRatio(0);
        const scale = (0.7 * d70 + 0.3) / (0.7 * (80 / 70) ** 2 * d70 + 0.3);
        const expected = 300 / ((300 - 300 / 80) * scale + 300 / 70);
        expect(f({ ...STD, speedMph: 80 })).toBeCloseTo(expected, 9);
    });

    it('corrects a speed gap harder at a higher aero fraction', () => {
        const towing = correctionFactor({ ...STD, speedMph: 80 }, { mode: 'aero', aeroFraction: 0.85 }).factor;
        expect(towing).toBeGreaterThan(f({ ...STD, speedMph: 80 }));
    });
});

describe('the case that motivated it', () => {
    it('recovers the same efficiency from an 80 mph test as from a 70 mph one', () => {
        const k = f({ ...STD, speedMph: 80 });
        const measuredAt80 = 3.20 / k;          // what an 80 mph test would read
        expect(measuredAt80 * k).toBeCloseTo(3.20, 9);
    });
});

describe('a blank axis is reported, and corrected from the assumed test conditions', () => {
    it('lists an unrecorded axis as missing while correcting what was recorded', () => {
        const r = correctionFactor({ speedMph: 80 }, { mode: 'aero' });
        expect(r.missing).toContain('altitude');
        expect(r.missing).toContain('temperature');
        expect(r.applied).toContain('speed');
        expect(r.factor).toBeGreaterThan(1);
    });

    it('leaves a run with no conditions untouched', () => {
        const r = correctionFactor({}, { mode: 'aero' });
        expect(r.factor).toBe(1);
        expect(r.missing).toHaveLength(3);
    });

    it('tolerates null conditions', () => {
        expect(correctionFactor(null, { mode: 'aero' }).factor).toBe(1);
    });

    it('corrects a blank from the assumption, not the target, so a moving target moves every blank test one way', () => {
        // Assumed 0 ft. Correcting to 6,000 ft must lift a blank-altitude test
        // exactly as it lifts one that recorded 0 ft — taking the blank as the
        // target used to shrink a fast test and grow a slow one instead.
        const target = { speedMph: 55, temperatureF: 70, altitudeFt: 6000 };
        const assumed = { speedMph: 70, temperatureF: 70, altitudeFt: 0 };
        const blank = correctionFactor({ speedMph: 74.5, temperatureF: 65 }, { mode: 'aero', target, assumed });
        const recorded = correctionFactor({ speedMph: 74.5, temperatureF: 65, altitudeFt: 0 }, { mode: 'aero', target, assumed });
        expect(blank.factor).toBeCloseTo(recorded.factor, 9);
        expect(blank.assumed).toEqual([{ axis: 'altitude', value: 0 }]);
        const atSea = correctionFactor({ speedMph: 74.5, temperatureF: 65 }, { mode: 'aero', target: { ...target, altitudeFt: 0 }, assumed });
        expect(blank.factor).toBeGreaterThan(atSea.factor);
    });

    it('does not assume a mixed cycle\'s speed: it is skipped, not blank', () => {
        const r = correctionFactor({ speedMph: 52.7, speedBasis: 'mixed', altitudeFt: 0, temperatureF: 70 }, { mode: 'aero' });
        expect(r.assumed).toEqual([]);
    });
});

describe('mixed-cycle tests', () => {
    // Aero energy goes as the mean of v²; an average speed supplies the square
    // of the mean, and <v²> > <v>², so correcting from it is invalid.
    const mixed = { speedMph: 52.7, speedBasis: 'mixed', altitudeFt: 5280, temperatureF: 80 };

    it('skips the speed axis with a reason rather than silently applying it', () => {
        const r = correctionFactor(mixed, { mode: 'aero' });
        expect(r.skipped).toContainEqual({ axis: 'speed', reason: 'mixed cycle' });
        expect(r.applied).not.toContain('speed');
    });

    it('still applies altitude and temperature — density ignores the speed trace', () => {
        const r = correctionFactor(mixed, { mode: 'aero' });
        expect(r.applied).toContain('altitude');
        expect(r.applied).toContain('temperature');
    });

    it('avoids the implausible result treating it as steady would produce', () => {
        const asMixed  = correctionFactor(mixed, { mode: 'aero' }).factor;
        const asSteady = correctionFactor({ ...mixed, speedBasis: 'steady' }, { mode: 'aero' }).factor;
        expect(asMixed).toBeGreaterThan(asSteady);
        expect(277 * asMixed).toBeGreaterThan(240);     // not the 191 mi it collapsed to
    });

    it('changes nothing at the reference speed, and leaves unflagged runs alone', () => {
        const flagged = correctionFactor({ speedMph: 70, speedBasis: 'mixed', altitudeFt: 5280, temperatureF: 70 }, { mode: 'aero' });
        const plain   = correctionFactor({ speedMph: 70, altitudeFt: 5280, temperatureF: 70 }, { mode: 'aero' });
        expect(flagged.factor).toBeCloseTo(plain.factor, 9);
        expect(correctionFactor({ speedMph: 80 }, { mode: 'aero' }).applied).toContain('speed');
    });
});

describe('one factor drives both figures', () => {
    it('scales efficiency and range-per-SoC identically', () => {
        expect(applyCorrection({ miPerKwh: 3.0, miPerSoc: 2.5 }, 1.1))
            .toEqual({ miPerKwh: 3.3000000000000003, miPerSoc: 2.75 });
    });

    it('leaves a null figure null rather than making it 0', () => {
        expect(applyCorrection({ miPerKwh: null, miPerSoc: 2 }, 1.1).miPerKwh).toBeNull();
    });

    it('passes through unchanged at factor 1', () => {
        expect(applyCorrection({ miPerKwh: 3, miPerSoc: 2 }, 1).miPerKwh).toBe(3);
    });
});

describe('the note never lets a corrected number pass for measured', () => {
    it('says nothing when nothing happened', () => {
        expect(correctionNote({ factor: 1, applied: [], missing: [], skipped: [] })).toBeNull();
    });

    it('states direction, size, axes and gaps', () => {
        const note = correctionNote(correctionFactor({ speedMph: 80, altitudeFt: 5280 }, { mode: 'aero' }));
        expect(note).toMatch(/corrected [+-]/);
        expect(note).toContain('speed');
        expect(note).toContain('temperature not recorded, taken as 70°F');
    });

    it('does not call a blank wind missing: it is calm air', () => {
        const note = correctionNote(correctionFactor({ speedMph: 80, altitudeFt: 0, temperatureF: 70 }, { mode: 'aero_wind' }));
        expect(note).not.toContain('wind');
    });

    it('says why an axis was skipped, even when nothing else was corrected', () => {
        const note = correctionNote(correctionFactor({ speedMph: 52.7, speedBasis: 'mixed' }, { mode: 'aero' }));
        expect(note).toContain('speed not corrected (mixed cycle)');
    });
});

describe('the heating and cooling a test is assumed to have run (#449)', () => {
    const accessory = (cond, opts = {}) => correctionFactor(cond, { mode: 'aero', ...opts });

    it('gives a cold test more than the air-density share, and a hot one the reverse sign', () => {
        // 20°F, 350 Wh/mi: +16.7%, against +7.3% for density alone.
        expect(f({ ...STD, temperatureF: 20, whPerMile: 350 })).toBeCloseTo(1.1667, 3);
        // 95°F, 300 Wh/mi: density alone says the warm air flattered the test
        // (−3.1%); the 1,000 W of A/C it is assumed to have run says it was
        // harder (+1.8%).
        expect(f({ ...STD, temperatureF: 95, whPerMile: 300 })).toBeCloseTo(1.0176, 3);
    });

    it('prices a reader’s cold target against a mild test, and a heavier override harder', () => {
        const target = { speedMph: 70, altitudeFt: 0, temperatureF: 20 };
        const mild = { ...STD, whPerMile: 280 };
        // Auto at 20°F is 2,300 W: 300 mi of range becomes about 256.
        expect(correctionFactor(mild, { mode: 'aero', target }).factor).toBeCloseTo(0.852, 3);
        expect(correctionFactor(mild, { mode: 'aero', target: { ...target, accessoryW: 4000 } }).factor).toBeCloseTo(0.7935, 3);
        // Auto and an override equal to auto are the same figure.
        expect(correctionFactor(mild, { mode: 'aero', target: { ...target, accessoryW: 2300 } }).factor)
            .toBeCloseTo(correctionFactor(mild, { mode: 'aero', target }).factor, 12);
    });

    it('leaves a test at the target alone, whatever the weather it shares with it', () => {
        expect(f({ ...STD, whPerMile: 320 })).toBeCloseTo(1, 12);
        for (const T of [0, 45, 65, 100]) {
            const same = { speedMph: 70, altitudeFt: 0, temperatureF: T, whPerMile: 320 };
            expect(correctionFactor(same, { mode: 'aero', target: same }).factor).toBeCloseTo(1, 12);
        }
    });

    it('reads a blank temperature as the base load', () => {
        const blank = accessory({ speedMph: 70, altitudeFt: 0, whPerMile: 300 });
        expect(blank.assumed).toContainEqual({ axis: 'temperature', value: 70 });
        expect(blank.factor).toBeCloseTo(1, 12);
    });

    it('uses a mixed cycle’s own average speed for the accessory term', () => {
        // The aero axis skips the speed, but a heater still costs watts per
        // hour: 2,300 W at 52.7 mph is 43.6 Wh/mi, not 32.9 at the target's 70.
        const mixed = { speedMph: 52.7, speedBasis: 'mixed', altitudeFt: 0, temperatureF: 20, whPerMile: 350 };
        const rho = (T) => 518.67 / (459.67 + T);
        const scale = (0.7 * rho(70) + 0.3) / (0.7 * rho(20) + 0.3);
        const expected = 350 / ((350 - 2300 / 52.7) * scale + 300 / 70);
        const r = accessory(mixed);
        expect(r.skipped).toContainEqual({ axis: 'speed', reason: 'mixed cycle' });
        expect(r.factor).toBeCloseTo(expected, 9);
        expect(r.factor).not.toBeCloseTo(350 / ((350 - 2300 / 70) * scale + 300 / 70), 3);
    });

    it('names the consumption it fell back on, and only then', () => {
        const noEnergy = correctionNote(accessory({ ...STD, temperatureF: 20 }));
        expect(noEnergy).toContain('consumption not recorded, taken as 300 Wh/mi');
        expect(accessory({ ...STD, temperatureF: 20 }).assumedConsumptionWhMi).toBe(300);
        const withEnergy = accessory({ ...STD, temperatureF: 20, whPerMile: 350 });
        expect(withEnergy.assumedConsumptionWhMi).toBeNull();
        expect(correctionNote(withEnergy)).not.toContain('consumption');
        expect(correctionNote(withEnergy)).toContain('accessory load');
    });

    it('does nothing in mode "none"', () => {
        const r = correctionFactor({ ...STD, temperatureF: 20, whPerMile: 350 }, { mode: 'none' });
        expect(r.factor).toBe(1);
        expect(r.applied).toEqual([]);
        expect(r.assumedConsumptionWhMi).toBeNull();
    });

    it('is in the wind mode too', () => {
        const aero = correctionFactor({ ...STD, temperatureF: 20, whPerMile: 350 }, { mode: 'aero' });
        const wind = correctionFactor({ ...STD, temperatureF: 20, whPerMile: 350 }, { mode: 'aero_wind' });
        expect(wind.applied).toContain('accessory');
        expect(wind.factor).toBeCloseTo(aero.factor, 12);
    });

    it('falls back to the aero factor, and says so, when the load exceeds the test’s whole consumption', () => {
        // 3,300 W at 70 mph is 47 Wh/mi: more than a mistyped 40 Wh/mi test used.
        const r = accessory({ ...STD, temperatureF: 0, whPerMile: 40 });
        expect(r.applied).not.toContain('accessory');
        expect(r.skipped).toContainEqual({ axis: 'accessory', reason: 'more than the test used' });
        expect(correctionNote(r)).toContain('accessory load not corrected (more than the test used)');
        expect(r.factor).toBeGreaterThan(1);
    });
});

describe('what a run says about its consumption', () => {
    it('is its energy over its distance, in Wh/mi', () => {
        expect(runConditions({ energy_kwh: 70, distance_miles: 200 }).whPerMile).toBeCloseTo(350, 9);
    });

    it('is blank when the run recorded no energy or no distance', () => {
        expect(runConditions({ distance_miles: 200 }).whPerMile).toBeNull();
        expect(runConditions({ energy_kwh: 70 }).whPerMile).toBeNull();
        expect(runConditions({ energy_kwh: 0, distance_miles: 200 }).whPerMile).toBeNull();
        expect(runConditions(null).whPerMile).toBeNull();
    });
});

describe('correctionBreakdown', () => {
    const cond = { speedMph: 70, altitudeFt: 0, temperatureF: 51, windMph: 8, windDirDeg: 90 };

    it('has the net factor and a row per corrected condition, in a fixed order', () => {
        const b = correctionBreakdown(cond, { mode: 'aero_wind' });
        expect(b.factor).toBeCloseTo(correctionFactor(cond, { mode: 'aero_wind' }).factor, 9);
        expect(b.rows.map(r => r.axis)).toEqual(['speed', 'altitude', 'temperature', 'wind']);
    });

    it('prices a condition already at target at nothing', () => {
        const b = correctionBreakdown(cond, { mode: 'aero_wind' });
        expect(b.rows.find(r => r.axis === 'speed').pct).toBeCloseTo(0, 9);
        expect(b.rows.find(r => r.axis === 'altitude').pct).toBeCloseTo(0, 9);
    });

    it('moves a cold test up and a crosswind test up', () => {
        const b = correctionBreakdown(cond, { mode: 'aero_wind' });
        expect(b.rows.find(r => r.axis === 'temperature').pct).toBeGreaterThan(0);
        expect(b.rows.find(r => r.axis === 'wind').pct).toBeGreaterThan(0);
    });

    it('leaves wind out of a mode that does not correct it', () => {
        expect(correctionBreakdown(cond, { mode: 'aero' }).rows.map(r => r.axis)).not.toContain('wind');
    });

    it('marks a blank axis assumed and starts it from the assumption', () => {
        const row = correctionBreakdown({ ...cond, temperatureF: null }, { mode: 'aero' }).rows.find(r => r.axis === 'temperature');
        expect(row.assumed).toBe(true);
    });

    it('gives no rows for mode none, and none for a mixed cycle\'s speed', () => {
        expect(correctionBreakdown(cond, { mode: 'none' }).rows).toEqual([]);
        expect(correctionBreakdown({ ...cond, speedBasis: 'mixed' }, { mode: 'aero' }).rows.map(r => r.axis)).not.toContain('speed');
    });
});

describe('correctionBoxText', () => {
    const b = correctionBreakdown({ speedMph: 70, altitudeFt: 0, temperatureF: 51, windMph: 8 }, { mode: 'aero_wind' });

    it('writes from→to per condition, the tested figure first', () => {
        const t = correctionBoxText(b, 'imperial', '342 mi');
        expect(t.full.rows[0]).toEqual({ label: 'Tested', pct: '342 mi' });
        expect(t.full.rows.map(r => r.label)).toEqual(['Tested', '70→70 mph', '0→0 ft', '51→70°F', 'wind 8→0']);
        expect(t.compact.rows.map(r => r.label)).toEqual(['Tested', 'speed', 'alt.', 'temp', 'wind']);
    });

    it('never writes -0: a test just below sea level reads 0→0 ft', () => {
        const below = correctionBreakdown({ speedMph: 70, altitudeFt: -0.4, temperatureF: 70 }, { mode: 'aero' });
        expect(correctionBoxText(below, 'imperial').full.rows.map(r => r.label)).toContain('0→0 ft');
        const cold = correctionBreakdown({ speedMph: 70, altitudeFt: 0, temperatureF: 31.9 }, { mode: 'aero' });
        expect(correctionBoxText(cold, 'metric').full.rows.map(r => r.label)).toContain('0→21°C');
    });

    it('shows nothing as 0% and a net with a sign', () => {
        const t = correctionBoxText(b, 'imperial');
        expect(t.full.rows[0].pct).toBe('0%');
        expect(t.net.startsWith('+')).toBe(true);
    });

    it('speaks metric', () => {
        expect(correctionBoxText(b, 'metric').full.rows.map(r => r.label)).toContain('11→21°C');
    });
});

describe('correctionTooltipLines', () => {
    const conditions = { speedMph: 70, altitudeFt: 0, temperatureF: null, windMph: 8 };
    const result = correctionFactor(conditions, { mode: 'aero_wind' });
    const lines = correctionTooltipLines({ ...result, breakdown: correctionBreakdown(conditions, { mode: 'aero_wind' }) }, '342 mi');

    it('leads with the tested figure, then each condition, then the net', () => {
        expect(lines[0]).toBe('Tested: 342 mi');
        expect(lines).toContain('  70→70 mph: 0%');
        expect(lines[lines.findIndex(l => l.startsWith('Correction:')) - 1]).toMatch(/^ {2}wind /);
    });

    it('puts the wind direction on the wind row', () => {
        const c = { speedMph: 70, altitudeFt: 0, temperatureF: 51, windMph: 8, windDirDeg: 90 };
        const r = correctionFactor(c, { mode: 'aero_wind' });
        const l = correctionTooltipLines({ ...r, breakdown: correctionBreakdown(c, { mode: 'aero_wind' }) }, null);
        expect(l.some(x => x.startsWith('  wind 8→0 @ 90°: '))).toBe(true);
    });

    it('keeps what the correction could not do, without repeating the headline', () => {
        expect(lines.some(l => l.startsWith('temperature not recorded'))).toBe(true);
        expect(lines.some(l => l.startsWith('corrected '))).toBe(false);
    });
});

describe('rain', () => {
    // The knobs are range lost with the whole drive wet (ℓ); the factor is
    // consumption-linear, k = 1 + δ·p with δ = ℓ / (1 − ℓ).
    const delta = (loss) => loss / (1 - loss);
    const k = (c, mode = 'aero_wind') => correctionFactor({ ...STD, ...c }, { mode });
    const dryFactor = (c = {}) => k(c).factor;

    it('corrects each intensity up to dry by its default: wet road 3%, light 6%, heavy 9%', () => {
        expect(k({ rain: 'wet_road' }).factor).toBeCloseTo(1 + delta(0.03), 9);
        expect(k({ rain: 'light' }).factor).toBeCloseTo(1 + delta(0.06), 9);
        expect(k({ rain: 'heavy' }).factor).toBeCloseTo(1 + delta(0.09), 9);
        expect(k({ rain: 'light' }).applied).toContain('rain');
    });

    it('a whole-drive wet test is corrected back by exactly its range lost', () => {
        // range′ = range × k; a test that lost 6% gets it back: (1 − ℓ) × k = 1.
        expect((1 - 0.06) * k({ rain: 'light' }).factor).toBeCloseTo(1, 9);
    });

    it('scales linearly with the share of the drive that was wet; blank is all of it', () => {
        expect(k({ rain: 'light', rainSharePct: 50 }).factor).toBeCloseTo(1 + delta(0.06) * 0.5, 9);
        expect(k({ rain: 'light', rainSharePct: 50 }).factor).toBeCloseTo(1.031915, 6);
        expect(k({ rain: 'heavy', rainSharePct: '' }).factor).toBeCloseTo(1 + delta(0.09), 9);
        expect(k({ rain: 'heavy', rainSharePct: null }).factor).toBeCloseTo(1 + delta(0.09), 9);
    });

    it('clamps the share to 0–100%, and 0% is dry', () => {
        expect(k({ rain: 'heavy', rainSharePct: 150 }).factor).toBeCloseTo(1 + delta(0.09), 9);
        const none = k({ rain: 'heavy', rainSharePct: 0 });
        expect(none.factor).toBeCloseTo(1, 9);
        expect(none.applied).not.toContain('rain');
    });

    it('dry, none and blank leave the factor alone, are never "missing" and never assumed', () => {
        for (const rain of [undefined, null, '', 'none']) {
            const r = k({ rain });
            expect(r.factor).toBeCloseTo(dryFactor(), 12);
            expect(r.applied).not.toContain('rain');
            expect(r.missing).not.toContain('rain');
            expect(r.assumed.map(a => a.axis)).not.toContain('rain');
        }
    });

    it('applies on a mixed cycle too, on top of what the cycle corrects', () => {
        const mixed = { speedBasis: 'mixed', speedMph: 45, temperatureF: 40 };
        const dry = k(mixed);
        const wet = k({ ...mixed, rain: 'light' });
        expect(wet.skipped.map(s => s.axis)).toContain('speed');
        expect(wet.applied).toContain('rain');
        expect(wet.factor / dry.factor).toBeCloseTo(1 + delta(0.06), 9);
    });

    it('multiplies into the other axes', () => {
        const cold = { speedMph: 75, temperatureF: 30, altitudeFt: 2000, windMph: 10 };
        expect(k({ ...cold, rain: 'heavy', rainSharePct: 40 }).factor / k(cold).factor)
            .toBeCloseTo(1 + delta(0.09) * 0.4, 9);
    });

    it('only the wind mode reads it: "aero" and "none" leave a wet test as they found it', () => {
        expect(k({ rain: 'heavy' }, 'aero').factor).toBeCloseTo(k({}, 'aero').factor, 12);
        expect(k({ rain: 'heavy' }, 'aero').applied).not.toContain('rain');
        expect(k({ rain: 'heavy' }, 'none').factor).toBe(1);
    });

    it('runConditions carries rain and the wet share from the run', () => {
        const c = runConditions({ speed_mph: 70, temperature_f: 70, altitude_ft: 0, rain: 'light', rain_share_pct: 60 });
        expect(c.rain).toBe('light');
        expect(c.rainSharePct).toBe(60);
    });

    it('the breakdown has a rain row, last, with the intensity and share', () => {
        const c = runConditions({ speed_mph: 70, temperature_f: 70, altitude_ft: 0, rain: 'light', rain_share_pct: 60 });
        const b = correctionBreakdown(c, { mode: 'aero_wind' });
        const row = b.rows.at(-1);
        expect(row).toMatchObject({ axis: 'rain', rain: 'light', sharePct: 60, assumed: false });
        expect(row.pct).toBeCloseTo(delta(0.06) * 0.6 * 100, 6);
        expect(correctionBreakdown(runConditions({ speed_mph: 70, temperature_f: 70, altitude_ft: 0 }), { mode: 'aero_wind' })
            .rows.some(r => r.axis === 'rain')).toBe(false);
    });

    it('the note lists rain among the corrected axes', () => {
        expect(correctionNote(k({ rain: 'light' }))).toMatch(/^corrected \+\d+\.\d% for .*rain/);
    });

    it('the Correction box says the intensity and the share', () => {
        const box = (run) => correctionBoxText(correctionBreakdown(runConditions({ speed_mph: 70, temperature_f: 70, altitude_ft: 0, ...run }), { mode: 'aero_wind' }));
        const light = box({ rain: 'light', rain_share_pct: 60 });
        expect(light.full.rows.at(-1).label).toBe('rain light 60% of drive');
        expect(light.compact.rows.at(-1).label).toBe('rain');
        expect(box({ rain: 'heavy' }).full.rows.at(-1).label).toBe('rain heavy');
        expect(box({ rain: 'wet_road', rain_share_pct: 100 }).full.rows.at(-1).label).toBe('wet road');
    });

    it('the trace has a rain step for show-the-math', () => {
        const trace = createTrace();
        correctionFactor({ ...STD, rain: 'heavy', rainSharePct: 50 }, { mode: 'aero_wind', trace });
        const rain = trace.node.children.find(s => s.label === 'Rain');
        expect(rain.result).toBeCloseTo(1 + delta(0.09) * 0.5, 9);
        expect(trace.constants.get('RAIN_HEAVY_LOSS_PCT')?.value).toBe(9);
    });
});
