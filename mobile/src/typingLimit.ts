export const LIMIT_SETTLE_MS = 700;

export const LIMIT_REPEAT_MS = 3000;

export type TextSelection = { start: number; end: number };

export function keyRefused(key: string, length: number, limit: number, selection: TextSelection) {
  return key !== 'Backspace' && length >= limit && selection.start === selection.end;
}

export function refusalDue(now: number, lastSaid: number | null) {
  return lastSaid === null || now - lastSaid >= LIMIT_REPEAT_MS;
}
