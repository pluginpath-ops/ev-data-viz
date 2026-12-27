import { useCallback, useMemo, useState } from 'react';
import { useAppContext } from '../context/AppContext';
import { useVehicleRows } from '../hooks/useVehicleRows';
import { useRememberedOpen } from '../hooks/useRememberedOpen';
import SpecsChartView from './SpecsChartView';
import SpecsScatterView from './SpecsScatterView';
import SpecChartKind from './SpecChartKind';
import SelectionEmptyState from './SelectionEmptyState';
import { useFilteredVehicles } from '../hooks/useFilteredVehicles';
import { EMPTY_VEHICLE_FILTERS } from '../utils/vehicleFilters';
import SpecChartSidebar from './specchart/SpecChartSidebar';
import { resolveChartColors, DEFAULT_SERIES_PALETTE } from '../utils/colorUtils';
import { readMemory } from '../utils/vehicleTableStorage';
import { DEFAULT_CORRECTION_TARGET, DEFAULT_READER_MODE } from '../utils/correctionSettings';
import {
    VEHICLE_COLUMNS, DEFAULT_ASSUMPTIONS, decodeVehicleTableParams, vehicleTableStartSearch,
    vehicleColumnByKey, labeledColumn,
} from '../utils/vehicleTable';
import {
    chartColumns, currentFieldKey, defaultFieldKey, plotValues, isPlottableOnScatter,
    specScopeOf, SPEC_CHART_MODES,
} from '../utils/specChart';
import { labelForMode } from '../constants/chartNav';

/**
 * The spec chart (#450): any column of the vehicle table, plotted for the
 * selected vehicles — one as bars, two as a scatter.
 *
 * It reads the table's own rows (useVehicleRows), not the spec schema, so a
 * figure, a tested result or a calculated ratio is the number its cell shows,
 * under the same correction and assumptions. Both of those are App's
 * (chartConfig), which is what lets the sidebar steer the chart and the table
 * from one place.
 *
 * `mode` is `specs` (bars), `specscatter`, or `chargevrange` — Charge vs Range
 * in Charging & Range, a scatter with its own axes and scope whose picker holds
 * only range and charging fields. What each keeps is SPEC_CHART_MODES
 * (specChart.js); the modes stay separate so links, pop-outs and help bubbles
 * each have their own.
 */
export default function SpecChart({
    mode, onModeChange, vehicles, fleet = null, filters = null, onFiltersChange = null, chartConfig, setChartConfig,
    correctionMode = DEFAULT_READER_MODE, correctionTarget = DEFAULT_CORRECTION_TARGET,
    presentationMode = false,
}) {
    const { units, vehicles: allVehicles, performanceCounts } = useAppContext();
    const assumptions = chartConfig.assumptions ?? DEFAULT_ASSUMPTIONS;
    const spec = SPEC_CHART_MODES[mode];
    const scatter = spec.kind === 'scatter';

    // Which vehicles: the selection, or every vehicle the filters leave (the
    // same filters as Cards, List and Table — App's). The pop-out and a Home
    // panel are handed the filters too, so they draw the same vehicles; only
    // the live chart can change them.
    const canAll = Boolean(fleet && filters);
    const canFilter = canAll && Boolean(onFiltersChange) && !presentationMode;
    const scope = canAll && specScopeOf(chartConfig, mode) === 'all' ? 'all' : 'selection';
    const { ctx: filterCtx, filtered } = useFilteredVehicles(allVehicles, filters ?? EMPTY_VEHICLE_FILTERS, performanceCounts);
    // Not keyed on `vehicles`, which App hands over as a new array each render:
    // with All, a change of axis would rebuild every row and color for nothing.
    const everyShown = useMemo(() => {
        if (!fleet) return [];
        const shown = new Set(filtered.map(v => v.id));
        return fleet.filter(v => shown.has(v.id));
    }, [fleet, filtered]);
    const plotted = scope === 'all' ? everyShown : vehicles;

    // The columns the table is showing, read as it opens: the picker lists
    // these first. The table cannot change while this is on screen.
    const [tableKeys] = useState(() => decodeVehicleTableParams(
        vehicleTableStartSearch(window.location.search, readMemory()),
    ).columns);

    // Old links named three fields differently (specChart.js currentFieldKey).
    const barKey = currentFieldKey(chartConfig.specsField);
    const xKey = scatter ? currentFieldKey(chartConfig[spec.x]) : null;
    const yKey = scatter ? currentFieldKey(chartConfig[spec.y]) : null;

    const label = useCallback(
        (col) => labeledColumn(col, assumptions, units, correctionTarget, correctionMode),
        [assumptions, units, correctionTarget, correctionMode],
    );
    const allColumns = useMemo(() => chartColumns(VEHICLE_COLUMNS).map(label), [label]);
    const offered = useMemo(
        () => (scatter ? allColumns.filter(c => isPlottableOnScatter(c) && (spec.offers?.(c) ?? true)) : allColumns),
        [allColumns, scatter, spec],
    );

    const plottedKeys = (scatter ? [xKey, yKey] : [barKey]).filter(Boolean);
    const { rows, wantsPerformance, performanceLoading } = useVehicleRows({
        keys: [...plottedKeys, ...tableKeys], only: plotted, assumptions, correctionTarget, correctionMode,
    });
    const selectedRows = useMemo(() => {
        const byId = new Map(rows.map(r => [r.id, r]));
        return plotted.map(v => byId.get(v.id)).filter(Boolean);
    }, [rows, plotted]);

    // Nothing chosen (or a key the table no longer has, or this picker does not
    // offer): open on the mode's own axes, else the first column the table
    // shows that the plotted vehicles have a value for.
    const valid = (key) => (key && vehicleColumnByKey(key) && offered.some(c => c.key === key) ? key : null);
    const fallback = defaultFieldKey(offered, tableKeys, selectedRows, { numericOnly: scatter });
    const barField = scatter ? null : (valid(barKey) ?? fallback);
    const xField = scatter ? (valid(xKey) ?? valid(spec.axes?.x) ?? fallback) : null;
    const yField = scatter
        ? (valid(yKey) ?? [spec.axes?.y, fallback, ...offered.map(c => c.key)].find(k => valid(k) && k !== xField) ?? fallback)
        : null;

    const colOf = (key) => offered.find(c => c.key === key) ?? null;
    const barCol = colOf(barField);
    const xCol = colOf(xField);
    const yCol = colOf(yField);

    // A vehicle's color is the same here as on every chart: its own (curated,
    // or the base set from its chip), the palette only filling the gaps.
    const palette = chartConfig.seriesPalette ?? DEFAULT_SERIES_PALETTE;
    const colorMap = useMemo(() => resolveChartColors(
        plotted.map(v => ({ id: v.id, created_at: v.created_at })),
        {}, palette, plotted.map(v => ({ ...v, runs: [{ id: v.id }] })),
    ), [plotted, palette]);
    const colorOf = useCallback((id) => colorMap[id], [colorMap]);

    const barPlot = useMemo(() => (barCol ? plotValues(selectedRows, barCol, units) : null), [selectedRows, barCol, units]);
    const xPlot = useMemo(() => (xCol ? plotValues(selectedRows, xCol, units) : null), [selectedRows, xCol, units]);
    const yPlot = useMemo(() => (yCol ? plotValues(selectedRows, yCol, units) : null), [selectedRows, yCol, units]);

    const [fieldsOpen, setFieldsOpen] = useRememberedOpen('spec-chart-fields', true);

    const setBar = (key) => setChartConfig(p => ({ ...p, specsField: key }));
    const setAxes = ({ x, y }) => setChartConfig(p => ({ ...p, [spec.x]: x, [spec.y]: y }));
    const setAssumptions = (next) => setChartConfig(p => ({ ...p, assumptions: next }));

    const nothingToDraw = scatter
        ? !(xPlot?.points.length && yPlot?.points.length)
        : !barPlot?.points.length;
    const plot = scatter
        ? (xCol && yCol && xPlot && yPlot && (
            <SpecsScatterView xPlot={xPlot} yPlot={yPlot} xCol={xCol} yCol={yCol} colorOf={colorOf} units={units} scope={scope}
                chartKey={mode} showMedians={chartConfig.scatterMedians ?? true} presentationMode={presentationMode} />
        ))
        : (barCol && barPlot && (
            <SpecsChartView plot={barPlot} col={barCol} colorOf={colorOf} units={units} scope={scope} presentationMode={presentationMode} />
        ));

    const main = (
        <div className="chart-main">
            {wantsPerformance && performanceLoading && <p className="text-meta">loading tested results…</p>}
            {scope === 'selection' && vehicles.length === 0 && (
                <SelectionEmptyState chart={labelForMode(mode)} extra="Or switch the sidebar to All." />
            )}
            {plot}
            {vehicles.length + plotted.length > 0 && nothingToDraw && (
                <p className="text-note spec-chart-dropped">
                    {scatter
                        ? 'No selected vehicle has a value for both fields.'
                        : 'No selected vehicle has a value for this field.'}
                </p>
            )}
        </div>
    );
    if (presentationMode) return main;

    return (
        <div className="chart-layout">
            <SpecChartSidebar
                scatter={scatter}
                scope={scope}
                canFilter={canFilter}
                onScopeChange={(next) => setChartConfig(p => ({ ...p, [spec.scopeKey]: next }))}
                selectedCount={vehicles.length}
                allVehicles={allVehicles}
                filters={filters}
                onFiltersChange={onFiltersChange}
                filterCtx={filterCtx}
                shownCount={filtered.length}
                kindSwitch={spec.kindSwitch ? <SpecChartKind mode={mode} onChange={onModeChange} /> : null}
                wholeList={Boolean(spec.offers)}
                columns={offered}
                tableKeys={tableKeys}
                units={units}
                barField={barField}
                axes={{ x: xField, y: yField }}
                onBar={setBar}
                onAxes={setAxes}
                fieldsOpen={fieldsOpen}
                onFieldsOpenChange={setFieldsOpen}
                plottedKeys={[barField, xField, yField].filter(Boolean)}
                assumptions={assumptions}
                onAssumptionsChange={setAssumptions}
                correctionMode={correctionMode}
                correctionTarget={correctionTarget}
                setChartConfig={setChartConfig}
                medians={chartConfig.scatterMedians ?? true}
                onMediansChange={(on) => setChartConfig(p => ({ ...p, scatterMedians: on }))}
            />
            {main}
        </div>
    );
}
