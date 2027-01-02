import { describe, it, expect } from 'vitest';
import { keyboardVisibleArea } from '../visibleArea';

describe('keyboardVisibleArea', () => {
    it('is null with no keyboard', () => {
        expect(keyboardVisibleArea(664, { height: 664, offsetTop: 0, scale: 1 })).toBeNull();
    });

    it('ignores the address bar sliding away', () => {
        expect(keyboardVisibleArea(750, { height: 664, offsetTop: 0, scale: 1 })).toBeNull();
    });

    it('reports what the keyboard leaves, where the browser panned to', () => {
        expect(keyboardVisibleArea(664, { height: 340.4, offsetTop: 119.6, scale: 1 }))
            .toEqual({ top: 120, height: 340 });
    });

    it('does not take a pinch zoom for a keyboard', () => {
        expect(keyboardVisibleArea(664, { height: 332, offsetTop: 90, scale: 2 })).toBeNull();
    });

    it('still sees a keyboard on a zoomed page', () => {
        expect(keyboardVisibleArea(664, { height: 170, offsetTop: 90, scale: 2 }))
            .toEqual({ top: 90, height: 170 });
    });
});
