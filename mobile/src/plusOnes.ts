const given = new Set<string>();
const removed = new Set<string>();
const pending = new Map<string, Promise<unknown>>();
const writes = new Map<string, string>();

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

export function plusOneRequestId(reportId: string, make: () => string) {
  const held = writes.get(reportId);
  if (held) {
    return held;
  }
  const made = make();
  writes.set(reportId, made);
  return made;
}

export function trackPlusOne<T>(reportId: string, request: Promise<T>, answered: (error: unknown) => boolean = () => false) {
  pending.set(reportId, request);
  request.then(
    () => {
      given.add(reportId);
      pending.delete(reportId);
      writes.delete(reportId);
    },
    (error: unknown) => {
      pending.delete(reportId);
      if (answered(error)) {
        writes.delete(reportId);
      }
    },
  );
  return request;
}
