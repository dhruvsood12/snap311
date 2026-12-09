import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CLUSTER_RADIUS_M, clusterHolding, distanceM } from '../src/clusterMatch.ts';

const SERVER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'convex', 'functions', 'reports.ts');

let next = 0;
const report = (lat, lng, category = 'potholes', at = (next += 1000)) => ({
  _id: `r${at}`,
  _creationTime: at,
  category,
  lat,
  lng,
});

function serverClusters(reports) {
  const recent = [...reports].sort((a, b) => b._creationTime - a._creationTime);
  const result = [];
  for (const item of recent) {
    const home = result.find(
      (cluster) => cluster.latest.category === item.category && distanceM(cluster, item) <= CLUSTER_RADIUS_M,
    );
    if (home) {
      home.count += 1;
      home.members.push(item._id);
      continue;
    }
    result.push({ id: item._id, lat: item.lat, lng: item.lng, count: 1, latest: item, members: [item._id] });
  }
  return result;
}

test('the grouping copied here matches the server: newest first, same category, within the radius', () => {
  const server = readFileSync(SERVER, 'utf8');
  assert.match(server, /const DUPLICATE_RADIUS_M = 75;/);
  assert.equal(CLUSTER_RADIUS_M, 75);
  assert.match(server, /query\('reports'\)\.order\('desc'\)/);
  assert.match(
    server,
    /cluster\.latest\.category === report\.category && distanceM\(cluster, report\) <= DUPLICATE_RADIUS_M/,
  );
  assert.match(server, /id: report\._id,/);
  assert.match(server, /const EARTH_RADIUS_M = 6_371_000;/);
});

test('distanceM measures metres on the ground', () => {
  const a = { lat: 37.7599, lng: -122.4348 };
  assert.equal(distanceM(a, a), 0);
  const north = distanceM(a, { lat: 37.7599 + 0.001, lng: -122.4348 });
  assert.ok(north > 110 && north < 112, `${north}`);
});

test('an open place keeps its own cluster while its newest report is still the newest', () => {
  const old = report(37.76, -122.43);
  const clusters = serverClusters([old, report(37.77, -122.42)]);
  const open = clusters.find((cluster) => cluster.id === old._id);
  assert.equal(clusterHolding(open.latest, clusters), open);
});

test('a new report nearby takes over the cluster id, and the open place follows it', () => {
  const old = report(37.76, -122.43);
  const before = serverClusters([old]);
  const open = before[0];
  const newer = report(37.76 + 0.0003, -122.43);
  const after = serverClusters([old, newer]);
  assert.equal(after.length, 1);
  assert.notEqual(after[0].id, open.id, 'the id changed, which is what closed the card before');
  assert.equal(clusterHolding(open.latest, after), after[0]);
});

test('a new report of another category or too far away does not take the open place', () => {
  const old = report(37.76, -122.43);
  const other = report(37.76, -122.43, 'graffiti');
  const far = report(37.76 + 0.002, -122.43);
  const after = serverClusters([old, other, far]);
  assert.equal(after.length, 3);
  assert.equal(clusterHolding(old, after)?.id, old._id);
});

test('a place whose report is gone matches nothing, so the card closes', () => {
  const gone = report(37.76, -122.43);
  const after = serverClusters([report(37.8, -122.4)]);
  assert.equal(clusterHolding(gone, after), null);
});

test('a place whose newest report is gone follows the reports left in it', () => {
  const oldest = report(37.76, -122.43);
  const middle = report(37.76 + 0.0002, -122.43);
  const gone = report(37.76 + 0.0004, -122.43);
  const before = serverClusters([oldest, middle, gone]);
  assert.equal(before.length, 1);
  const after = serverClusters([oldest, middle]);
  assert.equal(after[0].id, middle._id);
  assert.equal(clusterHolding(gone, after), after[0]);
});

test('a place goes to the newest cluster in range, as the server groups it', () => {
  const old = report(37.76, -122.43);
  const east = report(37.76, -122.43 + 0.0006);
  const west = report(37.76, -122.43 - 0.0006);
  const after = serverClusters([old, east, west]);
  const holder = after.find((cluster) => cluster.members.includes(old._id));
  assert.equal(holder.id, west._id);
  assert.equal(clusterHolding(old, after), holder);
});

test('random maps: an open place is always found in the cluster that holds its report', () => {
  let seed = 7;
  const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const categories = ['potholes', 'graffiti', 'trash'];
  for (let round = 0; round < 300; round += 1) {
    const reports = [];
    for (let i = 0; i < 2 + Math.floor(random() * 25); i += 1) {
      reports.push(
        report(
          37.76 + (random() - 0.5) * 0.004,
          -122.43 + (random() - 0.5) * 0.004,
          categories[Math.floor(random() * categories.length)],
        ),
      );
    }
    const before = serverClusters(reports);
    const added = [...reports];
    for (let i = 0; i < 1 + Math.floor(random() * 3); i += 1) {
      added.push(
        report(
          37.76 + (random() - 0.5) * 0.004,
          -122.43 + (random() - 0.5) * 0.004,
          categories[Math.floor(random() * categories.length)],
        ),
      );
    }
    const after = serverClusters(added);
    for (const open of before) {
      const holder = after.find((cluster) => cluster.members.includes(open.latest._id));
      assert.equal(clusterHolding(open.latest, after), holder, `round ${round}, place ${open.id}`);
    }
  }
});
