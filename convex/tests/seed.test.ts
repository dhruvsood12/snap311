import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import tables from '../../serve/cities/data/area_names.json';
import { api, internal } from '../functions/_generated/api';
import { cleanAreaName } from '../functions/areaName';
import schema from '../functions/schema';

const modules = import.meta.glob('../functions/**/*.*s');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-17T20:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

async function rows(t: ReturnType<typeof convexTest>) {
  return await t.run(async (ctx) => await ctx.db.query('reports').collect());
}

function onGrid(value: number) {
  return Number(value.toFixed(3)) === value;
}

const MAIN_POINTS = [
  [37.76512, -122.41948],
  [37.76531, -122.41931],
  [37.76488, -122.41962],
  [37.7793, -122.4193],
  [37.7841, -122.4076],
  [37.7609, -122.435],
  [37.7735, -122.4645],
];

const coarse = (value: number) => Math.round(value * 1000) / 1000;

test('the demo seed stores no address or title, and stores each of main\'s points rounded', async () => {
  const t = convexTest(schema, modules);
  expect(await t.mutation(internal.seed.demo, {})).toEqual({ removed: 0, inserted: 7 });
  const seeded = await rows(t);
  expect(seeded).toHaveLength(7);
  for (const row of seeded) {
    expect(row).not.toHaveProperty('address');
    expect(row).not.toHaveProperty('title_en');
    expect(row.category).not.toBe('encampment');
    expect(onGrid(row.lat) && onGrid(row.lng)).toBe(true);
  }
  expect(seeded.map((row) => [row.lat, row.lng])).toEqual(MAIN_POINTS.map(([lat, lng]) => [coarse(lat), coarse(lng)]));
  for (const row of seeded) {
    expect(row).not.toHaveProperty('cluster_lat');
    expect(row).not.toHaveProperty('cluster_lng');
  }
});

test('the demo seed keeps main\'s 3-report cluster together, at its newest report\'s public point', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.demo, {});
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters.map((cluster) => cluster.count).sort()).toEqual([1, 1, 1, 1, 3]);
  expect(clusters.find((cluster) => cluster.count === 3)).toMatchObject({ lat: 37.765, lng: -122.42 });
  expect(JSON.stringify(clusters)).not.toMatch(/cluster_|37\.7651|37\.7653|37\.7649/);
});

test('a moved demo cluster keeps main\'s spacing and ignores the address', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.demo, { lat: 34.05371, lng: -118.24283, address: '200 N Spring St', category: 'graffiti' });
  const seeded = await rows(t);
  const moved = seeded.filter((row) => row.category === 'graffiti' && row.lat < 35);
  expect(moved).toHaveLength(3);
  const [dLat, dLng] = [34.05371 - 37.76512, -118.24283 - -122.41948];
  expect(moved.map((row) => [row.lat, row.lng])).toEqual(
    MAIN_POINTS.slice(0, 3).map(([lat, lng]) => [coarse(lat + dLat), coarse(lng + dLng)]),
  );
  for (const row of moved) {
    expect(row).not.toHaveProperty('address');
    expect(row).not.toHaveProperty('title_en');
    expect(onGrid(row.lat) && onGrid(row.lng)).toBe(true);
  }
  expect(JSON.stringify(seeded)).not.toMatch(/Spring St/);
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters.find((cluster) => cluster.count === 3)).toMatchObject({ lat: 34.053, lng: -118.243 });
});

const MAIN_AREAS = ['Mission', 'Mission', 'Mission', undefined, undefined, 'Castro and Upper Market', undefined];

test('the demo seed names the area only where a hand-picked San Francisco name fits the point', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.demo, {});
  const seeded = await rows(t);
  expect(seeded.map((row) => row.area)).toEqual(MAIN_AREAS);
  const shown = new Set(Object.values(tables.sf));
  for (const row of seeded.filter((row) => row.area !== undefined)) {
    expect(shown.has(row.area as string)).toBe(true);
    expect(cleanAreaName(row.area)).toBe(row.area);
  }
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters.find((cluster) => cluster.count === 3)?.latest).toMatchObject({ area: 'Mission' });
});

test('a moved demo cluster carries no area, and the rows that stay keep theirs', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.demo, { lat: 34.05371, lng: -118.24283 });
  const seeded = await rows(t);
  expect(seeded.map((row) => row.area)).toEqual([undefined, undefined, undefined, ...MAIN_AREAS.slice(3)]);
});

test('the demo seed refuses the encampment category and writes nothing', async () => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(internal.seed.demo, { category: 'encampment' })).rejects.toThrow(/encampment/);
  expect(await rows(t)).toHaveLength(0);
});

test('every demo row already passes the backfill unchanged', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.demo, {});
  expect(await t.mutation(internal.backfill.run, { dryRun: true })).toMatchObject({
    scanned: 7,
    deleted: 0,
    patched: 0,
    unchanged: 7,
  });
});

test('re-seeding replaces the earlier demo rows', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.demo, {});
  expect(await t.mutation(internal.seed.demo, {})).toEqual({ removed: 7, inserted: 7 });
  expect(await rows(t)).toHaveLength(7);
});

const testRow = (model_version: string) => ({
  category: 'pavement_defect',
  display_name: 'Pothole or street pavement damage',
  agency: 'PW - Street and Sewer Repair',
  lat: 37.76,
  lng: -122.42,
  location_source: 'gps' as const,
  language: 'en',
  model_label: 'pavement_defect',
  confidence: 0.9,
  chosen_by: 'model' as const,
  agrees_with_classifier: true,
  model_version,
});

test('clear removes only test rows and keeps the demo rows and real reports', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.demo, {});
  for (const marker of ['live-check', 'mock', 'stub']) {
    await t.mutation(internal.reports.insertReport, testRow(marker));
  }
  await t.mutation(internal.reports.insertReport, testRow('ens2-siglip2-dinov2-s13'));
  expect(await t.mutation(internal.seed.clear, {})).toEqual({ removed: 3 });
  const kept = await rows(t);
  expect(kept.filter((row) => row.model_version === 'demo-seed')).toHaveLength(7);
  expect(kept.filter((row) => row.model_version === 'ens2-siglip2-dinov2-s13')).toHaveLength(1);
  expect(kept).toHaveLength(8);
});

test('re-seeding also removes test rows but keeps real reports', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, testRow('live-check'));
  await t.mutation(internal.reports.insertReport, testRow('ens2-siglip2-dinov2-s13'));
  expect(await t.mutation(internal.seed.demo, {})).toEqual({ removed: 1, inserted: 7 });
  expect((await rows(t)).filter((row) => row.model_version === 'ens2-siglip2-dinov2-s13')).toHaveLength(1);
});
