# @zakkster/lite-ticker

[![npm version](https://img.shields.io/npm/v/@zakkster/lite-ticker.svg?style=for-the-badge&color=latest)](https://www.npmjs.com/package/@zakkster/lite-ticker)
[![npm bundle size](https://img.shields.io/bundlephobia/minzip/@zakkster/lite-ticker?style=for-the-badge)](https://bundlephobia.com/result?p=@zakkster/lite-ticker)
[![npm downloads](https://img.shields.io/npm/dm/@zakkster/lite-ticker?style=for-the-badge&color=blue)](https://www.npmjs.com/package/@zakkster/lite-ticker)
[![npm total downloads](https://img.shields.io/npm/dt/@zakkster/lite-ticker?style=for-the-badge&color=blue)](https://www.npmjs.com/package/@zakkster/lite-ticker)
![TypeScript](https://img.shields.io/badge/TypeScript-Types-informational)
![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](https://opensource.org/licenses/MIT)

A zero-dependency RAF scheduler with game-pausable timers and optional fixed-timestep physics.

One `requestAnimationFrame` loop to rule them all — per-frame tasks, timeouts, and intervals that pause when the game pauses and don't explode after a tab switch.

## Features

- **Variable or fixed-timestep loops** — choose per game
- **Game-pausable setTimeout / setInterval** — tied to RAF, not wall clock
- **Tab-switch guard** — caps dt to prevent physics explosions after background
- **Profiler hooks** — `onFrameStart` / `onFrameEnd` for performance instrumentation
- **Disposer pattern** — every add/setTimeout/setInterval returns a cleanup function
- **Snapshot-safe timer iteration** — callbacks can safely add/remove timers mid-frame
- **Zero dependencies, < 1 KB**

## Installation

```bash
npm install @zakkster/lite-ticker
```

## Quick Start

```javascript
import { Ticker } from '@zakkster/lite-ticker';

const ticker = new Ticker();

// Add a per-frame task (receives dt in ms)
const removeUpdate = ticker.add((dt) => {
    player.x += player.vx * (dt / 1000);
});

// Game-pausable timeout (freezes when ticker is paused)
const cancelCountdown = ticker.setTimeout(() => {
    console.log('3 seconds of GAME TIME have passed');
}, 3000);

ticker.start();

// Later: pause (all tasks and timers freeze)
ticker.pause();

// Resume (no delta spike — timestamp resets)
ticker.start();

// Clean up
removeUpdate();
cancelCountdown();
ticker.destroy();
```

## Options

```javascript
const ticker = new Ticker({
    fixedStep: 16.66, // Fixed timestep in ms (0 = variable dt, default)
    maxDt: 100,       // Tab-switch dt cap in ms (default: 100)
});
```

## API

### Lifecycle

| Method | Description |
|--------|-------------|
| `.start()` | Start the loop. Resets timestamp. Idempotent. |
| `.pause()` | Pause. Tasks and timers freeze. |
| `.destroy()` | Stop and clear everything. Idempotent. |

### Per-Frame Tasks

```javascript
const remove = ticker.add((dt) => {
    // dt is in ms — either variable or fixedStep
    physics.update(dt);
    renderer.draw();
});

remove(); // stop receiving frames
```

### Timers

```javascript
// One-shot (like setTimeout but game-pausable)
const cancel = ticker.setTimeout(() => {
    showModal('Game Over');
}, 5000);

// Repeating (like setInterval but game-pausable)
const stop = ticker.setInterval(() => {
    spawnEnemy();
}, 2000);

cancel(); // cancel before it fires
stop();   // stop the interval
```

## Fixed Timestep

For deterministic physics, use `fixedStep`:

```javascript
const ticker = new Ticker({ fixedStep: 16.66 }); // 60 updates/sec

ticker.add((dt) => {
    // dt is always 16.66, regardless of frame rate.
    // If a frame takes 33ms, this runs twice.
    // If a frame takes 8ms, this doesn't run (accumulator < step).
    body.velocity.y += GRAVITY * dt;
    body.position.y += body.velocity.y * dt;
});
```

The accumulator pattern prevents the "spiral of death" — if the game can't keep up, the dt cap kicks in and frames are skipped rather than endlessly catching up.

## Tab-Switch Guard

When a user switches tabs and comes back 5 seconds later, the raw `dt` would be 5000ms. Without a guard, physics objects teleport across the screen and timers fire all at once.

lite-ticker caps `dt` at `maxDt` (default: 100ms). After the cap, `dt` falls back to `fixedStep` (or 16.66ms if variable), producing one normal-looking frame instead of a physics explosion.

## Profiler Hooks

Two optional hooks let you instrument frame timing without modifying your tasks:

- **`onFrameStart`** — fires at the absolute start of every active frame, *before* dt is calculated and *before* any tasks or timers run.
- **`onFrameEnd`** — fires at the absolute end of every active frame, *after* all tasks and timer callbacks have run. This means it captures the full cost of the frame, including any work triggered by `setTimeout` / `setInterval`.

Both default to `null` (zero overhead when unused). Hooks do not fire while the ticker is paused or destroyed.

```javascript
const ticker = new Ticker();

// Use the browser Performance API to record frame work
ticker.onFrameStart = () => performance.mark('frame-start');
ticker.onFrameEnd = () => {
    performance.mark('frame-end');
    performance.measure('frame', 'frame-start', 'frame-end');
};

ticker.start();

// Or roll your own:
let frames = 0;
ticker.onFrameEnd = () => { frames++; };

// Disable later by reassigning null:
ticker.onFrameStart = null;
ticker.onFrameEnd = null;
```

> **Note:** Hooks are called synchronously inline with the frame. Keep them cheap — a thrown error will break the RAF chain, same as throwing inside a task.

## Timer Safety

Timer callbacks can safely add or remove other timers during execution — the timer set is snapshotted before iteration. Intervals carry over their remainder for drift-free scheduling (`elapsed %= delay`).

## TypeScript

```typescript
import { Ticker, type TickerOptions, type Disposer, type FrameHook } from '@zakkster/lite-ticker';

const ticker = new Ticker({ fixedStep: 16.66 });

const remove: Disposer = ticker.add((dt: number) => {
    // fully typed
});

const onStart: FrameHook = () => performance.mark('frame-start');
ticker.onFrameStart = onStart;
```

## License

MIT
