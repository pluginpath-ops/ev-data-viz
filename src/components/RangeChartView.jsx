import { useEffect, useRef, useMemo } from 'react';
import SidebarDisplaySection from './SidebarDisplaySection';
import Chart from 'chart.js/auto';
import AxisScaleControls from './AxisScaleControls';
import { useAxisLimits } from '../hooks/useAxisLimits';
import RunSelector from './RunSelector';
import { runTooltipLines } from '../utils/tooltipHelpers';
import { useChartReadout } from '../hooks/useChartReadout';
import { readoutNumber, unitOf, nameOf, withUnit } from '../utils/readoutAtX';
import { whenNewRangeOfRun } from '../utils/testedRange';
import { fullPackRange } from '../utils/fullPackRange';
import { vehicleLabel } from '../utils/specHelpers';
import { buildSeriesLabels, buildVehicleLabels } from '../utils/seriesLabel';
import { correctRunDistance, correctionNote, correctionBreakdown, runConditions } from '../utils/conditionCorrection';
import { correctionCaption, correctionSummary, correctionBoxText, correctionTooltipLines } from '../utils/correctionSettings';
import { sessionFor } from '../utils/testSessions';
import CorrectionControl from './CorrectionControl';
import VerboseLabelToggle from './VerboseLabelToggle';
import TestSpreadToggle from './TestSpreadToggle';
import { spreadOf, drawTestSpread, testSpreadHoverPlugin, testPointLines, suppressBarTooltip, countedRangeTests, spreadSummary, rangeCoverageOk, spreadEfficiency } from '../utils/rangeTestSpread';
import SeriesPaletteSelect from './SeriesPaletteSelect';
import ColorSourceNote from './ColorSourceNote';
import { useAppContext } from '../context/AppContext';
import { useTheme } from '../hooks/useTheme';
import {
    convDistance, convSpeed, convTemp,
    distanceLabel, speedLabel, tempLabel,
    calcEff, effOptions, effLabel as getEffLabel,
    fmtSpeed, speedBasisNote, fmtTemp,
} from '../utils/unitConversions';
import { filterRangeRuns, isRangeRun } from '../utils/runUtils';
import { chartTheme, chartFonts, applyChartDefaults } from '../utils/chartTheme';
import { useStickyChartColors } from '../hooks/useStickyChartColors';
import { seriesRowsOf, DEFAULT_RUN_COLOR, DEFAULT_SERIES_PALETTE } from '../utils/colorUtils';
import ChartInfoBubble from './ChartInfoBubble';
import RangeMath from './calcTrace/RangeMath';
import PlotFrame from './charts/PlotFrame';
import { useChartPng } from '../hooks/useChartPng';
import { useSourceLine } from '../hooks/useSourceLine';
import SpeedBadge from './charts/SpeedBadge';
import { DEFAULT_RANGE_CHART_TYPE, DEFAULT_EFFICIENCY_UNIT } from '../utils/chartUrlState';
import { wrapCanvasText } from '../utils/wrapCanvasText';
import { countParts, legendWorthShowing } from '../utils/plotCaption';
import { PRESENTED_HEIGHT } from '../utils/presentedHeight';
import FeatureChartButton from './home/FeatureChartButton';
import CopyPngButton from './charts/CopyPngButton';
import CopyLinkButton from './charts/CopyLinkButton';
import { vehicleSetKey, colorPicksSetter } from '../utils/colorPicks';

// ── Chart type definitions ────────────────────────────────────────────────────
const CHART_TYPES = [
    { key: 'range-vehicle-bar',  label: 'Range by Vehicle',       kind: 'bar',  desc: 'Projected full range per run, grouped by vehicle' },
    { key: 'eff-vehicle-bar',    label: 'Efficiency by Vehicle',   kind: 'bar',  desc: 'Efficiency per run, grouped by vehicle' },
    { key: 'range-speed-line',   label: 'Range by Speed',          kind: 'line', desc: 'Projected range at each tested speed; one line per vehicle' },
    { key: 'eff-speed-line',     label: 'Efficiency by Speed',     kind: 'line', desc: 'Efficiency at each tested speed; one line per vehicle' },
    { key: 'range-temp-line',    label: 'Range by Temperature',    kind: 'line', desc: 'Projected range vs ambient temperature; one line per vehicle' },
    { key: 'eff-temp-line',      label: 'Efficiency by Temp',      kind: 'line', desc: 'Efficiency vs ambient temperature; one line per vehicle' },
];

// ── Range helper ──────────────────────────────────────────────────────────────
// Projected full-range (utils/fullPackRange): the test's SoC window where it
// logged one, else its own efficiency × the vehicle's capacity, else the raw
// distance. Called on a CORRECTED run, so the correction scales the result.
const calcRange = (run, vehicle = run?.vehicle) => {
    const range = fullPackRange(run, vehicle);
    return range ? Math.round(range.mi) : null;
};


// ── Data availability check ───────────────────────────────────────────────────
const hasDataForType = (run, type) => {
    if (type.includes('eff-')    && (!run.energy_kwh || !run.distance_miles)) return false;
    if (type.includes('range-')  && !run.distance_miles)                       return false;
    if (type.includes('-speed-') && run.speed_mph    == null)                  return false;
    if (type.includes('-temp-')  && run.temperature_f == null)                 return false;
    return true;
};

// ── Component ─────────────────────────────────────────────────────────────────
// `selectedRuns` and `toggleRun` both come from ChargingView, which owns this
// view's selection through the shared useRunSelection hook (#176). This file
// used to roll its own toggle against chartConfig — one more copy of the
// behavior, and the reason a run could be switched off here and come back.
export default function RangeChartView({ selectedVehicles, selectedRuns, toggleRun, setChartConfig, presentationMode = false, palette = DEFAULT_SERIES_PALETTE,
    chartType = DEFAULT_RANGE_CHART_TYPE, effUnit = DEFAULT_EFFICIENCY_UNIT,
    handSet = false, colorPicks = null, showPoints = true, verboseLabels = false, correctionMode = 'none', correctionTarget = undefined, testSpread = true }) {
    const { units, testSessions } = useAppContext();
    const { isDark } = useTheme();
    const chartRef      = useRef(null);
    const chartInstance = useRef(null);
    const readout       = useChartReadout();
    // The chart type and efficiency unit live in chartConfig (App), so a link
    // and the pop-out carry them; this view only asks for a change.
    const setChartType = rangeChartType => setChartConfig(prev => ({ ...prev, rangeChartType }));
    const setEffUnit   = unit => setChartConfig(prev => ({ ...prev, effUnit: unit }));

    // ── Axis limits — yMin defaults to 0, rest auto ──────────────────────────
    // In chartConfig (#478), so a chart link, a Home panel and the pop-out all
    // draw with the limits the sender set; this view used to keep them here.
    const { limits: { xMin, xMax, yMin, yMax }, setLimit, resetLimits } = useAxisLimits('range');
    // Its own, apart from Charging Curves' Points: on by default here, where a
    // bar or a sparse line reads better with its marks. In chartConfig
    // (`rangePoints`) so the link carries it.
    const setShowPoints = on => setChartConfig(prev => ({ ...prev, rangePoints: on }));

    // Reset all scale overrides (back to defaults) when switching chart types,
    // since axis semantics change between chart types.
    const handleChartTypeChange = (newType) => {
        setChartType(newType);
        resetLimits();
    };

    // ── Derived: all range runs across selected vehicles ──────────────────────
    // Correction is applied to distance_miles rather than to the outputs.
    // calcRange and calcEff both scale linearly with distance, so one
    // multiplication corrects range AND efficiency in every unit — including
    // Wh/mi, which inverts correctly because it is energy over distance.
    // Correcting the two outputs separately would let them drift apart.
    const vehicleNames = buildVehicleLabels(selectedVehicles);
    const vehicleNameOf = v => (verboseLabels ? vehicleNames.get(v.id)?.full : vehicleNames.get(v.id)?.short) ?? vehicleLabel(v);
    const corrected = (v, r) => {
        const session = sessionFor(testSessions, r);
        const { result, distanceMiles } = correctRunDistance(r, session, { mode: correctionMode, target: correctionTarget });
        const base = { ...r, vehicle: v, vehicleName: vehicleNameOf(v), vehicleId: v.id };
        if (result.factor === 1) return base;
        return {
            ...base,
            distance_miles: distanceMiles,
            // The distance as driven: the bar's "Tested" figure is drawn from it.
            _testedDistanceMiles: r.distance_miles,
            _correction: {
                ...result, note: correctionNote(result),
                // Each condition on its own, for the bar's Correction box.
                breakdown: correctionBreakdown(runConditions(r, session), { mode: correctionMode, target: correctionTarget }),
            },
        };
    };
    const allRangeRuns = selectedVehicles.flatMap(v => filterRangeRuns(v.runs).map(r => corrected(v, r)));
    // What the test spread is drawn from: the tests that COUNT — listed and
    // pooled, less the excluded (#394) — corrected exactly as the bars are.
    const spreadSource = new Map(selectedVehicles.map(v => [v.id, countedRangeTests(v).map(r => corrected(v, r))]));

    const selectedRangeRuns = allRangeRuns.filter(r =>
        selectedRuns.some(id => String(id) === String(r.id))
    );

    const plottableRuns = selectedRangeRuns.filter(r => hasDataForType(r, chartType));

    // Perceptual color resolution.  In auto mode every run gets an Okabe-Ito
    // slot (with hue-family bias toward the stored color); in manual mode only
    // default-blue runs are nudged.
    // Sticky in auto mode — see hooks/useStickyChartColors. Colors are added as
    // runs are selected and held until the vehicle set changes or Auto Color is
    // cycled, so the chart you were reading does not recolor under you.
    // Every range run of every selected vehicle, NOT just the plotted ones.
    // Feeding the filtered set meant unticking a run shrank the input, the
    // palette re-solved across what was left, and unrelated runs changed color
    // — the shuffling that stickiness was meant to end. A stable input cannot
    // shuffle, which is a stronger guarantee than remembering what it assigned.
    //
    // That stability is only step 3's (Okabe-Ito) concern, though — step 2's
    // vehicle-color shading has no such need and paid for the wider input
    // anyway: a two-run comparison got shaded across every test the vehicle
    // has ever recorded, landing both selected runs on distant, muted shades
    // with no clash to avoid. `plottedIds` narrows the shading to what is
    // actually selected while `allRangeRuns` still holds step 3 steady.
    const { colorMap, setColorOverride, setColorOverrides, isColorOverridden, handSetCount, handSetColorOf, clearHandSet } = useStickyChartColors(allRangeRuns, {
        handSet,
        onHandSet: on => setChartConfig(prev => ({ ...prev, handSet: on })),
        palette,
        resetKey: vehicleSetKey(selectedVehicles.map(v => v.id)),
        vehicles: selectedVehicles,
        plottedIds: selectedRangeRuns.map(r => r.id),
        chart: 'range',
        colorPicks,
        setColorPicks: colorPicksSetter(setChartConfig),
    });

    // Value-identity for the resolved colors — see the render effect's deps.
    const colorSignature = allRangeRuns.map(r => `${r.id}:${colorMap[r.id] ?? ''}`).join(',');


    // ── Build Chart.js datasets ───────────────────────────────────────────────
    const buildChart = () => {
        const typeInfo = CHART_TYPES.find(t => t.key === chartType);
        if (!typeInfo || plottableRuns.length === 0) return null;

        const isRange    = chartType.includes('range-');
        const isSpeed    = chartType.includes('-speed-');
        const effLabelStr = getEffLabel(effUnit, units);
        const getY       = isRange
            ? (run) => convDistance(calcRange(run, run.vehicle), units)
            : (run) => calcEff(run.distance_miles, run.energy_kwh, effUnit, units);
        const yLabel     = isRange ? `Range (${distanceLabel(units)})` : `Efficiency (${effLabelStr})`;

        // ── Bar: flat single dataset — one bar per run, vehicle grouping via plugin ─
        if (typeInfo.kind === 'bar') {
            const yUnit  = isRange ? distanceLabel(units) : effLabelStr;
            // Grouped by vehicle with the name drawn under the axis, so the bar
            // labels declare the vehicle atoms supplied and name only the test.
            const barLabels = buildSeriesLabels(
                plottableRuns.map(r => ({ key: r.id, vehicle: r.vehicle, rangeRun: r })),
                { supplied: ['year', 'make', 'model', 'trim'] },
            );
            const nameFor = r => {
                const l = barLabels.get(r.id);
                if (!l) return r.name;
                return verboseLabels ? l.fullBeside : l.short;
            };
            const labels = plottableRuns.map(nameFor);

            // The test spread (utils/rangeTestSpread): every range test of the
            // vehicle that counts, selected or not, unlisted or not, on the same
            // basis as the bars — already corrected (spreadSource). A
            // range figure only from a test that saw the pack, or one a curator
            // overrode the quality checks on (rangeCoverageOk): the bar's own
            // fallback to raw distance would put a 23-mile speed-sweep segment
            // at the bottom of the spread.
            const spreadByVehicle = new Map();
            if (testSpread) {
                for (const v of selectedVehicles) {
                    const tests = spreadSource.get(v.id);
                    spreadByVehicle.set(v.id, spreadOf(isRange
                        ? tests.filter(r => hasDataForType(r, chartType) && rangeCoverageOk(r))
                            .map(r => ({ value: getY(r), run: r }))
                        // Efficiency: measured energy, else estimated from the
                        // SoC change (spreadEfficiency) — the bars still need
                        // measured energy; the spread takes an estimate, marked.
                        : tests.map(r => {
                            const e = spreadEfficiency(r, v.socWindowKwh);
                            if (!e) return null;
                            return {
                                value: calcEff(r.distance_miles, r.distance_miles / e.miPerKwh, effUnit, units),
                                run: r, estimated: e.estimated, estimateNote: e.note,
                            };
                        })));
                }
            }
            const spreadMax = Math.max(...[...spreadByVehicle.values()].map(sp => sp?.hi ?? -Infinity));
            const datasets = [{
                label:           yLabel,
                data:            plottableRuns.map(r => getY(r)),
                backgroundColor: plottableRuns.map(r => colorMap[r.id] || DEFAULT_RUN_COLOR),
                borderColor:     plottableRuns.map(r => colorMap[r.id] || DEFAULT_RUN_COLOR),
                borderRadius: 2,
                borderSkipped:   false,
            }];
            return {
                kind:     'bar',
                data:     { labels, datasets },
                xLabel:   '',
                yLabel,
                spreadMax: Number.isFinite(spreadMax) ? spreadMax : null,
                flatRuns: plottableRuns.map(r => ({
                    ...r,
                    name:     nameFor(r),
                    fullName: barLabels.get(r.id)?.full ?? r.name,
                    _yValue: getY(r), _yUnit: yUnit,
                    // The same figure before correction, for the Correction box.
                    _tested: r._testedDistanceMiles != null
                        ? `${getY({ ...r, distance_miles: r._testedDistanceMiles })} ${yUnit}` : null,
                    // What this test reaches on a new pack — a range bar only, and
                    // only where the pack is well down (whenNewRangeOfRun).
                    _whenNew: isRange ? whenNewRangeOfRun(r, r.vehicle) : null,
                    _spread: spreadByVehicle.get(r.vehicleId) ?? null,
                    _spreadBasis: 'range tests',
                })),
            };
        }

        // ── Line: one series per vehicle, points sorted by x ─────────────────
        if (typeInfo.kind === 'line') {
            // Build an ordered map preserving selectedVehicles order
            // One line per vehicle: the vehicle atoms are the whole label, and
            // there is no single test to name — a line aggregates several.
            const lineLabels = buildSeriesLabels(
                selectedVehicles.map(v => ({ key: v.id, vehicle: v })),
                { atoms: [] },
            );
            const vehicleMap = new Map();
            selectedVehicles.forEach(v => vehicleMap.set(v.id, {
                name: (verboseLabels ? lineLabels.get(v.id)?.full : lineLabels.get(v.id)?.short) ?? v.name,
                runs: [],
            }));
            plottableRuns.forEach(run => vehicleMap.get(run.vehicleId)?.runs.push(run));

            const datasets = [];
            vehicleMap.forEach(({ name, runs }) => {
                if (runs.length === 0) return;
                // Include run metadata in each point so tooltip and per-point
                // color can reference it; Chart.js ignores extra fields on {x,y}.
                const runPoints = runs
                    .map(r => ({
                        run:      r,
                        x:        isSpeed ? convSpeed(r.speed_mph, units) : convTemp(r.temperature_f, units),
                        y:        getY(r),
                        _color:   colorMap[r.id] || DEFAULT_RUN_COLOR,
                        _runName: r.name,
                    }))
                    .filter(p => p.x != null && p.y != null)
                    .sort((a, b) => a.x - b.x);
                if (runPoints.length === 0) return;

                // Line stroke = first run's color; individual points use their
                // own run color so multiple runs per vehicle are distinguishable.
                const lineColor   = colorMap[runs[0].id] || DEFAULT_RUN_COLOR;
                const pointColors = runPoints.map(p => p._color);
                // Keep run objects parallel to points for tooltip access
                const runMetas    = runPoints.map(p => p.run);
                const points      = runPoints.map(({ run: _r, ...rest }) => rest);

                datasets.push({
                    label:                name,
                    data:                 points,
                    borderColor:          lineColor,
                    backgroundColor:      lineColor,   // legend swatch
                    pointBackgroundColor: pointColors,
                    pointBorderColor:     pointColors,
                    pointRadius:          showPoints ? 6 : 0,
                    pointHoverRadius:     showPoints ? 9 : 0,
                    tension:              0.2,
                    runMetas,
                });
            });

            const xLabel = isSpeed ? `Speed (${speedLabel(units)})` : `Ambient Temp (${tempLabel(units)})`;
            return { kind: 'line', data: { datasets }, xLabel, yLabel };
        }

        return null;
    };

    // ── Render chart ──────────────────────────────────────────────────────────
    useEffect(() => {
        // From the stylesheet, not retyped here — see utils/chartTheme.
        const { tick: tickColor, grid: gridColor, legend: legendColor, axis: axisColor } = chartTheme();
        const fonts = chartFonts();
        applyChartDefaults(Chart);

        if (chartInstance.current) {
            chartInstance.current.destroy();
            chartInstance.current = null;
        }
        if (!chartRef.current) return;

        const built = buildChart();
        if (!built) return;

        // ── Bar: vehicle grouping labels + speed/temp pills ───────────────────
        const barGroupPlugin = {
            id: 'barGroupLabels',
            afterDatasetsDraw(chart) {
                if (!built.flatRuns?.length) return;
                const runs   = built.flatRuns;
                const ctx2   = chart.ctx;
                const meta   = chart.getDatasetMeta(0);
                const xScale = chart.scales.x;
                const area   = chart.chartArea;

                // Build consecutive vehicle groups
                const groups = [];
                runs.forEach((run, i) => {
                    const last = groups[groups.length - 1];
                    if (last && last.vehicleName === run.vehicleName) {
                        last.endIdx = i;
                    } else {
                        groups.push({ vehicleName: run.vehicleName, startIdx: i, endIdx: i });
                    }
                });

                // ── Test spread, first pass: the line, under the badges ──────
                const { ink, background } = chartTheme();
                const spreadPx = run => run._spread?.values.map(v => chart.scales.y.getPixelForValue(v));
                runs.forEach((run, i) => {
                    const bar = meta.data[i];
                    if (bar && run._spread) drawTestSpread(ctx2, { at: bar.x, px: spreadPx(run), horizontal: false, ink, fill: background, phase: 'line' });
                });

                // ── Badges inside each bar: value (bold), speed, temp ────────
                runs.forEach((run, i) => {
                    const bar = meta.data[i];
                    if (!bar) return;

                    const barH = bar.base - bar.y;
                    const barW = bar.width;

                    // The figure is CORRECTED; a pill naming the speed, temperature
                    // or wind the test saw reads as the figure's own conditions.
                    // So a corrected bar carries one Correction box instead —
                    // what each condition moved it by — and the tested values
                    // are in its hover. See correctionBoxText.
                    const box = run._correction?.breakdown?.rows.length
                        ? correctionBoxText(run._correction.breakdown, units, run._tested) : null;

                    const badges = [];
                    if (run._yValue != null) badges.push({ text: `${run._yValue} ${run._yUnit}`, primary: true });
                    if (speedBasisNote(run))       badges.push({ text: speedBasisNote(run) });
                    if (!box) {
                        if (run.speed_mph     != null) badges.push({ text: fmtSpeed(run.speed_mph, units) });
                        if (run.temperature_f != null) badges.push({ text: fmtTemp(run.temperature_f, units) });
                        if (run.avg_wind_speed_mph != null) {
                            const dir = run.wind_direction_deg != null ? ` @ ${run.wind_direction_deg}°` : '';
                            badges.push({ text: `wind ${fmtSpeed(run.avg_wind_speed_mph, units)}${dir}` });
                        }
                    }
                    if (badges.length === 0 && !box) return;

                    const pillH  = 15, pillPad = 5, gap = 3, pad = 6;
                    const rowH = 15, rowGap = 2, boxPadX = 6, boxPadTop = 3, boxPadBottom = 4, ruleGap = 3, colGap = 8;
                    const fontOf = primary => (primary
                        ? `600 ${fonts.badge}px ${fonts.sans}`
                        : `${fonts.micro}px ${fonts.sans}`);
                    const widthOf = (text, primary) => {
                        ctx2.save();
                        ctx2.font = fontOf(primary);
                        const w = ctx2.measureText(text).width;
                        ctx2.restore();
                        return w;
                    };
                    const boxHeight = k => boxPadTop + (k ? k * rowH + (k - 1) * rowGap + ruleGap : 0) + rowH + boxPadBottom;
                    // The widest Correction box that fits: full, then compact,
                    // then the net alone as a pill. Rows go from the bottom up
                    // (wind first) when the bar is short; the net line stays,
                    // and none at all if it is too narrow or short for that.
                    const boxFor = (stackH) => {
                        const room = barH - pad * 2 - stackH - gap;
                        for (const form of [box.full, box.compact]) {
                            const w = Math.max(
                                widthOf(form.total, true) + colGap + widthOf(box.net, true),
                                ...form.rows.map(r => widthOf(r.label, false) + colGap + widthOf(r.pct, false)),
                            ) + boxPadX * 2;
                            if (w > barW - 4) continue;
                            let k = form.rows.length;
                            while (k >= 0 && boxHeight(k) > room) k--;
                            if (k >= 0) return { form, w, k, h: boxHeight(k) };
                        }
                        return null;
                    };

                    // Stacked against the axis, at the FOOT of the bar — the
                    // top is where the test spread's dots gather (the bar's own
                    // test is one of them), and pills hung from it sat under
                    // them. Same order, read top to bottom; when the bar is too
                    // short for all of them the first ones win, as they did. A
                    // pill wider than the bar is skipped.
                    const fits = [];
                    let stackH = 0;
                    const place = (item) => {
                        stackH += (fits.length ? gap : 0) + item.h;
                        fits.push(item);
                    };
                    for (const b of badges) {
                        const pw = widthOf(b.text, b.primary) + pillPad * 2;
                        if (pw > barW - 4) continue;
                        if (stackH + (fits.length ? gap : 0) + pillH > barH - pad * 2) break;
                        place({ ...b, pw, h: pillH });
                    }
                    if (box && fits.length) {
                        const placed = boxFor(stackH);
                        if (placed) place({ box: placed, h: placed.h });
                        else {
                            const pw = widthOf(box.net, false) + pillPad * 2;
                            if (pw <= barW - 4 && stackH + gap + pillH <= barH - pad * 2) place({ text: box.net, pw, h: pillH });
                        }
                    }
                    let drawY = bar.base - pad - stackH;

                    const roundRect = (x, y, w, h, r) => {
                        ctx2.beginPath();
                        ctx2.moveTo(x + r, y);
                        ctx2.lineTo(x + w - r, y);
                        ctx2.quadraticCurveTo(x + w, y,     x + w, y + r);
                        ctx2.lineTo(x + w, y + h - r);
                        ctx2.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
                        ctx2.lineTo(x + r, y + h);
                        ctx2.quadraticCurveTo(x,     y + h, x,     y + h - r);
                        ctx2.lineTo(x, y + r);
                        ctx2.quadraticCurveTo(x, y, x + r, y);
                        ctx2.closePath();
                    };
                    // Semi-transparent dark — bar color shows through
                    const WASH = 'rgba(0,0,0,0.28)', LABEL = '#fff';

                    fits.forEach(({ text, primary, pw, box: placed, h }) => {
                        ctx2.save();
                        if (placed) {
                            const { form, w, k } = placed;
                            const x = bar.x - w / 2, left = x + boxPadX, right = x + w - boxPadX;
                            ctx2.fillStyle = WASH;
                            roundRect(x, drawY, w, h, 4);
                            ctx2.fill();
                            ctx2.fillStyle    = LABEL;
                            ctx2.textBaseline = 'middle';
                            let y = drawY + boxPadTop;
                            // The figure, each condition's part, then the sum on a rule.
                            ctx2.font = fontOf(false);
                            form.rows.slice(0, k).forEach(r => {
                                ctx2.textAlign = 'left';  ctx2.fillText(r.label, left, y + rowH / 2);
                                ctx2.textAlign = 'right'; ctx2.fillText(r.pct, right, y + rowH / 2);
                                y += rowH + rowGap;
                            });
                            if (k) {
                                y += ruleGap / 2 - rowGap;
                                ctx2.globalAlpha = 0.45;
                                ctx2.fillRect(left, y, right - left, 1);
                                ctx2.globalAlpha = 1;
                                y += ruleGap / 2 + 1;
                            }
                            ctx2.font = fontOf(true);
                            ctx2.textAlign = 'left';  ctx2.fillText(form.total, left, y + rowH / 2);
                            ctx2.textAlign = 'right'; ctx2.fillText(box.net, right, y + rowH / 2);
                        } else {
                            ctx2.font = fontOf(primary);
                            ctx2.fillStyle = WASH;
                            roundRect(bar.x - pw / 2, drawY, pw, pillH, 3);
                            ctx2.fill();
                            ctx2.fillStyle    = LABEL;
                            ctx2.textAlign    = 'center';
                            ctx2.textBaseline = 'middle';
                            ctx2.fillText(text, bar.x, drawY + pillH / 2);
                        }
                        ctx2.restore();
                        drawY += h + gap;
                    });
                });

                // ── Test spread, second pass: the dots, over the badges ──────
                runs.forEach((run, i) => {
                    const bar = meta.data[i];
                    if (bar && run._spread) drawTestSpread(ctx2, { at: bar.x, px: spreadPx(run), horizontal: false, ink, fill: background, phase: 'dots', dashed: run._spread.points.map(p => !!p.estimated), own: run._spread.points.map(p => String(p.run?.id) === String(run.id)), ownFill: bar.options?.backgroundColor });
                });

                // ── Vehicle group labels + dashed separators below x-axis ────
                const groupLabelY = xScale.bottom + 5;
                groups.forEach((group, gi) => {
                    const startBar = meta.data[group.startIdx];
                    const endBar   = meta.data[group.endIdx];
                    if (!startBar || !endBar) return;

                    const x1 = startBar.x - startBar.width / 2;
                    const x2 = endBar.x   + endBar.width / 2;
                    const cx = (x1 + x2) / 2;

                    // Underline spanning the group
                    ctx2.save();
                    ctx2.strokeStyle = axisColor;
                    ctx2.lineWidth   = 1.5;
                    ctx2.beginPath();
                    ctx2.moveTo(x1 + 3, groupLabelY);
                    ctx2.lineTo(x2 - 3, groupLabelY);
                    ctx2.stroke();
                    ctx2.restore();

                    // Centered vehicle name, CLAMPED TO ITS GROUP. It was drawn
                    // at a fixed size with no width to respect, which was
                    // survivable while the plot was full-bleed and became five
                    // overlapping names the moment it moved beside a rail.
                    // Below a floor the name is dropped entirely — the underline
                    // and the separator still show the grouping, and a smear of
                    // half-letters shows nothing.
                    const span = x2 - x1 - 6;
                    if (span >= 28) {
                        ctx2.save();
                        ctx2.font         = `600 ${fonts.label}px ${fonts.mono}`;
                        ctx2.fillStyle    = legendColor;
                        ctx2.textAlign    = 'center';
                        ctx2.textBaseline = 'top';
                        const lead = fonts.label * 1.25;
                        wrapCanvasText(ctx2, group.vehicleName, span, 3)
                            .forEach((ln, li) => ctx2.fillText(ln, cx, groupLabelY + 4 + li * lead));
                        ctx2.restore();
                    }

                    // Dashed vertical separator between groups
                    if (gi < groups.length - 1) {
                        const nextStartBar = meta.data[groups[gi + 1].startIdx];
                        if (nextStartBar) {
                            const sepX = (x2 + (nextStartBar.x - nextStartBar.width / 2)) / 2;
                            ctx2.save();
                            ctx2.strokeStyle = gridColor;
                            ctx2.lineWidth   = 1;
                            ctx2.setLineDash([5, 4]);
                            ctx2.beginPath();
                            ctx2.moveTo(sepX, area.top);
                            ctx2.lineTo(sepX, area.bottom);
                            ctx2.stroke();
                            ctx2.restore();
                        }
                    }
                });
            },
        };

        // The line chart reads every vehicle at the X under the cursor (#455).
        // Each point is a DIFFERENT test, so a vehicle is read at the nearest
        // test within a unit of X and never interpolated between two tests —
        // that would invent a figure neither of them produced. The bar chart
        // keeps its per-bar tooltip.
        const readoutConfig = built.kind === 'line' ? {
            title: (x) => `${nameOf(built.xLabel)}: ${withUnit(readoutNumber(x), unitOf(built.xLabel))}`,
            subtitle: built.yLabel,
            describe(row, { nearest, x }) {
                const ds = built.data.datasets[row.datasetIndex];
                const run = ds.runMetas?.[row.dataIndex];
                const lines = [];
                if (nearest && run) {
                    lines.push(run.name);
                    if (Math.abs(row.x - x) > 1e-9) lines.push(`Nearest test: ${readoutNumber(row.x)}`);
                    lines.push(...runTooltipLines(run, [run._correction?.note ?? null].filter(Boolean), units, { source: false }));
                }
                return {
                    name: ds.label,
                    value: withUnit(readoutNumber(row.y), unitOf(built.yLabel)),
                    detail: lines,
                    sources: nearest && run && (run.source || run.source_url) ? [{ label: run.source || 'Test source', run }] : null,
                };
            },
        } : null;
        // Sampled, not interpolated — see above.
        if (readoutConfig) built.data.datasets.forEach(d => { d.readoutMode = 'sample'; });

        chartInstance.current = new Chart(chartRef.current.getContext('2d'), {
            type:    built.kind,
            data:    built.data,
            plugins: built.kind === 'bar' ? [barGroupPlugin, testSpreadHoverPlugin(built.flatRuns, {
                describe: (p, row) => testPointLines(p.run, `${p.value} ${row._yUnit}`, units, p.run._correction?.note, p.estimateNote),
            })] : [readout.plugin(readoutConfig)],
            options: {
                layout: {
                    padding: {
                        top:    0,
                        bottom: built.kind === 'bar' ? 75 : 0,
                    },
                },
                animation: false,
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    // The frame draws the title now, in the DOM, and the export
                    // draws it onto the PNG. Leaving it on here printed it twice.
                    title: { display: false },
                    // A lone dataset's swatch only repeats the y-axis title
                    // ("Range (mi)" twice), so the legend appears for two or
                    // more distinct series — the line charts' vehicles.
                    legend: { display: legendWorthShowing(built.data.datasets) },
                    tooltip: {
                        enabled: built.kind !== 'line',
                        displayColors: false,
                        filter: suppressBarTooltip,
                        callbacks: {
                            title(items) {
                                if (built.kind === 'bar' && items.length > 0) {
                                    const run = built.flatRuns?.[items[0].dataIndex];
                                    return run ? `${run.name} — ${run.vehicleName}` : undefined;
                                }
                                if (built.kind === 'line' && items.length > 0) {
                                    const x = items[0].raw?.x ?? items[0].parsed.x;
                                    return `${built.xLabel}: ${x}`;
                                }
                                return undefined;
                            },
                            label(ctx) {
                                if (built.kind === 'bar') {
                                    return `${ctx.dataset.label}: ${ctx.parsed.y ?? '—'}`;
                                }
                                // For line charts, show run name if the point carries one
                                const runName = ctx.raw?._runName;
                                const val     = ctx.parsed.y ?? ctx.raw?.y ?? '—';
                                return runName
                                    ? `${runName}: ${val}`
                                    : `${ctx.dataset.label}: ${val}`;
                            },
                            afterLabel(ctx) {
                                if (built.kind === 'bar') {
                                    const run = built.flatRuns?.[ctx.dataIndex];
                                    if (!run) return [];
                                    return runTooltipLines(run, [
                                        run._yValue != null ? `${built.yLabel}: ${run._yValue}` : null,
                                        // What was done to this figure, and what could
                                        // not be. A corrected number that cannot say
                                        // which axes moved it leaves the reader to
                                        // infer it from the size of the change.
                                        ...(run._correction?.breakdown
                                            ? correctionTooltipLines(run._correction, run._tested, units)
                                            : [run._correction?.note ?? null]),
                                        run._whenNew
                                            ? `When new: ${convDistance(run._whenNew.whenNewMi, units).toFixed(0)} ${run._yUnit} · ${Math.round(run._whenNew.retention * 100)}% capacity retention`
                                            : null,
                                        run._spread
                                            ? spreadSummary(run._spread, run._yUnit, run._spreadBasis)
                                            : null,
                                    ].filter(Boolean), units, { omit: (run._correction?.breakdown?.rows ?? []).map(r => r.axis) });
                                }
                                // Line charts: run objects are stored parallel to points
                                const run = ctx.dataset?.runMetas?.[ctx.dataIndex];
                                return run
                                    ? runTooltipLines(run, [run._correction?.note ?? null].filter(Boolean), units)
                                    : [];
                            },
                        },
                    },
                },
                scales: {
                    x: {
                        type:  built.kind === 'line' ? 'linear' : 'category',
                        grid:  { display: built.kind !== 'bar', color: gridColor },
                        title: { display: !!built.xLabel, text: built.xLabel, color: legendColor },
                        ticks: { color: tickColor },
                        ...(built.kind === 'line' && xMin != null ? { min: xMin } : {}),
                        ...(built.kind === 'line' && xMax != null ? { max: xMax } : {}),
                    },
                    y: {
                        title: { display: true, text: built.yLabel, color: legendColor },
                        beginAtZero: false,
                        ticks: { color: tickColor },
                        grid: { color: gridColor },
                        ...(yMin != null ? { min: yMin } : {}),
                        ...(yMax != null ? { max: yMax } : {}),
                        // A test above every bar would otherwise draw off the top.
                        ...(yMax == null && built.spreadMax != null ? { suggestedMax: built.spreadMax * 1.03 } : {}),
                    },
                },
            },
        });

        return () => {
            if (chartInstance.current) {
                chartInstance.current.destroy();
                chartInstance.current = null;
            }
        };
    // The colors and Full Labels belong here: a color picked in the selector
    // and a label toggle both change what is drawn without changing the
    // selection, and the chart used to keep the old canvas until some unrelated
    // toggle forced it to redraw.
    //
    // A SIGNATURE, not colorMap itself. The arrays feeding the resolver are
    // rebuilt every render, so the map is a new object each time while holding
    // the same values — depending on its identity would redraw the chart on
    // every render. Comparing the colors by value redraws only when one moves.
    }, [chartType, effUnit, selectedRuns, selectedVehicles, xMin, xMax, yMin, yMax, showPoints, units, isDark, colorSignature, verboseLabels, palette, correctionMode, correctionTarget, testSpread]);

    // ── The frame's caption ──────────────────────────────────────────────────
    // In the frame, so it is in the export: a bar chart pasted into a thread has
    // to say what the bars are OF and in what unit, without anyone typing a
    // caption under it.
    const plotTitle = useMemo(() => {
        const t = CHART_TYPES.find(x => x.key === chartType);
        // The emoji belongs on the button, not in the title of an exported
        // image — it is a wayfinding aid in a list of six, and noise alone.
        return (t?.label ?? 'Range & Efficiency').replace(/^\W+\s*/, '');
    }, [chartType]);

    const plotSubtitle = useMemo(() => {
        const runs = plottableRuns.length;
        const vehicles = new Set(plottableRuns.map(r => r.vehicleName ?? r.vehicle?.id)).size;
        const isEff = chartType.startsWith('eff-');
        const parts = countParts(verboseLabels, [[runs, 'run'], [vehicles, 'vehicle']]);
        if (isEff) parts.push(effOptions(units).find(o => o.value === effUnit)?.label ?? effUnit);
        parts.push(correctionCaption(correctionMode, correctionTarget, units));
        parts.push(units === 'metric' ? 'metric' : 'imperial');
        return parts.join(' · ');
    }, [plottableRuns, chartType, effUnit, verboseLabels, correctionMode, correctionTarget, units]);

    const sourceLine = useSourceLine({ runs: plottableRuns });

    const { copyPng, copyPngBeside, copiedBeside, copied, preview, dismissPreview } =
        useChartPng(chartInstance, { title: plotTitle, subtitle: plotSubtitle, sources: sourceLine.text,
            signature: plottableRuns.map(r => r.id).join(',') });

    return (
        <div className="chart-layout">
            {/* ── Left rail: pick here, read on the right. Same rig as Charging,
              * so the two chart screens read as one family. */}
            {!presentationMode && <aside className="chart-rail">
                {/* ── MEASURE ──
                  * What the bars are OF, and in which unit. The chart-type row
                  * was five buttons in an accent fill that read as five primary
                  * actions; as a labeled group of toggles it reads as the one
                  * choice it is. */}
                <div className="chart-rail-group">
                    <span className="text-micro">Measure</span>
                    <div className="chart-type-buttons">
                        {CHART_TYPES.map(t => (
                            <button
                                key={t.key}
                                onClick={() => handleChartTypeChange(t.key)}
                                title={t.desc}
                                className={`btn btn-toggle${chartType === t.key ? ' active' : ''}`}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="chart-rail-group">
                    <span className="text-micro">Efficiency unit</span>
                    <div className="efficiency-unit-toggle">
                        {effOptions(units).map(({ value: key, label }) => (
                            <button
                                key={key}
                                type="button"
                                onClick={() => setEffUnit(key)}
                                className={`btn btn-toggle${effUnit === key ? ' active' : ''}`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* ── DISPLAY ── every toggle in one region, as in Charging. */}
                <SidebarDisplaySection title="Display and corrections" active={correctionMode !== 'none'} summary={correctionSummary(correctionMode, correctionTarget, units)}>
                    <div className="display-grid">
                        {CHART_TYPES.find(t => t.key === chartType)?.kind === 'line' && (
                            <label className="toggle-label">
                                <input
                                    type="checkbox"
                                    checked={showPoints}
                                    onChange={e => setShowPoints(e.target.checked)}
                                    className="w-4 h-4"
                                />
                                <span className="text-sm">Points</span>
                            </label>
                        )}
                        <VerboseLabelToggle verbose={verboseLabels} setChartConfig={setChartConfig} />
                        {CHART_TYPES.find(t => t.key === chartType)?.kind === 'bar' && (
                            <TestSpreadToggle on={testSpread} setChartConfig={setChartConfig} />
                        )}
                    </div>
                    <CorrectionControl mode={correctionMode} target={correctionTarget} setChartConfig={setChartConfig} />
                </SidebarDisplaySection>

                {/* ── Run selector ── */}
                <RunSelector
                    colorControl={<ColorSourceNote palette={palette} handSet={handSet} handSetCount={handSetCount} setChartConfig={setChartConfig} onClearHandSet={clearHandSet} />}
                    handSetColorOf={handSetColorOf}
                    chartPalette={palette}
                    onChartPaletteChange={id => setChartConfig(prev => ({ ...prev, seriesPalette: id }))}
                    vehicles={selectedVehicles}
                    selectedRunIds={selectedRuns}
                    onToggleRun={toggleRun}
                    onUpdateRunColor={(_vehicleId, runId, color) => setColorOverride(runId, color)}
                    colorSeries={seriesRowsOf(plottableRuns, selectedVehicles, isColorOverridden)}
                    onUpdateRunColors={setColorOverrides}
                    runFilter={isRangeRun}
                    colorMap={colorMap}
                    emptyMessage="No range test records"
                    renderRunMeta={run => {
                        // Speed, temperature, wind, distance — the conditions
                        // that make one range test comparable to another.
                        //
                        // Efficiency is deliberately NOT here: it is what the
                        // chart plots, so a badge repeating it beside every row
                        // is the answer printed on the question.
                        // As measured, not corrected: the bars carry the correction.
                        const basis       = fullPackRange(run, selectedVehicles.find(v => v.id === run.vehicle_id));
                        const rawRange    = basis ? Math.round(basis.mi) : null;
                        const range       = rawRange != null ? convDistance(rawRange, units) : null;
                        const dl          = distanceLabel(units);
                        const isProjected = basis != null && basis.basis !== 'distance' && !(basis.basis === 'soc-window' && basis.socUsed === 100);
                        const projectedFrom = basis?.basis === 'efficiency'
                            ? `Projected from its own efficiency: ${basis.miPerKwh.toFixed(2)} mi/kWh × ${basis.capacityKwh} kWh${basis.capacityLabel ? ` (${basis.capacityLabel})` : ''}`
                            : `Projected from ${run.distance_miles} mi driven over ${basis?.socUsed}% SoC`;
                        const canPlot     = hasDataForType(run, chartType);
                        const isChecked   = selectedRuns.some(id => String(id) === String(run.id));
                        return (
                            <>
                                {/* Carries its own basis — see SpeedBadge. */}
                                <SpeedBadge run={run} units={units} />
                                {run.temperature_f != null && (
                                    <span className="badge-micro">{fmtTemp(run.temperature_f, units)}</span>
                                )}
                                {run.avg_wind_speed_mph != null && (
                                    <span
                                        className="badge-micro"
                                        title={run.wind_direction_deg != null
                                            ? `Wind ${fmtSpeed(run.avg_wind_speed_mph, units)} at ${run.wind_direction_deg}° vs travel (0° tailwind, 180° headwind)`
                                            : `Wind ${fmtSpeed(run.avg_wind_speed_mph, units)}, direction not recorded`}
                                    >
                                        ~{fmtSpeed(run.avg_wind_speed_mph, units)}
                                    </span>
                                )}
                                {range != null && (
                                    <span
                                        className="badge-micro"
                                        title={isProjected ? projectedFrom : 'Measured distance'}
                                    >
                                        {range} {dl}{isProjected ? ' ⟳' : ''}
                                    </span>
                                )}
                                {!canPlot && isChecked && (
                                    <span className="badge-micro is-warning" title="Missing fields required for this chart type">
                                        ⚠ no data
                                    </span>
                                )}
                            </>
                        );
                    }}
                />
            </aside>}

            <div className="chart-main">

            {/* ── The plot, inside the frame the export captures ── */}
            <PlotFrame
                title={plotTitle}
                subtitle={plotSubtitle}
                sourceLine={sourceLine}
                preview={preview}
                onDismissPreview={dismissPreview}
                exportControls={!presentationMode && (
                    <>
                        <SeriesPaletteSelect palette={palette} handSet={handSet} handSetCount={handSetCount} setChartConfig={setChartConfig} />
                        <FeatureChartButton />
                        <CopyLinkButton />
                        <CopyPngButton readout={readout} onCopy={copyPng} onCopyBeside={copyPngBeside} copied={copied} copiedBeside={copiedBeside} disabled={plottableRuns.length === 0} />
                    </>
                )}
            >
                <div className="chart-readout-host" style={{ height: presentationMode ? PRESENTED_HEIGHT : '500px' }}>
                    {/* Canvas always mounted so ref stays valid */}
                    <canvas
                        ref={chartRef}
                        style={{ display: plottableRuns.length > 0 ? 'block' : 'none' }}
                    />
                    {readout.overlay}
                    {plottableRuns.length === 0 && (
                        <div className="absolute inset-0 flex items-center justify-center text-meta">
                            <div className="text-center">
                                <p className="text-lg font-medium">
                                    {selectedRangeRuns.length === 0
                                        ? 'Select runs above to display'
                                        : 'Selected runs are missing required fields for this chart type'}
                                </p>
                                {selectedRangeRuns.length > 0 && (
                                    <p className="text-sm mt-1 text-meta">
                                        {CHART_TYPES.find(t => t.key === chartType)?.desc}
                                    </p>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </PlotFrame>
            {/* ── Axis scale controls (card provided by AxisScaleControls) ──
                Hidden in presentation/pop-out mode — these belong on the main page. */}
            {!presentationMode && (
                <AxisScaleControls
                    xMin={xMin} xMax={xMax}
                    yMin={yMin} yMax={yMax}
                    onChange={setLimit}
                    showX={CHART_TYPES.find(t => t.key === chartType)?.kind === 'line'}
                />
            )}

            {!presentationMode && (
                <RangeMath plotted={plottableRuns} mode={correctionMode} target={correctionTarget} testSessions={testSessions} />
            )}
            {!presentationMode && <ChartInfoBubble chartKey="range" />}

            </div>{/* .chart-main */}
        </div>
    );
}
