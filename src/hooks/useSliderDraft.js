import { useRef, useState } from 'react';

/**
 * Sliders that set the value only when the reader lets go.
 *
 * For controls whose every step rebuilds something slow — the vehicle table's
 * rows for every vehicle, which the table and the spec chart redraw from. A
 * drag would otherwise rebuild once per step and lag seconds behind the thumb.
 * While dragging, `shown` holds the draft, so the slider and its value label
 * follow the thumb; the rest of the page waits for the release.
 *
 * `release` goes on each slider: pointer or touch up, a key lifted (an arrow
 * key commits each step), or focus leaving.
 *
 * @param {*} value              the committed value
 * @param {(next) => void} onCommit
 * @returns {{ shown, edit: (next) => void, release: object }}
 */
export function useSliderDraft(value, onCommit) {
    const [draft, setDraft] = useState(null);
    // The handlers below read the latest draft, not the render's.
    const draftRef = useRef(null);
    const edit = (next) => {
        draftRef.current = next;
        setDraft(next);
    };
    const commit = () => {
        const next = draftRef.current;
        if (next == null) return;
        draftRef.current = null;
        setDraft(null);
        onCommit(next);
    };
    return {
        shown: draft ?? value,
        edit,
        release: { onPointerUp: commit, onTouchEnd: commit, onKeyUp: commit, onBlur: commit },
    };
}
