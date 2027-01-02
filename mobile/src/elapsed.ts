export function clock(ms: number) {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const minutes = String(Math.floor(total / 60)).padStart(2, '0');
  const seconds = String(total % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

export function stepTime(step: { state: string; ms?: number | null; note?: string }) {
  if (step.note != null) {
    return step.note;
  }
  if (step.ms == null) {
    return step.state === 'skipped' ? 'skipped' : '';
  }
  return step.state === 'running' ? `${Math.floor(step.ms / 1000)} s` : `${(step.ms / 1000).toFixed(1)} s`;
}

function since(timestamp: number, now: number) {
  const minutes = Math.max(0, Math.round((now - timestamp) / 60_000));
  if (minutes < 1) {
    return null;
  }
  if (minutes < 60) {
    return { n: minutes, short: 'min', long: 'minute' };
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return { n: hours, short: 'h', long: 'hour' };
  }
  return { n: Math.round(hours / 24), short: 'd', long: 'day' };
}

export function ago(timestamp: number, now = Date.now()) {
  const span = since(timestamp, now);
  return span ? `${span.n} ${span.short} ago` : 'just now';
}

export function agoSpoken(timestamp: number, now = Date.now()) {
  const span = since(timestamp, now);
  return span ? `${span.n} ${span.long}${span.n === 1 ? '' : 's'} ago` : 'just now';
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

function nthSunday(year: number, month: number, n: number) {
  const weekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return 1 + ((7 - weekday) % 7) + 7 * (n - 1);
}

export function pacificDay(ms: number) {
  const year = new Date(ms).getUTCFullYear();
  const summerStart = Date.UTC(year, 2, nthSunday(year, 2, 2), 10);
  const summerEnd = Date.UTC(year, 10, nthSunday(year, 10, 1), 9);
  const offsetHours = ms >= summerStart && ms < summerEnd ? -7 : -8;
  return new Date(ms + offsetHours * HOUR_MS).toISOString().slice(0, 10);
}

function daysBefore(day: string, now: number) {
  const then = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(day) : NaN;
  const today = Date.parse(pacificDay(now));
  return Number.isFinite(then) ? Math.max(0, Math.round((today - then) / DAY_MS)) : null;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function monthDay(stamp: string) {
  const [, month, day] = stamp.slice(0, 10).split('-').map(Number);
  return `${MONTHS[month - 1]} ${day}`;
}

export function dayAgo(day: string, now = Date.now()) {
  const days = daysBefore(day, now);
  return days === null ? null : days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} d ago`;
}

export function daysAgo(days: number) {
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

export function dayAgoSpoken(day: string, now = Date.now()) {
  const days = daysBefore(day, now);
  return days === null ? null : daysAgo(days);
}
