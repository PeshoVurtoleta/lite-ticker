/**
 * lite-ticker — Zero-dependency RAF Scheduler & Timer Manager
 */

export interface TickerOptions {
    /** Fixed timestep in ms (e.g. 16.66 for 60fps). Set to 0 for variable dt. Default: 0 */
    fixedStep?: number;
    /** Maximum dt cap in ms (tab-switch guard). Default: 100 */
    maxDt?: number;
}

/** Disposer function — call to remove a task or cancel a timer. */
export type Disposer = () => void;

/** Profiler hook — fires at frame start or frame end during active frames. */
export type FrameHook = (() => void) | null;

export class Ticker {
    /** Whether the ticker is currently running. */
    readonly running: boolean;
    /** Fixed timestep value (0 = variable dt). */
    readonly fixedStep: number;
    /** Accumulator for fixed-timestep remainder (advanced use). */
    readonly accumulator: number;
    /** Total elapsed game time in ms (excludes paused time). */
    readonly time: number;

    /**
     * Profiler hook fired at the absolute start of every active frame,
     * before dt is calculated and before any tasks or timers run.
     * Assign a function to enable; assign `null` to disable.
     * Does not fire when the ticker is paused or destroyed.
     */
    onFrameStart: FrameHook;

    /**
     * Profiler hook fired at the absolute end of every active frame,
     * after all per-frame tasks and timer callbacks have run.
     * Assign a function to enable; assign `null` to disable.
     * Does not fire when the ticker is paused or destroyed.
     */
    onFrameEnd: FrameHook;

    constructor(options?: TickerOptions);

    /** Start the ticker. Resets timestamp. Idempotent. */
    start(): void;

    /** Pause. Tasks and timers freeze. */
    pause(): void;

    /**
     * Add a per-frame task. Called every frame (or every fixed step) with dt in ms.
     * Returns no-op disposer if called after destroy.
     * @returns Disposer function to remove the task.
     */
    add(fn: (dt: number) => void): Disposer;

    /**
     * Add a task that runs exactly once on the next frame, then auto-disposes.
     * @returns Disposer function to cancel before it fires.
     */
    once(fn: (dt: number) => void): Disposer;

    /**
     * Schedule a one-shot callback after delayMs of ticker time.
     * Returns no-op disposer if called after destroy.
     */
    setTimeout(fn: () => void, delayMs: number): Disposer;

    /**
     * Schedule a repeating callback every delayMs of ticker time.
     * Returns no-op disposer if called after destroy.
     */
    setInterval(fn: () => void, delayMs: number): Disposer;

    /** Stop the ticker and clear all tasks and timers. Idempotent. */
    destroy(): void;
}

export default Ticker;
