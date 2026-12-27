import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { AXIS_LIMIT_CHARTS } from '../utils/axisLimits';

/**
 * Does anything actually CALL the thing?
 *
 * Every other suite here checks that a function returns the right answer. None
 * of them can tell us nobody calls it — and that is the failure mode this
 * project keeps hitting. Three defects found by hand in one week were all
 * "built, unit-tested, never connected":
 *
 *   • the mixed-cycle badge, correct in the DOM and absent from the canvas
 *   • condition correction, wired into a fetch effect the dropdown never re-ran
 *   • the correction note, written to every run object and read by nothing
 *
 * Each passed its own tests. These check the seams instead.
 */

const read = (p) => readFileSync(p, 'utf8');

function sourceFiles(dir = 'src', out = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name !== '__tests__') sourceFiles(p, out);
        } else if (/\.(js|jsx)$/.test(entry.name)) {
            out.push(p);
        }
    }
    return out;
}

const ALL = sourceFiles().map(f => ({ file: f, text: read(f) }));
const consumersOf = (name, exclude) =>
    ALL.filter(x => !exclude.some(e => x.file.endsWith(e)) && new RegExp(`\\b${name}\\b`).test(x.text))
       .map(x => x.file);

describe('utilities built for the UI are reached by the UI', () => {
    // Scoped to the modules built recently rather than the whole codebase: 48
    // exports are unused project-wide, nearly all pre-existing in the EPA and
    // parser modules. Widening this wants a cleanup first, not an allowlist.
    // feGuideMatch earned its place here: `bestFeCandidate` was written with
    // care — it declines a tie because `Ioniq 5` scores identically against two
    // cars 80 miles apart — fully unit-tested, and had ZERO call sites until
    // #238 wired it in. Exactly the "built, tested, never connected" shape this
    // suite exists to catch, and the one module doing that work was not watched.
    const WATCHED = ['conditionCorrection.js', 'testSessions.js', 'seriesLabel.js', 'socAlignment.js',
                     'feGuidePlausibility.js', 'phaseTypes.js', 'epaRecordFromTestVehicle.js',
                     'epaDerivationCheck.js', 'epaSectionLabels.js', 'feGuideMatch.js',
                     'epaCertStats.js', 'epaCurveSubjects.js',
                     'epaIntegrity.js', 'epaAudit.js', 'epaTestSelection.js',
                     'epaBandEvidence.js', 'dataChecks.js', 'epaConfiguration.js', 'vehicleFigures.js', 'dataCheckFixes.js',
                     'sources.js', 'publishedResultsBatch.js', 'vehicleTable.js',
                     'vehicleInheritance.js', 'cardBand.js', 'variantEpaSuggestions.js', 'chargeWindows.js',
                     'epaCertifications.js', 'featuredComparisons.js', 'accessoryLoad.js'];

    // Deliberately unused, and why. An entry here is a decision, not an oversight.
    const ALLOWED_UNUSED = {
        'accessoryLoad.accessoryWhPerMile':
            'Reached through accessoryFactor; exported so the watts-per-mph conversion is tested on its own.',
        'featuredComparisons.slugify':
            'Reached through uniqueSlug; exported so the slug rule is tested on its own.',
        'sources.domainOf':
            'Reached through findSource and pickedSource; exported so link reading is tested on its own.',
        'chargeWindows.countsTowardBest':
            'Reached through bestChargeWindows; exported so which sessions count is tested on its own.',
        'publishedResultsBatch.splitBatchText':
            'Reached through readBatch; exported so header splitting is tested on its own.',
        'publishedResultsBatch.matchVehicle':
            'Reached through planRow; exported so vehicle matching is tested on its own.',
        'publishedResultsBatch.findDuplicate':
            'Reached through planRow; exported so duplicate detection is tested on its own.',
        'publishedResultsBatch.rolloutBasisFor':
            'Reached through planRow; exported so the basis order is tested on its own.',
        'epaCertifications.compareFilings':
            'Reached through planCertificationImport; exported so filing order is tested on its own.',
        'epaCertifications.testGroupIn':
            'The JS twin of migration 082\'s test_group_in — tested against real file names so the backfill and the importer agree. Layer 3 reads it.',
        'epaCertifications.MODEL_YEAR_CODES':
            'Exported so a test can assert migration 082 states the same year table.',
        'epaCertifications.resolveCertification':
            'Reached through viewForVehicle (getVehicles, the curator form, suggestions); exported so the rule is tested on its own.',
        'epaCertifications.newestLinkedCertification':
            'Reached through viewForTestVehicle (statistics, curves, audit); exported so the choice is tested on its own.',
        'epaCertifications.certificationsOf':
            'Reached through every view; exported so the flattening is tested on its own.',
        'epaCertifications.vehicleModelYears':
            'Reached through resolveCertification; exported so year parsing is tested on its own.',
        'epaCertifications.sinceYear':
            'Reached through viewForTestVehicle; the EPA sub-tab shows it in #374 layer 4.',
        'publishedResultsBatch.TABLE_COLUMNS':
            'The templates are built from it; exported so a test holds them to the same columns.',
        'vehicleFigures.resolveSocWindow':
            'Reached through withVehicleFigures in AppContext; exported so its tiers are tested one at a time.',
        'vehicleFigures.resolveEpaRange':
            'Reached through withVehicleFigures in AppContext; exported so its tiers are tested one at a time.',
        'cardBand.DEFAULT_FOCAL_Y':
            'Centered — the value itself. Consumed inside the module by focalY, and asserted by name so "null means centered" is a stated fact rather than a 50 in three files.',
        'cardBand.bandWindowFraction':
            'Reached through bandWindow and focalYFromTop; exported so the one number the whole feature turns on — how much of the photo a card shows — is tested against a card width on its own.',
        'testSessions.suggestedPairing':
            'Built and tested; surfacing it is a curation action awaiting its own review (#184).',
        'conditionCorrection.DEFAULT_CORRECTION_MODE':
            'The default value itself, consumed inside the module and by the chartConfig fallback literal.',
        'conditionCorrection.CORRECTION_MODES':
            'Consumed by CorrectionControl to render the picker.',
        'socAlignment.EXTRAPOLATION_SOC_LIMIT':
            'The limit itself, consumed inside the module by overExtrapolated — which the chart does call.',
        'socAlignment.RAMP_PLATEAU_FRACTION':
            'Tuning constant for rampLength, exported to be named and testable rather than to be called.',
        'socAlignment.RAMP_TRIM_MIN_MINUTES':
            'The threshold that decides whether alignSeries trims at all; consumed inside the module and asserted by name.',
        'socAlignment.RAMP_MAX_TRIM':
            'As above — the cap on ramp trimming, asserted by name in the tests.',
        'socAlignment.trimRamp':
            'Called by alignSeries and minimumCommonSoc, both of which the chart calls. Exported so the trim can be asserted on its own.',
        'socAlignment.rampLength':
            'The ramp detector. Called by extrapolationSlope; exported so its behavior is pinned directly against real R2 data.',
        'feGuidePlausibility.HWY_CITY_RATIO_MIN':
            'The bound itself, consumed inside the module by rangePlausibility and asserted by name against the observed real spread.',
        'feGuidePlausibility.HWY_CITY_RATIO_MAX':
            'As above — the upper bound, pinned by name so widening it is a deliberate edit.',
        'epaDerivationCheck.RANGE_AGREEMENT_TOLERANCE':
            'The slack allowed when a record is recomputed against its own stated range; consumed inside the module by checkStatedRanges and asserted by name.',
        'epaDerivationCheck.LABEL_INVARIANT_TOLERANCE_MI':
            'Rounding slack for a whole-number label; consumed inside the module by checkLabelInvariant and asserted by name.',
        'epaDerivationCheck.AGREEMENT_TOLERANCE':
            'The band itself, consumed inside the module by statusFor and asserted by name so moving it is a deliberate edit.',
        'epaDerivationCheck.DIVERGENCE_TOLERANCE':
            'As above — the boundary beyond which a difference is larger than any plausible rounding.',
        'phaseTypes.SS_NEIGHBOR_MULTIPLE':
            'The multiple itself, consumed inside the module by suggestPhaseType and asserted by name so changing it is deliberate.',
        'socAlignment.extrapolationSlope':
            'Called by alignSeries, which the chart calls. Exported so the slope basis can be asserted without going through alignment.',
        'feGuideMatch.normalizeMake':
            'The make comparison, consumed inside the module by sameMake. Exported so the abbreviation and punctuation rules can be asserted directly.',
        'feGuideMatch.sameMake':
            'The candidate filter, consumed inside the module by rankFeCandidates. Exported so "same manufacturer" is testable without ranking.',
        'feGuideMatch.carlineScore':
            'The similarity metric, consumed inside the module by rankFeCandidates. Exported so a score can be pinned against real carline pairs.',
        'epaCurveSubjects.curveSubject':
            'Consumed inside the module by curveSubjects, which the explorer calls. Exported so one record\'s tier and energy source are assertable without building a whole list.',
        'epaCurveSubjects.resolveCurveEnergy':
            'Consumed inside the module by curveSubject. Exported so the precedence — curator value, then DC on procedure 77 or 84, then the guide\'s gross pack — is pinned on its own.',
        'epaCurveSubjects.tierByKey':
            'The tier lookup, used by the picker for its hints and asserted here so every tier a subject can be given has a declared entry.',
        'epaCertStats.isPossibleValue':
            'The predicate itself, consumed inside the module by nullImpossible. Exported so the two rules — every measure strictly positive, and the three with a published knob also inside it — are asserted directly rather than inferred from a nulled observation.',
        'epaCertStats.derivedUsableKwh':
            'Consumed inside the module by certObservation. Exported so the precedence — a curator value first, then DC discharged on procedure 77 or 84, never 86 — is asserted directly rather than inferred from a ratio.',
        'epaCertStats.certObservation':
            'Consumed inside the module by certObservations, which the statistics view calls. Exported so one test vehicle\'s flattening — dimensions from the guide row, a fallback derivation dropped — is asserted without building a whole set.',
        'epaBandEvidence.BAND_EVIDENCE':
            'The band-to-measure mapping. Consumed inside the module by bandEvidence and allBandEvidence, and exported so a test can assert every band points at a measure that exists — a band shown against the wrong distribution is worse than none, because it looks like evidence.',
        'epaBandEvidence.SCALAR_ON_MEDIAN':
            'How close a scalar knob must sit to the corpus median to read as being on it. Consumed inside the module by bandVerdict and asserted by name, so a measured default rounded for the constants file does not read as disagreement with the value it came from.',
        'epaBandEvidence.bandEvidence':
            'Consumed inside the module by allBandEvidence, which the knob panel calls. Exported so one band\'s summary — and its refusal to describe a handful of records — is assertable without building the whole set.',
        'epaBandEvidence.BAND_EVIDENCE_MIN_N':
            'The floor below which quantiles describe a handful of cars rather than a corpus. Consumed inside the module and asserted by name so lowering it is a deliberate edit.',
        'epaTestSelection.scoreAgainstGuideRanges':
            'The range fallback\'s scorer, consumed inside the module by selectTestForGuide. Exported so the implied-factor consistency rule is asserted directly rather than inferred from a selection.',
        'epaTestSelection.SELECTION_MAX_SCORE':
            'The credibility floor, consumed inside the module by decide and asserted by name so moving it is a deliberate edit.',
        'epaTestSelection.SELECTION_MIN_MARGIN':
            'How much better the winner must be than the runner-up before a selection is persisted. Consumed inside the module by selectTestForGuide, and exported so a threshold that decides whether a choice is recorded at all is named rather than a literal.',
        'epaTestSelection.RANGE_SELECTION_MIN_MARGIN':
            'The same guard for the range fallback, deliberately stricter because published ranges are whole miles. Exported alongside its sibling so the two can be asserted against each other.',
        'epaAudit.auditTestVehicle':
            'Consumed inside the module by auditTestVehicles, which the sweep calls. Exported so one record\'s verdict is assertable without building a whole list.',
        'epaIntegrity.integrityWarnings':
            'The import-time form of checkRecordIntegrity, called by EpaPdfImportModal. Listed because the checks it wraps are also read directly by the curator card, and only this spelling reaches the import path.',
        'epaCertStats.NOT_MEASURED_SOURCES':
            'The source names that mean "not derived", consumed inside the module and asserted BY NAME against what epaDerivations actually returns — deriveDrivetrainEta says "estimated" where deriveChargerEfficiency says "assumed", and a single check for one of them published DEFAULT_ETA as a fleet measurement.',
    };

    for (const mod of WATCHED) {
        const text = read(join('src/utils', mod));
        const exported = [...text.matchAll(/export (?:function|const) (\w+)/g)].map(m => m[1]);

        it(`every export of ${mod} has a consumer`, () => {
            const orphans = exported.filter(name => {
                const key = `${mod.replace('.js', '')}.${name}`;
                if (key in ALLOWED_UNUSED) return false;
                return consumersOf(name, [mod]).length === 0;
            });
            expect(orphans).toEqual([]);
        });
    }
});

describe('the seams that broke before', () => {
    it('commits a typed number only once it is valid — no field snaps to 0, a floor, or its old value', () => {
        // Backspacing a field to retype it committed Number('') (0) or a
        // clamp's floor, and the next digits appended: "100" → "1" → "120".
        const files = ['ChargeCompareView', 'RoadTripView', 'ChargingView', 'AxisScaleControls',
            'admin/ConstantsKnobs', 'admin/TypographyKnobs', 'epa/WindAndElevationFields'];
        for (const f of files) {
            const src = read(`src/components/${f}.jsx`);
            expect(src, `${f} uses the shared field`).toMatch(/<NumberInput/);
            expect(src, `${f} must not keep a raw number input`).not.toMatch(/<input\s[^>]*type="number"/);
            expect(src, `${f} must not clamp on every keystroke`).not.toMatch(/Math\.max\(\d+, Number\(/);
        }
        expect(read('src/index.css'), 'an uncommitted value is shown as such').toMatch(/\.form-input\[aria-invalid="true"\]/);
    });

    it('keeps the correction check\'s options off the site', () => {
        // correctionFactor takes `roadLoad` and `accessory` for the offline
        // check (#475) alone: a figure on the site never uses them.
        const own = ['utils/correctionCheck.js', 'utils/conditionCorrection.js'];
        const callers = ALL.filter(x => /\bcorrect(ionFactor|ionBreakdown|RunDistance)\b/.test(x.text) && !own.some(f => x.file.endsWith(f)));
        expect(callers.length).toBeGreaterThan(0);
        expect(callers.filter(x => /\b(roadLoad|accessory)\s*[:,}]/.test(x.text)).map(x => x.file)).toEqual([]);
        expect(ALL.filter(x => /from '[^']*\/correctionCheck'/.test(x.text)).map(x => x.file)).toEqual([]);
    });

    it('reads the correction note it writes', () => {
        // It was written to every corrected run and read by nothing, so a
        // corrected bar looked exactly like a measured one.
        const writers = consumersOf('_correction', []).filter(f => /RangeChartView/.test(f));
        expect(writers.length).toBeGreaterThan(0);
        const view = read('src/components/RangeChartView.jsx');
        expect(view).toMatch(/_correction\?\.note/);
    });

    it('draws the card band and its preview from the same measurements', () => {
        // The seam #340 opened: the crop step now shows the curator what the
        // card's band will keep of a photo. A preview is only worth having
        // while it agrees with the card, and the way it stops agreeing is the
        // quiet way — somebody tunes the band and the preview goes on drawing
        // last month's one, with nothing failing. So the numbers live in
        // utils/cardBand and nothing else may state them.
        const css = read('src/index.css');
        expect(css, 'the band overlap is restated in index.css — read --card-band-overlap')
            .not.toMatch(/margin-bottom:\s*-36px/);
        expect(css, 'the name\'s offset is restated in index.css — derive it from the overlap')
            .not.toMatch(/\.is-card-band\s+\.vehicle-media-title\s*\{\s*bottom:\s*45px/);

        const view = read('src/components/VehiclesView.jsx');
        expect(view, 'the card band\'s height is a literal in VehiclesView')
            .not.toMatch(/className="is-card-band"[^>]*height=\{140\}|height=\{140\}[^>]*is-card-band/);
        expect(view).toMatch(/CARD_BAND_HEIGHT/);

        // And the two surfaces that draw a band both read the module.
        for (const file of ['src/components/vehicles/VehicleMedia.jsx',
                            'src/components/vehicles/CardBandPreview.jsx']) {
            expect(read(file), `${file} draws a band without utils/cardBand`)
                .toMatch(/from '\.\.\/\.\.\/utils\/cardBand'/);
        }
    });

    it('frames every photo it draws by the focal point it stores', () => {
        // Built, migrated and never applied is the shape this suite exists for,
        // and a focal point is invisible when it is dropped: the photo simply
        // stays centered, exactly as it did before, and nothing errors.
        expect(read('src/components/vehicles/VehicleMedia.jsx'))
            .toMatch(/focalStyle\(vehicle\.image_focal_y/);
        // ...and the stylesheet turns those properties into a position. Without
        // this rule the variables are set and nothing reads them.
        expect(read('src/index.css')).toMatch(/\.vehicle-media-image\.has-focal\s*\{[^}]*var\(--focal\)/);
        // It reaches the database as its own key, and comes back with the photo
        // rather than on its own (vehicleInheritance PHOTO_KEYS).
        expect(read('src/services/DataService.js')).toMatch(/set\('image_focal_y'/);
        expect(read('src/utils/vehicleInheritance.js'))
            .toMatch(/PHOTO_KEYS = \[[^\]]*image_focal_y/);
        // And the editor writes it — the form field, not a second write path.
        expect(read('src/components/EditVehicleForm.jsx')).toMatch(/image_focal_y/);
    });

    it('marks a mixed cycle wherever a test speed is shown', () => {
        // The marker existed in Tests & Data and not on the charts, so a
        // mixed-cycle bar sat unmarked beside steady-state ones.
        const speedDisplays = ALL.filter(x =>
            /\.jsx$/.test(x.file) && /fmtSpeed\(run\.speed_mph/.test(x.text));
        expect(speedDisplays.length).toBeGreaterThan(0);
        for (const { file, text } of speedDisplays) {
            expect(text, `${file} shows a test speed without the mixed-cycle marker`)
                .toMatch(/speedBasisNote/);
        }
    });

    it('routes every chart that resolves a range basis through the correction', () => {
        const resolvers = ALL.filter(x => /(resolveRangeSource|pairRangeSource)\(/.test(x.text) && /\.jsx$/.test(x.file));
        expect(resolvers.length).toBeGreaterThan(0);
        for (const { file, text } of resolvers) {
            expect(text, `${file} resolves a range basis but never corrects it`)
                .toMatch(/correction[:\s]|correctionFactor/);
        }
    });

    it('takes chart colors from the stylesheet, not from retyped literals', () => {
        // The seam this closes: Chart.js takes colors as strings, so every
        // chart view carried its own `isDark ? 'rgb(226,232,240)' : …` copy of
        // the theme — eleven files, forty-eight literals, none of them reachable
        // from the token layer. The re-skin re-valued the tokens and every one
        // of these kept painting the old palette. All five PNG exports were
        // still flattening onto rgb(8,12,28), the card color from before the
        // re-skin, so an exported chart had a background the site no longer
        // used anywhere.
        //
        // Scoped to the AXIS FURNITURE — ticks, gridlines, the legend and the
        // export background — because that is what chartTheme resolves. Colors
        // drawn inside the canvas by a plugin (badge fills, marker strokes,
        // tooltip boxes) are still literals; they belong to the phases that
        // rebuild those charts, and adding them here before then would assert a
        // thing nobody has built yet.
        // Asserted as the ABSENCE of the old shape, not the presence of the new
        // one. `toMatch(/chartTheme\(\)/)` over a whole file passes as soon as
        // the file mentions chartTheme anywhere — a view that took its export
        // background from the token and went on retyping its axis colors would
        // have sailed through. Checked by mutating one back; it did not bite.
        const RETYPED = /\b(tickColor|gridColor|legendColor|tick|grid|legend|text|bgColor|bg)\s*=\s*isDark\s*\?/;
        const offenders = ALL
            .filter(x => /\.jsx$/.test(x.file) && RETYPED.test(x.text))
            .map(x => `${x.file}: ${x.text.match(RETYPED)[0]}…`);
        expect(offenders,
            'Chart axis furniture retyped as an isDark ternary. Use chartTheme(), '
            + 'which reads the same tokens the stylesheet does.')
            .toEqual([]);

        // Positively: the views that draw axes do call it.
        const users = ALL.filter(x => /\.jsx$/.test(x.file) && /chartTheme\(\)/.test(x.text));
        expect(users.length).toBeGreaterThan(5);

        // And nothing anywhere may reach for the pre-re-skin card color again.
        const stale = ALL.filter(x => /rgb\(8\s*,\s*12\s*,\s*28\)/.test(x.text)
            && !/utils\/chartTheme\.js$/.test(x.file));
        expect(stale.map(x => x.file),
            'rgb(8,12,28) was the card color BEFORE the re-skin — use chartTheme().background')
            .toEqual([]);
    });

    it('composes labels on every chart rather than hand-rolling them', () => {
        const charts = [
            'src/components/ChargingView.jsx',
            'src/components/RangeChartView.jsx',
            'src/components/ChargeCompareView.jsx',
            'src/components/RoadTripView.jsx',
            'src/components/PerformanceCurveView.jsx',
            'src/components/PerformanceCompareView.jsx',
        ];
        for (const f of charts) {
            expect(read(f), `${f} does not use the shared label composer`).toMatch(/buildSeriesLabels/);
        }
    });

    it("wraps Road Trip's By-test lane labels with the shared wrap helper (#454)", () => {
        const view = read('src/components/RoadTripView.jsx');
        // The tick callback must hand the lane labels to wrapAxisLabel (which is
        // wrapCanvasText underneath, the helper the other charts wrap with) — not
        // return the label as one long string.
        const callback = view.slice(view.indexOf('stepSize: 0.5,'),
                                    view.indexOf('suppress integer tick labels'));
        expect(callback.length).toBeGreaterThan(0);
        expect(callback).toMatch(/entryLabel\(validEntries\[idx\]\)/);
        // The gas car's lane is labeled with its own name (#555), not a house word.
        expect(callback).toMatch(/idx === validEntries\.length \? gasName/);
        expect(callback).toMatch(/wrapAxisLabel\(/);
        expect(callback).toMatch(/laneLabelBudget\(/);
        expect(callback).toMatch(/autoSkip:\s*false/);
        expect(read('src/utils/wrapCanvasText.js')).toMatch(/wrapCanvasText\(ctx, text, maxWidth, maxLines\)/);
    });

    it('renders vehicle images through the thumbnail resolver', () => {
        // image_url is the FULL-resolution original — 1600x900, ~210KB each, and
        // 91% of a cold first load when 23 of them render at once. Displaying it
        // directly is the regression: every surface must go through
        // displayImageUrl so it gets the card-sized rendition with a fallback.
        //
        // Presence checks (`vehicle.image_url ? 'Replace' : 'Upload'`) are fine
        // and deliberately not matched here — only uses that put the URL on the
        // wire are.
        //
        // Size photos (components/sizephotos/) are a different image with the
        // same column name: a cutout with no card rendition, shown only in the
        // vehicle form while a curator edits it, and in the card/row preview
        // (SizePhotoStrip) while a photo filter is on.
        const rendersRaw = ALL.filter(({ file, text }) =>
            /\.jsx$/.test(file) && !file.includes('components/sizephotos/') && !file.endsWith('vehicles/SizePhotoStrip.jsx') && (
                /src=\{[^}]*\.image_url/.test(text) ||
                /url\(\$\{[^}]*\.image_url/.test(text)
            ));
        expect(rendersRaw.map(x => x.file)).toEqual([]);
    });

    it('credits the source on every run-selector row', () => {
        // #205: RunSelector has two row renderers and only one of them carried
        // the ↗ links. Turning on pairMode swapped RunRow for PairRows, and the
        // Charging, Charge Compare and Road Trip selectors quietly stopped
        // crediting anybody — for over a year, in the three most-used views.
        //
        // These links are the attribution owed to the people who collected the
        // data, so a row that names a test must offer that test's source. The
        // count is the assertion a reviewer cannot eyeball: a new row renderer
        // arrives with a name and no link, and this fails.
        const selectors = [
            'src/components/RunSelector.jsx',
            'src/components/performance/PerformanceRunSelector.jsx',
        ];
        for (const f of selectors) {
            const text = read(f);
            expect(text, `${f} does not import the shared source-link component`)
                .toMatch(/import RunSourceLinks/);

            // Rendered names only. `label={run.name}` hands the name to a
            // control as a prop — SeriesColorPicker takes one for its header —
            // and counting those as rows made the ratio demand a source link
            // per prop. The `=` lookbehind is the whole difference between a
            // name a reader sees on a row and a name passed to a component.
            const names = (text.match(/(?<!=)\{run\.name\}/g) ?? []).length;
            const links = (text.match(/<RunSourceLinks/g) ?? []).length;
            expect(names, `${f} renders no run name — has the row renderer moved?`)
                .toBeGreaterThan(0);
            expect(links, `${f} names ${names} test(s) but renders only ${links} source link(s)`)
                .toBeGreaterThanOrEqual(names);
        }
    });

    it('keeps the source-link markup in one component', () => {
        // Four hand-rolled copies of the same <a> is how one of them came to be
        // missing. Anything rendering a run's source URL goes through
        // RunSourceLinks so there is a single place left to omit it.
        const handRolled = ALL.filter(({ file, text }) =>
            /\.jsx$/.test(file)
            && !/RunSourceLinks\.jsx$/.test(file)
            && /href=\{run\.(source_url|sourceUrl)\}/.test(text));
        expect(handRolled.map(x => x.file)).toEqual([]);
    });

    it('keeps the "About this chart" bubble last on every page', () => {
        // A convention all eight chart views already followed, and which held
        // only because nobody had appended anything after it. The first thing
        // added below the bubble (the EPA methodology card) broke it silently —
        // the help text ended up mid-page with a card after it.
        //
        // Anchored on JSX, not on line count: what matters is that no element
        // is rendered after the bubble in the returned tree.
        const views = ALL.filter(({ file, text }) =>
            /\.jsx$/.test(file) && /<ChartInfoBubble/.test(text));
        expect(views.length).toBeGreaterThan(5);

        for (const { file, text } of views) {
            const after = text.slice(text.lastIndexOf('<ChartInfoBubble'));
            // Only closing tags, braces and whitespace may follow it.
            const stray = after
                .replace(/<ChartInfoBubble[^/]*\/>/, '')
                .match(/<[A-Za-z][^>]*>/g) ?? [];
            expect(stray, `${file} renders ${stray[0]} after the info bubble`).toEqual([]);
        }
    });

    it('sends only columns the FE guide migration actually creates', () => {
        // The importer builds its payload in JS and the table is defined in SQL,
        // and nothing checks that the two agree. A mistyped column does not
        // throw at build or lint: Postgres rejects the row, or the value simply
        // never lands and the import reports success.
        //
        // Reading both and comparing is the only place that mismatch is visible
        // before it reaches a curator with a file to import.
        const svc = read('src/services/DataService.js');
        const body = svc.slice(svc.indexOf('export function feGuidePayload'));
        const payloadKeys = [...body.slice(0, body.indexOf('\n}')).matchAll(/^\s{4}([a-z_]+):/gm)]
            .map(m => m[1]);
        expect(payloadKeys.length).toBeGreaterThan(20);

        const sql = read('supabase/migrations/053_epa_fe_guide.sql');
        const create = sql.slice(sql.indexOf('CREATE TABLE epa_fe_guide'));
        const columns = new Set(
            [...create.slice(0, create.indexOf(');')).matchAll(/^\s{4}([a-z_]+)\s+[a-z]/gm)].map(m => m[1]),
        );

        const unknown = payloadKeys.filter(k => !columns.has(k));
        expect(unknown, `columns sent by the importer but absent from migration 053: ${unknown.join(', ')}`)
            .toEqual([]);
    });

    it('links a batch through the batch path, not a loop over the single-link one', () => {
        // AppContext.linkFeGuideRow refreshes every vehicle in the app after
        // each call — correct for one link, since the promoted figures reach a
        // vehicle card through epa_vehicle_mappings. Looping it over 98 test vehicles
        // ran the app's largest query 98 times, so the sweep appeared to hang
        // and only the last of 98 toasts survived. The batch path refreshes
        // once. Nothing about that is visible from either file alone.
        // The Guide-row sweep submits its whole queue the same way.
        const sweep = read('src/components/admin/GuideRowLinkSweep.jsx');
        const submitFn = sweep.slice(sweep.indexOf('const submit'));
        const body = submitFn.slice(0, submitFn.indexOf('\n    };'));

        expect(body, 'submit must call linkFeGuideRows, the batch path')
            .toMatch(/linkFeGuideRows\(/);
        expect(body, 'submit must not loop the single-link call')
            .not.toMatch(/linkFeGuideRow\(/);

        // And the batch path must refresh once rather than per link.
        const ctx = read('src/context/AppContext.jsx');
        const plural = ctx.slice(ctx.indexOf('const linkFeGuideRows'));
        const pluralBody = plural.slice(0, plural.indexOf('\n    };'));
        expect((pluralBody.match(/softRefreshVehicles\(/g) ?? []).length,
            'the batch wrapper should refresh exactly once').toBe(1);
    });

    it('lets the FE guide ranker see every year, and fetches what it ranks on', () => {
        // rankFeCandidates treats the model year as a SORT key and
        // bestFeCandidate has a dedicated wrong-year path — both written for
        // candidates spanning years. The query filtered to the test vehicle's exact
        // year, so neither could ever fire, and a 2027 ID. Buzz reported no
        // staged rows while its 2025 and 2026 rows sat in the table. Two modules
        // disagreeing about whether year filters or sorts is invisible unless
        // something reads them together.
        const svc = read('src/services/DataService.js');
        const body = svc.slice(svc.indexOf('async getFeGuideCandidates'));
        const fn = body.slice(0, body.indexOf('\n  }'));

        expect(fn, 'getFeGuideCandidates must not pre-filter the year the ranker sorts on')
            .not.toMatch(/eq\(\s*['"]model_year['"]/);

        // The select is narrowed, so anything the ranker or picker reads off a
        // candidate has to be named in it or it arrives undefined.
        const selected = new Set(
            // The select is GUIDE_VIEW_FIELDS plus what only the picker shows
            // (#374: candidates are checked against the lab data before linking).
            [
                ...(svc.match(/const GUIDE_VIEW_FIELDS = [`']([^`']*)[`']/)?.[1] ?? '').split(','),
                ...(fn.match(/\.select\(`\$\{GUIDE_VIEW_FIELDS\}((?:, [a-z_]+)*)`\)/)?.[1] ?? '').split(','),
            ].map(s => s.trim()).filter(Boolean),
        );
        const match = read('src/utils/feGuideMatch.js');
        const picker = read('src/components/epa/FeGuidePicker.jsx');
        const needed = new Set([
            ...[...match.matchAll(/\br(?:ow)?\.([a-z_]{3,})/g)].map(m => m[1]),
            // `\brow\.` rather than `best.row.` / `c.row.`, so columns read
            // inside CandidateFacts count too. It does not catch `linkedRow.`,
            // which is a different, fully-fetched row.
            ...[...picker.matchAll(/\brow\.([a-z_]+)/g)].map(m => m[1]),
        ]);

        const missing = [...needed].filter(k => !selected.has(k));
        expect(missing, `candidate columns read but not selected: ${missing.join(', ')}`).toEqual([]);
    });

    it('reaches Data Checks from the Admin view, on limits an admin can publish', () => {
        // Read-only and built on modules that already existed, so nothing would
        // break if it were never mounted — the shape this suite exists for.
        const admin = read('src/components/AdminView.jsx');
        expect(admin, 'AdminView must mount the panel').toMatch(/<DataChecksPanel\s*\/>/);

        const panel = read('src/components/admin/DataChecksPanel.jsx');
        expect(panel, 'the panel must run the checks').toMatch(/runDataChecks\(/);
        // Performance results are not on the vehicle object. Without these two
        // fetches the performance checks report nothing, and nothing says why.
        expect(panel).toMatch(/getPerformanceSummaries\(/);
        expect(panel).toMatch(/getPerformanceSessions\(/);

        // A limit that is not a knob can be tried on the panel but never kept
        // for anyone else.
        const knobs = read('src/constants/knobs.js');
        const checks = read('src/utils/dataChecks.js');
        const start = checks.indexOf('export const LIMIT_KEYS');
        const keys = [...checks.slice(start, checks.indexOf('];', start)).matchAll(/'(\w+)'/g)].map(m => m[1]);
        expect(keys.length).toBeGreaterThan(0);
        for (const key of keys) {
            expect(knobs, `limit ${key} has no knob, so it can never be published`).toContain(`key: '${key}'`);
        }

        // EPA tested must come from the test the derivations use, or a finding
        // describes a different run from the one the curator card shows.
        expect(read('src/utils/epaConfiguration.js')).toMatch(/preferredMctTest\(/);
        expect(checks).toMatch(/epaConfigurationFigures\(/);

        // Skips (migration 066). A skip recorded but never passed back into the
        // checks would be written and then ignored — the finding would stay on
        // screen after the curator was told it was skipped.
        expect(panel, 'the panel must load recorded skips').toMatch(/getDataCheckSkips\(/);
        expect(panel, 'the panel must be able to record and clear a skip').toMatch(/setDataCheckSkip\(/);
        expect(panel, 'the loaded skips must reach the checks').toMatch(/runDataChecks\([^)]*skips/s);

        // The upsert's conflict target must be the constraint the migration
        // creates, or re-skipping a finding fails instead of replacing it.
        const svc = read('src/services/DataService.js');
        const setter = svc.slice(svc.indexOf('async setDataCheckSkip'));
        expect(setter.slice(0, setter.indexOf('\n  }'))).toMatch(/onConflict:\s*'vehicle_id,check_key'/);
        // "Skip all" is one write, on the same conflict target.
        expect(panel, 'Skip all must go through the batch write').toMatch(/recordDataCheckSkips\(/);
        const batch = svc.slice(svc.indexOf('async recordDataCheckSkips'));
        expect(batch.slice(0, batch.indexOf('\n  }'))).toMatch(/onConflict:\s*'vehicle_id,check_key'/);
        expect(read('supabase/migrations/066_data_check_skips.sql')).toMatch(/UNIQUE \(vehicle_id, check_key\)/);
    });

    it('lets a curator choose the primary EPA configuration, and the checks follow it', () => {
        // The picker, the write and the checks are three files that each work
        // alone. A picker never mounted, or a choice the checks never read,
        // would store a primary that changes nothing anyone can see.
        const section = read('src/components/EpaVehicleSection.jsx');
        // The vehicle's EPA section marks a primary from its EPA Label
        // (or a card no label reaches); Data Checks keeps the picker.
        expect(section, 'the EPA Label must be handed the write').toMatch(/<VehicleEpaLabel[\s\S]*?onSetPrimary=\{\(mapping\) => onSetPrimary\(vehicle\.id, mapping\.id\)\}/);
        expect(read('src/components/epa/GuideRowMatchList.jsx'), 'the label must offer it').toMatch(/Mark as primary/);
        expect(read('src/components/RunsView.jsx'), 'RunsView must hand the write to the section')
            .toMatch(/onSetPrimary=\{setPrimaryEpaMapping\}/);
        expect(read('src/context/AppContext.jsx')).toMatch(/dataService\.setPrimaryEpaMapping\(/);
        expect(read('src/utils/dataChecks.js'), 'the checks must judge against the primary').toMatch(/primaryEpaMapping\(/);

        // getVehicles backs the whole app. Naming a column before its migration
        // is applied fails the entire query (055), so the mapping is a wildcard
        // and `is_primary` is only ever read off the row.
        const svc = read('src/services/DataService.js');
        // Up to the first use of the rows: the query is built in two halves (the
        // EPA embed can be dropped while migration 081 is unapplied), so the
        // select is no longer one string before `.order(`.
        const select = svc.slice(svc.indexOf('async getVehicles'), svc.indexOf('// Pass 1', svc.indexOf('async getVehicles')));
        // (`epa_coefficient_sets` names its own, older `is_primary` — that one is fine.)
        expect(select).toMatch(/epa_vehicle_mappings\(\*, epa_test_vehicles\(/);

        // The client writes one UPDATE; the index and the trigger that make
        // that safe must both be in the migration.
        const migration = read('supabase/migrations/067_primary_epa_configuration.sql');
        expect(migration).toMatch(/ON epa_vehicle_mappings\(vehicle_id\)\s+WHERE is_primary/);
        expect(migration).toMatch(/BEFORE INSERT OR UPDATE OF is_primary ON epa_vehicle_mappings/);
    });

    it('reads capacity and EPA range from the resolvers, not the hand-typed columns', () => {
        // vehicles.battery was Usable on some vehicles and Gross on others, and
        // seven readers disagreed about which (#323). A new reader of the column
        // brings that back without a single test failing, so they are counted.
        // Not after a quote: 'vehicle.battery' as a Compare Specs row KEY names
        // the row, and reads nothing.
        const COLUMN_READ = /(?<!['"`])\b(?:vehicle|v|veh|current|selectedSrc|parent|source|target)\??\.(battery|range)\b/;
        // Where the COLUMN itself is the subject, and why.
        const ALLOWED = {
            'src/utils/vehicleFigures.js':   'the resolvers — their estimated tier, deleted with the column',
            'src/utils/vehicleForm.js':      'the edit form writes the column until it is retired (#324 step 3, #325)',
            'src/services/DataService.js':   'writes the column',
            'src/utils/dataChecks.js':       'checks the column itself: battery-estimated, range-vs-label',
            'src/context/AppContext.jsx':    'the vehicle import resends the current column values',
            'src/utils/labelRangeCheck.js':  'documents the column it compares',
            'src/components/epa/EpaCuratorEditor.jsx': 'compares the label with the column; goes to Data Checks with the column',
        };
        const offenders = sourceFiles()
            .filter(f => !(f in ALLOWED))
            .filter(f => COLUMN_READ.test(read(f)))
            .map(f => `${f}: ${read(f).split('\n').find(l => COLUMN_READ.test(l)).trim()}`);
        expect(offenders, 'read vehicle.socWindowKwh / vehicle.epaRangeMi instead').toEqual([]);

        // The figures must be attached where every view gets its vehicles.
        expect(read('src/context/AppContext.jsx')).toMatch(/withVehicleFigures\(/);

        // And every chart whose plotted values rest on them must say which
        // source each series used — mixed sources looked identical before.
        for (const chart of ['ChargingView', 'ChargeCompareView', 'RoadTripView']) {
            expect(read(`src/components/${chart}.jsx`), `${chart} must name its figure sources`).toMatch(/figureSources\(/);
        }
        for (const chart of ['SpecsChartView', 'SpecsScatterView']) {
            expect(read(`src/components/${chart}.jsx`), `${chart} must name its figure sources`).toMatch(/fieldFigureSource\(/);
        }

        // An allowance that stops matching is a retired column nobody took off the list.
        for (const f of Object.keys(ALLOWED)) {
            expect(COLUMN_READ.test(read(f)), `${f} no longer reads the column — remove it from ALLOWED`).toBe(true);
        }
    });

    it('fixes a finding from Data Checks without losing the value it moves', () => {
        const panel = read('src/components/admin/DataChecksPanel.jsx');
        expect(panel, 'the panel must offer the column moves').toMatch(/columnMoves\(/);
        expect(panel, 'the panel must edit the fields a check compares').toMatch(/checkFields\(/);
        expect(panel, 'no-primary must be fixable in place').toMatch(/<PrimaryConfigurationPicker/);

        // A move writes the spec and then clears the column. Clearing first, or
        // clearing after a refused spec write, deletes the only copy of the value.
        const start = panel.indexOf('const moveValue');
        const body = panel.slice(start, panel.indexOf('\n    };', start));
        expect(body).toMatch(/const ok = await updateVehicleSpecs\([\s\S]*if \(!ok\) return;[\s\S]*updateVehicle\(/);

        // Which depends on the context REPORTING a failure; it used to swallow it.
        const ctx = read('src/context/AppContext.jsx');
        for (const fn of ['updateVehicle', 'updateVehicleSpecs']) {
            const at = ctx.indexOf(`const ${fn} = async`);
            const block = ctx.slice(at, ctx.indexOf('\n    };', at));
            expect(block, `${fn} must return true on success`).toMatch(/return true;/);
            expect(block, `${fn} must return false on failure`).toMatch(/return false;/);
        }
    });

    it('imports published results in bulk, against one list of sources', () => {
        expect(read('src/components/AdminView.jsx'), 'AdminView must mount the panel').toMatch(/<PublishedResultsPanel\s*\/>/);

        const batch = read('src/components/admin/ResultsBatchImport.jsx');
        for (const call of ['readBatch(', 'planRow(', 'rowWrite(', 'importPublishedResults(', 'ensureSourceId(']) {
            expect(batch, `the batch import must call ${call}`).toContain(call);
        }

        // Every way a result or session gets a source picks from the same list.
        // Free text at any one of them is how "C&D" split from "Car and Driver".
        for (const f of ['src/components/PastePublishedResultsModal.jsx', 'src/components/PerformanceImportModal.jsx']) {
            expect(read(f), `${f} must use the source list`).toMatch(/<SourcePicker/);
        }

        // Re-importing replaces a result's speed windows without ever leaving it
        // with none: the new rows go in before the old ones come out.
        const svc = read('src/services/DataService.js');
        const start = svc.indexOf('async replacePublishedResult');
        const body = svc.slice(start, svc.indexOf('\n  }\n', start));
        expect(body.indexOf('.insert(')).toBeGreaterThan(-1);
        expect(body.indexOf('.insert(')).toBeLessThan(body.indexOf('.delete()'));

        // Deleting a source must never delete what it published.
        expect(read('supabase/migrations/068_sources.sql')).toMatch(/source_id bigint REFERENCES sources\(id\) ON DELETE SET NULL/);
    });

    it('shows every test whose source, name or link disagrees, and opens its edit form (#426)', () => {
        const panel = read('src/components/admin/DataChecksPanel.jsx');
        expect(panel, 'the panel must mount the attribution check').toMatch(/<TestAttributionCheck\s*\/>/);

        const check = read('src/components/admin/TestAttributionCheck.jsx');
        // Reads the tests and the source list, and judges them by the pure check.
        expect(check).toMatch(/testAttribution\(fleet, \{ sources, socRanges/);
        expect(check).toMatch(/useSources\(\)/);
        // The curve's span comes from its points, never from runs.start_soc/end_soc.
        expect(check).toMatch(/dataService\.getSocRanges\(/);
        // Every finding the check can raise has a filter option, and each row opens its edit.
        expect(check).toMatch(/ATTRIBUTION_FINDINGS\.filter\(/);
        expect(check).toMatch(/testHref\(\{[^}]*edit: true/);

        // …and the edit link lands on the form: App carries the flag, RunsView acts on it.
        expect(read('src/App.jsx')).toMatch(/editOnFocus=\{focusRunEdit\}/);
        expect(read('src/App.jsx')).toMatch(/get\('edit'\) === '1'/);
        expect(read('src/components/RunsView.jsx')).toMatch(/if \(target && canEdit\(vehicle\)\) handleEditRun\(target\)/);
    });

    it('takes a test\'s source from the source list, never from free text (#426)', () => {
        const runs = read('src/components/RunsView.jsx');
        // Both forms — create and edit — mount the field; two inputs typed by hand
        // is how "Out of Spec" came to be spelled 35 ways.
        expect((runs.match(/<SourceField/g) ?? []).length, 'create and edit must both mount SourceField').toBe(2);
        expect(read('src/components/SourceField.jsx')).toMatch(/<SourcePicker/);
        expect(runs, 'no hand-typed source input may come back').not.toMatch(/placeholder="Source \(e\.g\./);
        // What is written is the canonical name; a source typed as new joins the list.
        expect((runs.match(/await sourceToWrite\(/g) ?? []).length, 'create, CSV import and edit must resolve the source').toBe(3);
        expect(runs).toMatch(/ensureSourceId\(pickedSource\(/);
        expect(runs).toMatch(/startingName\(/);
    });

    it('chooses a session\'s source from the source list, and starts a session from its test (#426)', () => {
        const edit = read('src/components/SessionEditModal.jsx');
        expect(edit, 'the session form must mount the source field').toMatch(/<SourceField/);
        expect(edit, 'no hand-typed source input may come back').not.toMatch(/key: 'sourceName'/);
        // What is written is the canonical name; a source typed as new joins the list.
        expect(edit).toMatch(/runSourceText\(sources, sourcePick/);
        expect(edit).toMatch(/ensureSourceId\(pickedSource\(/);
        // A session created from a test starts with that test's own fields.
        expect(read('src/components/SessionControl.jsx')).toMatch(/\.\.\.sessionSeedFromRun\(run, sources\)/);
    });

    it('lets a variant inherit color, photo and tags by pointer, and keeps editors on own values', () => {
        // Resolved where the figures are, so every reader of the fleet sees it.
        const ctx = read('src/context/AppContext.jsx');
        expect(ctx).toMatch(/withVehicleFigures\(withPlatforms\(withInheritance\(shown, manufacturers\), platformsById\)\)/);
        // The brand's color (#311) reaches the fleet only through that second
        // argument, and is set from Admin and pulled from the card.
        expect(read('src/components/admin/BrandRegistry.jsx')).toMatch(/updateManufacturer\(id, updates\)/);
        expect(read('src/components/admin/BrandRegistry.jsx')).toMatch(/onSave\(brand\.id, \{ color: hex \}\)/);
        expect(read('src/components/VehiclesView.jsx')).toMatch(/<PullColorButton vehicle=\{vehicle\} onUpdate=\{onUpdate\} \/>/);
        expect(read('src/components/vehicles/PullColorButton.jsx')).toMatch(/sampleImageColor/);
        expect(read('src/components/EditVehicleForm.jsx')).toMatch(/Clear color/);
        expect(ctx, 'createVariant must link every run the source shows that the lineage does not bring').toMatch(/dataService\.createVariant\(source, variantLinkPlan\(source\)\)/);

        // Editors read own values. A form seeded from the resolved ones saves
        // the source's color or tags onto the variant and cuts the pointer.
        expect(read('src/utils/vehicleForm.js')).toMatch(/vehicle\.own \? vehicle\.own\.color/);
        expect(read('src/components/VehiclesView.jsx')).toMatch(/setFormTags\(ownValues\(vehicle\)\.tags\)/);
        expect(read('src/components/RunsView.jsx')).toMatch(/setVehicleFormTags\(ownValues\(vehicle\)\.tags\)/);
        expect(read('src/components/admin/TagRegistry.jsx')).toMatch(/ownValues\(v\)\.tags/);
        const cardPickers = read('src/components/VehiclesView.jsx').match(/stored=\{ownValues\(vehicle\)\.color\}/g) ?? [];
        expect(cardPickers.length, 'both card color pickers must store the own color').toBe(2);
        expect(read('src/components/EditVehicleForm.jsx')).toMatch(/ownValues\(editingVehicle \?\? \{\}\)\.image_url/);

        // The button sits beside Copy wherever Copy is.
        for (const f of ['src/components/VehiclesView.jsx', 'src/components/RunsView.jsx']) {
            expect(read(f), `${f} must offer New variant beside Copy`).toMatch(/<NewVariantButton/);
        }
        expect(read('src/App.jsx').match(/onCreateVariant=/g)?.length).toBe(2);
    });

    it("suggests a variant's EPA configuration to curators, and never lends its figures", () => {
        // #341 first had a variant READ its source's configuration; on the live
        // data every figure that produced was wrong. The source now only
        // suggests, and a suggestion is a link like any other.
        const section = read('src/components/EpaVehicleSection.jsx');
        expect(section).toMatch(/const showSuggestions = canEdit && /);
        expect(section).toMatch(/const variantSource = showSuggestions \? suggestionSource\(vehicle, vehicles\)/);
        expect(section).toMatch(/<VariantEpaSuggestions[\s\S]*?onLink=\{onLink\}/);
        expect(read('src/context/AppContext.jsx')).toMatch(/dataService\.getEpaSuggestionCandidates\(/);

        // The figures read the vehicle's own links only.
        const figures = read('src/utils/vehicleFigures.js');
        expect(figures).toMatch(/primaryEpaMapping\(vehicle\?\.epa_mappings\)/);
        expect(figures).not.toMatch(/suggestionSource|spec_source_vehicle_id/);
    });

    it('carries a vehicle\'s platforms from the database to every place it is shown (#318)', () => {
        // Section 1 holds and shows the data. Each hop is a place it could
        // stop: stored, loaded, inherited, edited, imported, displayed.
        const migration = read('supabase/migrations/072_platforms.sql');
        expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS platforms/);
        expect(migration).toMatch(/mechanical_platform_id bigint REFERENCES platforms/);
        expect(migration, 'a link must point at a platform of its own kind').toMatch(/check_vehicle_platform_kinds/);

        const ctx = read('src/context/AppContext.jsx');
        expect(ctx).toMatch(/dataService\.getPlatforms\(\)/);
        expect(ctx).toMatch(/platformsById,/);
        expect(ctx, 'an import must create the platforms it names').toMatch(/plan\.summary\.newPlatforms/);
        expect(read('src/services/DataService.js'), 'a write must not name columns an unmigrated database lacks')
            .toMatch(/if \(this\.platformsAvailable\)/);
        expect(read('src/utils/vehicleInheritance.js')).toMatch(/PLATFORM_KEYS = \['mechanical_platform_id', 'electrical_platform_id'\]/);
        expect(read('src/utils/vehicleForm.js'), 'the form must seed OWN links, or saving cuts the pointer')
            .toMatch(/mechanical_platform_id: vehicle\.own \? vehicle\.own\.mechanical_platform_id/);

        expect(read('src/components/EditVehicleForm.jsx')).toMatch(/<PlatformPicker/);
        expect(read('src/components/AdminView.jsx')).toMatch(/<PlatformRegistry \/>/);
        expect(read('src/components/ImportVehiclesModal.jsx')).toMatch(/buildImportPlan\([^)]*platforms/);
        expect(read('src/utils/parseVehicleImport.js')).toMatch(/mechanical_platform: \[/);

        expect(read('src/components/vehicles/VehicleCardFigures.jsx')).toMatch(/<PlatformLine vehicle=\{vehicle\} \/>/);
        expect(read('src/components/ViewSpecsModal.jsx')).toMatch(/<PlatformFacts vehicle=\{liveVehicle\} \/>/);
        expect(read('src/hooks/useVehicleRows.js')).toMatch(/buildVehicleRows\(vehicles, \{[^}]*platformsById/);
    });

    it('carries the #352 spec fields to a column, the importer and View Specs', async () => {
        // The schema is the single source, so a field reaches each place for
        // free — as long as each place still derives from it. This pins both.
        const { SPEC_CATEGORIES } = await import('../utils/vehicleSpecSchema');
        const { vehicleColumnByKey } = await import('../utils/vehicleTable');
        const { resolveColumn } = await import('../utils/parseVehicleImport');
        const added = [
            'charging.v2h', 'charging.v2g', 'charging.plug_and_charge', 'charging.native_supercharger_access',
            'charging.dc_400v_charging', 'charging.max_dc_400v_kw', 'charging.battery_chemistry', 'charging.preconditioning', 'charging.heat_pump',
            'towing.towing_capacity_lbs', 'towing.payload_lbs',
            'warranty.battery_years', 'warranty.battery_miles', 'warranty.basic_years', 'warranty.basic_miles',
        ];
        for (const key of added) {
            const [cat, field] = key.split('.');
            const def = SPEC_CATEGORIES.find(c => c.key === cat)?.fields.find(f => f.key === field);
            expect(def, `${key} is in the schema`).toBeTruthy();
            expect(vehicleColumnByKey(key), `${key} is a vehicle-table column`).toBeTruthy();
            expect(resolveColumn(key), `${key} imports by its key`).toMatchObject({ kind: 'spec', catKey: cat, fieldKey: field });
            expect(resolveColumn(def.label), `${key} imports by its label`).toMatchObject({ kind: 'spec', catKey: cat, fieldKey: field });
        }
        expect(vehicleColumnByKey('charging.dc_400v_charging').hint, 'a schema hint is the column tooltip')
            .toMatch(/Superchargers installed before V4/);
        expect(read('src/components/VehicleSpecsDisplay.jsx'), 'View Specs shows the hint on the label').toMatch(/title=\{row\.hint/);
        expect(read('src/components/EditSpecsForm.jsx'), 'so does the spec editor').toMatch(/title=\{field\.hint\}/);
        expect(read('src/components/VehicleSpecsDisplay.jsx'), 'View Specs must render every schema field')
            .toMatch(/SPEC_CATEGORIES\.filter/);
    });

    it('marks a value a platform provided wherever an inherited spec is marked (#352)', () => {
        // Resolved once, own → source → platform, and every reader of the
        // provenance marks the platform's values as its own kind of basis.
        const helpers = read('src/utils/specHelpers.js');
        expect(helpers).toMatch(/platformProvides\(vehicle\?\.platforms\)/);
        expect(read('src/components/ViewSpecsModal.jsx')).toMatch(/fromPlatform=\{fromPlatform\}/);
        expect(read('src/components/VehicleSpecsDisplay.jsx')).toMatch(/fromPlatform\?\.get\(/);
        expect(read('src/utils/vehicleTable.js')).toMatch(/notes\[col\.key\] = `from \$\{platform\.name\}`/);
        const editor = read('src/components/EditSpecsForm.jsx');
        expect(editor, 'the editor\'s hints must name the platform').toMatch(/providedBy=\{fromPlatform\.get\(fieldKey\)/);
        expect(editor, 'a platform\'s chemistries are offered, never filled in').toMatch(/chemistrySuggestions\(electrical\)/);
        expect(read('src/components/admin/DataChecksPanel.jsx')).toMatch(/providedBy=\{fallback\?\.fromPlatform/);
    });

    it('carries a charging test\'s preconditioning from the database to the table and the peek (#352)', () => {
        expect(read('supabase/migrations/073_run_preconditioned.sql')).toMatch(/ADD COLUMN IF NOT EXISTS preconditioned boolean/);
        const ds = read('src/services/DataService.js');
        expect(ds, 'written on add').toMatch(/preconditioned: toPreconditioned\(run\.preconditioned\)/);
        expect(ds, 'written on edit').toMatch(/preconditioned: toPreconditioned\(updates\.preconditioned\)/);
        expect(read('src/context/AppContext.jsx')).toMatch(/case 'preconditioned':/);
        expect(read('src/components/RunsView.jsx').match(/<PreconditionedSelect/g)).toHaveLength(2);   // add and edit
        expect(read('src/utils/chargeWindows.js')).toMatch(/preconditioned: run\.preconditioned/);
        expect(read('src/utils/vehicleTable.js')).toMatch(/preconditionedNote\(tested\.run\.preconditioned\)/);
        expect(read('src/utils/testDetails.js')).toMatch(/fact\('Preconditioned'/);
    });

    it('carries a charging test\'s charger class from the database to the composite curve (#366, #313)', () => {
        expect(read('supabase/migrations/076_run_charger_voltage_class.sql')).toMatch(/ADD COLUMN IF NOT EXISTS charger_voltage_class smallint/);
        const ds = read('src/services/DataService.js');
        expect(ds, 'written on add').toMatch(/charger_voltage_class: toChargerClass\(run\.chargerVoltageClass/);
        expect(ds, 'written on edit').toMatch(/charger_voltage_class: toChargerClass\(updates\.chargerVoltageClass\)/);
        expect(read('src/context/AppContext.jsx')).toMatch(/case 'chargerVoltageClass':/);
        expect(read('src/components/RunsView.jsx').match(/<ChargerClassSelect/g)).toHaveLength(2);   // add and edit
        expect(read('src/utils/compositeCurve.js'), 'the composite must read it').toMatch(/run\.charger_voltage_class/);
        expect(read('src/utils/testDetails.js')).toMatch(/fact\('Charger'/);
    });

    it('stores composite curves as runs, rebuilt on every charging-test write (#313)', () => {
        expect(read('supabase/migrations/077_run_composite.sql')).toMatch(/ADD COLUMN IF NOT EXISTS composite jsonb/);
        const ctx = read('src/context/AppContext.jsx');
        // Every write path that can change a vehicle's charging tests rebuilds.
        for (const fn of ['addRun', 'updateRun', 'deleteRun', 'replaceRunData', 'mergeRunData', 'duplicateRun', 'copyRunToVehicle']) {
            // To the next declaration at the provider's own indent — the function's end.
            const start = ctx.indexOf(`    const ${fn} = async`);
            const body = ctx.slice(start, ctx.indexOf('\n    const ', start + 1));
            expect(body, `${fn} must rebuild composites`).toMatch(/refreshComposites(Around)?\(/);
        }
        expect(read('src/services/DataService.js'), 'points carry n + spread').toMatch(/extra_data:\s*\{ n: p\.n/);
        expect(read('src/components/admin/DataChecksPanel.jsx')).toMatch(/<CompositeMaintenance \/>/);
        expect(read('src/components/RunsView.jsx'), 'curators set the default in Tests & Data').toMatch(/<CompositeRunCard/);
    });

    it('rebuilds the composites of every vehicle that inherits a test, not just its own', () => {
        const ctx = read('src/context/AppContext.jsx');
        const body = (fn) => {
            const start = ctx.indexOf(`    const ${fn} = async`);
            return ctx.slice(start, ctx.indexOf('\n    const ', start + 1));
        };
        // A write to a test that a variant reads through a spec link moves the
        // variant's composite too.
        for (const fn of ['updateRun', 'deleteRun', 'replaceRunData', 'mergeRunData']) {
            expect(body(fn), `${fn} must reach the vehicles inheriting the test`).toMatch(/refreshCompositesAround\(/);
        }
        // A delete takes the spec links with it, so who inherited is read first.
        expect(body('deleteRun')).toMatch(/inheritorsOf\(runId\)[\s\S]*dataService\.deleteRun/);
        expect(body('deleteVehicle')).toMatch(/inheritorsOf\([\s\S]*dataService\.deleteVehicle[\s\S]*refreshComposites/);
        // The other end of a link: adding, re-scaling or removing one, and a new variant.
        for (const fn of ['addSpecLink', 'updateSpecLink', 'deleteSpecLink']) {
            expect(body(fn), `${fn} must rebuild the target's composites`).toMatch(/refreshComposites\(/);
        }
        expect(body('createVariant')).toMatch(/dataService\.rebuildComposites\(/);
        // The rebuild reads what it inherits, scaled as the chart scales it.
        const ds = read('src/services/DataService.js');
        expect(ds).toMatch(/buildInheritedRuns\(\{ id: vehicleId, spec_links: links\.data \}, runById, runToVehicle, lineageTests\)/);
        expect(ds).toMatch(/shapePoint\(p, r\._efficiencyFactor \?\? 1, r\._capacityFactor \?\? 1\)/);
    });

    it('brings charging tests down the lineage, and stops them at a battery revision (086)', () => {
        const ds = read('src/services/DataService.js');
        const ctx = read('src/context/AppContext.jsx');
        // Both doors a vehicle's runs come through build the lineage's tests.
        expect(ds, 'getVehicles reads the lineage').toMatch(/buildInheritedRuns\(v, runById, runToVehicle, lineageChargingTests\(v, byId\)\)/);
        expect(ds, 'the composite rebuild reads it too').toMatch(/rebuildComposites\(vehicle, lineage = \[\]\)[\s\S]*getVehicleRuns\(vehicle\.id, lineage\)/);
        // Every rebuild is handed the lineage, or a variant's composite forgets
        // the tests it inherits.
        expect(ctx).toMatch(/const lineage = chargingLineage\(raw, /);
        expect(ctx).toMatch(/rebuildComposites\(v, chargingLineage\(v, byId\)\)/);
        // A test added above reaches the variants below, and their composites.
        const body = (fn) => {
            const start = ctx.indexOf(`    const ${fn} = async`);
            return ctx.slice(start, ctx.indexOf('\n    const ', start + 1));
        };
        for (const fn of ['addRun', 'duplicateRun', 'copyRunToVehicle']) {
            expect(body(fn), `${fn} must reach the variants below`).toMatch(/refreshLineageHeirs\(/);
        }
        // A write to a test rebuilds every variant reading it down the lineage.
        expect(ctx).toMatch(/const inheritorsOf = \(runIds\) => \{[\s\S]*?lineageInheritors\(id, vehicles\)/);
        // Changing the source, the revision or the factor re-resolves the lineage.
        expect(body('updateVehicle')).toMatch(/if \(lineageChanged\) await reresolveLineage\(vehicleId\)/);
        // The two fields are saved, only where the columns exist.
        expect(ds).toMatch(/if \(this\.batteryRevisionAvailable\) \{\s*set\('battery_revision'/);
        // The source vehicle is chosen on the vehicle form, and seeded from the record.
        expect(read('src/components/EditVehicleForm.jsx')).toMatch(/<SourceVehiclePicker/);
        expect(read('src/components/EditSpecsForm.jsx')).not.toMatch(/<VehicleCombobox/);
        expect(read('src/utils/vehicleForm.js')).toMatch(/battery_revision: !!vehicle\.battery_revision/);
        // A lineage test with no link gets one on its first change.
        expect(read('src/components/RunsView.jsx')).toMatch(/overrideInheritedRun\(run, \{ \[f\.field\]: next \}, vehicle\.id\)/);
        // The lineage tree marks where tests stop.
        expect(read('src/components/vehicles/LineageTree.jsx')).toMatch(/<BatteryRevisionNote/);
    });

    it('measures a composite from the start SoC, built live from its tests (#408)', () => {
        const view = read('src/components/ChargingView.jsx');
        expect(view, 'an "… Added" axis measures from the start').toMatch(/const measuresFromStart = raceActive \|\| plotsAdded/);
        expect(view, 'every curve from the one start SoC (owner, 2026-11-14)').toMatch(/compositeFrom\(members, raceThreshold\)/);
        expect(view, 'tests are cut at the same start').toMatch(/if \(measuresFromStart && !live\)/);
        expect(view, 'a viewer builds from the same tests as a curator').toMatch(/statisticalRuns\(vehicle\)/);
        expect(view, 'the plot draws the live build').toMatch(/live\?\.points \?\? runDataCache\[run\.id\]/);
        expect(view, 'its start, and what it left out, are named').toMatch(/measured from \$\{live\.start\}%/);
        expect(view, 'the default start reaches back as far as its tests allow').toMatch(/earliestStart\(members\)/);
        expect(view, 'an "… Added" Y spreads the tests as drawn').toMatch(/spreadAlong\(seriesFrom\(members\.filter\(m => used\.has/);
        expect(view, 'a thin start estimates the spread from all its tests').toMatch(/spreadAlong\(seriesFrom\(members, live\.fullStart\), xs\)/);
        expect(view, 'and the legend says how many it rests on').toMatch(/\$\{live\.tests\.length\} of \$\{live\.of\} tests/);
        expect(view, 'that spread is its own setting, off by default').toMatch(/chartConfig\.addedSpread \?\? false/);
        expect(read('src/utils/chartUrlState.js'), 'and rides the URL').toMatch(/p\.set\('aspread', '1'\)/);
    });

    it('takes a composite as the default charging curve everywhere: DEF → composite → newest (#313)', () => {
        expect(read('src/components/ChargingView.jsx'), 'the Charging chart').toMatch(/defaultChargingRun\(\{ runs: vehicleRows\.map/);
        expect(read('src/utils/runUtils.js'), 'Charge Stop + Road Trip, via pairedChargingRun').toMatch(/\?\? nativeComposite\(charging\)/);
        expect(read('src/utils/chargeWindows.js'), 'the vehicle table').toMatch(/nativeComposite\(covering/);
    });

    it('draws a composite as a composite, and names what it left out (#313)', () => {
        const view = read('src/components/ChargingView.jsx');
        expect(view, 'what it left out is named in its ⓘ').toMatch(/compositeExplainer\(run\.composite, units\)/);
        expect(view, 'thin support must be marked').toMatch(/THIN_SUPPORT/);
        expect(view, 'the test spread must be shaded').toMatch(/edge\('spreadLo'\)/);
        expect(view, 'its ⓘ sits where a source link would').toMatch(/renderRunSource=\{run => isCompositeRun\(run\)/);
        expect(read('src/components/RunSelector.jsx'), 'a derived row is told apart by its name').toMatch(/run-name-derived/);
        expect(read('src/utils/colorUtils.js'), 'a composite wears the vehicle color').toMatch(/r\.composite \? -compositeClassRank\(r\.composite\)/);
        expect(read('src/utils/chartUrlState.js'), 'the spread toggle rides the URL').toMatch(/p\.set\('cspread'/);
    });

    it('draws Modeled vs Tested under the EPA tab, keeping it a chart mode (#338)', () => {
        const app = read('src/App.jsx');
        expect(app, 'the header must light the parent tab').toMatch(/const headerTab = view === 'runs' \? 'vehicles' : navTabFor\(view\)/);
        expect(app).toMatch(/view=\{headerTab\}/);
        expect(app, 'only top-level categories are tabs').toMatch(/chartCategories=\{TOP_CHART_CATEGORIES\}/);
        expect(app, 'EPA\'s own sub-tabs are its All EVs section').toMatch(/group: 'All EVs'/);
        expect(app, 'a tab\'s sub-nav must carry the chart modes under it').toMatch(/\.\.\.chartModesUnder\(parentStrip\.tab\)/);
        expect(app).toMatch(/epa:\s+\{ tab: 'epa'/);
        expect(app, 'a chart mode keeps its pop-out wherever it is drawn').toMatch(/end=\{showsPopout && popoutButton\}[\s\S]*end=\{showsPopout && popoutButton\}/);
        expect(app, 'and showsPopout covers every chart mode').toMatch(/const showsPopout = Boolean\(activeChartCategory\)/);
        expect(read('src/components/shell/SubTabStrip.jsx'), 'a sub-tab\'s description is its tooltip').toMatch(/title=\{description\}/);
    });

    it('makes Cards and List sub-nav items and one Chart for both spec charts (#338)', () => {
        const app = read('src/App.jsx');
        expect(app, 'App owns Cards or List now').toMatch(/viewMode=\{vehiclesMode\}/);
        expect(app).toMatch(/vehicles: \{ tab: 'vehicles', items: VEHICLES_STRIP_ITEMS/);
        expect(app, 'the spec chart is handed the mode switch').toMatch(/onModeChange=\{handleChartModeChange\}/);
        expect(read('src/components/SpecChart.jsx'), 'the bar/scatter switch lives in the spec chart sidebar').toMatch(/<SpecChartKind mode=\{mode\} onChange=\{onModeChange\} \/>/);
        expect(app, 'a header tab returns to the chart mode last shown under it').toMatch(/onNavigate=\{navigateToTab\}/);
        expect(read('src/components/VehiclesView.jsx'), 'the in-page toggle is gone').not.toMatch(/setViewMode/);
        expect(read('src/components/shell/SubTabStrip.jsx'), 'sections are labeled').toMatch(/subtab-section-label/);
        expect(read('src/components/shell/NavMenu.jsx'), 'and survive the collapse').toMatch(/nav-menu-section/);
    });

    it('shows the opened vehicle in the header and closes it from its page (#338)', () => {
        const app = read('src/App.jsx');
        expect(app).toMatch(/openedVehicle=\{currentActiveVehicle\}/);
        expect(app).toMatch(/onCloseVehicle=\{closeVehicle\}/);
        expect(app, 'the page gets the way back and the way out').toMatch(/onBack=\{\(\) => navigateTo\('vehicles'\)\}\s+onClose=\{closeVehicle\}/);
        expect(app, 'Vehicles & Specs returns to the vehicle page').toMatch(/if \(mode === 'runs'\)/);
        const nav = read('src/components/shell/AppNav.jsx');
        expect(nav, 'Tests & Data is no longer a tab').not.toMatch(/key: 'runs'/);
        expect(nav).toMatch(/className="opened-vehicle"/);
        expect(nav, 'and survives the collapse as a menu item').toMatch(/label: `↳ \$\{openedVehicle\.name\}`/);
        const page = read('src/components/RunsView.jsx');
        expect(page, 'Close vehicle is on the page').toMatch(/onClick=\{onClose\}>\s*× Close vehicle/);
        expect(page, 'the summary card selects the vehicle, as a card does').toMatch(/vehicle-card vehicle-summary[\s\S]{0,80}\s+onClick=\{\(\) => toggleVehicleSelection\(vehicle\.id\)\}/);
    });

    it('gives Reference a tab, a sub-nav and a URL, with stubs for #354 and #355 (#338)', () => {
        const app = read('src/App.jsx');
        expect(read('src/components/shell/AppNav.jsx')).toMatch(/\{ key: 'reference', label: 'Reference' \}/);
        expect(app).toMatch(/reference: \{ tab: 'reference', items: REFERENCE_STRIP_ITEMS/);
        expect(app, 'a link restores it').toMatch(/if \(tab === 'reference'\)/);
        expect(app, 'and it writes its own').toMatch(/p\.set\('tab', 'reference'\)/);
        expect(app).toMatch(/<ReferenceSection\s+subtab=\{referenceSubtab\}\s+platformId=\{referencePlatformId\}/);
    });

    it('opens Reference on Explainers, and reaches Platforms only by name (#444)', () => {
        const app = read('src/App.jsx');
        const section = read('src/components/reference/ReferenceSection.jsx');
        expect(section, 'a bare ?tab=reference is Explainers').toMatch(/DEFAULT_REFERENCE_SUBTAB = 'explainers'/);
        // The constant means "what a bare URL opens" and nothing else: the
        // platform paths must not borrow it to mean Platforms.
        expect(app, 'a platform link names Platforms').toMatch(/subtab: 'platforms', platformId: String\(id\)/);
        expect(app).toMatch(/setReferenceSubtab\('platforms'\)/);
        expect(app, 'openPlatform does not use the default').not.toMatch(/subtab: DEFAULT_REFERENCE_SUBTAB, platformId/);
        expect(app, 'a pid with no sub is read as Platforms, from the URL and from history')
            .toMatch(/referenceSubtabFromParam\(p\.get\('sub'\), pid\)/);
        expect(app).toMatch(/referenceSubtabFromParam\(e\.state\.subtab, e\.state\.platformId\)/);
        expect(app, 'a platform page is written as ?pid= alone')
            .toMatch(/referenceSubtab === 'platforms' && referencePlatformId != null\) p\.set\('pid'/);
        expect(read('src/components/reference/PlatformPage.jsx'), 'the crumb back to the list names it')
            .toMatch(/href="\?tab=reference&sub=platforms"/);
    });

    it('lists Explainers before Platforms in the Reference sub-nav (#444)', async () => {
        const { REFERENCE_SUBTAB_IDS } = await import('../components/reference/ReferenceSection');
        expect(REFERENCE_SUBTAB_IDS).toEqual(['explainers', 'platforms']);
    });

    it('reads the Reference sub-tab out of a URL or history state (#444)', async () => {
        const { referenceSubtabFromParam, DEFAULT_REFERENCE_SUBTAB } = await import('../components/reference/ReferenceSection');
        expect(DEFAULT_REFERENCE_SUBTAB).toBe('explainers');
        expect(referenceSubtabFromParam(null), '?tab=reference').toBe('explainers');
        expect(referenceSubtabFromParam('bogus')).toBe('explainers');
        expect(referenceSubtabFromParam('platforms'), '?tab=reference&sub=platforms').toBe('platforms');
        expect(referenceSubtabFromParam('explainers')).toBe('explainers');
        expect(referenceSubtabFromParam(null, '12'), '?tab=reference&pid=12, which predates the flip').toBe('platforms');
        expect(referenceSubtabFromParam(undefined, 12), 'a history state with only a platform').toBe('platforms');
        expect(referenceSubtabFromParam('explainers', '12'), 'a named sub-tab wins').toBe('explainers');
    });

    it('opens a platform\'s page from every place a platform is named (#354)', () => {
        const app = read('src/App.jsx');
        expect(app, 'App provides the way in').toMatch(/<NavigationContext\.Provider value=\{\{ openPlatform[ ,]/);
        expect(app, 'and restores ?pid=').toMatch(/const pid = p\.get\('pid'\) \|\| null;[\s\S]*?setReferencePlatformId\(pid\)/);
        expect(read('src/components/vehicles/PlatformLine.jsx'), 'the card line and View Specs').toMatch(/<PlatformLink platform=/);
        expect(read('src/components/VehicleSpecsDisplay.jsx'), 'a provided value\'s basis').toMatch(/from <PlatformLink platform=\{platform\} \/>/);
        expect(read('src/utils/vehicleTable.js'), 'a table note names its platform').toMatch(/links\[col\.key\] = \{ platformId: platform\.id \}/);
        expect(read('src/components/vehicles/VehicleTableGrid.jsx')).toMatch(/link=\{platformNoteLink\(row\.links\?\.\[col\.key\], openPlatform\) \?\? explainerNoteLink\(row\.links\?\.\[col\.key\], openExplainer\)\}/);
        expect(read('src/components/tables/TableCell.jsx'), 'without borrowing the test peek').toMatch(/const noteLink = test \?\? link/);
    });

    it('opens an explainer from a link, and restores it from the URL (#355)', () => {
        const app = read('src/App.jsx');
        expect(app, 'App provides the way in').toMatch(/<NavigationContext\.Provider value=\{\{ openPlatform, openExplainer[ ,]/);
        expect(app, 'and restores ?topic=').toMatch(/setReferenceTopic\(p\.get\('topic'\) \|\| null\)/);
        expect(app, 'and writes it back').toMatch(/p\.set\('topic', referenceTopic\)/);
        expect(read('src/components/reference/ReferenceSection.jsx'), 'Reference mounts the section')
            .toMatch(/<ExplainersSection topic=\{topic\}/);
        expect(read('src/components/reference/PlatformPage.jsx'), 'a platform\'s 400 V support links its explainer')
            .toMatch(/<ExplainerLink topic="400v-charger-compatibility"/);
    });

    it('lays out every List row on the header\'s grid, with one set of actions (#338)', () => {
        const view = read('src/components/VehiclesView.jsx');
        expect(view, 'the header row is drawn').toMatch(/<VehicleListHeader/);
        expect(view, 'every row gets the same ⋯ menu').toMatch(/<VehicleRowMenu label=\{vehicle\.name\} items=\{rowMenuItems\(vehicle, dismiss\)\} \/>/);
        expect(view, 'the Tests column').toMatch(/<TestCounts vehicle=\{vehicle\}/);
        const css = read('src/index.css');
        expect(css, 'rows and header share the tracks').toMatch(/\.vehicle-row,\s*\.vehicle-list-head \{\s*display: grid;\s*grid-template-columns: var\(--vehicle-list-cols\)/);
        expect(css, 'no auto track, or the empty header cell collapses it').not.toMatch(/--vehicle-list-cols:[^;]*\bauto;/);
    });

    it('links every test count to its Tests & Data sub-tab, without selecting the vehicle', () => {
        // The card and the row both select on click; a count that forgets to
        // stop the click looks linked and quietly toggles the selection too.
        const view = read('src/components/VehiclesView.jsx');
        expect(view, 'the card\'s figures open their tests').toMatch(/<VehicleCardFigures[^>]*onOpenSubtab=\{onViewRuns\}/);
        expect(read('src/components/vehicles/VehicleCardFigures.jsx'), 'the card\'s counts open their tests').toMatch(/<TestCountPills [^>]*onOpenSubtab=\{onOpenSubtab\}/);
        expect(view, 'the list\'s counts open their tests').toMatch(/<TestCounts [^>]*onOpenSubtab=\{onViewRuns\}/);
        expect(read('src/components/vehicles/TestCounts.jsx'), 'and the click stays off the row')
            .toMatch(/e\.stopPropagation\(\); onOpenSubtab\(vehicle, category\.subtab\)/);
        expect(read('src/App.jsx'), 'App takes the sub-tab, checked against the real ones')
            .toMatch(/const viewVehicleRuns = \(v, sub\) => \{[^}]*RUNS_SUBTAB_IDS\.includes\(sub\)[\s\S]*onViewRuns=\{viewVehicleRuns\}/);
        const cats = read('src/utils/vehicleDataCategories.js');
        for (const m of cats.matchAll(/subtab: '(\w+)'/g)) {
            expect(read('src/components/RunsView.jsx'), `${m[1]} is a real sub-tab`).toMatch(new RegExp(`id: '${m[1]}'`));
        }
    });

    it('links a tested figure to its test, and lands on it', () => {
        // Built once and unconnected, a link that navigates nowhere looks
        // exactly like one that works until someone clicks it.
        const app = read('src/App.jsx');
        expect(app, 'the main window must give the table a way to open a test')
            .toMatch(/<VehicleTable onOpenTest=\{openTest\}/);
        expect(app, 'a ?run= link must survive a load').toMatch(/p\.get\('run'\)/);
        expect(app, 'Tests & Data must be told which test to land on').toMatch(/focusRunId=\{focusRunId\}/);
        const runs = read('src/components/RunsView.jsx');
        expect(runs).toMatch(/data-run-id=\{run\.id\}/);
        expect(runs).toMatch(/is-link-target/);
        // The table hands each cell its test, and the cell links the note.
        expect(read('src/components/vehicles/VehicleTableGrid.jsx')).toMatch(/test=\{testLink\(row\.tests\[col\.key\]/);
        expect(read('src/components/tables/TableCell.jsx')).toMatch(/is-test-link/);
        expect(read('src/index.css')).toMatch(/\.card\.is-link-target\s*\{/);
    });

    it('makes the vehicle table a selection surface over the whole fleet', () => {
        const app = read('src/App.jsx');
        // Mounted with no selection gate: the table is where a selection is made.
        expect(app, 'App must mount the vehicle table for specstable').toMatch(/chartMode === 'specstable' && \(?\s*<VehicleTable[ />]/);
        expect(app).not.toMatch(/selectedVehicles\.length > 0 && chartMode === 'specstable'/);
        // The chart URL writer must carry the table's own parameters, or every
        // selection change wipes the reader's columns, sort and filters.
        expect(read('src/utils/chartUrlState.js')).toMatch(/startsWith\(VEHICLE_TABLE_PARAM_PREFIX\)/);

        // No chart waits for a pick any more: tabs and sub-tabs are never
        // disabled for an empty selection, entering restores the remembered
        // mode, and an empty chart says so and points at ＋ Add (the vehicle
        // quick-add) instead of drawing a blank page.
        expect(read('src/components/shell/AppNav.jsx')).not.toMatch(/Select a vehicle first/);
        expect(app).not.toMatch(/Select a vehicle first/);
        expect(app).toMatch(/entryModeFor\(/);
        expect(app, 'an empty chart must show the shared empty state')
            .toMatch(/chartMode !== 'specstable' && selectedVehicles\.length === 0 && !isSpecChartMode\(chartMode\) && chartMode !== 'drivesetup' && \(\s*<SelectionEmptyState/);
        // The spec chart can plot every filtered vehicle, so it shows the same
        // empty state itself, with its way out, instead of vanishing.
        expect(read('src/components/SpecChart.jsx')).toMatch(/<SelectionEmptyState chart=\{labelForMode\(mode\)\}/);
        expect(read('src/components/SelectionEmptyState.jsx')).toMatch(/＋ Add/);

        // Selecting here IS the app's selection — no second, local notion of chosen.
        const table = read('src/components/VehicleTable.jsx');
        expect(table).toMatch(/toggleVehicleSelection/);
        expect(table).toMatch(/selectedVehicles\.map/);
        expect(table, 'the table must not keep its own selected ids').not.toMatch(/useState\([^)]*[Ss]elected/);

        // Sorting reorders the selection (#457) — through the one guarded writer,
        // from the pure reorder, never by writing the selection state directly.
        const sortHandler = table.slice(table.indexOf('const sortBy = '), table.indexOf('const rowProps'));
        expect(sortHandler, 'the sort handler must reorder the selection').toMatch(/reorderSelectionBySort\(/);
        expect(sortHandler, 'the reorder must go through setVehicleSelection').toMatch(/setVehicleSelection\(next\)/);
        expect(table, 'the table must not call the raw selection setter').not.toMatch(/setSelectedVehicles/);
        expect(read('src/utils/sortSelection.js').replace(/\/\*[\s\S]*?\*\//g, ''), 'the reorder is pure: it writes nothing').not.toMatch(/setVehicleSelection|setSelectedVehicles|localStorage/);
        // "Pin is local, select is global": the word stays out of this table.
        expect(table.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')).not.toMatch(/pin/i);
        // The selected band says it is kept across the site, at the top.
        expect(read('src/components/vehicles/VehicleTableGrid.jsx')).toMatch(/Selected · \{selectedRows\.length\}[\s\S]*maintained site-wide, at the top/);

        // The mechanisms are shared, not copied.
        // The vehicle table's grid is its own file since #448 (Home draws the same
        // one, read-only), so the vehicle table is checked in two places.
        const grid = read('src/components/vehicles/VehicleTableGrid.jsx');
        expect(grid, 'the grid must use the shared sort header').toMatch(/import SortHeader from/);
        expect(grid, 'the grid must draw data cells through TableCell').toMatch(/<TableCell/);
        expect(grid, 'the grid must not draw its own bar markup').not.toMatch(/guide-spark/);
        expect(table, 'the live table must draw through the shared grid').toMatch(/<VehicleTableGrid/);
        expect(table, 'the live table must restate clipped cells with useCellPeek').toMatch(/useCellPeek\([^)]*\)[\s\S]*peekProps=\{peekProps\}[\s\S]*peek=\{cellPeek\}/);
        for (const f of ['src/components/epa/guide/GuideTable.jsx']) {
            expect(read(f), `${f} must use the shared sort header`).toMatch(/import SortHeader from/);
            // Cells go through TableCell, which restates clipped text on hover;
            // a bare <td> for data would clip silently again.
            expect(read(f), `${f} must draw data cells through TableCell`).toMatch(/<TableCell/);
            expect(read(f), `${f} must not draw its own bar markup`).not.toMatch(/guide-spark/);
            // ...and the restatement is the shared peek, not a browser title.
            expect(read(f), `${f} must restate clipped cells with useCellPeek`).toMatch(/useCellPeek\([^)]*\)[\s\S]*\{\.\.\.peekProps\}[\s\S]*\{cellPeek\}/);
        }
        // The vehicle table's name TEXT opens the vehicle's card in a popover;
        // the rest of the name cell picks the row, as in the guide table. Other
        // cells open details.
        expect(read('src/components/vehicles/VehicleTableGrid.jsx')).toMatch(/<VehicleCardPopover/);
        expect(read('src/components/vehicles/VehicleTableGrid.jsx')).toMatch(/onClick=\{selectable \? \(e\) => \{ e\.stopPropagation\(\); onToggle\(row\.id\); \} : undefined\}/);
        expect(read('src/components/epa/guide/GuideTable.jsx')).toMatch(/onClick=\{\(e\) => \{ e\.stopPropagation\(\); onToggleSelect\(row\.id\); \}\}/);
        // Community flags reach the table's cells (flagging itself stays in View Specs).
        expect(read('src/components/vehicles/VehicleTableGrid.jsx')).toMatch(/flagged=\{row\.flagged\.has\(col\.key\)\}/);
        expect(read('src/hooks/useCellPeek.jsx'), 'a flagged cell must peek even when it fits').toMatch(/dataset\.peek !== 'always'/);
        // Widths by what a column holds are one vocabulary in both column lists,
        // and the shared header is what turns it into a class.
        expect(read('src/components/tables/SortHeader.jsx')).toMatch(/col\.holds/);
        for (const f of ['src/utils/vehicleTable.js', 'src/utils/feGuideBrowse.js']) {
            expect(read(f), `${f} must size columns with holds`).toMatch(/holds: 'short-values'/);
            expect(read(f), `${f} must size columns with holds`).toMatch(/holds: 'long-text'/);
        }
        // Sorting and bar scaling are one implementation for both tables.
        for (const f of ['src/utils/vehicleTable.js', 'src/utils/feGuideBrowse.js']) {
            expect(read(f), `${f} must sort and scale through tableColumns`).toMatch(/sortByColumn[\s\S]*barMaximaOf[\s\S]*barPercentOf|from '\.\/tableColumns'/);
            expect(read(f)).not.toMatch(/Number\.isFinite\(n\) && n > max/);
        }
        expect(read('src/components/epa/guide/GuideColumnPicker.jsx')).toMatch(/<ColumnPicker/);
        expect(table).toMatch(/<ColumnPicker/);
        // Charging summaries (#346): every call that writes a session's points
        // re-summarizes it, or the table's charge rate silently goes stale after
        // the first edit. Import, duplicate and copy all go through addRun.
        const ds = read('src/services/DataService.js');
        const body = (name) => ds.slice(ds.indexOf(`async ${name}(`), ds.indexOf('\n  async ', ds.indexOf(`async ${name}(`) + 1));
        expect(body('addRun'), 'addRun must summarize').toMatch(/writeChargeSummary\(/);
        expect(body('mergeRunData'), 'mergeRunData must summarize').toMatch(/refreshChargeSummary\(/);
        expect(body('replaceRunData'), 'replaceRunData must summarize').toMatch(/writeChargeSummary\(/);
        for (const name of ['duplicateRun', 'copyRunToVehicle', 'importTableauSessions']) {
            expect(body(name), `${name} must write through addRun`).toMatch(/this\.addRun\(/);
        }
        // ...the best is chosen where every vehicle figure is, never stored...
        expect(read('src/utils/vehicleFigures.js')).toMatch(/chargeBest: bestChargeWindows\(/);
        expect(ds, 'the per-vehicle best is read-time only').not.toMatch(/chargeBest|charge_best/);
        // ...and a curator can reach the backfill.
        expect(read('src/components/admin/DataChecksPanel.jsx')).toMatch(/<ChargeSummaryMaintenance/);

        // Presets (#335) go through the shared picker, and every column change
        // goes through the path that remembers which preset it left.
        expect(table).toMatch(/<PresetPicker/);
        expect(table).toMatch(/onChange=\{changeColumns\}/);
        expect(table).not.toMatch(/onChange: setColumns|onChange=\{setColumns\}/);
    });

    it('reaches the reconciliation sweep from the Admin view', () => {
        // The sweep's whole value is being somewhere a curator lands. It is a
        // read-only view built on modules that already existed, so nothing else
        // in the codebase would break if it were never mounted — which is the
        // exact shape this suite exists for.
        const admin = read('src/components/AdminView.jsx');
        expect(admin, 'AdminView must mount the sweep').toMatch(/<EpaAuditSweep\s*\/>/);

        // And it must reach real data. The query is deliberately unfiltered:
        // a test vehicle with no guide row still has phases that can contradict its
        // own stated ranges, and those are the ones nobody has looked at.
        const svc = read('src/services/DataService.js');
        const body = svc.slice(svc.indexOf('async getEpaTestVehiclesForAudit'));
        const fn = body.slice(0, body.indexOf('\n  }'));
        expect(fn, 'the audit query must not filter to linked test vehicles')
            .not.toMatch(/\.not\(\s*['"]fe_guide_row_id['"]/);

        // Every column the checks read has to be selected or it arrives
        // undefined and the check silently reports "not checked".
        for (const col of ['cd_range_combined_calc', 'cd_range_hwy_calc',
                           'unadj_city_mpge', 'unadj_hwy_mpge', 'label_range_published',
                           'epa_test_phases', 'equiv_test_weight_lbs', 'total_dc_energy_kwh',
                           'ac_recharge_kwh']) {
            expect(fn, `the audit query must select ${col}`).toMatch(new RegExp(col));
        }

        // The per-test ranges specifically (#227). They fall back to the
        // test vehicle's when absent, so forgetting them in a query does not error —
        // it silently reinstates the cross-test comparison the fix removed.
        const testsSelect = fn.slice(fn.indexOf('epa_tests('));
        expect(testsSelect.slice(0, testsSelect.indexOf(')')),
            'the audit query must select the per-test cd ranges')
            .toMatch(/cd_range_combined_calc/);
    });

    it('sets the preferred test when a guide row is linked, and clears it on unlink', () => {
        // The selection is evidence from the guide row. Linking without setting
        // it leaves every figure on an unsettled default; unlinking without
        // clearing it keeps steering from a source the record no longer has.
        const svc = read('src/services/DataService.js');
        const link = svc.slice(svc.indexOf('async linkFeGuideRow('));
        expect(link.slice(0, link.indexOf('\n  }')), 'linkFeGuideRow must select a test')
            .toMatch(/selectTestForGuide\(/);
        const unlink = svc.slice(svc.indexOf('async unlinkFeGuideRow('));
        expect(unlink.slice(0, unlink.indexOf('\n  }')), 'unlinkFeGuideRow must clear it')
            .toMatch(/preferred_test_number\s*=\s*null/);

        // And it has to be READ back. The derivation falls back to most-recent
        // when the column is absent, so a query that forgets it silently
        // reinstates the default with nothing to show anything went wrong.
        // getVehicles (and the explainers' modeled-efficiency preview) read the
        // record through EPA_TEST_VEHICLE_FIELDS, so the column is checked there.
        const q = svc.slice(svc.indexOf('async getEpaTestVehiclesForAudit'));
        expect(q.slice(0, q.indexOf('\n  }')), 'getEpaTestVehiclesForAudit must select preferred_test_number')
            .toMatch(/preferred_test_number/);
        const fields = svc.match(/const EPA_LAB_COLUMNS = `([^`]*)`/)?.[1] ?? '';
        expect(fields, 'EPA_LAB_COLUMNS must select preferred_test_number').toMatch(/preferred_test_number/);
        const vehiclesQuery = svc.slice(svc.indexOf('async getVehicles'));
        expect(vehiclesQuery.slice(0, vehiclesQuery.indexOf('\n  }')), 'getVehicles must read EPA_STARTUP_FIELDS')
            .toMatch(/epa_test_vehicles\(\$\{EPA_STARTUP_FIELDS\}\)/);
        expect(read('src/utils/epaRecordFromTestVehicle.js'),
            'the derivation must honor the selection')
            .toMatch(/preferred_test_number/);
    });

    it('shows a band its own evidence, and pays for it only on the admin panel', () => {
        // These bounds decide whether a figure is flagged on every EPA card and
        // all of them were set by hand. The corpus can say what the real spread
        // is — but only where that costs nothing: the knob panel, on the same
        // fetch the statistics view already makes. A vehicle card must never
        // pull the corpus to decorate a row.
        const knobs = read('src/components/admin/ConstantsKnobs.jsx');
        expect(knobs, 'the knob panel must show each band its evidence')
            .toMatch(/allBandEvidence\(/);
        expect(knobs, 'and judge the live value, not the default')
            .toMatch(/bandVerdict/);

        for (const f of ['src/components/EpaVehicleSection.jsx',
                         'src/components/epa/DerivedValues.jsx']) {
            expect(read(f), `${f} must not pull the corpus`)
                .not.toMatch(/BandEvidence|getTestVehiclesForCertStats/);
        }
    });

    it('lets a curator pick the test, through the path that persists it', () => {
        // #228's own words: the warning "tells you a choice was made without
        // letting you make it". The control has to be mounted, and it has to
        // write through saveTestVehicle — which is what tags the field `manual` and
        // appends the audit entry. A direct write would skip both, and unlink
        // would then wipe the choice, because isCuratorOwned looks for that tag.
        const editor = read('src/components/epa/EpaCuratorEditor.jsx');
        expect(editor, 'the curator editor must mount the picker')
            .toMatch(/<PreferredTestPicker/);
        expect(editor, 'the picker must write through the buffered save path')
            .toMatch(/saveTestVehicle\('preferred_test_number'/);

        // One copy of the default's rule. The picker labels a row "Automatic";
        // if that label and the derivation disagreed the control would be
        // describing behavior it does not have.
        const picker = read('src/components/epa/PreferredTestPicker.jsx');
        expect(picker, 'the picker must use the shared default, not its own copy')
            .toMatch(/defaultMctTest/);
        expect(read('src/utils/epaRecordFromTestVehicle.js'),
            'the derivation must use the same one').toMatch(/defaultMctTest\(/);
        expect(picker, 'the picker must not re-implement the tie-break')
            .not.toMatch(/localeCompare/);
    });

    it('builds speed curves on the steady-state η, and statistics on the raw one', () => {
        // Two directions, and both matter.
        //
        // The curve predicts steady cruise, so it must resolve a cruise η —
        // reverting it to deriveDrivetrainEta would silently drop every range
        // figure ~13% with nothing to show for it.
        const deriv = read('src/utils/epaDerivations.js');
        const builder = deriv.slice(deriv.indexOf('export function buildEpaCurveFromModel'));
        expect(builder.slice(0, builder.indexOf('\n}')), 'the curve builder must use the cruise η')
            .toMatch(/resolveCurveEta\(/);
        expect(read('src/utils/epaCurveSubjects.js'), 'so must the subject model')
            .toMatch(/resolveCurveEta\(/);

        // And the statistics must NOT. ETA_BAND is calibrated on HWFET values,
        // and ss_eta_ratio divides the steady-state η by this one — correcting
        // it there would make the ratio circular and drift the very constant
        // the correction is derived from.
        const stats = read('src/utils/epaCertStats.js');
        expect(stats, 'cert statistics must measure the raw HWFET η')
            .toMatch(/deriveDrivetrainEta\(/);
        expect(stats, 'and must not correct it').not.toMatch(/resolveCurveEta/);
    });

    it('windows every speed chart on the knob its data is computed from', () => {
        // CURVE_SPEED_RANGE decides how far buildEpaCurveFromModel computes.
        // EpaCurvesView had the same numbers written out as chart.js axis
        // bounds, so widening the knob extended the data and drew the extra
        // points off-screen — the curve was right and nobody could see it.
        // EpaCurveExplorer carried a comment warning about exactly this and
        // the other view never got the fix.
        for (const f of ['src/components/EpaCurvesView.jsx',
                         'src/components/epa/curves/EpaCurveExplorer.jsx']) {
            const text = read(f);
            expect(text, `${f} must window on CURVE_SPEED_RANGE`)
                .toMatch(/min: xMin \?\? convSpeed\(CURVE_SPEED_RANGE\[0\]|min: scale\.xMin \?\? convSpeed\(CURVE_SPEED_RANGE\[0\]/);
            expect(text, `${f} must not hardcode the curve's speed bounds`)
                .not.toMatch(/convSpeed\(\s*\d+\s*,/);
        }
    });

    it('checks a recomputed range against the test it derived from', () => {
        // The test vehicle's cd_range_* is set at import from the FIRST procedure-77
        // test while the derivation uses the most RECENT, so reading the test vehicle
        // compared one laboratory's phases against another's stated figures.
        // On the real CLA 350 that was a 3.06% disagreement that was really two
        // runs a month apart. Both readers must go through statedRanges.
        for (const f of ['src/utils/epaAudit.js', 'src/components/EpaVehicleSection.jsx']) {
            const text = read(f);
            expect(text, `${f} must not read cd_range off the test vehicle`)
                .not.toMatch(/cityMi:\s*(g|group|testVehicle)\??\.cd_range_combined_calc/);
            expect(text, `${f} must compare against the derivation test's ranges`)
                .toMatch(/statedRanges/);
        }
    });

    it('makes no judgment the per-vehicle card does not', () => {
        // A finding shown in the sweep and not on the vehicle's own card would
        // mean the sweep had grown a second opinion. It calls the four checks
        // and must not define thresholds of its own.
        const audit = read('src/utils/epaAudit.js');
        for (const fn of ['checkStatedRanges', 'checkUnadjustedMpge',
                          'checkLabelInvariant', 'checkRecordIntegrity']) {
            expect(audit, `epaAudit must call ${fn}`).toMatch(new RegExp(`${fn}\\(`));
        }
        expect(audit, 'epaAudit must not carry thresholds of its own')
            .not.toMatch(/TOLERANCE|_BAND\s*=/);
    });

    it('refreshes the vehicle after every FE guide mutation', () => {
        // All three write to epa_test_vehicles, which reaches the page only through
        // the vehicle's epa_vehicle_mappings. Without a refetch the card keeps
        // rendering pre-link values, so the curator cannot see whether the row
        // they picked was right without reloading — which defeats the point of a
        // picker whose whole job is making the link checkable.
        //
        // FeGuidePicker does fire an onChanged callback, but EpaVehicleSection's
        // onTestVehicleChanged prop is never supplied by RunsView, so that path is
        // inert. Asserting on the context is asserting on the one that runs.
        const ctx = read('src/context/AppContext.jsx');
        for (const fn of ['linkFeGuideRow', 'unlinkFeGuideRow', 'acceptFeGuideValues']) {
            const body = ctx.slice(ctx.indexOf(`const ${fn} = async`));
            expect(body.slice(0, body.indexOf('\n    };')), `${fn} must refresh the vehicle`)
                .toMatch(/softRefreshVehicles\(\)/);
        }
    });

    it('puts the derivation checks with the data, not on the public chart', () => {
        // They started on the Charts tab, which was the wrong home: that diagram
        // answers a reader's question about the CAR, and "the bags do not
        // reconcile" is a fact about our RECORD of it — useful to a curator and
        // noise to everyone else.
        //
        // Both halves asserted, because either alone passes while broken: the
        // curator view must run and render them, and the chart must not.
        const curator = read('src/components/EpaVehicleSection.jsx');
        const checks  = read('src/components/epa/EpaDerivationChecks.jsx');
        const chart   = read('src/components/EpaCurvesView.jsx');
        const diagram = read('src/components/epa/EpaMethodologyDiagram.jsx');

        expect(curator, 'the curator view must run all three checks').toMatch(/checkStatedRanges\(/);
        expect(curator, 'the curator view must test the label invariant').toMatch(/checkLabelInvariant\(/);
        expect(curator, 'the checks must be rendered').toMatch(/<EpaDerivationChecks/);
        expect(checks, 'the verdicts must reach the page').toMatch(/rangeCheck\?\.checked/);
        expect(checks, 'an impossible label must be shown').toMatch(/invariant\?\.violated/);

        for (const [name, text] of [['EpaCurvesView', chart], ['EpaMethodologyDiagram', diagram]]) {
            expect(text, `${name} must not carry curator diagnostics`)
                .not.toMatch(/checkStatedRanges|checkLabelInvariant|checkUnadjustedMpge/);
        }
    });

    it('builds the methodology diagram from selected vehicles, not sample records', () => {
        // The diagram ran on two transcribed fixtures for three phases while
        // reading as though it described the car on screen. It was correct and
        // it was not about your vehicle, and nothing in the code said so except
        // a banner that had to be remembered.
        //
        // Both halves are asserted because either alone passes while broken:
        // importing the adapter proves nothing if the render still maps
        // fixtures, and dropping the fixtures proves nothing if no real test vehicle
        // reaches the model.
        const view = read('src/components/EpaCurvesView.jsx');

        expect(view, 'the diagram must go through the test vehicle adapter')
            .toMatch(/epaRecordFromTestVehicle\(/);
        expect(view, 'sample records must not feed the rendered diagram')
            .not.toMatch(/METHODOLOGY_FIXTURES/);
        // The adapter's reasons exist to be shown; computing them and dropping
        // them on the floor is the same silence in a different place.
        expect(view, 'a configuration with no derivation must say why')
            .toMatch(/NO_RECORD_REASONS/);
    });

    it('fetches every EPA column the vehicle card reads', () => {
        // getVehicles names its columns explicitly, and migration 053 added
        // eleven more that nothing widened the list for. Promotion wrote them
        // correctly and the card read them as null: six label figures blank on
        // screen while sitting in the database, and `fe_guide_row_id` missing
        // meant a linked test vehicle still rendered the "link me" picker.
        //
        // Nothing fails loudly when a column is absent from a Supabase select —
        // the field is simply undefined — so this is the only place the two
        // lists can be held together.
        // The list is EPA_TEST_VEHICLE_FIELDS, which getVehicles reads the record through.
        const svc = read('src/services/DataService.js');
        const columns = svc.match(/const EPA_LAB_COLUMNS = `([^`]*)`/)?.[1] ?? '';
        const vehiclesQuery = svc.slice(svc.indexOf('async getVehicles'));
        expect(vehiclesQuery.slice(0, vehiclesQuery.indexOf('\n  }'))).toMatch(/epa_test_vehicles\(\$\{EPA_STARTUP_FIELDS\}\)/);
        // The startup read is slim (#501): what the figures read stays, and what only
        // the EPA views read comes from getEpaDetail. A figure must not change
        // because a column went missing, so the tests keep their headline columns.
        const slim = svc.match(/const EPA_SLIM_LAB_FIELDS = `([^`]*)`/)?.[1] ?? '';
        for (const c of ['procedure_code', 'total_dc_energy_kwh', 'ac_recharge_kwh', 'test_date', 'test_number']) {
            expect(slim, `the startup read must keep epa_tests.${c}`).toMatch(new RegExp(`\\b${c}\\b`));
        }
        expect(slim).not.toMatch(/epa_coefficient_sets|epa_test_phases/);

        const promo = read('src/utils/feGuidePromotion.js');
        const targets = [...promo.matchAll(/^\s+\w+:\s+'(\w+)',/gm)].map(m => m[1]);
        expect(targets.length).toBeGreaterThan(10);

        // Everything the Guide overlay fills, plus the tags the UI needs to interpret it.
        const needed = [...new Set([...targets, 'overrides'])];
        const missing = needed.filter(c => !new RegExp(`\\b${c}\\b`).test(columns));
        expect(missing, `getVehicles does not fetch: ${missing.join(', ')}`).toEqual([]);
        // Which Guide row is linked comes through the certifications (#374, 084
        // dropped the record's own column); without it a linked test vehicle
        // still renders the "link me" picker.
        expect(svc.match(/const CERTIFICATIONS_EMBED = `([^`]*)`/)?.[1]).toMatch(/^certifications:epa_certification_test_vehicles\(id, fe_guide_row_id,/);
        expect(svc).toMatch(/const EPA_STARTUP_FIELDS = `\$\{EPA_SLIM_LAB_FIELDS\}, \$\{CERTIFICATIONS_EMBED\}`/);
    });

    it('loads the startup queries in parallel', () => {
        // Seven independent queries were awaited one after another, six of them
        // returning under 4KB. That was ~900ms of blank screen spent purely on
        // round trips. An eighth query appended below the Promise.all rather
        // than inside it silently restores the waterfall.
        const ctx = read('src/context/AppContext.jsx');
        const init = ctx.slice(ctx.indexOf('async function initializeApp'));
        const body = init.slice(0, init.indexOf('\n    }'));

        expect(body, 'initializeApp no longer batches its startup queries')
            .toMatch(/await Promise\.all\(\[/);

        const serialAwaits = body.match(/(?:const|let)\s+\w+\s*=\s*await\s+dataService\./g) ?? [];
        expect(serialAwaits, 'a startup query is awaited outside the Promise.all')
            .toEqual([]);
    });

    it('keeps vehicleLabel out of graph labeling', () => {
        // The vehicle's free-text name is a SELECTION label. Charts must compose
        // from atoms instead — see #170.
        const roadTrip = read('src/components/RoadTripView.jsx');
        const labelCalls = roadTrip.match(/label:\s*vehicleLabel\(/g) ?? [];
        expect(labelCalls).toEqual([]);
    });
});

describe('one correction, everywhere it is applied', () => {
    // Four charts and the table each built their own conditions object, and a
    // field added to one (wind, for the composite range) reached none of the
    // others; each also corrected to the Admin standard while the table let a
    // reader choose. Every correction now reads the run through runConditions
    // and corrects to the reader's target (utils/correctionSettings.js).
    const sources = () => [
        'src/utils/rangeSource.js', 'src/utils/compositeRange.js',
        'src/components/ChargingView.jsx',
        // The Range chart corrects through correctRunDistance, which "Show the
        // math" also calls, so the conditions are built there (2026-11-08).
        'src/utils/conditionCorrection.js',
    ];

    it('has the Range chart correct through correctRunDistance', () => {
        expect(read('src/components/RangeChartView.jsx')).toMatch(/correctRunDistance\(/);
    });

    it('builds every correction\'s conditions in one place', () => {
        for (const file of sources()) {
            const src = read(file);
            expect(src, `${file} corrects`).toMatch(/correctionFactor\(/);
            expect(src, `${file} must read the run through runConditions`).toMatch(/correctionFactor\(runConditions\(/);
        }
        // Road Trip corrects per trip, from a basis that carries the run's
        // conditions, so its runConditions call is where the basis is built.
        const trip = read('src/utils/tripEfficiency.js');
        expect(trip).toMatch(/correctionFactor\(basis\.conditions/);
        expect(trip).toMatch(/conditions: runConditions\(run, session\)/);
    });

    // Road Trip had two speed models: the correction priced a trip at its
    // speed, and the simulation re-priced it again with its own aero-only
    // factor — a no-op when corrected, the only pricing when not, and
    // towing's. One path now: every trip is priced by tripEfficiency, through
    // the correction model, and the simulation takes the figure as given.
    it('prices every Road Trip trip through one function, and the simulation prices no speed', () => {
        const view = read('src/components/RoadTripView.jsx');
        expect(view.match(/simulateRoadTrip\(/g), 'only simulateAt calls the simulation').toHaveLength(1);
        expect(view).toMatch(/const simulateAt = \(priced, speedMph, inputs\) =>\s*\(\{ \.\.\.simulateRoadTrip\(/);
        expect(view.match(/efficiencyAtSpeed\(/g)?.length, 'priced only through tripEfficiency').toBeGreaterThan(0);
        expect(view, 'a correction applied at rangeSource would be applied twice').not.toMatch(/correction: \{ mode: correctionMode/);
        const sim = read('src/utils/roadTripSimulation.js');
        expect(sim).not.toMatch(/AERO_FRACTION|testSpeedMph|towingMode/);
        expect(read('src/utils/roadTripSpread.js')).not.toMatch(/correctionFactor\(/);
    });

    it('hands every chart\'s correction control the reader\'s target', () => {
        for (const file of ['src/components/RangeChartView.jsx', 'src/components/ChargingView.jsx',
                            'src/components/RoadTripView.jsx', 'src/components/ChargeCompareView.jsx']) {
            const src = read(file);
            for (const use of src.match(/<CorrectionControl[^>]*\/>/g) ?? []) {
                expect(use, `${file}: a CorrectionControl without the target edits nothing the charts read`).toMatch(/target=\{/);
            }
        }
    });

    it('shares the target between the charts and the table, and writes it to the URL once', () => {
        const app = read('src/App.jsx');
        const codec = read('src/utils/chartUrlState.js');
        expect(codec).toMatch(/encodeCorrection\(/);
        expect(codec).toMatch(/decodeCorrection\(/);
        expect(app, 'the table must get App\'s target, not its own').toMatch(/correctionTarget=\{chartConfig\.correctionTarget\}[\s\S]{0,200}onCorrectionTargetChange=/);
        // And the mode: a reader who turns correction off on a chart must see
        // the table's reported-test figures as measured too.
        expect(app, 'the table must get the reader\'s correction mode').toMatch(/<VehicleTable[^>]*correctionMode=\{chartConfig\.correctionMode/);
    });
});

describe('the charger current class (#313, migration 092)', () => {
    it('is written by the form, normalized on the way in and out, and read by the composite', () => {
        const runs = read('src/components/RunsView.jsx');
        expect(runs, 'both forms offer it').toMatch(/<ChargerCurrentSelect[\s\S]+<ChargerCurrentSelect/);
        expect(runs, 'an edit sends it only when it changed').toMatch(/toChargerCurrent\(chargerCurrentClass\) !== toChargerCurrent\(storedRun\?\.charger_current_class_a\)/);
        const data = read('src/services/DataService.js');
        expect(data, 'add').toMatch(/charger_current_class_a: toChargerCurrent\(/);
        expect(data, 'update').toMatch(/updates\.chargerCurrentClass !== undefined/);
        expect(read('src/context/AppContext.jsx'), 'import').toMatch(/charger_current_class_a = toChargerCurrent/);
        const composite = read('src/utils/compositeCurve.js');
        expect(composite, 'the composite buckets by it').toMatch(/currentClassOf\(/);
        expect(composite, 'and stores which class a composite stands for').toMatch(/chargerCurrentA: curve\.chargerCurrentA/);
        expect(read('src/utils/runUtils.js'), 'the native composite ranks by it').toMatch(/compositeClassRank\(b\.composite\)/);
        const migration = read('supabase/migrations/092_runs_charger_current_class.sql');
        expect(migration).toMatch(/ADD COLUMN IF NOT EXISTS charger_current_class_a/);
        expect(migration, 'one stored composite per voltage AND current class').toMatch(/chargerCurrentA/);
    });
});

describe('race mode draws a composite from a start one test reaches', () => {
    it('lets compositeFrom build from one test, and no other caller', () => {
        const composite = read('src/utils/compositeCurve.js');
        expect(composite).toMatch(/buildComposite\(reaching, \{ minTests: 1 \}\)/);
        expect((composite.match(/minTests: 1/g) || []).length, 'only the live build lowers the floor').toBe(1);
        const view = read('src/components/ChargingView.jsx');
        expect(view, 'the warning is for no test, not for one').toMatch(/none of its tests reach/);
        expect(view, 'the legend says how many tests it rests on').toMatch(/live\.tests\.length < live\.of/);
        expect(view, 'a composite with no clock says why it is not on a time axis').toMatch(/noClockComposites/);
        expect(view).toMatch(/no time data, so it cannot be drawn against time/);
    });
});

describe('the Range chart scales a test to a full pack (utils/fullPackRange)', () => {
    it('draws its bars and its selector badge from the one helper', () => {
        // The bar and the badge beside the test were each doing their own SoC
        // arithmetic, and a test with energy but no SoC window was drawn at its
        // raw distance — a 23-mile "range" beside 250-mile ones.
        const view = read('src/components/RangeChartView.jsx');
        expect(view).toMatch(/from '\.\.\/utils\/fullPackRange'/);
        expect(view, 'the bar').toMatch(/calcRange\(run, run\.vehicle\)/);
        expect(view, 'the badge, with the vehicle that holds the capacity').toMatch(/fullPackRange\(run, selectedVehicles\.find/);
        expect(view, 'no second copy of the SoC arithmetic').not.toMatch(/\* 100\) \/ used/);
    });
});

describe('constants exposed for tuning are reachable in the Admin panel', () => {
    it('offers every correction constant as a knob', () => {
        // AERO_FRACTION drives every correction magnitude. It was made
        // overridable and left out of the panel, so nobody could tune it.
        const knobs = read('src/constants/knobs.js');
        for (const key of ['AERO_FRACTION', 'TOWING_AERO_FRACTION', 'REFERENCE_SPEED_MPH',
                           'STD_SPEED_MPH', 'STD_ALTITUDE_FT', 'STD_TEMP_F']) {
            expect(knobs, `${key} is tunable but absent from the Admin knobs`).toContain(key);
        }
    });

    it('offers every assumed heating and cooling constant as a knob (#449)', () => {
        // The slopes are a starting point the owner means to tune once #475
        // compares predicted corrections with actual tests, so each has to be
        // reachable from Admin and resolved through the override layers.
        const knobs = read('src/constants/knobs.js');
        const epa = read('src/constants/epa.js');
        for (const key of ['DEFAULT_ACCESSORY_W', 'ACCESSORY_COMFORT_BAND_F', 'ACCESSORY_HEAT_W_PER_F',
                           'ACCESSORY_COOL_W_AT_95F', 'ASSUMED_TEST_CONSUMPTION_WH_MI']) {
            expect(knobs, `${key} is tunable but absent from the Admin knobs`).toContain(`key: '${key}'`);
            expect(epa, `${key} is not resolved through the override layers`).toMatch(new RegExp(`resolve\\('${key}'`));
        }
    });

    it('offers the DC fast charging loss as a knob, and prices the fast cost on it, not on the wall figure (#506)', () => {
        const knobs = read('src/constants/knobs.js');
        const epa = read('src/constants/epa.js');
        expect(knobs, 'the loss is tunable but absent from the Admin knobs').toContain("key: 'DC_FAST_LOSS'");
        expect(epa, 'and is not resolved through the override layers').toMatch(/resolve\('DC_FAST_LOSS'/);
        const table = read('src/utils/vehicleTable.js');
        const fast = table.slice(table.indexOf('const costPer100Fast'), table.indexOf('const CALCULATED_COLUMNS'));
        expect(fast, 'the fast cost must be grossed up by the knob').toMatch(/1 - DC_FAST_LOSS/);
        // The fast column must not go back to the AC wall basis: a DC session
        // bypasses the onboard charger the home cost pays for.
        expect(fast, 'the fast cost must not read wallEfficiency').not.toMatch(/wallEfficiency/);
        expect(table, 'the fast column must read the cost it is built on').toMatch(/costPer100Fast\(inputs, fastPrice, chargerEff\)/);
        // And the home figure stays on the wall basis.
        expect(table, 'the home cost stays on wall-side efficiency').toMatch(/costPer100\(homePrice\)\(inputs\)/);
        const figures = read('src/utils/vehicleFigures.js');
        expect(figures, 'the cert\'s own charging efficiency must reach the table').toMatch(/chargerEfficiency: measuredChargerEfficiency/);
        expect(figures, 'and be resolved with the Green NCAP fallback').toMatch(/chargerEfficiency: resolveChargerEfficiency\(vehicle, range\)/);
        expect(table, 'which the table reads').toMatch(/vehicle\.chargerEfficiency\?\.value/);
        // The estimate note on every fast cell must reach the explainer, with its tooltip.
        expect(table, 'the fast column must carry its note link').toMatch(/noteLink: fastCostNoteLink/);
        expect(table, 'and the table must hand it to the cell').toMatch(/links\[col\.key\] = col\.noteLink\(\)/);
        expect(read('src/components/tables/TableCell.jsx'), 'and the cell must show the tooltip').toMatch(/title=\{noteLink\.title\}/);
        // The default and the evidence behind it must say the same number.
        const ledger = JSON.parse(read('src/explainers/facts.json')).facts.find(f => f.id === 'dc-fast-round-trip-pairs');
        expect(epa, 'the default must be the ledger\'s').toContain(`DC_FAST_LOSS: ${ledger.value.evbench_default},`);
        expect(read('src/explainers/content/dc-fast-charging-loss.md'), 'and the explainer must cite the round trip').toContain('[[fact:dc-fast-round-trip-pairs]]');
    });

    it('keeps the measured accessory loads tied to the cooling default, and each reading self-consistent (#449)', () => {
        // The owner adds a row whenever a test shows the split; a row whose watts
        // do not follow from its own kWh and hours is a typo, not a reading.
        const ledger = JSON.parse(read('src/explainers/facts.json')).facts.find(f => f.id === 'measured-accessory-loads');
        expect(read('src/constants/epa.js'), 'the default must be the ledger\'s').toMatch(
            new RegExp(`ACCESSORY_COOL_W_AT_95F:\\s+${ledger.value.evbench_cool_w_at_95f},`));
        for (const r of ledger.value.readings) {
            for (const k of ['climate', 'electronics']) {
                expect(r[`${k}_w`], `${r.car}: ${k}_w must be ${k}_kwh ÷ hours`)
                    .toBeCloseTo(r[`${k}_kwh`] * 1000 / r.hours, -1);
                if (r[`${k}_pct`] != null) {
                    expect(r[`${k}_kwh`], `${r.car}: ${k}_kwh must be ${k}_pct × total`)
                        .toBeCloseTo(r[`${k}_pct`] / 100 * r.total_kwh, 1);
                }
            }
        }
        expect(read('src/explainers/content/heating-cooling-and-range.md'), 'and the explainer must cite them')
            .toContain('[[fact:measured-accessory-loads]]');
    });

    it('offers the accessory load on the correction target, and writes it to the link only when set (#449)', () => {
        const fields = read('src/components/CorrectionTargetFields.jsx');
        expect(fields, 'the row must resolve auto through the temperature').toMatch(/effectiveAccessoryW\(/);
        expect(fields, 'and say which state it is in, in the owner’s words').toMatch(/set by you/);
        expect(fields, 'and let the reader give it back').toMatch(/accessoryW: null/);
        const settings = read('src/utils/correctionSettings.js');
        expect(settings, 'c_acc is read and written with the other target parameters').toMatch(/accessoryW: 'c_acc'/);
        expect(settings, 'auto is the default, so an untouched page writes nothing').toMatch(/accessoryW: null/);
    });

    it('draws both Modeled Efficiency views under the shared correction target, without its speed (#449)', () => {
        for (const f of ['src/components/EpaCurvesView.jsx', 'src/components/epa/curves/EpaCurveExplorer.jsx']) {
            const src = read(f);
            expect(src, `${f} must offer the shared sliders`).toMatch(/<CorrectionTargetFields/);
            expect(src, `${f}: speed is its x axis, so no speed slider`).toMatch(/fields=\{\['temperatureF', 'altitudeFt', 'accessoryW'\]\}/);
            expect(src, `${f} must hand the target to the hook, or it draws standard conditions`).toMatch(/useViewingConditions\(\{[^}]*target: correctionTarget/);
            expect(src, `${f} scales the accessory load by the target's difference`).toMatch(/curveAccessoryW\(/);
            expect(src, `${f} does not follow the "Correct:" mode: it is a model`).not.toMatch(/correctionMode/);
        }
        expect(read('src/hooks/useViewingConditions.js'), 'the extras are only wind and elevation change')
            .not.toMatch(/setElevationFt|setTempF|setAccessoryOverrideW/);
    });

    it('offers Road Trip no correction speed slider, and states the trip speed instead', () => {
        // Trip -> Speed is the only speed on that chart: a trip is corrected to
        // the speed it is driven (utils/tripEfficiency.js), so the shared
        // target's speed is redundant there.
        const src = read('src/components/RoadTripView.jsx');
        const fields = src.match(/const TRIP_CORRECTION_FIELDS = (\[[^\]]*\])/)?.[1];
        expect(fields, 'Road Trip must name the conditions it offers').toBeTruthy();
        expect(fields, 'no correction speed slider on Road Trip').not.toMatch(/speedMph/);
        expect(src, 'the control must be given that list').toMatch(/<CorrectionControl[^>]*fields=\{TRIP_CORRECTION_FIELDS\}/);
        expect(src, 'the collapsed summary must not state the hidden speed').toMatch(/summary=\{tripCorrectionSummary\(/);
        expect(read('src/components/CorrectionControl.jsx'), 'the control must pass fields on').toMatch(/<CorrectionTargetFields[^>]*fields=\{fields\}/s);
    });

    it('carries the target, and the extras, to both pop-outs (#449)', () => {
        // The Selected-vehicles pop-out used to call the hook with nothing
        // driving it and silently draw standard conditions.
        expect(read('src/components/PopoutView.jsx')).toMatch(/<EpaCurveExplorer[^>]*correctionTarget=\{chartConfig\?\.correctionTarget\}/);
        expect(read('src/components/PresentedChart.jsx')).toMatch(/<EpaCurvesView[\s\S]{0,400}correctionTarget=\{chartConfig\?\.correctionTarget\}/);
        expect(read('src/App.jsx')).toMatch(/<EpaSection[^>]*correctionTarget=\{chartConfig\.correctionTarget\}[^>]*setChartConfig=\{setChartConfig\}/);
        const view = read('src/components/EpaCurvesView.jsx');
        // Held in epaConfig, so the pop-out, the link and a featured chart draw
        // them. They ride in the settings key, written only when set, so an
        // untouched link stays short (#476).
        expect(view, 'the extras are held in epaConfig').toMatch(/values: epaConfig\.extras \?\? NO_EXTRAS/);
        expect(view, 'and only the window with the controls writes them').toMatch(/setValues: presentationMode \? null : setExtras/);
        expect(read('src/utils/settingsKey.js'), 'the link carries them').toMatch(/\['epa_x',.*'epa',\s*'extras'/);
    });

    it('reads the accessory load in the correction and takes a run’s own consumption to it (#449)', () => {
        const correction = read('src/utils/conditionCorrection.js');
        expect(correction, 'the correction must import the accessory load').toMatch(/from '\.\/accessoryLoad'/);
        expect(correction, 'and apply it in the corrected modes').toMatch(/accessoryFactor\(/);
        expect(correction, 'every caller builds its conditions here, so the consumption reaches them all').toMatch(/whPerMile:\s+consumptionWhPerMile\(run\)/);
        expect(correction, 'the retired placeholders must not come back').not.toMatch(/aero_hvac/);
    });

    it('defines every knob it advertises', () => {
        const knobs = read('src/constants/knobs.js');
        const epa = read('src/constants/epa.js');
        for (const key of [...knobs.matchAll(/key: '(\w+)'/g)].map(m => m[1])) {
            expect(epa, `knob ${key} has no default in EPA_DEFAULTS`).toContain(key);
        }
    });
});

describe('published model constants reach the math (#261)', () => {
    // The constants decide what OTHER PEOPLE see — the bands flag records on
    // every EPA card, DEFAULT_ETA is an input to the physics, and the EPA
    // section is public. Publishing them is only real if three seams hold, and
    // each one fails silently: no error, just everyone quietly computing from
    // the compiled defaults.

    it('seeds the site values before anything that reads a constant is loaded', () => {
        // constants/epa.js resolves every tunable at MODULE LOAD, deliberately,
        // so the math modules stay plain static imports. That makes the entry
        // point's import list load-bearing: one static import of a component,
        // the context or DataService evaluates epa.js before the seed and pins
        // the whole site to its defaults.
        const main = read('src/main.jsx');
        expect(main, 'main.jsx must seed the published constants')
            .toMatch(/seedSiteConstants\(/);
        expect(main, 'and load the app dynamically, after the seed')
            .toMatch(/import\(['"]\.\/renderApp['"]\)/);

        const statics = [...main.matchAll(/^import .*?from\s+['"]([^'"]+)['"]/gm)].map(m => m[1]);
        for (const spec of statics) {
            expect(['./App', './context/AppContext', './services/DataService', './renderApp'],
                `main.jsx statically imports ${spec}, which loads constants/epa.js before the seed`)
                .not.toContain(spec);
        }
    });

    it('still preloads the app chunk the bootstrap defers', () => {
        // Loading the app dynamically is what lets the seed happen first, and
        // it costs discovery: nothing tells the browser about ~1.2MB of app and
        // vendor code until a few-hundred-byte settings query comes back. The
        // build injects a modulepreload to cover it, matched on the module path
        // — so renaming renderApp.jsx silently un-preloads the whole app.
        const cfg = read('vite.config.js');
        expect(cfg, 'the preload must name the module main.jsx defers')
            .toContain('/src/renderApp.jsx');
        expect(cfg, 'and preload it').toMatch(/modulepreload/);
    });

    it('resolves a constant through the site layer, not only the local one', () => {
        const overrides = read('src/constants/overrides.js');
        expect(overrides, 'resolve() must consult the published values')
            .toMatch(/site\[key\]/);
        expect(read('src/constants/epa.js'), 'the math must read through the same resolver')
            .toMatch(/resolve\(/);
    });

    it('offers an admin a way to publish, and a way back', () => {
        const panel = read('src/components/admin/ConstantsKnobs.jsx');
        expect(panel, 'the knob panel must be able to publish a value')
            .toMatch(/publishModelConstant/);
        expect(panel, 'and to revert the published set')
            .toMatch(/clearPublishedConstants/);
        expect(panel, 'and must say which layer a value came from')
            .toMatch(/SourceBadge/);

        const ctx = read('src/context/AppContext.jsx');
        for (const fn of ['publishModelConstant', 'clearPublishedConstants']) {
            expect(ctx, `${fn} must be exposed on the context`).toContain(fn);
        }

        const svc = read('src/services/DataService.js');
        for (const rpc of ['set_model_constant', 'clear_model_constants']) {
            expect(svc, `DataService must call the ${rpc} RPC`).toContain(rpc);
        }
    });
});

describe('components import what they use', () => {
    // Twice now a helper has been used in JSX without being imported — a runtime
    // ReferenceError no build step catches, because Vite does not resolve
    // identifiers. ESLint's no-undef is the real answer; this pins the specific
    // module that keeps biting until that exists.
    const RUN_UTIL_NAMES = [
        'runKindFrom', 'isRangeRun', 'isChargingRun', 'filterRangeRuns', 'filterChargingRuns',
        'defaultChargingRun', 'pairedChargingRun', 'applyDefaultRun', 'clearDefaultRuns',
        'linkableRuns', 'linkableCounts',
    ];

    for (const { file, text } of ALL.filter(x => /\.jsx$/.test(x.file))) {
        const used = RUN_UTIL_NAMES.filter(n => new RegExp(`[^.\\w]${n}\\s*\\(`).test(text));
        if (!used.length) continue;

        it(`${file.split('/').pop()} imports the runUtils helpers it calls`, () => {
            const importLines = (text.match(/^import .*runUtils.*$/gm) ?? []).join(' ');
            const missing = used.filter(n => !new RegExp(`\\b${n}\\b`).test(importLines));
            expect(missing).toEqual([]);
        });
    }
});

/**
 * ── The retired run color (#308) ────────────────────────────────────────────
 *
 * Color belongs to the vehicle. `runs.color` is still in the database — perhaps
 * ten to twenty rows carry a deliberately set value — because dropping a column
 * in the same change that stops reading it leaves no way back. Instead every run
 * arrives from DataService carrying RETIRED_RUN_COLOR, so a path nobody found
 * paints hot magenta on a chart someone is looking at.
 *
 * This is the other half of that guard: the sentinel only catches what escapes
 * at RUNTIME, and only on a screen somebody opens. A read added to a rarely-hit
 * branch could sit unnoticed for exactly the weeks the tripwire is meant to be
 * counting, and the column would be dropped on a false all-clear.
 */
describe('run color is retired, not merely unused', () => {
    it('nothing reads a color off a run', () => {
        // `\w+.color` where the receiver is a run-shaped name. Deliberately not
        // a blanket `.color` ban: vehicle.color is the whole point of #308, and
        // link.color is a separate stored value that outlives this change.
        const offenders = [];
        for (const { file, text } of ALL) {
            // Comments stripped first. Half this file's job is explaining WHY
            // run color went away, and prose saying `runs.color` is the record
            // of that decision — a guard that forbids naming the thing it
            // retired makes the codebase unable to describe its own history.
            const code = text
                .replace(/\/\*[\s\S]*?\*\//g, '')
                .replace(/^\s*\/\/.*$/gm, '');
            for (const m of code.matchAll(/\b\w*[rR]un\w*\.color\b/g)) {
                offenders.push(`${file}: ${m[0]}`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it('the sentinel is applied where runs enter the app, and only there', () => {
        const writers = ALL
            .filter(x => /color:\s*RETIRED_RUN_COLOR/.test(x.text))
            .map(x => x.file);
        expect(writers).toEqual(['src/services/DataService.js']);
    });
});

/**
 * ── The picker's palette is the plot's (#307) ────────────────────────────────
 *
 * `PickerPanel` falls back to its own `useState` when no `onChartPaletteChange`
 * reaches it, which is correct for the pickers with no plot behind them — the
 * vehicle form and the vehicle card edit one durable color.
 *
 * That fallback is also how this silently regresses. A chart that renders
 * `RunSelector` without the setter keeps working, keeps looking right, and
 * quietly returns to the bug #307 was opened for: choose House, apply it, reopen
 * the picker, read Okabe-Ito. Nothing throws and no test of the picker itself
 * would notice, because the picker is behaving exactly as designed.
 */
describe('every chart hands the color panel its palette', () => {
    const CHART_VIEWS = [
        'src/components/ChargingView.jsx',
        'src/components/RangeChartView.jsx',
        'src/components/ChargeCompareView.jsx',
        'src/components/RoadTripView.jsx',
    ];

    it.each(CHART_VIEWS)('%s passes onChartPaletteChange to RunSelector', (file) => {
        const text = ALL.find(x => x.file === file)?.text;
        expect(text, `${file} not found — rename?`).toBeTruthy();
        expect(text).toMatch(/<RunSelector\b/);
        expect(text).toMatch(/onChartPaletteChange=/);
    });

    it('RunSelector forwards it all the way to the picker', () => {
        const sel = ALL.find(x => x.file === 'src/components/RunSelector.jsx').text;
        // Named in the props, handed to the color control, and handed on from
        // there to SeriesColorPicker — a break at any link is a silent fallback.
        expect(sel).toMatch(/onChartPaletteChange = null/);
        expect((sel.match(/onChartPaletteChange=\{onChartPaletteChange\}/g) || []).length)
            .toBeGreaterThanOrEqual(4);
    });

    // #382: the panel's dropdown wrote straight through to the chart, so
    // switching it for "This vehicle" repainted every vehicle before Apply. The
    // chart palette reaches every series, so it is committed in one place, and
    // only the All-tests scope calls that place.
    it('the picker commits the chart palette only from an All-tests commit', () => {
        const picker = ALL.find(x => x.file === 'src/components/SeriesColorPicker.jsx').text;
        expect((picker.match(/onChartPaletteChange\(/g) || []).length).toBe(1);
        expect(picker).toMatch(/const commitPalette = \(\) => \{[^}]*onChartPaletteChange\(/);
        const calls = picker.match(/^.*commitPalette\(\);.*$/gm) || [];
        expect(calls.length).toBeGreaterThan(0);
        for (const line of calls) expect(line).toMatch(/scope === 'all'/);
    });
});

/**
 * ── Picks and assignments must keep different lifetimes ──────────────────────
 *
 * `useStickyChartColors` holds two maps. The auto-assignments are keyed on
 * `sessionKey`, which a monotonic generation bumps on every palette change, so
 * a new palette genuinely re-assigns. The PICKS are keyed on `resetKey` alone,
 * so they survive a palette change — that is the whole of the hand-set design:
 * choosing a palette parks your picks, selecting Hand-set brings them back.
 *
 * Collapsing them back onto one key is a one-line "simplification" that looks
 * harmless and silently removes the feature: parked picks would die with the
 * palette and there would be nothing to restore. Worse, keying them on a value
 * that can RETURN to a previous state resurrects the bug the generation counter
 * was added to fix, where old picks reappeared unbidden.
 */
/**
 * ── A chart that reads `handSet` must be HANDED it ───────────────────────────
 *
 * `handSet` defaults to false, which looks like a working chart: the palette
 * draws, the dropdown offers Hand-set, and selecting it writes chartConfig. What
 * you cannot do is get back — the prop never arrives, `active` stays false, and
 * the field snaps to the palette. Nothing throws.
 *
 * Range & Efficiency shipped exactly that, because RangeChartView is rendered by
 * ChargingView rather than by App and so misses whatever App hands the others.
 * The default is the trap: a required prop that defaults to a plausible value
 * fails silently, and only at the one interaction nobody tests by hand.
 */
describe('every chart that reads handSet is passed it', () => {
    const RENDERS = [
        ['RangeChartView', 'src/components/ChargingView.jsx'],
        ['ChargeCompareView', 'src/App.jsx'],
        ['RoadTripView', 'src/App.jsx'],
    ];

    it.each(RENDERS)('%s is given handSet where it is rendered (%s)', (view, file) => {
        const text = ALL.find(x => x.file === file).text;
        const open = text.indexOf(`<${view}`);
        expect(open, `${view} not rendered in ${file}`).toBeGreaterThan(-1);
        // The props of that one element, up to its self-closing tag.
        const props = text.slice(open, text.indexOf('/>', open));
        expect(props).toMatch(/handSet=/);
    });

    it('ChargingView reads it from chartConfig directly', () => {
        const text = ALL.find(x => x.file === 'src/components/ChargingView.jsx').text;
        expect(text).toMatch(/const handSet = chartConfig\.handSet/);
    });
});

describe('a view\'s plot settings live in chartConfig, so the link carries them', () => {
    // Held in the view, they reset on a sub-tab switch and never reached the
    // chart link, the pop-out or a featured comparison.
    it.each([
        ['PerformanceCompareView', 'src/App.jsx'],
        ['PerformanceCurveView', 'src/App.jsx'],
        ['WeeklyPlanView', 'src/App.jsx'],
        ['PerformanceCompareView', 'src/components/PresentedChart.jsx'],
        ['PerformanceCurveView', 'src/components/PresentedChart.jsx'],
        ['WeeklyPlanView', 'src/components/PresentedChart.jsx'],
    ])('%s is given chartConfig where it is rendered (%s)', (view, file) => {
        const text = ALL.find(x => x.file === file).text;
        const open = text.indexOf(`<${view}`);
        const props = text.slice(open, text.indexOf('/>', open));
        expect(props).toMatch(/chartConfig=\{chartConfig\}/);
    });

    it.each([
        'src/components/PerformanceCompareView.jsx',
        'src/components/PerformanceCurveView.jsx',
        'src/components/costToDrive/WeeklyPlanView.jsx',
    ])('%s reads its settings through useChartSetting', (file) => {
        expect(ALL.find(x => x.file === file).text).toMatch(/useChartSetting\(\.\.\.cfg, /);
    });
});

describe('every chart setting is carried by the link', () => {
    // A setting held in chart state but missing from the link is dropped by a
    // shared link, a featured comparison and a sub-tab switch, with nothing to
    // say so — how Road Trip lost its ticked rows and colors (2026-11-21). The
    // check is loose (the field's name must appear in the link's two modules),
    // so it catches a new field nobody wired, not a wrong one.
    const link = ['src/utils/chartUrlState.js', 'src/utils/settingsKey.js']
        .map(f => ALL.find(x => x.file === f).text).join('\n');

    const fields = new Map();
    for (const { file, text } of ALL) {
        for (const m of text.matchAll(/\b(chartConfig|roadTripConfig|epaConfig|compareConfig)\??\.(\w+)/g)) {
            fields.set(m[2], file);
        }
        for (const m of text.matchAll(/set(?:Chart|RoadTrip|Epa|Compare)Config\??\.?\(\s*prev\s*=>\s*\(\{\s*\.\.\.prev,\s*(\w+)\s*:/g)) {
            fields.set(m[1], file);
        }
        for (const m of text.matchAll(/setField\('(\w+)'/g)) fields.set(m[1], file);
    }

    it('names every field the views read or set', () => {
        expect(fields.size).toBeGreaterThan(60);
        const missing = [...fields].filter(([f]) => !new RegExp(`\\b${f}\\b`).test(link))
            .map(([f, file]) => `${f} (${file})`);
        expect(missing, 'add a SETTINGS row in utils/settingsKey.js').toEqual([]);
    });

    it('has a SETTINGS row for every useChartSetting', () => {
        const rows = [];
        for (const { file, text } of ALL) {
            const group = text.match(/const cfg = \[chartConfig, setChartConfig, '(\w+)'\]/)?.[1];
            for (const m of text.matchAll(/useChartSetting\(\.\.\.cfg, '(\w+)'/g)) rows.push([file, group, m[1]]);
        }
        expect(rows.length).toBeGreaterThan(10);
        const missing = rows.filter(([, group, field]) => !link.includes(`['${group}', '${field}']`))
            .map(([file, group, field]) => `${group}.${field} (${file})`);
        expect(missing).toEqual([]);
    });
});

describe('the picks map outlives the palette', () => {
    const hook = () => ALL.find(x => x.file === 'src/hooks/useStickyChartColors.js').text;

    it('keys picks on resetKey, not on the session key', () => {
        const text = hook();
        // Held in chartConfig.colorPicks (utils/colorPicks.js), per chart and
        // vehicle set — never the palette.
        expect(text).toMatch(/const picks = picksFor\(colorPicks, chart, resetKey\);/);
        expect(text).toMatch(/withPicks\(all, chart, resetKey, update\)/);
        // The assignments still reset with the palette.
        expect(text).toMatch(/assignedKey\.current !== sessionKey/);
    });

    // The picks used to live in the hook, so a sub-tab switch dropped them and
    // a link or featured comparison could not carry them.
    it.each([
        ['RangeChartView', 'src/components/ChargingView.jsx'],
        ['ChargeCompareView', 'src/App.jsx'],
        ['RoadTripView', 'src/App.jsx'],
        ['ChargeCompareView', 'src/components/PresentedChart.jsx'],
        ['RoadTripView', 'src/components/PresentedChart.jsx'],
    ])('%s is given the held picks where it is rendered (%s)', (view, file) => {
        const text = ALL.find(x => x.file === file).text;
        const open = text.indexOf(`<${view}`);
        const props = text.slice(open, text.indexOf('/>', open));
        expect(props).toMatch(/colorPicks=\{chartConfig\??\.colorPicks\}/);
    });

    it('applies picks only while hand-set is in force', () => {
        expect(hook()).toMatch(/const overrides = handSet \? picks : EMPTY;/);
    });
});

describe('a link wins over the saved vehicle selection', () => {
    // A Charging Curves link opened with a different vehicle saved showed the
    // saved one: a second initializeApp (StrictMode, or sign-in) read the
    // selection from localStorage before the link wrote it, then landed after
    // the link was applied. The chart pruned the link's runs as belonging to no
    // selected vehicle and bootstrapped the saved vehicle's default in their
    // place, and the URL sync wrote that back to the address bar.
    const ctx = read('src/context/AppContext.jsx');

    it('restores the saved selection only when nothing has written it since', () => {
        const init = ctx.slice(ctx.indexOf('async function initializeApp'));
        const body = init.slice(0, init.indexOf('\n    }'));
        const restores = body.match(/[^\n]*setSelectedVehicles\(selectedIds\)/g) ?? [];
        expect(restores, 'initializeApp no longer restores the selection').toHaveLength(1);
        expect(restores[0], 'the restore is unguarded').toMatch(/wroteSince\(/);
    });

    it('every whole-selection write notes itself', () => {
        // Writers that REPLACE the selection. deleteVehicle's functional filter
        // is left out: it narrows whatever is current rather than overwriting it.
        const writes = [...ctx.matchAll(/(?<!\.)setSelectedVehicles\((?!selectedIds\)|prev =>)/g)];
        expect(writes.length).toBeGreaterThan(0);
        for (const m of writes) {
            const before = ctx.slice(Math.max(0, m.index - 120), m.index);
            expect(before, `a selection write at offset ${m.index} is not noted`)
                .toMatch(/selectionWrites\.current\.note\(\);\s*$/);
        }
    });
});

describe('Road Trip pairings are selected and colored apart (#379)', () => {
    const road = read('src/components/RoadTripView.jsx');
    const selector = read('src/components/RunSelector.jsx');

    it('the ticked rows are held in roadTripConfig, so a sub-tab switch and a link keep them', () => {
        // Held in the view, leaving the sub-tab re-bootstrapped one default row
        // per vehicle, and a featured comparison saved only that.
        expect(road).toMatch(/value: roadTripConfig\.selected \?\? \[\]/);
        expect(road).not.toMatch(/window\.location\.search\)\.get\('rt_r'\)/);
        const url = read('src/utils/chartUrlState.js');
        expect(url).toMatch(/p\.set\('rt_r', roadTripConfig\.selected\.join\(','\)\)/);
        expect(url).toMatch(/selected: p\.get\('rt_r'\)/);
    });

    it('the selection group is per pairing slot, so an added pairing can be unticked', () => {
        // One group per range test lets the hook's carry rule re-tick a row whose
        // parent is still selected.
        expect(road).toMatch(/groupId: `\$\{e\.vehicle\.id\}:\$\{e\.rangeRun\.id\}:\$\{e\.slot\}`/);
        expect(road).toMatch(/slot,\s*\n/);
    });

    it('an added pairing\'s swatch writes a pair-keyed color, and the selector is told to', () => {
        expect(road).toMatch(/\bpairColors\b/);
        // A hand-set pick like any other, held in chartConfig.colorPicks.
        expect(road).toMatch(/picksInForce\[entry\.key\]/);
        expect(selector).toMatch(/pairColors \? \{ \.\.\.run, id: rowKey\(partnerId\) \} : run/);
    });
});

describe('the EPA curve explorer follows the pop-out channel (#259)', () => {
    const app = read('src/App.jsx');
    const sync = read('src/hooks/useChartSync.js');

    it('the explorer reports its state up, and App broadcasts it', () => {
        expect(read('src/components/epa/EpaSection.jsx')).toMatch(/<EpaCurveExplorer onStateChange=\{onExplorerState\}/);
        expect(app).toMatch(/<EpaSection subtab=\{epaSubtab\} onPlotColumn=\{plotColumn\} onExplorerState=\{setEpaExplorer\}/);
        expect(app, 'a change must re-broadcast').toMatch(/pairings, epaExplorer, costToDrive, vehicleFilters, sendState\]/);
    });

    it('the channel carries it both ways, null included', () => {
        expect(sync).toMatch(/if \('epaExplorer' in data\) setEpaExplorer\(data\.epaExplorer\)/);
        expect((sync.match(/epaExplorer,\n/g) || []).length).toBeGreaterThanOrEqual(2);
    });

    it('the pop-out draws it, and the main tab offers the button on it', () => {
        expect(read('src/components/PopoutView.jsx')).toMatch(/<EpaCurveExplorer presentationMode synced=\{epaExplorer\}/);
        expect(app).toMatch(/\(view === 'epa' && epaSubtab === 'curves'\)/);
        expect(app).toMatch(/epaExplorer=\{epaExplorer\}/);
    });
});

describe('every chart\'s axis limits go through one door (#478)', () => {
    // Axis limits once lived in four places: chartConfig (Charging Curves),
    // epaConfig (Modeled Efficiency), and component state in Range & Efficiency,
    // Road Trip, the Acceleration Curve and the All EVs explorer. Only the first
    // reached the chart link; the pop-out got the rest through a side channel
    // (#259) and a Home panel got none. They are now chartConfig.axisLimits, read
    // and written through useAxisLimits, which is why the link, the pop-out and a
    // Home panel carry them with no further wiring.
    const CHARTS = {
        'src/components/ChargingView.jsx':                  'charging',
        'src/components/RangeChartView.jsx':                'range',
        // Road Trip's view is also Trip Optimizer's, and asks for both.
        'src/components/RoadTripView.jsx':                  ['roadtrip', 'optimizer'],
        'src/components/PerformanceCurveView.jsx':          'perfcurve',
        'src/components/EpaCurvesView.jsx':                 'epacurves',
        'src/components/epa/curves/EpaCurveExplorer.jsx':   'epaexplorer',
    };

    it('every view that draws Axis Scale controls reads and writes through useAxisLimits', () => {
        const withControls = ALL.filter(x => /<AxisScaleControls\b/.test(x.text) && !x.file.endsWith('AxisScaleControls.jsx')).map(x => x.file);
        expect(withControls.sort(), 'a chart view with Axis Scale controls that is not in CHARTS above').toEqual(Object.keys(CHARTS).sort());
        for (const [file, keys] of Object.entries(CHARTS)) {
            const text = read(file);
            for (const key of [keys].flat()) {
                expect(text, `${file} must ask for the '${key}' limits`).toMatch(new RegExp(`useAxisLimits\\('${key}'\\)`));
            }
            expect(text, `${file} must hand the controls the hook's setter`).toMatch(/<AxisScaleControls[\s\S]*?onChange=\{(setLimit|setScaleLimit|onAxisChange)\}/);
            expect(text, `${file} must not hold its own limits`).not.toMatch(/useState\(\s*\{\s*xMin|useSyncedScale|NO_SCALE|setXMin|setScale\b/);
        }
    });

    it('every key the views ask for is registered, and every registered key has a view', () => {
        expect(Object.values(CHARTS).flat().sort()).toEqual(Object.keys(AXIS_LIMIT_CHARTS).sort());
    });

    it('nothing outside the hook keeps limits in chartConfig or epaConfig by field name', () => {
        // The flat xMin/xMax/yMin/yMax/y2Min/y2Max fields are gone from both configs.
        const defaults = read('src/utils/chartDefaults.js');
        expect(defaults).toMatch(/axisLimits: \{\}/);
        expect(defaults).not.toMatch(/\bxMin\b|\byMax\b|\by2Min\b/);
        expect(read('src/components/EpaCurvesView.jsx')).not.toMatch(/setEpaConfig\([^)]*(xMin|yMax)/);
    });

    it('the link writes them for every mode that has them, and reads them back onto the config', () => {
        const link = read('src/utils/chartUrlState.js');
        expect(link).toMatch(/if \(hasAxisLimits\(chartMode\)\)[\s\S]*?encodeAxisLimits\(axisLimitsOf\(chartConfig\.axisLimits, chartMode\), chartMode\)/);
        expect(link).toMatch(/axisLimits:\s+axisLimitsOfLink\(p, chartMode\)/);
        expect(link).toMatch(/withAxisLimits\(base\.axisLimits, s\.chartMode, s\.axisLimits\)/);
        // ...and the six separate parameters are not written any more.
        expect(link).not.toMatch(/p\.set\('(xn|xx|yn|yx|y2n|y2x)'/);
    });

    it('a Home panel draws with its own copy, and the main window and the pop-out with the site\'s', () => {
        expect(read('src/components/PresentedChart.jsx')).toMatch(/<AxisLimitsProvider chartConfig=\{chartConfig\} setChartConfig=\{setChartConfig\}>/);
        const app = read('src/App.jsx');
        expect((app.match(/<AxisLimitsProvider chartConfig=\{chartConfig\} setChartConfig=\{setChartConfig\}>/g) || []).length,
            'both trees (pop-out and main) need the provider').toBe(2);
        expect(read('src/components/home/FeaturedChartPanel.jsx')).toMatch(/chartConfig=\{chartConfig\}\s+setChartConfig=\{setChartConfig\}/);
    });

    it('the pop-out gets them in the chartConfig the main tab broadcasts, both ways', () => {
        const sync = read('src/hooks/useChartSync.js');
        expect(sync).toMatch(/setChartConfig\(data\.chartConfig\)/);
        expect((sync.match(/^\s+chartConfig,$/gm) || []).length, 'the main tab posts chartConfig on request and on change').toBeGreaterThanOrEqual(2);
        expect(sync, 'no side channel for limits any more').not.toMatch(/viewScale|ScaleSync/);
        expect(read('src/App.jsx')).toMatch(/\[chartMode, chartConfig, selectedVehicles, compareConfig, epaConfig, pairings, epaExplorer, costToDrive, vehicleFilters, sendState\]/);
    });

    it('Modeled Efficiency · All EVs writes them to its own address and App reads them back', () => {
        const explorer = read('src/components/epa/curves/EpaCurveExplorer.jsx');
        expect(explorer).toMatch(/encodeAxisLimits\(scale, 'epaexplorer'\)/);
        expect(explorer).toMatch(/p\.set\(AXIS_LIMITS_PARAM, limitsParam\)/);
        expect(read('src/App.jsx')).toMatch(/sub === 'curves' && p\.get\(AXIS_LIMITS_PARAM\) !== null[\s\S]*?decodeAxisLimits\(p\.get\(AXIS_LIMITS_PARAM\), 'epaexplorer'\)/);
    });

    it('Road Trip converts hours to minutes in one helper', () => {
        const road = read('src/components/RoadTripView.jsx');
        expect(road).toMatch(/hoursToMinutes\(axisLimits\./);
        expect(road, 'a stored limit must not be multiplied by hand at the plot').not.toMatch(/axisLimits\.\w+ \* 60/);
    });
});

describe('a direct link keeps the parameters its view reads for itself (#386)', () => {
    it('the Vehicles URL effect waits for the app to load', () => {
        // `view` starts as 'vehicles' and only becomes the tab the URL named once
        // the restore effects run. Writing the URL before then replaced the whole
        // query with ?tab=vehicles and took the curve explorer's ?c= with it.
        const app = read('src/App.jsx');
        const effect = app.slice(app.indexOf("if (view !== 'vehicles') return;"));
        const guard = effect.indexOf('if (loading) return;');
        const write = effect.indexOf("p.set('tab', 'vehicles')");
        expect(guard, 'the guard must exist').toBeGreaterThan(-1);
        expect(guard, 'and come before the write').toBeLessThan(write);
    });
});

describe('the Fuel Economy Guide importer recovers from a renamed column (#214)', () => {
    it('the parser resolves columns, and the importer shows what it found', () => {
        expect(read('src/utils/parseFeGuide.js')).toMatch(/resolveColumns\(headers, \[\.\.\.REQUIRED_COLUMNS, \.\.\.OPTIONAL_COLUMNS\]\)/);
        const ui = read('src/components/admin/FeGuideImport.jsx');
        expect(ui, 'a hint for a required column that is missing').toMatch(/parsed\.suggestions\?\.find/);
        expect(ui, 'and a note for a column read under another name').toMatch(/parsed\?\.renamed\?\.length > 0/);
    });
});

describe('a pop-out receives every setting the chart it was opened from does (#396)', () => {
    // Prop names written on a JSX element, found by walking to its closing `/>`
    // at the same nesting depth. Enough for these flat prop lists.
    const propsOf = (src, tag) => {
        const at = src.indexOf(`<${tag}\n`);
        if (at < 0) return null;
        const end = src.indexOf('/>', at);
        return [...src.slice(at, end).matchAll(/^\s+([A-Za-z]+)(?==|\s*$)/gm)].map(m => m[1]);
    };
    // The pop-out is read-only, so setters and change handlers are left out on purpose.
    const READ_ONLY = (p) => /^(set|on)[A-Z]/.test(p);

    for (const tag of ['ChargeCompareView', 'RoadTripView']) {
        it(`${tag}: the pop-out passes every non-setter prop the main tab does`, () => {
            const main = propsOf(read('src/App.jsx'), tag);
            const popout = propsOf(read('src/components/PresentedChart.jsx'), tag);
            expect(main, `${tag} in App.jsx`).toBeTruthy();
            expect(popout, `${tag} in PresentedChart.jsx`).toBeTruthy();
            const missing = main.filter(p => !READ_ONLY(p) && !popout.includes(p));
            expect(missing, `props App passes to ${tag} that PopoutView does not`).toEqual([]);
        });
    }
});


describe('the vehicle swatch is connected (#308, #317)', () => {
    const app = read('src/App.jsx');

    it('the chip strip and the run selector both render it', () => {
        expect(app).toMatch(/<VehicleSwatch vehicle=\{vehicle\} \/>/);
        expect(read('src/components/RunSelector.jsx')).toMatch(/<VehicleSwatch vehicle=\{vehicle\} variant="edge" \/>/);
    });

    it('session bases live in chartConfig, so the pop-out window receives them', () => {
        expect(read('src/utils/chartDefaults.js')).toMatch(/vehicleBases: NO_VEHICLE_BASES/);
        expect(app).toMatch(/\.\.\.defaultChartConfig\(\),/);
        // useChartSync ships the whole chartConfig; if that ever narrows to named
        // fields, this is where it is noticed.
        expect(read('src/hooks/useChartSync.js')).toMatch(/chartConfig,/);
    });

    it('every chart that draws series is handed the vehicles WITH the bases applied', () => {
        for (const tag of ['PopoutView', 'ChargingView', 'RoadTripView', 'ChargeCompareView', 'EpaCurvesView', 'PerformanceCompareView', 'PerformanceCurveView']) {
            expect(app, tag).toMatch(new RegExp(`<${tag}\\s*\\n\\s*vehicles=\\{chartVehicles\\}`));
        }
    });

    it('the performance views color from the vehicles, not from a bare palette', () => {
        for (const f of ['PerformanceCompareView', 'PerformanceCurveView']) {
            expect(read(`src/components/${f}.jsx`), f).toMatch(/resolveChartColors\([\s\S]*VEHICLE_PALETTE/);
        }
    });

    it('the provider wraps the app and the sticky hook exempts based runs from its memory', () => {
        expect(app).toMatch(/<VehicleBaseContext\.Provider value=\{vehicleBaseApi\}>/);
        expect(read('src/hooks/useStickyChartColors.js')).toMatch(/v\.sessionBase/);
    });
});

describe('the EPA test vehicle rename holds (#374, migration 081)', () => {
    // The record keyed by EPA's Vehicle ID was called a "test group", and EPA's
    // Test Group is the certification. Migration 081 renamed it through the
    // database; these are the names it retired. A ratchet at zero: no file in
    // src may bring one back. (npm run vocab catches them on added lines too;
    // this catches a revert or a merge that never went through it.)
    // Assembled from pieces so this file does not itself trip `npm run vocab`,
    // which rejects the whole names on any added line.
    const g = 'group';
    const RETIRED = new RegExp(`\\b(epa_test_${g}s|test_${g}_id|epa_test_${g}_id|test${'G'+g.slice(1)}Ids?|epa${'G'+g.slice(1)}|epa_test_${'fam'}ily_id|carryover_test_${g}_id)\\b`);

    it('no source file uses a retired identifier', () => {
        const offenders = ALL.filter(({ text }) => RETIRED.test(text)).map(({ file }) => file);
        expect(offenders).toEqual([]);
    });

    it('every PostgREST embed names the renamed table', () => {
        const svc = read('src/services/DataService.js');
        expect(svc).not.toMatch(/epa_test_groups_fe_guide_row_id_fkey/);
        expect(svc).toMatch(/epa_test_vehicles\(\$\{EPA_TEST_VEHICLE_FIELDS\}\)/);
    });

    it('nothing reads or writes the test vehicle columns migration 084 drops', () => {
        // They are the certification's now, on epa_certification_test_vehicles.
        // A select naming one fails the whole query once 084 is applied, and
        // the vehicles query backs the whole app.
        const svc = read('src/services/DataService.js');
        const retired = /\b(fe_guide_row_id|fe_guide_skipped_at|fe_guide_skip_note|carryover_test_group|carryover_model_year)\b/;
        const labFields = svc.slice(svc.indexOf('const EPA_LAB_FIELDS'), svc.indexOf('\n', svc.indexOf('const EPA_LAB_FIELDS')));
        expect(labFields).not.toMatch(retired);
        const audit = svc.slice(svc.indexOf('async getEpaTestVehiclesForAudit'));
        expect(audit.slice(0, audit.indexOf('${CERTIFICATIONS_EMBED}'))).not.toMatch(retired);
        // A PDF import sends the carryover pair with the certification, not the record.
        const imp = svc.slice(svc.indexOf('async importEpaTestVehicleFull'));
        expect(imp.slice(0, imp.indexOf('const tgid'))).toMatch(/carryover_test_group: _\w+, carryover_model_year: _\w+, \.\.\.g/);
        expect(read('src/utils/epaImportMerge.js')).not.toMatch(retired);
    });
});

describe('every write of a test vehicle or its Guide link reaches its certification (#374 layer 2)', () => {
    const svc = read('src/services/DataService.js');
    const body = (name) => svc.slice(svc.indexOf(`async ${name}(`), svc.indexOf('\n  }\n', svc.indexOf(`async ${name}(`)));

    it('the parser hands over the certificate, and the modal passes every file\'s on', () => {
        expect(read('src/utils/parseEpaCsiPdf.js')).toMatch(/return \{ testVehicles, certification, warnings \}/);
        const modal = read('src/components/EpaPdfImportModal.jsx');
        expect(modal).toMatch(/const \{ testVehicles: g, certification, warnings: w \} = parseEpaCsiText/);
        expect(modal).toMatch(/certifications: certs,/);
    });

    it('the import writes each certification after the test vehicles it names', () => {
        const ctx = read('src/context/AppContext.jsx');
        const fn = ctx.slice(ctx.indexOf('const importEpaCsiTestVehicles'), ctx.indexOf('const updateEpaMapping'));
        expect(fn.indexOf('importEpaTestVehicleFull')).toBeLessThan(fn.indexOf('importEpaCertification'));
        expect(fn).toMatch(/dataService\.importEpaCertification\(certification, members\)/);
    });

    it('a Guide link, an unlink and a skip are written to the certification too', () => {
        expect(body('linkFeGuideRow')).toMatch(/this\.syncCertificationGuideLink\(/);
        // Layer 3 (#374): the link IS the certification's, so unlinking clears it there.
        expect(body('unlinkFeGuideRow')).toMatch(/from\('epa_certification_test_vehicles'\)\s*\n?\s*\.update\(\{ fe_guide_row_id: null \}\)/);
        expect(body('setFeLinkSkipped')).toMatch(/this\.setCertificationSkips\(/);
    });

    it('records made without a CSI file get their certification too', () => {
        expect(body('bulkUpsertEpaTestVehicles')).toMatch(/this\.recordEpaCertifications\(testVehicleRows, 'csv'\)/);
        expect(body('createEpaTestVehicle')).toMatch(/this\.recordEpaCertifications\(.*'manual'\)/);
    });

    it('the importer and the backfill share one rule for a Guide link and one for a filing', () => {
        expect(body('syncCertificationGuideLink')).toMatch(/guideLinkTarget\(/);
        expect(body('importEpaCertification')).toMatch(/planCertificationImport\(/);
    });
});

describe('the years and certifications reach both surfaces the owner named (#374 layer 4)', () => {
    const section = read('src/components/EpaVehicleSection.jsx');

    it('the vehicle\'s EPA sub-tab shows Since, the years line and the certifications', () => {
        expect(section).toMatch(/Since MY\$\{sinceYear\(g\)\}/);
        expect(section).toMatch(/formatYears\(certifiedYears\(g\)\)/);
        expect(section).toMatch(/<EpaCertificationList[\s\S]*?testVehicle=\{g\}/);
    });

    it('the Guide picker links whichever certification the curator picked in the list', () => {
        expect(section).toMatch(/onTarget=\{setPickerLinkId\}/);
        expect(section).toMatch(/<FeGuidePicker[^>]*testVehicle=\{pickerTestVehicle\}/);
        expect(read('src/components/epa/FeGuidePicker.jsx')).toMatch(/linkRowId: cert\?\.linkId/);
    });

    it('the Guide-row detail names the certification each test vehicle is linked through', () => {
        expect(read('src/components/epa/guide/GuideDetailModal.jsx')).toMatch(/guideRowId=\{row\.id\}/);
        const results = read('src/components/epa/guide/GuideCertificationResults.jsx');
        expect(results).toMatch(/c\.fe_guide_row_id === guideRowId/);
        expect(results).toMatch(/EPA Certification MY\$\{cert\.model_year\} · Test Group/);
    });

    it('the Admin list and the primary picker show the years', () => {
        expect(read('src/components/EpaDataCard.jsx')).toMatch(/formatYears\(certifiedYears\(g\)\)/);
        expect(read('src/components/epa/PrimaryConfigurationPicker.jsx')).toMatch(/yearsOf\(m\.epaTestVehicle\)/);
    });

    it('the curator form no longer edits a year it does not own', () => {
        const editor = read('src/components/epa/EpaCuratorEditor.jsx');
        expect(editor).not.toMatch(/saveTestVehicle\('model_year'/);
        expect(editor).toMatch(/label="Since"[^>]*canEdit=\{false\}/);
    });
});

describe('bulk import lists the vehicles it creates', () => {
    const appContext = read('src/context/AppContext.jsx');
    const dataService = read('src/services/DataService.js');

    it('the import create path asks for a listed vehicle', () => {
        const create = appContext.slice(appContext.indexOf("if (row.action === 'create') {"));
        expect(create.slice(0, create.indexOf('rowVehicleIds.set'))).toMatch(/visibility:\s*'public'/);
    });

    it('addVehicle honors it, and a hand-made vehicle stays unlisted', () => {
        expect(dataService).toMatch(/visibility:\s*vehicle\.visibility === 'public' \? 'public' : 'private'/);
    });

    it('the update branch never writes visibility', () => {
        const update = appContext.slice(appContext.indexOf('const updates = { ...row.coreWrites'));
        expect(update.slice(0, update.indexOf('rowVehicleIds.set'))).not.toMatch(/visibility/);
    });
});

describe('a vehicle save that RLS refuses is an error, not a silent success', () => {
    // RLS filters a disallowed UPDATE to 0 rows and PostgREST answers 204, so a
    // write that does not read its row back cannot tell "saved" from "refused".
    // Every contributor's Edit vehicle save did nothing that way until 087.
    const dataService = read('src/services/DataService.js');
    const vehiclesView = read('src/components/VehiclesView.jsx');

    it('the one direct vehicles UPDATE outside the guard writes a row just created', () => {
        const direct = [...dataService.matchAll(/\.from\('vehicles'\)\s*\.update\(([^)]*)\)/g)].map(m => m[1]);
        // The guard's own call, and addVehicle's spec_source link on the new row.
        expect(direct).toEqual(['patch', '{ spec_source_vehicle_id: source.id }']);
    });

    it('the guard reads the row back and raises on 0 rows', () => {
        const guard = dataService.slice(dataService.indexOf('async #updateVehicleRow('));
        const body = guard.slice(0, guard.indexOf('\n  }\n'));
        expect(body).toMatch(/\.select\('id'\)/);
        expect(body).toMatch(/if \(!data\?\.length\)[\s\S]*throw/);
    });

    it('the Edit vehicle form stays open when the save is refused', () => {
        expect(vehiclesView).toMatch(/if \(await onUpdate\(editingId, formData\) === false\) return;/);
    });
});

describe('a unit is stated in the cell, not the header (#446)', () => {
    const cell = read('src/components/tables/TableCell.jsx');
    const header = read('src/components/tables/SortHeader.jsx');
    const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

    it('the cell draws its unit in the card\'s unit style', () => {
        expect(cell).toMatch(/className="stat-cell-unit"/);
        expect(cell).toMatch(/from '\.\.\/\.\.\/utils\/tableColumns'/);
    });

    it('the header draws no unit line, and the stylesheet no longer styles one', () => {
        expect(code(header), 'no unit prop').not.toMatch(/function SortHeader\(\{[^)]*\bunit\b/);
        expect(code(header), 'no unit drawn').not.toMatch(/\{unit\b|stat-cell-unit/);
        expect(read('src/index.css')).not.toMatch(/guide-th-unit/);
    });

    it('both tables hand each cell its column\'s unit, and only where the cell has a value', () => {
        expect(read('src/components/vehicles/VehicleTableGrid.jsx')).toMatch(/unit=\{col\.numeric \? cellUnit\(unitFor\(col, units\), row\.values\[col\.key\]\)/);
        expect(read('src/components/epa/guide/GuideTable.jsx')).toMatch(/unit=\{cellUnit\(col\.unit, row\[col\.key\]\)\}/);
    });

    it('no screen prints weight as "lbs" or metric speed as "kph" (one spelling: lb, km/h)', () => {
        // A figure's unit as the reader sees it: after `} `, a quote or `>`. The EPA sheet's own
        // column header ("Equivalent Test Weight (lbs.)") and the stored enum 'kph' are not display.
        const shown = ALL
            .filter(x => !x.file.endsWith('parseEpaTestCarSheet.js'))
            .filter(x => /(\} |['"`>])lbs\b/.test(code(x.text)) || /\$\{[^}]*\}\s*kph\b/.test(code(x.text)))
            .map(x => x.file);
        expect(shown).toEqual([]);
    });

    it('the pinned name header says "drag to reorder columns", in both tables, and not on a phone', () => {
        expect(header).toMatch(/text-nano guide-th-reorder">drag to reorder columns</);
        expect(read('src/components/tables/ColumnPicker.jsx'), 'the picker\'s own role').toMatch(/className="text-nano">Shown · drag to reorder</);
        expect(read('src/components/vehicles/VehicleTableGrid.jsx')).toMatch(/reorderHint=\{!!drag && col\.sticky\}/);
        expect(read('src/components/epa/guide/GuideTable.jsx')).toMatch(/reorderHint=\{col\.sticky\}/);
        const css = read('src/index.css');
        expect(css).toMatch(/\.guide-th-reorder \{\s*position: absolute;/);
        expect(css, 'hidden at phone width').toMatch(/@media \(max-width: 48rem\) \{[\s\S]*\.guide-th-reorder \{ display: none; \}/);
    });

    it('a spec column\'s unit is declared by the schema, never read out of its label', () => {
        const table = code(read('src/utils/vehicleTable.js'));
        expect(table).not.toMatch(/UNIT_WORD|splitUnit/);
        expect(table).toMatch(/f\.unit \?\? null/);
    });
});

describe('the chart subtitle leads with conditions; counts follow Full Labels (#443)', () => {
    // The counts cost a phone's width and a reader can see them, so they come
    // back only under Full Labels - on screen and in the PNG export, which
    // captions itself from the same plotSubtitle.
    const SUBTITLE_WITH_COUNTS = {
        'ChargingView.jsx': 'chartConfig.verboseLabels',
        'RangeChartView.jsx': 'verboseLabels',
        'ChargeCompareView.jsx': 'verboseLabels',
        'RoadTripView.jsx': 'verboseLabels',
    };

    for (const [file, flag] of Object.entries(SUBTITLE_WITH_COUNTS)) {
        it(`${file} builds its counts through countParts(${flag})`, () => {
            const text = read(`src/components/${file}`);
            const body = text.slice(text.indexOf('const plotSubtitle = useMemo('));
            const subtitle = body.slice(0, body.indexOf('\n    }, ['));
            expect(subtitle).toContain(`countParts(${flag}`);
            // No hand-rolled "N runs" phrase left in the subtitle.
            expect(subtitle).not.toMatch(/\$\{(runs|vehicles|pairs)\} (run|vehicle|pair)/);
        });

        it(`${file} re-memoizes the subtitle when Full Labels flips`, () => {
            const text = read(`src/components/${file}`);
            const from = text.indexOf('const plotSubtitle = useMemo(');
            const deps = text.slice(from, text.indexOf('useChartPng', from));
            expect(deps).toMatch(new RegExp(`\\}, \\[[^\\]]*${flag.replace('.', '\\.')}`));
        });
    }

    it('the pop-out hands Full Labels to every view that shows counts', () => {
        const popout = read('src/components/PresentedChart.jsx');
        // Charging + Range ride chartConfig whole; the others take the flag.
        expect(popout).toMatch(/<ChargingView[\s\S]*?chartConfig=\{chartConfig\}/);
        for (const view of ['ChargeCompareView', 'RoadTripView']) {
            const tag = popout.slice(popout.indexOf(`<${view}`));
            expect(tag.slice(0, tag.indexOf('/>'))).toMatch(/verboseLabels=\{chartConfig\?\.verboseLabels \?\? false\}/);
        }
    });

    // The other six chart views have no Full Labels control to restore counts
    // with, so they never show them (owner decision on #443).
    const NEVER_COUNTS = ['SpecsChartView.jsx', 'SpecsScatterView.jsx', 'PerformanceCurveView.jsx',
        'performance/PerformanceCompareChart.jsx', 'EpaCurvesView.jsx', 'epa/curves/EpaCurveExplorer.jsx'];

    for (const file of NEVER_COUNTS) {
        it(`${file} puts no run, vehicle, curve or record count in its subtitle`, () => {
            const text = read(`src/components/${file}`);
            const from = text.indexOf('const plotSubtitle');
            const subtitle = text.slice(from, text.indexOf('useChartPng', from));
            expect(subtitle).not.toMatch(/\$\{n\}|countParts|\.length\}/);
            expect(subtitle).not.toMatch(/\b(runs?|vehicles?|curves?|records?)\b['`]/);
        });
    }

    it('every view that dropped its counts still clears a stale PNG preview when the selection changes', () => {
        for (const file of [...Object.keys(SUBTITLE_WITH_COUNTS), ...NEVER_COUNTS]) {
            expect(read(`src/components/${file}`), file).toMatch(/signature:/);
        }
        expect(read('src/hooks/useChartPng.js')).toMatch(/frame\?\.signature/);
    });

    it('Range & Efficiency hides a legend that has nothing to tell apart', () => {
        expect(read('src/components/RangeChartView.jsx'))
            .toMatch(/legend: \{ display: legendWorthShowing\(built\.data\.datasets\) \}/);
    });
});

describe('a chart link is read and written in one module (#448 layer 1)', () => {
    const codec = read('src/utils/chartUrlState.js');
    const [parseSrc, buildSrc] = codec.split('export function buildChartParams');
    const app = read('src/App.jsx');

    it('App parses and builds the query through chartUrlState, not inline', () => {
        expect(app).toMatch(/parseChartUrl\(window\.location\.search\)/);
        expect(app).toMatch(/buildChartParams\(\{/);
        expect(app).not.toMatch(/p\.get\('cmp_soc'\)/);
        expect(app).not.toMatch(/p\.set\('cmp_soc'/);
    });

    it('every key the builder writes, the parser reads', () => {
        const written = [...buildSrc.matchAll(/p\.set\('([a-z0-9_]+)'/g)].map(m => m[1]);
        expect(written.length).toBeGreaterThan(20);
        // Charge Stop's and Road Trip's settings are tables (#476): one list
        // that readParams and writeParams both walk, so a row is read and
        // written or neither. Each table must be on both sides.
        for (const table of ['COMPARE_PARAMS', 'ROAD_TRIP_PARAMS', 'OPTIMIZER_PARAMS', 'TOWING_PARAMS']) {
            expect(parseSrc, `${table} is read`).toMatch(new RegExp(`readParams\\(p, ${table}\\)`));
            expect(buildSrc, `${table} is written`).toMatch(new RegExp(`writeParams\\(p, ${table}`));
        }
        const tabled = [...parseSrc.matchAll(/\['((?:cmp|rt)_[a-z]+)', '/g)].map(m => m[1]);
        expect(tabled.length).toBe(20);
        // The settings key is a table too (utils/settingsKey.js): one list for
        // the read and the write.
        expect(parseSrc).toMatch(/readSettings\(p\)/);
        expect(buildSrc).toMatch(/writeSettings\(settings, chartMode/);
        // Trip Optimizer's chart is a table row for the write and read apart
        // (an unknown chart is dropped).
        expect(buildSrc).toMatch(/writeParams\(p, OPTIMIZER_CHART_PARAM/);
        expect(parseSrc).toMatch(/p\.get\('rt_oc'\)/);
        // `tab` is read by App itself before the parse, `m` and `v` through
        // their own names — the check is on the quoted key appearing at all.
        const unread = written.filter(k => k !== 'tab' && !parseSrc.includes(`'${k}'`));
        expect(unread).toEqual([]);
    });

    it('the settings a link now carries have a home in the state App holds', () => {
        // The starting state is in chartDefaults.js; App starts from it.
        const defaults = read('src/utils/chartDefaults.js');
        for (const field of ['rangeChartType', 'effUnit', 'specsField']) {
            expect(defaults).toMatch(new RegExp(`${field}:`));
        }
        expect(defaults).toMatch(/orientation: DEFAULT_COMPARE_ORIENTATION/);
        expect(defaults).toMatch(/selected: \[\]/);
        expect(app).toMatch(/useState\(defaultCompareConfig\)/);
    });

    it('Range & Efficiency draws the chart type and unit it is given, and asks App to change them', () => {
        const view = read('src/components/RangeChartView.jsx');
        expect(view).not.toMatch(/useState\('range-vehicle-bar'\)/);
        expect(view).not.toMatch(/useState\('mi_kwh'\)/);
        expect(view).toMatch(/rangeChartType/);
        const charging = read('src/components/ChargingView.jsx');
        expect(charging).toMatch(/chartType=\{chartConfig\.rangeChartType\}/);
        expect(charging).toMatch(/effUnit=\{chartConfig\.effUnit\}/);
    });

    it('Charge Stop takes its orientation and plotted pairs from App, in the tab and the pop-out', () => {
        const view = read('src/components/ChargeCompareView.jsx');
        expect(view).not.toMatch(/useState\('horizontal'\)/);
        expect(view).toMatch(/value: selectedKeys/);
        expect(app).toMatch(/selectedKeys=\{compareConfig\.selected\}/);
        expect(read('src/components/PresentedChart.jsx')).toMatch(/selectedKeys=\{compareConfig\.selected\}/);
        expect(read('src/components/PresentedChart.jsx')).toMatch(/orientation=\{compareConfig\.orientation\}/);
    });

    it('the plotted tests are applied from the link for range as well as charging', () => {
        expect(codec).toMatch(/s\.chartMode === 'charging' \|\| s\.chartMode === 'range'/);
        expect(app).toMatch(/chartConfigFromParsed\(s, prev, vehicleIds\)/);
    });
});

describe('featured comparisons are stored, saved safely and openable (#448 layer 2)', () => {
    const migration = read('supabase/migrations/089_featured_comparisons.sql');
    const service = read('src/services/DataService.js');
    const app = read('src/App.jsx');

    it('the migration is safe to run twice and mirrors the curators\' policies', () => {
        expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS public\.featured_comparisons/);
        const created = migration.match(/CREATE POLICY/g) ?? [];
        const dropped = migration.match(/DROP POLICY IF EXISTS/g) ?? [];
        expect(created.length).toBe(4);
        expect(dropped.length, 'every policy is dropped IF EXISTS first').toBe(created.length);
        expect(migration).toMatch(/DROP TRIGGER IF EXISTS featured_comparisons_stamp_listed/);
        expect(migration).toMatch(/FOR DELETE\s+USING \(public\.current_user_role\(\) = 'admin'\)/);
        expect(migration).toMatch(/is_listed OR public\.current_user_role\(\) IN \('admin', 'contributor'\)/);
    });

    it('an update or delete that RLS filtered raises, instead of looking saved', () => {
        const update = service.slice(service.indexOf('async updateFeaturedComparison'), service.indexOf('async deleteFeaturedComparison'));
        expect(update).toMatch(/\.select\(\)/);
        expect(update).toMatch(/!data\?\.length/);
        const del = service.slice(service.indexOf('async deleteFeaturedComparison'));
        expect(del.slice(0, 700)).toMatch(/\.select\('id'\)/);
        expect(del.slice(0, 700)).toMatch(/!data\?\.length/);
    });

    it('the list degrades to empty before 089 is applied, since Home is the landing page', () => {
        const read_ = service.slice(service.indexOf('async getFeaturedComparisons'), service.indexOf('async addFeaturedComparison'));
        expect(read_).toMatch(/42P01/);
        expect(read_).toMatch(/return \[\];/);
    });

    it('App can open a comparison\'s chart and reset to it, and shares both through the navigation context', () => {
        expect(app).toMatch(/const openFeaturedChart = useCallback/);
        expect(app).toMatch(/const resetToComparison = useCallback/);
        expect(app).toMatch(/<NavigationContext\.Provider value=\{\{[^}]*openFeaturedChart, resetToComparison/);
        // Both write the selection through the guarded writer, not the setter.
        const open = app.slice(app.indexOf('const openFeaturedChart'), app.indexOf('const resetToComparison'));
        expect(open).toMatch(/setVehicleSelection\(state\.vehicleIds\)/);
    });

    it('opening a chart applies a clean slate: every config comes from the saved state, none from the live one', () => {
        const open = app.slice(app.indexOf('const openFeaturedChart'), app.indexOf('const resetToComparison'));
        for (const setter of ['setChartConfig', 'setCompareConfig', 'setRoadTripConfig', 'setEpaConfig', 'setPairings']) {
            expect(open, setter).toMatch(new RegExp(`${setter}\\(state\\.`));
        }
    });

    it('the hook writes through the service and reloads', () => {
        const hook = read('src/hooks/useFeaturedComparisons.js');
        for (const call of ['addFeaturedComparison', 'updateFeaturedComparison', 'deleteFeaturedComparison']) {
            expect(hook).toMatch(new RegExp(call));
        }
        expect(hook).toMatch(/reload\(\)/);
    });
});

describe('Home draws a featured comparison and curators can make one (#448 layer 3)', () => {
    const app = read('src/App.jsx');
    const home = read('src/components/home/HomeView.jsx');
    const panel = read('src/components/home/FeaturedChartPanel.jsx');

    it('Home is the first tab, a view of its own, and reads no selection', () => {
        const nav = read('src/components/shell/AppNav.jsx');
        expect(nav.indexOf("key: 'home'")).toBeGreaterThan(-1);
        expect(nav.indexOf("key: 'home'")).toBeLessThan(nav.indexOf("key: 'vehicles'"));
        expect(app).toMatch(/SELECTION_INERT_VIEWS = new Set\(\['home',/);
        expect(app).toMatch(/\{view === 'home' && <HomeView/);
        expect(app).toMatch(/if \(tab === 'home'\)/);
    });

    it('Home opens with the intro, whether or not anything is featured', () => {
        expect(home.match(/<HomeIntro \/>/g)?.length).toBe(3);
    });

    it('the featured comparison sits under its own section header', () => {
        expect(home).toMatch(/<h2 className="home-section-head text-meta">Featured comparison<\/h2>/);
    });

    it('a panel draws through PresentedChart, the view the pop-out uses, from its own state', () => {
        expect(panel).toMatch(/<PresentedChart/);
        expect(read('src/components/PopoutView.jsx')).toMatch(/<PresentedChart/);
        // Its own copy: the live site's chart state must not reach a panel.
        expect(panel).not.toMatch(/useChartSync|chartConfig=\{chartConfig\}.*live/);
        expect(panel).toMatch(/chartStateOf\(/);
        // A chart that fills its own selection on first sight needs somewhere to
        // write it, or it stays blank (Charge Stop did, on Home).
        for (const setter of ['setChartConfig', 'setCompareConfig', 'setRoadTripConfig', 'setEpaConfig']) {
            expect(panel, setter).toMatch(new RegExp(`${setter}=\\{${setter}\\}`));
        }
        expect(panel).toMatch(/useInView\(/);
    });

    it('opening a chart and resetting both warn before replacing a selection', () => {
        expect(home).toMatch(/replacesSelection\(selectedVehicles, shown, vehicles\)/);
        expect(home).toMatch(/openFeaturedChart\(shown, index\)/);
        expect(home).toMatch(/resetToComparison\(shown\)/);
        expect(home).toMatch(/<ReplaceSelectionDialog/);
    });

    it('every chart view offers Save as featured comparison, to curators only', () => {
        for (const f of ['ChargingView', 'RangeChartView', 'ChargeCompareView', 'RoadTripView', 'EpaCurvesView', 'SpecsChartView', 'SpecsScatterView']) {
            expect(read(`src/components/${f}.jsx`), f).toMatch(/<FeatureChartButton \/>/);
        }
        const button = read('src/components/home/FeatureChartButton.jsx');
        expect(button).toMatch(/if \(!canCurate \|\| !featureThisChart\) return null/);
        // No button in the pop-out, and none for anyone who cannot curate.
        expect(app).toMatch(/featureThisChart: isPopout \|\| !canCurate \? null : featureThisChart/);
        expect(app).toMatch(/const canCurate = isContributor/);
    });

    it('the editor saves through the hook, and only an admin sees Delete', () => {
        expect(app).toMatch(/featured\.create\(c\) : featured\.save\(c\)/);
        expect(app).toMatch(/canDelete=\{isAdmin\}/);
        expect(read('src/components/home/FeaturedComparisonEditor.jsx')).toMatch(/!isNew && canDelete/);
    });

    it('a presented chart is as tall as its frame says, not as tall as the window', () => {
        for (const f of ['ChargingView', 'RangeChartView', 'EpaCurvesView']) {
            const src = read(`src/components/${f}.jsx`);
            expect(src, f).toMatch(/presentationMode \? PRESENTED_HEIGHT/);
            expect(src, f).not.toMatch(/calc\(100vh - 2rem\)/);
        }
        expect(read('src/components/ChargeCompareView.jsx')).not.toMatch(/'45vh'/);
        expect(read('src/index.css')).toMatch(/--presented-h: /);
        // One height for every panel: a taller one leaves a gap under its neighbor.
        expect(read('src/index.css')).not.toMatch(/\.home-panel\.is-tall/);
    });

    it('the address carries the comparison Home shows (fc), written beside the tab', () => {
        expect(app).toMatch(/p\.set\('fc', homeSlug\)/);
        expect(app).toMatch(/setHomeSlug\(p\.get\('fc'\) \|\| null\)/);
    });
});

describe('every chart credits its data on a source line', () => {
    const framed = ALL.filter(x => /<PlotFrame\b/.test(x.text) && !x.file.endsWith('PlotFrame.jsx'));

    it('finds the chart views to check', () => {
        expect(framed.length).toBeGreaterThanOrEqual(10);
    });

    it.each(framed.map(x => [x.file, x.text]))('%s gives each PlotFrame a sourceLine and the export its text', (file, text) => {
        const frames = (text.match(/<PlotFrame\b/g) || []).length;
        expect((text.match(/^\s*sourceLine=\{sourceLine\}/gm) || []).length).toBe(frames);
        expect(text).toMatch(/useSourceLine\(/);
        expect(text).toMatch(/sources:\s*sourceLine\.text/);
    });

    it('PlotFrame draws it and the PNG export carries it as text', () => {
        expect(read('src/components/charts/PlotFrame.jsx')).toMatch(/<SourceLine line=\{sourceLine\}/);
        expect(read('src/hooks/useChartPng.js')).toMatch(/sources: frame\?\.sources/);
        expect(read('src/utils/chartUtils.js')).toMatch(/sourceLines\.forEach\(/);
    });
});

describe('chart views show a loading indicator from their real loading state (#453)', () => {
    const plotFrame = read('src/components/charts/PlotFrame.jsx');
    const chartLoading = read('src/components/charts/ChartLoading.jsx');

    it('PlotFrame renders the indicator and marks itself busy', () => {
        expect(plotFrame).toMatch(/<ChartLoading\b[^>]*loading=\{loading\}/);
        expect(plotFrame).toMatch(/aria-busy=\{loading/);
    });

    it('the indicator is announced, delayed, and drawn out of flow', () => {
        expect(chartLoading).toMatch(/role="status"/);
        expect(chartLoading).toMatch(/useDelayedLoading\(loading\)/);
        expect(chartLoading).toMatch(/className="chart-loading"/);
        const css = read('src/index.css');
        expect(css).toMatch(/\.chart-loading \{[^}]*position: absolute/);
        expect(css).toMatch(/prefers-reduced-motion[^{]*\{\s*\.chart-loading/);
    });

    it('the hook is driven by the helper, so the delay lives in one place', () => {
        expect(read('src/hooks/useDelayedLoading.js')).toMatch(/isLoadingIndicatorVisible\(/);
    });

    it.each([
        ['ChargingView', 'loadingData'],
        ['ChargeCompareView', 'loading'],
    ])('%s passes its loading state to PlotFrame', (file, flag) => {
        expect(read(`src/components/${file}.jsx`)).toMatch(new RegExp(`loading=\\{${flag}\\}`));
    });

    it('RoadTripView, which builds no frame while loading, mounts the indicator directly', () => {
        expect(read('src/components/RoadTripView.jsx')).toMatch(/<ChartLoading loading=\{loading\}/);
    });

    it('no view keeps its own copy of the floating badge', () => {
        const copies = ALL
            .filter(x => /className="chart-loading"/.test(x.text))
            .map(x => x.file);
        expect(copies).toEqual([expect.stringMatching(/ChartLoading\.jsx$/)]);
    });
});

describe('site events are counted without knowing who (#448 layer 4)', () => {
    const migration = read('supabase/migrations/090_site_events.sql');
    const events = read('src/utils/siteEvents.js');
    const service = read('src/services/DataService.js');

    it('the client, the table and the function agree on the events', () => {
        const client = [...events.matchAll(/:\s+'([a-z_]+)',/g)].map(m => m[1]).sort();
        expect(client).toEqual(['chart_view', 'featured_open', 'featured_reset', 'home_view',
            'season_toggle', 'setup_apply', 'setup_close', 'setup_jump', 'setup_open']);
        const quoted = (src) => [...src.matchAll(/'([a-z_]+)'/g)].map(m => m[1]);
        // The latest migration to set the list (098, the setup wizard) is the one in force.
        const latest = read('supabase/migrations/098_site_events_setup_wizard.sql');
        const check = latest.match(/CHECK \(event IN \(([^)]*)\)/)[1];
        const fn = latest.match(/p_event NOT IN \(([^)]*)\)/)[1];
        expect(quoted(check).sort()).toEqual(client);
        expect(quoted(fn).sort()).toEqual(client);
        expect(latest).toMatch(/EXCEPTION WHEN OTHERS THEN\s+RETURN false/);
        expect(latest).toMatch(/>= 60 THEN/);
    });

    it('only the function writes, and only an admin reads', () => {
        expect(migration).toMatch(/SECURITY DEFINER/);
        expect(migration).toMatch(/REVOKE ALL ON public\.site_events FROM anon, authenticated/);
        expect(migration).not.toMatch(/FOR INSERT/);
        expect(migration).toMatch(/FOR SELECT\s+USING \(public\.current_user_role\(\) = 'admin'\)/);
        expect(migration).toMatch(/DROP POLICY IF EXISTS "site_events: admin read"/);
    });

    it('the function refuses a flood and never raises', () => {
        expect(migration).toMatch(/>= 60 THEN/);
        expect(migration).toMatch(/EXCEPTION WHEN OTHERS THEN\s+RETURN false/);
    });

    it('nothing identifying is stored or sent: no user id, email, IP or user agent', () => {
        const table = migration.slice(migration.indexOf('CREATE TABLE'), migration.indexOf(');', migration.indexOf('CREATE TABLE')));
        expect(table).not.toMatch(/user_id|email|ip_|user_agent/);
        const send = service.slice(service.indexOf('async logSiteEvent'), service.indexOf('// ── Access logging'));
        expect(send).toMatch(/p_browser_token: this\.getBrowserToken\(\)/);
        expect(send).not.toMatch(/this\.user|navigator/);
        expect(send).toMatch(/catch \{/);
    });

    it('the events are recorded where they happen, through the one hook', () => {
        const home = read('src/components/home/HomeView.jsx');
        expect(home).toMatch(/record\(SITE_EVENTS\.HOME_VIEW, \{ slug: shownSlug, once: true \}\)/);
        expect(home).toMatch(/record\(SITE_EVENTS\.FEATURED_OPEN/);
        expect(home).toMatch(/record\(SITE_EVENTS\.FEATURED_RESET/);
        expect(read('src/App.jsx')).toMatch(/recordEvent\(SITE_EVENTS\.CHART_VIEW/);
        for (const e of ['SETUP_OPEN', 'SETUP_APPLY', 'SETUP_CLOSE', 'SEASON_TOGGLE', 'SETUP_JUMP']) {
            expect(read('src/App.jsx')).toMatch(new RegExp(`recordEvent\\(SITE_EVENTS\\.${e}`));
        }
        const hook = read('src/hooks/useSiteEvents.js');
        expect(hook).toMatch(/shouldRecord\(\{ role: userRole, popout \}\)/);
        // Nobody else calls the service directly, or the curator skip is bypassable.
        const callers = consumersOf('logSiteEvent', ['src/services/DataService.js']);
        expect(callers).toEqual([expect.stringMatching(/hooks[\\/]useSiteEvents\.js$/)]);
    });
});

describe('the site events are read by an admin, in counts (#477)', () => {
    const service = read('src/services/DataService.js');
    const panel = read('src/components/admin/SiteEventsPanel.jsx');
    const stats = read('src/utils/siteEventStats.js');

    it('is an Admin sub-tab, reachable by ?sub= and drawn from the one panel', () => {
        const admin = read('src/components/AdminView.jsx');
        expect(admin).toMatch(/\{ id: 'events',\s+label: 'Site Events' \}/);
        expect(admin).toMatch(/events:\s+'[^']+'/);
        expect(admin).toMatch(/subtab === 'events' && <SiteEventsPanel \/>/);
    });

    it('reads through the admin policy, bounded, and says when it was cut', () => {
        const read_ = service.slice(service.indexOf('async getSiteEvents'), service.indexOf('// ── Access logging'));
        expect(read_).toMatch(/\.from\('site_events'\)/);
        expect(read_).toMatch(/\.order\('id', \{ ascending: false \}\)/);
        expect(read_).toMatch(/truncated: true/);
        expect(panel).toMatch(/cap: EVENT_ROW_CAP/);
        expect(panel).toMatch(/data\?\.truncated/);
    });

    it('asks for no identity: the select names no user, email or address column', () => {
        const read_ = service.slice(service.indexOf('async getSiteEvents'), service.indexOf('// ── Access logging'));
        expect(read_).toMatch(/\.select\('id, created_at, event, browser_token, slug, detail'\)/);
        expect(panel).not.toMatch(/user_id|ip_address|user_agent/);
    });

    it('the panel shows n beside what it ranks, and the counting module carries the threshold', () => {
        expect(stats).toMatch(/export const MIN_N_TO_RANK = /);
        expect(panel).toMatch(/MIN_N_TO_RANK/);
        expect(panel).toMatch(/TooFew/);
        expect(panel).toMatch(/a browser, not a person|browsers, not of people/);
    });
});

describe('Home is where a bare address lands (#448 layer 5)', () => {
    const app = read('src/App.jsx');

    it('the first view is Home, and Vehicles & Specs is reached by saying so', () => {
        expect(app).toMatch(/useState\('home'\)/);
        expect(app).not.toMatch(/const \[view, setView\] = useState\('vehicles'\)/);
        // The mount parse names it, or a link to ?tab=vehicles would land on Home.
        expect(app).toMatch(/if \(tab === 'vehicles'\) \{\s+setView\('vehicles'\);/);
    });

    it('the wordmark goes Home', () => {
        expect(read('src/components/shell/AppNav.jsx')).toMatch(/\(onHome \?\? onNavigate\)\('home'\)/);
    });

    it('nothing writes the address while the app loads, so a link to another tab survives the first render', () => {
        const home = app.slice(app.indexOf('Keep URL in sync while on Home'));
        expect(home.slice(0, 500)).toMatch(/view !== 'home' \|\| loading/);
    });
});

describe('a curator\'s text on Home is drawn as basic Markdown, never as HTML (#448)', () => {
    const component = read('src/components/MarkdownText.jsx');

    it('the blurb and a chart\'s caption go through MarkdownText', () => {
        expect(read('src/components/home/HomeView.jsx')).toMatch(/<MarkdownText text=\{shown\.blurb\} \/>/);
        expect(read('src/components/home/FeaturedChartPanel.jsx')).toMatch(/<MarkdownText text=\{chart\.caption\} \/>/);
    });

    it('it builds React elements and never sets HTML', () => {
        expect(component).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
        expect(read('src/utils/miniMarkdown.js')).not.toMatch(/innerHTML|document\./);
    });

    it('external links open in a new tab without handing over the opener', () => {
        expect(component).toMatch(/target: '_blank', rel: 'noopener noreferrer'/);
    });

    it('a link is only ever made from an address safeHref allowed', () => {
        const src = read('src/utils/miniMarkdown.js');
        expect(src).toMatch(/const safe = safeHref\(href\)/);
        // The bare address is the other way a link appears: it can only match http(s).
        expect(src).toMatch(/\(https\?:\\\/\\\/\[\^\\s<\]\+\)/);
    });

    it('the editor offers a multi-line box for each, and says what it understands', () => {
        const editor = read('src/components/home/FeaturedComparisonEditor.jsx');
        expect(editor).toMatch(/<textarea className="form-input" rows=\{4\} value=\{draft\.blurb\}/);
        expect(editor).toMatch(/aria-label=\{`Chart \$\{i \+ 1\} caption`\}/);
        expect(editor).toMatch(/MARKDOWN_HINT/);
        // A title is one line of plain text.
        expect(editor).toMatch(/<input className="form-input" value=\{chart\.title\}/);
    });
});

describe('a featured comparison keeps its vehicles in the order the curator set (#448)', () => {
    it('Home and its panels take the order from the comparison, not from the vehicle list', () => {
        expect(read('src/components/home/HomeView.jsx')).toMatch(/vehiclesInOrder\(liveVehicleIds\(shown, vehicles\), vehicles\)/);
        expect(read('src/components/home/FeaturedChartPanel.jsx')).toMatch(/vehiclesInOrder\(seed\.vehicleIds, drawn\)/);
        expect(read('src/components/home/FeaturedChartPanel.jsx')).toMatch(/applyVehicleBases\(vehicles, chartConfig\?\.vehicleBases\)/);
        // The failure was `vehicles.filter(v => ids.has(v.id))`, which is list order.
        for (const f of ['HomeView', 'FeaturedChartPanel']) {
            expect(read(`src/components/home/${f}.jsx`), f).not.toMatch(/vehicles\.filter\(v => (ids|seed)/);
        }
    });

    it('the editor can move a vehicle earlier or later', () => {
        const editor = read('src/components/home/FeaturedComparisonEditor.jsx');
        expect(editor).toMatch(/moveVehicle\(draft, i, i - 1\)/);
        expect(editor).toMatch(/moveVehicle\(draft, i, i \+ 1\)/);
    });
});

describe('Home and the Explainers landing say when there is more below the window (#448)', () => {
    const hint = read('src/components/ScrollMoreHint.jsx');

    it('Home shows the "More" pill over its panels', () => {
        expect(read('src/components/home/HomeView.jsx')).toMatch(/<ScrollMoreHint target="\.home-panel"/);
    });

    it('the Explainers landing shows it over its subjects', () => {
        expect(read('src/explainers/ExplainersSection.jsx')).toMatch(/<ScrollMoreHint target="\.explainer-hub"/);
    });

    it('it watches the panels as they scroll, resize and grow, and is gone when none is below', () => {
        expect(hint).toMatch(/addEventListener\('scroll'/);
        expect(hint).toMatch(/addEventListener\('resize'/);
        expect(hint).toMatch(/new ResizeObserver/);
        expect(hint).toMatch(/if \(!more\) return null/);
    });

    it('pressing it goes to the next panel, without animation for a reader who asked for less', () => {
        expect(hint).toMatch(/prefers-reduced-motion: reduce/);
        expect(hint).toMatch(/scrollIntoView\(\{ behavior: reduced \? 'auto' : 'smooth'/);
        expect(read('src/index.css')).toMatch(/\.scroll-more \{ animation: none; \}/);
    });
});

describe('Home offers the other featured comparisons and a link to this one (#448)', () => {
    const home = read('src/components/home/HomeView.jsx');

    it('everyone, not only curators, can pick another listed comparison, at the bottom of Home', () => {
        expect(home).toMatch(/comparisons\.filter\(c => c\.isListed && c\.slug !== shown\?\.slug\)/);
        expect(home).toMatch(/Other comparisons/);
        // After the panels, and outside the curators' bar.
        expect(home.indexOf('Other comparisons')).toBeGreaterThan(home.indexOf('className="home-panels"'));
        expect(home.indexOf('Other comparisons')).toBeGreaterThan(home.indexOf('const curatorBar'));
        expect(home).toMatch(/onSlugChange\(slug\)/);
    });

    it('a section header, with its rule, separates the other comparisons from the charts above', () => {
        expect(home).toMatch(/<h2 className="home-section-head text-meta">Other comparisons<\/h2>/);
        // The header is not part of the dropdown's own block.
        expect(home).not.toMatch(/<label className="home-others">\s*<h2/);
        expect(home).toMatch(/Past comparisons/);
    });

    it('the copied link names this comparison, so a shared link stays on the one shared', () => {
        expect(home).toMatch(/\?tab=home&fc=\$\{encodeURIComponent\(shown\.slug\)\}/);
        expect(home).toMatch(/navigator\.clipboard\?\.writeText\(url\)/);
    });
});

describe('the vehicle table can be a featured comparison\'s panel (#448)', () => {
    const presented = read('src/components/vehicles/PresentedVehicleTable.jsx');
    const grid = read('src/components/vehicles/VehicleTableGrid.jsx');
    const app = read('src/App.jsx');

    it('Home draws it, full width, from the saved settings and the correction', () => {
        const panel = read('src/components/home/FeaturedChartPanel.jsx');
        expect(panel).toMatch(/seed\.chartMode === 'specstable'/);
        expect(panel).toMatch(/<PresentedVehicleTable/);
        expect(panel).toMatch(/search=\{explicitChartParams\(chart\.params\)\}/);
        expect(panel).toMatch(/correctionTarget=\{seed\.chartConfig\.correctionTarget\}/);
        expect(read('src/index.css')).toMatch(/\.home-panel\.is-wide \{\s*grid-column: 1 \/ -1;/);
    });

    it('the live table and the Home table are one grid', () => {
        expect(presented).toMatch(/<VehicleTableGrid/);
        expect(read('src/components/VehicleTable.jsx')).toMatch(/<VehicleTableGrid/);
    });

    it('it touches neither the address nor the reader\'s remembered columns', () => {
        const code = presented.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        expect(code).not.toMatch(/window\.|history\.|localStorage|readMemory|writeMemory/);
        // Settings come from the saved parameters, with no memory to fall back on.
        expect(code).toMatch(/decodeVehicleTableParams\(search\)/);
    });

    it('it is read-only: no selection, no sorting, no dragging', () => {
        expect(presented).toMatch(/selectable=\{false\}/);
        expect(presented).not.toMatch(/sort=|drag=|onToggle|toggleVehicleSelection|setVehicleSelection/);
        // Nothing over it, so it scrolls sideways; a click on a row opens it instead.
        expect(presented).toMatch(/rowProps=\{\{ cols, units, maxima, onOpen \}\}/);
        expect(read('src/components/home/FeaturedChartPanel.jsx')).toMatch(/\{!isTable && <button type="button" className="home-panel-cover"/);
        // And no card popover on the name: nothing to select there.
        expect(grid).toMatch(/selectable \? \(\s*<VehicleCardPopover/);
        expect(grid).toMatch(/\{selectable && <th className="guide-th guide-th-select/);
    });

    it('without a checkbox column the pinned name sits at the edge, not over its neighbor', () => {
        expect(grid).toMatch(/guide-table\$\{selectable \? '' : ' is-read-only'\}/);
        const css = read('src/index.css');
        expect(css).toMatch(/\.guide-table\.is-read-only \.sticky-name \{ left: 0; \}/);
        expect(css).toMatch(/\.guide-table\.is-read-only \.guide-th\.sticky-name \.guide-th-name \{ margin-left: 0; \}/);
    });

    it('its rows are the comparison\'s vehicles, in the comparison\'s order', () => {
        expect(presented).toMatch(/vehiclesInOrder\(vehicleIds, vehicles\)/);
        // Rows are built for those vehicles alone (#500), and come back in their order.
        expect(presented).toMatch(/only: ordered/);
    });

    it('opening it hands the real table the saved link whole and an unfiltered fleet', () => {
        const open = app.slice(app.indexOf('const openFeaturedChart'), app.indexOf('const resetToComparison'));
        expect(open).toMatch(/explicitChartParams\(comparison\.charts\[index\]\.params\)/);
        expect(open).toMatch(/setVehicleFilters\(EMPTY_VEHICLE_FILTERS\)/);
    });

    it('a curator saves it from the table\'s own control row, as an ordinary button', () => {
        expect(read('src/components/VehicleTable.jsx')).toMatch(/<FeatureChartButton className="btn btn-secondary" \/>/);
    });
});

describe('the line charts read every series at the cursor\'s X (#455)', () => {
    // The charts whose lines are functions of X. Each swaps Chart.js's canvas
    // tooltip for the readout, mounts its overlay beside the canvas, and passes
    // the plugin to the chart it builds. A view that did only some of those
    // would have no tooltip at all, which is the failure this checks for.
    const READ_EVERY_SERIES = [
        'src/components/ChargingView.jsx',
        'src/components/RangeChartView.jsx',
        'src/components/RoadTripView.jsx',
        'src/components/PerformanceCurveView.jsx',
        'src/components/EpaCurvesView.jsx',
        'src/components/epa/curves/EpaCurveExplorer.jsx',
    ];

    for (const file of READ_EVERY_SERIES) {
        it(`${file.split('/').pop()} builds, mounts and hosts the readout`, () => {
            const src = read(file);
            expect(src).toMatch(/useChartReadout\(\)/);
            expect(src).toMatch(/readout\.plugin\(/);
            expect(src).toMatch(/\{readout\.overlay\}/);
            expect(src).toMatch(/className="chart-readout-host"/);
            expect(src).toMatch(/tooltip: \{[^}]*enabled: (false|built\.kind !== 'line')/);
        });
    }

    it('the charts that must deviate keep a tooltip, and say why', () => {
        // Range & Efficiency draws bars from the same Chart: bars keep theirs.
        expect(read('src/components/RangeChartView.jsx')).toMatch(/enabled: built\.kind !== 'line'[\s\S]{0,80}filter: suppressBarTooltip/);
        // Road Trip: all five of its charts read through the one readout, the
        // timeline with its own describe (it says what each vehicle is DOING),
        // Trip Optimizer's map with its own (its lines are the ridge of best
        // stop plans and the reader's own stop plan), and SoC by distance with
        // its own (when each vehicle was there).
        const trip = read('src/components/RoadTripView.jsx');
        expect(trip.match(/readout\.plugin\(/g)).toHaveLength(5);
        expect(trip).toMatch(/tooltip: \{ enabled: false \}/);
        expect(trip).not.toMatch(/displayColors: true/);
        // The spec scatter plots one point per vehicle; there is no shared X.
        expect(read('src/components/SpecsScatterView.jsx')).not.toMatch(/useChartReadout/);
    });

    it('the readout\'s source links are RunSourceLinks, not a second renderer', () => {
        expect(read('src/components/charts/ChartReadout.jsx')).toMatch(/import RunSourceLinks from '\.\.\/RunSourceLinks'/);
    });

    it('the PNG export draws a FIXED readout through one seam, and never a hover one (#456)', () => {
        // chartUtils knows nothing of the readout by name: it asks the chart.
        const utils = read('src/utils/chartUtils.js');
        expect(utils).not.toMatch(/readout|crosshair/i);
        expect(utils).toMatch(/chartInstance\.\$exportExtra\?\.\(\{ side \}\)/);
        expect(utils).toMatch(/extra\?\.draw\(ctx/);
        const hook = read('src/hooks/useChartReadout.jsx');
        expect(hook).toMatch(/chart\.\$exportExtra = /);
        expect(hook).toMatch(/s\.mode === 'fixed' \? prepareFixedReadout\(/);
        expect(hook).toMatch(/delete chart\.\$exportExtra/);
    });

    it('every chart that fixes a readout offers [PNG | Side readout] as one control (#456)', () => {
        for (const file of READ_EVERY_SERIES) {
            const src = read(file);
            expect(src, file).toMatch(/<CopyPngButton readout=\{readout\} onCopy=\{copyPng\} onCopyBeside=\{copyPngBeside\}/);
        }
        expect(read('src/hooks/useChartPng.js')).toMatch(/copyPngBeside = \(\) => copy\(true\)/);
    });

    it('fixing a readout re-renders the button, never the view: a chart effect listing `readout` would rebuild and clear it (#456)', () => {
        const hook = read('src/hooks/useChartReadout.jsx');
        expect(hook).toMatch(/return useMemo\(\(\) => \(\{ plugin, overlay: <ChartReadout store=\{store\} \/>, store \}\), \[plugin, store\]\);/);
        expect(read('src/components/charts/CopyPngButton.jsx')).toMatch(/useReadoutFixed\(readout\)/);
    });

    it('Road Trip\'s valid entries are memoized: a fresh array each render rebuilt the chart and cleared a fixed readout (#456)', () => {
        expect(read('src/components/RoadTripView.jsx')).toMatch(/const validEntries\s+= useMemo\(\(\) => runEntries\.filter\(/);
    });

    it('pressing the copy buttons does not clear the readout they are about to export (#456)', () => {
        expect(read('src/hooks/useChartReadout.jsx')).toMatch(/closest\?\.\('\.chart-readout, \.chart-export-strip, \.chart-copy-btn'\)/);
    });

    it('the fixed readout is not in the URL or the pop-out: it is a reader\'s inspection, not a setting (#456)', () => {
        expect(read('src/utils/chartUrlState.js')).not.toMatch(/readout/i);
        expect(read('src/hooks/useChartSync.js')).not.toMatch(/readout/i);
    });

    it('the readout clears when the chart it belongs to is rebuilt', () => {
        const hook = read('src/hooks/useChartReadout.jsx');
        expect(hook).toMatch(/beforeDestroy\(\) \{ detach\?\.\(\)/);
        expect(hook).toMatch(/store\.set\(IDLE\);\s*\};\s*\}/);
    });

    it('the zoom plugin and the readout agree on what a click is (#456)', () => {
        // The plugin's default drag threshold is 0, so a click that moved 2px
        // fixed the readout and zoomed the chart.
        for (const file of ['src/components/ChargingView.jsx', 'src/components/RoadTripView.jsx']) {
            const src = read(file);
            const drags = src.match(/drag: \{\s*enabled: true,\s*threshold: CLICK_SLOP/g) ?? [];
            expect(drags.length, file).toBe(src.match(/drag: \{/g)?.length ?? 0);
            // Or one shared drag, named once with the threshold and used by name.
            if (/drag: ZOOM_DRAG/.test(src)) {
                expect(src, file).toMatch(/const ZOOM_DRAG = \{\s*enabled: true, threshold: CLICK_SLOP/);
            }
            expect(src).toMatch(/import \{ useChartReadout, CLICK_SLOP \}/);
        }
    });

    it('a drag is a box-zoom, never a click that fixes the readout', () => {
        const hook = read('src/hooks/useChartReadout.jsx');
        expect(hook).toMatch(/CLICK_SLOP/);
        expect(hook).toMatch(/if \(press\.dragged\) \{ clear\(\); return; \}/);
    });
});

describe('the spec chart plots the vehicle table’s columns (#450)', () => {
    const app = read('src/App.jsx');
    const chart = read('src/components/SpecChart.jsx');

    it('reads the table’s own rows, through the one builder, not the spec schema', () => {
        expect(chart).toMatch(/useVehicleRows\(/);
        expect(read('src/components/VehicleTable.jsx')).toMatch(/useVehicleRows\(/);
        for (const f of ['SpecChart', 'SpecsChartView', 'SpecsScatterView']) {
            expect(read(`src/components/${f}.jsx`), `${f} must not read the spec schema directly`).not.toMatch(/makeVehicleFields|buildFieldGroups|extractValue/);
        }
        expect(chart).toMatch(/plotValues\(/);
    });

    it('draws the selected vehicles in their series colors, as the other charts do', () => {
        expect(app, 'chartVehicles carry the session color bases').toMatch(/chartVehicles\.find\(v => v\.id === id\)[\s\S]{0,200}fleet=\{chartVehicles\}/);
        expect(chart).toMatch(/resolveChartColors\(/);
        expect(chart).not.toMatch(/vehicleColor\(/);
    });

    it('shares the table’s assumptions through chartConfig, so chart and cell agree', () => {
        expect(read('src/utils/chartDefaults.js')).toMatch(/assumptions:\s+\{ \.\.\.DEFAULT_ASSUMPTIONS \}/);
        expect(app).toMatch(/assumptions=\{chartConfig\.assumptions\}/);
        expect(app).toMatch(/onAssumptionsChange=\{a => setChartConfig/);
        expect(chart).toMatch(/chartConfig\.assumptions/);
        // Both frames hold the same fields; the link carries them in the spec modes.
        expect(read('src/components/VehicleTableAssumptions.jsx')).toMatch(/<VehicleAssumptionFields/);
        expect(read('src/components/specchart/SpecChartSidebar.jsx')).toMatch(/<VehicleAssumptionFields/);
        expect(read('src/utils/chartUrlState.js')).toMatch(/if \(specMode\) \{\s*for \(const \[key, value\] of encodeAssumptionParams\(chartConfig\.assumptions\)\)/);
    });

    it('every chart with box-zoom resets it from the Axis Scale controls and the zoom hint', () => {
        for (const file of ['ChargingView', 'RoadTripView']) {
            const view = read(`src/components/${file}.jsx`);
            expect(view, `${file} tracks the zoom`).toMatch(/useChartZoom\(/);
            expect(view, `${file} hands the zoom state to the controls`).toMatch(/zoomed=\{zoomed\} onResetZoom=\{resetZoom\}/);
            expect(view, `${file} links the hint`).toMatch(/<ZoomHint onReset=\{resetZoom\}/);
            expect(view, `${file} no longer keeps Reset zoom in the toolbar`).not.toMatch(/>\s*Reset zoom\s*</);
            expect(view, `${file} clears the state when a chart is rebuilt`).toMatch(/zoomStatePlugin/);
        }
        expect(read('src/components/AxisScaleControls.jsx')).toMatch(/zoomed && onResetZoom/);
    });

    it('Charging Curves chooses its axes through the axis picker, from the one axis list', () => {
        const view = read('src/components/ChargingView.jsx');
        expect(view).toMatch(/<AxisPicker/);
        expect(view).toMatch(/chargingAxisOptions\(units, rangeBasis\)/);
        expect(read('src/utils/chartUrlState.js')).toMatch(/isChargingAxis\(s\.xAxis\)/);
    });

    it('lists its columns through the field picker, a variant of the column picker’s matching', () => {
        expect(read('src/components/specchart/SpecChartSidebar.jsx')).toMatch(/<FieldPicker mode="dual"/);
        expect(read('src/components/specchart/SpecChartSidebar.jsx')).toMatch(/<FieldPicker mode="single"/);
        expect(read('src/components/tables/FieldPicker.jsx')).toMatch(/columnMatches\(/);
        expect(read('src/components/tables/ColumnPicker.jsx')).toMatch(/columnMatches\(/);
    });

    it('puts the chart icon on both tables’ headers, and it opens the column plotted', () => {
        expect(read('src/components/vehicles/VehicleTableGrid.jsx')).toMatch(/plot=\{plot && col\.key !== 'name'/);
        expect(read('src/components/epa/guide/GuideTable.jsx')).toMatch(/plot=\{plot && col\.plotAs/);
        expect(read('src/components/tables/SortHeader.jsx')).toMatch(/e\.stopPropagation\(\); plot\.onPlot\(col\.key\)/);
        expect(app).toMatch(/onPlotColumn=\{plotColumn\}/);
        expect(app).toMatch(/specsField: key[\s\S]{0,80}handleChartModeChange\('specs'\)/);
    });

    it('every guide column that claims a vehicle-table twin names a column that exists', async () => {
        const { GUIDE_COLUMNS } = await import('../utils/feGuideBrowse');
        const { vehicleColumnByKey } = await import('../utils/vehicleTable');
        const claimed = GUIDE_COLUMNS.filter(c => c.plotAs);
        expect(claimed.length).toBeGreaterThan(0);
        for (const c of claimed) expect(vehicleColumnByKey(c.plotAs), `${c.key} → ${c.plotAs}`).not.toBeNull();
    });

    it('can plot every vehicle the filters leave, with the table’s own filter bar', () => {
        expect(read('src/components/specchart/SpecChartSidebar.jsx')).toMatch(/<VehicleFilterBar/);
        expect(chart).toMatch(/useFilteredVehicles\(/);
        expect(app).toMatch(/filters=\{vehicleFilters\}\s+onFiltersChange=\{setVehicleFilters\}\s+chartConfig/);
        expect(read('src/utils/chartUrlState.js')).toMatch(/const scope = specScopeOf\(chartConfig, chartMode\)[\s\S]{0,320}encodeVehicleFilters\(vehicleFilters\)/);
    });

    it('draws All in the pop-out and on Home, from the filters it was handed', () => {
        const sync = read('src/hooks/useChartSync.js');
        expect(sync).toMatch(/setVehicleFilters\(data\.vehicleFilters\)/);
        expect((sync.match(/^\s+vehicleFilters,$/gm) || []).length, 'posted on request and on change').toBeGreaterThanOrEqual(2);
        expect(read('src/components/PopoutView.jsx')).toMatch(/vehicleFilters=\{vehicleFilters\}/);
        expect(read('src/components/PresentedChart.jsx')).toMatch(/fleet=\{vehicles\}\s+filters=\{vehicleFilters \?\? EMPTY_VEHICLE_FILTERS\}/);
        expect(read('src/components/home/FeaturedChartPanel.jsx')).toMatch(/vehicleFilters=\{filters\}/);
    });

    it('keeps the old chart keys alive in saved links', () => {
        expect(chart).toMatch(/currentFieldKey\(chartConfig\.specsField\)/);
    });
});

// ── The short link (#476) ────────────────────────────────────────────────────
// Built and unit-tested is not connected. Each seam: the URL button copies it,
// the page opens it before anything reads the address, a bad one is said out
// loud, and what it packs is the chart link's own state.
describe('the short link is copied, opened and reported (#476)', () => {
    const CHART_VIEWS = [
        'src/components/ChargingView.jsx', 'src/components/RangeChartView.jsx',
        'src/components/ChargeCompareView.jsx', 'src/components/RoadTripView.jsx',
        'src/components/EpaCurvesView.jsx', 'src/components/SpecsChartView.jsx',
        'src/components/SpecsScatterView.jsx', 'src/components/PerformanceCurveView.jsx',
        'src/components/performance/PerformanceCompareChart.jsx',
    ];

    it.each(CHART_VIEWS)('%s: the URL button is the shared one, which copies a short link', (file) => {
        const src = read(file);
        expect(src).toMatch(/<CopyLinkButton\b/);
        expect(src, 'no inline copy of the readable address').not.toMatch(/clipboard\.writeText\(window\.location\.href\)/);
    });

    it('the button packs the chart link through chartUrlState, defaults written out', () => {
        const button = read('src/components/charts/CopyLinkButton.jsx');
        expect(button).toMatch(/chartShortLink\(/);
        expect(read('src/utils/chartUrlState.js'))
            .toMatch(/chartShortLink = \(search\) => encodeShortLink\(withDefaultsWrittenOut\(search\)\)/);
    });

    it('main.jsx opens a short link before the app reads the address', () => {
        const main = read('src/main.jsx');
        expect(main).toMatch(/expandShortLink\(window\.location\.search\)/);
        expect(main.indexOf('expandShortLink(')).toBeLessThan(main.indexOf("import('./renderApp')"));
        expect(main).toMatch(/shortLinkError: error/);
    });

    it('App tells the reader when a short link could not be read', () => {
        expect(read('src/App.jsx')).toMatch(/history\.state\?\.shortLinkError[\s\S]{0,80}showError\(error\)/);
        expect(read('src/context/AppContext.jsx')).toMatch(/\n\s+showError,\n/);
    });

    it('the address bar writes the slim form, and a saved comparison the written-out one', () => {
        expect(read('src/App.jsx')).toMatch(/history\.replaceState\(\{ view, chartMode \}, '', '\?' \+ chartQueryString\(p\)\)/);
        expect(read('src/utils/featuredComparisons.js')).toMatch(/new URLSearchParams\(withDefaultsWrittenOut\(params\)\)/);
    });

    it('shortLink.js stays a leaf, since main.jsx imports it before the constants are seeded', () => {
        expect(read('src/utils/shortLink.js')).not.toMatch(/^import /m);
    });
});

describe('point requests are skipped for a test counted at zero (#497)', () => {
    it('Charging Curves asks pointsKnownEmpty before it looks up a range test\'s points', () => {
        expect(read('src/components/ChargingView.jsx')).toMatch(/pointsKnownEmpty\(/);
    });

    it('the shared loader (every view\'s point read) asks it before fetching', () => {
        expect(read('src/utils/runPoints.js')).toMatch(/if \(pointsKnownEmpty\(run\)\)/);
    });

    it('Charging Curves skips the range-per-SoC lookup for a source with no points', () => {
        expect(read('src/components/ChargingView.jsx')).toMatch(/!pointsKnownEmpty\(src\.sourceRun\)/);
    });

    it('a write that changes a run\'s points puts the new count back in state, on its copies too', () => {
        const ctx = read('src/context/AppContext.jsx');
        expect(ctx.match(/withPointCount\(/g)?.length).toBeGreaterThanOrEqual(2);
    });

    it('a run read without the count embed is "unknown" (null), not "none" (0)', () => {
        expect(read('src/services/DataService.js')).toMatch(/\?\s*\(r\.data_points\[0\]\?\.count \?\? 0\) : null/);
    });
});

describe('the three chart views load points in one batch, not one test at a time (#496)', () => {
    it.each(['ChargingView', 'ChargeCompareView', 'RoadTripView'])('%s reads through loadRunPoints and never awaits getRunData itself', (name) => {
        const text = read(`src/components/${name}.jsx`);
        expect(text).toMatch(/loadRunPoints\(dataService,/);
        expect(text).not.toMatch(/dataService\.getRunData\(/);
        expect(text).not.toMatch(/dataService\.buildRangePerSocLookup\(/);
    });

    it('the batch is getPointsForRuns (through the shared cache), which chunks its id list', () => {
        expect(read('src/utils/runPoints.js')).toMatch(/dataService\.getPointsForRuns(Cached)?\(/);
        expect(read('src/services/DataService.js')).toMatch(/POINTS_IDS_PER_REQUEST/);
    });
});

describe('the shared points cache is read by the chart views and cleared by every write (#498)', () => {
    const service = read('src/services/DataService.js');
    // The text of one method, from its signature to the next method at the same indent.
    const body = (name) => {
        const start = service.search(new RegExp(`\\n  (async )?${name}\\(`));
        expect(start, `${name} exists`).toBeGreaterThan(-1);
        const rest = service.slice(start + 1);
        const next = rest.slice(1).search(/\n {2}(async |get |#|static )?[A-Za-z#_]+\([^)]*\) \{/);
        return rest.slice(0, next === -1 ? undefined : next + 1);
    };

    it('the shared loader reads through the cached methods only', () => {
        const text = read('src/utils/runPoints.js');
        expect(text).toMatch(/getPointsForRunsCached\(/);
        expect(text).toMatch(/getRunDataCached\(/);
        expect(text).not.toMatch(/dataService\.getRunData\(|dataService\.getPointsForRuns\(/);
    });

    it.each(['ChargingView', 'ChargeCompareView', 'RoadTripView'])('%s loads through the shared loader — and Home\'s panels render these views', (name) => {
        expect(read(`src/components/${name}.jsx`)).toMatch(/loadRunPoints\(/);
        expect(read('src/components/PresentedChart.jsx')).toMatch(new RegExp(`<${name}\\b`));
    });

    it.each(['addRun', 'replaceRunData', 'mergeRunData', 'writeCompositePoints', 'deleteRun', 'deleteVehicle', 'importTableauSessions', 'signOut', 'initialize'])(
        '%s invalidates cached points', (name) => {
            expect(body(name)).toMatch(/invalidateRunPoints\(/);
        });

    it('the writers that race a read invalidate on both sides of the write', () => {
        for (const name of ['replaceRunData', 'mergeRunData', 'writeCompositePoints']) {
            expect(body(name).match(/invalidateRunPoints\(/g)?.length, name).toBeGreaterThanOrEqual(2);
        }
    });

    it('a fresh vehicle read reconciles the cache against the new counts', () => {
        expect(body('getVehicles')).toMatch(/reconcileRunPoints\(/);
    });

    it('the callers that must see the table as it is NOW stay uncached', () => {
        for (const name of ['duplicateRun', 'copyRunToVehicle', 'refreshChargeSummary', 'backfillChargeSummaries']) {
            expect(body(name), name).not.toMatch(/Cached\(/);
        }
        expect(read('src/components/RunsView.jsx')).not.toMatch(/Cached\(/);
        expect(body('rebuildComposites')).toMatch(/getPointsForRuns\(/);
    });
});

/**
 * ── The Colors field is in the toolbar; the run picker keeps one line ─────────
 *
 * The palette is a property of the plot, so its field sits in the chart's
 * toolbar beside URL and PNG. The run picker keeps ColorSourceNote, which hints
 * at vehicle colors and says when picks override the field. A view that put the
 * select back into `colorControl` would show it twice or not at all.
 */
describe('the Colors field lives in the toolbar', () => {
    const VIEWS = ['ChargingView', 'RangeChartView', 'ChargeCompareView', 'RoadTripView', 'EpaCurvesView'];

    it.each(VIEWS)('%s draws SeriesPaletteSelect in exportControls and ColorSourceNote in the run picker', (f) => {
        const text = read(`src/components/${f}.jsx`);
        const toolbar = text.slice(text.indexOf('exportControls='));
        expect(toolbar.indexOf('<SeriesPaletteSelect'), 'no Colors field in the toolbar').toBeGreaterThan(-1);
        expect(toolbar.indexOf('<SeriesPaletteSelect')).toBeLessThan(toolbar.indexOf('<FeatureChartButton'));
        expect(text).toMatch(/colorControl=\{<ColorSourceNote /);
    });

    it('charts open on the house palette', () => {
        expect(read('src/utils/chartDefaults.js')).toMatch(/seriesPalette: DEFAULT_SERIES_PALETTE/);
        expect(read('src/utils/colorUtils.js')).toMatch(/DEFAULT_SERIES_PALETTE = 'evbench'/);
    });
});

describe('the reader\'s week reaches every place Cost to Drive is drawn', () => {
    // The week travels as its own state (the `cd` key), not in chartConfig, so
    // nothing that carries chartConfig carries it for free. A pop-out or Home
    // panel that missed it would price the defaults, with nothing saying so.
    it('the pop-out channel sends it and applies it', () => {
        const sync = read('src/hooks/useChartSync.js');
        expect((sync.match(/^\s+costToDrive,$/gm) || []).length, 'posted on request and on change').toBeGreaterThanOrEqual(2);
        expect(sync).toMatch(/setCostToDrive\(data\.costToDrive\)/);
        expect(read('src/App.jsx')).toMatch(/<PopoutView[\s\S]{0,600}costToDrive=\{costToDrive\}/);
        expect(read('src/components/PopoutView.jsx')).toMatch(/costToDrive=\{costToDrive\}/);
    });

    it('PresentedChart draws Cost & Time from it, and a Home panel decodes its own', () => {
        expect(read('src/components/PresentedChart.jsx')).toMatch(/<CostTimeView[\s\S]{0,200}settings=\{costToDrive\}/);
        expect(read('src/utils/featuredComparisons.js')).toMatch(/costToDrive:\s+decodeCostToDriveKey\(parsed\.costToDrive\)\.settings/);
        expect(read('src/components/home/FeaturedChartPanel.jsx')).toMatch(/costToDrive=\{seed\.costToDrive\}/);
    });
});

describe('Road Trip and Cost & Time share one gas car (#555)', () => {
    // The car is picked, set and defaulted once. A second picker, a second set
    // of defaults, or a timer left in Road Trip would each look right alone and
    // quietly disagree with the other tab.
    const roadTrip = read('src/components/RoadTripView.jsx');

    it('both tabs draw the one shared component, and it holds the one picker', () => {
        expect(read('src/components/costToDrive/YourDrivingPage.jsx')).toMatch(/import GasCarFields from '\.\/GasCarFields'/);
        expect(read('src/components/costToDrive/CostToDriveSidebar.jsx')).toMatch(/import GasCarFields from '\.\/GasCarFields'/);
        expect(read('src/components/RoadTripGasCar.jsx')).toMatch(/import GasCarFields from '\.\/costToDrive\/GasCarFields'/);
        expect(read('src/components/RoadTripGasCar.jsx')).toMatch(/<GasCarFields[^>]*timeOnly/);
        expect(roadTrip).toMatch(/<RoadTripGasCar settings=\{gasCar\} onChange=\{onGasCarChange\}/);
        expect(read('src/components/costToDrive/GasCarFields.jsx')).toMatch(/<GasCarPicker /);
        // Road Trip explains how the car stops in an ⓘ beside "Car", not in a caption under the fields.
        expect(read('src/components/costToDrive/GasCarFields.jsx')).toMatch(/info=\{timeOnly \? <GasCarStopsInfo \/> : null\}/);
        expect(read('src/components/costToDrive/GasCarFields.jsx')).toMatch(/\{!timeOnly && \(\s*<span className="text-note">/);
        expect(read('src/components/costToDrive/GasCarStopsInfo.jsx')).toMatch(/<InfoIcon[\s\S]{0,120}title="How the gas car stops"/);
        expect(read('src/components/costToDrive/GasCarPicker.jsx')).toMatch(/Car\{info\}/);
        // No second picker: only the shared one lists the cars.
        const pickers = ALL.filter(x => /GAS_CAR_PRESETS\.map\(p => \(\s*<button/.test(x.text)).map(x => x.file);
        expect(pickers).toEqual([join('src', 'components', 'costToDrive', 'GasCarPicker.jsx')]);
        // Cost & Time's own file no longer defines it.
        expect(read('src/components/costToDrive/DriveSections.jsx')).not.toMatch(/function GasCarFields/);
    });

    it('both tabs read the one set of settings: Road Trip keeps no defaults or state of its own for the car', () => {
        const app = read('src/App.jsx');
        expect(app).toMatch(/gasCar=\{costToDrive\}\s+onGasCarChange=\{updateCostToDrive\}/);
        expect(read('src/components/PresentedChart.jsx')).toMatch(/<RoadTripView[\s\S]{0,900}gasCar=\{costToDrive\}/);
        expect(roadTrip).toMatch(/gasCar = DEFAULT_COST_TO_DRIVE/);
        // The default car is the constants' one; no gas figure is typed into Road Trip or its config.
        expect(read('src/utils/chartDefaults.js')).not.toMatch(/gas(Tank|Hwy|City|Fill|Car|Name)/);
        expect(roadTrip).not.toMatch(/gas(Tank|Hwy|City|FillAt|FillMin)\s*[:=]\s*\d/);
        expect(roadTrip).not.toMatch(/\bgasMpg\b|\btankGal\b/);
    });

    it('the gas car stops on its tank, for its own fill-up minutes, through the one schedule', () => {
        // The timer is gone, from the timeline, the sweeps and the table alike.
        expect(roadTrip).not.toMatch(/ICE_DRIVE_INTERVAL_MIN|\b180\b/);
        expect(roadTrip).toMatch(/import \{ gasTripLegs, gasCarName \} from '\.\.\/utils\/costToDrive'/);
        expect(roadTrip.match(/gasTripAt\(/g).length, 'timeline, speed sweep, stop sweep and table gap').toBeGreaterThanOrEqual(4);
        // Its stop is gasTrip.stopMin (the fill-up's), never the EV overhead.
        const line = roadTrip.slice(roadTrip.indexOf("// ── The gas car's line"), roadTrip.indexOf('const validSims'));
        expect(line.length).toBeGreaterThan(0);
        expect(line).toMatch(/gasTrip\.stopMin/);
        expect(line).not.toMatch(/overhead/i);
        // Every gas figure in the trip is gasTripAt's.
        expect(roadTrip).not.toMatch(/calcIceTotalTimeAtSpeed/);
    });

    it('the cold loss is applied only while a correction names a temperature', () => {
        expect(roadTrip).toMatch(/correctionMode !== 'none' \? correction\.target\.temperatureF : null/);
    });

    it('Road Trip stays time only: no fuel price is read there', () => {
        expect(roadTrip).not.toMatch(/gasPrice|gasCity|dollars\(|simulateGasWeek/);
    });

    it('the chart link carries the car for Road Trip and Trip Optimizer, in the shared key', () => {
        expect(read('src/utils/chartUrlState.js'))
            .toMatch(/chartMode === 'roadtrip' \|\| chartMode === 'optimizer'\) && costToDrive\) \{\s+const key = encodeGasCarKey\(costToDrive\)/);
    });

    it('leaves no house word for the gas car in what a reader sees', () => {
        // The gas car goes by its own name (docs/vocabulary.md); "ICE" is a house
        // word that read as three different things before #555 merged them.
        const offenders = ALL
            .filter(x => /\bICE (Reference|comparison)\b|\bvs\.? ICE\b|[`'"“]ICE [—-]/.test(x.text))
            .map(x => x.file);
        expect(offenders).toEqual([]);
        expect(read('src/utils/chartHelpContent.js')).not.toMatch(/\bICE\b/);
    });
});
