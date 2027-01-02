import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import categories from '../../contracts/categories.json';
import workGroups from '../../contracts/work_groups.json';
import { api, internal } from '../functions/_generated/api';
import { PLACE_BY_JUR, groupOf } from '../functions/reports';
import schema, { authorityGroup } from '../functions/schema';

const modules = import.meta.glob('../functions/**/*.*s');
const packs = import.meta.glob('../../contracts/jurisdictions/*.json', { eager: true, import: 'default' }) as Record<
  string,
  { id: string; name: string }
>;

const GROUP_OF = workGroups.labels as Record<string, string>;
const PUBLIC_KEYS = ['authority_group', 'category', 'confirmations', 'day', 'jurisdiction', 'lat', 'lng', 'place'];
const OPTIONAL_PUBLIC_KEYS = ['area', 'demo'];
const CLUSTER_KEYS = ['confirmations', 'count', 'first_day', 'id', 'last_day', 'lat', 'latest', 'lng'];

const report = {
  category: 'pavement_defect',
  display_name: 'Pothole or street pavement damage',
  agency: 'PW - Street and Sewer Repair',
  lat: 37.76512,
  lng: -122.41948,
  address: '2001 Mission St',
  location_source: 'gps' as const,
  language: 'en',
  title_en: 'Large pothole outside 2001 Mission St',
  model_label: 'pavement_defect',
  confidence: 0.9,
  chosen_by: 'model' as const,
  agrees_with_classifier: true,
  model_version: 'test',
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-17T20:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

async function storedRows(t: ReturnType<typeof convexTest>) {
  return await t.run(async (ctx) => await ctx.db.query('reports').collect());
}

async function insertRaw(t: ReturnType<typeof convexTest>, fields: Record<string, unknown>) {
  return await t.run(async (ctx) => await ctx.db.insert('reports', { ...report, ...fields } as never));
}

test('save refuses an encampment report and stores nothing', async () => {
  const t = convexTest(schema, modules);
  await expect(
    t.mutation(internal.reports.insertReport, { ...report, category: 'encampment', model_label: 'encampment' }),
  ).rejects.toThrow(/encampment_not_mapped/);
  expect(await storedRows(t)).toHaveLength(0);
});

test('save never stores the address or the English title', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, report);
  const [row] = await storedRows(t);
  expect(row.address).toBeUndefined();
  expect(row.title_en).toBeUndefined();
  expect(JSON.stringify(row)).not.toMatch(/Mission|pothole outside/);
});

test('save accepts a v1 app call that leaves out the address and title', async () => {
  const t = convexTest(schema, modules);
  const { address: _address, title_en: _title, ...v2 } = report;
  await t.mutation(internal.reports.insertReport, v2);
  expect(await storedRows(t)).toHaveLength(1);
});

test.each([
  [37.76512, -122.41948, 37.765, -122.419],
  [34.05349, -118.24532, 34.053, -118.245],
  [32.71571, -117.16109, 32.716, -117.161],
  [36.7378, -119.7871, 36.738, -119.787],
  [0.0004, -0.0004, 0, 0],
  [90, -180, 90, -180],
])('save stores %f, %f rounded to %f, %f', async (lat, lng, roundedLat, roundedLng) => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, { ...report, lat, lng });
  const [row] = await storedRows(t);
  expect(row.lat).toBe(roundedLat);
  expect(row.lng).toBe(roundedLng);
});

test.each([
  [37.76512, -122.41948],
  [37.76549, -122.41951],
  [0.00004, -0.00004],
])('save stores %f, %f only at its rounded public point, with no finer point', async (lat, lng) => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, { ...report, lat, lng });
  const [row] = await storedRows(t);
  expect(row).not.toHaveProperty('cluster_lat');
  expect(row).not.toHaveProperty('cluster_lng');
  expect(JSON.stringify(row)).not.toContain(String(lat));
});

test('no public query serves a point finer than 0.001 degrees', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, { ...report, lat: 37.76512, lng: -122.41948 });
  const rows = await t.query(api.reports.listRecent, {});
  const clusters = await t.query(api.reports.clusters, {});
  for (const text of [JSON.stringify(rows), JSON.stringify(clusters)]) {
    expect(text).not.toMatch(/cluster_|37\.7651|122\.4195/);
  }
});

test('every saved point is on the 0.001 degree grid and within half a step of what was sent', async () => {
  const t = convexTest(schema, modules);
  let seed = 7;
  const next = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const sent: Array<[number, number]> = [];
  for (let i = 0; i < 19; i++) {
    const point: [number, number] = [32.5 + next() * 9.5, -124.4 + next() * 10.3];
    sent.push(point);
    await t.mutation(internal.reports.insertReport, { ...report, lat: point[0], lng: point[1] });
  }
  const rows = await storedRows(t);
  rows.forEach((row, i) => {
    for (const [value, raw] of [
      [row.lat, sent[i][0]],
      [row.lng, sent[i][1]],
    ]) {
      expect(Number(value.toFixed(3))).toBe(value);
      expect(Math.abs(value - raw)).toBeLessThanOrEqual(0.0005 + 1e-9);
    }
  });
});

const FREE_TEXT = [
  'Tent by the blue door',
  'Valencia St near Mission St',
  'Behind the Safeway on Market',
  'Jane Doe lives here',
];

test.each(FREE_TEXT)('save refuses a place argument %j and stores nothing', async (place) => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(internal.reports.insertReport, { ...report, jurisdiction: 'sf', place } as never)).rejects.toThrow(
    /Unexpected field `place`/,
  );
  expect(await storedRows(t)).toHaveLength(0);
});

test.each([
  ['sf', 'San Francisco'],
  ['la', 'Los Angeles'],
  ['sd', 'San Diego'],
  ['ca_generic', null],
  ['outside_ca', null],
  [undefined, null],
])('save derives the place from the jurisdiction %s as %j, and both queries serve it', async (jurisdiction, place) => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, jurisdiction === undefined ? report : { ...report, jurisdiction });
  const [row] = await storedRows(t);
  expect(row.place).toBe(place);
  const [served] = await t.query(api.reports.listRecent, {});
  expect(served.place).toBe(place);
  const [cluster] = await t.query(api.reports.clusters, {});
  expect(cluster.latest.place).toBe(place);
});

test('the derived place names are the contract pack names', () => {
  const names = Object.fromEntries(Object.values(packs).map((pack) => [pack.id, pack.name]));
  expect([...PLACE_BY_JUR.entries()]).toEqual([
    ['sf', names.sf],
    ['la', names.la],
    ['sd', names.sd],
  ]);
});

test.each(FREE_TEXT)('a stored free-text place %j is never served, with or without a jurisdiction', async (place) => {
  const t = convexTest(schema, modules);
  await insertRaw(t, { place, jurisdiction: 'sf' });
  await insertRaw(t, { place, lat: 37.78 });
  const rows = await t.query(api.reports.listRecent, {});
  const clusters = await t.query(api.reports.clusters, {});
  expect(rows.map((row) => row.place)).toEqual([null, 'San Francisco']);
  expect(clusters.map((cluster) => cluster.latest.place)).toEqual([null, 'San Francisco']);
  for (const text of [JSON.stringify(rows), JSON.stringify(clusters)]) {
    expect(text).not.toContain(place);
  }
});

test('save stores the jurisdiction and authority group when given', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, { ...report, jurisdiction: 'la', authority_group: 'streets' });
  const [row] = await storedRows(t);
  expect(row.jurisdiction).toBe('la');
  expect(row.authority_group).toBe('streets');
});

test('save leaves the jurisdiction and authority group out when not given', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, report);
  const [row] = await storedRows(t);
  expect(row).not.toHaveProperty('jurisdiction');
  expect(row).not.toHaveProperty('authority_group');
});

const ANSWERING = [
  ...Object.values(packs)
    .map((pack) => pack.id)
    .filter((id) => id !== 'caltrans'),
  'outside_ca',
];

test('the answering jurisdictions are the contract packs other than caltrans, plus outside_ca', () => {
  expect([...ANSWERING].sort()).toEqual(['ca_generic', 'la', 'outside_ca', 'sd', 'sf']);
});

test.each(ANSWERING)('save stores the jurisdiction %s', async (jurisdiction) => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, { ...report, jurisdiction });
  const [row] = await storedRows(t);
  expect(row.jurisdiction).toBe(jurisdiction);
});

test.each(['caltrans', 'SF', 'oakland', ''])('save refuses the jurisdiction %j and stores nothing', async (jurisdiction) => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(internal.reports.insertReport, { ...report, jurisdiction })).rejects.toThrow(/unknown jurisdiction/);
  expect(await storedRows(t)).toHaveLength(0);
});

test('the schema has exactly the five work groups', () => {
  const ids = workGroups.groups.map((group) => group.id).sort();
  expect(ids).toHaveLength(5);
  expect(authorityGroup.members.map((member) => member.value).sort()).toEqual(ids);
});

test('save stores each mappable category with its own work group', async () => {
  const t = convexTest(schema, modules);
  const mappable = categories.classes.map((c) => c.label).filter((label) => label !== 'encampment');
  for (const label of mappable) {
    await t.mutation(internal.reports.insertReport, {
      ...report,
      category: label,
      model_label: label,
      authority_group: GROUP_OF[label] as never,
    });
  }
  expect(await storedRows(t)).toHaveLength(16);
});

test('save refuses an authority group that is not the category group and stores nothing', async () => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(internal.reports.insertReport, { ...report, authority_group: 'traffic' })).rejects.toThrow(
    /authority_group does not match the category/,
  );
  expect(await storedRows(t)).toHaveLength(0);
});

test('save refuses an authority group outside the five', async () => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(internal.reports.insertReport, { ...report, authority_group: 'parks' as never })).rejects.toThrow();
  expect(await storedRows(t)).toHaveLength(0);
});

test('listRecent returns only the public fields', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, {
    ...report,
    jurisdiction: 'sf',
    authority_group: 'streets',
    city_open_nearby: 2,
  });
  const rows = await t.query(api.reports.listRecent, {});
  expect(rows).toEqual([
    {
      category: 'pavement_defect',
      authority_group: 'streets',
      jurisdiction: 'sf',
      lat: 37.765,
      lng: -122.419,
      place: 'San Francisco',
      day: '2026-12-17',
      confirmations: 0,
    },
  ]);
  expect(Object.keys(rows[0]).sort()).toEqual(PUBLIC_KEYS);
});

test('clusters returns only the public fields', async () => {
  const t = convexTest(schema, modules);
  const id = await t.mutation(internal.reports.insertReport, { ...report, jurisdiction: 'sf', authority_group: 'streets' });
  await t.mutation(internal.reports.addConfirmation, { id });
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters).toEqual([
    {
      id,
      lat: 37.765,
      lng: -122.419,
      count: 1,
      confirmations: 1,
      first_day: '2026-12-17',
      last_day: '2026-12-17',
      latest: {
        category: 'pavement_defect',
        authority_group: 'streets',
        jurisdiction: 'sf',
        lat: 37.765,
        lng: -122.419,
        place: 'San Francisco',
        day: '2026-12-17',
        confirmations: 1,
      },
    },
  ]);
  expect(Object.keys(clusters[0]).sort()).toEqual(CLUSTER_KEYS);
  expect(Object.keys(clusters[0].latest).sort()).toEqual(PUBLIC_KEYS);
});

test('a demo row and a real row in one answer: only the demo row says demo, as true, and the real row has no demo key', async () => {
  const t = convexTest(schema, modules);
  await insertRaw(t, { model_version: 'demo-seed', lat: 37.7841, lng: -122.4076 });
  vi.setSystemTime(new Date('2026-12-17T20:05:00Z'));
  await t.mutation(internal.reports.insertReport, { ...report, lat: 37.7609, lng: -122.435 });
  const rows = await t.query(api.reports.listRecent, {});
  const clusters = await t.query(api.reports.clusters, {});
  for (const answer of [rows, clusters.map((cluster) => cluster.latest)]) {
    expect(answer).toHaveLength(2);
    const [real, demo] = answer;
    expect([real.lat, demo.lat]).toEqual([37.761, 37.784]);
    expect(demo.demo).toBe(true);
    expect('demo' in real).toBe(false);
    expect(JSON.stringify(answer)).not.toMatch(/model_version|demo-seed|test/);
  }
});

test('a real report 20 m from the demo cluster, same category, is its own place with its own count and +1s', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.demo, {});
  const seeded = (await storedRows(t)).filter((row) => row.category === 'pavement_defect');
  expect(seeded).toHaveLength(3);
  await t.mutation(internal.reports.addConfirmation, { id: seeded[0]._id });
  vi.setSystemTime(new Date('2026-12-17T20:05:00Z'));
  const real = await t.mutation(internal.reports.insertReport, { ...report, lat: 37.76506, lng: -122.41962 });
  await t.mutation(internal.reports.addConfirmation, { id: real });
  await t.mutation(internal.reports.addConfirmation, { id: real });
  const potholes = (await t.query(api.reports.clusters, {})).filter((cluster) => cluster.latest.category === 'pavement_defect');
  expect(potholes).toHaveLength(2);
  const [mine, made] = potholes;
  expect(mine).toMatchObject({ id: real, lat: 37.765, lng: -122.42, count: 1, confirmations: 2 });
  expect('demo' in mine.latest).toBe(false);
  expect(made).toMatchObject({ lat: 37.765, lng: -122.42, count: 3, confirmations: 1, latest: { demo: true } });
  expect(seeded.map((row) => row._id)).toContain(made.id);
});

test('beyond the keys the v2.0 app (a23cfc7) knows, a public report carries only area and demo, and demo is absent or exactly true', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.seed.demo, {});
  await t.mutation(internal.reports.insertReport, { ...report, lat: 32.7157, lng: -117.1611, area: 'Downtown' });
  await t.mutation(internal.reports.insertReport, { ...report, lat: 34.0537, lng: -118.2428 });
  await insertRaw(t, { model_version: 'mock', lat: 37.79, lng: -122.39 });
  const rows = await t.query(api.reports.listRecent, {});
  const clusters = await t.query(api.reports.clusters, {});
  const extra = new Set<string>();
  for (const row of [...rows, ...clusters.map((cluster) => cluster.latest)]) {
    const keys = Object.keys(row);
    expect(PUBLIC_KEYS.filter((key) => !keys.includes(key))).toEqual([]);
    for (const key of keys.filter((name) => !PUBLIC_KEYS.includes(name))) {
      expect(OPTIONAL_PUBLIC_KEYS).toContain(key);
      extra.add(key);
    }
    if ('demo' in row) {
      expect(row.demo).toBe(true);
    }
  }
  expect([...extra].sort()).toEqual(OPTIONAL_PUBLIC_KEYS);
  expect(rows.filter((row) => 'demo' in row)).toHaveLength(7);
});

test('public queries round and strip a v1 row the backfill has not reached', async () => {
  const t = convexTest(schema, modules);
  await insertRaw(t, { city_open_nearby: 4 });
  const rows = await t.query(api.reports.listRecent, {});
  const clusters = await t.query(api.reports.clusters, {});
  expect(rows).toEqual([
    {
      category: 'pavement_defect',
      authority_group: 'streets',
      jurisdiction: null,
      lat: 37.765,
      lng: -122.419,
      place: null,
      day: '2026-12-17',
      confirmations: 0,
    },
  ]);
  expect(clusters[0].latest).toEqual(rows[0]);
  for (const text of [JSON.stringify(rows), JSON.stringify(clusters)]) {
    expect(text).not.toMatch(/Mission|pothole|37\.76512|122\.41948|_creationTime|agency|model_version|city_open_nearby/);
  }
});

test('public queries never return an encampment row', async () => {
  const t = convexTest(schema, modules);
  await insertRaw(t, { category: 'graffiti', model_label: 'graffiti' });
  await insertRaw(t, { category: 'encampment', model_label: 'encampment' });
  await insertRaw(t, { category: 'streetlight', model_label: 'streetlight' });
  await insertRaw(t, { category: 'encampment', model_label: 'encampment', lat: 37.77 });
  const rows = await t.query(api.reports.listRecent, { limit: 2 });
  expect(rows.map((row) => row.category)).toEqual(['streetlight', 'graffiti']);
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters.map((cluster) => cluster.latest.category).sort()).toEqual(['graffiti', 'streetlight']);
});

test.each([
  ['2026-12-18T05:30:00Z', '2026-12-17'],
  ['2026-12-18T08:00:00Z', '2026-12-18'],
  ['2026-07-04T06:59:59Z', '2026-07-03'],
  ['2026-07-04T07:00:00Z', '2026-07-04'],
  ['2027-01-01T07:59:59Z', '2026-12-31'],
  ['2027-01-01T08:00:00Z', '2027-01-01'],
])('a report saved at %s is dated %s', async (at, day) => {
  vi.setSystemTime(new Date(at));
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, report);
  const [row] = await t.query(api.reports.listRecent, {});
  expect(row.day).toBe(day);
});

test('listRecent and clusters filter by jurisdiction, newest first', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, { ...report, jurisdiction: 'la', lat: 34.05 });
  await t.mutation(internal.reports.insertReport, { ...report, jurisdiction: 'sd', lat: 32.72 });
  await t.mutation(internal.reports.insertReport, { ...report, jurisdiction: 'sf', lat: 37.76 });
  await insertRaw(t, { lat: 37.78 });
  vi.setSystemTime(new Date('2026-12-18T20:00:00Z'));
  await t.mutation(internal.reports.insertReport, { ...report, jurisdiction: 'la', lat: 34.1, category: 'graffiti', model_label: 'graffiti' });
  const la = await t.query(api.reports.listRecent, { jurisdiction: 'la' });
  expect(la.map((row) => [row.jurisdiction, row.category, row.day])).toEqual([
    ['la', 'graffiti', '2026-12-18'],
    ['la', 'pavement_defect', '2026-12-17'],
  ]);
  expect(await t.query(api.reports.listRecent, {})).toHaveLength(5);
  const sd = await t.query(api.reports.clusters, { jurisdiction: 'sd' });
  expect(sd.map((cluster) => cluster.latest.jurisdiction)).toEqual(['sd']);
  const sf = await t.query(api.reports.clusters, { jurisdiction: 'sf' });
  expect(sf.map((cluster) => cluster.lat)).toEqual([37.76]);
  expect(await t.query(api.reports.listRecent, { jurisdiction: 'oakland' })).toEqual([]);
});

test('the authority group falls back to the category group for a row saved without one', async () => {
  const t = convexTest(schema, modules);
  for (const label of ['graffiti', 'traffic_sign', 'sewer_flooding', 'tree_issue', 'sidewalk_defect']) {
    await t.mutation(internal.reports.insertReport, { ...report, category: label, model_label: label });
  }
  const rows = await t.query(api.reports.listRecent, {});
  for (const row of rows) {
    expect(row.authority_group).toBe(GROUP_OF[row.category]);
  }
});

test('reports in the same rounded cell join one cluster dated by its first and last day', async () => {
  const t = convexTest(schema, modules);
  vi.setSystemTime(new Date('2026-12-10T20:00:00Z'));
  const first = await t.mutation(internal.reports.insertReport, { ...report, lat: 37.76512, lng: -122.41948 });
  await t.mutation(internal.reports.addConfirmation, { id: first });
  vi.setSystemTime(new Date('2026-12-17T20:00:00Z'));
  const second = await t.mutation(internal.reports.insertReport, { ...report, lat: 37.76531, lng: -122.41931 });
  await t.mutation(internal.reports.insertReport, { ...report, category: 'graffiti', model_label: 'graffiti' });
  const clusters = await t.query(api.reports.clusters, {});
  const pothole = clusters.find((cluster) => cluster.latest.category === 'pavement_defect');
  expect(pothole).toEqual({
    id: second,
    lat: 37.765,
    lng: -122.419,
    count: 2,
    confirmations: 1,
    first_day: '2026-12-10',
    last_day: '2026-12-17',
    latest: expect.objectContaining({ day: '2026-12-17', confirmations: 0 }),
  });
  expect(clusters).toHaveLength(2);
});

test.each([
  ['north and south of a 0.001 line', [37.76549, -122.41948], [37.76551, -122.41948], [37.766, -122.419]],
  ['east and west of a 0.001 line', [37.76512, -122.41949], [37.76512, -122.41951], [37.765, -122.42]],
])('two reports 2 m apart %s are one cluster at the newest public point', async (_, older, newer, at) => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, { ...report, lat: older[0], lng: older[1] });
  const id = await t.mutation(internal.reports.insertReport, { ...report, lat: newer[0], lng: newer[1] });
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters).toHaveLength(1);
  expect(clusters[0]).toMatchObject({ id, count: 2, lat: at[0], lng: at[1] });
  expect(clusters[0].latest).toMatchObject({ lat: at[0], lng: at[1] });
});

test('two reports 89 m apart that round to the same public point are one place, since grouping sees only public points', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, { ...report, lat: 37.7596, lng: -122.43 });
  await t.mutation(internal.reports.insertReport, { ...report, lat: 37.7604, lng: -122.43 });
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters.map((cluster) => [cluster.lat, cluster.lng, cluster.count])).toEqual([[37.76, -122.43, 2]]);
});

test.each([
  ['a diagonal neighbouring cell', 1, [37.761, -122.431]],
  ['the cell north', 1, [37.761, -122.43]],
  ['the cell east', 1, [37.76, -122.429]],
  ['two cells north', 2, [37.762, -122.43]],
  ['two cells east', 2, [37.76, -122.428]],
])('a report in %s of a place\'s public point makes %i place(s)', async (_, places, point) => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, { ...report, lat: point[0], lng: point[1] });
  await t.mutation(internal.reports.insertReport, { ...report, lat: 37.76, lng: -122.43 });
  expect(await t.query(api.reports.clusters, {})).toHaveLength(places);
});

test.each([32.55, 34.05, 37.76, 41.95])(
  'at latitude %f, 160 m on public points reaches every neighbouring 0.001 degree cell and none two cells away',
  async (lat) => {
    const near = [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [i, j]));
    const far = [
      [2, 0],
      [-2, 0],
      [0, 2],
      [0, -2],
      [2, 2],
    ];
    for (const [cells, places] of [
      [near, 1],
      [far, 2],
    ] as const) {
      for (const [i, j] of cells) {
        const t = convexTest(schema, modules);
        await t.mutation(internal.reports.insertReport, { ...report, lat: lat + i * 0.001, lng: -120 + j * 0.001 });
        await t.mutation(internal.reports.insertReport, { ...report, lat, lng: -120 });
        expect(await t.query(api.reports.clusters, {}), `${i}, ${j}`).toHaveLength(places);
      }
    }
  },
);

test('a legacy row groups on its rounded point, never on its stored exact point', async () => {
  const t = convexTest(schema, modules);
  await insertRaw(t, { lat: 37.76149, lng: -122.43 });
  await insertRaw(t, { lat: 37.76251, lng: -122.43 });
  await insertRaw(t, { lat: 37.7596, lng: -122.42 });
  await insertRaw(t, { lat: 37.7604, lng: -122.42 });
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters.map((cluster) => [cluster.lat, cluster.lng, cluster.count])).toEqual([
    [37.76, -122.42, 2],
    [37.763, -122.43, 1],
    [37.761, -122.43, 1],
  ]);
  expect(JSON.stringify(clusters)).not.toMatch(/37\.7614|37\.7625|37\.7596|37\.7604/);
});

const DAY = 86_400_000;

async function insertAgo(t: ReturnType<typeof convexTest>, days: number, fields: Record<string, unknown> = {}) {
  const now = Date.now();
  vi.setSystemTime(new Date(now - days * DAY));
  const id = await insertRaw(t, fields);
  vi.setSystemTime(new Date(now));
  return id;
}

test.each([
  ['an encampment row', 0, { category: 'encampment', model_label: 'encampment' }],
  ['a row older than 90 days', 91, {}],
])('confirm refuses %s as not found and changes nothing', async (_, days, fields) => {
  const t = convexTest(schema, modules);
  const id = await insertAgo(t, days, fields);
  await expect(t.mutation(internal.reports.addConfirmation, { id })).rejects.toThrow(/report not found/);
  const doc = await t.run(async (ctx) => await ctx.db.get(id));
  expect(doc?.confirmations).toBeUndefined();
});

test('confirm still counts a report 89 days old', async () => {
  const t = convexTest(schema, modules);
  const id = await insertAgo(t, 89);
  expect(await t.mutation(internal.reports.addConfirmation, { id })).toBe(1);
});

test('public queries leave out reports older than 90 days before expireOld deletes them', async () => {
  const t = convexTest(schema, modules);
  await insertAgo(t, 91, { jurisdiction: 'sf' });
  await insertAgo(t, 90, { jurisdiction: 'sf', category: 'graffiti', model_label: 'graffiti' });
  await insertAgo(t, 1, { jurisdiction: 'sf', category: 'streetlight', model_label: 'streetlight' });
  for (const args of [{}, { jurisdiction: 'sf' }]) {
    const rows = await t.query(api.reports.listRecent, args);
    expect(rows.map((row) => row.category)).toEqual(['streetlight', 'graffiti']);
    const clusters = await t.query(api.reports.clusters, args);
    expect(clusters.map((cluster) => [cluster.latest.category, cluster.count])).toEqual([
      ['streetlight', 1],
      ['graffiti', 1],
    ]);
  }
  expect(await storedRows(t)).toHaveLength(3);
});

test('a demo report stays listed past 90 days, and a real one of the same age right beside it still goes', async () => {
  const t = convexTest(schema, modules);
  await insertAgo(t, 120, { model_version: 'demo-seed', jurisdiction: 'sf' });
  await insertAgo(t, 120, { jurisdiction: 'sf' });
  for (const args of [{}, { jurisdiction: 'sf' }]) {
    const rows = await t.query(api.reports.listRecent, args);
    expect(rows.map((row) => row.demo)).toEqual([true]);
    const clusters = await t.query(api.reports.clusters, args);
    expect(clusters.map((cluster) => [cluster.latest.demo, cluster.count])).toEqual([[true, 1]]);
  }
  expect(await t.query(api.reports.listRecent, { jurisdiction: 'la' })).toEqual([]);
  expect(await t.query(api.reports.clusters, { jurisdiction: 'la' })).toEqual([]);
  expect(await storedRows(t)).toHaveLength(2);
});

test('old demo reports come after every real one, newest first, and count toward the limit', async () => {
  const t = convexTest(schema, modules);
  const demo = { model_version: 'demo-seed' };
  await insertAgo(t, 300, { ...demo, category: 'graffiti', model_label: 'graffiti' });
  await insertAgo(t, 200, { ...demo, category: 'streetlight', model_label: 'streetlight' });
  await insertAgo(t, 89);
  await insertAgo(t, 1, { ...demo, category: 'traffic_sign', model_label: 'traffic_sign' });
  const all = ['traffic_sign', 'pavement_defect', 'streetlight', 'graffiti'];
  for (const limit of [1, 2, 3, 4, 5]) {
    const rows = await t.query(api.reports.listRecent, { limit });
    expect(rows.map((row) => row.category)).toEqual(all.slice(0, limit));
  }
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters.map((cluster) => cluster.latest.category)).toEqual(all);
});

test('an old demo place counts only its demo reports, and a fresh real report beside it has its own place', async () => {
  const t = convexTest(schema, modules);
  await insertAgo(t, 120, { model_version: 'demo-seed' });
  await insertAgo(t, 100);
  await insertAgo(t, 95, { model_version: 'demo-seed' });
  await insertAgo(t, 2);
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters.map((cluster) => [cluster.latest.demo, cluster.count])).toEqual([
    [undefined, 1],
    [true, 2],
  ]);
  expect(clusters[1].first_day < clusters[1].last_day).toBe(true);
});

test('an old demo row of a hidden category is still never served', async () => {
  const t = convexTest(schema, modules);
  const id = await insertAgo(t, 120, { model_version: 'demo-seed', category: 'encampment', model_label: 'encampment' });
  expect(await t.query(api.reports.listRecent, {})).toEqual([]);
  expect(await t.query(api.reports.clusters, {})).toEqual([]);
  await expect(t.mutation(internal.reports.addConfirmation, { id })).rejects.toThrow(/report not found/);
});

test('confirm answers for an old demo report as for a new one', async () => {
  const t = convexTest(schema, modules);
  const id = await insertAgo(t, 120, { model_version: 'demo-seed' });
  expect(await t.mutation(internal.reports.addConfirmation, { id })).toBe(1);
});

test('an old report beside a fresh one adds nothing to its cluster', async () => {
  const t = convexTest(schema, modules);
  await insertAgo(t, 120);
  await insertAgo(t, 2);
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters.map((cluster) => [cluster.count, cluster.first_day])).toEqual([[1, '2026-12-15']]);
});

test('a jurisdiction filter leaves out an encampment row in that jurisdiction, before the limit', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, { ...report, jurisdiction: 'la', lat: 34.05, lng: -118.24 });
  await insertRaw(t, { category: 'encampment', model_label: 'encampment', jurisdiction: 'la', lat: 34.06, lng: -118.25 });
  const rows = await t.query(api.reports.listRecent, { jurisdiction: 'la', limit: 1 });
  expect(rows.map((row) => [row.category, row.jurisdiction])).toEqual([['pavement_defect', 'la']]);
  const clusters = await t.query(api.reports.clusters, { jurisdiction: 'la' });
  expect(clusters.map((cluster) => cluster.latest.category)).toEqual(['pavement_defect']);
  expect(JSON.stringify([rows, clusters])).not.toMatch(/encampment/);
});

const BAD_CATEGORIES = ['Jane Doe lives here', 'Encampment', 'toString', 'constructor', 'hasOwnProperty', '__proto__', ''];

test.each(BAD_CATEGORIES)('a legacy row with the category %j is never served, and the map still serves the rest', async (category) => {
  const t = convexTest(schema, modules);
  await insertRaw(t, { category: 'graffiti', model_label: 'graffiti' });
  await insertRaw(t, { category, model_label: 'graffiti', jurisdiction: 'sf' });
  const rows = await t.query(api.reports.listRecent, { limit: 1 });
  expect(rows.map((row) => [row.category, row.authority_group])).toEqual([['graffiti', 'cleanliness']]);
  const clusters = await t.query(api.reports.clusters, {});
  expect(clusters.map((cluster) => [cluster.latest.category, cluster.count])).toEqual([['graffiti', 1]]);
  expect(await t.query(api.reports.listRecent, { jurisdiction: 'sf' })).toEqual([]);
  expect(await t.query(api.reports.clusters, { jurisdiction: 'sf' })).toEqual([]);
});

test.each(BAD_CATEGORIES)('confirm treats a row with the category %j as not found', async (category) => {
  const t = convexTest(schema, modules);
  const id = await insertRaw(t, { category });
  await expect(t.mutation(internal.reports.addConfirmation, { id })).rejects.toThrow(/report not found/);
  expect((await t.run(async (ctx) => await ctx.db.get(id)))?.confirmations).toBeUndefined();
});

test.each(BAD_CATEGORIES)('save refuses the category %j', async (category) => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(internal.reports.insertReport, { ...report, category })).rejects.toThrow(/unknown category/);
  expect(await storedRows(t)).toHaveLength(0);
});

test.each([
  ['graffiti', 'cleanliness'],
  ['pavement_defect', 'streets'],
  ...BAD_CATEGORIES.map((category) => [category, null]),
])('the work group of %j is %j', (category, group) => {
  expect(groupOf(category)).toBe(group);
});

const BAD_JURISDICTIONS = ['Jane Doe, 12 Elm St, apt 3', 'SF', 'caltrans', 'toString', ''];

test.each(BAD_JURISDICTIONS)('a legacy row with the jurisdiction %j is served with a null jurisdiction and place', async (jurisdiction) => {
  const t = convexTest(schema, modules);
  await insertRaw(t, { jurisdiction, place: 'San Francisco' });
  const [row] = await t.query(api.reports.listRecent, {});
  expect([row.jurisdiction, row.place]).toEqual([null, null]);
  const [cluster] = await t.query(api.reports.clusters, {});
  expect([cluster.latest.jurisdiction, cluster.latest.place]).toEqual([null, null]);
  if (jurisdiction !== '') {
    expect(JSON.stringify([row, cluster])).not.toContain(jurisdiction);
  }
});

test.each(BAD_JURISDICTIONS)('a filter by the unknown jurisdiction %j returns nothing', async (jurisdiction) => {
  const t = convexTest(schema, modules);
  await insertRaw(t, { jurisdiction });
  expect(await t.query(api.reports.listRecent, { jurisdiction })).toEqual([]);
  expect(await t.query(api.reports.clusters, { jurisdiction })).toEqual([]);
});

test.each([
  ['sf', 'San Francisco'],
  ['ca_generic', null],
])('a legacy row with the known jurisdiction %j keeps it, with the place %j', async (jurisdiction, place) => {
  const t = convexTest(schema, modules);
  await insertRaw(t, { jurisdiction });
  const [row] = await t.query(api.reports.listRecent, { jurisdiction });
  expect([row.jurisdiction, row.place]).toEqual([jurisdiction, place]);
});
