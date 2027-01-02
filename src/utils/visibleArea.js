/**
 * The part of the screen an on-screen keyboard leaves, published for CSS.
 *
 * A phone keyboard covers the page; it does not resize it. `100vh`, `bottom: 0`
 * and a centered `inset: 0` all still mean the whole screen, so a bottom sheet
 * or a modal kept its lower part behind the keyboard, where no amount of
 * scrolling reached it. Only `visualViewport` knows what is left.
 *
 * While a keyboard is up, `<html>` carries `data-keyboard` and two lengths:
 *
 *   --visible-top   where the visible area starts (the browser pans the page to
 *                   bring the focused field into view)
 *   --visible-h     how tall it is
 *
 * With no keyboard all three are absent, and CSS falls back to the whole screen.
 * Read by `.modal-overlay`, `.popover--sheet` and `.combobox-list`.
 *
 * main.jsx imports this statically, so it stays a LEAF — see the note there.
 */

/** Less than this is the address bar sliding away, not a keyboard. */
export const KEYBOARD_MIN_PX = 120;

/**
 * @param {number} pageHeight  the layout viewport's height
 * @param {{height:number, offsetTop:number, scale:number}} viewport  a VisualViewport
 * @returns {{top:number, height:number}|null}  null when no keyboard is up
 */
export function keyboardVisibleArea(pageHeight, { height, offsetTop, scale }) {
    // `height` shrinks under a pinch zoom too; times `scale` takes that back out.
    if (pageHeight - height * scale < KEYBOARD_MIN_PX) return null;
    return { top: Math.round(offsetTop), height: Math.round(height) };
}

/** Keep the attribute and lengths in step with the keyboard. Called once, at startup. */
export function startVisibleArea() {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;

    const publish = () => {
        const area = keyboardVisibleArea(root.clientHeight, viewport);
        const wasUp = root.hasAttribute('data-keyboard');
        if (!area) {
            if (!wasUp) return;
            root.removeAttribute('data-keyboard');
            root.style.removeProperty('--visible-top');
            root.style.removeProperty('--visible-h');
            return;
        }
        root.style.setProperty('--visible-top', `${area.top}px`);
        root.style.setProperty('--visible-h', `${area.height}px`);
        if (wasUp) return;
        root.setAttribute('data-keyboard', '');
        // The overlay just got shorter around the field being typed in.
        const field = document.activeElement;
        if (field?.closest('.modal-overlay, .popover--sheet')) field.scrollIntoView({ block: 'nearest' });
    };

    viewport.addEventListener('resize', publish);
    viewport.addEventListener('scroll', publish);
}
