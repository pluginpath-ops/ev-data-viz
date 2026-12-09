import WithUnit from './WithUnit';

/**
 * Rain during a range test: how hard (or just a wet road), and how much of the drive was wet. Blank
 * and "Dry" both mean no rain; the share blank means all of it.
 */
export const RAIN_LABELS = { none: 'Dry', wet_road: 'Wet road', light: 'Light rain', heavy: 'Heavy rain' };
export const isWet = (rain) => rain === 'wet_road' || rain === 'light' || rain === 'heavy';

export default function RainFields({ form, setForm }) {
    const wet = isWet(form.rain);
    return (
        <>
            <select
                value={form.rain || ''}
                onChange={(e) => setForm({ ...form, rain: e.target.value })}
                className="form-input form-input"
                title="Rain costs range. Held for now, not yet corrected for."
            >
                <option value="">Rain: not recorded</option>
                {Object.entries(RAIN_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
            <WithUnit unit="%">
                <input
                    type="number" min="0" max="100"
                    placeholder="Share of drive wet"
                    title="How much of the drive was in rain. Blank means all of it."
                    value={form.rainSharePct}
                    disabled={!wet}
                    onChange={(e) => setForm({ ...form, rainSharePct: e.target.value })}
                    className="form-input form-input"
                />
            </WithUnit>
        </>
    );
}
