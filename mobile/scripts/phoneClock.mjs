/**
 * The phone's time in the tests. performance.now() and the timers are one clock, and it moves only
 * when a test lets time pass. It runs on from one test to the next, as on a phone.
 */
let now = 5000;
let last = 0;
const waiting = new Map();

export const clock = {
  reads: 0,
  get now() {
    return now;
  },
};

Object.defineProperty(performance, 'now', {
  configurable: true,
  value: () => {
    clock.reads += 1;
    return now;
  },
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
  for (let due = nextDue(end); due; due = nextDue(end)) {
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
