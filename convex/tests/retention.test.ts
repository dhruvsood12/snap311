import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from '../functions/_generated/api';
import crons from '../functions/crons';
import { EXPIRE_BATCH, RETENTION_MS } from '../functions/reports';
import schema from '../functions/schema';
import { SEED_MODEL_VERSION } from '../functions/seed';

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

test('crons.ts runs expireOld daily and the write-receipt clean-up hourly, and nothing else', () => {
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
      schedule: { type: 'hourly', minuteUTC: expect.any(Number) },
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

const demo = { model_version: SEED_MODEL_VERSION };

test.each([91, 400])('expireOld keeps a demo report %i days old and deletes the real one of the same age right beside it', async (days) => {
  const t = convexTest(schema, modules);
  const [kept] = await insertAt(t, START, 1, demo);
  await insertAt(t, START);
  const [fresh] = await insertAt(t, START + (days - 1) * DAY);
  vi.setSystemTime(new Date(START + days * DAY));
  expect(await t.mutation(internal.reports.expireOld, {})).toEqual({ deleted: 1 });
  expect((await remaining(t)).map((doc) => doc._id)).toEqual([kept, fresh]);
  expect(await t.mutation(internal.reports.expireOld, {})).toEqual({ deleted: 0 });
});

test.each(['demo-seed-2', 'Demo-Seed', ' demo-seed', 'demo', 'live-check', 'mock', 'stub', ''])(
  'expireOld deletes an old report whose model version is %j, because only the exact demo version stays',
  async (model_version) => {
    const t = convexTest(schema, modules);
    await insertAt(t, START, 1, { model_version });
    vi.setSystemTime(new Date(START + 91 * DAY));
    expect(await t.query(api.reports.listRecent, {})).toEqual([]);
    expect(await t.mutation(internal.reports.expireOld, {})).toEqual({ deleted: 1 });
    expect(await remaining(t)).toHaveLength(0);
  },
);

test('old demo reports never fill a batch: every old real one still goes, and the job stops by itself', async () => {
  const t = convexTest(schema, modules);
  const demos = await insertAt(t, START, EXPIRE_BATCH + 1, demo);
  await insertAt(t, START + DAY, EXPIRE_BATCH + 5);
  vi.setSystemTime(new Date(START + 100 * DAY));
  expect(await t.mutation(internal.reports.expireOld, {})).toEqual({ deleted: EXPIRE_BATCH });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect((await remaining(t)).map((doc) => doc._id)).toEqual(demos);
  expect(await t.mutation(internal.reports.expireOld, {})).toEqual({ deleted: 0 });
  const jobs = await t.run(async (ctx) => await ctx.db.system.query('_scheduled_functions').collect());
  expect(jobs).toHaveLength(1);
});

test('countExpired counts what expireOld would delete, so no demo report', async () => {
  const t = convexTest(schema, modules);
  await insertAt(t, START, 7, demo);
  await insertAt(t, START, 2);
  vi.setSystemTime(new Date(START + 91 * DAY));
  expect((await t.query(internal.reports.countExpired, {})).expired).toBe(2);
});

test.each([-1, 0, 1, 30 * 60_000, DAY])('a demo report is listed exactly once at 90 days and %i ms', async (past) => {
  const t = convexTest(schema, modules);
  await insertAt(t, START, 1, demo);
  vi.setSystemTime(new Date(START + RETENTION_MS + past));
  expect(await t.query(api.reports.listRecent, {})).toHaveLength(1);
  expect((await t.query(api.reports.clusters, {})).map((place) => place.count)).toEqual([1]);
});

test('the 7 seeded demo reports are on the map in the same 5 places a year later, after the daily job', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.demo, {});
  const list = await t.query(api.reports.listRecent, {});
  const places = await t.query(api.reports.clusters, {});
  expect([list.length, places.length]).toEqual([7, 5]);
  await insertAt(t, START);
  vi.setSystemTime(new Date(START + 365 * DAY));
  for (const job of [false, true]) {
    if (job) {
      expect(await t.mutation(internal.reports.expireOld, {})).toEqual({ deleted: 1 });
    }
    expect(await t.query(api.reports.listRecent, {})).toEqual(list);
    expect(await t.query(api.reports.clusters, {})).toEqual(places);
  }
});
