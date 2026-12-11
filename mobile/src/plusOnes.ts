const given = new Set<string>();
const removed = new Set<string>();
const pending = new Map<string, Promise<unknown>>();

export function plusOned(reportId: string) {
  return given.has(reportId);
}

export function plusOneGone(reportId: string) {
  return removed.has(reportId);
}

export function markPlusOneGone(reportId: string) {
  removed.add(reportId);
}

export function plusOnePending(reportId: string) {
  return pending.get(reportId) ?? null;
}

export function trackPlusOne<T>(reportId: string, request: Promise<T>) {
  pending.set(reportId, request);
  request.then(
    () => {
      given.add(reportId);
      pending.delete(reportId);
    },
    () => {
      pending.delete(reportId);
    },
  );
  return request;
}
