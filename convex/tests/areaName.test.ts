import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import examples from '../../serve/tests/fixtures/area_name_examples.json';
import { api, internal } from '../functions/_generated/api';
import { AREA_NAME, cleanAreaName } from '../functions/areaName';
import { WRITE_KEY_MIN } from '../functions/http';
import schema from '../functions/schema';

const modules = import.meta.glob('../functions/**/*.*s');
const python = Object.values(
  import.meta.glob('../../serve/area_name.py', { eager: true, query: '?raw', import: 'default' }),
)[0] as string;

const KEY = 'k'.repeat(WRITE_KEY_MIN - 8) + 'abcdefgh';
const REQUEST = '0123456789abcdef0123456789abcdef';
const OTHER_REQUEST = 'fedcba9876543210fedcba9876543210';

const report = {
  category: 'pavement_defect',
  display_name: 'Pothole or street pavement damage',
  agency: 'PW - Street and Sewer Repair',
  lat: 37.765,
  lng: -122.419,
  location_source: 'gps' as const,
  language: 'en',
  model_label: 'pavement_defect',
  confidence: 0.9,
  chosen_by: 'model' as const,
  agrees_with_classifier: true,
  model_version: 'test',
  jurisdiction: 'sf',
};

type T = ReturnType<typeof convexTest>;
type Example = { text: string; name?: string; why?: string };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-23T12:00:05Z'));
  vi.stubEnv('MAP_WRITE_KEY', KEY);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function save(t: T, body: Record<string, unknown>) {
  const response = await t.fetch('/map/save', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
    body: JSON.stringify(body),
  });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}

async function stored(t: T) {
  return await t.run(async (ctx) => await ctx.db.query('reports').collect());
}

function pythonLine(pattern: RegExp) {
  const found = python.match(pattern);
  if (!found) {
    throw new Error(`serve/area_name.py has no line like ${pattern}`);
  }
  return found[1];
}

function pythonRule() {
  const letters = pythonLine(/^AREA_NAME_LETTERS = r"([^"]*)"$/m);
  const values: Record<string, string> = {
    AREA_NAME_LETTERS: letters,
    AREA_NAME_CHARS: letters + pythonLine(/^AREA_NAME_CHARS = AREA_NAME_LETTERS \+ r"([^"]*)"$/m),
    NAME_MAX: pythonLine(/^NAME_MAX = (\d+)$/m),
  };
  const template = pythonLine(/^_NAME = re\.compile\(rf"([^"]*)"\)$/m);
  const rule = template.replace(/\{\{|\}\}|\{(\w+)\}/g, (piece, name?: string) => {
    if (piece === '{{') {
      return '{';
    }
    if (piece === '}}') {
      return '}';
    }
    if (!name || !(name in values)) {
      throw new Error(`serve/area_name.py's _NAME uses ${piece}, which this test does not read`);
    }
    return values[name];
  });
  return { rule, chars: values.AREA_NAME_CHARS, max: values.NAME_MAX };
}

test('the regex is serve/area_name.py\'s _NAME, with AREA_NAME_CHARS copied verbatim, and no flag', () => {
  const { rule, chars, max } = pythonRule();
  expect(rule).toContain(`[${chars}]{1,${max}}`);
  expect(AREA_NAME.source).toBe(`^${rule}$`);
  expect(AREA_NAME.flags).toBe('');
});

test('the text is made ready as clean_area_name makes it: NFC, then every curly apostrophe, then every run of spaces', () => {
  expect(python).toContain(
    'text = re.sub(" +", " ", unicodedata.normalize("NFC", text).replace("\\u2019", "\'"))\n    return text if _NAME.fullmatch(text) else None',
  );
});

test.each(examples.accepted as Example[])('cleanAreaName accepts $text as $name', ({ text, name }) => {
  expect(cleanAreaName(text)).toBe(name);
  expect(cleanAreaName(name)).toBe(name);
});

test.each(examples.refused as Example[])('cleanAreaName refuses $why', ({ text }) => {
  expect(cleanAreaName(text)).toBeNull();
});

test.each([null, 5, true, ['Mission'], { name: 'Mission' }, undefined])('cleanAreaName refuses %j, which is not text', (value) => {
  expect(cleanAreaName(value)).toBeNull();
});

test.each(examples.accepted as Example[])('a save with the area $text stores $name', async ({ text, name }) => {
  const t = convexTest(schema, modules);
  const r = await save(t, { ...report, request_id: REQUEST, area: text });
  expect(r.status).toBe(200);
  const rows = await stored(t);
  expect(rows.map((row) => row.area)).toEqual([name]);
});

test.each(examples.refused as Example[])('a save whose area has $why is a bad request, and nothing is stored', async ({ text }) => {
  const t = convexTest(schema, modules);
  const r = await save(t, { ...report, request_id: REQUEST, area: text });
  expect(r).toEqual({ status: 400, json: { error: 'bad_request' } });
  expect(await stored(t)).toEqual([]);
  expect(await t.run(async (ctx) => await ctx.db.query('writeRequests').collect())).toEqual([]);
});

test.each([null, 5, true, ['Mission'], { name: 'Mission' }])('a save whose area is %j is a bad request', async (area) => {
  const t = convexTest(schema, modules);
  expect(await save(t, { ...report, request_id: REQUEST, area })).toEqual({ status: 400, json: { error: 'bad_request' } });
  expect(await stored(t)).toEqual([]);
});

test.each(examples.refused as Example[])('saveReport itself refuses an area that has $why', async ({ text }) => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(internal.reports.insertReport, { ...report, area: text })).rejects.toThrow(
    /area is not a clean area name/,
  );
  expect(await stored(t)).toEqual([]);
});

test('saveReport stores the cleaned name, never the text it was given', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, { ...report, area: 'Fisherman\u2019s   Wharf' });
  expect((await stored(t)).map((row) => row.area)).toEqual(["Fisherman's Wharf"]);
});

test('a save without an area still works, and stores no area', async () => {
  const t = convexTest(schema, modules);
  const r = await save(t, { ...report, request_id: REQUEST });
  expect(r.status).toBe(200);
  const [row] = await stored(t);
  expect(row).not.toHaveProperty('area');
});

test('the public answer has an area only for a report that stored one', async () => {
  const t = convexTest(schema, modules);
  await save(t, { ...report, request_id: REQUEST, area: 'Mission' });
  await save(t, { ...report, request_id: OTHER_REQUEST, category: 'graffiti', model_label: 'graffiti' });
  const recent = await t.query(api.reports.listRecent, {});
  const byCategory = new Map(recent.map((row) => [row.category, row]));
  expect(byCategory.get('pavement_defect')).toMatchObject({ area: 'Mission' });
  expect(byCategory.get('graffiti')).not.toHaveProperty('area');
  const clusters = await t.query(api.reports.clusters, {});
  const latest = new Map(clusters.map((cluster) => [cluster.latest.category, cluster.latest]));
  expect(latest.get('pavement_defect')).toMatchObject({ area: 'Mission' });
  expect(latest.get('graffiti')).not.toHaveProperty('area');
});

test.each([
  ['a different area', { area: 'Noe Valley' }],
  ['no area', {}],
])('a repeat with the same request id and %s returns the same pin and keeps the stored area', async (_name, change) => {
  const t = convexTest(schema, modules);
  const first = await save(t, { ...report, request_id: REQUEST, area: 'Mission' });
  expect(first.status).toBe(200);
  const again = await save(t, { ...report, request_id: REQUEST, ...change });
  expect(again).toEqual({ status: 200, json: { id: first.json.id, repeated: true } });
  const rows = await stored(t);
  expect(rows.map((row) => [row._id, row.area])).toEqual([[first.json.id, 'Mission']]);
});

test('a repeat with an area that is not clean is a bad request and leaves the stored pin as it was', async () => {
  const t = convexTest(schema, modules);
  const first = await save(t, { ...report, request_id: REQUEST, area: 'Mission' });
  const again = await save(t, { ...report, request_id: REQUEST, area: 'Mission\u200bBay' });
  expect(again).toEqual({ status: 400, json: { error: 'bad_request' } });
  const rows = await stored(t);
  expect(rows.map((row) => [row._id, row.area])).toEqual([[first.json.id, 'Mission']]);
});
