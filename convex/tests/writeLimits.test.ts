import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { internal } from '../functions/_generated/api';
import schema from '../functions/schema';
import { LIMITS, WINDOW_MS } from '../functions/writeLimits';

const modules = import.meta.glob('../functions/**/*.*s');

const report = {
  category: 'pavement_defect',
  display_name: 'Pothole or street pavement damage',
  agency: 'PW - Street and Sewer Repair',
  lat: 37.76,
  lng: -122.42,
  address: null,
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
  vi.setSystemTime(new Date('2026-11-03T12:00:05Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

async function countReports(t: ReturnType<typeof convexTest>) {
  return await t.run(async (ctx) => (await ctx.db.query('reports').collect()).length);
}

test('save allows the per-minute cap, then refuses without inserting', async () => {
  const t = convexTest(schema, modules);
  for (let i = 0; i < LIMITS.save; i++) {
    await t.mutation(internal.reports.insertReport, report);
  }
  await expect(t.mutation(internal.reports.insertReport, report)).rejects.toThrow(/rate_limited/);
  expect(await countReports(t)).toBe(LIMITS.save);
});

test('save is allowed again in the next window', async () => {
  const t = convexTest(schema, modules);
  for (let i = 0; i < LIMITS.save; i++) {
    await t.mutation(internal.reports.insertReport, report);
  }
  await expect(t.mutation(internal.reports.insertReport, report)).rejects.toThrow(/rate_limited/);
  vi.setSystemTime(new Date(Date.now() + WINDOW_MS));
  await t.mutation(internal.reports.insertReport, report);
  expect(await countReports(t)).toBe(LIMITS.save + 1);
});

test('confirm allows the per-minute cap, then refuses without counting', async () => {
  const t = convexTest(schema, modules);
  const id = await t.mutation(internal.reports.insertReport, report);
  for (let i = 0; i < LIMITS.confirm; i++) {
    await t.mutation(internal.reports.addConfirmation, { id });
  }
  await expect(t.mutation(internal.reports.addConfirmation, { id })).rejects.toThrow(/rate_limited/);
  const doc = await t.run(async (ctx) => await ctx.db.get(id));
  expect(doc?.confirmations).toBe(LIMITS.confirm);
});

test('each mutation has its own budget', async () => {
  const t = convexTest(schema, modules);
  const id = await t.mutation(internal.reports.insertReport, report);
  for (let i = 0; i < LIMITS.confirm; i++) {
    await t.mutation(internal.reports.addConfirmation, { id });
  }
  await expect(t.mutation(internal.reports.addConfirmation, { id })).rejects.toThrow(/rate_limited/);
  await t.mutation(internal.reports.insertReport, report);
  expect(await countReports(t)).toBe(2);
});

test('a refused write does not use up the budget it was refused from', async () => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(internal.reports.insertReport, { ...report, lat: 999 })).rejects.toThrow(/out of range/);
  for (let i = 0; i < LIMITS.save; i++) {
    await t.mutation(internal.reports.insertReport, report);
  }
  expect(await countReports(t)).toBe(LIMITS.save);
});

test('an encampment save is refused as encampment, not as rate limited, when the budget is used up', async () => {
  const t = convexTest(schema, modules);
  for (let i = 0; i < LIMITS.save; i++) {
    await t.mutation(internal.reports.insertReport, report);
  }
  await expect(
    t.mutation(internal.reports.insertReport, { ...report, category: 'encampment', model_label: 'encampment' }),
  ).rejects.toThrow(/encampment_not_mapped/);
  expect(await countReports(t)).toBe(LIMITS.save);
});

test('a refused encampment save does not use a write-limit slot', async () => {
  const t = convexTest(schema, modules);
  await expect(
    t.mutation(internal.reports.insertReport, { ...report, category: 'encampment', model_label: 'encampment' }),
  ).rejects.toThrow(/encampment_not_mapped/);
  for (let i = 0; i < LIMITS.save; i++) {
    await t.mutation(internal.reports.insertReport, report);
  }
  expect(await countReports(t)).toBe(LIMITS.save);
  const row = await t.run(async (ctx) => await ctx.db.query('writeLimits').first());
  expect(row?.count).toBe(LIMITS.save);
});
