/**
 * The phone's time in the tests. performance.now() and the timers are one clock, and it moves only
 * when a test lets time pass. It runs on from one test to the next, as on a phone.
 */
let now = 5000;
let last = 0;
let held = false;
const waiting = new Map();

export const clock = {
  get now() {
    return now;
  },
};

Object.defineProperty(performance, 'now', {
  configurable: true,
  value: () => now,
});

function wait(run, ms, args, every) {
  last += 1;
  waiting.set(last, { at: now + ms, run: () => run(...args), every });
  return last;
}

globalThis.setTimeout = (run, ms = 0, ...args) => wait(run, ms, args);
globalThis.setInterval = (run, ms = 0, ...args) => wait(run, Math.max(ms, 1), args, Math.max(ms, 1));
globalThis.clearTimeout = (id) => waiting.delete(id);
globalThis.clearInterval = globalThis.clearTimeout;

function nextDue(end) {
  let first = null;
  for (const [id, timer] of waiting) {
    if (timer.at <= end && (!first || timer.at < first.timer.at)) {
      first = { id, timer };
    }
  }
  return first;
}

/** Lets time pass. Each timer runs at the very moment it is due, and the clock says so. */
export function passTime(ms) {
  const end = now + ms;
  for (let due = !held && nextDue(end); due; due = !held && nextDue(end)) {
    const { id, timer } = due;
    now = Math.max(now, timer.at);
    if (timer.every) {
      timer.at += timer.every;
    } else {
      waiting.delete(id);
    }
    timer.run();
  }
  now = end;
}

/**
 * Android stops the app's timers while the app is paused and runs what has come due once it is back:
 * onHostPause and onHostResume in react-native's JavaTimerManager.kt. An iPhone doesn't promise that,
 * RCTTiming.mm lets them run on for as long as iOS lets the app run.
 */
export function holdTimers(on) {
  held = on;
  passTime(0);
}
