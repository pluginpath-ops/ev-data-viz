/**
 * The one measured range figure a vehicle card can honestly show.
 *
 * ── What this deliberately does NOT do ──────────────────────────────────────
 *
 * It does not compare the figure to EPA. The design handoff's card carried a
 * `RANGE · TESTED vs EPA  −8.5%` row, and that number cannot go on the front
 * page of this site:
 *
 *   1. It is not comparable card to card. One vehicle's default range test is
 *      70 mph at 72 °F, another's is 65 mph at 34 °F, and a grid of percentages
 *      invites exactly the comparison those conditions forbid. The whole
 *      condition-correction subsystem exists because raw figures are not
 *      comparable.
 *   2. It is an editorial claim. The same handoff argues that best-in-row must
 *      default OFF because marking a winner "would assert an editorial position
 *      the data doesn't support" — a headline percentage on every card is that
 *      assertion promoted to the home screen.
 *   3. The correction that would earn it is not ratified: AERO_FRACTION is
 *      still an unsettled constant.
 *
 * So the figure is reported WITH the conditions that produced it, and the
 * reader draws the conclusion. That is the difference between publishing a
 * measurement and publishing a verdict.
 *
 * ── The SoC window, and scaling ─────────────────────────────────────────────
 *
 * `distance_miles` is the distance covered over the run's OWN state-of-charge
 * window, not the vehicle's range. A test from 100% to 0% reports both; a test
 * over 80→10% reports 70% of a pack — and the EPA figure sitting beside it on
 * the same card is a full-pack number, so the two are not comparable as they
 * stand.
 *
 * So an adequately characterized window IS scaled to 100%, and the figure is
 * marked as scaled wherever it is shown. That is a deliberate trade and it
 * should be named: scaling assumes consumption is FLAT across the pack, which
 * it is not exactly. The error is small over a wide window and grows as the
 * window narrows, which is precisely why scaling is gated on
 * `coversPracticalPack` rather than applied to anything with two SoC readings.
 *
 * A window too narrow to characterize the pack is NOT scaled. Multiplying a
 * 56→10% test by 2.17 would not be a measurement with a caveat, it would be a
 * guess with a decimal point. Those are reported as measured, with the window
 * named, and the reader is told the test cannot answer the question.
 */
import { isListed, isExcluded } from './runListing';
import { defaultRangeRun, miPerKwhFrom } from './rangeSource';
import { speedBasisNote } from './unitConversions';
import { TEST_PACK_VS_EPA_PCT } from '../constants/epa';
import { val } from './calcTrace';

/**
 * How much of the pack a run actually covered, as a percentage, or null when
 * the run does not say.
 */
export function socWindow(run) {
    const start = run?.start_soc;
    const end = run?.end_soc;
    if (start == null || end == null) return null;
    const span = Math.abs(start - end);
    return span > 0 ? span : null;
}

/**
 * What counts as an adequately characterized test.
 *
 * ANCHORED AT BOTH ENDS, rather than a minimum span, and the difference
 * matters. A bare span cannot tell 100→15 (stopped a little early, 85 points)
 * from 90→20 (missed the top AND the bottom of the pack, 70 points) from 56→10
 * (only ever saw the middle, 46 points). Anchoring says what the test actually
 * has to have seen: the top of the pack, and the bottom of the usable range.
 *
 * The corpus arrives in three shapes, and the rule is drawn to sort them:
 *
 *   · 100→0, or at least to single digits — the full tests
 *   · the "10% challenge" — driven down to 10% from wherever the car happened
 *     to be, so the START is whatever it was, often well under 80
 *   · one-off tests at assorted speeds, with no consistent window at all
 *
 * 80→10 is the practical driving band and characterizes a vehicle adequately.
 * 56→10 saw half a pack. Both end at 10; only one is a test you can report a
 * figure from — which is why the START bound is the one doing the real work.
 *
 * See WIDE_SPAN_MIN_PCT below for the second clause, and why anchoring alone is
 * not enough.
 */
export const WINDOW_START_MIN_PCT = 80;
export const WINDOW_END_MAX_PCT = 10;

/**
 * The second way a test can be adequate: it simply saw most of the pack.
 *
 * Anchoring alone rejects 100→15 — a real shape in the corpus, 85 points of
 * coverage including the entire top of the pack, where most driving happens —
 * while accepting 80→10 at 70 points. That is the wrong way round, and the
 * cause is that anchoring answers "did it see the right PARTS" and says nothing
 * about "did it see ENOUGH". Both questions are worth asking, so both are.
 *
 * 85 rather than 80, so that 90→20 — anchored at neither end and the weakest of
 * the four shapes — still fails on both counts.
 */
export const WIDE_SPAN_MIN_PCT = 85;

/**
 * A window this wide is near enough to a full pack that its distance IS the
 * vehicle's range, rather than a distance over part of one.
 *
 * 95 rather than 100 because a real full-pack test rarely ends at a clean zero
 * — a car driven to shutdown reports 3% as often as 0% — and treating 97→2 as
 * "not a range" would discard the best tests in the corpus on a technicality.
 */
export const FULL_WINDOW_MIN_PCT = 95;

/**
 * Did this run see the top of the pack and the bottom of the usable range?
 *
 * Direction-agnostic: a range test discharges, but nothing stops a row storing
 * its window either way round, and a rule that silently inverted would be worse
 * than one that errs.
 */
export function coversPracticalPack(run) {
    const a = run?.start_soc;
    const b = run?.end_soc;
    if (a == null || b == null) return false;
    const hi = Math.max(a, b);
    const lo = Math.min(a, b);

    // Did it see the right parts of the pack?
    const anchored = hi >= WINDOW_START_MIN_PCT && lo <= WINDOW_END_MAX_PCT;
    // Or, failing that, did it simply see enough of it?
    const wide = (hi - lo) >= WIDE_SPAN_MIN_PCT;
    return anchored || wide;
}

/**
 * The range test a vehicle's tested figures come from — on its card, and in
 * the vehicle table's Tested range and Tested efficiency columns (#335). One
 * rule for both, so the card and the table never show two different tests.
 *
 *   1. the curator's default range test. `is_default` is scoped per kind
 *      (migrations 046, 049/050), so this is a deliberate choice for range,
 *      independent of the charging default. Choosing it is the curator saying
 *      "these are the conditions to report", and it wins even over a newer
 *      full-pack test.
 *   2. the newest full-pack test
 *   3. the newest adequately characterized one (coversPracticalPack)
 *   4. whatever defaultRangeRun resolves to — the newest usable test, partial
 *      window and all: some evidence, correctly qualified, beats none.
 *
 * Without a curated default, a full-pack test beats a newer partial one. Newest
 * is the right rule for a chart series, where the reader picked the run; it is
 * the wrong one for a summary. A vehicle whose latest test covered 56→10% would
 * show 99 mi beside a 327 mi EPA figure, and a reader glancing down a column
 * reads that as a catastrophic result rather than as a partial window.
 */
export function reportedRangeRun(vehicle) {
    return reportedRangeChoice(vehicle).run;
}

/** Why the reported range test was the one chosen, as a reader is told it. */
export const REPORTED_RANGE_REASON = {
    default:        'The curator’s default range test',
    'full-pack':    'The newest full-pack test',
    representative: 'The newest test that saw most of the pack',
    newest:         'The newest test — none saw enough of the pack to report a range',
};

/** reportedRangeRun, with which rule chose it (a key of REPORTED_RANGE_REASON). */
export function reportedRangeChoice(vehicle, trace = null) {
    const choice = pickReportedRange(vehicle);
    trace?.note(choice.run
        ? `The reported range test: ${choice.run.name ?? `test ${choice.run.id}`}. ${REPORTED_RANGE_REASON[choice.reason]}`
        : 'No usable range test');
    return choice;
}

function pickReportedRange(vehicle) {
    // A quoted figure names one test, so a listed one a reader can find, and
    // never one kept out of the figures (#394, utils/runListing).
    const usable = (vehicle?.runs || []).filter(r => r.distance_miles > 0 && isListed(r) && !isExcluded(r));
    const curated = usable.find(r => r.isDefault || r.is_default);
    if (curated) return { run: curated, reason: 'default' };
    const byNewest = (a, b) => new Date(b.date) - new Date(a.date);
    const fullPack = usable
        .filter(r => { const w = socWindow(r); return w != null && w >= FULL_WINDOW_MIN_PCT; })
        .sort(byNewest);
    if (fullPack[0]) return { run: fullPack[0], reason: 'full-pack' };
    const representative = usable.filter(coversPracticalPack).sort(byNewest);
    if (representative[0]) return { run: representative[0], reason: 'representative' };
    const fallback = defaultRangeRun(vehicle);
    return { run: fallback, reason: fallback ? 'newest' : null };
}

/**
 * The card's tested-range line, or null when the vehicle has no usable range
 * test.
 *
 * @returns {{
 *   run: object, distanceMi: number, fullPackMi: number|null, isScaled: boolean,
 *   isRepresentative: boolean, isFullPack: boolean, windowPct: number|null,
 *   startSoc: number|null, endSoc: number|null,
 *   speedMph: number|null, temperatureF: number|null, speedNote: string|null,
 * }|null}
 */
export function testedRangeSummary(vehicle, trace = null) {
    const { run, reason } = reportedRangeChoice(vehicle, trace);
    if (!run) return null;

    const distanceMi = run.distance_miles;
    if (distanceMi == null || !(distanceMi > 0)) return null;

    const windowPct = socWindow(run);
    const isRepresentative = coversPracticalPack(run);

    // Linear in state of charge. See the header: the assumption is why this is
    // gated on an adequate window rather than applied to any two SoC readings.
    const fullPackMi = isRepresentative && windowPct
        ? Math.round((distanceMi * 100 / windowPct) * 10) / 10
        : null;
    // Half a mile, so a 97→2 test is not annotated for a rounding difference
    // while a 100→15 one is.
    const isScaled = fullPackMi != null && Math.abs(fullPackMi - distanceMi) >= 0.5;
    if (trace) {
        if (fullPackMi != null) {
            trace.step('Scaled to a full pack', {
                formula: 'R = round(d × 100 / ΔSoC, 0.1)',
                values: { d: val(distanceMi, 'mi', 'data'), ΔSoC: val(windowPct, '%', 'data') },
                result: fullPackMi, unit: 'mi', note: 'linear in SoC; only for a test that covered the practical pack',
            });
        } else {
            trace.note(windowPct != null && windowPct >= FULL_WINDOW_MIN_PCT
                ? 'A full-pack test: its distance is the range'
                : `Window ${windowPct ?? 'not recorded'}${windowPct != null ? '%' : ''}: too narrow to scale, so no range is reported`, { assumed: false });
        }
    }

    return {
        run,
        reason,
        distanceMi,
        // Two separate questions, and conflating them is what the old single
        // threshold did:
        //   isRepresentative — did the test see enough of the pack to be worth
        //     reporting at all?
        //   isFullPack — is its distance the vehicle's RANGE, or a distance
        //     over part of one?
        // An 80→10 test is the first and not the second.
        //
        // A missing window is neither. An unstated window is an unknown one,
        // and treating it as adequate would be the same invention this module
        // exists to avoid.
        isRepresentative,
        isFullPack: windowPct != null && windowPct >= FULL_WINDOW_MIN_PCT,
        // Scaled to a full pack, so the figure is comparable to the EPA number
        // beside it. Null when the window is unknown or too narrow to scale
        // from — see the header for why that gate exists.
        fullPackMi,
        isScaled,
        windowPct,
        startSoc: run.start_soc ?? null,
        endSoc: run.end_soc ?? null,
        speedMph: run.speed_mph ?? null,
        temperatureF: run.temperature_f ?? null,
        // A held 70 mph and a mixed cycle averaging 70 mph are different tests.
        // Wherever this site prints a test speed it prints this beside it.
        speedNote: speedBasisNote(run),
    };
}

/**
 * The vehicle's tested efficiency, from the same test its tested range comes
 * from (reportedRangeRun), or null.
 *
 * Measured energy first; without it, the SoC window priced at the vehicle's
 * capacity, which is an estimate and says so (`estimated`). Unlike a range, an
 * efficiency needs no full pack — miles per kWh over 56→10% is still miles per
 * kWh — so a narrow window is reported, with the window named.
 *
 * @returns {{ run, miPerKwh: number, estimated: boolean, windowPct: number|null,
 *             isRepresentative: boolean, startSoc, endSoc, speedMph, temperatureF,
 *             speedNote: string|null }|null}
 */
export function testedEfficiency(vehicle, trace = null) {
    const { run, reason } = reportedRangeChoice(vehicle, trace);
    if (!run) return null;
    const { miPerKwh, method } = miPerKwhFrom(run, vehicle?.socWindowKwh, trace);
    if (!(miPerKwh > 0) || !Number.isFinite(miPerKwh)) return null;
    return {
        run,
        reason,
        miPerKwh,
        estimated: method === 'soc-delta-estimate',
        windowPct: socWindow(run),
        isRepresentative: coversPracticalPack(run),
        startSoc: run.start_soc ?? null,
        endSoc: run.end_soc ?? null,
        speedMph: run.speed_mph ?? null,
        temperatureF: run.temperature_f ?? null,
        speedNote: speedBasisNote(run),
    };
}

/**
 * What the reported range test says about the pack against a new one (#431
 * follow-up): the range the car would reach with its new-car capacity, and the
 * share of that capacity it still delivers. Worked out when drawn, never stored.
 *
 *     when-new range     = tested mi/kWh × the car's own 0–100% energy
 *     capacity retention = the energy this test implies for a full pack
 *                          (energy used ÷ the window it covered) ÷ that same energy
 *
 * Efficiency does not depend on how big or how worn the pack is, so two cars
 * with the same efficiency and a 7% gap in range differ by 7% in what the pack
 * holds. That is the whole idea.
 *
 * Four guards, each there to stop a figure that only restates the test or
 * reads as more than it is (the fourth is CAPACITY_RETENTION_SHOWN_BELOW):
 *
 *   · MEASURED energy only. Without `energy_kwh`, miPerKwhFrom prices the SoC
 *     window at the very capacity this compares against, so retention would be
 *     100% by construction.
 *   · A window that covers the practical pack (coversPracticalPack). Efficiency
 *     over 56→10% is real, but the energy of a full pack inferred from it is not.
 *   · A capacity that is a new pack's own: EPA tested, or the manufacturer's
 *     Usable. Gross and estimated read high, which would charge a healthy car
 *     with a fade it does not have.
 *
 * Raw here and on the card. The vehicle table corrects it (and the tested
 * range and efficiency beside it) to the reader's conditions, one factor for
 * all three, so the when-new range stays on the same footing as the tested range.
 *
 * @returns {{ run: object, whenNewMi: number, testedMi: number, retention: number,
 *             impliedKwh: number, capacityKwh: number, capacityBasis: string }|null}
 *   `retention` is a ratio — 0.93, and above 1 when the pack beats the figure.
 */
export const WHEN_NEW_CAPACITY_BASES = ['epa-tested', 'usable'];

/**
 * Said only when the pack is this far down. Within it, a test's own scatter —
 * temperature, a headwind, a few percent of SoC reading — is as large as any
 * real fade, and a "97% capacity retention" on every card would be noise
 * presented as a measurement. Five points is where a difference starts to be
 * something a reader could act on, and what the Model Y comparison (about 7%)
 * that prompted this cleared.
 */
export const CAPACITY_RETENTION_SHOWN_BELOW = 0.95;

/**
 * The pack a range test implies: its measured energy over the SoC it used,
 * scaled to 100%. 30.0 kWh over 80→45% is 85.7 kWh.
 *
 * Measured energy only, and only a test that saw the practical pack
 * (coversPracticalPack) — the same two guards as the when-new range, for the
 * same reasons. Null otherwise.
 */
export function impliedPackKwh(run) {
    if (!(run?.energy_kwh > 0) || !coversPracticalPack(run)) return null;
    const windowPct = socWindow(run);
    return windowPct ? run.energy_kwh * 100 / windowPct : null;
}

/**
 * The distance a full pack would cover at this test's pace: distance scaled
 * from the SoC window it used to 100%. 145 mi over 100→12% is 165 mi.
 *
 * Only for a test that saw the practical pack (coversPracticalPack) — the same
 * guard as the tested range, since scaling a narrow window is a guess. Needs
 * no energy figure, so it exists for tests that recorded none. Null otherwise.
 */
export function fullChargeRangeMi(run) {
    if (!(run?.distance_miles > 0) || !coversPracticalPack(run)) return null;
    const windowPct = socWindow(run);
    return windowPct ? run.distance_miles * 100 / windowPct : null;
}

/**
 * Energy a test with no energy figure probably used: the SoC window times the
 * vehicle's capacity (`socWindowKwh`). An estimate — a pack's real capacity
 * drifts from its rating — so it is shown marked, never stored, and never fed
 * to a calculation. Null when there is no window or no capacity.
 *
 * @returns {{ kwh: number, capacityKwh: number }|null}
 */
export function estimatedEnergyKwh(run, vehicle) {
    const capacityKwh = Number(vehicle?.socWindowKwh);
    const windowPct = socWindow(run);
    if (!(capacityKwh > 0) || !windowPct) return null;
    return { kwh: capacityKwh * windowPct / 100, capacityKwh };
}

/**
 * A range test whose implied pack sits further than the limit from EPA tested
 * (owner, 2026-11-06), or null.
 *
 * EPA tested is the usable figure read the most consistently, and it is where
 * calculations start. A test above it usually drove on past 0% at low speed —
 * energy EPA's test, which stops once 70–75 mph can no longer be held, does not
 * count. A test below it is a faded pack or a wrong link. Either way a curator
 * should look; nothing here changes the figure calculations use.
 *
 * @param {Object} run
 * @param {number} epaTestedKwh  the vehicle's EPA tested (`vehicle.epaTestedKwh`)
 * @returns {{ packKwh: number, epaTestedKwh: number, offPct: number }|null}
 *   `offPct` is signed: positive when the test drew more than EPA
 */
export function packOffEpa(run, epaTestedKwh, tolerancePct = TEST_PACK_VS_EPA_PCT) {
    if (!(epaTestedKwh > 0)) return null;
    const packKwh = impliedPackKwh(run);
    if (packKwh == null) return null;
    const offPct = (packKwh / epaTestedKwh - 1) * 100;
    return Math.abs(offPct) > tolerancePct ? { packKwh, epaTestedKwh, offPct } : null;
}

export function whenNewRange(vehicle, trace = null) {
    return whenNewRangeOfRun(reportedRangeChoice(vehicle, trace).run, vehicle, trace);
}

/** whenNewRange for one named test — a chart bar is any test, not the reported one. */
export function whenNewRangeOfRun(run, vehicle, trace = null) {
    if (!run ||!(run.energy_kwh > 0) || !(run.distance_miles > 0)) {
        trace?.note('No when-new range: the test recorded no energy');
        return null;
    }
    if (!coversPracticalPack(run)) {
        trace?.note('No when-new range: the test did not cover the practical pack');
        return null;
    }

    const capacityKwh = Number(vehicle?.socWindowKwh);
    if (!(capacityKwh > 0) || !WHEN_NEW_CAPACITY_BASES.includes(vehicle?.socWindowBasis)) {
        trace?.note('No when-new range: the capacity is not a new pack\'s own (EPA tested or Usable)');
        return null;
    }

    const windowPct = socWindow(run);
    if (!windowPct) return null;

    const impliedKwh = run.energy_kwh * 100 / windowPct;
    if (trace) {
        trace.step('Pack energy the test implies', {
            formula: 'E_full = E × 100 / ΔSoC',
            values: { E: val(run.energy_kwh, 'kWh', 'data'), ΔSoC: val(windowPct, '%', 'data') },
            result: impliedKwh, unit: 'kWh',
        });
        trace.step('Capacity retention', {
            formula: 'retention = E_full / E_new',
            values: { E_full: val(impliedKwh, 'kWh'), E_new: val(capacityKwh, 'kWh', 'data') },
            result: impliedKwh / capacityKwh,
            note: `shown only below ${CAPACITY_RETENTION_SHOWN_BELOW} (CAPACITY_RETENTION_SHOWN_BELOW)`,
        });
    }
    if (!(impliedKwh / capacityKwh < CAPACITY_RETENTION_SHOWN_BELOW)) {
        trace?.note('At or above the threshold: no when-new range or retention shown');
        return null;
    }
    trace?.step('When-new range', {
        formula: 'R_new = d / E × E_new',
        values: { d: val(run.distance_miles, 'mi', 'data'), E: val(run.energy_kwh, 'kWh', 'data'), E_new: val(capacityKwh, 'kWh', 'data') },
        result: (run.distance_miles / run.energy_kwh) * capacityKwh, unit: 'mi', note: 'the test\'s efficiency on a new pack',
    });
    return {
        run,
        whenNewMi: (run.distance_miles / run.energy_kwh) * capacityKwh,
        testedMi: run.distance_miles * 100 / windowPct,
        retention: impliedKwh / capacityKwh,
        impliedKwh,
        capacityKwh,
        capacityBasis: vehicle.socWindowBasis,
    };
}
