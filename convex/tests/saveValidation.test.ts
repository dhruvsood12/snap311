import { convexTest } from 'convex-test';
import { expect, test } from 'vitest';
import categories from '../../contracts/categories.json';
import { internal } from '../functions/_generated/api';
import schema, { reportFields } from '../functions/schema';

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
  await expect(t.mutation(internal.reports.insertReport, { ...report, [field]: value })).rejects.toThrow(message);
  expect(await countReports(t)).toBe(0);
});

const CAPS = {
  display_name: 80,
  agency: 80,
  language: 35,
  model_label: 32,
  submitted_label: 32,
  model_version: 128,
};

test.each(Object.entries(CAPS))('save refuses %s one past its cap of %i and stores nothing', async (field, cap) => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(internal.reports.insertReport, { ...report, [field]: 'x'.repeat(cap + 1) })).rejects.toThrow(
    new RegExp(`${field} is too long`),
  );
  expect(await countReports(t)).toBe(0);
});

test.each([
  ['title_en', 200],
  ['address', 200],
])('save still refuses a %s one past its cap of %i', async (field, cap) => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(internal.reports.insertReport, { ...report, [field]: 'x'.repeat(cap + 1) })).rejects.toThrow(
    /is too long/,
  );
  expect(await countReports(t)).toBe(0);
});

const stringFields = Object.entries(reportFields)
  .filter(
    ([, validator]) =>
      validator.kind === 'string' ||
      ('members' in validator && validator.members.some((member) => member.kind === 'string')),
  )
  .map(([field]) => field);

test('every string argument of save is found by the bound check below', () => {
  expect([...stringFields].sort()).toEqual([
    'address',
    'agency',
    'area',
    'category',
    'display_name',
    'jurisdiction',
    'language',
    'model_label',
    'model_version',
    'submitted_label',
    'title_en',
  ]);
});

test.each(stringFields)('save refuses a 100 kB %s and stores nothing', async (field) => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(internal.reports.insertReport, { ...report, [field]: 'x'.repeat(100_000) })).rejects.toThrow(
    /is too long|unknown category|unknown jurisdiction|is not a clean area name/,
  );
  expect(await countReports(t)).toBe(0);
});

test.each([
  ['a made-up label', 'pothole'],
  ['the report-only label', 'not_a_311_issue'],
  ['a label in the wrong case', 'Pavement_defect'],
  ['an empty string', ''],
  ['a near 1 MiB string', 'x'.repeat(900_000)],
])('save refuses %s as the category and stores nothing', async (_, category) => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(internal.reports.insertReport, { ...report, category })).rejects.toThrow(/unknown category/);
  expect(await countReports(t)).toBe(0);
});

test('save stores a report for each of the 16 contract categories other than encampment', async () => {
  const t = convexTest(schema, modules);
  const labels = categories.classes.map((c) => c.label);
  expect(labels).toHaveLength(17);
  for (const label of labels.filter((label) => label !== 'encampment')) {
    await t.mutation(internal.reports.insertReport, { ...report, category: label, model_label: label, submitted_label: label });
  }
  expect(await countReports(t)).toBe(16);
});

const DEFAULT_ENSEMBLE_VERSION = `ens-${['siglip2', 'dinov2', 'convnext']
  .map((backbone) => `${backbone}-square-lpft-default-s13`)
  .join('+')}-37b198e`;

test('save stores what the app sends for each category, with the longest language and a default ensemble name', async () => {
  const t = convexTest(schema, modules);
  expect(DEFAULT_ENSEMBLE_VERSION.length).toBeGreaterThan(64);
  for (const c of categories.classes.filter((c) => c.label !== 'encampment')) {
    await t.mutation(internal.reports.insertReport, {
      ...report,
      category: c.label,
      display_name: c.display_name,
      agency: c.primary_agency,
      language: 'zh-Hans',
      model_label: c.label,
      submitted_label: c.label,
      model_version: DEFAULT_ENSEMBLE_VERSION,
    });
  }
  expect(await countReports(t)).toBe(16);
});

test('save stores a report with every text field exactly at its cap, counted in UTF-16 code units', async () => {
  const t = convexTest(schema, modules);
  const atCap = Object.fromEntries(Object.entries(CAPS).map(([field, cap]) => [field, 'x'.repeat(cap)]));
  await t.mutation(internal.reports.insertReport, { ...report, ...atCap, title_en: 'é'.repeat(200), address: `${'a'.repeat(198)}📍` });
  expect(await countReports(t)).toBe(1);
});

test('save still stores reports at the edges of every range', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, { ...report, city_open_nearby: 3 });
  await t.mutation(internal.reports.insertReport, { ...report, lat: 90, lng: -180, confidence: 1, city_open_nearby: 0 });
  await t.mutation(internal.reports.insertReport, { ...report, lat: -90, lng: 180, confidence: 0 });
  expect(await countReports(t)).toBe(3);
});
