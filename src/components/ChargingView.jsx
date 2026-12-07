import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import SidebarDisplaySection from './SidebarDisplaySection';
import Chart from 'chart.js/auto';
import ZoomPlugin from 'chartjs-plugin-zoom';
Chart.register(ZoomPlugin);
import { dataService } from '../services/DataService';
import RunSelector from './RunSelector';
import RangeChartView from './RangeChartView';
import AxisScaleControls from './AxisScaleControls';
import { runTooltipLines } from '../utils/tooltipHelpers';
import { vehicleLabel } from '../utils/specHelpers';
import { buildSeriesLabels } from '../utils/seriesLabel';
import { figureSources, epaCredits } from '../utils/vehicleFigures';
import { useSourceLine } from '../hooks/useSourceLine';
import { useChartReadout, CLICK_SLOP } from '../hooks/useChartReadout';
import { readoutNumber, unitOf, nameOf, withUnit } from '../utils/readoutAtX';

/**
 * The resolved vehicle figures each derived axis divides or multiplies by
 * (#323, #324). A series plotted on one of these names where its figure came
 * from, because two vehicles' curves can rest on different kinds of number.
 */
const AXIS_FIGURES = {
    cRate:         ['capacity'],
    socRate:       ['capacity'],
    rangeRate:     ['capacity', 'range'],
    rangeRateHr:   ['capacity', 'range'],
    rangeEpa:      ['range'],
    deltaRangeEpa: ['range'],
};
import VerboseLabelToggle from './VerboseLabelToggle';
import CorrectionControl from './CorrectionControl';
import { useAxisLimits } from '../hooks/useAxisLimits';
import { minimumCommonSoc, alignmentExclusion, alignmentOffset, alignSeries, overExtrapolated } from '../utils/socAlignment';
import { sessionFor } from '../utils/testSessions';
import { correctionFactor, runConditions } from '../utils/conditionCorrection';
import { correctionCaption, correctionSummary, DEFAULT_READER_MODE } from '../utils/correctionSettings';
import SeriesPaletteSelect from './SeriesPaletteSelect';
import ColorSourceNote from './ColorSourceNote';
import { useAppContext } from '../context/AppContext';
import { useTheme } from '../hooks/useTheme';
import { useRunSelection } from '../hooks/useRunSelection';
import { vehicleSetKey, colorPicksSetter } from '../utils/colorPicks';
import { convDistance } from '../utils/unitConversions';
import { distanceLabel } from '../utils/unitConversions';
import { chargingAxisOptions, axisForBasis, DEFAULT_RANGE_BASIS } from '../utils/chargingAxes';
import AxisPicker from './AxisPicker';
import ZoomHint from './ZoomHint';
import { useChartZoom } from '../hooks/useChartZoom';
import SectionBand from './SectionBand';
import { useRememberedOpen } from '../hooks/useRememberedOpen';
import { filterChargingRuns, filterRangeRuns, isChargingRun, isRangeRun, isCompositeRun, defaultChargingRun } from '../utils/runUtils';
import { rangePartnersOfCharging, setChargingPartner } from '../utils/pairings';
import { resolveRangeSource, epaRangeOption, isEpaPartnerId, EPA_PARTNER_ID } from '../utils/rangeSource';
import { chartTheme, applyChartDefaults } from '../utils/chartTheme';
import PlotFrame from './charts/PlotFrame';
import PlaybackControl from './charts/PlaybackControl';
import PlaybackStamp, { playbackStampText } from './charts/PlaybackStamp';
import { formatElapsed } from '../utils/chartPlayback';
import { useChartPlayback } from '../hooks/useChartPlayback';
import { useChartPng } from '../hooks/useChartPng';
import { useStickyChartColors } from '../hooks/useStickyChartColors';
import { seriesRowsOf, DEFAULT_RUN_COLOR, DEFAULT_SERIES_PALETTE, withAlpha } from '../utils/colorUtils';
import ChartInfoBubble from './ChartInfoBubble';
import InfoIcon from './InfoIcon';
import { compositeConditions, compositeExplainer, compositeFrom, earliestStart, clockedStart, spreadAlong, THIN_SUPPORT } from '../utils/compositeCurve';
import { statisticalRuns } from '../utils/runListing';
import { reportedRangeRun } from '../utils/testedRange';
import { countParts } from '../utils/plotCaption';
import NumberInput from './NumberInput';
import { PRESENTED_HEIGHT } from '../utils/presentedHeight';
import FeatureChartButton from './home/FeatureChartButton';
import CopyPngButton from './charts/CopyPngButton';
import CopyLinkButton from './charts/CopyLinkButton';
import { pointsKnownEmpty, loadRunPoints, runsByIdString, rangeAtFrom } from '../utils/runPoints';

// A charging line is told apart by its vehicle and its test. One atom, since a
// series here is a single run rather than a pairing of two.
const RUN_ATOMS = [{ key: 'test', of: s => s.run?.name }];

/** The Y axes a composite's test spread can be drawn on: charge rate, and the
 *  axes that are charge rate scaled by a vehicle figure. On any other Y the
 *  spread in kW has no meaning. */
const SPREAD_AXES = new Set(['chargeRate', 'cRate', 'socRate', 'rangeRate', 'rangeRateHr']);

/** The axes measured from where a curve starts: plotting one measures every
 *  composite from the start SoC (#408). */
const ADDED_AXES = new Set(['deltaSoc', 'deltaRange', 'deltaRangeEpa']);

/** Where an "… Added" Y can carry a test spread built at display time (#408):
 *  X axes every test climbs steadily along, so reading each test at the
 *  composite's x is a straight-line interpolation. Race mode is time. */
const ADDED_SPREAD_X = new Set(['time', 'soc', 'deltaSoc']);



/** "Charge Rate (kW)" → "Charge Rate". Axis labels carry their unit; a title
 *  should not repeat it beside the axis that already says it. */
const stripUnits = (label) => label.replace(/\s*\(.*?\)$/, '');

export default function ChargingView({ vehicles, selectedVehicleIds, chartConfig, setChartConfig, chartMode, pairings = {}, setPairings = () => {}, presentationMode = false }) {
    const { units, testSessions } = useAppContext();
    const { isDark } = useTheme();
    // Charging Curves' axis limits. Range & Efficiency, which this view also
    // hosts, keeps its own set under its own key (RangeChartView).
    const { limits, setLimit } = useAxisLimits('charging');
    const chartRef = useRef(null);
    const chartInstance = useRef(null);
    const readout = useChartReadout();
    const { zoomed, resetZoom, zoomOptions, plugin: zoomStatePlugin } = useChartZoom(chartInstance);
    const playback = useChartPlayback();
    const [runDataCache, setRunDataCache] = useState({});
    const [loadingData, setLoadingData] = useState(false);

    // Preserve the user's pill order
    // Memoized, as every other chart view already does it. Unmemoized this was a
    // fresh array on every render, and it is a dependency of the chart effect —
    // so Chart.js destroyed and rebuilt the whole instance whenever ANY state in
    // this component changed, and the effect's first act, `setChartImage(null)`,
    // wiped the PNG preview in the same tick it was set. That is why "Copy Chart
    // as PNG" flashed an image and showed nothing: not an export bug, a
    // dependency bug two hundred lines away.
    const selectedVehicles = useMemo(
        () => selectedVehicleIds.map(id => vehicles.find(v => v.id === id)).filter(Boolean),
        [selectedVehicleIds, vehicles],
    );

    // Chart-side color edits are a SESSION OVERRIDE, never a database write.
    // The durable color is edited in Tests & Data; changing it while reading a
    // chart would edit stored data for every visitor, and a stored value could
    // not honor the reset rules the override follows.
    const handleColorChange = (_vehicleId, runId, color) => setColorOverride(runId, color);

    // ── Which runs are plotted ────────────────────────────────────────────────
    //
    // Selection behavior is the shared hook (hooks/useRunSelection.js), the same
    // one Charge Compare and Road Trip use. This view had its own copy — prune,
    // bootstrap-once and mode-reset written again by hand — which is the
    // duplication #176 exists to end.
    //
    // CONTROLLED, unlike the other two: this selection is URL-synced through
    // `chartConfig.selectedRuns` in App, so App stays the owner and the hook only
    // decides what the next value should be.
    const selectionRows = useMemo(
        () => selectedVehicles.flatMap(v =>
            (chartMode === 'range' ? filterRangeRuns(v.runs) : filterChargingRuns(v.runs))
                .map(run => ({ key: run.id, vehicleId: v.id, groupId: run.id, run }))
        ),
        [selectedVehicles, chartMode]
    );

    // Charging arrives with ONE curve per vehicle — its default charging curve
    // (runUtils.defaultChargingRun: the curator's DEF, else its composite, else
    // its newest test). A dozen overlapping curves is not a chart, and the
    // per-vehicle "all" link is there for when you want the rest.
    //
    // Range arrives with ONE bar per vehicle too — its reported range test, the
    // one its card and the vehicle table quote (testedRange.reportedRangeRun:
    // the curator's DEF, else the newest full-pack test, ...). It used to arrive
    // with every test, but each bar now carries the test spread, which already
    // shows where the rest landed; eight bars each wearing the same spread was
    // the same answer eight times.
    const bootstrapRuns = useCallback((vehicleId, vehicleRows) => {
        if (chartMode === 'range') {
            const vehicle = selectedVehicles.find(v => String(v.id) === String(vehicleId));
            const pick = reportedRangeRun({ ...vehicle, runs: vehicleRows.map(r => r.run) });
            return pick ? [pick.id] : vehicleRows.slice(0, 1).map(r => r.key);
        }
        const pick = defaultChargingRun({ runs: vehicleRows.map(r => r.run) });
        return pick ? [pick.id] : [];
    }, [chartMode, selectedVehicles]);

    // Charging and Range are different populations, not the same rows filtered:
    // a charging run has no counterpart in range mode. `resetKey` is what tells
    // the hook to treat every vehicle as new on the switch, which is the job the
    // hand-rolled `autoSelectedRef.current.clear()` used to do.
    const { selected: selectedRuns, toggle: toggleRun } = useRunSelection(selectionRows, {
        value:    chartConfig.selectedRuns,
        onChange: next => setChartConfig(prev => ({ ...prev, selectedRuns: next })),
        shouldBootstrap: bootstrapRuns,
        resetKey: chartMode,
    });

    // Resolve display colors for all selected runs.
    // In 'manual' mode only default-blue runs get nudged; in 'auto' mode all
    // runs get Okabe-Ito assignment with hue-family bias toward their stored color.
    // Sticky in auto mode: toggling a run adds or removes ONE color instead of
    // re-solving the whole set and shuffling every series (hooks/useStickyChartColors).
    const colorableRuns = useMemo(
        () => selectedVehicles.flatMap(v =>
            (v.runs || []).filter(r => selectedRuns.includes(r.id))
        ),
        [selectedVehicles, selectedRuns]
    );
    // The composite curves being drawn (#313), each with its vehicle. Stored
    // runs (migration 077), so they arrive with the vehicle's runs like any
    // test. What each was built from and left out is in its ⓘ in the picker,
    // beside the row it explains — a block of notes above the plot read as
    // clutter (owner, 2026-10-07), and the legend says how many tests stand
    // behind each.
    const selectedComposites = useMemo(
        () => selectedVehicles.flatMap(vehicle => (vehicle.runs || [])
            .filter(r => isCompositeRun(r) && selectedRuns.includes(r.id))
            .map(run => ({ vehicle, run }))),
        [selectedVehicles, selectedRuns]
    );
    const handSet = chartConfig.handSet ?? false;
    const { colorMap, setColorOverride, setColorOverrides, isColorOverridden, handSetCount, handSetColorOf, clearHandSet } = useStickyChartColors(colorableRuns, {
        handSet,
        onHandSet: on => setChartConfig(prev => ({ ...prev, handSet: on })),
        palette: chartConfig.seriesPalette ?? DEFAULT_SERIES_PALETTE,
        resetKey: vehicleSetKey(selectedVehicleIds),
        vehicles: selectedVehicles,
        chart: 'charging',
        colorPicks: chartConfig.colorPicks,
        setColorPicks: colorPicksSetter(setChartConfig),
    });

    // A pairing change invalidates cached range values: the derived range is
    // baked into the cached points, so without this the axis would keep showing
    // the previous partner's numbers until the run was reselected.
    const prevPairingsRef = useRef(pairings);
    useEffect(() => {
        const prev = prevPairingsRef.current;
        prevPairingsRef.current = pairings;
        if (prev === pairings) return;
        // Values are charging-run ids, which are exactly this cache's keys.
        const affected = new Set(
            [...Object.values(prev || {}).flat(), ...Object.values(pairings || {}).flat()].map(String)
        );
        if (!affected.size) return;
        setRunDataCache(cache => {
            const next = {};
            let evicted = false;
            for (const [id, data] of Object.entries(cache)) {
                if (affected.has(String(id))) { evicted = true; continue; }
                next[id] = data;
            }
            return evicted ? next : cache;
        });
    }, [pairings]);

    // The vehicle a run belongs to.
    const parentOf = (runId) =>
        vehicles.find(v => v.runs?.some(r => String(r.id) === String(runId))) ?? null;

    // The range test a charging series is explicitly paired with, if any.
    const pairedRangeOf = (parentVehicle, runId) => {
        const own = (parentVehicle?.runs || []).filter(r => !r._inherited && isRangeRun(r));
        const pairedIds = rangePartnersOfCharging(pairings, runId);
        return pairedIds.length
            ? (isEpaPartnerId(pairedIds[0]) ? EPA_PARTNER_ID : own.find(r => String(r.id) === pairedIds[0]) ?? null)
            : null;
    };

    // Range axis, resolved on the same ranking as every other chart
    // (utils/rangeSource.js):
    //
    //   pairing → default range test → recorded range column
    //
    // A range test now outranks the recorded column outright, not just when
    // one was explicitly paired. The recorded values are themselves mostly
    // estimates — usually the car's guess-o-meter — so they carry no more
    // authority than a figure derived from a measured range test, and treating
    // them as more authoritative was the anomaly.
    //
    // Returns the resolved source when a range test won ('recorded' and 'none'
    // leave the run's own column alone), else null. Resolving is synchronous,
    // so the loader can learn every run's source BEFORE it fetches, and fetch
    // the points of all the tests and all their range lookups together.
    const rangeSourceFor = (runId, run) => {
        const parentVehicle = parentOf(runId);
        const src = resolveRangeSource(run ?? { id: runId }, {
            vehicle: parentVehicle,
            explicitPairing: pairedRangeOf(parentVehicle, runId),
        });
        return src.miPerSoc == null ? null : src;
    };

    // The range test whose own SoC/range time series might give the real,
    // non-linear shape — only a stored test counted as having points (#497;
    // most range tests are scalar: distance + SoC bounds).
    const lookupRunOf = (src) =>
        src?.sourceRun?.id && !isEpaPartnerId(src.sourceRun.id) && !pointsKnownEmpty(src.sourceRun)
            ? src.sourceRun : null;

    // Lazy-load data_points for newly selected runs — a composite's included:
    // it is a stored run with points like any test.
    //
    // Keyed on what is MISSING, not on the selection: a pairing change evicts
    // cached runs (their derived range is stale), and keying on the selection
    // alone meant nothing refetched them — the series vanished until some
    // unrelated toggle changed the selection and happened to trigger this.
    const wantedRunIds = selectedRuns;
    const missingRunIds = wantedRunIds.filter(id => !(id in runDataCache));
    useEffect(() => {
        const fetchMissingData = async () => {
            const missingIds = wantedRunIds.filter(id => !(id in runDataCache));
            if (missingIds.length === 0) return;
            setLoadingData(true);
            const updates = {};
            if (dataService.useSupabase) {
                // Every missing test's points in one go, and — alongside — the
                // points of the range tests whose own curve could replace the
                // linear model (#496). Range lookups are read unscaled, by the
                // id the source run has, as buildRangePerSocLookup always did,
                // so they go in with no run to scale them by.
                const runsById = runsByIdString(vehicles);
                const sourceOf = new Map();
                for (const runId of missingIds) {
                    const run = runsById.get(String(runId));
                    const src = pointsKnownEmpty(run) ? null : rangeSourceFor(runId, run);
                    if (src) sourceOf.set(runId, src);
                }
                const lookupIds = [...new Set([...sourceOf.values()].map(src => lookupRunOf(src)?.id).filter(Boolean))];
                const [loaded, lookups] = await Promise.all([
                    loadRunPoints(dataService, missingIds, runsById),
                    lookupIds.length ? loadRunPoints(dataService, lookupIds, new Map()) : {},
                ]);
                for (const runId of missingIds) {
                    try {
                        let runData = loaded[runId] ?? [];
                        const src = sourceOf.get(runId);
                        if (runData.length > 0 && src) {
                            const rangeAt = rangeAtFrom(src, lookups[lookupRunOf(src)?.id]);
                            runData = runData.map(p => ({
                                ...p,
                                range: p.soc != null ? rangeAt(p.soc) : null,
                            }));
                        }
                        updates[runId] = runData;
                    } catch (err) {
                        console.error(`Failed to load data for run ${runId}:`, err);
                        updates[runId] = [];
                    }
                }
            } else {
                // localStorage: find run.data inline
                for (const runId of missingIds) {
                    for (const v of vehicles) {
                        const run = v.runs?.find(r => r.id === runId);
                        if (run) { updates[runId] = run.data || []; break; }
                    }
                    updates[runId] ??= [];
                }
            }
            setRunDataCache(prev => ({ ...prev, ...updates }));
            setLoadingData(false);
        };
        fetchMissingData();
    }, [missingRunIds.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

    // Memoized because the frame's title derives from it: a fresh array every
    // render made that memo churn, which the lint spotted before anyone noticed
    // the work. Only the unit system moves it.
    const rangeBasis = chartConfig.rangeBasis ?? DEFAULT_RANGE_BASIS;
    const axisOptions = useMemo(() => chargingAxisOptions(units, rangeBasis), [units, rangeBasis]);
    const [axesOpen, setAxesOpen] = useRememberedOpen('charging-axes', true);

    // Convert a stored (imperial) field value to the current unit system for display.
    const DISTANCE_AXES = new Set(['range', 'deltaRange', 'rangeEpa', 'deltaRangeEpa', 'rangeRate', 'rangeRateHr']);
    const convertAxisValue = (value, fieldKey) => {
        if (value == null) return null;
        if (DISTANCE_AXES.has(fieldKey)) return convDistance(value, units);
        return value;
    };

    /**
     * Get the value for a field key, computing virtual fields (cRate, socRate, rangeRate, rangeRateHr)
     * on-the-fly from stored chargeRate + vehicle metadata.
     * vehicleBattery = kWh, vehicleRange = the full-pack range for the range-rate axes (EPA or tested, per the range basis)
     */
    // The correction factor for a run's RANGE axis, recomputed on every render so
    // the dropdown takes effect immediately. Cheap and synchronous: the pairing
    // resolution it repeats is plain object lookups.
    //
    // Applied as a multiplier rather than by re-deriving the points, which also
    // makes it reach the buildRangePerSocLookup path — that returns a range test's
    // own measured curve and never passes through miPerSoc, so a correction
    // applied there would have been silently skipped.
    const rangeFactorFor = (runId) => {
        const mode = chartConfig.correctionMode ?? DEFAULT_READER_MODE;
        if (mode === 'none') return 1;
        const parentVehicle = parentOf(runId);
        if (!parentVehicle) return 1;
        const pairedRange = pairedRangeOf(parentVehicle, runId);
        const run = (parentVehicle.runs || []).find(r => String(r.id) === String(runId));
        // Resolve first to learn WHICH range test supplied the miles, then price
        // that test's own conditions — the charging run's conditions are
        // irrelevant, it did not measure any distance.
        const src = resolveRangeSource(run ?? { id: runId }, {
            vehicle: parentVehicle,
            explicitPairing: pairedRange,
        });
        const sourceRun = src.sourceRun;
        if (!sourceRun) return 1;
        return correctionFactor(runConditions(sourceRun, sessionFor(testSessions, sourceRun)),
            { mode, target: chartConfig.correctionTarget }).factor;
    };

    // Range-derived axes only. EPA axes are a published spec, not a measurement,
    // so correcting them would be inventing a figure nobody measured.
    const CORRECTABLE_AXES = new Set(['range', 'deltaRange']);

    /** Scale a value only when the axis is a measured range figure. */
    // Rounded to one decimal, matching the precision the uncorrected path always
    // produced (Math.round(soc * miPerSoc * 10) / 10). Multiplying by the factor
    // otherwise turns a clean 202.4 into 202.71828…, which the axis and tooltip
    // both then display in full — precision the measurement never had.
    const scaleRange = (value, axis, k) =>
        (k !== 1 && value != null && CORRECTABLE_AXES.has(axis))
            ? Math.round(value * k * 10) / 10
            : value;

    const getFieldValue = (point, fieldKey, vehicleBattery, vehicleRange) => {
        if (fieldKey === 'cRate') {
            return (point.chargeRate != null && vehicleBattery)
                ? Math.round((point.chargeRate / vehicleBattery) * 1000) / 1000
                : null;
        }
        if (fieldKey === 'rangeRate') {
            // miles per minute: (rated_range / battery_kWh) × charge_kW ÷ 60
            return (point.chargeRate != null && vehicleRange && vehicleBattery)
                ? Math.round((vehicleRange / vehicleBattery) * point.chargeRate / 60 * 1000) / 1000
                : null;
        }
        if (fieldKey === 'rangeRateHr') {
            // miles per hour: (rated_range / battery_kWh) × charge_kW
            return (point.chargeRate != null && vehicleRange && vehicleBattery)
                ? Math.round((vehicleRange / vehicleBattery) * point.chargeRate * 10) / 10
                : null;
        }
        if (fieldKey === 'socRate') {
            // percent of the battery per minute: charge_kW ÷ battery_kWh × 100 ÷ 60
            return (point.chargeRate != null && vehicleBattery)
                ? Math.round((point.chargeRate / vehicleBattery) * 100 / 60 * 1000) / 1000
                : null;
        }
        return point[fieldKey] ?? null;
    };

    // ── Race mode helpers ────────────────────────────────────────────────────

    // Alignment is ON by default on the time axis, and only means anything
    // there. Unaligned, every run starts at zero however much charge it began
    // with, so the chart compares nothing — that is a misleading default rather
    // than merely a different one. `alignRaw` is the escape hatch for someone
    // who genuinely wants logger time.
    const isTimeAxis  = chartConfig.xAxis === 'time';
    const raceActive  = isTimeAxis && !chartConfig.alignRaw;

    // ── Composites measured from the start SoC (#408) ────────────────────────
    //
    // A stored composite starts wherever its lowest test began — the R2's at
    // 12% — so a delta read off it is absolute SoC less an accident, and a
    // test that began above the start joins it partway up. Whenever the chart
    // measures FROM a SoC — race mode, or any "… Added" axis — each selected
    // composite is rebuilt from its own tests cut at a start SoC
    // (compositeCurve.compositeFrom). Every curve starts at ONE start SoC
    // (raceThreshold): race mode's, and on any "… Added" axis too (owner,
    // 2026-11-14). Each curve from its own lowest point made zero mean a
    // different SoC per car — 12% for the R2, 2% for the iX3 — so the axis
    // compared nothing. Tests are cut at the start the same way (alignSeries).
    //
    // The tests' points are fetched once per stored version of the composite;
    // until they arrive, or if they cannot be read, the stored curve stands in.
    const plotsAdded = [chartConfig.xAxis, chartConfig.yAxis, chartConfig.y2Axis].some(a => ADDED_AXES.has(a));
    // The test spread has two kinds. On charge rate it is the stored one, on
    // by default. On an "… Added" Y it is built from the tests as drawn —
    // looser, so off by default, and its own setting (`addedSpread`).
    const spreadOnAdded = ADDED_AXES.has(chartConfig.yAxis) && (raceActive || ADDED_SPREAD_X.has(chartConfig.xAxis));
    const spreadAvailable = SPREAD_AXES.has(chartConfig.yAxis) || spreadOnAdded;
    const spreadShown = spreadOnAdded ? (chartConfig.addedSpread ?? false) : (chartConfig.compositeSpread ?? true);
    // Playback does NOT cut at the start: its clock is minutes from the start
    // SoC, below zero before it (clockOf in the chart build), so pressing Play
    // leaves the curves and axes as they were.
    const measuresFromStart = raceActive || plotsAdded;
    const [compositeMembers, setCompositeMembers] = useState({});
    /** Composite id → the typical width of its test spread with every test
     *  counted (from its fullStart), measured by the chart effect, which alone
     *  has the axes. Read by the note under the chart. */
    const [spreadEstimates, setSpreadEstimates] = useState({});
    const membersKey = (run) => `${run.id}:${run.composite?.version ?? ''}:${run.composite?.fingerprint ?? ''}`;
    useEffect(() => {
        if (!measuresFromStart || !dataService.useSupabase) return;
        const missing = selectedComposites.filter(({ run }) => !(membersKey(run) in compositeMembers));
        if (!missing.length) return;
        (async () => {
            const updates = {};
            for (const { vehicle, run } of missing) {
                const ids = new Set((run.composite.tests || []).map(t => String(t.runId)));
                // statisticalRuns, so a viewer builds from the same tests a
                // curator does: unlisted tests in the pool ride beside `runs`.
                const members = statisticalRuns(vehicle).filter(r => ids.has(String(r.id)));
                try {
                    const points = await dataService.getPointsForRuns(members);
                    updates[membersKey(run)] = members.map(r => ({ run: r, points: points[r.id] ?? [] }));
                } catch (err) {
                    console.error(`Failed to load the tests of composite ${run.id}:`, err);
                    updates[membersKey(run)] = null;
                }
            }
            setCompositeMembers(prev => ({ ...prev, ...updates }));
        })();
    }, [measuresFromStart, selectedComposites]); // eslint-disable-line react-hooks/exhaustive-deps

    // The lowest SoC every selected run actually reaches. A fixed default —
    // 10% for a long time here — silently drops every run that started above
    // it; this drops none, because by construction they all reach it. A
    // composite measured from the start reaches back as far as its tests
    // allow (earliestStart); a test of it that begins higher is left out and
    // named, rather than holding every other curve back.
    const commonSoc = useMemo(() => {
        const series = [];
        let compositesReach = null;
        for (const id of selectedRuns || []) {
            const composite = selectedComposites.find(c => c.run.id === id)?.run;
            const members = composite && measuresFromStart ? compositeMembers[membersKey(composite)] : null;
            if (members) {
                const from = earliestStart(members);
                if (from != null && (compositesReach == null || from > compositesReach)) compositesReach = from;
                continue;
            }
            if (runDataCache[id]) series.push(runDataCache[id]);
        }
        const common = minimumCommonSoc(series);
        return compositesReach == null ? common : Math.max(common ?? compositesReach, compositesReach);
    }, [selectedRuns, runDataCache, selectedComposites, measuresFromStart, compositeMembers]);

    // An explicit choice wins; otherwise follow the data as the selection changes.
    const raceThreshold = chartConfig.raceThreshold ?? commonSoc ?? 10;
    // The start SoC: the Race mode and Added from fields, and the playback
    // bar's. Cleared, it follows the data again (commonSoc).
    const startField = (
        <NumberInput
            min={0} max={100} integer allowEmpty
            value={chartConfig.raceThreshold ?? commonSoc}
            placeholder={commonSoc != null ? String(commonSoc) : '10'}
            onChange={v => setChartConfig({ ...chartConfig, raceThreshold: v })}
            className="form-input soc-input"
            title={commonSoc != null && chartConfig.raceThreshold == null
                ? `Lowest SoC every selected run reaches (${commonSoc}%) — no run is dropped at this value.`
                : 'The SoC every curve starts from'}
        />
    );

    /** Composite id → its live build; null when too few of its tests reach the start. */
    const liveComposites = useMemo(() => {
        const out = {};
        if (!measuresFromStart) return out;
        for (const { run } of selectedComposites) {
            const members = compositeMembers[membersKey(run)];
            if (!members) continue;
            const built = compositeFrom(members, raceThreshold);
            // Range from the vehicle's range source where one won, as the
            // stored curve has it (rangeAtFor); the tests' own readings otherwise.
            const sourced = new Map((runDataCache[run.id] || [])
                .filter(p => p.soc != null && p.range != null).map(p => [Math.round(p.soc), p.range]));
            if (built && sourced.size) {
                built.points = built.points.map(p => ({ ...p, range: sourced.get(p.soc) ?? null }));
            }
            out[run.id] = built;
        }
        return out;
    }, [measuresFromStart, selectedComposites, compositeMembers, raceThreshold, runDataCache]);

    // A live composite built from tests that have no clock cannot be drawn
    // against time: it has points and no minutes. Said, with the lowest start
    // that brings in a test that does have one — otherwise the line simply is
    // not there, and the legend gives no reason.
    const noClockComposites = useMemo(() => {
        if (!raceActive) return [];
        return selectedComposites.flatMap(({ run }) => {
            const live = liveComposites[run.id];
            if (!live || live.points.some(p => p.time != null)) return [];
            return [{
                run,
                names: live.tests.map(t => t.name),
                clockStart: clockedStart(compositeMembers[membersKey(run)]),
            }];
        });
    }, [raceActive, selectedComposites, liveComposites, compositeMembers]);

    // Runs drawn partly outside their own data, and by how much. Under the
    // limit this is a defensible short projection; past it, it is a guess
    // wearing a measurement's clothes and the chart says so.
    const stretchedRuns = useMemo(() => {
        if (!measuresFromStart) return [];
        const out = [];
        for (const vehicle of selectedVehicles) {
            for (const run of vehicle.runs || []) {
                if (!selectedRuns.includes(run.id)) continue;
                if (run.id in liveComposites) continue;   // built from the start, said below
                const aligned = alignSeries(runDataCache[run.id], raceThreshold);
                if (overExtrapolated(aligned)) out.push({ name: run.name, gap: Math.round(aligned.gap) });
            }
        }
        return out;
    }, [measuresFromStart, raceThreshold, selectedVehicles, selectedRuns, runDataCache, liveComposites]);

    const trimmedRuns = useMemo(() => {
        if (!measuresFromStart) return [];
        const out = [];
        for (const vehicle of selectedVehicles) {
            for (const run of vehicle.runs || []) {
                if (!selectedRuns.includes(run.id)) continue;
                if (run.id in liveComposites) continue;   // built from the start, said below
                const aligned = alignSeries(runDataCache[run.id], raceThreshold);
                if (aligned?.rampTrimmed > 0) out.push({ name: run.name, n: aligned.rampTrimmed });
            }
        }
        return out;
    }, [measuresFromStart, raceThreshold, selectedVehicles, selectedRuns, runDataCache, liveComposites]);

    const excludedRuns = useMemo(() => {
        if (!measuresFromStart) return [];
        const out = [];
        for (const vehicle of selectedVehicles) {
            for (const run of vehicle.runs || []) {
                if (!selectedRuns.includes(run.id)) continue;
                if (run.id in liveComposites) continue;   // built from the start, said below
                const reason = alignmentExclusion(runDataCache[run.id], raceThreshold);
                if (reason) out.push({ name: run.name, reason });
            }
        }
        return out;
    }, [measuresFromStart, raceThreshold, selectedVehicles, selectedRuns, runDataCache, liveComposites]);

    /**
     * Returns null if the run can be drawn from the start SoC, or a short reason
     * string if it must be left out.  Only meaningful when measuresFromStart.
     */
    const getRaceExclusionReason = (runId) => {
        if (!measuresFromStart) return null;
        return alignmentExclusion(runDataCache[runId], raceThreshold);
    };

    /**
     * Returns the time offset (minutes) subtracted from a participating run,
     * or null if the run is excluded / data not yet loaded.
     * An offset of 0 means the data started right at the threshold — nothing trimmed.
     */
    const getRaceOffset = (runId) => {
        if (!raceActive) return null;
        return alignmentOffset(runDataCache[runId], raceThreshold);
    };

    /**
     * Augment each data point with cumulative delta fields computed from the
     * first valid reading in the array.  Must be called AFTER any race-mode
     * slice so that deltas start at 0 at the session / race anchor.
     * vehicleRange (EPA rated miles) is used to compute on-the-fly EPA range fields.
     */
    const augmentDeltas = (data, vehicleRange) => {
        const baseSoc      = data.find(p => p.soc   != null)?.soc   ?? null;
        // A start projected below a test's data has a SoC and no range
        // (socAlignment.backProject). Its range is read back along the test's
        // own miles per % — otherwise "added" would start at the first logged
        // range, at a higher SoC than the start the chart claims.
        const firstRange   = data.find(p => p.range != null);
        const baseRange    = firstRange == null ? null
            : firstRange.soc != null && baseSoc != null && firstRange.soc > 0 && firstRange.soc !== baseSoc
                ? firstRange.range * baseSoc / firstRange.soc
                : firstRange.range;
        const baseEpaRange = baseSoc != null && vehicleRange
            ? Math.round((baseSoc / 100) * vehicleRange * 10) / 10
            : null;
        return data.map(p => {
            const epaRange = p.soc != null && vehicleRange
                ? Math.round((p.soc / 100) * vehicleRange * 10) / 10
                : null;
            return {
                ...p,
                deltaRange: baseRange != null && p.range != null
                    ? Math.round((p.range - baseRange) * 10) / 10
                    : null,
                deltaSoc: baseSoc != null && p.soc != null
                    ? Math.round((p.soc - baseSoc) * 10) / 10
                    : null,
                rangeEpa: epaRange,
                deltaRangeEpa: baseEpaRange != null && epaRange != null
                    ? Math.round((epaRange - baseEpaRange) * 10) / 10
                    : null,
            };
        });
    };

    // ── Chart rendering ───────────────────────────────────────────────────────

    useEffect(() => {
        if (!chartRef.current) return;

        const ctx = chartRef.current.getContext('2d');
        applyChartDefaults(Chart);

        if (chartInstance.current) {
            chartInstance.current.destroy();
        }

        const allSelectedRuns = [];
        selectedVehicles.forEach(vehicle => {
            if (vehicle.runs) {
                vehicle.runs.forEach(run => {
                    if (selectedRuns.includes(run.id)) {
                        allSelectedRuns.push({
                            ...run,
                            vehicle,
                            vehicleName: vehicleLabel(vehicle),
                            vehicleBattery: vehicle.socWindowKwh ?? null,
                            vehicleRange: vehicle.epaRangeMi ?? null,
                        });
                    }
                });
            }
        });

        // Name each line by what tells it apart from the others plotted. This is
        // the surface with the least context of any chart here — the legend is
        // the only thing identifying a curve — so no atoms are declared supplied.
        const seriesLabels = buildSeriesLabels(
            allSelectedRuns.map(r => ({ key: r.id, vehicle: r.vehicle, run: r })),
            { atoms: RUN_ATOMS },
        );
        const runLabel = (run) => {
            const l = seriesLabels.get(run.id);
            if (!l) return run.vehicleName;
            return chartConfig.verboseLabels ? l.full : l.short;
        };

        // The axes actually plotted — race mode replaces X with time.
        const plottedAxes = [raceActive ? null : chartConfig.xAxis, chartConfig.yAxis, chartConfig.y2Axis].filter(Boolean);
        const axisFigures = new Set(plottedAxes.flatMap(a =>
            (rangeBasis === 'tested' && (a === 'rangeRate' || a === 'rangeRateHr')) ? ['capacity'] : (AXIS_FIGURES[a] ?? [])));
        // The rate axes rest on the range basis: EPA's range, or the tested one.
        const testedRates = rangeBasis === 'tested' && plottedAxes.some(a => a === 'rangeRate' || a === 'rangeRateHr');
        const plotsTestedRange = testedRates || plottedAxes.some(a => a === 'range' || a === 'deltaRange');

        const spreadEstimates = {};   // composite id → full-context band width, filled below
        const datasets = allSelectedRuns.flatMap((run) => {
            // A composite measured from the start SoC, when the chart measures
            // from one; null means too few of its tests reach it (said below).
            const live = run.composite ? liveComposites[run.id] : undefined;
            if (live === null) return [];
            const rawData = live?.points ?? runDataCache[run.id] ?? run.data ?? [];
            const { vehicleBattery, vehicleRange } = run;
            // A tested-range axis priced from the EPA option rests on the EPA
            // range too, the same as the EPA axes do.
            const pricedByEpa = plotsTestedRange && isEpaPartnerId(rangePartnersOfCharging(pairings, run.id)[0]);
            const sources = figureSources(run.vehicle, {
                capacity: axisFigures.has('capacity'),
                range:    axisFigures.has('range') || pricedByEpa,
            }, units);
            // One multiplier for this run's range axes, so the dropdown takes
            // effect without refetching. Declared before getX and the point
            // mapping that read it.
            const rangeK = rangeFactorFor(run.id);
            // The full-pack range the rate axes multiply by: the vehicle's EPA
            // range, or the one its resolved range test gives (miles per % ×
            // 100, corrected like the range axis). Null when no test gave one.
            const rateRange = rangeBasis === 'epa'
                ? vehicleRange
                : (() => {
                    const mps = rangeSourceFor(run.id, run)?.miPerSoc;
                    return mps != null ? mps * 100 * rangeK : null;
                })();
            const color = colorMap[run.id] || DEFAULT_RUN_COLOR;

            // 1. Cut at the start SoC (slice from anchor; exclude if ineligible)
            let workingData = rawData;
            let timeOffset  = 0;
            // A live composite already starts at the threshold, at minute zero.
            if (measuresFromStart && !live) {
                // Interpolates the threshold crossing rather than snapping to
                // the next sample, so every curve is at the same SoC at t = 0
                // even when a run is coarsely sampled — see alignSeries.
                const aligned = alignSeries(rawData, raceThreshold);
                if (!aligned) return [];
                timeOffset  = aligned.offset;
                workingData = aligned.points;
            }

            // 2. Augment with cumulative delta fields (start at 0 from first point)
            workingData = augmentDeltas(workingData, vehicleRange);

            // 3. X value mapper
            const getX = raceActive
                ? (d) => (d.time != null ? Math.round((d.time - timeOffset) * 10) / 10 : null)
                : (d) => convertAxisValue(scaleRange(getFieldValue(d, chartConfig.xAxis, vehicleBattery, rateRange), chartConfig.xAxis, rangeK), chartConfig.xAxis);

            // The playback clock: minutes from the start SoC (utils/chartPlayback),
            // negative before it. Cut at the start, that is the cut's own offset;
            // otherwise the same interpolated crossing, the curve left whole. A
            // test that never reaches the start runs from its own first minute.
            const clockZero = measuresFromStart ? timeOffset
                : (alignSeries(rawData, raceThreshold)?.offset ?? rawData.find(p => p.time != null)?.time ?? 0);
            const clockOf = (d) => (d.time != null ? d.time - clockZero : null);
            // What Stop at reads, whatever the X axis is: SoC (s) and range (g).
            const stopRangeKey = axisForBasis('range', rangeBasis);
            const stopFields = (d) => ({
                s: d.soc ?? null,
                g: convertAxisValue(scaleRange(getFieldValue(d, stopRangeKey, vehicleBattery, rateRange), stopRangeKey, rangeK), stopRangeKey),
            });

            // 4. Y1 dataset
            const getY = (d) => convertAxisValue(scaleRange(getFieldValue(d, chartConfig.yAxis, vehicleBattery, rateRange), chartConfig.yAxis, rangeK), chartConfig.yAxis);
            const composite = run.composite;
            const y1Points = workingData
                // A composite's points carry how many tests stand behind them and
                // its test spread. An interpolated race-mode start reads n from
                // its neighbors; a projected one has none and counts as thin.
                .map(d => composite
                    ? { x: getX(d), y: getY(d), t: clockOf(d), ...stopFields(d), n: d.n ?? 1, hi: d.spreadHi, lo: d.spreadLo }
                    : { x: getX(d), y: getY(d), t: clockOf(d), ...stopFields(d) })
                .filter(p => p.x != null && p.y != null);
            if (y1Points.length === 0) return [];

            const showPts = chartConfig.showPoints || false;

            // The test spread, shaded from one standard deviation below the
            // mean up to the best test (compositeCurve.testSpread). A point with
            // no spread — a single test — is a null y, which BREAKS the fill
            // there rather than bridging a dashed stretch with shading that
            // claims an agreement nobody measured. The low edge comes first:
            // the high one fills down to the dataset just before it.
            const spread = [];
            if (composite && spreadShown && spreadAvailable) {
                let edge;
                if (spreadOnAdded) {
                    // Built here from the tests the live composite used, each
                    // cut at its start with the clock zeroed there and drawn
                    // through the same getX/getY (compositeCurve.spreadAlong).
                    // No live build yet, no band.
                    const members = compositeMembers[membersKey(run)] ?? [];
                    const seriesFrom = (tests, start) => tests.map(({ points }) => {
                        const aligned = alignSeries(points, start);
                        const cut = aligned
                            ? aligned.points.map(p => ({ ...p, time: p.time != null ? p.time - aligned.offset : null }))
                            : points.filter(p => p.soc != null && p.soc >= start).map(p => ({ ...p, time: null }));
                        return augmentDeltas(cut, vehicleRange).map(d => ({ x: getX(d), y: getY(d) }));
                    });
                    const xs = y1Points.map(p => p.x);
                    const used = new Set((live?.tests ?? []).map(t => String(t.runId)));
                    const band = live ? spreadAlong(seriesFrom(members.filter(m => used.has(String(m.run.id))), live.start), xs) : [];
                    // The spread is read at the curve's own x's, so it takes their clock.
                    edge = (key) => band.map((b, i) => ({ x: b.x, y: key === 'spreadLo' ? b.lo : b.hi,
                        t: y1Points[i]?.x === b.x ? y1Points[i].t : null }));

                    // When the start leaves tests out, the band rests on the
                    // few that remain — two near-identical tests draw a hairline
                    // and look surer than the car is. So estimate the
                    // variability from the full context: every test, measured
                    // from the start where all of them count (fullStart), as
                    // the typical (median) width of that band. Said in the
                    // note, never drawn: it was measured from another start.
                    if (live?.left.length && live.fullStart != null) {
                        const widths = spreadAlong(seriesFrom(members, live.fullStart), xs)
                            .filter(b => b.hi != null).map(b => b.hi - b.lo).sort((a, b) => a - b);
                        if (widths.length) {
                            spreadEstimates[run.id] = Math.round(widths[widths.length >> 1] * 10) / 10;
                        }
                    }
                } else {
                    edge = (key) => workingData
                        .map(d => ({ x: getX(d), y: d[key] != null ? getY({ ...d, chargeRate: d[key] }) : null, t: clockOf(d), ...stopFields(d) }))
                        .filter(p => p.x != null);
                }
                const lo = edge('spreadLo');
                if (lo.some(p => p.y != null)) {
                    const edgeStyle = { borderWidth: 0, pointRadius: 0, pointHoverRadius: 0, showLine: true,
                        tension: 0.2, spanGaps: false, yAxisID: 'y', spreadOf: run.id };
                    spread.push({ ...edgeStyle, label: 'spread-lo', data: lo, fill: false });
                    spread.push({ ...edgeStyle, label: 'spread-hi', data: edge('spreadHi'),
                        fill: '-1', backgroundColor: withAlpha(color, 0.18) });
                }
            }
            // A composite is never solid — solid is a measured test. Dashed
            // where it rests on THIN_SUPPORT tests or more, dotted on its weak
            // tails where fewer cover it.
            const thin = (ctx) => (ctx.p0.raw.n < THIN_SUPPORT || ctx.p1.raw.n < THIN_SUPPORT) ? [2, 4] : [10, 5];

            const result = [...spread, {
                // The legend is the only thing identifying a curve, and it is
                // what a PNG export keeps — so the source goes in it, not only
                // in the tooltip.
                // A live composite resting on fewer tests than it has says so
                // here too: the note below is not in a PNG export.
                label:            [
                    runLabel(run),
                    ...sources.map(s => s.short),
                    ...(live && live.tests.length < live.of ? [`${live.tests.length} of ${live.of} tests`] : []),
                ].join(' · '),
                figureSources:    sources,
                // Read by the readout (#455): the short name, and the run's
                // right-axis twin folded into the same row.
                readoutLabel:     runLabel(run),
                readoutGroup:     String(run.id),
                data:             y1Points,
                backgroundColor:  color,
                borderColor:      color,
                pointRadius:      showPts ? 3 : 0,
                pointHoverRadius: showPts ? 5 : 0,
                showLine:         chartConfig.showLine ?? true,
                tension:          0.1,
                yAxisID:          'y',
                runMeta:          run,
                // A composite: the same stroke width as a test, drawn over the
                // tests it stands for, dashed — dotted where one test covers it.
                // Always a line — a composite has no samples to mark as points.
                ...(composite ? {
                    pointRadius:      0,
                    pointHoverRadius: 4,
                    showLine:         true,
                    order:            -1,
                    segment:          { borderDash: thin },
                } : {}),
            }];

            // 5. Y2 dataset (hidden from legend; dashed line + triangle points)
            if (chartConfig.y2Axis) {
                const y2Points = workingData
                    .map(d => ({ x: getX(d), y: convertAxisValue(scaleRange(getFieldValue(d, chartConfig.y2Axis, vehicleBattery, rateRange), chartConfig.y2Axis, rangeK), chartConfig.y2Axis), t: clockOf(d), ...stopFields(d) }))
                    .filter(p => p.x != null && p.y != null);
                if (y2Points.length > 0) {
                    result.push({
                        label:            `${runLabel(run)} (right)`,
                        data:             y2Points,
                        backgroundColor:  color,
                        borderColor:      color,
                        pointRadius:      showPts ? 4 : 0,
                        pointHoverRadius: showPts ? 6 : 0,
                        pointStyle:       'triangle',
                        showLine:         chartConfig.showLine ?? true,
                        borderDash:       chartConfig.showLine ? [6, 3] : undefined,
                        tension:          0.1,
                        yAxisID:          'y2',
                        figureSources:    sources,
                        readoutGroup:     String(run.id),
                    });
                }
            }

            return result;
        });
        // Only when it changed, so the note re-renders without looping.
        setSpreadEstimates(prev => (JSON.stringify(prev) === JSON.stringify(spreadEstimates) ? prev : spreadEstimates));

        // Axis labels
        const xLabel  = raceActive
            ? `Time from ${raceThreshold}% SoC (min)`
            : (axisOptions.find(a => a.value === chartConfig.xAxis)?.label  || chartConfig.xAxis);
        const yLabel  = axisOptions.find(a => a.value === chartConfig.yAxis)?.label  || chartConfig.yAxis;
        const y2Label = chartConfig.y2Axis
            ? (axisOptions.find(a => a.value === chartConfig.y2Axis)?.label || chartConfig.y2Axis)
            : '';

        // From the stylesheet, not retyped here — see utils/chartTheme.
        const { tick: tickColor, grid: gridColor, legend: legendColor } = chartTheme();

        // What the readout says of a row: the value (the second axis' alongside
        // it), a flag where a composite rests on few tests, and — on the nearest
        // row only — the conditions and where the data came from.
        const testById = new Map(vehicles.flatMap(v => (v.runs ?? []).map(r => [String(r.id), r])));
        const sourcesOf = (run) => {
            if (!run) return [];
            const tests = run.composite
                ? (run.composite.tests ?? []).map(t => testById.get(String(t.runId))).filter(Boolean)
                : [run];
            // One entry per distinct link; a test with a source name but no
            // link is named only if no other test already names that source.
            const seen = new Set();
            const linked = new Set(tests.filter(t => t.source_url).map(t => t.source));
            return tests
                .filter(t => t.source_url || (t.source && !linked.has(t.source)))
                .filter(t => { const k = `${t.source}|${t.source_url}`; return seen.has(k) ? false : (seen.add(k), true); })
                .map(t => ({ label: t.source || 'Test source', run: t }));
        };
        const readoutConfig = {
            title: (x) => `${nameOf(xLabel)}: ${withUnit(readoutNumber(x), unitOf(xLabel))}`,
            subtitle: [yLabel, y2Label].filter(Boolean).join(' · '),
            describe(row, { nearest }) {
                const ds = datasets[row.datasetIndex];
                const run = ds.runMeta;
                const comp = run?.composite;
                const raw = ds.data[row.dataIndex];
                const lines = [];
                if (nearest) {
                    if (comp) {
                        const n = raw?.n;
                        lines.push(`From ${n} test${n === 1 ? '' : 's'} at this point`);
                        // Best test, the mean (the curve itself), and one SD of
                        // spread: the band's own lo is mean − SD.
                        if (raw?.hi != null) lines.push(`Best ${Math.round(raw.hi)} - Avg ${Math.round(raw.y)} - Spread ${Math.round(raw.y - raw.lo)}`);
                        lines.push(compositeConditions(comp, units));
                    } else {
                        lines.push(...runTooltipLines(run, (ds.figureSources ?? []).map(src => src.line), units, { source: false }));
                    }
                }
                return {
                    name: ds.readoutLabel,
                    value: withUnit(readoutNumber(row.y), unitOf(yLabel)),
                    companion: row.companions[0] ? withUnit(readoutNumber(row.companions[0].y), unitOf(y2Label)) : null,
                    flag: comp && raw?.n < THIN_SUPPORT ? `Rests on ${raw.n} test${raw.n === 1 ? '' : 's'} here` : null,
                    detail: lines.filter(Boolean),
                    sources: nearest ? sourcesOf(run) : null,
                };
            },
        };

        chartInstance.current = new Chart(ctx, {
            type: 'scatter',
            data: { datasets },
            plugins: [playback.plugins.open, readout.plugin(readoutConfig), zoomStatePlugin, playback.plugins.close],
            options: {
                animation: false,
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    // The frame draws the title now, in the DOM, and the export
                    // draws it onto the PNG. Leaving it on here too would print it twice.
                    title: { display: false },
                    legend: {
                        position: 'top',
                        labels: {
                            color: legendColor,
                            // Y2 datasets share color+style with their Y1 pair — hide
                            // duplicates; a test spread is explained in the notes.
                            filter: (item, data) => data.datasets[item.datasetIndex].yAxisID !== 'y2'
                                && !data.datasets[item.datasetIndex].spreadOf,
                        },
                    },
                    // Off: the readout (#455) answers a hover for every series at
                    // once, in the DOM, where its source links can be clicked.
                    tooltip: { enabled: false },
                    zoom: {
                        zoom: {
                            drag: { enabled: true, threshold: CLICK_SLOP, backgroundColor: 'rgba(59,130,246,0.08)', borderColor: '#3b82f6', borderWidth: 1 },
                            mode: 'xy',
                            ...zoomOptions,
                        },
                    },
                },
                scales: {
                    x: {
                        title: { display: true, text: xLabel, color: legendColor },
                        ticks: { color: tickColor },
                        grid:  { color: gridColor },
                        ...(limits.xMin != null ? { min: limits.xMin } : {}),
                        ...(limits.xMax != null ? { max: limits.xMax } : {}),
                    },
                    y: {
                        title: { display: true, text: yLabel, color: legendColor },
                        ticks: { color: tickColor },
                        grid:  { color: gridColor },
                        ...(limits.yMin != null ? { min: limits.yMin } : {}),
                        ...(limits.yMax != null ? { max: limits.yMax } : {}),
                    },
                    ...(chartConfig.y2Axis ? {
                        y2: {
                            type:     'linear',
                            display:  true,
                            position: 'right',
                            title:    { display: true, text: y2Label, color: legendColor },
                            ticks:    { color: tickColor },
                            grid:     { drawOnChartArea: false, color: gridColor },
                            ...(limits.y2Min != null ? { min: limits.y2Min } : {}),
                            ...(limits.y2Max != null ? { max: limits.y2Max } : {}),
                        },
                    } : {}),
                }
            }
        });

        return () => {
            if (chartInstance.current) {
                chartInstance.current.destroy();
            }
        };
    }, [chartConfig, limits, selectedVehicles, runDataCache, units, isDark, colorMap, liveComposites, compositeMembers, measuresFromStart]);

    // ── The frame's caption ──────────────────────────────────────────────────
    // Computed here rather than inside the chart effect, because the frame is
    // DOM. The title used to be drawn by Chart.js INSIDE the canvas, which is
    // exactly backwards: the export carried it and the page did not.
    const plotTitle = useMemo(() => {
        const y = axisOptions.find(a => a.value === chartConfig.yAxis)?.label || chartConfig.yAxis;
        const x = axisOptions.find(a => a.value === chartConfig.xAxis)?.label || chartConfig.xAxis;
        if (raceActive) return `${stripUnits(y)} from ${raceThreshold}% SoC`;
        return `${stripUnits(y)} vs ${stripUnits(x)}`
            // Set off by a dot: run on, "from" read as part of the X name.
            + (measuresFromStart ? ` · from ${raceThreshold}% SoC` : '');
    }, [chartConfig.xAxis, chartConfig.yAxis, raceActive, measuresFromStart, raceThreshold, axisOptions]);

    // Everything a reader needs to know what the plot was drawn under. It lives
    // in the frame, so it lives in the export — which is the whole argument for
    // the frame. A chart pasted into a thread has to answer "on what, corrected
    // how, in which units" without anyone typing a caption. The run and vehicle
    // counts lead only under Full Labels (see utils/plotCaption.js).
    // The playback clock in the title: from the start, how long in.
    // The title already says "from N% SoC" when the curves are cut there.
    // Once every series has its stop marker (the square) — each at Stop at, or
    // at its own end if it never gets there — the title says what it timed,
    // "from 8% SoC to 80% SoC", with no time: each square carries its own.
    const stampText = (now, st) => {
        if (now < 0) return `${formatElapsed(-now)} before ${raceThreshold}% SoC`;
        const stopAt = st?.extent?.placed;
        const reached = st?.stopKey !== 'x' && st?.stopX != null && stopAt != null && now >= stopAt;
        if (reached) {
            const to = st.stopKey === 's' ? `${st.stopX}% SoC` : `${st.stopX} ${distanceLabel(units)} range`;
            return `${measuresFromStart ? '' : `from ${raceThreshold}% SoC `}to ${to}`;
        }
        return `${measuresFromStart ? '' : `from ${raceThreshold}% SoC `}after ${formatElapsed(now)}`;
    };

    const plotSubtitle = useMemo(() => {
        const runs = colorableRuns.filter(r => !isCompositeRun(r)).length;
        const vehicles = selectedVehicles.filter(
            v => (v.runs || []).some(r => selectedRuns.includes(r.id))).length;
        const parts = countParts(chartConfig.verboseLabels, [[runs, 'run'], [vehicles, 'vehicle']]);
        if (raceActive) parts.push(`race mode from ${raceThreshold}% SoC`);
        const curves = selectedComposites.length;
        if (curves) parts.push(...countParts(chartConfig.verboseLabels, [[curves, 'composite curve']]));
        parts.push(correctionCaption(chartConfig.correctionMode, chartConfig.correctionTarget, units));
        parts.push(units === 'metric' ? 'metric' : 'imperial');
        return parts.join(' · ');
    }, [colorableRuns, selectedRuns, selectedVehicles, raceActive, raceThreshold, chartConfig.verboseLabels, chartConfig.correctionMode, chartConfig.correctionTarget, units, selectedComposites]);

    // ── Source line: who the plotted runs, and any EPA figure, came from ─────
    const sourceRuns = colorableRuns;
    const fleetRuns = useMemo(() => selectedVehicles.flatMap(v => v.runs || []), [selectedVehicles]);
    const sourceEpa = useMemo(() => {
        const axes = [raceActive ? null : chartConfig.xAxis, chartConfig.yAxis, chartConfig.y2Axis].filter(Boolean);
        const figures = new Set(axes.flatMap(a =>
            (rangeBasis === 'tested' && (a === 'rangeRate' || a === 'rangeRateHr')) ? ['capacity'] : (AXIS_FIGURES[a] ?? [])));
        const testedRange = axes.some(a => a === 'range' || a === 'deltaRange'
            || (rangeBasis === 'tested' && (a === 'rangeRate' || a === 'rangeRateHr')))
            && sourceRuns.some(r => isEpaPartnerId(rangePartnersOfCharging(pairings, r.id)[0]));
        return epaCredits(selectedVehicles, { capacity: figures.has('capacity'), range: figures.has('range') || testedRange });
    }, [raceActive, rangeBasis, chartConfig.xAxis, chartConfig.yAxis, chartConfig.y2Axis, sourceRuns, selectedVehicles, pairings]);
    const sourceLine = useSourceLine({ runs: sourceRuns, allRuns: fleetRuns, epa: sourceEpa });

    // ── PNG export ───────────────────────────────────────────────────────────
    const { copyPng, copyPngBeside, copiedBeside, copied: imageCopied, preview, dismissPreview } =
        useChartPng(chartInstance, { title: plotTitle, subtitle: plotSubtitle, sources: sourceLine.text,
            stamp: () => playbackStampText(playback, stampText),
            signature: `${selectedRuns.join(',')}|${selectedComposites.length}` });

    // ── Render ────────────────────────────────────────────────────────────────

    if (chartMode === 'range') {
        return (
            <RangeChartView
                selectedVehicles={selectedVehicles}
                selectedRuns={selectedRuns}
                toggleRun={toggleRun}
                setChartConfig={setChartConfig}
                presentationMode={presentationMode}
                chartType={chartConfig.rangeChartType}
                effUnit={chartConfig.effUnit}
                palette={chartConfig.seriesPalette ?? DEFAULT_SERIES_PALETTE}
                // Without this the Range sub-tab could never return to Hand-set:
                // selecting it wrote chartConfig.handSet, the prop defaulted to
                // false on the way back down, and the field snapped to the
                // palette. RangeChartView is rendered from HERE rather than from
                // App, so it misses anything App hands the other charts.
                handSet={chartConfig.handSet ?? false}
                colorPicks={chartConfig.colorPicks}
                showPoints={chartConfig.rangePoints ?? true}
                verboseLabels={chartConfig.verboseLabels ?? false}
                correctionMode={chartConfig.correctionMode ?? DEFAULT_READER_MODE}
                correctionTarget={chartConfig.correctionTarget}
                testSpread={chartConfig.testSpread ?? true}
            />
        );
    }

    return (
        <div className="chart-layout">
            {/* ── Left rail: pick here, read on the right ──
              * These controls used to sit in a card ABOVE the plot, so they
              * scrolled away exactly when you were reading the thing they
              * control. The rail sticks; the plot column scrolls past it. */}
            {!presentationMode && <aside className="chart-rail">
                                {/* The axis presets used to sit here. They were the first thing
                    in the rail and the least explicable — five buttons whose
                    labels ("Rate + SoC vs Time") only mean something once you
                    already know what the axes do. Removed rather than
                    restyled; the functionality wants a home where it can be
                    explained, not a quieter version of the same puzzle. */}

                {/* ── AXES ── */}
                {/* A band that closes, because the picker is a list rather than
                    three dropdowns and costs a few hundred pixels of the sidebar.
                    Its note says what is plotted, open or closed. */}
                <div className="chart-rail-group">
                    <SectionBand
                        open={axesOpen}
                        onToggle={setAxesOpen}
                        label="Axes"
                        note={[chartConfig.xAxis, chartConfig.yAxis, chartConfig.y2Axis]
                            .filter(Boolean)
                            .map(k => stripUnits(axisOptions.find(o => o.value === k)?.label ?? k))
                            .join(' · ')}
                    />
                    {axesOpen && (
                        <AxisPicker
                            options={axisOptions}
                            axes={{ x: chartConfig.xAxis, y: chartConfig.yAxis, y2: chartConfig.y2Axis ?? null }}
                            onChange={({ x, y, y2 }) => setChartConfig({ ...chartConfig, xAxis: x, yAxis: y, y2Axis: y2 })}
                            basis={rangeBasis}
                            // A range axis already picked follows the basis.
                            onBasis={(b) => setChartConfig({
                                ...chartConfig, rangeBasis: b,
                                xAxis: axisForBasis(chartConfig.xAxis, b),
                                yAxis: axisForBasis(chartConfig.yAxis, b),
                                y2Axis: axisForBasis(chartConfig.y2Axis, b),
                            })}
                        />
                    )}
                </div>

                {/* Alignment is a property of the time axis, so it belongs with
                    the axis selectors rather than in a panel below the chart
                    that had to be found and switched on. It sits under them and
                    indented: it modifies X, it is not a fourth axis. An "… Added"
                    axis always measures from the start, so it shows the start
                    alone — no switch, as there is nothing to turn off. */}
                {(isTimeAxis || plotsAdded) && (
                    <div className={`race-mode${measuresFromStart ? ' is-on' : ''}`}>
                        {isTimeAxis ? (
                            <label className="race-mode-switch" title="Shift every run so the chosen SoC lands at t = 0, making the curves comparable. Off, each run starts at its own zero.">
                                <input
                                    type="checkbox"
                                    checked={!chartConfig.alignRaw}
                                    onChange={e => setChartConfig({ ...chartConfig, alignRaw: !e.target.checked })}
                                />
                                <span className="race-mode-track" aria-hidden="true" />
                                <span className="race-mode-label">Race mode</span>
                            </label>
                        ) : (
                            <span className="race-mode-label">Added from</span>
                        )}
                        <span className="race-mode-start">
                            {startField}
                            <span className="race-mode-unit">% start</span>
                        </span>
                    </div>
                )}

                {/* ── DISPLAY ──
                  * Every checkbox in one region. Lines and Points lived here;
                  * Auto color and Full labels were passed into the run
                  * selector's header and Correct sat beside them — three
                  * controls of the same kind in two different places, split by
                  * where they happened to be built rather than by what they
                  * do. Colors has since moved INTO the run selector, beside
                  * the swatches it governs (its colorControl). */}
                <SidebarDisplaySection title="Display and corrections" active={(chartConfig.correctionMode ?? DEFAULT_READER_MODE) !== 'none'} summary={correctionSummary(chartConfig.correctionMode ?? DEFAULT_READER_MODE, chartConfig.correctionTarget, units)}>
                    <div className="display-grid">
                        <label className="toggle-label">
                            <input
                                type="checkbox"
                                checked={chartConfig.showLine ?? true}
                                onChange={e => {
                                    // Must keep at least one of line/points enabled
                                    if (!e.target.checked && !chartConfig.showPoints) return;
                                    setChartConfig({ ...chartConfig, showLine: e.target.checked });
                                }}
                                className="w-4 h-4"
                            />
                            <span className="text-sm">Lines</span>
                        </label>
                        <label className="toggle-label">
                            <input
                                type="checkbox"
                                checked={chartConfig.showPoints || false}
                                onChange={e => {
                                    // Must keep at least one of line/points enabled
                                    if (!e.target.checked && !chartConfig.showLine) return;
                                    setChartConfig({ ...chartConfig, showPoints: e.target.checked });
                                }}
                                className="w-4 h-4"
                            />
                            <span className="text-sm">Points</span>
                        </label>
                        <VerboseLabelToggle verbose={chartConfig.verboseLabels ?? false} setChartConfig={setChartConfig} />
                        {/* Composites are picked in the test list below, as tests
                            are; how they are drawn is a display choice. */}
                        {/* Only where a spread can be drawn: a checkbox that does
                            nothing reads as broken. */}
                        {selectedComposites.length > 0 && spreadAvailable && (
                            <label className="toggle-label" title={spreadOnAdded
                                ? "Shading around each composite, built from the tests it used as they are drawn here: from the best test down to one standard deviation below the mean. Rougher than the charge-rate spread — it counts stretches a charger held back — so it starts off."
                                : "Shading around each composite: from the best test at that SoC down to one standard deviation below the mean. None where the composite rests on a single test — one test has no spread."}>
                                <input
                                    type="checkbox"
                                    checked={spreadShown}
                                    onChange={e => setChartConfig(prev => ({ ...prev, [spreadOnAdded ? 'addedSpread' : 'compositeSpread']: e.target.checked }))}
                                    className="w-4 h-4"
                                />
                                <span className="text-sm">Test spread</span>
                            </label>
                        )}
                    </div>
                    <CorrectionControl mode={chartConfig.correctionMode ?? DEFAULT_READER_MODE} target={chartConfig.correctionTarget} setChartConfig={setChartConfig} />
                </SidebarDisplaySection>

                {/* ── Collapsible run selector ── */}
                <RunSelector
                    colorControl={<ColorSourceNote palette={chartConfig.seriesPalette ?? DEFAULT_SERIES_PALETTE} handSet={handSet} handSetCount={handSetCount} setChartConfig={setChartConfig} onClearHandSet={clearHandSet} />}
                    handSetColorOf={handSetColorOf}
                    chartPalette={chartConfig.seriesPalette ?? DEFAULT_SERIES_PALETTE}
                    onChartPaletteChange={id => setChartConfig(prev => ({ ...prev, seriesPalette: id }))}
                    vehicles={selectedVehicles}
                    selectedRunIds={selectedRuns}
                    onToggleRun={toggleRun}
                    onUpdateRunColor={handleColorChange}
                    colorSeries={seriesRowsOf(colorableRuns, selectedVehicles, isColorOverridden)}
                    onUpdateRunColors={setColorOverrides}
                    runFilter={isChargingRun}
                    colorMap={colorMap}
                    emptyMessage="No charging test records"
                    pairMode
                    singlePartner
                    pairings={pairings}
                    partnerLabel="Range:"
                    partnerRunsFor={vehicle => {
                        const epa = epaRangeOption(vehicle);
                        return epa ? [...filterRangeRuns(vehicle.runs), epa] : filterRangeRuns(vehicle.runs);
                    }}
                    partnerIdFor={run => rangePartnersOfCharging(pairings, run.id)[0] ?? null}
                    // A composite has no single source to credit — it is drawn
                    // from several tests — so its slot explains what it is made
                    // of instead, and its name is italic: it is not a test.
                    renderRunSource={run => isCompositeRun(run)
                        ? <InfoIcon className="run-source-info" title={run.name} text={compositeExplainer(run.composite, units)} />
                        : undefined}
                    isDerivedRun={isCompositeRun}
                    resolvePartner={(chargingRun, vehicle) =>
                        resolveRangeSource(chargingRun, { vehicle })}
                    onSetPartner={(chargingId, _old, newRangeId) =>
                        setPairings(prev => setChargingPartner(prev, chargingId, newRangeId))}
                    // Identity: which run is the default. It belongs beside the
                    // name, because it says which run this IS.
                    renderRunBadges={run => run.isDefault && (
                        <span className="badge-default" title="The vehicle's default charging test">
                            DEF
                        </span>
                    )}
                    // Conditions: what race-mode alignment did to this run.
                    renderRunMeta={run => {
                        // A composite's conditions live in its ⓘ, not on a second line.
                        if (isCompositeRun(run)) return null;
                        const exclusionReason = getRaceExclusionReason(run.id);
                        const offset = getRaceOffset(run.id);
                        const noTrim = offset !== null && offset === 0;
                        return (
                            <>
                                {exclusionReason && (
                                    <span className="badge-status is-warning" title={`Left out at the start SoC: ${exclusionReason}`}>
                                        ⚠ excluded
                                    </span>
                                )}
                                {!exclusionReason && offset !== null && (
                                    noTrim ? (
                                        <span className="badge-status is-danger" title="Data starts at or above the threshold — no time was trimmed">
                                            0 min
                                        </span>
                                    ) : (
                                        <span className="badge-status" title={`${offset} min of pre-threshold data trimmed`}>
                                            −{offset} min
                                        </span>
                                    )
                                )}
                            </>
                        );
                    }}
                />
            </aside>}

            <div className="chart-main">
            {/* Runs the alignment could not include, named on the chart itself.
                The selector carries a badge, but that only helps someone who
                opens the selector — and a screenshot shows neither. A chart
                silently missing a car is the failure worth designing against. */}
            {measuresFromStart && (excludedRuns.length > 0 || stretchedRuns.length > 0) && (
                <div className="roadtrip-warning mb-3">
                    {excludedRuns.map(({ name, reason }) => (
                        <p key={name}>⚠ {name}: not aligned — {reason}</p>
                    ))}
                    {stretchedRuns.map(({ name, gap }) => (
                        <p key={name}>
                            ⚠ {name}: estimated {gap}% of SoC below its own data to reach {raceThreshold}%
                        </p>
                    ))}
                    {excludedRuns.length > 0 && (
                        <p className="text-xs mt-1">
                            Lower the start to include them{raceActive ? ', or switch to raw test time' : ''}.
                        </p>
                    )}
                    {stretchedRuns.length > 0 && (
                        <p className="text-xs mt-1">
                            Raise the start to stay inside the measured data.
                        </p>
                    )}
                </div>
            )}

            {/* What measuring a composite from a start SoC changed (#408): a
                composite none of whose tests reach the start is not drawn (one
                is drawn from that test alone, dotted),
                and a test that begins above it is left out of the mean. Named
                for the same reason as the runs above — a screenshot shows
                neither the selector nor the ⓘ. */}
            {selectedComposites.some(({ run }) => liveComposites[run.id] === null) && (
                <div className="roadtrip-warning mb-3">
                    {selectedComposites.filter(({ run }) => liveComposites[run.id] === null).map(({ run }) => (
                        <p key={run.id}>
                            ⚠ {run.name}: none of its tests reach {raceThreshold}% — not drawn
                        </p>
                    ))}
                    <p className="text-xs mt-1">Lower the start to include it.</p>
                </div>
            )}
            {noClockComposites.length > 0 && (
                <div className="roadtrip-warning mb-3">
                    {noClockComposites.map(({ run, names, clockStart }) => (
                        <p key={run.id}>
                            ⚠ {run.name}: {names.join(', ')} {names.length === 1 ? 'has' : 'have'} no time data, so it cannot be drawn against time
                            {clockStart != null && clockStart > raceThreshold
                                ? ` — start at ${clockStart}% or higher to include a test that has`
                                : ' — plot it against SoC instead'}
                        </p>
                    ))}
                </div>
            )}
            {(() => {
                // "SoC Added (%)" → "%": the estimate is in the Y axis's unit.
                const yUnit = (axisOptions.find(o => o.value === chartConfig.yAxis)?.label ?? '').match(/\(([^)]*)\)\s*$/)?.[1] ?? '';
                const said = selectedComposites
                    .map(({ run }) => ({ run, live: liveComposites[run.id] }))
                    .filter(({ live }) => live && live.left.length > 0);
                if (!said.length) return null;
                return (
                    <p className="text-xs text-meta mb-2">
                        {said.map(({ run, live }) => {
                            const used = `${live.tests.length} of ${live.of} tests`;
                            const left = live.left.length
                                ? `; ${live.left.map(t => t.name).join(', ')} begin${live.left.length === 1 ? 's' : ''} above it and ${live.left.length === 1 ? 'is' : 'are'} left out`
                                : '';
                            // Where all of them count, and how far they spread
                            // there — the full context the start gave up.
                            const full = live.left.length && live.fullStart != null
                                ? ` · from ${live.fullStart}% all ${live.of} count`
                                  + (spreadShown && spreadEstimates[run.id] != null
                                      ? `, and their spread is typically ${spreadEstimates[run.id]}${yUnit === '%' ? '%' : ` ${yUnit}`} wide`
                                      : '')
                                : '';
                            return `${run.name} measured from ${live.start}% (${used})${left}${full}`;
                        }).join(' · ')}
                    </p>
                );
            })()}

            {/* Points held back from the plot, said plainly. A chart quietly
                missing its first samples is the same failure as one quietly
                missing a car. */}
            {measuresFromStart && trimmedRuns.length > 0 && (
                <p className="text-xs text-meta mb-2"
                   title="A session opens with the charger and the BMS negotiating power upward, below what the car can take. Those samples describe the plug rather than the car, and they only appear in runs whose logging started at plug-in — so comparing with them in place penalizes exactly those runs.">
                    Opening charge ramp excluded from{' '}
                    {trimmedRuns.map(t => `${t.name} (${t.n} point${t.n === 1 ? '' : 's'})`).join(', ')}
                    {' '}· switch to raw test time to see every sample
                </p>
            )}

            {/* ── The plot, inside the frame the export captures ── */}
            <PlotFrame
                title={plotTitle}
                subtitle={plotSubtitle}
                stamp={<PlaybackStamp playback={playback} text={stampText} />}
                sourceLine={sourceLine}
                preview={preview}
                onDismissPreview={dismissPreview}
                loading={loadingData}
                loadingMessage="Loading run data…"
                exportControls={!presentationMode && (
                    <>
                        <SeriesPaletteSelect palette={chartConfig.seriesPalette ?? DEFAULT_SERIES_PALETTE} handSet={handSet} handSetCount={handSetCount} setChartConfig={setChartConfig} />
                        <FeatureChartButton />
                        <CopyLinkButton />
                        <CopyPngButton readout={readout} onCopy={copyPng} onCopyBeside={copyPngBeside} copied={imageCopied} copiedBeside={copiedBeside} />
                    </>
                )}
            >
                <div className="chart-readout-host" style={{ height: presentationMode ? PRESENTED_HEIGHT : '500px' }}>
                    <canvas ref={chartRef}></canvas>
                    {readout.overlay}
                </div>
            </PlotFrame>

            {selectedRuns.length > 0 && (
                <PlaybackControl playback={playback} chartRef={chartInstance}
                    stopOptions={[
                        { key: 's', name: 'SoC', unit: '%', xAxis: 'soc', fallback: 80 },
                        { key: 'g', name: 'Range', unit: distanceLabel(units), xAxis: axisForBasis('range', rangeBasis), fallback: null },
                    ]}
                    xAxis={raceActive ? 'time' : chartConfig.xAxis}
                    // Only where the X axis is a level of charge: on Time, Race mode
                    // owns the start; on a rate or an Added axis there is none to set.
                    startField={!raceActive && (chartConfig.xAxis === 'soc' || chartConfig.xAxis === axisForBasis('range', rangeBasis)) ? <>
                        <span className="text-label">Playback from</span>
                        {startField}
                        <span className="race-mode-unit">% start</span>
                    </> : null}
                    minSpeed={10} maxSpeed={1000} defaultSpeed={200} />
            )}

            {!presentationMode && (
                <ZoomHint onReset={resetZoom} />
            )}

            {/* ── Controls below chart: scale inputs + line toggle + race mode — hidden in presentation mode ── */}
            {!presentationMode && <div className="card mb-6">

                <AxisScaleControls
                    xMin={limits.xMin}  xMax={limits.xMax}
                    yMin={limits.yMin}  yMax={limits.yMax}
                    y2Min={limits.y2Min} y2Max={limits.y2Max}
                    onChange={setLimit}
                    showY2={!!chartConfig.y2Axis}
                    zoomed={zoomed} onResetZoom={resetZoom}
                    card={false}
                />

                {/* What the alignment did, stated on the chart's own controls.
                    Previously this only appeared once race mode was switched
                    on; now that it is the default, saying nothing would leave a
                    shifted axis unexplained. */}
                {isTimeAxis && (
                    <p className={`mt-2 text-xs status-text ${raceActive ? 'is-info' : 'is-warning'}`}>
                        {raceActive
                            ? `Each run is shifted so its ${raceThreshold}% SoC point lands at t = 0`
                              + (chartConfig.raceThreshold == null && commonSoc != null
                                  ? ' — the lowest SoC every selected run reaches.'
                                  : '.')
                            : 'Raw logger time: each run starts at zero whatever SoC it began at, so the curves are not directly comparable.'}
                    </p>
                )}
                {!isTimeAxis && plotsAdded && (
                    <p className="mt-2 text-xs status-text is-info">
                        {`Added is measured from ${raceThreshold}% SoC on every curve`
                          + (chartConfig.raceThreshold == null && commonSoc != null
                              ? ' — the lowest SoC every selected run reaches.'
                              : '.')}
                    </p>
                )}
            </div>}

            {!presentationMode && selectedRuns.length === 0 && (
                <div className="text-center py-12 text-secondary">
                    <p className="text-lg">Select runs to display on the chart</p>
                </div>
            )}

            {!presentationMode && <ChartInfoBubble chartKey="charging" />}

            </div>{/* .chart-main */}
        </div>
    );
}
