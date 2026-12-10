/**
 * EPA model constants — the single place to tune the EPA math.
 *
 * Physical constants, tunable assumptions, sanity bands, drive-cycle definitions
 * and unit-detection thresholds for the EPA subsystem. Leaf module: imports only
 * from constants/units (no app deps), so it can't create import cycles even
 * though epaPhysics / epaDerivations / the parsers all depend on it.
 */
import { MPG_E_CONVERSION } from './units';
import { resolve } from './overrides';
export { MPG_E_CONVERSION };

// ── Physical constants (NOT tunable — physical/definitional facts) ───────────
/** lbf·mile → kWh: 4.44822 N/lbf × 1609.34 m/mi ÷ 3.6e6 J/kWh. */
export const LBF_MILE_TO_KWH  = 0.001989;
export const HWFET_AVG_MPH    = 48.3;        // HWFET cycle average speed (η anchor)
export const UDDS_AVG_MPH     = 19.6;        // UDDS cycle average speed
export const US06_AVG_MPH     = 48.4;
export const HIGHWAY_BAND_MPH = [65, 75];    // reference band drawn on the curve
// The single speed the curve screens call out: the midpoint of the band above,
// and the one number a reader compares vehicles at. Named because it is drawn,
// labeled AND read back in the legend — three places that must agree.
export const CURVE_REFERENCE_MPH = 70;

// EPA label arithmetic (#206). Regulatory definitions, so they live up here with
// the physical facts rather than in the tunable block below — changing them does
// not model the world differently, it computes a different number than the one
// on the window sticker.
export const LABEL_ADJUSTMENT   = 0.7;       // fixed adjustment applied to unadjusted range
export const LABEL_WEIGHT_CITY  = 0.55;
export const LABEL_WEIGHT_HWY   = 0.45;

/**
 * The five EPA drive cycles, and what each one exists to capture.
 *
 * Two of them — FTP-75 and HWFET — are what a two-cycle test actually drives.
 * The other three are the conditions the 0.7 factor stands in for when they are
 * NOT driven: hard acceleration and sustained high speed (US06), air
 * conditioning against a hot ambient and solar load (SC03), and cold-weather
 * operation (Cold FTP). That is what the factor means, and it is why it is a
 * blanket 30% haircut rather than a measurement.
 *
 * `schedule` names the underlying driving trace, which is where the vocabulary
 * gets confusing: a BEV multi-cycle test reports UDDS and HWY phases, and those
 * are the same traces as the FTP-75 city and HWFET highway tests. UDDS is one
 * run of the city trace (19.6 mph average); FTP-75 is the label test built from
 * it, which repeats the first segment hot and averages 21.2 mph as a result.
 */
export const DRIVE_CYCLES = {
    ftp75: {
        label: 'FTP-75 city', schedule: 'UDDS trace, cold + hot start',
        avgMph: 21.2, maxMph: 56.7, tempF: 75, condition: 'cold start',
    },
    hwfet: {
        label: 'HWFET highway', schedule: 'HWY phases',
        avgMph: 48.3, maxMph: 59.9, tempF: 75, condition: 'warm',
    },
    us06: {
        label: 'US06', schedule: 'aggressive supplemental',
        avgMph: 48.4, maxMph: 80.3, tempF: 75, condition: 'hard acceleration, high speed',
    },
    sc03: {
        label: 'SC03', schedule: 'air-conditioning supplemental',
        avgMph: 21.6, maxMph: 54.8, tempF: 95, condition: 'A/C + solar load',
    },
    coldFtp: {
        label: 'Cold FTP', schedule: 'UDDS trace at 20°F',
        avgMph: 21.2, maxMph: 56.7, tempF: 20, condition: 'cold start',
    },
};

/** The two a two-cycle test drives; the rest are priced by LABEL_ADJUSTMENT. */
export const TWO_CYCLE_KEYS = ['ftp75', 'hwfet'];
export const FIVE_CYCLE_KEYS = ['ftp75', 'hwfet', 'us06', 'sc03', 'coldFtp'];

/**
 * Derived-5-cycle regression, the alternative to the flat 0.7 factor.
 *
 * Fitted on gasoline vehicles. The intercept is a fixed cost in the INVERSE
 * domain, so it does not scale with efficiency — see utils/epaMethodology.js
 * for what that does to an efficient EV. Encoded, and flagged unvalidated
 * against any real EV record (#206).
 */
export const DERIVED_5CYCLE = {
    city: { intercept: 0.003259, slope: 1.1805 },
    hwy:  { intercept: 0.001376, slope: 1.3466 },
};

/**
 * Roughly what each certification path costs in lab time.
 *
 * ⚠ PROVENANCE: these are curator estimates (#206), NOT sourced from EPA
 * documentation, and they are presented as relative magnitudes for that reason.
 * What can be checked is the SHAPE, and it holds:
 *
 *   • SCT ≈ 2 × MCT because it is literally two depletion runs where MCT is
 *     one — each needing its own soak, full depletion and full recharge
 *     measurement.
 *   • 5-cycle is much larger than either because US06, SC03 and cold FTP each
 *     need the vehicle thermally conditioned to a different cell — 20°F for the
 *     cold FTP, 95°F with solar load for SC03 — and conditioning a pack to
 *     soak temperature dominates the clock, not the driving.
 *
 * The absolute figures are unverified. Treat them as "one day / a couple of
 * days / most of a week", which is the comparison the diagram needs anyway.
 *
 * PER CONFIGURATION, which is the multiplier that matters: certification is per
 * Test Group and vehicle configuration, not per model. Our own schema says so —
 * epa_test_vehicles is keyed by test_vehicle_id + vehicle_config_number, and the R2
 * fixture is specifically the 20" AT variant. A model line with several packs,
 * drive layouts and wheel sizes multiplies every figure below.
 */
export const PATH_EFFORT = {
    mct:        '~1 day',
    sct:        '~2 days',
    five_cycle: '~1 week',
};

// ── Tunable knobs: pristine defaults ────────────────────────────────────────
// Single source of truth for the adjustable model assumptions and sanity bands.
// The Admin "Model Constants" panel (src/components/admin/ConstantsKnobs.jsx)
// reads these as the reset baseline.
//
// Each resolved export below is the default UNLESS an override sits over it:
// this browser's local sandbox first, then the value an admin published to the
// site (#261), then this file. Both override layers are read ONCE, here, at
// module load — the site layer is seeded before the app's module graph loads
// (src/main.jsx) precisely so that stays true. A change of either kind applies
// on the next page reload.
export const EPA_DEFAULTS = {
    // assumptions
    // Fallback drivetrain efficiency on the HWFET basis, from the fleet median
    // of the measured values. Was 0.88, which sat outside the observed
    // p5-p95 of 0.763-0.865 — a fallback only ever appears on records that
    // could not be derived, so nothing on screen ever contradicted it and the
    // statistics exclude it by design. The knob panel now shows this measure's
    // distribution beside the value, which is what surfaced the gap.
    DEFAULT_ETA:         0.826,
    // The same fallback on the CRUISE basis, for a speed curve with no phases
    // to derive from. A separate constant because the two are not the same
    // quantity: a steady-state η runs ~13% above a HWFET one on the same
    // vehicle, so one number cannot stand in for both without being wrong for
    // one of them. Fleet median of the measured steady-state values.
    DEFAULT_SS_ETA:      0.929,
    DEFAULT_ACCESSORY_W: 300,         // constant accessory draw, watts
    // Used when AC recharge energy is unavailable. Was 0.88 from a read of CSI
    // observations (~0.87–0.89), then 0.855 from the two cert records where
    // BOTH sides are reported (#206):
    //   Rivian R2 (MCT)        89,549.27 DC / 104,689 AC = 85.5%
    //   Ford Lightning ER (SCT) ~131 kWh usable / 152.974 = 85.6%
    // Now 0.885, the fleet median: Certification Statistics, charger efficiency,
    // model year 2025, n = 174 (quartiles 0.872–0.894, range 0.805–0.918). The
    // two records above both sit below its lower quartile, so they were a low
    // read of the fleet (#506). Refresh it as the data grows.
    ASSUMED_CHARGER_EFF: 0.885,
    // The car's own fixed draw while it AC charges, watts: onboard charger
    // standby, electronics, pumps. It is the same whatever the rate, so slower
    // charging loses more: Cost & Time takes a car's charger efficiency
    // (above, or its EPA figure) at its onboard charger's full power and
    // lowers it by this below that, η = η_ref − P₀(1/P − 1/P_ref). One value
    // for every car: ADAC's per-car fits run about 130–500 W with no pattern
    // by efficiency or size (r ≈ 0.19 against the full-power loss). 200 W is
    // the owner's figure (2026-11-15), near the ADAC fit of 210 W.
    FIXED_DRAW_W: 200,
    // Phantom drain: the share of the battery a parked car loses a day to its
    // own electronics, sleep modes and security features. Driving and charging
    // pay it already (it is in the efficiency figures), so Cost & Time takes it
    // only while the car is parked. The fallback for a car with no figure of
    // its own (specs: phantom_drain_pct_day), 1% a day (owner, 2026-11-18);
    // one owner's R1T measured 1.0% a day over 4,900 parked hours (#590).
    // Cars run roughly 0–3% a day with their sleep and Sentry-style settings.
    PHANTOM_DRAIN_PCT_DAY: 1,
    // Battery warming a home charge buys, parked outside: kWh per kWh of
    // usable pack per °F below PACK_WARMING_BELOW_F (constants/costToDrive.js).
    // A GUESS (owner, 2026-11-15), loosely one Rivian R1T: about 5 kWh on a
    // ~20°F night with a ~135 kWh pack. Real cars vary a lot by heater, pack
    // and insulation; less in a garage.
    BATTERY_WARMING_KWH: 0.002,
    // What a DC fast session loses between the car's port and the pack's DC
    // output (what the inverter draws), as a fraction of the energy the
    // station bills (#506). The same span the AC figure above covers, so the
    // two are comparable, but not the AC loss above (0.115 assumed, the median of the
    // 2025 certifications): that recharge runs the
    // onboard charger for hours. A DC session bypasses it, and the station's
    // own conversion (about 3%) is not billed. What is left is the cable and
    // port, cooling and battery heating (including the preconditioning on the
    // way in), auxiliary draw, and the pack's own losses charging and
    // discharging. Measured by charging for 15 minutes, then driving the same
    // SoC back down (Out of Spec's 10% challenge): nine tests, 6.0–12.7%, mean
    // 9.4%, median 9.3%, as the owner read them from the videos. The only
    // measurement that stops at the battery (ADAC, four cars) is 1–6%
    // preconditioned, which leaves the pack's internal losses out. 9% is the
    // round number at the center; it is one value on purpose, since the spread
    // does not follow maker or platform in any way the unlogged conditions
    // do not also explain. Sources and the gaps: explainers/facts.json,
    // `dc-fast-round-trip-pairs`.
    DC_FAST_LOSS: 0.09,
    // A maker that quotes only 20→80% is read as a 10→80% time by this
    // factor. 10→20% is usually a pack's fastest stretch, so it is less than
    // the even-rate 70/60 (1.167). Median of our own tested sessions that
    // cover 10→80%: 1.111, quartiles 1.09–1.14, range 1.07–1.17, 84 sessions
    // of 54 vehicles (2026-12-03). Refresh it as the data grows.
    CHARGE_10_80_PER_20_80: 1.11,
    // Condition correction (#188). The aero/rolling split is what lets a
    // measurement be re-priced for speed and air density without per-vehicle
    // road-load coefficients — see utils/conditionCorrection.js. These moved
    // here from roadTripSimulation.js when a second consumer appeared.
    AERO_FRACTION:        0.70,   // energy share from aero at the reference speed, unladen
    TOWING_AERO_FRACTION: 0.85,   // a trailer roughly doubles Cd×A
    REFERENCE_SPEED_MPH:  70,     // the speed the aero fraction is quoted at

    // What "standard conditions" means when correcting. NOT the same as
    // STANDARD_TEMP_F (59°F), which is the ISA sea-level reference the density
    // formula itself is built on and is not a product choice.
    STD_SPEED_MPH:   70,
    STD_ALTITUDE_FT: 0,
    STD_TEMP_F:      70,

    // What a range test that leaves a condition blank is taken to have been
    // driven in, when it is corrected (owner's call, 2026-10-21). Before the
    // reader could move the target, a blank axis was "taken as the target",
    // which looked like no correction; with a movable target that made a blank
    // altitude shrink a speed correction as the target altitude rose, and grow
    // it on another test. A fixed assumption moves every blank-altitude test
    // the same way. Blanks are a Data Checks gap ('range-test-conditions'), so
    // the assumption is named in every correction note and shrinks as they are
    // filled.
    ASSUMED_TEST_SPEED_MPH:   70,
    ASSUMED_TEST_TEMP_F:      70,
    ASSUMED_TEST_ALTITUDE_FT: 0,
    // Rain: the range a wet test lost against a dry one, in percent, with the
    // whole drive wet (#629). Round numbers on purpose: 3, 6, 9, one step of 3
    // points per intensity. They are a choice made inside the measured bounds,
    // not a fit (owner, 2026-12-10). Bounds, as range lost:
    //   wet road (no rain falling)  2–6%
    //   light rain                  5–9%
    //   heavy rain                  8–13%
    // Basis: a Chalmers MSc thesis (2025) on a Volvo EX90, whole-car road load
    // +5–11% on a 0.1–0.25 mm water film with no rain falling; Ejsmont et al.
    // (2015), trailer pairs of wet and dry rolling resistance; plus 0.5–1.5%
    // for wipers and defog in falling rain. The owner's anecdote is lower:
    // light 2–5%, heavy 5–10%. To be tuned from paired wet and dry tests
    // (phase 2 of #629). Sources: facts.json `wet-road-load-ex90` and
    // `wet-rolling-resistance-trailer`. How it is applied: conditionCorrection.js.
    RAIN_WET_ROAD_LOSS_PCT: 3,
    RAIN_LIGHT_LOSS_PCT:    6,
    RAIN_HEAVY_LOSS_PCT:    9,

    // The heating and cooling a range test is assumed to have run with (#449).
    // No test records its HVAC use, so the load is a stand-in: DEFAULT_ACCESSORY_W
    // while the cabin holds itself, plus a heater or A/C once the weather leaves
    // the comfort band. One load for every car, whatever heats it — a heat pump
    // draws roughly half a resistive heater, and the model cannot tell them
    // apart. The truth is probably very much vehicle size and shape dependent;
    // #475 compares predicted corrections with actual tests before anything is
    // fitted.
    //
    // Heating is a straight line, 50 W/°F: 1,700 W at 32°F (between the heat-pump
    // and resistive columns of AccessoryLoadReference.jsx, whose own figures are
    // unsourced) and 3,300 W at 0°F. A starting point (owner, 2026-10-25), and the
    // two cold-ish screens below put it about right.
    //
    // Cooling is a CURVE, the square of the degrees above the band, anchored at
    // 1,000 W at 95°F (owner, 2026-11-15): 160 W at 80°F, 1,250 W at 98°F. It
    // was a straight 70 W/°F, which credited 700 W at 80°F and 1,960 W at 98°F,
    // and that over-corrected hot tests. Same-car repeats under the same
    // procedure, corrected to 70°F (mi/kWh, hot test against its mild twin):
    //   R1S Dual Max 96°F vs 66°F       line 2.68 vs 2.58   curve 2.60 vs 2.58
    //   Model Y Performance 98°F vs
    //     Model Y L 80°F (owner expects the Performance slightly worse)
    //                                   line 4.07 vs 4.00   curve 3.91 vs 3.88
    //   Gravity GT 80°F vs 66°F         line 3.00 vs 3.07   curve 2.93 vs 3.07
    // The Gravity pair pulls the other way, inside the ~5% that repeats of one
    // car spread by. The curve's shape is the owner's: A/C barely works at 75°F
    // and works hard in the 90s. Measured climate and electronics draws, read
    // off in-car energy screens, are kept in facts.json as
    // `measured-accessory-loads` — add to it as more turn up. So far they say
    // mild-weather HVAC is a per-car floor, which cancels in a correction, and
    // none was hot, so the 95°F anchor is a read of the pairs above.
    ACCESSORY_COMFORT_BAND_F:  [60, 70],  // °F: no heating or cooling inside it
    ACCESSORY_HEAT_W_PER_F:    50,        // W for each °F below the band
    ACCESSORY_COOL_W_AT_95F:   1000,      // W of A/C at 95°F; rises with the square of °F above the band
    // What a range test is taken to have used, in Wh/mi, when it records no
    // energy — the load in watts is turned into range through the test's OWN
    // consumption, and a blank has to be taken as something.
    ASSUMED_TEST_CONSUMPTION_WH_MI: 300,

    // Which range tests the composite range (utils/compositeRange.js) takes.
    // Temperature is corrected for air density and for the assumed heating and
    // cooling load (ACCESSORY_*), so the band can be wide. Its edges still
    // matter: below freezing the error in that load (battery conditioning, cold
    // tires, heat pump against resistive heater) is comparable to the effect
    // itself, and hot-soak A/C pull-down is not in the line either. The owner
    // chose [0, 100] on 2026-10-25 knowing that. Speed is corrected fully,
    // but the further a test is from the target the more the single
    // fleet-wide AERO_FRACTION is doing the work, so a test more than this
    // far from it is left out too.
    COMPOSITE_RANGE_TEMP_BAND:     [0, 100],  // °F, as tested
    COMPOSITE_RANGE_SPEED_GAP_MPH: 15,        // mph from the target speed

    // How far the EPA label range may sit from the vehicle's spec range before
    // the curator form flags it. NOT a tie between the fields: one vehicle trim
    // legitimately maps to several EPA configurations — different wheels, tires
    // or a carry-over year — and those differ by a few miles without either
    // number being wrong.
    //
    // 5% tolerates that (a few miles on a 300-mile car) while still catching the
    // failure worth catching: a link to the wrong pack or a mistyped figure,
    // which are usually tens of miles out. Tunable because the right threshold
    // is a curation judgment, not a fact.
    LABEL_RANGE_TOLERANCE_PCT: 5,

    // sanity bands (Section-8 flags) + curve extent
    ETA_BAND:          [0.75, 0.92],
    CHARGER_EFF_BAND:  [0.80, 0.92],
    SS_SPEED_BAND:     [55, 70],      // mph
    CURVE_SPEED_RANGE: [5, 120],      // mph, inclusive

    // What a battery-electric traction pack can plausibly hold. Deliberately
    // wide: the job is catching an import that read the wrong field, not
    // judging a pack. A bulk import of every MY2026 CSI produced records at
    // 2-5 kWh — an aux battery or an amp-hour figure landing in a kWh column —
    // and nothing said so.
    PACK_KWH_BAND: [20, 250],

    // How far a test's stated total DC energy may sit from the sum of its own
    // phases. They are the same measurement reported twice, so they should
    // agree to rounding; anything larger means a phase is missing or mistyped.
    PHASE_SUM_TOLERANCE_PCT: 1,

    // How much higher a steady-state η runs than the HWFET one on the same
    // vehicle, for correcting a record that has no constant-speed phase.
    //
    // MEASURED, not chosen: the fleet median of ss_eta / eta across 210
    // test vehicles that carry both. IQR 1.1162-1.1449, so half the
    // fleet sits within 2.5% of this and the full observed range is
    // 1.0647-1.2830.
    //
    // Worth knowing what it is worth. Applying it to a test vehicle with no
    // constant-speed phase lands within a few percent for the middle of the
    // fleet and 13.7% out at the extreme — against a guaranteed 11.4% low, in
    // one direction, for every such vehicle if it is not applied at all.
    //
    // A FLAT factor, deliberately. The ratio decomposes into a road-load shape
    // term computable from the coefficients and a remainder, and the obvious
    // improvement — correct each vehicle by its own aerodynamics — makes it
    // WORSE: the remainder scatters at 5.3% against the raw ratio's 2.5%,
    // because the two halves encode the same aerodynamics and cancel. The ratio
    // is tight precisely because that cancellation happens.
    //
    // Make medians run 1.081 to 1.173, so a class or make refinement is
    // available later. Two badges of one car agree to 0.3% — Toyota 1.0844
    // against Subaru 1.0811, the bZ4X and Solterra — which is the best
    // repeatability check the corpus offers.
    HWFET_TO_SS_ETA_RATIO: 1.1281,

    // The speed the multi-cycle constant-speed section is driven at.
    //
    // SPECIFIED, not assumed. J1634 sets the constant-speed section at 65 mph,
    // which is why this drives a derivation rather than only a sanity check.
    // The CSI does not restate it per test, so it stays a knob: a manufacturer
    // that deviated, or a report that says otherwise, is a curator override
    // rather than a reason to distrust the whole derivation.
    //
    // It moves η a long way, so it is worth knowing what changed. The MY2027
    // CLA 350 reads 0.839 at 60 and 0.918 at 65 from identical phase data —
    // this was 60 while the speed was a guess, and correcting it raises every
    // steady-state η by roughly eight points.
    SS_CYCLE_SPEED_MPH: 65,

    // ── Data Checks (#321) ──────────────────────────────────────────────────
    // The limits Admin → Data Checks measures each vehicle against. Curation
    // judgments rather than facts, set from the 2026-09-10 corpus, and tried
    // live on that panel before anything is kept.

    // How far apart one vehicle's linked EPA configurations may read on range
    // before it is listed as needing one chosen to represent it. Wheel and trim
    // variants of one car sit a few percent apart; 21 vehicles link to several,
    // up to 33% apart.
    LABEL_SPREAD_PCT: 5,

    // How far EPA tested pack energy may sit from the NEARER of the
    // manufacturer's Usable and Gross. The depletion test lands on whichever
    // label matches the pack — Gross on R1S, CLA 350 and Macan RWD, Usable on
    // Taycan and ID.Buzz — so 10 of the 12 vehicles carrying both sit within 5%
    // of one. The two beyond it, at 15% and 24%, read as the wrong configuration
    // linked rather than a pack.
    TESTED_CAPACITY_TOLERANCE_PCT: 5,

    // How far the pack a range test implies (its measured kWh over the SoC it
    // used, scaled to 100%) may sit from EPA tested before the test is flagged
    // (owner, 2026-11-06). EPA tested is the usable figure read the most
    // consistently: what the pack gives while it can still hold 70–75 mph. Tests
    // that drive on past 0% at low speed draw more than it — some GM packs by
    // several percent — and a faded pack or a wrong link draws less. Both are
    // worth a look; neither changes the figure calculations use.
    TEST_PACK_VS_EPA_PCT: 5,

    // How far EPA tested may vary across one vehicle's linked configurations
    // before it reads as two packs on one vehicle row, or a wrong link.
    TESTED_SPREAD_PCT: 5,

    // The share of Gross a manufacturer holds back from Usable. Most EVs hold
    // 3–10%; 0% usually means one figure was entered in both fields.
    PACK_BUFFER_PCT_BAND: [3, 10],

    // EPA test weight minus curb weight. EPA tests at curb + 300 lb rounded to
    // an inertia class, so a few hundred pounds above is expected: 16 of the 18
    // vehicles carrying both sit 70–568 lb above, and the other two more than
    // 1,200 lb above.
    TEST_WEIGHT_OFFSET_LBS_BAND: [0, 600],

    // Pack voltage for the 400 V and 800 V classes the spec field holds. A spec
    // value inside one names that class, and EPA's nominal pack voltage must
    // fall inside the same one — they are different quantities, so this is a
    // plausibility check, not equality. Observed EPA packs: 335–403 V on
    // 400-class vehicles, 552–850 V on 800-class ones.
    VOLTAGE_400_CLASS_BAND: [300, 500],
    VOLTAGE_800_CLASS_BAND: [550, 1000],

    // How much quicker a claimed 0–60 may be than the quickest tested result
    // before it is listed. Rollout conventions alone differ by about 0.3 s.
    CLAIMED_060_GAP_SEC: 0.5,
};

// Data Checks limits (#321). The panel starts from these and tries others live.
export const LABEL_SPREAD_PCT =
    resolve('LABEL_SPREAD_PCT', EPA_DEFAULTS.LABEL_SPREAD_PCT);
export const TESTED_CAPACITY_TOLERANCE_PCT =
    resolve('TESTED_CAPACITY_TOLERANCE_PCT', EPA_DEFAULTS.TESTED_CAPACITY_TOLERANCE_PCT);
export const TEST_PACK_VS_EPA_PCT =
    resolve('TEST_PACK_VS_EPA_PCT', EPA_DEFAULTS.TEST_PACK_VS_EPA_PCT);
export const TESTED_SPREAD_PCT =
    resolve('TESTED_SPREAD_PCT', EPA_DEFAULTS.TESTED_SPREAD_PCT);
export const PACK_BUFFER_PCT_BAND =
    resolve('PACK_BUFFER_PCT_BAND', EPA_DEFAULTS.PACK_BUFFER_PCT_BAND);
export const TEST_WEIGHT_OFFSET_LBS_BAND =
    resolve('TEST_WEIGHT_OFFSET_LBS_BAND', EPA_DEFAULTS.TEST_WEIGHT_OFFSET_LBS_BAND);
export const VOLTAGE_400_CLASS_BAND =
    resolve('VOLTAGE_400_CLASS_BAND', EPA_DEFAULTS.VOLTAGE_400_CLASS_BAND);
export const VOLTAGE_800_CLASS_BAND =
    resolve('VOLTAGE_800_CLASS_BAND', EPA_DEFAULTS.VOLTAGE_800_CLASS_BAND);
export const CLAIMED_060_GAP_SEC =
    resolve('CLAIMED_060_GAP_SEC', EPA_DEFAULTS.CLAIMED_060_GAP_SEC);

// Resolved values (override ∥ default). These are what the math imports.
export const DEFAULT_ETA         = resolve('DEFAULT_ETA',         EPA_DEFAULTS.DEFAULT_ETA);
export const DEFAULT_SS_ETA      = resolve('DEFAULT_SS_ETA',      EPA_DEFAULTS.DEFAULT_SS_ETA);
export const DEFAULT_ACCESSORY_W = resolve('DEFAULT_ACCESSORY_W', EPA_DEFAULTS.DEFAULT_ACCESSORY_W);
export const ACCESSORY_LOAD_KW   = DEFAULT_ACCESSORY_W / 1000;  // derived (kW)
export const ASSUMED_CHARGER_EFF = resolve('ASSUMED_CHARGER_EFF', EPA_DEFAULTS.ASSUMED_CHARGER_EFF);
export const FIXED_DRAW_W        = resolve('FIXED_DRAW_W',        EPA_DEFAULTS.FIXED_DRAW_W);
export const PHANTOM_DRAIN_PCT_DAY = resolve('PHANTOM_DRAIN_PCT_DAY', EPA_DEFAULTS.PHANTOM_DRAIN_PCT_DAY);
export const BATTERY_WARMING_KWH = resolve('BATTERY_WARMING_KWH', EPA_DEFAULTS.BATTERY_WARMING_KWH);
export const DC_FAST_LOSS        = resolve('DC_FAST_LOSS',        EPA_DEFAULTS.DC_FAST_LOSS);
export const CHARGE_10_80_PER_20_80 = resolve('CHARGE_10_80_PER_20_80', EPA_DEFAULTS.CHARGE_10_80_PER_20_80);
export const AERO_FRACTION        = resolve('AERO_FRACTION',        EPA_DEFAULTS.AERO_FRACTION);
export const TOWING_AERO_FRACTION = resolve('TOWING_AERO_FRACTION', EPA_DEFAULTS.TOWING_AERO_FRACTION);
export const REFERENCE_SPEED_MPH  = resolve('REFERENCE_SPEED_MPH',  EPA_DEFAULTS.REFERENCE_SPEED_MPH);

/** The basis every corrected figure is re-priced to. */
export const STANDARD_CONDITIONS = {
    speedMph:     resolve('STD_SPEED_MPH',   EPA_DEFAULTS.STD_SPEED_MPH),
    altitudeFt:   resolve('STD_ALTITUDE_FT', EPA_DEFAULTS.STD_ALTITUDE_FT),
    temperatureF: resolve('STD_TEMP_F',      EPA_DEFAULTS.STD_TEMP_F),
};

/** What a range test that leaves a condition blank is taken to have been driven in. */
export const ASSUMED_TEST_CONDITIONS = {
    speedMph:     resolve('ASSUMED_TEST_SPEED_MPH',   EPA_DEFAULTS.ASSUMED_TEST_SPEED_MPH),
    temperatureF: resolve('ASSUMED_TEST_TEMP_F',      EPA_DEFAULTS.ASSUMED_TEST_TEMP_F),
    altitudeFt:   resolve('ASSUMED_TEST_ALTITUDE_FT', EPA_DEFAULTS.ASSUMED_TEST_ALTITUDE_FT),
};

/**
 * Range lost in rain against dry, the whole drive wet, as a fraction
 * (0.065 = 6.5%). Keyed by `runs.rain`; 'none' and blank are dry.
 */
export const RAIN_LOSS = {
    wet_road: resolve('RAIN_WET_ROAD_LOSS_PCT', EPA_DEFAULTS.RAIN_WET_ROAD_LOSS_PCT) / 100,
    light:    resolve('RAIN_LIGHT_LOSS_PCT',    EPA_DEFAULTS.RAIN_LIGHT_LOSS_PCT) / 100,
    heavy:    resolve('RAIN_HEAVY_LOSS_PCT',    EPA_DEFAULTS.RAIN_HEAVY_LOSS_PCT) / 100,
};

/** The heating and cooling a range test is assumed to have run with (#449). */
export const ACCESSORY_COMFORT_BAND_F =
    resolve('ACCESSORY_COMFORT_BAND_F', EPA_DEFAULTS.ACCESSORY_COMFORT_BAND_F);
export const ACCESSORY_HEAT_W_PER_F =
    resolve('ACCESSORY_HEAT_W_PER_F', EPA_DEFAULTS.ACCESSORY_HEAT_W_PER_F);
export const ACCESSORY_COOL_W_AT_95F =
    resolve('ACCESSORY_COOL_W_AT_95F', EPA_DEFAULTS.ACCESSORY_COOL_W_AT_95F);
/** The temperature ACCESSORY_COOL_W_AT_95F is quoted at. Fixed: it is the knob's unit, not a setting. */
export const ACCESSORY_COOL_ANCHOR_F = 95;
export const ASSUMED_TEST_CONSUMPTION_WH_MI =
    resolve('ASSUMED_TEST_CONSUMPTION_WH_MI', EPA_DEFAULTS.ASSUMED_TEST_CONSUMPTION_WH_MI);

export const COMPOSITE_RANGE_TEMP_BAND =
    resolve('COMPOSITE_RANGE_TEMP_BAND', EPA_DEFAULTS.COMPOSITE_RANGE_TEMP_BAND);
export const COMPOSITE_RANGE_SPEED_GAP_MPH =
    resolve('COMPOSITE_RANGE_SPEED_GAP_MPH', EPA_DEFAULTS.COMPOSITE_RANGE_SPEED_GAP_MPH);

export const LABEL_RANGE_TOLERANCE_PCT = resolve('LABEL_RANGE_TOLERANCE_PCT', EPA_DEFAULTS.LABEL_RANGE_TOLERANCE_PCT);
export const ETA_BAND          = resolve('ETA_BAND',          EPA_DEFAULTS.ETA_BAND);
export const CHARGER_EFF_BAND  = resolve('CHARGER_EFF_BAND',  EPA_DEFAULTS.CHARGER_EFF_BAND);
export const SS_SPEED_BAND     = resolve('SS_SPEED_BAND',     EPA_DEFAULTS.SS_SPEED_BAND);
export const CURVE_SPEED_RANGE = resolve('CURVE_SPEED_RANGE', EPA_DEFAULTS.CURVE_SPEED_RANGE);
export const PACK_KWH_BAND     = resolve('PACK_KWH_BAND',     EPA_DEFAULTS.PACK_KWH_BAND);
export const PHASE_SUM_TOLERANCE_PCT =
    resolve('PHASE_SUM_TOLERANCE_PCT', EPA_DEFAULTS.PHASE_SUM_TOLERANCE_PCT);
export const HWFET_TO_SS_ETA_RATIO =
    resolve('HWFET_TO_SS_ETA_RATIO', EPA_DEFAULTS.HWFET_TO_SS_ETA_RATIO);
export const SS_CYCLE_SPEED_MPH =
    resolve('SS_CYCLE_SPEED_MPH', EPA_DEFAULTS.SS_CYCLE_SPEED_MPH);

// ── EPA test procedure codes ────────────────────────────────────────────────
export const PROC_MCT     = 77; // Multi-Cycle Test — city + highway + totals in one run
export const PROC_CD_HWY  = 84; // Charge Depleting Highway — η fallback
export const PROC_CD_UDDS = 81; // Charge Depleting UDDS — stored, excluded from derivation
export const PROC_FTP75   = 2;

// ── Drive-cycle distances (phase-type inference) ────────────────────────────
export const HWFET_MI       = 10.26;  // HWFET cycle distance (→ HWY)
export const UDDS_MI        = 7.45;   // UDDS cycle distance (→ UDDS)
export const CYCLE_DIST_TOL = 0.7;    // ± match tolerance, miles

// ── MPGe unit detection (CSV/PDF disambiguation) ────────────────────────────
export const MPGE_MAGNITUDE_THRESHOLD = 60;  // ≥ ⇒ value is MPGe, else kWh/100mi
export const MPGE_PLACEHOLDER_MIN     = 400; // ≥ ⇒ EPA "no data" sentinel
