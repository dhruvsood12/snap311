import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from '../functions/_generated/api';
import { WRITE_KEY_MAX, WRITE_KEY_MIN } from '../functions/reports';
import schema from '../functions/schema';
import { LIMITS } from '../functions/writeLimits';

const modules = import.meta.glob('../functions/**/*.*s');

const KEY = 'k'.repeat(WRITE_KEY_MIN - 8) + 'abcdefgh';

const report = {
  category: 'pavement_defect',
  display_name: 'Pothole or street pavement damage',
  agency: 'PW - Street and Sewer Repair',
  lat: 37.765123,
  lng: -122.419456,
  address: '1 Test Street',
  location_source: 'gps' as const,
  language: 'en',
  title_en: 'Pothole',
  model_label: 'pavement_defect',
  confidence: 0.9,
  chosen_by: 'model' as const,
  agrees_with_classifier: true,
  model_version: 'test',
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-23T12:00:05Z'));
  vi.stubEnv('MAP_WRITE_KEY', KEY);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function tableSizes(t: ReturnType<typeof convexTest>) {
  return await t.run(async (ctx) => ({
    reports: (await ctx.db.query('reports').collect()).length,
    writeLimits: (await ctx.db.query('writeLimits').collect()).length,
  }));
}

const closed = /map_writes_closed/;

test('apiSave with the deployment key stores the rounded point and no key, address or title', async () => {
  const t = convexTest(schema, modules);
  const id = await t.mutation(api.reports.apiSave, { ...report, key: KEY });
  const row = await t.run(async (ctx) => await ctx.db.get(id));
  expect(row).toMatchObject({ lat: 37.765, lng: -122.419, category: 'pavement_defect' });
  expect(row).not.toHaveProperty('key');
  expect(row).not.toHaveProperty('address');
  expect(row).not.toHaveProperty('title_en');
  expect(JSON.stringify(row)).not.toContain(KEY);
});

test.each([
  ['an empty key', ''],
  ['a wrong key of the same length', KEY.slice(0, -1) + 'X'],
  ['a prefix of the key', KEY.slice(0, -1)],
  ['the key with one more character', KEY + 'a'],
  ['a key over the maximum length', KEY + 'a'.repeat(WRITE_KEY_MAX)],
])('apiSave refuses %s and writes nothing, not even to the shared window', async (_name, key) => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(api.reports.apiSave, { ...report, key })).rejects.toThrow(closed);
  expect(await tableSizes(t)).toEqual({ reports: 0, writeLimits: 0 });
});

test.each([
  ['unset', undefined],
  ['empty', ''],
  ['shorter than the minimum', 'k'.repeat(WRITE_KEY_MIN - 1)],
])('apiSave refuses every key while MAP_WRITE_KEY is %s', async (_name, value) => {
  vi.stubEnv('MAP_WRITE_KEY', value);
  const t = convexTest(schema, modules);
  for (const key of ['', KEY, value ?? '', 'k'.repeat(WRITE_KEY_MIN - 1)]) {
    await expect(t.mutation(api.reports.apiSave, { ...report, key })).rejects.toThrow(closed);
  }
  expect(await tableSizes(t)).toEqual({ reports: 0, writeLimits: 0 });
});

test('the key is checked before the encampment rule, so a keyless call learns nothing', async () => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(api.reports.apiSave, { ...report, category: 'encampment', key: '' })).rejects.toThrow(closed);
  await expect(t.mutation(api.reports.apiSave, { ...report, category: 'encampment', key: KEY })).rejects.toThrow(
    /encampment_not_mapped/,
  );
});

test('apiConfirm needs the key, and with it adds one', async () => {
  const t = convexTest(schema, modules);
  const id = await t.mutation(internal.reports.save, report);
  await expect(t.mutation(api.reports.apiConfirm, { id, key: 'wrong' })).rejects.toThrow(closed);
  expect(await t.run(async (ctx) => (await ctx.db.get(id))?.confirmations ?? 0)).toBe(0);
  expect(await t.mutation(api.reports.apiConfirm, { id, key: KEY })).toBe(1);
});

test('keyless calls do not use up the shared window for keyed saves', async () => {
  const t = convexTest(schema, modules);
  for (let i = 0; i < LIMITS.save + 5; i += 1) {
    await expect(t.mutation(api.reports.apiSave, { ...report, key: '' })).rejects.toThrow(closed);
  }
  for (let i = 0; i < LIMITS.save; i += 1) {
    await t.mutation(api.reports.apiSave, { ...report, key: KEY });
  }
  await expect(t.mutation(api.reports.apiSave, { ...report, key: KEY })).rejects.toThrow(/rate_limited/);
  expect((await tableSizes(t)).reports).toBe(LIMITS.save);
});
