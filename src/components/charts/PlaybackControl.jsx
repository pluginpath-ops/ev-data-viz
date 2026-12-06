import { useEffect, useRef, useState } from 'react';
import NumberInput from '../NumberInput';
import { speedAt, positionOfSpeed, roundSpeed, formatClock, notifyPlayback } from '../../utils/chartPlayback';

const SPEED_STEPS = 1000;

// A chart the view has destroyed can still sit in its ref; it has no canvas.
const redraw = (chartRef) => { const c = chartRef.current; if (c?.canvas) c.update('none'); };

/**
 * Play, pause, reset, a scrubber and a speed slider for a chart's playback
 * (useChartPlayback). Speed is a log scale between `minSpeed` and `maxSpeed`:
 * 100× plays a minute of the clock in 0.6 s.
 *
 * Sits under the plot, outside the frame, so an exported image never carries
 * it; the frame's subtitle carries the clock instead (PlaybackStamp). Shown
 * in presentation too, where a race is most likely to be shown.
 */
export default function PlaybackControl({ playback, chartRef, minSpeed, maxSpeed, defaultSpeed, startField, stopOptions = null, xAxis = null }) {
    const { stateRef, setEngaged } = playback;
    const [phase, setPhase] = useState('idle');   // idle | playing | paused
    const [now, setNow] = useState(0);
    const [extent, setExtent] = useState({ start: 0, end: 0 });
    const [speed, setSpeed] = useState(defaultSpeed);
    // Where the timing stops; null is the whole curve. Playback runs on past
    // it, faded, as it begins before the start. With `stopOptions` (what the
    // view's points carry, whatever its X axis) the stop is one of those, SoC
    // or range; without, it is a value on the X axis, which is the clock.
    // `edited` is undefined until the reader types: then the option's
    // fallback (80% SoC) stands, and a cleared box is null, no stop.
    const [which, setWhich] = useState(0);
    const opt = stopOptions?.[Math.min(which, stopOptions.length - 1)] ?? null;
    const [edited, setStopAt] = useState(undefined);
    const stopAt = edited === undefined ? (opt?.fallback ?? null) : edited;
    const extentRef = useRef(extent);
    // The extent follows the stop: redraw even when idle.
    useEffect(() => {
        const st = stateRef.current;
        st.stopX = stopAt;
        st.stopKey = opt?.key ?? 'x';
        // A line on the plot only where the stop is on the X axis.
        st.stopLine = opt == null || opt.xAxis === xAxis;
        redraw(chartRef);
        notifyPlayback(st);
    }, [stopAt, opt, xAxis, stateRef, chartRef]);
    const xTitle = chartRef.current?.options?.scales?.x?.title?.text;
    const stopUnit = opt ? opt.unit : (typeof xTitle === 'string' ? xTitle.match(/\(([^)]+)\)\s*$/)?.[1] : null);
    const speedRef = useRef(speed);
    useEffect(() => { speedRef.current = speed; }, [speed]);

    // The chart reports where its series start and end, each time it updates.
    useEffect(() => {
        const st = stateRef.current;
        st.onExtent = (e) => {
            const was = extentRef.current;
            if (e.start === was.start && e.end === was.end && e.stop === was.stop) return;
            extentRef.current = e;
            setExtent(e);
        };
        redraw(chartRef);
        return () => {
            st.onExtent = null;
            // Leaving: the chart is drawn whole again.
            st.stopX = null;
            if (st.active) { st.active = false; st.now = 0; setEngaged(false); redraw(chartRef); notifyPlayback(st); }
        };
    }, [stateRef, chartRef, setEngaged]);

    const seek = (t) => {
        stateRef.current.now = t;
        setNow(t);
        redraw(chartRef);
        notifyPlayback(stateRef.current);
    };

    // The frame loop, while playing.
    useEffect(() => {
        if (phase !== 'playing') return undefined;
        let raf, last = null;
        const tick = (ts) => {
            const dt = last == null ? 0 : ts - last;
            last = ts;
            const { start, end } = extentRef.current;
            const t = stateRef.current.now + dt * speedRef.current / 60000;
            // An empty extent is a chart still being built.
            if (end > start && t >= end) { seek(end); setPhase('paused'); return; }
            seek(end > start ? t : start);
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    // seek reads only refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase]);

    const engage = () => {
        if (!stateRef.current.active) { stateRef.current.active = true; setEngaged(true); notifyPlayback(stateRef.current); }
    };
    const play = () => {
        engage();
        if (phase === 'idle' || now >= extentRef.current.end) seek(extentRef.current.start);
        setPhase('playing');
    };
    const reset = () => {
        setPhase('idle');
        stateRef.current.active = false;
        setEngaged(false);
        seek(0);
    };
    const scrub = (t) => {
        engage();
        if (phase === 'idle') setPhase('paused');
        seek(t);
    };

    const shownSpeed = roundSpeed(speed);
    // One unit for the clock and its end, whichever is longer.
    const hours = Math.max(-extent.start, extent.end) >= 60;
    return (
        <div className={`race-mode playback-control${phase !== 'idle' ? ' is-on' : ''}`}>
            <div className="flex items-center gap-2.5">
                <div className="playback-track">
                    <input type="range" className="playback-scrubber" aria-label="Playback time"
                        min={extent.start} max={extent.end > extent.start ? extent.end : extent.start + 1} step="any"
                        value={Math.min(Math.max(now, extent.start), extent.end)}
                        onChange={e => scrub(Number(e.target.value))} />
                    {[['Start', 0], ['Stop', extent.stop]].map(([name, at]) => {
                        const span = extent.end - extent.start;
                        if (at == null || span <= 0 || at < extent.start || at > extent.end) return null;
                        return <span key={name} className="playback-mark" aria-hidden="true"
                            style={{ '--at': (at - extent.start) / span }}
                            title={`${name}: ${formatClock(at, hours)}`} />;
                    })}
                </div>
                <span className="playback-clock">
                    {formatClock(now, hours)}{extent.end > 0 && ` / ${formatClock(extent.end, hours)}`}
                </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
                <button type="button" className="btn btn-toggle playback-play"
                    onClick={phase === 'playing' ? () => setPhase('paused') : play}
                    aria-label={phase === 'playing' ? 'Pause' : 'Play'}>
                    {phase === 'playing' ? '❚❚ Pause' : '▶ Play'}
                </button>
                <button type="button" className="btn btn-toggle" onClick={reset} disabled={phase === 'idle'}
                    aria-label="Reset" title="Reset: show the whole chart again">
                    ↺
                </button>
                {startField && <span className="flex items-center gap-1.5">{startField}</span>}
                <label className="flex items-center gap-1.5 ml-auto" title={`Mark the scrubber where ${opt ? opt.name : `the X axis${typeof xTitle === 'string' ? ` (${xTitle})` : ''}`} reaches this value, and fade each curve after it. Blank marks nothing.`}>
                    <span className="text-label">Stop at</span>
                    {stopOptions && (
                        <select className="form-input playback-stop-kind" aria-label="Stop at SoC or range" value={which}
                            onChange={e => { setWhich(Number(e.target.value)); setStopAt(undefined); }}>
                            {stopOptions.map((o, i) => <option key={o.key} value={i}>{o.name}</option>)}
                        </select>
                    )}
                    <NumberInput className="form-input playback-stop-input" value={stopAt} allowEmpty
                        step="any" placeholder="none"
                        onChange={setStopAt} aria-label="Stop playback at this value" />
                    {stopUnit && <span className="text-label">{stopUnit}</span>}
                </label>
                <label className="flex items-center gap-1.5" title={`How fast the clock runs: ${shownSpeed}× real time`}>
                    <span className="text-label">Speed</span>
                    <input type="range" className="playback-speed-slider"
                        min={0} max={SPEED_STEPS} step={1}
                        value={Math.round(positionOfSpeed(speed, minSpeed, maxSpeed) * SPEED_STEPS)}
                        onChange={e => setSpeed(roundSpeed(speedAt(Number(e.target.value) / SPEED_STEPS, minSpeed, maxSpeed)))} />
                    <span className="playback-clock">{shownSpeed.toLocaleString()}×</span>
                </label>
            </div>
        </div>
    );
}
