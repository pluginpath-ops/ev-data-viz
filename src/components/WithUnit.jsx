/** An input with its unit to the right. */
export default function WithUnit({ unit, children }) {
    return (
        <div className="field-with-unit">
            {children}
            <span className="field-unit">{unit}</span>
        </div>
    );
}
