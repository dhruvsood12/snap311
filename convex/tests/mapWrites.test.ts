import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from '../functions/_generated/api';
import { ConvexError } from 'convex/values';
import { BODY_MAX, CLOSED, WRITE_KEY_MAX, WRITE_KEY_MIN, errorCode } from '../functions/http';
import { REQUEST_BATCH, REQUEST_KEEP_MS } from '../functions/mapWrites';
import schema from '../functions/schema';
import { LIMITS } from '../functions/writeLimits';

const modules = import.meta.glob('../functions/**/*.*s');

const KEY = 'k'.repeat(WRITE_KEY_MIN - 8) + 'abcdefgh';
const REQUEST = '0123456789abcdef0123456789abcdef';
const rid = (n: number) => n.toString(16).padStart(32, '0');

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

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-23T12:00:05Z'));
  vi.stubEnv('MAP_WRITE_KEY', KEY);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

type T = ReturnType<typeof convexTest>;

async function post(t: T, path: string, body: unknown, key: string | null = KEY, raw?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (key !== null) {
    headers.authorization = `Bearer ${key}`;
  }
  const response = await t.fetch(path, { method: 'POST', headers, body: raw ?? JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, text, json: JSON.parse(text) as Record<string, unknown> };
}

async function sizes(t: T) {
  return await t.run(async (ctx) => ({
    reports: (await ctx.db.query('reports').collect()).length,
    writeLimits: (await ctx.db.query('writeLimits').collect()).length,
    writeRequests: (await ctx.db.query('writeRequests').collect()).length,
  }));
}

const empty = { reports: 0, writeLimits: 0, writeRequests: 0 };

test('a save with the key stores the report once and answers its id', async () => {
  const t = convexTest(schema, modules);
  const r = await post(t, '/map/save', { ...report, request_id: REQUEST });
  expect(r.status).toBe(200);
  expect(r.json).toMatchObject({ repeated: false });
  const row = await t.run(async (ctx) => await ctx.db.get(r.json.id as never));
  expect(row).toMatchObject({ category: 'pavement_defect', lat: 37.765, lng: -122.419, place: 'San Francisco' });
  expect(row).not.toHaveProperty('request_id');
  expect(row).not.toHaveProperty('key');
  expect(JSON.stringify(row)).not.toContain(KEY);
  expect(r.text).not.toContain(KEY);
});

test('a repeated save with the same request id returns the same pin and writes nothing more', async () => {
  const t = convexTest(schema, modules);
  const first = await post(t, '/map/save', { ...report, request_id: REQUEST });
  const again = await post(t, '/map/save', { ...report, request_id: REQUEST });
  expect(again.status).toBe(200);
  expect(again.json).toEqual({ id: first.json.id, repeated: true });
  expect(await sizes(t)).toEqual({ reports: 1, writeLimits: 1, writeRequests: 1 });
  const count = await t.run(async (ctx) => (await ctx.db.query('writeLimits').first())?.count);
  expect(count).toBe(1);
});

const refusedKeys: [string, string | null][] = [
  ['no authorization header', null],
  ['an empty key', ''],
  ['a wrong key of the same length', KEY.slice(0, -1) + 'X'],
  ['a prefix of the key', KEY.slice(0, -1)],
  ['the key with one more character', KEY + 'a'],
  ['a key over the maximum length', KEY + 'a'.repeat(WRITE_KEY_MAX)],
];

test.each(refusedKeys)('a save with %s is refused the same way and writes nothing', async (_name, key) => {
  const t = convexTest(schema, modules);
  const r = await post(t, '/map/save', { ...report, request_id: REQUEST }, key);
  expect(r.status).toBe(403);
  expect(r.json).toEqual({ error: CLOSED });
  expect(await sizes(t)).toEqual(empty);
});

test('the scheme must be Bearer', async () => {
  const t = convexTest(schema, modules);
  for (const authorization of [KEY, `Xearer ${KEY}`, `bearer ${KEY}`, `Basic ${KEY}`, `Bearer  ${KEY}`]) {
    const response = await t.fetch('/map/save', {
      method: 'POST',
      headers: { authorization, 'content-type': 'application/json' },
      body: JSON.stringify({ ...report, request_id: REQUEST }),
    });
    expect(response.status).toBe(403);
  }
  expect((await sizes(t)).reports).toBe(0);
});

test.each([
  ['unset', undefined],
  ['empty', ''],
  ['shorter than the minimum', 'k'.repeat(WRITE_KEY_MIN - 1)],
  ['longer than the maximum', 'k'.repeat(WRITE_KEY_MAX + 1)],
])('every write is refused the same way while MAP_WRITE_KEY is %s', async (_name, value) => {
  vi.stubEnv('MAP_WRITE_KEY', value);
  const t = convexTest(schema, modules);
  for (const key of [null, '', KEY, value ?? '']) {
    const r = await post(t, '/map/save', { ...report, request_id: REQUEST }, key);
    expect([r.status, r.json]).toEqual([403, { error: CLOSED }]);
  }
  const id = await t.mutation(internal.reports.insertReport, report);
  const c = await post(t, '/map/confirm', { id, request_id: REQUEST }, KEY);
  expect([c.status, c.json]).toEqual([403, { error: CLOSED }]);
  expect(await sizes(t)).toMatchObject({ reports: 1, writeRequests: 0 });
});

test('the key is checked before anything else, so a keyless call learns nothing', async () => {
  const t = convexTest(schema, modules);
  const keyless = await post(t, '/map/save', { ...report, category: 'encampment', request_id: REQUEST }, null);
  expect([keyless.status, keyless.json]).toEqual([403, { error: CLOSED }]);
  const garbage = await post(t, '/map/save', null, null, 'not json');
  expect([garbage.status, garbage.json]).toEqual([403, { error: CLOSED }]);
  const keyed = await post(t, '/map/save', { ...report, category: 'encampment', request_id: REQUEST });
  expect([keyed.status, keyed.json]).toEqual([422, { error: 'encampment_not_mapped' }]);
});

test.each([
  ['not JSON', 'not json'],
  ['a JSON array', '[]'],
  ['JSON null', 'null'],
  ['a body over the cap', JSON.stringify({ ...report, request_id: REQUEST, display_name: 'x'.repeat(BODY_MAX) })],
])('a keyed save with %s is a 400', async (_name, raw) => {
  const t = convexTest(schema, modules);
  const r = await post(t, '/map/save', null, KEY, raw);
  expect([r.status, r.json]).toEqual([400, { error: 'bad_request' }]);
  expect(await sizes(t)).toEqual(empty);
});

test.each([
  ['a missing request id', { ...report }],
  ['a missing category', { ...report, request_id: REQUEST, category: undefined }],
  ['the key sent as a field', { ...report, request_id: REQUEST, key: KEY }],
  ['an unknown field', { ...report, request_id: REQUEST, _id: 'x' }],
])('a keyed save with %s is a 400 that writes nothing', async (_name, body) => {
  const t = convexTest(schema, modules);
  const r = await post(t, '/map/save', body);
  expect([r.status, r.json]).toEqual([400, { error: 'bad_request' }]);
  expect(r.text).not.toContain(KEY);
  expect(await sizes(t)).toEqual(empty);
});

test.each([
  ['no request id', { id: 'x' }],
  ['an extra field', { id: 'x', request_id: REQUEST, key: KEY }],
])('a keyed +1 with %s is a 400', async (_name, body) => {
  const t = convexTest(schema, modules);
  const r = await post(t, '/map/confirm', body);
  expect([r.status, r.json]).toEqual([400, { error: 'bad_request' }]);
});

test('an error that is not one of the map\'s own refusals answers 503, so the app treats it as passing', async () => {
  const t = convexTest(schema, modules);
  const r = await post(t, '/map/save', { ...report, request_id: REQUEST, lat: 'north' });
  expect([r.status, r.json]).toEqual([503, { error: 'map_unavailable' }]);
  expect(r.text).not.toContain('north');
  expect(await sizes(t)).toEqual(empty);
});

test.each([
  ['a short request id', { ...report, request_id: REQUEST.slice(1) }],
  ['a long request id', { ...report, request_id: REQUEST + '0' }],
  ['an upper-case request id', { ...report, request_id: REQUEST.toUpperCase() }],
  ['a request id with other characters', { ...report, request_id: REQUEST.slice(0, -1) + '-' }],
  ['the demo-seed model version', { ...report, request_id: REQUEST, model_version: 'demo-seed' }],
  ['an unknown category', { ...report, request_id: REQUEST, category: 'dragons' }],
])('a keyed save with %s is refused as map_rejected, without echoing anything', async (_name, body) => {
  const t = convexTest(schema, modules);
  const r = await post(t, '/map/save', body);
  expect([r.status, r.json]).toEqual([422, { error: 'map_rejected' }]);
  expect(r.text).not.toContain(KEY);
  expect(r.text).not.toContain('37.765');
  expect(await sizes(t)).toMatchObject({ reports: 0, writeRequests: 0 });
});

test('a +1 needs the key, counts once per request id, and repeats answer the same count', async () => {
  const t = convexTest(schema, modules);
  const id = await t.mutation(internal.reports.insertReport, report);
  const refused = await post(t, '/map/confirm', { id, request_id: REQUEST }, 'wrong');
  expect([refused.status, refused.json]).toEqual([403, { error: CLOSED }]);
  const first = await post(t, '/map/confirm', { id, request_id: REQUEST });
  expect([first.status, first.json]).toEqual([200, { confirmations: 1, repeated: false }]);
  const repeat = await post(t, '/map/confirm', { id, request_id: REQUEST });
  expect([repeat.status, repeat.json]).toEqual([200, { confirmations: 1, repeated: true }]);
  const second = await post(t, '/map/confirm', { id, request_id: rid(2) });
  expect(second.json).toEqual({ confirmations: 2, repeated: false });
  expect(await t.run(async (ctx) => (await ctx.db.get(id))?.confirmations)).toBe(2);
});

test('save ids and +1 ids are kept apart, so the same id under each is two separate writes', async () => {
  const t = convexTest(schema, modules);
  const saved = await post(t, '/map/save', { ...report, request_id: REQUEST });
  const plus = await post(t, '/map/confirm', { id: saved.json.id, request_id: REQUEST });
  expect([plus.status, plus.json]).toEqual([200, { confirmations: 1, repeated: false }]);
  const other = await post(t, '/map/save', { ...report, request_id: rid(7) });
  await post(t, '/map/confirm', { id: other.json.id, request_id: rid(8) });
  const again = await post(t, '/map/save', { ...report, request_id: rid(8) });
  expect([again.status, again.json.repeated]).toEqual([200, false]);
  expect(again.json.id).not.toBe(other.json.id);
  expect(await sizes(t)).toMatchObject({ reports: 3, writeRequests: 5 });
});

test('a +1 id cannot be moved to another report', async () => {
  const t = convexTest(schema, modules);
  const first = await t.mutation(internal.reports.insertReport, report);
  const second = await t.mutation(internal.reports.insertReport, report);
  await post(t, '/map/confirm', { id: first, request_id: rid(1) });
  const moved = await post(t, '/map/confirm', { id: second, request_id: rid(1) });
  expect([moved.status, moved.json]).toEqual([409, { error: 'request_reused' }]);
  expect(await t.run(async (ctx) => (await ctx.db.get(second))?.confirmations ?? 0)).toBe(0);
});

test('two identical saves arriving at the same moment make one pin and answer the same id', async () => {
  const t = convexTest(schema, modules);
  const [a, b] = await Promise.all([
    post(t, '/map/save', { ...report, request_id: REQUEST }),
    post(t, '/map/save', { ...report, request_id: REQUEST }),
  ]);
  expect([a.status, b.status]).toEqual([200, 200]);
  expect(a.json.id).toBe(b.json.id);
  expect([a.json.repeated, b.json.repeated].sort()).toEqual([false, true]);
  expect(await sizes(t)).toEqual({ reports: 1, writeLimits: 1, writeRequests: 1 });
});

test('two identical +1s arriving at the same moment count once', async () => {
  const t = convexTest(schema, modules);
  const id = await t.mutation(internal.reports.insertReport, report);
  const [a, b] = await Promise.all([
    post(t, '/map/confirm', { id, request_id: REQUEST }),
    post(t, '/map/confirm', { id, request_id: REQUEST }),
  ]);
  expect([a.json.confirmations, b.json.confirmations]).toEqual([1, 1]);
  expect(await t.run(async (ctx) => (await ctx.db.get(id))?.confirmations)).toBe(1);
});

test('a +1 on a report that is gone is a 404', async () => {
  const t = convexTest(schema, modules);
  const id = await t.mutation(internal.reports.insertReport, report);
  await t.run(async (ctx) => await ctx.db.delete(id));
  const r = await post(t, '/map/confirm', { id, request_id: REQUEST });
  expect([r.status, r.json]).toEqual([404, { error: 'not_found' }]);
});

test('keyed saves still meet the shared window, and keyless calls do not use it up', async () => {
  const t = convexTest(schema, modules);
  for (let i = 0; i < LIMITS.save + 5; i += 1) {
    expect((await post(t, '/map/save', { ...report, request_id: rid(1000 + i) }, null)).status).toBe(403);
  }
  for (let i = 0; i < LIMITS.save; i += 1) {
    expect((await post(t, '/map/save', { ...report, request_id: rid(2000 + i) })).status).toBe(200);
  }
  const over = await post(t, '/map/save', { ...report, request_id: rid(3000) });
  expect([over.status, over.json]).toEqual([429, { error: 'rate_limited' }]);
  expect((await sizes(t)).reports).toBe(LIMITS.save);
});

test('old app builds that still call reports:save or reports:confirm get app_update_needed and write nothing', async () => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(api.reports.save, { ...report, address: null, title_en: '' })).rejects.toThrow(/app_update_needed/);
  const id = await t.mutation(internal.reports.insertReport, report);
  await expect(t.mutation(api.reports.confirm, { id })).rejects.toThrow(/app_update_needed/);
  expect(await sizes(t)).toMatchObject({ reports: 1, writeLimits: 1, writeRequests: 0 });
  expect(await t.run(async (ctx) => (await ctx.db.get(id))?.confirmations ?? 0)).toBe(0);
});

test('write receipts are deleted after a day and newer ones are kept', async () => {
  const t = convexTest(schema, modules);
  await post(t, '/map/save', { ...report, request_id: REQUEST });
  vi.setSystemTime(Date.now() + REQUEST_KEEP_MS / 2);
  await post(t, '/map/save', { ...report, request_id: rid(4000) });
  vi.setSystemTime(Date.now() + REQUEST_KEEP_MS / 2 + 1000);
  expect(await t.mutation(internal.mapWrites.expireRequests, {})).toEqual({ deleted: 1 });
  expect((await sizes(t)).writeRequests).toBe(1);
  expect((await sizes(t)).reports).toBe(2);
});

test('the receipt clean-up works through a flood in batches until none are left', async () => {
  const t = convexTest(schema, modules);
  const id = await t.mutation(internal.reports.insertReport, report);
  await t.run(async (ctx) => {
    for (let i = 0; i < REQUEST_BATCH * 2 + 3; i += 1) {
      await ctx.db.insert('writeRequests', { request_id: rid(i), kind: 'confirm', report: id, confirmations: 1 });
    }
  });
  vi.setSystemTime(Date.now() + REQUEST_KEEP_MS + 1000);
  expect(await t.mutation(internal.mapWrites.expireRequests, {})).toEqual({ deleted: REQUEST_BATCH });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect((await sizes(t)).writeRequests).toBe(0);
});

test('error codes are read whether they arrive plain or JSON-encoded, and anything else is no code', () => {
  expect(errorCode(new ConvexError('rate_limited'))).toBe('rate_limited');
  expect(errorCode(new ConvexError('"rate_limited"'))).toBe('rate_limited');
  expect(errorCode(new ConvexError('"not closed'))).toBeNull();
  expect(errorCode(new ConvexError('"[1]"'))).toBe('[1]');
  expect(errorCode(new ConvexError({ code: 'rate_limited' }))).toBeNull();
  expect(errorCode(new Error('rate_limited'))).toBeNull();
  expect(errorCode('rate_limited')).toBeNull();
});
