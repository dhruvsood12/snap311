import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from '../functions/_generated/api';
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

test('the demo seed stores no address or title, rounded points, and the San Francisco place', async () => {
  const t = convexTest(schema, modules);
  expect(await t.mutation(internal.seed.demo, {})).toEqual({ removed: 0, inserted: 7 });
  const seeded = await rows(t);
  expect(seeded).toHaveLength(7);
  for (const row of seeded) {
    expect(row).not.toHaveProperty('address');
    expect(row).not.toHaveProperty('title_en');
    expect(row.category).not.toBe('encampment');
    expect(onGrid(row.lat) && onGrid(row.lng)).toBe(true);
    expect(row.place).toBe('San Francisco');
    expect(row.jurisdiction).toBe('sf');
  }
});

test('the demo seed keeps its 3-report cluster together after rounding', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.demo, {});
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters.map((cluster) => cluster.count).sort()).toEqual([1, 1, 1, 1, 3]);
  expect(clusters.find((cluster) => cluster.count === 3)).toMatchObject({ lat: 37.765, lng: -122.419 });
});

test('a moved demo cluster ignores the address and stores a null place and no jurisdiction', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.demo, { lat: 34.05371, lng: -118.24283, address: '200 N Spring St', category: 'graffiti' });
  const seeded = await rows(t);
  const moved = seeded.filter((row) => row.category === 'graffiti' && row.lat < 35);
  expect(moved).toHaveLength(3);
  for (const row of moved) {
    expect(row).not.toHaveProperty('address');
    expect(row).not.toHaveProperty('title_en');
    expect(row).not.toHaveProperty('jurisdiction');
    expect(row.place).toBeNull();
    expect(onGrid(row.lat) && onGrid(row.lng)).toBe(true);
  }
  expect(JSON.stringify(seeded)).not.toMatch(/Spring St/);
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters.find((cluster) => cluster.count === 3)).toMatchObject({ lat: 34.054, lng: -118.243 });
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

test('re-seeding replaces the earlier demo rows and clear removes them', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.demo, {});
  expect(await t.mutation(internal.seed.demo, {})).toEqual({ removed: 7, inserted: 7 });
  expect(await t.mutation(internal.seed.clear, {})).toEqual({ removed: 7 });
  expect(await rows(t)).toHaveLength(0);
});
