import WithUnit from './WithUnit';

/**
 * Rain during a range test: how hard, and how much of the drive was wet. Blank
 * and "Dry" both mean no rain; the share blank means all of it.
 */
export default function RainFields({ form, setForm }) {
    const wet = form.rain === 'light' || form.rain === 'heavy';
    return (
        <>
            <select
                value={form.rain || ''}
                onChange={(e) => setForm({ ...form, rain: e.target.value })}
                className="form-input form-input"
                title="Rain costs range. Held for now, not yet corrected for."
            >
                <option value="">Rain: not recorded</option>
                <option value="none">Dry</option>
                <option value="light">Light rain</option>
                <option value="heavy">Heavy rain</option>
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
