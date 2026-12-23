import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from '../functions/_generated/api';
import schema from '../functions/schema';
import { WINDOW_MS } from '../functions/writeLimits';

const modules = import.meta.glob('../functions/**/*.*s');

const report = {
  category: 'pavement_defect',
  display_name: 'Pothole or street pavement damage',
  agency: 'PW - Street and Sewer Repair',
  lat: 0,
  lng: 0,
  location_source: 'gps' as const,
  language: 'en',
  model_label: 'pavement_defect',
  confidence: 0.9,
  chosen_by: 'model' as const,
  agrees_with_classifier: true,
  model_version: 'test',
};

type Point = [number, number];

const CITIES: Array<[string, Point, Point[]]> = [
  ['San Francisco', [37.765, -122.419], [[37.76455, -122.41945], [37.76545, -122.41855], [37.765, -122.419], [37.7646, -122.4186]]],
  ['Los Angeles', [34.053, -118.245], [[34.05255, -118.24545], [34.05345, -118.24455], [34.0531, -118.2449]]],
  ['San Diego', [32.716, -117.161], [[32.71555, -117.16145], [32.71645, -117.16055], [32.7159, -117.1612]]],
];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-17T20:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

function metres(a: Point, b: Point) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

async function probeJoins(hidden: Point, probe: Point) {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, { ...report, lat: hidden[0], lng: hidden[1] });
  await t.mutation(internal.reports.insertReport, { ...report, lat: probe[0], lng: probe[1] });
  const clusters = await t.query(api.reports.clusters, {});
  return clusters[0].count === 2;
}

async function edge(hidden: Point, from: Point, step: Point) {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 11; i++) {
    const mid = (lo + hi) / 2;
    const probe: Point = [from[0] + step[0] * mid, from[1] + step[1] * mid];
    if (await probeJoins(hidden, probe)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

async function bisect(hidden: Point, publicPoint: Point): Promise<Point> {
  const north = await edge(hidden, publicPoint, [0.004, 0]);
  const south = await edge(hidden, publicPoint, [-0.004, 0]);
  const lat = publicPoint[0] + ((north - south) / 2) * 0.004;
  const east = await edge(hidden, [lat, publicPoint[1]], [0, 0.004]);
  const west = await edge(hidden, [lat, publicPoint[1]], [0, -0.004]);
  return [lat, publicPoint[1] + ((east - west) / 2) * 0.004];
}

test.each(CITIES)(
  'bisecting with probe saves and clusters counts cannot place a hidden report in %s below its public cell',
  async (_, publicPoint, hidden) => {
    const guesses: Point[] = [];
    for (const point of hidden) {
      guesses.push(await bisect(point, publicPoint));
    }
    expect(new Set(guesses.map((guess) => guess.join(','))).size, 'every hidden point in the cell gives the same answer').toBe(1);
    const worst = Math.max(...hidden.map((point, i) => metres(point, guesses[i])));
    expect(worst).toBeGreaterThan(40);
  },
  60_000,
);

async function transcript(hidden: Point, center: Point) {
  const t = convexTest(schema, modules);
  await t.mutation(internal.reports.insertReport, { ...report, lat: hidden[0], lng: hidden[1] });
  const names = new Map<string, number>();
  const name = (id: string) => {
    if (!names.has(id)) {
      names.set(id, names.size);
    }
    return names.get(id);
  };
  const seen = [];
  for (let i = -3; i <= 3; i++) {
    for (let j = -3; j <= 3; j++) {
      vi.setSystemTime(Date.now() + WINDOW_MS);
      await t.mutation(internal.reports.insertReport, { ...report, lat: center[0] + i * 0.0004, lng: center[1] + j * 0.0004 });
      const clusters = await t.query(api.reports.clusters, {});
      seen.push(clusters.map((cluster) => ({ ...cluster, id: name(cluster.id) })));
      seen.push(await t.query(api.reports.listRecent, { limit: 500 }));
    }
  }
  return seen;
}

test.each(CITIES)(
  'in %s, 49 probe saves around a hidden report read the same clusters and list wherever it sits in its cell',
  async (_, publicPoint, hidden) => {
    const first = await transcript(hidden[0], publicPoint);
    for (const point of hidden.slice(1)) {
      expect(await transcript(point, publicPoint)).toEqual(first);
    }
  },
  60_000,
);
