import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CLUSTER_RADIUS_M, clusterHolding, distanceM, followOpened, openCluster } from '../src/clusterMatch.ts';
import { OFFLINE_AFTER_MS, mapStatus, statusNews } from '../src/mapStatus.ts';
import { saveProblem } from '../src/mapSave.ts';
import { ConvexError } from 'convex/values';

const CLIENT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'clusterMatch.ts');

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

function body(text, start, brace = '{') {
  const at = text.indexOf(start);
  assert.notEqual(at, -1, start);
  const open = text.indexOf(brace, at) + brace.length - 1;
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    if (text[i] === '}' && --depth === 0) return text.slice(open, i + 1).replace(/\s+/g, ' ');
  }
  throw new Error(`no body for ${start}`);
}

test('the grouping copied here matches the server: newest first, first match, same category, within the radius', () => {
  const server = readFileSync(SERVER, 'utf8');
  assert.match(server, /const DUPLICATE_RADIUS_M = 75;/);
  assert.equal(CLUSTER_RADIUS_M, 75);
  assert.match(server, /const EARTH_RADIUS_M = 6_371_000;/);
  const handler = body(server, 'export const clusters = query(');
  assert.match(handler, /const recent = await newestMapped\(ctx, jurisdiction\)\.take\(MAX_LIST\);/);
  const newest = body(server, 'function newestMapped(');
  assert.match(newest, /const reports = ctx\.db\.query\('reports'\);/);
  assert.match(newest, /\? reports\.order\('desc'\) : reports\.withIndex\('by_jurisdiction', \(q\) => q\.eq\('jurisdiction', jurisdiction\)\)\.order\('desc'\);/);
  assert.match(newest, /return ordered\.filter\(\(q\) => q\.neq\(q\.field\('category'\), 'encampment'\)\);/);
  assert.doesNotMatch(newest, /\.take\(|\.order\('asc'\)/, 'newest first, and the caller sets the bound');
  assert.match(
    handler,
    /const home = result\.find\( \(cluster\) => cluster\.latest\.category === report\.category && distanceM\(cluster, report\) <= DUPLICATE_RADIUS_M, \);/,
  );
  assert.match(handler, /const report = publicReport\(doc\);/);
  assert.match(handler, /id: doc\._id, lat: report\.lat, lng: report\.lng,/, "a cluster sits at its newest report");
  assert.doesNotMatch(handler, /home\.(lat|lng|id|latest) =/, 'a cluster never moves or changes its newest report');
  assert.equal(
    body(server, 'function distanceM(', ') {'),
    body(readFileSync(CLIENT, 'utf8'), 'export function distanceM(', ') {'),
    'the client measures distance exactly as the server does',
  );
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

test('openCluster keeps the place the user opened, by id or by its report', () => {
  const a = report(37.76, -122.43);
  const b = report(37.77, -122.42, 'graffiti');
  const clusters = serverClusters([a, b]);
  const [onB, onA] = [clusters.find((c) => c.id === b._id), clusters.find((c) => c.id === a._id)];
  assert.equal(openCluster(null, clusters), null);
  assert.equal(openCluster({ id: a._id, report: a }, undefined), null, 'no clusters yet, no card');
  assert.equal(openCluster({ id: a._id, report: a }, clusters), onA);
  assert.equal(openCluster({ id: b._id, report: b }, clusters), onB);
});

test('opening B while A is on screen follows B, even when B is regrouped in the same update', () => {
  const a = report(37.76, -122.43);
  const b = report(37.77, -122.42, 'graffiti');
  const nearB = report(37.77 + 0.0003, -122.42, 'graffiti');
  const after = serverClusters([a, b, nearB]);
  const holder = openCluster({ id: b._id, report: b }, after);
  assert.equal(holder.id, nearB._id);
  assert.ok(holder.members.includes(b._id), 'the card must stay on B, never fall back to A');
});

test('a place regrouped while the clusters were briefly missing is still followed', () => {
  const a = report(37.76, -122.43);
  const open = { id: a._id, report: a };
  assert.equal(openCluster(open, undefined), null);
  const after = serverClusters([a, report(37.76 + 0.0002, -122.43)]);
  assert.ok(openCluster(open, after).members.includes(a._id));
});

const METRES_PER_DEGREE = (2 * Math.PI * 6_371_000) / 360;

test('openCluster trusts the server when the opened report still leads its own cluster', () => {
  const k = report(37.76, -122.43, 'graffiti');
  const own = { id: k._id, lat: k.lat, lng: k.lng, count: 1, latest: k, members: [k._id] };
  const near = { ...own, id: 'other', latest: { ...k, _id: 'other' }, members: ['other'] };
  assert.equal(openCluster({ id: k._id, report: k }, [near, own]), own, 'the id beats a rounding difference at 75 m');
});

test('followOpened keeps the same state when nothing moved, so the map settles', () => {
  const k = report(37.76, -122.43);
  const clusters = serverClusters([k]);
  const opened = { id: k._id, report: k, focus: 3 };
  assert.equal(followOpened(opened, clusters), opened);
  assert.equal(followOpened(opened, serverClusters([report(37.8, -122.4)])), null, 'gone');
});

test('the card stays with the report the user opened across two regroups', () => {
  const k = report(37.76, -122.43, 'graffiti');
  const n1 = report(37.76 - 60 / METRES_PER_DEGREE, -122.43, 'graffiti');
  const n2 = report(37.76 - 120 / METRES_PER_DEGREE, -122.43, 'graffiti');
  let opened = { id: k._id, report: k, focus: 1 };
  const first = serverClusters([k, n1]);
  opened = followOpened(opened, first);
  assert.equal(opened.id, n1._id, 'N1 takes over the id of K\'s place');
  assert.equal(opened.report, k, 'the card still anchors on K');
  assert.equal(opened.focus, 1, 'following a regroup does not move focus');
  const second = serverClusters([k, n1, n2]);
  assert.notEqual(second.find((c) => c.members.includes(n1._id)), second.find((c) => c.members.includes(k._id)));
  opened = followOpened(opened, second);
  assert.equal(opened.id, k._id, 'N1 left with N2, so the card goes back to K, not 120 m away');
  assert.ok(openCluster(opened, second).members.includes(k._id));
});

test('random maps over several updates: the card always shows the cluster holding the report the user opened', () => {
  let seed = 11;
  const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const categories = ['potholes', 'graffiti', 'trash'];
  const somewhere = () =>
    report(
      37.76 + (random() - 0.5) * 0.004,
      -122.43 + (random() - 0.5) * 0.004,
      categories[Math.floor(random() * categories.length)],
    );
  for (let round = 0; round < 1000; round += 1) {
    const reports = Array.from({ length: 2 + Math.floor(random() * 20) }, somewhere);
    let clusters = serverClusters(reports);
    const first = clusters[Math.floor(random() * clusters.length)];
    let opened = { id: first.id, report: first.latest, focus: 1 };
    for (let step = 0; step < 4; step += 1) {
      for (let i = 0; i < 1 + Math.floor(random() * 3); i += 1) {
        reports.push(somewhere());
      }
      clusters = serverClusters(reports);
      opened = followOpened(opened, clusters);
      const holder = clusters.find((cluster) => cluster.members.includes(first.latest._id));
      assert.equal(opened?.id, holder.id, `round ${round}, step ${step}`);
      assert.equal(openCluster(opened, clusters), holder, `round ${round}, step ${step}`);
    }
  }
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

test('the map is ready once the places arrive, whatever happened before', () => {
  for (const waited of [true, false]) {
    for (const warned of [true, false]) {
      assert.equal(mapStatus({ loaded: true, waited, warned }), 'ready');
    }
  }
});

test('before the places arrive the map is connecting, and offline once it has waited, even if the socket looks open', () => {
  assert.equal(mapStatus({ loaded: false, waited: false, warned: false }), 'loading');
  assert.equal(mapStatus({ loaded: false, waited: true, warned: false }), 'offline', 'a socket that died silently still reads as open for a minute');
});

test('once it has said it is offline, the map stays offline until the places arrive, even if the socket flaps', () => {
  assert.equal(mapStatus({ loaded: false, waited: true, warned: true }), 'offline');
  assert.equal(mapStatus({ loaded: false, waited: false, warned: true }), 'offline');
  assert.equal(mapStatus({ loaded: true, waited: true, warned: true }), 'ready');
});

test('the offline wait rides out a slow start but does not leave people waiting long', () => {
  assert.ok(OFFLINE_AFTER_MS >= 5000 && OFFLINE_AFTER_MS <= 10000, String(OFFLINE_AFTER_MS));
});

test('the map says once that it is offline and once that it has loaded', () => {
  const cases = [
    [null, 'loading', null],
    [null, 'offline', 'offline'],
    ['offline', 'offline', null],
    ['offline', 'loading', null],
    [null, 'ready', 'loaded'],
    ['offline', 'ready', 'loaded'],
    ['loaded', 'ready', null],
  ];
  for (const [said, now, news] of cases) {
    assert.equal(statusNews(said, now), news, `${said} then ${now}`);
  }
});

test('while offline the map neither repeats the message nor swaps the panel until the places arrive', () => {
  let said = null;
  const spoken = [];
  const shown = [];
  const steps = [
    [false, false],
    [false, true],
    [false, true],
    [false, true],
    [false, true],
    [true, true],
    [true, true],
  ];
  for (const [loaded, waited] of steps) {
    const now = mapStatus({ loaded, waited, warned: said === 'offline' });
    shown.push(now);
    const news = statusNews(said, now);
    if (news) {
      said = news;
      spoken.push(news);
    }
  }
  assert.deepEqual(shown, ['loading', 'offline', 'offline', 'offline', 'offline', 'ready', 'ready']);
  assert.deepEqual(spoken, ['offline', 'loaded']);
});

test('a busy map can be retried, a report the map refuses cannot, and anything else can', () => {
  assert.equal(saveProblem(new ConvexError('rate_limited')), 'busy');
  assert.equal(saveProblem(new ConvexError('unknown category')), 'rejected');
  assert.equal(saveProblem(new ConvexError('lat/lng out of range')), 'rejected');
  assert.equal(saveProblem(new Error('[CONVEX M(reports:save)] Server Error')), 'failed');
  assert.equal(saveProblem('offline'), 'failed');
  assert.equal(saveProblem(undefined), 'failed');
});

test('the map says it is busy only from the write limit, and refuses a bad report only with a ConvexError, so a refusal never offers Retry', () => {
  const server = readFileSync(SERVER, 'utf8');
  const save = server.slice(server.indexOf('export const save'), server.indexOf('export const confirm'));
  assert.deepEqual(
    [...save.matchAll(/await ([\w.]+)\(/g)].map(([, callee]) => callee),
    ['takeWrite', 'ctx.db.insert'],
    'a new call in save can throw errors this test does not see; sort them in saveProblem first',
  );
  const thrown = [...save.matchAll(/\bthrow\b[^;]*;/g)].map(([statement]) => statement);
  assert.ok(thrown.length >= 5, `found only ${thrown.length} throws in save`);
  for (const statement of thrown) {
    const text = statement.match(/^throw new ConvexError\((['`])([^'`]*)\1\);$/)?.[2];
    assert.ok(text, `a refusal must be a ConvexError with a text, or it reads as a failure and offers Retry: ${statement}`);
    assert.notEqual(text, 'rate_limited', 'only the write limit may say the map is busy');
    assert.equal(saveProblem(new ConvexError(text.replace('${field}', 'title_en'))), 'rejected', text);
  }
  const limits = readFileSync(join(dirname(SERVER), 'writeLimits.ts'), 'utf8');
  assert.deepEqual([...limits.matchAll(/\bthrow\b[^;]*;/g)].map(([statement]) => statement), ["throw new ConvexError('rate_limited');"]);
  assert.equal(saveProblem(new ConvexError('rate_limited')), 'busy');
});
