export const NOTE_FULL_REPEAT_MS = 3000;

export type NoteSelection = { start: number; end: number };

export function noteFullDue(
  key: string,
  length: number,
  limit: number,
  selection: NoteSelection,
  now: number,
  lastSaid: number | null,
) {
  if (key === 'Backspace' || length < limit || selection.start !== selection.end) {
    return false;
  }
  return lastSaid === null || now - lastSaid >= NOTE_FULL_REPEAT_MS;
}
