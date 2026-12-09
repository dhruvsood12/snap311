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
