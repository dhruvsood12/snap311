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
  ['lat', NaN, /lat\/lng out of range/],
  ['lat', Infinity, /lat\/lng out of range/],
  ['lng', NaN, /lat\/lng out of range/],
  ['lng', -Infinity, /lat\/lng out of range/],
  ['confidence', NaN, /confidence must be between 0 and 1/],
  ['confidence', Infinity, /confidence must be between 0 and 1/],
  ['city_open_nearby', NaN, /city_open_nearby must be a finite number/],
  ['city_open_nearby', Infinity, /city_open_nearby must be a finite number/],
  ['city_open_nearby', -1, /city_open_nearby must be a finite number/],
])('save refuses %s = %s and stores nothing', async (field, value, message) => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(api.reports.save, { ...report, [field]: value })).rejects.toThrow(message);
  expect(await countReports(t)).toBe(0);
});

test('save still stores reports at the edges of every range', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(api.reports.save, { ...report, city_open_nearby: 3 });
  await t.mutation(api.reports.save, { ...report, lat: 90, lng: -180, confidence: 1, city_open_nearby: 0 });
  await t.mutation(api.reports.save, { ...report, lat: -90, lng: 180, confidence: 0 });
  expect(await countReports(t)).toBe(3);
});
