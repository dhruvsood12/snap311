export const LIMIT_SETTLE_MS = 1500;

export type TextSelection = { start: number; end: number };

export function keyRefused(key: string, length: number, limit: number, selection: TextSelection) {
  return key !== 'Backspace' && length >= limit && selection.start === selection.end;
}
