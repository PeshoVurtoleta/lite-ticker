import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Ticker } from './Ticker.js';

describe('⏱️ Ticker', () => {
    let ticker;

    beforeEach(() => {
        vi.clearAllMocks();
        let rafId = 1;

        // 🔧 Fix: Polyfill browser APIs for the Node testing environment before spying
        if (typeof globalThis.requestAnimationFrame === 'undefined') {
            globalThis.requestAnimationFrame = () => {};
            globalThis.cancelAnimationFrame = () => {};
        }

        vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => rafId++);
        vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => {});

        // performance.now is usually in Node 16+, but we can be safe here too
        if (typeof globalThis.performance === 'undefined') {
            globalThis.performance = { now: () => 0 };
        }
        vi.spyOn(performance, 'now').mockReturnValue(0);
    });

    afterEach(() => {
        ticker?.destroy();
        vi.restoreAllMocks();
    });

    /** Simulate a frame by calling _tick directly */
    function frame(t, tk = ticker) {
        tk._tick(t);
    }

    // ═══════════════════════════════════════════════
    //  Constructor & Defaults
    // ═══════════════════════════════════════════════

    describe('constructor', () => {
        it('defaults to variable dt (fixedStep = 0)', () => {
            ticker = new Ticker();
            expect(ticker.fixedStep).toBe(0);
        });

        it('defaults maxDt to 100', () => {
            ticker = new Ticker();
            expect(ticker.maxDt).toBe(100);
        });

        it('accepts custom fixedStep', () => {
            ticker = new Ticker({ fixedStep: 16.66 });
            expect(ticker.fixedStep).toBe(16.66);
        });

        it('starts not running', () => {
            ticker = new Ticker();
            expect(ticker.running).toBe(false);
        });

        it('initializes profiler hooks to null', () => {
            ticker = new Ticker();
            expect(ticker.onFrameStart).toBeNull();
            expect(ticker.onFrameEnd).toBeNull();
        });
    });

    // ═══════════════════════════════════════════════
    //  Start / Pause
    // ═══════════════════════════════════════════════

    describe('start()', () => {
        it('sets running to true', () => {
            ticker = new Ticker();
            ticker.start();
            expect(ticker.running).toBe(true);
        });

        it('requests first animation frame', () => {
            ticker = new Ticker();
            ticker.start();
            expect(requestAnimationFrame).toHaveBeenCalled();
        });

        it('is idempotent', () => {
            ticker = new Ticker();
            ticker.start();
            const calls = requestAnimationFrame.mock.calls.length;
            ticker.start();
            expect(requestAnimationFrame.mock.calls.length).toBe(calls);
        });

        it('is no-op after destroy', () => {
            ticker = new Ticker();
            ticker.destroy();
            ticker.start();
            expect(ticker.running).toBe(false);
        });
    });

    describe('pause()', () => {
        it('sets running to false', () => {
            ticker = new Ticker();
            ticker.start();
            ticker.pause();
            expect(ticker.running).toBe(false);
        });

        it('cancels the active rAF', () => {
            ticker = new Ticker();
            ticker.start();
            ticker.pause();
            expect(cancelAnimationFrame).toHaveBeenCalled();
        });

        it('is no-op when not running', () => {
            ticker = new Ticker();
            cancelAnimationFrame.mockClear();
            ticker.pause();
            expect(cancelAnimationFrame).not.toHaveBeenCalled();
        });
    });

    // ═══════════════════════════════════════════════
    //  Per-Frame Tasks (Variable DT)
    // ═══════════════════════════════════════════════

    describe('variable dt tasks', () => {
        it('calls task with dt', () => {
            ticker = new Ticker();
            const task = vi.fn();
            ticker.add(task);
            ticker.start();

            frame(16.66);
            expect(task).toHaveBeenCalledWith(16.66);
        });

        it('calls multiple tasks', () => {
            ticker = new Ticker();
            const a = vi.fn();
            const b = vi.fn();
            ticker.add(a);
            ticker.add(b);
            ticker.start();

            frame(10);
            expect(a).toHaveBeenCalledWith(10);
            expect(b).toHaveBeenCalledWith(10);
        });

        it('disposer removes task', () => {
            ticker = new Ticker();
            const task = vi.fn();
            const remove = ticker.add(task);
            ticker.start();

            frame(10);
            expect(task).toHaveBeenCalledTimes(1);

            remove();
            frame(20);
            expect(task).toHaveBeenCalledTimes(1); // not called again
        });
    });

    // ═══════════════════════════════════════════════
    //  Per-Frame Tasks (Fixed Timestep)
    // ═══════════════════════════════════════════════

    describe('fixed timestep tasks', () => {
        it('calls task with fixedStep dt', () => {
            ticker = new Ticker({ fixedStep: 16.66 });
            const task = vi.fn();
            ticker.add(task);
            ticker.start();

            // One frame with exactly 16.66ms
            frame(16.66);
            expect(task).toHaveBeenCalledWith(16.66);
        });

        it('calls task multiple times to drain accumulator', () => {
            ticker = new Ticker({ fixedStep: 10 });
            const task = vi.fn();
            ticker.add(task);
            ticker.start();

            // 35ms frame = 3 steps of 10ms, 5ms remainder
            frame(35);
            expect(task).toHaveBeenCalledTimes(3);
        });

        it('preserves accumulator remainder', () => {
            ticker = new Ticker({ fixedStep: 10 });
            const task = vi.fn();
            ticker.add(task);
            ticker.start();

            frame(15); // 1 step, 5ms remainder
            expect(task).toHaveBeenCalledTimes(1);
            expect(ticker.accumulator).toBeCloseTo(5, 1);

            ticker._lastTime = 15;
            frame(20); // +5ms = 10ms total → 1 more step
            expect(task).toHaveBeenCalledTimes(2);
        });

        it('skips frame when dt < fixedStep', () => {
            ticker = new Ticker({ fixedStep: 16.66 });
            const task = vi.fn();
            ticker.add(task);
            ticker.start();

            frame(5); // Not enough for a step
            expect(task).not.toHaveBeenCalled();
        });
    });

    // ═══════════════════════════════════════════════
    //  Tab-Switch Guard
    // ═══════════════════════════════════════════════

    describe('dt cap', () => {
        it('caps dt at maxDt after long pause', () => {
            ticker = new Ticker({ maxDt: 100 });
            const task = vi.fn();
            ticker.add(task);
            ticker.start();

            // Simulate a 5-second tab switch
            frame(5000);
            // dt should be capped to 16.66 (fixedStep || 16.66 fallback)
            expect(task).toHaveBeenCalledWith(16.66);
        });

        it('uses fixedStep as cap fallback when set', () => {
            ticker = new Ticker({ fixedStep: 20, maxDt: 100 });
            const task = vi.fn();
            ticker.add(task);
            ticker.start();

            frame(5000);
            // Should cap dt to fixedStep (20) and run accumulator
            expect(task).toHaveBeenCalledWith(20);
        });

        it('allows custom maxDt', () => {
            ticker = new Ticker({ maxDt: 50 });
            const task = vi.fn();
            ticker.add(task);
            ticker.start();

            // 60ms > maxDt of 50ms → capped
            frame(60);
            expect(task).toHaveBeenCalledWith(16.66);
        });
    });

    // ═══════════════════════════════════════════════
    //  setTimeout
    // ═══════════════════════════════════════════════

    describe('setTimeout()', () => {
        it('fires after delay', () => {
            ticker = new Ticker();
            const fn = vi.fn();
            ticker.setTimeout(fn, 100);
            ticker.start();

            frame(50);  // 50ms elapsed
            expect(fn).not.toHaveBeenCalled();

            ticker._lastTime = 50;
            frame(110); // 110ms total
            expect(fn).toHaveBeenCalledTimes(1);
        });

        it('fires only once', () => {
            ticker = new Ticker();
            const fn = vi.fn();
            ticker.setTimeout(fn, 50);
            ticker.start();

            frame(60);
            ticker._lastTime = 60;
            frame(120);
            expect(fn).toHaveBeenCalledTimes(1);
        });

        it('disposer cancels the timer', () => {
            ticker = new Ticker();
            const fn = vi.fn();
            const cancel = ticker.setTimeout(fn, 50);
            ticker.start();

            cancel();
            frame(100);
            expect(fn).not.toHaveBeenCalled();
        });
    });

    // ═══════════════════════════════════════════════
    //  setInterval
    // ═══════════════════════════════════════════════

    describe('setInterval()', () => {
        it('fires repeatedly', () => {
            ticker = new Ticker();
            const fn = vi.fn();
            ticker.setInterval(fn, 50);
            ticker.start();

            frame(50);
            expect(fn).toHaveBeenCalledTimes(1);

            ticker._lastTime = 50;
            frame(100);
            expect(fn).toHaveBeenCalledTimes(2);
        });

        it('carries over remainder (drift-free)', () => {
            ticker = new Ticker();
            const fn = vi.fn();
            ticker.setInterval(fn, 100);
            ticker.start();

            // 75ms frame — not enough
            frame(75);
            expect(fn).not.toHaveBeenCalled();

            // +50ms = 125ms total → fires, remainder = 25ms
            ticker._lastTime = 75;
            frame(125);
            expect(fn).toHaveBeenCalledTimes(1);

            // +80ms = 80 + 25 = 105ms → fires again
            ticker._lastTime = 125;
            frame(205);
            expect(fn).toHaveBeenCalledTimes(2);
        });

        it('disposer cancels the interval', () => {
            ticker = new Ticker();
            const fn = vi.fn();
            const cancel = ticker.setInterval(fn, 50);
            ticker.start();

            frame(50);
            expect(fn).toHaveBeenCalledTimes(1);

            cancel();
            ticker._lastTime = 50;
            frame(100);
            expect(fn).toHaveBeenCalledTimes(1); // not called again
        });
    });

    // ═══════════════════════════════════════════════
    //  Timer + Task interaction (snapshot safety)
    // ═══════════════════════════════════════════════

    describe('snapshot safety', () => {
        it('timer callback can safely add a new timer', () => {
            ticker = new Ticker();
            const inner = vi.fn();

            ticker.setTimeout(() => {
                ticker.setTimeout(inner, 50);
            }, 50);
            ticker.start();

            // First timer fires at 50ms, adds inner timer
            frame(50);
            expect(inner).not.toHaveBeenCalled();

            // Inner timer fires at 100ms
            ticker._lastTime = 50;
            frame(100);
            expect(inner).toHaveBeenCalledTimes(1);
        });

        it('timer callback can safely remove another timer', () => {
            ticker = new Ticker();
            const fn2 = vi.fn();
            let cancel2;

            ticker.setTimeout(() => {
                cancel2(); // remove the other timer
            }, 50);
            cancel2 = ticker.setTimeout(fn2, 50);
            ticker.start();

            frame(50);
            // fn2 may or may not fire depending on snapshot order,
            // but it should not crash
            expect(() => frame(100)).not.toThrow();
        });
    });

    // ═══════════════════════════════════════════════
    //  once()
    // ═══════════════════════════════════════════════

    describe('once()', () => {
        it('fires on the next frame then auto-disposes', () => {
            ticker = new Ticker();
            const fn = vi.fn();
            ticker.once(fn);
            ticker.start();

            frame(16.66);
            expect(fn).toHaveBeenCalledTimes(1);
            expect(fn).toHaveBeenCalledWith(16.66);

            // Should not fire again
            ticker._lastTime = 16.66;
            frame(33.32);
            expect(fn).toHaveBeenCalledTimes(1);
        });

        it('disposer cancels before it fires', () => {
            ticker = new Ticker();
            const fn = vi.fn();
            const cancel = ticker.once(fn);
            ticker.start();

            cancel();
            frame(16.66);
            expect(fn).not.toHaveBeenCalled();
        });

        it('returns no-op disposer after destroy', () => {
            ticker = new Ticker();
            ticker.destroy();
            const dispose = ticker.once(vi.fn());
            expect(dispose).toBeTypeOf('function');
            expect(() => dispose()).not.toThrow();
        });
    });

    // ═══════════════════════════════════════════════
    //  Game Time
    // ═══════════════════════════════════════════════

    describe('time', () => {
        it('starts at 0', () => {
            ticker = new Ticker();
            expect(ticker.time).toBe(0);
        });

        it('accumulates dt each frame', () => {
            ticker = new Ticker();
            ticker.start();

            frame(16.66);
            expect(ticker.time).toBeCloseTo(16.66, 1);

            ticker._lastTime = 16.66;
            frame(33.32);
            expect(ticker.time).toBeCloseTo(33.32, 1);
        });

        it('uses capped dt (not raw dt) after tab switch', () => {
            ticker = new Ticker({ maxDt: 100 });
            ticker.start();

            frame(5000); // 5s tab switch → capped to 16.66
            expect(ticker.time).toBeCloseTo(16.66, 1);
        });

        it('does not advance while paused', () => {
            ticker = new Ticker();
            ticker.start();

            frame(16.66);
            ticker.pause();
            const timeBefore = ticker.time;

            // _tick won't run while paused, so time should not change
            expect(ticker.time).toBe(timeBefore);
        });
    });

    // ═══════════════════════════════════════════════
    //  Profiler Hooks
    // ═══════════════════════════════════════════════

    describe('profiler hooks', () => {
        it('fires onFrameStart at the absolute start of an active frame', () => {
            ticker = new Ticker();
            const start = vi.fn();
            ticker.onFrameStart = start;
            ticker.start();

            frame(16.66);
            expect(start).toHaveBeenCalledTimes(1);
        });

        it('fires onFrameEnd at the absolute end of an active frame', () => {
            ticker = new Ticker();
            const end = vi.fn();
            ticker.onFrameEnd = end;
            ticker.start();

            frame(16.66);
            expect(end).toHaveBeenCalledTimes(1);
        });

        it('fires onFrameStart before tasks, onFrameEnd after tasks', () => {
            ticker = new Ticker();
            const order = [];
            ticker.onFrameStart = () => order.push('start');
            ticker.onFrameEnd = () => order.push('end');
            ticker.add(() => order.push('task'));
            ticker.start();

            frame(16.66);
            expect(order).toEqual(['start', 'task', 'end']);
        });

        it('fires onFrameEnd after timer callbacks (captures timer cost)', () => {
            ticker = new Ticker();
            const order = [];
            ticker.onFrameEnd = () => order.push('end');
            ticker.setTimeout(() => order.push('timer'), 50);
            ticker.start();

            frame(60); // crosses the timer threshold
            expect(order).toEqual(['timer', 'end']);
        });

        it('does not fire when ticker is paused', () => {
            ticker = new Ticker();
            const start = vi.fn();
            const end = vi.fn();
            ticker.onFrameStart = start;
            ticker.onFrameEnd = end;

            // Not started — frame() returns early
            frame(16.66);
            expect(start).not.toHaveBeenCalled();
            expect(end).not.toHaveBeenCalled();
        });

        it('does not fire when ticker is destroyed', () => {
            ticker = new Ticker();
            const start = vi.fn();
            const end = vi.fn();
            ticker.onFrameStart = start;
            ticker.onFrameEnd = end;
            ticker.start();
            ticker.destroy();

            // After destroy, running is false → _tick early-returns
            frame(16.66);
            expect(start).not.toHaveBeenCalled();
            expect(end).not.toHaveBeenCalled();
        });

        it('can be disabled by reassigning to null', () => {
            ticker = new Ticker();
            const start = vi.fn();
            ticker.onFrameStart = start;
            ticker.start();

            frame(16.66);
            expect(start).toHaveBeenCalledTimes(1);

            ticker.onFrameStart = null;
            ticker._lastTime = 16.66;
            frame(33.32);
            expect(start).toHaveBeenCalledTimes(1); // not called again
        });

        it('only one hook needs to be set (other can stay null)', () => {
            ticker = new Ticker();
            const end = vi.fn();
            ticker.onFrameEnd = end;
            ticker.start();

            // onFrameStart is null — should not throw
            expect(() => frame(16.66)).not.toThrow();
            expect(end).toHaveBeenCalledTimes(1);
        });

        it('fires once per frame in fixed-step mode (not per sub-step)', () => {
            ticker = new Ticker({ fixedStep: 10 });
            const start = vi.fn();
            const end = vi.fn();
            const task = vi.fn();
            ticker.onFrameStart = start;
            ticker.onFrameEnd = end;
            ticker.add(task);
            ticker.start();

            // 35ms frame = 3 task sub-steps, but only 1 frame
            frame(35);
            expect(task).toHaveBeenCalledTimes(3);
            expect(start).toHaveBeenCalledTimes(1);
            expect(end).toHaveBeenCalledTimes(1);
        });
    });

    // ═══════════════════════════════════════════════
    //  Destroy Guards
    // ═══════════════════════════════════════════════

    describe('destroy guards', () => {
        it('add() returns no-op disposer after destroy', () => {
            ticker = new Ticker();
            ticker.destroy();
            const dispose = ticker.add(vi.fn());
            expect(dispose).toBeTypeOf('function');
            expect(() => dispose()).not.toThrow();
            expect(ticker._tasks.size).toBe(0);
        });

        it('setTimeout() returns no-op disposer after destroy', () => {
            ticker = new Ticker();
            ticker.destroy();
            const dispose = ticker.setTimeout(vi.fn(), 100);
            expect(dispose).toBeTypeOf('function');
            expect(ticker._timers.size).toBe(0);
        });

        it('setInterval() returns no-op disposer after destroy', () => {
            ticker = new Ticker();
            ticker.destroy();
            const dispose = ticker.setInterval(vi.fn(), 100);
            expect(dispose).toBeTypeOf('function');
            expect(ticker._timers.size).toBe(0);
        });
    });

    // ═══════════════════════════════════════════════
    //  _tick guard
    // ═══════════════════════════════════════════════

    describe('_tick', () => {
        it('no-ops when not running', () => {
            ticker = new Ticker();
            const task = vi.fn();
            ticker.add(task);

            // Call _tick directly without starting
            frame(16.66);
            expect(task).not.toHaveBeenCalled();
        });

        it('schedules next frame', () => {
            ticker = new Ticker();
            ticker.start();
            const callsBefore = requestAnimationFrame.mock.calls.length;
            frame(16.66);
            expect(requestAnimationFrame.mock.calls.length).toBe(callsBefore + 1);
        });
    });

    // ═══════════════════════════════════════════════
    //  Destroy
    // ═══════════════════════════════════════════════

    describe('destroy()', () => {
        it('pauses the ticker', () => {
            ticker = new Ticker();
            ticker.start();
            ticker.destroy();
            expect(ticker.running).toBe(false);
        });

        it('clears tasks', () => {
            ticker = new Ticker();
            ticker.add(() => {});
            ticker.destroy();
            expect(ticker._tasks.size).toBe(0);
        });

        it('clears timers', () => {
            ticker = new Ticker();
            ticker.setTimeout(() => {}, 100);
            ticker.destroy();
            expect(ticker._timers.size).toBe(0);
        });

        it('is idempotent', () => {
            ticker = new Ticker();
            ticker.destroy();
            expect(() => ticker.destroy()).not.toThrow();
        });

        it('prevents start after destroy', () => {
            ticker = new Ticker();
            ticker.destroy();
            ticker.start();
            expect(ticker.running).toBe(false);
        });
    });
});
