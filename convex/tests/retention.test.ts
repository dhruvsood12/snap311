import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { internal } from '../functions/_generated/api';
import crons from '../functions/crons';
import { EXPIRE_BATCH, RETENTION_MS } from '../functions/reports';
import schema from '../functions/schema';

const modules = import.meta.glob('../functions/**/*.*s');

const DAY = 86_400_000;
const START = Date.parse('2026-09-01T12:00:00Z');

const row = {
  category: 'pavement_defect',
  display_name: 'Pothole or street pavement damage',
  agency: 'PW - Street and Sewer Repair',
  lat: 37.765,
  lng: -122.419,
  place: null,
  location_source: 'gps' as const,
  language: 'en',
  model_label: 'pavement_defect',
  confidence: 0.9,
  chosen_by: 'model' as const,
  agrees_with_classifier: true,
  model_version: 'test',
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(START));
  vi.stubEnv('RETENTION_ENABLED', 'true');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function insertAt(t: ReturnType<typeof convexTest>, at: number, count = 1, fields: Record<string, unknown> = {}) {
  vi.setSystemTime(new Date(at));
  return await t.run(async (ctx) => {
    const ids = [];
    for (let i = 0; i < count; i++) {
      ids.push(await ctx.db.insert('reports', { ...row, ...fields } as never));
    }
    return ids;
  });
}

async function remaining(t: ReturnType<typeof convexTest>) {
  return await t.run(async (ctx) => await ctx.db.query('reports').collect());
}

test('the retention window is 90 days', () => {
  expect(RETENTION_MS).toBe(90 * DAY);
});

test('expireOld deletes reports older than 90 days and keeps the rest', async () => {
  const t = convexTest(schema, modules);
  await insertAt(t, START);
  const [edge] = await insertAt(t, START + DAY);
  const [fresh] = await insertAt(t, START + 30 * DAY);
  vi.setSystemTime(new Date(START + DAY + 90 * DAY));
  const first = await t.mutation(internal.reports.expireOld, {});
  expect(first).toEqual({ deleted: 1 });
  expect((await remaining(t)).map((doc) => doc._id)).toEqual([edge, fresh]);
  vi.setSystemTime(new Date(START + DAY + 90 * DAY + 1));
  expect(await t.mutation(internal.reports.expireOld, {})).toEqual({ deleted: 1 });
  expect((await remaining(t)).map((doc) => doc._id)).toEqual([fresh]);
});

test('expireOld deletes in batches and schedules itself until no old report is left', async () => {
  const t = convexTest(schema, modules);
  await insertAt(t, START, EXPIRE_BATCH * 2 + 5);
  const keep = await insertAt(t, START + 60 * DAY, 3);
  vi.setSystemTime(new Date(START + 100 * DAY));
  expect(await t.mutation(internal.reports.expireOld, {})).toEqual({ deleted: EXPIRE_BATCH });
  expect(await remaining(t)).toHaveLength(EXPIRE_BATCH + 5 + 3);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect((await remaining(t)).map((doc) => doc._id)).toEqual(keep);
});

test('expireOld does nothing and schedules nothing when no report is old', async () => {
  const t = convexTest(schema, modules);
  await insertAt(t, START, 2);
  vi.setSystemTime(new Date(START + 10 * DAY));
  expect(await t.mutation(internal.reports.expireOld, {})).toEqual({ deleted: 0 });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await remaining(t)).toHaveLength(2);
});

test('expireOld also deletes old v1 rows that still carry an address', async () => {
  const t = convexTest(schema, modules);
  await insertAt(t, START, 1, { address: '2001 Mission St', title_en: 'Pothole', place: undefined });
  vi.setSystemTime(new Date(START + 91 * DAY));
  expect(await t.mutation(internal.reports.expireOld, {})).toEqual({ deleted: 1 });
  expect(await remaining(t)).toHaveLength(0);
});

test('crons.ts runs expireOld and the write-receipt cleanup once a day each, and nothing else', () => {
  const jobs = Object.values(crons.crons);
  expect(jobs).toEqual([
    {
      name: 'reports:expireOld',
      args: [{}],
      schedule: { type: 'daily', hourUTC: expect.any(Number), minuteUTC: expect.any(Number) },
    },
    {
      name: 'mapWrites:expireRequests',
      args: [{}],
      schedule: { type: 'daily', hourUTC: expect.any(Number), minuteUTC: expect.any(Number) },
    },
  ]);
});

test.each([undefined, '', 'false', 'TRUE', '1', 'yes'])(
  'expireOld deletes nothing and schedules nothing while RETENTION_ENABLED is %j',
  async (flag) => {
    vi.stubEnv('RETENTION_ENABLED', flag);
    const t = convexTest(schema, modules);
    await insertAt(t, START, EXPIRE_BATCH + 3);
    vi.setSystemTime(new Date(START + 100 * DAY));
    expect(await t.mutation(internal.reports.expireOld, {})).toEqual({ deleted: 0 });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await remaining(t)).toHaveLength(EXPIRE_BATCH + 3);
  },
);

test('countExpired counts the rows older than 90 days, says whether retention is on, and deletes nothing', async () => {
  vi.stubEnv('RETENTION_ENABLED', undefined);
  const t = convexTest(schema, modules);
  await insertAt(t, START, 3);
  await insertAt(t, START + DAY, 2);
  await insertAt(t, START + 30 * DAY, 4);
  vi.setSystemTime(new Date(START + DAY + 90 * DAY));
  const cutoff = START + DAY;
  expect(await t.query(internal.reports.countExpired, {})).toEqual({ expired: 3, cutoff, enabled: false });
  vi.stubEnv('RETENTION_ENABLED', 'true');
  expect(await t.query(internal.reports.countExpired, {})).toEqual({ expired: 3, cutoff, enabled: true });
  expect(await remaining(t)).toHaveLength(9);
});
