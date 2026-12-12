export const LIMIT_REPEAT_MS = 3000;

export type TextSelection = { start: number; end: number };

export function refusedKeyDue(
  key: string,
  length: number,
  limit: number,
  selection: TextSelection,
  now: number,
  lastSaid: number | null,
) {
  if (key === 'Backspace' || length < limit || selection.start !== selection.end) {
    return false;
  }
  return lastSaid === null || now - lastSaid >= LIMIT_REPEAT_MS;
}
