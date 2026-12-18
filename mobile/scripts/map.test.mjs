import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CLUSTER_RADIUS_M,
  clusterHolding,
  distanceM,
  followOpened,
  openCluster,
  readClusters,
} from '../src/clusterMatch.ts';
import { OFFLINE_AFTER_MS, mapStatus, statusNews } from '../src/mapStatus.ts';
import { saveProblem } from '../src/mapSave.ts';
import { ConvexError } from 'convex/values';

const CLIENT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'clusterMatch.ts');

const SERVER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'convex', 'functions', 'reports.ts');

const MAP = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app', '(tabs)', 'map.tsx');

let next = 0;
const report = (lat, lng, category = 'potholes', at = (next += 1000)) => ({
  _id: `r${at}`,
  _creationTime: at,
  category,
  lat,
  lng,
});

const roundCoord = (value) => Math.round(value * 1000) / 1000 || 0;
const roundClusterCoord = (value) => Math.round(value * 10_000) / 10_000 || 0;
const publicReport = (item) => ({ category: item.category, lat: roundCoord(item.lat), lng: roundCoord(item.lng) });

function groupReports(reports) {
  const recent = [...reports].sort((a, b) => b._creationTime - a._creationTime);
  const found = [];
  for (const item of recent) {
    const report = publicReport(item);
    const at = { lat: roundClusterCoord(item.lat), lng: roundClusterCoord(item.lng) };
    const home = found.find(
      ({ at: anchor, cluster }) => cluster.latest.category === report.category && distanceM(anchor, at) <= CLUSTER_RADIUS_M,
    );
    if (home) {
      home.ids.push(item._id);
      home.cluster.count += 1;
      continue;
    }
    found.push({ at, ids: [item._id], cluster: { id: item._id, lat: report.lat, lng: report.lng, count: 1, latest: report } });
  }
  return found;
}

const holderOf = (groups, id) => groups.find(({ ids }) => ids.includes(id))?.cluster.id ?? null;

function serverClusters(reports) {
  const groups = groupReports(reports);
  const holders = new Map(reports.map((item) => [item._id, holderOf(groups, item._id)]));
  const seen = readClusters(
    groups.map(({ cluster }) => cluster),
    holders,
  );
  return seen.map((cluster, i) => ({ ...cluster, members: groups[i].ids }));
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
  const groups = body(server, 'function groupReports(');
  assert.match(groups, /const report = publicReport\(doc\); const at = clusterPoint\(doc\);/);
  assert.match(
    groups,
    /const home = found\.find\( \(\{ at: anchor, cluster \}\) => cluster\.latest\.category === report\.category && distanceM\(anchor, at\) <= DUPLICATE_RADIUS_M, \);/,
    'grouping measures the private points',
  );
  assert.match(groups, /if \(home\) \{ home\.ids\.push\(doc\._id\);/);
  assert.match(
    groups,
    /found\.push\(\{ at, ids: \[doc\._id\], cluster: \{ id: doc\._id, lat: report\.lat, lng: report\.lng,/,
    "a cluster sits at its newest report's public point",
  );
  assert.doesNotMatch(groups, /home\.at =|home\.cluster\.(lat|lng|id|latest) =/, 'a cluster never moves or changes its newest report');
  const visible = /const groups = groupReports\(await newestMapped\(ctx, jurisdiction\)\.take\(MAX_LIST\)\);/;
  const clustersQuery = body(server, 'export const clusters = query(');
  assert.match(clustersQuery, visible);
  assert.match(clustersQuery, /return groups\.map\(\(\{ cluster \}\) => cluster\);/, 'the private point and the ids never leave the query');
  const holderQuery = body(server, 'export const holderOf = query(');
  assert.match(holderQuery, /args: \{ id: v\.id\('reports'\), jurisdiction: v\.optional\(v\.string\(\)\) \}/);
  assert.match(holderQuery, visible, 'holderOf groups exactly the rows clusters groups');
  assert.match(holderQuery, /return groups\.find\(\(\{ ids \}\) => ids\.includes\(id\)\)\?\.cluster\.id \?\? null;/, 'one id or null, never a member list');
  assert.equal((server.match(/groupReports\(/g) ?? []).length, 3, 'one grouping function, called by clusters and holderOf');
  const newest = body(server, 'function newestMapped(');
  assert.match(newest, /const cutoff = Date\.now\(\) - RETENTION_MS;/, 'a report older than 90 days is hidden on read');
  assert.match(newest, /const reports = ctx\.db\.query\('reports'\);/);
  assert.match(
    newest,
    /\? reports\.withIndex\('by_creation_time', \(q\) => q\.gte\('_creationTime', cutoff\)\)\.order\('desc'\) : reports \.withIndex\('by_jurisdiction', \(q\) => q\.eq\('jurisdiction', jurisdiction\)\.gte\('_creationTime', cutoff\)\) \.order\('desc'\);/,
  );
  assert.match(
    newest,
    /return ordered\.filter\(\(q\) => q\.and\(\.\.\.\[\.\.\.NOT_MAPPED\]\.map\(\(category\) => q\.neq\(q\.field\('category'\), category\)\)\)\);/,
  );
  assert.doesNotMatch(newest, /\.take\(|\.order\('asc'\)/, 'newest first, and the caller sets the bound');
  assert.deepEqual(server.match(/'encampment'/g), ["'encampment'"], 'the hidden categories are named once, in NOT_MAPPED');
  assert.equal(
    body(server, 'function clusterPoint('),
    '{ return { lat: doc.cluster_lat ?? doc.lat, lng: doc.cluster_lng ?? doc.lng }; }',
    'a row saved before the private point groups on its stored point',
  );
  assert.match(
    body(server, 'export function storedPoint('),
    /lat: roundCoord\(lat\), lng: roundCoord\(lng\), cluster_lat: roundClusterCoord\(lat\), cluster_lng: roundClusterCoord\(lng\),/,
  );
  assert.match(body(server, 'function publicReport('), /lat: roundCoord\(doc\.lat\), lng: roundCoord\(doc\.lng\),/);
  assert.match(body(server, 'export const save = mutation('), /\.\.\.storedPoint\(lat, lng\),/);
  assert.equal(body(server, 'export function roundCoord('), `{ return ${String(roundCoord).split(' => ')[1]}; }`);
  assert.equal(body(server, 'export function roundClusterCoord('), `{ return ${String(roundClusterCoord).split(' => ')[1]}; }`);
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

test('the map reads the places through readClusters, with holderOf asked about the report the card is anchored on', () => {
  const code = readFileSync(MAP, 'utf8').replace(/\s+/g, ' ');
  assert.match(code, /const listed = useQuery\(listClusters, \{\}\);/);
  assert.match(code, /const anchor = opened\?\.report\._id \?\? null;/);
  assert.match(code, /const holder = useQuery\(holderOfReport, anchor \? \{ id: anchor \} : 'skip'\);/);
  assert.match(
    code,
    /const clusters = useMemo\( \(\) => readClusters\(listed, new Map<string, string \| null \| undefined>\(anchor \? \[\[anchor, holder\]\] : \[\]\)\), \[listed, anchor, holder\], \);/,
  );
  assert.doesNotMatch(code, /useQuery\(listClusters, \{\}\)[^;]*;[^]*useQuery\(listClusters/, 'one subscription to the places');
});

test('readClusters gives each latest report its place id and marks only the place holderOf named', () => {
  const groups = groupReports([report(37.76, -122.43), report(37.76 + 0.0003, -122.43), report(37.8, -122.4)]);
  const listed = groups.map(({ cluster }) => cluster);
  const before = JSON.stringify(listed);
  const [anchor] = groups[0].ids.slice(-1);
  const seen = readClusters(listed, new Map([[anchor, groups[0].cluster.id]]));
  assert.deepEqual(
    seen.map((cluster) => [cluster.latest._id, cluster.holds]),
    [
      [groups[0].cluster.id, [anchor]],
      [groups[1].cluster.id, []],
    ],
  );
  assert.equal(JSON.stringify(listed), before, 'the query result is not changed');
  assert.equal(readClusters(undefined, new Map()), undefined, 'no places yet');
  for (const unknown of [null, undefined]) {
    assert.deepEqual(
      readClusters(listed, new Map([[anchor, unknown]])).map((cluster) => cluster.holds),
      [[], []],
    );
  }
});

test('while holderOf has not answered, the place the opened report leads is still found by its id', () => {
  const k = report(37.76, -122.43);
  const listed = groupReports([k, report(37.77, -122.42)]).map(({ cluster }) => cluster);
  const seen = readClusters(listed, new Map([[k._id, undefined]]));
  const own = seen.find((cluster) => cluster.id === k._id);
  assert.equal(openCluster({ id: k._id, report: own.latest }, seen), own);
});

test('tapping a pin opens that place, even when a newer place of the same category rounds to the same point', () => {
  const older = report(37.7596, -122.43);
  const newer = report(37.7604, -122.43);
  const clusters = serverClusters([older, newer]);
  assert.deepEqual(
    clusters.map((cluster) => [cluster.id, cluster.lat, cluster.lng]),
    [
      [newer._id, 37.76, -122.43],
      [older._id, 37.76, -122.43],
    ],
  );
  const tapped = clusters[1];
  const opened = { id: tapped.id, report: tapped.latest, focus: 1 };
  assert.equal(openCluster(opened, clusters), tapped);
  assert.equal(followOpened(opened, clusters), opened);
});

test('a just-saved report is matched to its own place from the exact point the phone sent, anywhere in California', () => {
  let seed = 23;
  const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const categories = ['potholes', 'graffiti', 'trash'];
  for (let round = 0; round < 500; round += 1) {
    const lat = 32.5 + random() * 9.5;
    const lng = -124.4 + random() * 10.3;
    const near = () =>
      report(lat + (random() - 0.5) * 0.004, lng + (random() - 0.5) * 0.004, categories[Math.floor(random() * 3)]);
    const reports = Array.from({ length: Math.floor(random() * 20) }, near);
    const saved = near();
    const after = serverClusters([...reports, saved]);
    assert.equal(after[0].id, saved._id, `round ${round}`);
    assert.ok(distanceM(saved, after[0]) <= CLUSTER_RADIUS_M, `round ${round}: ${distanceM(saved, after[0])} m`);
    assert.equal(clusterHolding(saved, after), after[0], `round ${round}`);
    assert.equal(openCluster({ id: saved._id, report: saved }, after), after[0], `round ${round}`);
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
