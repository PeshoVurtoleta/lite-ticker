/**
 * lite-ticker — Zero-dependency RAF Scheduler & Timer Manager
 *
 * Unifies requestAnimationFrame loops, game-pausable timeouts, and
 * fixed-timestep physics into a single scheduler.
 *
 * Features:
 * - Variable or fixed-timestep game loops
 * - Game-pausable setTimeout / setInterval (tied to RAF, not wall clock)
 * - once() for single-frame tasks
 * - Game time tracking (time elapsed since start, pauses excluded)
 * - Tab-switch guard (caps dt to prevent physics explosions)
 * - Profiler hooks (onFrameStart / onFrameEnd) for performance instrumentation
 * - Clean add/remove via returned disposer functions
 * - Zero dependencies
 */

export class Ticker {
    /**
     * @param {Object}  [options]
     * @param {number}  [options.fixedStep=0] Fixed timestep in ms (e.g. 16.66 for 60fps).
     *                                        Set to 0 for variable dt.
     * @param {number}  [options.maxDt=100]   Maximum dt cap in ms (tab-switch guard).
     */
    constructor({ fixedStep = 0, maxDt = 100 } = {}) {
        this.fixedStep = fixedStep;
        this.maxDt = maxDt;
        this.accumulator = 0;

        /** Total elapsed game time in ms (excludes paused time). */
        this.time = 0;

        this.running = false;
        this._lastTime = 0;
        this._rafId = null;
        this._destroyed = false;

        /** @type {Set<Function>} Per-frame task callbacks */
        this._tasks = new Set();

        /** @type {Set<{fn: Function, delay: number, elapsed: number, repeat: boolean}>} */
        this._timers = new Set();

        /**
         * Profiler hook fired at the absolute start of every active frame,
         * before dt is calculated and before any tasks or timers run.
         * Assign a function to enable; assign `null` to disable.
         * Hooks do not fire when the ticker is paused or destroyed.
         * @type {(() => void) | null}
         */
        this.onFrameStart = null;

        /**
         * Profiler hook fired at the absolute end of every active frame,
         * after all per-frame tasks and timer callbacks have run.
         * Assign a function to enable; assign `null` to disable.
         * Hooks do not fire when the ticker is paused or destroyed.
         * @type {(() => void) | null}
         */
        this.onFrameEnd = null;

        this._tick = this._tick.bind(this);
    }

    /**
     * Start the ticker. Resets the frame timestamp to prevent
     * a large delta spike after a long pause.
     */
    start() {
        if (this.running || this._destroyed) return;
        this.running = true;
        this._lastTime = performance.now();
        this._rafId = requestAnimationFrame(this._tick);
    }

    /**
     * Pause the ticker. Cancels the active rAF.
     * Timers freeze — they resume where they left off on start().
     */
    pause() {
        if (!this.running) return;
        this.running = false;
        if (this._rafId) {
            cancelAnimationFrame(this._rafId);
            this._rafId = null;
        }
    }

    /**
     * Add a per-frame task. Called every frame (or every fixed step) with dt.
     * @param {Function} fn  Callback receiving dt in ms
     * @returns {Function}   Disposer — call to remove the task
     */
    add(fn) {
        if (this._destroyed) return () => {};
        this._tasks.add(fn);
        return () => this._tasks.delete(fn);
    }

    /**
     * Add a task that runs exactly once on the next frame, then auto-disposes.
     * @param {Function} fn  Callback receiving dt in ms
     * @returns {Function}   Disposer — call to cancel before it fires
     */
    once(fn) {
        const dispose = this.add((dt) => {
            dispose();
            fn(dt);
        });
        return dispose;
    }

    /**
     * Schedule a one-shot callback after `delayMs` of ticker time.
     * Pauses with the ticker (unlike real setTimeout).
     *
     * @param {Function} fn
     * @param {number}   delayMs
     * @returns {Function} Disposer — call to cancel
     */
    setTimeout(fn, delayMs) {
        if (this._destroyed) return () => {};
        const timer = { fn, delay: delayMs, elapsed: 0, repeat: false };
        this._timers.add(timer);
        return () => this._timers.delete(timer);
    }

    /**
     * Schedule a repeating callback every `delayMs` of ticker time.
     * Pauses with the ticker.
     *
     * @param {Function} fn
     * @param {number}   delayMs
     * @returns {Function} Disposer — call to cancel
     */
    setInterval(fn, delayMs) {
        if (this._destroyed) return () => {};
        const timer = { fn, delay: delayMs, elapsed: 0, repeat: true };
        this._timers.add(timer);
        return () => this._timers.delete(timer);
    }

    /** @private */
    _tick(currentTime) {
        if (!this.running) return;

        // 🔧 Profiler Hook: Absolute start of the frame
        if (this.onFrameStart) this.onFrameStart();

        let dt = currentTime - this._lastTime;
        this._lastTime = currentTime;

        // Tab-switch guard: cap dt to prevent physics explosions
        // and accumulator spiral-of-death after long background pauses
        if (dt > this.maxDt) dt = this.fixedStep || 16.66;

        // Track total game time (excludes paused time)
        this.time += dt;

        // ── Per-frame tasks (fixed or variable timestep) ──
        if (this.fixedStep > 0) {
            this.accumulator += dt;
            while (this.accumulator >= this.fixedStep) {
                for (const task of this._tasks) task(this.fixedStep);
                this.accumulator -= this.fixedStep;
            }
        } else {
            for (const task of this._tasks) task(dt);
        }

        // ── Timers (always use actual dt) ──
        // Snapshot to avoid issues when timer callbacks add/remove timers
        for (const timer of [...this._timers]) {
            timer.elapsed += dt;
            if (timer.elapsed >= timer.delay) {
                timer.fn();
                if (timer.repeat) {
                    // Carry over remainder for drift-free intervals.
                    // If elapsed is 1050ms and delay is 1000ms, next interval
                    // starts at 50ms already accumulated — no cumulative drift.
                    timer.elapsed %= timer.delay;
                } else {
                    this._timers.delete(timer);
                }
            }
        }

        // 🔧 Profiler Hook: Absolute end of the frame (captures all timer executions too)
        if (this.onFrameEnd) this.onFrameEnd();

        this._rafId = requestAnimationFrame(this._tick);
    }

    /**
     * Stop the ticker and clear all tasks and timers.
     * Idempotent — safe to call multiple times.
     */
    destroy() {
        if (this._destroyed) return;
        this._destroyed = true;
        this.pause();
        this._tasks.clear();
        this._timers.clear();
    }
}

export default Ticker;
