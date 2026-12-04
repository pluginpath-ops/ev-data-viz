import { useEffect, useRef, useMemo } from 'react';
import Chart from 'chart.js/auto';
import { useTheme } from '../hooks/useTheme';
import { chartTheme, chartFonts, applyChartDefaults } from '../utils/chartTheme';
import { fieldFigureSource, epaCreditsForFields } from '../utils/vehicleFigures';
import { placeLabels } from '../utils/labelPlacement';
import { axisTitle, betterNote, missingNote, median } from '../utils/specChart';
import { unitFor } from '../utils/vehicleTable';
import ChartInfoBubble from './ChartInfoBubble';
import PlotFrame from './charts/PlotFrame';
import { useChartPng } from '../hooks/useChartPng';
import { useSourceLine } from '../hooks/useSourceLine';
import { buildVehicleLabels } from '../utils/seriesLabel';
import FeatureChartButton from './home/FeatureChartButton';
import CopyLinkButton from './charts/CopyLinkButton';

// ── Linear regression ─────────────────────────────────────────────────────────

function linearRegression(points) {
    const n = points.length;
    if (n < 2) return null;
    const sumX  = points.reduce((s, p) => s + p.x, 0);
    const sumY  = points.reduce((s, p) => s + p.y, 0);
    const sumXY = points.reduce((s, p) => s + p.x * p.y, 0);
    const sumX2 = points.reduce((s, p) => s + p.x * p.x, 0);
    const denom = n * sumX2 - sumX * sumX;
    if (denom === 0) return null;
    const slope     = (n * sumXY - sumX * sumY) / denom;
    const intercept = (sumY - slope * sumX) / n;
    return { slope, intercept };
}

// ── Vehicle name point-label plugin ──────────────────────────────────────────

const pointLabelPlugin = {
    id: 'pointLabels',
    afterDatasetsDraw(chart) {
        const ctx = chart.ctx;
        const fonts = chartFonts();
        ctx.save();
        ctx.font = `${fonts.badge}px ${fonts.sans}`;
        ctx.fillStyle = chartTheme().tick;
        ctx.textBaseline = 'middle';
        const area = chart.chartArea;
        const maxW = (area.right - area.left) * 0.4;
        const h = fonts.badge + 2;
        // Last dataset is the trend line — skip it
        const labeled = [];
        for (let di = 0; di < chart.data.datasets.length - 1; di++) {
            const pt = chart.getDatasetMeta(di).data[0];
            if (!pt) continue;
            let text = chart.data.datasets[di].label;
            while (text.length > 1 && ctx.measureText(text).width > maxW) text = text.slice(0, -1);
            if (text !== chart.data.datasets[di].label) text += '…';
            labeled.push({ text, x: pt.x, y: pt.y, w: ctx.measureText(text).width, h });
        }
        // Each label beside its dot where there is room; a crowded one is left
        // off (the tooltip still names it) rather than printed over its neighbors.
        const spots = placeLabels(labeled, area);
        labeled.forEach((item, i) => {
            if (spots[i]) ctx.fillText(item.text, spots[i].x, spots[i].y + item.h / 2);
        });
        ctx.restore();
    },
};

// ── Median lines ─────────────────────────────────────────────────────────────

/**
 * A dashed line at each axis's median, named at its end ("median 28 min").
 * Drawn under the points. Its values come in the plugin's options
 * (`plugins.medianLines`), null when the lines are off.
 */
const medianLinesPlugin = {
    id: 'medianLines',
    beforeDatasetsDraw(chart, _args, opts) {
        if (!opts?.lines) return;
        const { x: xScale, y: yScale } = chart.scales;
        const area = chart.chartArea;
        const ctx = chart.ctx;
        const fonts = chartFonts();
        const { axis, tick } = chartTheme();
        ctx.save();
        ctx.strokeStyle = axis;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.font = `${fonts.badge}px ${fonts.sans}`;
        ctx.fillStyle = tick;
        const { x, y } = opts.lines;
        if (x) {
            const px = xScale.getPixelForValue(x.value);
            ctx.beginPath(); ctx.moveTo(px, area.top); ctx.lineTo(px, area.bottom); ctx.stroke();
            ctx.textAlign = 'left'; ctx.textBaseline = 'top';
            ctx.fillText(x.text, px + 4, area.top + 2);
        }
        if (y) {
            const py = yScale.getPixelForValue(y.value);
            ctx.beginPath(); ctx.moveTo(area.left, py); ctx.lineTo(area.right, py); ctx.stroke();
            ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
            ctx.fillText(y.text, area.right - 2, py - 2);
        }
        ctx.restore();
    },
};

/** "median 28 min", at the column's own precision. */
function medianText(value, col, units) {
    const unit = unitFor(col, units);
    const n = value.toLocaleString(undefined, { maximumFractionDigits: col.digits ?? 1 });
    return `median ${n}${unit ? ` ${unit}` : ''}`;
}

// ── SpecsScatterView ──────────────────────────────────────────────────────────

/**
 * Two numeric columns of the vehicle table against each other, one point per
 * selected vehicle (#450). The container (SpecChart) works the figures out from
 * the table's rows; a vehicle missing either one is not drawn and is counted.
 *
 * Props:
 *   xPlot, yPlot  {object}  plotValues() of each column
 *   xCol, yCol    {object}  the table columns, labeled
 *   colorOf       {(vehicleId) => string}
 *   units         {string}
 *   chartKey      {string}  its help bubble: the mode (specscatter, chargevrange)
 *   showMedians   {boolean} a dashed line at each axis's median
 *
 * A point is a ring, not a dot, where either figure is stated rather than
 * tested (`stated` on the point: the spec's charge time, EPA's highway range).
 */
export default function SpecsScatterView({ xPlot, yPlot, xCol, yCol, colorOf, units, scope = 'selection', chartKey = 'specscatter', showMedians = true, presentationMode = false }) {
    const { isDark } = useTheme();

    // A point needs both axes: the vehicles that have an X and a Y.
    const pairs = useMemo(() => {
        const yById = new Map(yPlot.points.map(p => [p.row.id, p]));
        return xPlot.points
            .filter(p => yById.has(p.row.id))
            .map(x => ({ x, y: yById.get(x.row.id) }));
    }, [xPlot, yPlot]);
    const total = xPlot.total;
    const plottedVehicles = useMemo(() => pairs.map(p => p.x.row.vehicle), [pairs]);

    const canvasRef = useRef(null);
    const chartRef  = useRef(null);

    const xLabel = axisTitle(xCol, units);
    const yLabel = axisTitle(yCol, units);

    // Across the vehicles plotted; none with fewer than three, where a median says nothing.
    const medians = useMemo(() => {
        if (!showMedians || pairs.length < 3) return null;
        const mx = median(pairs.map(p => p.x.value));
        const my = median(pairs.map(p => p.y.value));
        return {
            x: { value: mx, text: medianText(mx, xCol, units) },
            y: { value: my, text: medianText(my, yCol, units) },
        };
    }, [showMedians, pairs, xCol, yCol, units]);
    const anyRing = pairs.some(p => p.x.stated || p.y.stated);

    useEffect(() => {
        if (!canvasRef.current || !pairs.length) return;

        // From the stylesheet, not retyped here — see utils/chartTheme.
        const { tick: tickColor, grid: gridColor, legend: legendColor } = chartTheme();
        const fonts = applyChartDefaults(Chart);

        // Build per-vehicle datasets (one point each)
        const vehicleNames = buildVehicleLabels(plottedVehicles);
        // Where the figure came from: a resolved figure's source, else the cell's note.
        const basis = (source, note) => (source ? ` (${source.basis})` : note ? ` (${note})` : '');
        const vehicleDatasets = pairs.map(({ x, y }) => {
            const v = x.row.vehicle;
            const color = colorOf(v.id);
            const ring = x.stated || y.stated;
            return {
                label:           vehicleNames.get(v.id)?.short ?? x.row.values.name,
                data:            [{ x: x.value, y: y.value }],
                backgroundColor: ring ? 'transparent' : color,
                borderColor:     color,
                borderWidth:     ring ? 2.5 : 1,
                pointRadius:     ring ? 6.5 : 8,
                pointHoverRadius: 11,
                _noteX: x.note,
                _noteY: y.note,
                _textX: x.text,
                _textY: y.text,
                // Resolved figures name their source (#323, #324); null otherwise.
                _sourceX: fieldFigureSource(v, xCol.key, units),
                _sourceY: fieldFigureSource(v, yCol.key, units),
                _manufacturer: v.manufacturer?.name ?? null,
                _year: v.year ?? null,
            };
        });

        // Compute trend line across all vehicles that have both values
        const scatterPts = vehicleDatasets.map(ds => ds.data[0]);

        const reg = linearRegression(scatterPts);
        let trendData = [];
        if (reg && scatterPts.length >= 2) {
            const xVals = scatterPts.map(p => p.x);
            const xMin  = Math.min(...xVals);
            const xMax  = Math.max(...xVals);
            trendData = [
                { x: xMin, y: reg.slope * xMin + reg.intercept },
                { x: xMax, y: reg.slope * xMax + reg.intercept },
            ];
        }

        const trendDataset = {
            label:       'Trend',
            data:        trendData,
            type:        'line',
            borderColor: chartTheme().axis,
            borderWidth: 1.5,
            borderDash:  [5, 4],
            pointRadius: 0,
            fill:        false,
            tension:     0,
        };

        if (chartRef.current) {
            chartRef.current.destroy();
            chartRef.current = null;
        }

        chartRef.current = new Chart(canvasRef.current, {
            type: 'scatter',
            data: { datasets: [...vehicleDatasets, trendDataset] },
            options: {
                animation: false,
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    medianLines: { lines: medians },
                    // Off: every point is already labeled and a whole-database
                    // selection makes the legend dozens of rows tall.
                    legend: { display: false },
                    tooltip: {
                        filter: item => item.dataset.label !== 'Trend',
                        callbacks: {
                            title: ctx => {
                                const ds = ctx[0]?.dataset;
                                if (!ds) return '';
                                const parts = [ds._manufacturer, ds._year, ds.label].filter(Boolean);
                                return parts.join(' · ');
                            },
                            label: ctx => {
                                const ds = ctx.dataset;
                                return [
                                    `${xCol.label}: ${ds._textX}${basis(ds._sourceX, ds._noteX)}`,
                                    `${yCol.label}: ${ds._textY}${basis(ds._sourceY, ds._noteY)}`,
                                ];
                            },
                        },
                    },
                },
                scales: {
                    x: { title: { display: true, text: xLabel, font: { size: fonts.label }, color: legendColor }, ticks: { color: tickColor }, grid: { color: gridColor } },
                    y: { title: { display: true, text: yLabel, font: { size: fonts.label }, color: legendColor }, ticks: { color: tickColor }, grid: { color: gridColor } },
                },
            },
            plugins: [medianLinesPlugin, pointLabelPlugin],
        });

        return () => {
            chartRef.current?.destroy();
            chartRef.current = null;
        };
    }, [pairs, plottedVehicles, xCol, yCol, xLabel, yLabel, colorOf, units, isDark, medians]);

    // ── The frame's caption, and its export ─────────────────────────────────
    // Both axes lived in <select>s above the canvas and the export flattened
    // the canvas alone, so a pasted scatter was a cloud of dots with tick
    // numbers and no statement of what was plotted against what.
    const plotTitle = `${yCol.label} vs ${xCol.label}`;

    // Units only: the vehicle count is visible on the chart (#443). Which way
    // is better, for each axis that has a best.
    const plotSubtitle = [
        units === 'metric' ? 'metric' : 'imperial',
        ...[['X', xCol], ['Y', yCol]].map(([axis, c]) => betterNote(c) && `${axis}: ${betterNote(c)}`),
        anyRing && '○ no test: the maker’s or EPA’s figure',
    ].filter(Boolean).join(' · ');

    // Spec values are the manufacturer's; EPA is credited when a plotted
    // column is an EPA-resolved figure.
    const sourceEpa = useMemo(() => epaCreditsForFields(plottedVehicles, [xCol.key, yCol.key]), [plottedVehicles, xCol.key, yCol.key]);
    const sourceLine = useSourceLine({ epa: sourceEpa });

    const { copyPng, copied: imageCopied, preview, dismissPreview } =
        useChartPng(chartRef, { title: plotTitle, subtitle: plotSubtitle, sources: sourceLine.text,
            signature: pairs.map(p => p.x.row.id).join(',') });

    const dropped = missingNote(total - pairs.length, total, scope);

    return (
        <>
        <PlotFrame
            title={plotTitle}
            subtitle={plotSubtitle}
            sourceLine={sourceLine}
            preview={preview}
            onDismissPreview={dismissPreview}
            exportControls={!presentationMode && (
                <>
                    <FeatureChartButton />
                    <CopyLinkButton />
                    <button
                        onClick={copyPng}
                        className={`chart-copy-btn ${imageCopied ? 'chart-copy-btn-active' : ''}`}
                        title="Copy the framed chart as an image (PNG)"
                    >
                        {imageCopied ? '✓ Image copied' : 'Image'}
                    </button>
                </>
            )}
        >
            <div className="spec-chart-canvas is-scatter">
                <canvas ref={canvasRef} />
            </div>
        </PlotFrame>
        {dropped && <p className="text-note spec-chart-dropped">{dropped}</p>}
        {!presentationMode && <ChartInfoBubble chartKey={chartKey} />}
        </>
    );
}
