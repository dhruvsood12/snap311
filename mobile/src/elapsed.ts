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
