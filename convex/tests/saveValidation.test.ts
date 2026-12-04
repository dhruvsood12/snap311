import { convexTest } from 'convex-test';
import { expect, test } from 'vitest';
import { api } from '../functions/_generated/api';
import schema from '../functions/schema';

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

async function countReports(t: ReturnType<typeof convexTest>) {
  return await t.run(async (ctx) => (await ctx.db.query('reports').collect()).length);
}

test.each([
  ['lat', NaN],
  ['lng', NaN],
  ['confidence', NaN],
  ['city_open_nearby', NaN],
  ['city_open_nearby', Infinity],
])('save refuses a non-finite %s (%s) and stores nothing', async (field, value) => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(api.reports.save, { ...report, [field]: value })).rejects.toThrow();
  expect(await countReports(t)).toBe(0);
});

test('save still stores a report with finite numbers', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(api.reports.save, { ...report, city_open_nearby: 3 });
  expect(await countReports(t)).toBe(1);
});
