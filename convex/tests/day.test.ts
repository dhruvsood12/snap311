import { expect, test } from 'vitest';
import { pacificDay } from '../functions/reports';

const intlDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const HOUR = 3_600_000;

test('pacificDay matches the America/Los_Angeles calendar day every 37 minutes from 2025 to 2031', () => {
  const start = Date.UTC(2025, 0, 1);
  const end = Date.UTC(2031, 0, 1);
  let checked = 0;
  for (let ms = start; ms < end; ms += 37 * 60_000 + 0.25) {
    expect(pacificDay(ms), new Date(ms).toISOString()).toBe(intlDay.format(ms));
    checked += 1;
  }
  expect(checked).toBeGreaterThan(80_000);
}, 30_000);

test('pacificDay matches around every DST change and midnight from 2025 to 2031', () => {
  for (let year = 2025; year <= 2030; year++) {
    for (let day = Date.UTC(year, 0, 1); day < Date.UTC(year + 1, 0, 1); day += 24 * HOUR) {
      for (const hour of [6, 7, 8, 9, 10, 11]) {
        for (const delta of [-1, 0, 1]) {
          const ms = day + hour * HOUR + delta;
          expect(pacificDay(ms), new Date(ms).toISOString()).toBe(intlDay.format(ms));
        }
      }
    }
  }
}, 30_000);

test('pacificDay keeps a fractional _creationTime on its day', () => {
  expect(pacificDay(Date.UTC(2026, 11, 18, 7, 59, 59, 999) + 0.999)).toBe('2026-12-17');
  expect(pacificDay(Date.UTC(2026, 2, 8, 9, 59, 59, 999) + 0.5)).toBe('2026-03-08');
  expect(pacificDay(Date.UTC(2026, 10, 1, 7, 0, 0) - 0.5)).toBe('2026-10-31');
});
