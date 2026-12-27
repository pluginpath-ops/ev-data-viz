/**
 * What the spec chart plots, read off the vehicle table's columns (#450).
 *
 * The chart used to read the spec schema's fields directly. The table's
 * figures, tested and calculated columns do not live there — they are worked
 * out per vehicle by `buildVehicleRows` and depend on the reader's correction
 * and assumptions — so the chart now reads the same row values the cell shows,
 * and cannot disagree with the cell the reader came from.
 *
 * Everything here is pure: rows and columns in, plottable values out.
 */
import { displayNumber, formatVehicleCell, unitFor } from './vehicleTable';
import { isBlank } from './tableColumns';

/**
 * The keys the old chart saved in links (`sf`, `scx`, `scy`) that the table
 * names differently. Spec fields share a key in both (`category.field`), so
 * only the three "vehicle" fields moved.
 */
const LEGACY_KEYS = {
    'vehicle.year': 'year',
    'vehicle.socWindowKwh': 'figures.socWindowKwh',
    'vehicle.epaRangeMi': 'figures.epaRangeMi',
};

/** A saved field key as the table names it, so an old link keeps its field. */
export const currentFieldKey = (key) => LEGACY_KEYS[key] ?? key;

/** Whether a scatter can take the column: only numbers have an axis. */
export const isPlottableOnScatter = (col) => Boolean(col?.numeric);

/** The row label is what the bars are NAMED by, not something to plot. */
export const isPlottableColumn = (col) => Boolean(col) && col.key !== 'name';

/** Columns the chart offers, in the table's picker order. */
export function chartColumns(columns = [], { numericOnly = false } = {}) {
    return columns.filter(c => isPlottableColumn(c) && (!numericOnly || isPlottableOnScatter(c)));
}

/**
 * The columns the picker lists by default: those the table is showing, in the
 * table's order, plus whatever is plotted now (so the current field is never
 * hidden from the list that chooses it).
 */
export function tableScopedColumns(columns = [], visibleKeys = [], pinnedKeys = []) {
    const keep = new Set([...visibleKeys, ...pinnedKeys]);
    const byKey = new Map(columns.map(c => [c.key, c]));
    const ordered = [...visibleKeys, ...pinnedKeys.filter(k => !visibleKeys.includes(k))]
        .map(k => byKey.get(k)).filter(Boolean);
    return ordered.length ? ordered : columns.filter(c => keep.has(c.key));
}

/** Columns grouped as the table's column picker groups them, in first-seen order. */
export function groupColumns(columns = []) {
    const groups = [];
    for (const col of columns) {
        const name = col.group ?? 'Other';
        let group = groups.find(g => g.group === name);
        if (!group) groups.push(group = { group: name, columns: [] });
        group.columns.push(col);
    }
    return groups;
}

/**
 * One column over the rows given, as the chart draws it.
 *
 * `kind` is 'numeric' (bars with a length) or 'text' (a yes/no or a word,
 * which has no length — every vehicle gets the same bar with the value in it).
 * A vehicle with no value is NOT drawn and is counted in `missing`: an em dash
 * at full height would read as a measurement.
 *
 * @returns {{ kind, points: Array<{row, value, text, note, stated}>, missing: number, total: number }}
 */
export function plotValues(rows = [], col, units = 'imperial') {
    const kind = col?.numeric ? 'numeric' : 'text';
    const points = [];
    for (const row of rows) {
        const raw = row?.values?.[col?.key];
        if (isBlank(raw)) continue;
        const text = formatVehicleCell(row, col, units);
        const note = row.notes?.[col.key] ?? null;
        // A tested column's figure that came from a stated one (vehicleTable.js `stated`).
        const stated = Boolean(row.stated?.[col.key]);
        if (kind === 'numeric') {
            const value = displayNumber(col, raw, units);
            if (!Number.isFinite(value)) continue;
            points.push({ row, value, text, note, stated });
        } else {
            points.push({ row, value: null, text, note, stated });
        }
    }
    return { kind, points, missing: rows.length - points.length, total: rows.length };
}

/** The middle value (the mean of the middle two for an even count), or null for none. */
export function median(values = []) {
    const xs = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!xs.length) return null;
    const mid = Math.floor(xs.length / 2);
    return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
}

/**
 * What Charge vs Range offers to plot, by owner choice (2026-12-03): the pack,
 * the ranges, and the figures that say how fast a stop adds them. Not the
 * maker's charge specs — the charge-window column already falls back to them.
 */
const CHARGE_RANGE_KEYS = new Set([
    'charging.battery_usable_kwh',
    'figures.epaRangeMi', 'figures.epaCityMi', 'figures.epaHwyMi',
    'calc.highwayRange', 'tested.range_mi', 'tested.composite_range_mi',
    'calc.rangePerChargeMin', 'tested.charge_window_min', 'calc.timeToAdd', 'calc.avgChargeKw',
]);

/** …and every Best X-min charge window (they share the `chargeBest` scale). */
export const isChargeRangeColumn = (col) => Boolean(col) && (CHARGE_RANGE_KEYS.has(col.key) || col.scale === 'chargeBest');

/**
 * The charts the spec chart draws (SpecChart), and what each keeps in chartConfig.
 * Every mode key is frozen (chartNav.js).
 *
 *   kind          'bar' or 'scatter'
 *   field / x, y  the chartConfig keys of its column, or its two axes
 *   scopeKey      where its Vehicles: Selection | All lives; `defaultScope` when unset
 *   axes          the columns a scatter opens on; else the table's first with data
 *   offers        which columns its field picker lists; all numeric ones when absent
 *   kindSwitch    shows the Bar | Scatter switch (the two Specifications charts)
 *
 * Charge vs Range (`chargevrange`) is a scatter in Charging & Range: how long a
 * stop takes against how far a pack goes, for every vehicle the filters leave.
 */
export const SPEC_CHART_MODES = {
    specs:        { kind: 'bar', field: 'specsField', scopeKey: 'specScope', defaultScope: 'selection', kindSwitch: true },
    specscatter:  { kind: 'scatter', x: 'scatterXField', y: 'scatterYField', scopeKey: 'specScope', defaultScope: 'selection', kindSwitch: true },
    chargevrange: {
        kind: 'scatter', x: 'chargeRangeX', y: 'chargeRangeY', scopeKey: 'chargeRangeScope', defaultScope: 'all',
        axes: { x: 'tested.charge_window_min', y: 'figures.epaRangeMi' }, offers: isChargeRangeColumn,
    },
};

/** Whether the spec chart draws this mode. */
export const isSpecChartMode = (mode) => Object.hasOwn(SPEC_CHART_MODES, mode ?? '');

/** Which vehicles a spec chart plots: the reader's choice, else the mode's own. */
export const specScopeOf = (chartConfig, mode) => {
    const m = SPEC_CHART_MODES[mode];
    return m ? (chartConfig?.[m.scopeKey] ?? m.defaultScope) : 'selection';
};

/** Whether this is a spec chart plotting All — one that needs no selection to draw. */
export const plotsAll = (chartConfig, mode) => isSpecChartMode(mode) && specScopeOf(chartConfig, mode) === 'all';

/** "Highway range (mi)": the column's name and the unit its figures are shown in. */
export function axisTitle(col, units = 'imperial') {
    const unit = unitFor(col, units);
    return unit ? `${col.label} (${unit})` : col.label;
}

/** Which way is better, said in words — or null where the column has no best. */
export function betterNote(col) {
    if (col?.better === 'higher') return 'higher is better';
    if (col?.better === 'lower') return 'lower is better';
    return null;
}

/** How many vehicles dropped for a blank value, or null when none did. `scope` is 'selection' or 'all' (the vehicles the filters leave). */
export function missingNote(missing, total, scope = 'selection') {
    if (!missing) return null;
    const which = scope === 'all' ? 'shown' : 'selected';
    if (missing === total) return `None of the ${which} vehicles has a value for this.`;
    return `${missing} of ${total} ${which} ${total === 1 ? 'vehicle' : 'vehicles'} ${missing === 1 ? 'has' : 'have'} no value and ${missing === 1 ? 'is' : 'are'} not plotted.`;
}

/**
 * The column to open on when none is chosen: the first the table is showing
 * (after the row label) that at least one selected vehicle has a value for.
 */
export function defaultFieldKey(columns = [], visibleKeys = [], rows = [], { numericOnly = false } = {}) {
    const usable = chartColumns(columns, { numericOnly });
    const hasData = (col) => rows.some(r => !isBlank(r?.values?.[col.key]));
    const byKey = new Map(usable.map(c => [c.key, c]));
    const ordered = [...visibleKeys.map(k => byKey.get(k)).filter(Boolean), ...usable];
    return ordered.find(hasData)?.key ?? ordered[0]?.key ?? null;
}
