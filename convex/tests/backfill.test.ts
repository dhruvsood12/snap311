import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from '../functions/_generated/api';
import schema from '../functions/schema';

const modules = import.meta.glob('../functions/**/*.*s');

const base = {
  display_name: 'Pothole or street pavement damage',
  agency: 'PW - Street and Sewer Repair',
  location_source: 'gps' as const,
  language: 'en',
  model_label: 'pavement_defect',
  confidence: 0.9,
  chosen_by: 'model' as const,
  agrees_with_classifier: true,
  model_version: 'test',
};

const ROWS: Record<string, Record<string, unknown>> = {
  v1Pothole: {
    ...base,
    category: 'pavement_defect',
    lat: 37.76512,
    lng: -122.41948,
    address: '2001 Mission St',
    title_en: 'Large pothole outside 2001 Mission St',
    confirmations: 2,
    city_open_nearby: 1,
  },
  v1Encampment: {
    ...base,
    category: 'encampment',
    lat: 37.7793,
    lng: -122.4193,
    address: '1 Dr Carlton B Goodlett Pl',
    title_en: 'Tent on the sidewalk',
  },
  v1Streetlight: {
    ...base,
    category: 'streetlight',
    lat: 37.7841,
    lng: -122.4076,
    address: null,
    title_en: 'Streetlight out at the corner',
  },
  v1OnGrid: {
    ...base,
    category: 'graffiti',
    lat: 37.761,
    lng: -122.435,
    address: '500 Castro St',
    title_en: 'Graffiti on a utility box',
  },
  v2Graffiti: {
    ...base,
    category: 'graffiti',
    lat: 37.761,
    lng: -122.435,
    place: null,
  },
  v2Placed: {
    ...base,
    category: 'pavement_defect',
    lat: 37.784,
    lng: -122.408,
    place: 'San Francisco',
    jurisdiction: 'sf',
    authority_group: 'streets',
    confirmations: 5,
  },
  seededEncampment: { ...base, category: 'encampment', lat: 37.765, lng: -122.419, place: null },
};

type Name = keyof typeof ROWS;
type Result = {
  dryRun: boolean;
  scanned: number;
  deleted: number;
  patched: number;
  unchanged: number;
  cursor: string;
  isDone: boolean;
  rows: number;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-17T20:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

async function seed(t: ReturnType<typeof convexTest>) {
  const ids = {} as Record<Name, string>;
  for (const [name, fields] of Object.entries(ROWS)) {
    ids[name] = await t.run(async (ctx) => await ctx.db.insert('reports', fields as never));
  }
  return ids;
}

async function snapshot(t: ReturnType<typeof convexTest>) {
  return await t.run(async (ctx) => await ctx.db.query('reports').collect());
}

async function rowCount(t: ReturnType<typeof convexTest>) {
  return ((await t.mutation(internal.backfill.run, { batchSize: 1 })) as Result).rows;
}

async function runAll(t: ReturnType<typeof convexTest>, args: { dryRun?: boolean; batchSize?: number }) {
  const pages: Result[] = [];
  let cursor: string | null = null;
  let confirm = args.dryRun === false ? await rowCount(t) : undefined;
  for (let i = 0; i < 20; i++) {
    const page = (await t.mutation(internal.backfill.run, { ...args, cursor, confirm })) as Result;
    confirm = args.dryRun === false ? page.rows : undefined;
    pages.push(page);
    if (page.isDone) {
      break;
    }
    cursor = page.cursor;
  }
  const sum = (key: 'scanned' | 'deleted' | 'patched' | 'unchanged') =>
    pages.reduce((total, page) => total + page[key], 0);
  return {
    pages,
    totals: { scanned: sum('scanned'), deleted: sum('deleted'), patched: sum('patched'), unchanged: sum('unchanged') },
  };
}

test('a dry run counts what would change and writes nothing', async () => {
  const t = convexTest(schema, modules);
  await seed(t);
  const before = await snapshot(t);
  const result = await t.mutation(internal.backfill.run, { dryRun: true });
  expect(result).toEqual({
    dryRun: true,
    scanned: 7,
    deleted: 2,
    patched: 3,
    unchanged: 2,
    cursor: expect.any(String),
    isDone: true,
    rows: 7,
  });
  expect(await snapshot(t)).toEqual(before);
});

test('a bare run is a dry run: it reports what it would change and changes nothing', async () => {
  const t = convexTest(schema, modules);
  await seed(t);
  const before = await snapshot(t);
  expect(await t.mutation(internal.backfill.run, {})).toMatchObject({ dryRun: true, deleted: 2, patched: 3, rows: 7 });
  expect(await snapshot(t)).toStrictEqual(before);
});

test('a confirm without dryRun false is still a dry run', async () => {
  const t = convexTest(schema, modules);
  await seed(t);
  const before = await snapshot(t);
  expect(await t.mutation(internal.backfill.run, { confirm: 7 })).toMatchObject({ dryRun: true, rows: 7 });
  expect(await snapshot(t)).toStrictEqual(before);
});

test.each([undefined, 0, 6, 8, 7.5, NaN])(
  'a live run with confirm %s, not the row count of 7, is refused and changes nothing',
  async (confirm) => {
    const t = convexTest(schema, modules);
    await seed(t);
    const before = await snapshot(t);
    await expect(t.mutation(internal.backfill.run, { dryRun: false, confirm })).rejects.toThrow(
      /confirm must equal the row count/,
    );
    expect(await snapshot(t)).toStrictEqual(before);
  },
);

test('a live run is refused when a report was saved after the dry run counted the rows', async () => {
  const t = convexTest(schema, modules);
  await seed(t);
  const { rows } = (await t.mutation(internal.backfill.run, {})) as Result;
  await t.mutation(internal.reports.insertReport, { ...base, category: 'graffiti', lat: 37.76, lng: -122.43 });
  const before = await snapshot(t);
  await expect(t.mutation(internal.backfill.run, { dryRun: false, confirm: rows })).rejects.toThrow(
    /confirm must equal the row count \(8\)/,
  );
  expect(await snapshot(t)).toStrictEqual(before);
});

test('the backfill rounds and strips old rows and deletes encampment rows', async () => {
  const t = convexTest(schema, modules);
  const ids = await seed(t);
  const before = Object.fromEntries((await snapshot(t)).map((doc) => [doc._id, doc]));
  const result = await t.mutation(internal.backfill.run, { dryRun: false, confirm: 7 });
  expect(result).toEqual({
    dryRun: false,
    scanned: 7,
    deleted: 2,
    patched: 3,
    unchanged: 2,
    cursor: expect.any(String),
    isDone: true,
    rows: 5,
  });
  const after = Object.fromEntries((await snapshot(t)).map((doc) => [doc._id, doc]));
  expect(Object.keys(after).sort()).toEqual(
    [ids.v1Pothole, ids.v1Streetlight, ids.v1OnGrid, ids.v2Graffiti, ids.v2Placed].sort(),
  );
  const stripped = (name: Name, lat: number, lng: number) => {
    const { address: _address, title_en: _title, ...kept } = before[ids[name]];
    return { ...kept, lat, lng, place: null };
  };
  expect(after[ids.v1Pothole]).toStrictEqual(stripped('v1Pothole', 37.765, -122.419));
  expect(after[ids.v1Streetlight]).toStrictEqual(stripped('v1Streetlight', 37.784, -122.408));
  expect(after[ids.v1OnGrid]).toStrictEqual(stripped('v1OnGrid', 37.761, -122.435));
  expect(after[ids.v2Graffiti]).toStrictEqual(before[ids.v2Graffiti]);
  expect(after[ids.v2Placed]).toStrictEqual(before[ids.v2Placed]);
  for (const doc of Object.values(after)) {
    expect(doc).not.toHaveProperty('address');
    expect(doc).not.toHaveProperty('title_en');
  }
});

test('running the backfill again changes nothing', async () => {
  const t = convexTest(schema, modules);
  await seed(t);
  await t.mutation(internal.backfill.run, { dryRun: false, confirm: 7 });
  const once = await snapshot(t);
  const again = await t.mutation(internal.backfill.run, { dryRun: false, confirm: 5 });
  expect(again).toEqual({
    dryRun: false,
    scanned: 5,
    deleted: 0,
    patched: 0,
    unchanged: 5,
    cursor: expect.any(String),
    isDone: true,
    rows: 5,
  });
  expect(await snapshot(t)).toStrictEqual(once);
  expect(await t.mutation(internal.backfill.run, { dryRun: true })).toMatchObject({ deleted: 0, patched: 0, unchanged: 5 });
});

test('the backfill pages through the table, and a paged dry run counts the same as the paged run', async () => {
  const t = convexTest(schema, modules);
  await seed(t);
  const dry = await runAll(t, { dryRun: true, batchSize: 2 });
  expect(dry.pages[0].isDone).toBe(false);
  expect(dry.pages.every((page) => page.scanned <= 2)).toBe(true);
  expect(dry.totals).toEqual({ scanned: 7, deleted: 2, patched: 3, unchanged: 2 });
  const real = await runAll(t, { dryRun: false, batchSize: 2 });
  expect(real.pages[0].isDone).toBe(false);
  expect(real.pages.every((page) => page.scanned <= 2)).toBe(true);
  expect(real.totals).toEqual(dry.totals);
  const rows = await snapshot(t);
  expect(rows).toHaveLength(5);
  expect(rows.some((doc) => doc.category === 'encampment')).toBe(false);
  expect((await runAll(t, { dryRun: false, batchSize: 2 })).totals).toEqual({
    scanned: 5,
    deleted: 0,
    patched: 0,
    unchanged: 5,
  });
});

test('a report saved by the new save is left as it is', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, {
    ...base,
    category: 'pavement_defect',
    lat: 37.76512,
    lng: -122.41948,
    address: '2001 Mission St',
    title_en: 'Pothole',
    jurisdiction: 'la',
  });
  const before = await snapshot(t);
  expect(await t.mutation(internal.backfill.run, { dryRun: false, confirm: 1 })).toMatchObject({
    deleted: 0,
    patched: 0,
    unchanged: 1,
  });
  expect(await snapshot(t)).toStrictEqual(before);
});

test.each([0, -1, 1001, 2.5, NaN, Infinity])('the backfill refuses a batchSize of %s and writes nothing', async (batchSize) => {
  const t = convexTest(schema, modules);
  await seed(t);
  const before = await snapshot(t);
  await expect(t.mutation(internal.backfill.run, { batchSize })).rejects.toThrow(/batchSize/);
  expect(await snapshot(t)).toEqual(before);
});

test.each(['Tent by the blue door', '500 block of Castro St'])(
  'the backfill replaces a stored free-text place %j with the place its jurisdiction names',
  async (place) => {
    const t = convexTest(schema, modules);
    const [placed, bare] = await t.run(async (ctx) => [
      await ctx.db.insert('reports', { ...base, category: 'graffiti', lat: 37.761, lng: -122.435, place, jurisdiction: 'sf' }),
      await ctx.db.insert('reports', { ...base, category: 'graffiti', lat: 37.761, lng: -122.435, place }),
    ]);
    expect(await t.mutation(internal.backfill.run, { dryRun: true })).toMatchObject({ patched: 2 });
    expect(await t.mutation(internal.backfill.run, { dryRun: false, confirm: 2 })).toMatchObject({ patched: 2 });
    const docs = await t.run(async (ctx) => [await ctx.db.get(placed), await ctx.db.get(bare)]);
    expect(docs.map((doc) => doc?.place)).toEqual(['San Francisco', null]);
    expect(JSON.stringify(docs)).not.toContain(place);
  },
);

test('the backfill keeps a v1 pair 2 m apart in one cluster after it rounds their public points', async () => {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    for (const lat of [37.76549, 37.76551]) {
      await ctx.db.insert('reports', { ...base, category: 'pavement_defect', lat, lng: -122.41948, address: null });
    }
  });
  expect(await t.query(api.reports.clusters, {})).toHaveLength(1);
  expect(await t.mutation(internal.backfill.run, { dryRun: false, confirm: 2 })).toMatchObject({ patched: 2 });
  const rows = await snapshot(t);
  expect(rows.map((doc) => doc.lat)).toEqual([37.765, 37.766]);
  for (const doc of rows) {
    expect(doc).not.toHaveProperty('cluster_lat');
  }
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters.map((cluster) => cluster.count)).toEqual([2]);
});

test.each(['Jane Doe lives here', 'Encampment', 'toString', 'constructor', 'hasOwnProperty', '__proto__', ''])(
  'the backfill deletes a row with the unknown category %j and keeps the rest',
  async (category) => {
    const t = convexTest(schema, modules);
    const [bad, good] = await t.run(async (ctx) => [
      await ctx.db.insert('reports', { ...base, category, lat: 37.761, lng: -122.435 }),
      await ctx.db.insert('reports', { ...base, category: 'graffiti', lat: 37.761, lng: -122.435 }),
    ]);
    const before = await snapshot(t);
    expect(await t.mutation(internal.backfill.run, {})).toMatchObject({ deleted: 1, rows: 2 });
    expect(await snapshot(t)).toStrictEqual(before);
    expect(await t.mutation(internal.backfill.run, { dryRun: false, confirm: 2 })).toMatchObject({ deleted: 1, rows: 1 });
    expect((await snapshot(t)).map((doc) => doc._id)).toEqual([good]);
    expect(await t.run(async (ctx) => await ctx.db.get(bad))).toBeNull();
  },
);

test.each(['Jane Doe, 12 Elm St, apt 3', 'SF', 'caltrans', 'toString', ''])(
  'the backfill clears the unknown jurisdiction %j and keeps a known one',
  async (jurisdiction) => {
    const t = convexTest(schema, modules);
    const [bad, good] = await t.run(async (ctx) => [
      await ctx.db.insert('reports', { ...base, category: 'graffiti', lat: 37.761, lng: -122.435, jurisdiction, place: null }),
      await ctx.db.insert('reports', {
        ...base,
        category: 'graffiti',
        lat: 37.761,
        lng: -122.435,
        jurisdiction: 'sf',
        place: 'San Francisco',
      }),
    ]);
    expect(await t.mutation(internal.backfill.run, {})).toMatchObject({ patched: 1, unchanged: 1 });
    expect(await t.mutation(internal.backfill.run, { dryRun: false, confirm: 2 })).toMatchObject({ patched: 1, unchanged: 1 });
    const [cleared, kept] = await t.run(async (ctx) => [await ctx.db.get(bad), await ctx.db.get(good)]);
    expect(cleared).not.toHaveProperty('jurisdiction');
    expect(cleared?.place).toBeNull();
    expect([kept?.jurisdiction, kept?.place]).toEqual(['sf', 'San Francisco']);
    expect(await t.mutation(internal.backfill.run, {})).toMatchObject({ patched: 0, unchanged: 2 });
  },
);
