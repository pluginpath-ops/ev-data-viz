import { describe, it, expect } from 'vitest';
import { speedAt, positionOfSpeed, roundSpeed, formatClock, formatElapsed, sliceByClock, clockExtent, clockAtX, stopClock, startXOf, pointAtField } from '../chartPlayback';

describe('speed slider', () => {
    it('is a log scale between its ends', () => {
        expect(speedAt(0, 10, 1000)).toBeCloseTo(10);
        expect(speedAt(0.5, 10, 1000)).toBeCloseTo(100);
        expect(speedAt(1, 10, 1000)).toBeCloseTo(1000);
        expect(positionOfSpeed(100, 10, 1000)).toBeCloseTo(0.5);
    });
    it('rounds to a readable speed', () => {
        expect(roundSpeed(47.3)).toBe(50);
        expect(roundSpeed(123)).toBe(120);
        expect(roundSpeed(4567)).toBe(4600);
    });
});

describe('formatClock', () => {
    it('reads #m ##s under an hour and #h ##m from one', () => {
        expect(formatClock(0)).toBe('0m 00s');
        expect(formatClock(12.5)).toBe('12m 30s');
        expect(formatClock(135)).toBe('2h 15m');
        expect(formatClock(37, true)).toBe('0h 37m');
        expect(formatClock(-2.5)).toBe('−2m 30s');
    });
    it('words elapsed time for the subtitle', () => {
        expect(formatElapsed(12.7)).toBe('12 min');
        expect(formatElapsed(205)).toBe('3h 25m');
    });
});

describe('sliceByClock', () => {
    const pts = [
        { x: 10, y: 100, t: 0 },
        { x: 20, y: 200, t: 2 },
        { x: 30, y: 150, t: 4 },
    ];
    it('keeps points up to the clock and interpolates the head', () => {
        const out = sliceByClock(pts, 3);
        expect(out).toHaveLength(3);
        expect(out[2]).toMatchObject({ x: 25, y: 175, t: 3 });
    });
    it('is the whole series at or past its end', () => {
        expect(sliceByClock(pts, 4)).toEqual(pts);
        expect(sliceByClock(pts, 9)).toEqual(pts);
    });
    it('keeps a point with no clock', () => {
        expect(sliceByClock([{ x: 1, y: 1 }, ...pts], 0)).toHaveLength(2);
    });
    it('drops the points after the last clocked one: no time to show them at', () => {
        expect(sliceByClock([...pts, { x: 100, y: 0 }], 9)).toEqual(pts);
    });
    it('carries a point’s other fields onto the head', () => {
        const out = sliceByClock([{ x: 0, y: 0, t: 0, n: 3 }, { x: 2, y: 2, t: 2, n: 3 }], 1);
        expect(out[1].n).toBe(3);
    });
});

describe('clockExtent', () => {
    it('runs from the earliest clock (never above zero) to the last', () => {
        expect(clockExtent([{ data: [{ t: 3 }] }, { data: [{ t: 7 }, { t: null }] }], false)).toEqual({ start: 0, end: 7 });
        expect(clockExtent([{ data: [{ t: -2.5 }, { t: 7 }] }], false)).toEqual({ start: -2.5, end: 7 });
        expect(clockExtent([{ data: [{ x: 90 }, { x: 240 }] }], true)).toEqual({ start: 0, end: 240 });
    });
});

describe('clockAtX', () => {
    const pts = [{ x: 10, y: 100, t: 0 }, { x: 20, y: 80, t: 10 }, { x: 30, y: 40, t: 30 }];
    it('reads the clock between samples', () => {
        expect(clockAtX(pts, 25)).toBe(20);
        expect(clockAtX(pts, 20)).toBe(10);
    });
    it('is null for a series that never gets there, and for no stop', () => {
        expect(clockAtX(pts, 50)).toBeNull();
        expect(clockAtX(pts, null)).toBeNull();
    });
    it('puts the stop at the last series to arrive', () => {
        expect(stopClock([{ data: pts }, { data: [{ x: 10, t: 0 }, { x: 30, t: 50 }] }], 20)).toBe(25);
    });
});

describe('startXOf', () => {
    it('is the X where the clock reads zero, between samples', () => {
        expect(startXOf([{ data: [{ x: 4, t: -2 }, { x: 8, t: 2 }] }])).toBe(6);
        expect(startXOf([{ data: [{ x: 10, t: 0 }, { x: 20, t: 5 }] }])).toBe(10);
    });
    it('is null with no clock', () => {
        expect(startXOf([{ data: [{ x: 1 }] }])).toBeNull();
    });
});

describe('stop on a field other than X', () => {
    // A time-axis chart: x is minutes, s is the state of charge.
    const pts = [{ x: 0, y: 100, t: 0, s: 10 }, { x: 10, y: 80, t: 10, s: 50 }, { x: 30, y: 40, t: 30, s: 90 }];
    it('reads where SoC reaches the stop, whatever X is', () => {
        expect(clockAtX(pts, 70, 's')).toBe(20);
        expect(pointAtField(pts, 70, 's')).toEqual({ x: 20, y: 60, t: 20 });
    });
    it('puts the stop at the last series to arrive', () => {
        expect(stopClock([{ data: pts }, { data: [{ x: 0, t: 0, s: 10 }, { x: 40, t: 40, s: 90 }] }], 50, 's')).toBe(20);
    });
});
