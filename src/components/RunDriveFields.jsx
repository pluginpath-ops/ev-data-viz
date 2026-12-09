import { useState } from 'react';
import WithUnit from './WithUnit';
import { speedFromTime, timeFromSpeed } from '../utils/runPace';
import {
    EFFICIENCY_UNITS, defaultEfficiencyUnit, toMiPerKwh, fromMiPerKwh,
    energyFromEfficiency, efficiencyFromEnergy,
} from '../utils/runEfficiency';
import { ENTRY_KINDS, entrySystemOf } from '../utils/entryUnits';

const round = (n, dp) => String(Math.round(n * 10 ** dp) / 10 ** dp);

/**
 * A number box that holds a value in one unit and shows it in another.
 * `toShown` / `toStored` convert; the box keeps what is typed while focused
 * and shows the converted stored value otherwise.
 */
function ConvertedInput({ value, toShown, toStored, onChange, dp = 2, unit, ...rest }) {
    const [draft, setDraft] = useState(null);
    const n = value === '' || value == null ? null : toShown(Number(value));
    const shown = n == null || !Number.isFinite(n) ? '' : round(n, dp);
    const input = (
        <input
            type="number"
            {...rest}
            value={draft ?? shown}
            onChange={(e) => {
                setDraft(e.target.value);
                const x = toStored(e.target.value);
                onChange(x == null ? '' : round(x, 6));
            }}
            onBlur={() => setDraft(null)}
            className="form-input form-input"
        />
    );
    return unit ? <WithUnit unit={unit}>{input}</WithUnit> : input;
}

/**
 * A form number held imperial and typed in the form's entry system (the metric
 * button in RunDriveFields). `label` is the field's name; the unit follows.
 */
export function EntryInput({ kind, label, field, form, setForm, units, dp = 1, ...rest }) {
    const u = ENTRY_KINDS[kind][entrySystemOf(form, units)];
    return (
        <ConvertedInput
            placeholder={label}
            unit={u.unit}
            value={form[field]}
            toShown={u.toShown}
            toStored={(x) => (x === '' || x == null ? null : u.toStored(Number(x)))}
            onChange={(v) => setForm({ ...form, [field]: v })}
            dp={dp}
            {...rest}
        />
    );
}

/**
 * Drive time as hours and minutes; the form holds total minutes. Minutes may
 * run past 60 (114 is fine). Typed text is kept while the pair has focus, then
 * re-split from the total.
 */
function DurationInput({ value, onChange, title }) {
    const [draft, setDraft] = useState(null);
    const total = value === '' || value == null ? null : Number(value);
    const split = total == null || !Number.isFinite(total)
        ? { h: '', m: '' }
        : { h: total >= 60 ? String(Math.floor(total / 60)) : '', m: String(Math.round((total % 60) * 100) / 100) };
    const { h, m } = draft ?? split;
    const update = (next) => {
        setDraft(next);
        if (next.h === '' && next.m === '') { onChange(''); return; }
        onChange(String(Number(next.h || 0) * 60 + Number(next.m || 0)));
    };
    return (
        <div
            className="field-pair"
            title={title}
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDraft(null); }}
        >
            <WithUnit unit="h">
                <input type="number" min="0" placeholder="Drive hours" value={h}
                    onChange={(e) => update({ h: e.target.value, m })} className="form-input form-input" />
            </WithUnit>
            <WithUnit unit="min">
                <input type="number" min="0" placeholder="Drive minutes" value={m}
                    onChange={(e) => update({ h, m: e.target.value })} className="form-input form-input" />
            </WithUnit>
        </div>
    );
}

/**
 * The drive's figures for a range test: set speed, average speed, drive time,
 * distance, energy and efficiency. Held imperial in the form (mi, mph, kWh,
 * mi/kWh); the metric button changes only what is typed and shown.
 *
 * Several are the same fact from two sides. Each shows the value the others
 * imply, so a curator can leave one blank to use the computed figure; if both
 * are filled the entered one is used (runPace.js, runEfficiency.js).
 */
export default function RunDriveFields({ form, setForm, units = 'imperial' }) {
    const [effUnit, setEffUnit] = useState(defaultEfficiencyUnit(units));
    const metric = entrySystemOf(form, units) === 'metric';
    const speed = ENTRY_KINDS.speed[metric ? 'metric' : 'imperial'];
    const set = (key) => (v) => setForm({ ...form, [key]: v });

    const switchSystem = () => {
        const next = metric ? 'imperial' : 'metric';
        setForm({ ...form, entrySystem: next });
        setEffUnit(defaultEfficiencyUnit(next));
    };

    const speedUnit = speed.unit;
    const effLabel = EFFICIENCY_UNITS.find(u => u.key === effUnit).label;

    const fromTime = speedFromTime(form.distanceMiles, form.driveTimeMin);
    const fromSpeed = timeFromSpeed(form.distanceMiles, form.avgSpeedMph);
    const energyFromEff = energyFromEfficiency(form.distanceMiles, form.efficiencyMiKwh);
    const effFromEnergy = fromMiPerKwh(efficiencyFromEnergy(form.distanceMiles, form.energyKwh), effUnit);

    return (
        <>
            <div className="col-span-2 flex items-center gap-2">
                <span className="text-meta">Entering in {metric ? 'metric (km, km/h, °C, m)' : 'imperial (miles, mph, °F, ft)'}</span>
                <button type="button" className="btn text-sm" onClick={switchSystem}>
                    {metric ? 'Switch to miles' : 'Switch to metric'}
                </button>
            </div>
            <EntryInput kind="speed" label="Set speed" field="speedMph" form={form} setForm={setForm} units={units}
                title="What the car was held at (cruise control setting)." />
            <div>
                <EntryInput kind="speed" label="Avg speed driven" field="avgSpeedMph" form={form} setForm={setForm} units={units}
                    title="Average speed actually driven. No test holds the set speed exactly — traffic, turnarounds and grades pull it off. Leave blank to use the speed computed from distance and drive time." />
                {fromTime != null && (
                    <p className="text-meta">
                        {speed.toShown(fromTime).toFixed(1)} {speedUnit} from distance ÷ time
                        {form.avgSpeedMph !== '' ? ' — entered value used' : ''}
                    </p>
                )}
            </div>
            <div>
                <DurationInput
                    title="How long the drive took. Leave blank to use the time computed from distance and average speed."
                    value={form.driveTimeMin} onChange={set('driveTimeMin')}
                />
                {fromSpeed != null && (
                    <p className="text-meta">{Math.round(fromSpeed)} min from distance ÷ avg speed</p>
                )}
            </div>
            <EntryInput kind="distance" label="Distance" field="distanceMiles" form={form} setForm={setForm} units={units} />
            <div>
                <WithUnit unit="kWh">
                <input
                    type="number"
                    placeholder="Energy consumed"
                    title="Energy consumed on the drive — energy out. Leave blank to use the energy computed from distance and efficiency."
                    value={form.energyKwh}
                    onChange={(e) => set('energyKwh')(e.target.value)}
                    className="form-input form-input"
                />
                </WithUnit>
                {energyFromEff != null && (
                    <p className="text-meta">
                        {energyFromEff.toFixed(2)} kWh from distance ÷ efficiency
                        {form.energyKwh !== '' ? ' — entered value used' : ' — saved as the energy'}
                    </p>
                )}
            </div>
            <div>
                <div className="flex gap-1">
                    <ConvertedInput
                        placeholder="Efficiency"
                        title="As the source states it. Leave the energy blank to compute it from this and the distance."
                        value={form.efficiencyMiKwh}
                        toShown={(m) => fromMiPerKwh(m, effUnit)}
                        toStored={(x) => toMiPerKwh(x, effUnit)}
                        onChange={set('efficiencyMiKwh')}
                    />
                    <select
                        value={effUnit}
                        onChange={(e) => setEffUnit(e.target.value)}
                        className="form-input form-input"
                        aria-label="Efficiency unit"
                    >
                        {EFFICIENCY_UNITS.map(u => <option key={u.key} value={u.key}>{u.label}</option>)}
                    </select>
                </div>
                {effFromEnergy != null && (
                    <p className="text-meta">{effFromEnergy.toFixed(effUnit === 'wh_mi' || effUnit === 'wh_km' ? 0 : 2)} {effLabel} from energy ÷ distance</p>
                )}
            </div>
        </>
    );
}
