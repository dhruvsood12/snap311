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
import { offersRetry, saveProblem } from '../src/mapSave.ts';
import { appModule, fixture } from './appModules.mjs';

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
const publicReport = (item) => ({ category: item.category, lat: roundCoord(item.lat), lng: roundCoord(item.lng), ...(item.demo === true ? { demo: true } : {}) });

function serverClusters(reports) {
  const recent = [...reports].sort((a, b) => b._creationTime - a._creationTime);
  const result = [];
  for (const item of recent) {
    const report = publicReport(item);
    const home = result.find(
      (cluster) => cluster.latest.category === report.category && cluster.latest.demo === report.demo && distanceM(cluster, report) <= CLUSTER_RADIUS_M,
    );
    if (home) {
      home.count += 1;
      home.members.push(item._id);
      continue;
    }
    result.push({ id: item._id, lat: report.lat, lng: report.lng, count: 1, latest: report, members: [item._id] });
  }
  return readClusters(result);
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
  assert.match(server, /const DUPLICATE_RADIUS_M = 160;/);
  assert.equal(CLUSTER_RADIUS_M, 160);
  assert.match(server, /const EARTH_RADIUS_M = 6_371_000;/);
  const handler = body(server, 'export const clusters = query(');
  assert.match(handler, /const recent = await newestShown\(ctx, jurisdiction, MAX_LIST\);/);
  assert.equal(
    body(server, 'async function newestShown(', ') {'),
    '{ const recent = await newestMapped(ctx, jurisdiction).take(limit); if (recent.length >= limit) { return recent; } return [...recent, ...(await demosPastRetention(ctx, jurisdiction).take(limit - recent.length))]; }',
    'the last 90 days first, then only the demo reports older than that (#343)',
  );
  assert.match(
    body(server, 'function demosPastRetention('),
    /\.withIndex\('by_model_version', \(q\) => q\.eq\('model_version', SEED_MODEL_VERSION\)\.lt\('_creationTime', retentionCutoff\(\)\)\) \.order\('desc'\)/,
    'nothing but a demo report is read past the 90 days',
  );
  assert.match(handler, /const report = publicReport\(doc\);/, 'grouping reads the public report only');
  assert.doesNotMatch(handler, /doc\.(lat|lng)|cluster_/, 'grouping never sees a point finer than the public one');
  assert.doesNotMatch(server, /cluster_lat|cluster_lng|holderOf/, 'no private point and no holder oracle');
  assert.match(body(server, 'function publicReport('), /lat: roundCoord\(doc\.lat\), lng: roundCoord\(doc\.lng\),/);
  assert.equal(body(server, 'export function roundCoord('), `{ return ${String(roundCoord).split(' => ')[1]}; }`);
  assert.equal(body(readFileSync(CLIENT, 'utf8'), 'export function roundCoord('), body(server, 'export function roundCoord('), 'the map rounds a point exactly as the server does');
  const newest = body(server, 'function newestMapped(');
  assert.match(newest, /const cutoff = Date\.now\(\) - RETENTION_MS;/, 'a real report older than 90 days is hidden on read');
  assert.match(
    newest,
    /\? reports\.withIndex\('by_creation_time', \(q\) => q\.gte\('_creationTime', cutoff\)\)\.order\('desc'\) : reports \.withIndex\('by_jurisdiction', \(q\) => q\.eq\('jurisdiction', jurisdiction\)\.gte\('_creationTime', cutoff\)\) \.order\('desc'\);/,
  );
  assert.match(
    newest,
    /return ordered\.filter\(\(q\) => q\.or\(\.\.\.\[\.\.\.MAPPED\]\.map\(\(category\) => q\.eq\(q\.field\('category'\), category\)\)\)\);/,
    'only the contract categories, less the hidden ones, are ever read',
  );
  assert.match(server, /export const MAPPED = new Set\(\[\.\.\.CATEGORY_LABELS\]\.filter\(\(label\) => !NOT_MAPPED\.has\(label\)\)\);/);
  assert.doesNotMatch(newest, /\.take\(|\.order\('asc'\)/, 'newest first, and the caller sets the bound');
  assert.deepEqual(server.match(/'encampment'/g), ["'encampment'"], 'the hidden categories are named once, in NOT_MAPPED');
  assert.match(
    handler,
    /const home = result\.find\( \(cluster\) => cluster\.latest\.category === report\.category && cluster\.latest\.demo === report\.demo && distanceM\(cluster, report\) <= DUPLICATE_RADIUS_M, \);/,
  );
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

test('a real report 20 m from the demo place, same category, is never matched into it, and an open card never crosses between them', () => {
  const made = [report(37.76512, -122.41948), report(37.76531, -122.41931), report(37.76488, -122.41962)].map((item) => ({ ...item, demo: true }));
  const real = report(37.76506, -122.41962);
  assert.ok(distanceM(real, made[2]) > 19 && distanceM(real, made[2]) < 21);
  const clusters = serverClusters([...made, real]);
  assert.equal(clusters.length, 2, 'the server keeps the real report apart');
  const mine = clusters.find((cluster) => cluster.members.includes(real._id));
  const demo = clusters.find((cluster) => cluster.members.includes(made[0]._id));
  assert.deepEqual([mine.count, demo.count, mine.latest.demo, demo.latest.demo], [1, 3, undefined, true]);
  assert.equal(clusterHolding(real, clusters), mine);
  for (const item of made) {
    assert.equal(clusterHolding(item, clusters), demo, `${item._id} stays in the demo place`);
  }
  const reseeded = serverClusters([real]);
  const opened = { id: demo.id, report: demo.latest, focus: 1 };
  assert.equal(clusterHolding(demo.latest, reseeded), null);
  assert.equal(openCluster(opened, reseeded), null, 'with the demo rows gone, the demo card closes instead of opening the real place');
  assert.equal(followOpened(opened, reseeded), null);
  const realGone = serverClusters(made);
  const openedReal = { id: mine.id, report: mine.latest, focus: 1 };
  assert.equal(openCluster(openedReal, realGone), null, 'with the real report gone, its card never moves onto the demo place');
  assert.equal(followOpened(openedReal, realGone), null);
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
  const n1 = report(37.76 - 120 / METRES_PER_DEGREE, -122.43, 'graffiti');
  const n2 = report(37.76 - 240 / METRES_PER_DEGREE, -122.43, 'graffiti');
  let opened = { id: k._id, report: k, focus: 1 };
  const first = serverClusters([k, n1]);
  opened = followOpened(opened, first);
  assert.equal(opened.id, n1._id, 'N1 takes over the id of K\'s place');
  assert.equal(opened.report, k, 'the card still anchors on K');
  assert.equal(opened.focus, 1, 'following a regroup does not move focus');
  const second = serverClusters([k, n1, n2]);
  assert.notEqual(second.find((c) => c.members.includes(n1._id)), second.find((c) => c.members.includes(k._id)));
  opened = followOpened(opened, second);
  assert.equal(opened.id, k._id, 'N1 left with N2, so the card goes back to K, not 240 m away');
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

test('the map reads the places through readPlaces, which hands them to readClusters, and asks the server nothing else about them', () => {
  const code = readFileSync(MAP, 'utf8').replace(/\s+/g, ' ');
  assert.match(code, /const listed = useQuery\(listClusters, \{\}\); const places = useMemo\(\(\) => readPlaces\(listed\), \[listed\]\); const clusters = places \?\? undefined;/);
  assert.match(code, /if \(places === null\) \{ return <MapUnavailable \/>; \} return \(/, 'a malformed answer shows the not-available state');
  assert.equal((code.match(/useQuery\(/g) ?? []).length, 1, 'one subscription, to the places');
  assert.doesNotMatch(code, /holderOf|readClusters/);
  const place = readFileSync(join(dirname(CLIENT), 'mapPlace.ts'), 'utf8').replace(/\s+/g, ' ');
  assert.match(
    place,
    /if \(!Array\.isArray\(listed\)\) \{ return null; \} const seen = new Set<string>\(\); return readClusters\( listed \.filter\(readable\) \.filter\(\(cluster\) => onMap\(cluster\.latest\.category\)\) \.filter\(\(cluster\) => !seen\.has\(cluster\.id\) && !!seen\.add\(cluster\.id\)\) \.map\(\(cluster\) => \(\{ \.\.\.\(detectShape\(cluster\) === 'public' \? publicOnly\(cluster\) : v1Display\(cluster\)\), count: reportCount\(cluster\.count\), confirmations: confirmationCount\(cluster\.confirmations\), \}\)\), \);/,
  );
});

test('readClusters gives each latest report its place id and leaves the query result untouched', () => {
  const listed = [
    { id: 'a', lat: 37.76, lng: -122.43, latest: { category: 'potholes', lat: 37.76, lng: -122.43 } },
    { id: 'b', lat: 37.8, lng: -122.4, latest: { category: 'graffiti', lat: 37.8, lng: -122.4 } },
  ];
  const before = JSON.stringify(listed);
  assert.deepEqual(
    readClusters(listed).map((cluster) => cluster.latest),
    [
      { category: 'potholes', lat: 37.76, lng: -122.43, _id: 'a' },
      { category: 'graffiti', lat: 37.8, lng: -122.4, _id: 'b' },
    ],
  );
  assert.equal(JSON.stringify(listed), before);
  assert.equal(readClusters(undefined), undefined, 'no places yet');
});

test('random maps: places of one category sit more than the radius apart, so a tapped place is the only one in range of its report', () => {
  let seed = 31;
  const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const categories = ['potholes', 'graffiti', 'trash'];
  for (let round = 0; round < 300; round += 1) {
    const reports = Array.from({ length: 2 + Math.floor(random() * 30) }, () =>
      report(37.76 + (random() - 0.5) * 0.006, -122.43 + (random() - 0.5) * 0.006, categories[Math.floor(random() * 3)]),
    );
    const clusters = serverClusters(reports);
    for (const tapped of clusters) {
      const inRange = clusters.filter(
        (cluster) => cluster.latest.category === tapped.latest.category && distanceM(cluster, tapped.latest) <= CLUSTER_RADIUS_M,
      );
      assert.deepEqual(inRange, [tapped], `round ${round}`);
      assert.equal(openCluster({ id: tapped.id, report: tapped.latest }, clusters), tapped, `round ${round}`);
    }
  }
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
    assert.equal(clusterHolding(saved, after), after[0], `round ${round}`);
    assert.equal(openCluster({ id: saved._id, report: saved }, after), after[0], `round ${round}`);
  }
});

test('across California, the radius on public points reaches every neighbouring 0.001 degree cell and none two cells away', () => {
  for (const lat of [32.5, 34.05, 37.76, 42]) {
    const at = { lat, lng: -120 };
    for (const [i, j] of [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [i, j]))) {
      const d = distanceM(at, { lat: lat + i * 0.001, lng: -120 + j * 0.001 });
      assert.ok(d <= CLUSTER_RADIUS_M - 10, `${lat}: ${i}, ${j} is ${d} m`);
    }
    for (const [i, j] of [
      [2, 0],
      [0, 2],
      [2, 2],
    ]) {
      const d = distanceM(at, { lat: lat + i * 0.001, lng: -120 + j * 0.001 });
      assert.ok(d > CLUSTER_RADIUS_M + 5, `${lat}: ${i}, ${j} is ${d} m`);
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

test('an error the app does not know is a failure it can retry', () => {
  for (const error of [new Error('[CONVEX M(reports:save)] Server Error'), 'offline', undefined]) {
    assert.equal(saveProblem(error), 'failed');
    assert.equal(offersRetry(saveProblem(error)), true);
  }
});

function saveRules(server) {
  const start = server.indexOf('export async function saveReport');
  const end = server.indexOf('export async function confirmReport');
  assert.ok(start >= 0 && end > start, 'convex/functions/reports.ts has saveReport, then confirmReport');
  return server.slice(start, end);
}

test('the map says it is busy only from the write limit, and refuses a bad report only with a ConvexError that has a text', () => {
  const server = readFileSync(SERVER, 'utf8');
  const save = saveRules(server);
  assert.deepEqual(
    [...save.matchAll(/await ([\w.]+)\(/g)].map(([, callee]) => callee),
    ['takeWrite', 'ctx.db.insert'],
    'a new call in save can throw errors this test does not see; sort them in convex/functions/http.ts first',
  );
  const thrown = [...save.matchAll(/\bthrow\b[^;]*;/g)].map(([statement]) => statement);
  assert.ok(thrown.length >= 5, `found only ${thrown.length} throws in save`);
  for (const statement of thrown) {
    const text = statement.match(/^throw new ConvexError\((['`])([^'`]*)\1\);$/)?.[2];
    assert.ok(text, `a refusal must be a ConvexError with a text, or it reads as a failure and offers Retry: ${statement}`);
    assert.notEqual(text, 'rate_limited', 'only the write limit may say the map is busy');
  }
  const limits = readFileSync(join(dirname(SERVER), 'writeLimits.ts'), 'utf8');
  assert.deepEqual([...limits.matchAll(/\bthrow\b[^;]*;/g)].map(([statement]) => statement), ["throw new ConvexError('rate_limited');"]);
});

test('the map refuses an encampment first, like any other refusal (#160)', () => {
  const server = readFileSync(SERVER, 'utf8');
  const save = saveRules(server);
  assert.match(save, /^export async function saveReport\(ctx: MutationCtx, args: NewReport\) \{\s*if \(NOT_MAPPED\.has\(args\.category\)\) \{\s*throw new ConvexError\('encampment_not_mapped'\);/);
});

test('the old public reports:save and reports:confirm are stubs that refuse every call and touch nothing (#251)', () => {
  const server = readFileSync(SERVER, 'utf8');
  assert.match(server, /export const APP_UPDATE_NEEDED = 'app_update_needed';/);
  const stubs = server.slice(server.indexOf('export const save = mutation'), server.indexOf('export const insertReport'));
  assert.ok(stubs.includes('export const confirm = mutation'), 'save and confirm stubs sit together, before insertReport');
  const handlers = [...stubs.matchAll(/handler: async \(\) => \{([^}]*)\}/g)].map(([, body]) => body.trim());
  assert.deepEqual(handlers, ['throw new ConvexError(APP_UPDATE_NEEDED);', 'throw new ConvexError(APP_UPDATE_NEEDED);']);
  assert.doesNotMatch(stubs, /ctx|takeWrite|insert|patch/, 'a stub reads and writes nothing');
});

test('the app keeps the same categories off the map as the server, so it never offers to add one', async () => {
  const { NOT_MAPPED, onMap } = await import('../src/mapSave.ts');
  const server = readFileSync(SERVER, 'utf8');
  const listed = server.match(/export const NOT_MAPPED = new Set\(\[([^\]]*)\]\);/);
  assert.ok(listed, 'convex/functions/reports.ts lists NOT_MAPPED');
  assert.deepEqual([...NOT_MAPPED].sort(), [...listed[1].matchAll(/'([a-z_]+)'/g)].map(([, label]) => label).sort());
  assert.equal(onMap('encampment'), false);
  for (const label of ['pavement_defect', 'graffiti', 'abandoned_vehicle', 'not_a_311_issue']) {
    assert.equal(onMap(label), true, label);
  }
});

test('Result offers Add to map only for a report the map takes, and says why an encampment is not on it', () => {
  const code = readFileSync(join(dirname(MAP), '..', 'result.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(code, /const mapped = !!report && onMap\(report\.category\);/);
  assert.ok(code.includes('{convex && location && !notCityIssue && mapped ? ( <View style={styles.grid}> <AddToMap'), 'Add to map is gated on the report category');
  assert.equal(code.split('<AddToMap').length - 1, 1, 'one Add to map');
  assert.ok(code.includes(': convex && !mapped ? `${offMapText()} ${fileHint}`'), 'an encampment says it stays off the map, then where to file');
});

const V1 = fixture('mapClusters.v1.json');
const PUBLIC = fixture('mapClusters.public.json');
const SHAPES = [
  ['v1', V1],
  ['#160', PUBLIC],
];
const NOW = PUBLIC.now;

function typeFields(code, head) {
  const at = code.indexOf(head);
  assert.notEqual(at, -1, head);
  const block = code.slice(code.indexOf('{', at) + 1, code.indexOf('};', at));
  return [...block.matchAll(/^\s*(\w+)\??:/gm)].map(([, name]) => name).sort();
}

function optionalTypeFields(code, head) {
  const at = code.indexOf(head);
  assert.notEqual(at, -1, head);
  const block = code.slice(code.indexOf('{', at) + 1, code.indexOf('};', at));
  return [...block.matchAll(/^\s*(\w+)\?:/gm)].map(([, name]) => name).sort();
}

test('the #160 fixture is exactly the shape the privacy projection returns, and the v1 fixture is whole saved documents', () => {
  const server = readFileSync(SERVER, 'utf8');
  const publicFields = typeFields(server, 'export type PublicReport = {');
  const optionalPublic = optionalTypeFields(server, 'export type PublicReport = {');
  const clusterFields = typeFields(server, 'type Cluster = {');
  assert.deepEqual(publicFields, ['area', 'authority_group', 'category', 'confirmations', 'day', 'demo', 'jurisdiction', 'lat', 'lng', 'place']);
  assert.deepEqual(optionalPublic, ['area', 'demo'], 'only the area name (#306) and the demo mark (#333) can be missing from a public report');
  for (const cluster of PUBLIC.clusters) {
    assert.deepEqual(Object.keys(cluster).sort(), clusterFields, cluster.id);
    assert.deepEqual(Object.keys(cluster.latest).sort(), publicFields.filter((field) => !optionalPublic.includes(field) || field in cluster.latest), cluster.id);
    for (const day of [cluster.first_day, cluster.last_day, cluster.latest.day]) {
      assert.match(day, /^\d{4}-\d{2}-\d{2}$/, cluster.id);
    }
    for (const value of [cluster.lat, cluster.lng, cluster.latest.lat, cluster.latest.lng]) {
      assert.equal(roundCoord(value), value, `${cluster.id}: points are rounded`);
    }
  }
  const v1Fields = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'v1ReportFields.json'), 'utf8')).fields;
  const required = Object.entries(v1Fields).filter(([, field]) => !field.optional).map(([name]) => name);
  for (const cluster of V1.clusters) {
    for (const name of ['id', 'lat', 'lng', 'count', 'first_reported_at', 'last_reported_at', 'latest']) {
      assert.ok(Object.hasOwn(cluster, name), `${cluster.id}: ${name}`);
    }
    for (const name of [...required, '_id', '_creationTime']) {
      assert.ok(Object.hasOwn(cluster.latest, name), `${cluster.id}: latest.${name}`);
    }
    for (const name of Object.keys(cluster.latest)) {
      assert.ok(Object.hasOwn(v1Fields, name) || ['_id', '_creationTime', 'confirmations'].includes(name), `${cluster.id}: ${name} is not a v1 field`);
    }
  }
  assert.ok(V1.clusters.some((c) => c.latest.category === 'encampment'), 'the v1 deployment can still hold an encampment');
  assert.ok(new Set(PUBLIC.clusters.map((c) => `${c.lat}:${c.lng}`)).size < PUBLIC.clusters.length, 'two #160 places share a rounded point');
});

test('the public shape the v2.0 app (a23cfc7) reads gains only optional keys: area and demo, and demo reaches a place only as exactly true', async () => {
  const server = readFileSync(SERVER, 'utf8');
  const required = typeFields(server, 'export type PublicReport = {').filter((field) => !optionalTypeFields(server, 'export type PublicReport = {').includes(field));
  assert.deepEqual(required, ['authority_group', 'category', 'confirmations', 'day', 'jurisdiction', 'lat', 'lng', 'place'], 'the keys PublicReport had at a23cfc7, all still there and still required');
  assert.deepEqual(optionalTypeFields(server, 'export type PublicReport = {'), ['area', 'demo']);
  assert.match(body(server, 'export type PublicReport = {'), / demo\?: true; /, 'demo is typed as the literal true');
  assert.match(body(server, 'function publicReport('), /\.\.\.\(doc\.model_version === SEED_MODEL_VERSION \? \{ demo: true as const \} : \{\}\),/);
  const { readPlaces } = await appModule('mapPlace.ts');
  const base = PUBLIC.clusters[0];
  for (const [demo, kept] of [[true, true], [false, false], ['true', false], [1, false], [null, false], [{}, false]]) {
    const [place] = readPlaces([{ ...base, latest: { ...base.latest, demo } }]);
    assert.equal('demo' in place.latest, kept, JSON.stringify(demo));
    if (kept) {
      assert.equal(place.latest.demo, true);
    }
  }
  assert.equal('demo' in readPlaces([base])[0].latest, false);
});

test('both shapes read into places without throwing, encampments dropped, each place keyed by its cluster id', async () => {
  const { readPlaces } = await appModule('mapPlace.ts');
  for (const [shape, data] of SHAPES) {
    const before = JSON.stringify(data.clusters);
    const places = readPlaces(data.clusters);
    assert.equal(JSON.stringify(data.clusters), before, `${shape}: the query result is untouched`);
    assert.deepEqual(
      places.map((place) => place.id),
      data.clusters.filter((c) => c.latest.category !== 'encampment').map((c) => c.id),
      shape,
    );
    for (const place of places) {
      assert.equal(place.latest._id, place.id, `${shape}: +1 goes to the cluster's newest report`);
    }
  }
  assert.equal(readPlaces(undefined), undefined);
});

test('encampments never reach the map, whatever the server sends', async () => {
  const { readPlaces } = await appModule('mapPlace.ts');
  const { NOT_MAPPED } = await appModule('mapSave.ts');
  for (const [shape, data] of SHAPES) {
    const base = data.clusters[0];
    for (const label of NOT_MAPPED) {
      const camp = { ...base, id: `camp-${shape}`, latest: { ...base.latest, category: label } };
      const places = readPlaces([camp, ...data.clusters]);
      assert.ok(!places.some((place) => place.latest.category === label), `${shape}: ${label}`);
      assert.ok(!places.some((place) => place.id === camp.id), `${shape}: ${label}`);
    }
  }
  assert.deepEqual([...NOT_MAPPED], ['encampment']);
});

test('on both shapes every pin, label and list row wears the work group of its category: its glyph, its colour and its name', async () => {
  const { PIN_MARKS, readPlaces, pinMarkOf, placeDay, placeLabel, placeName, placeAgency } = await appModule('mapPlace.ts');
  const { groupOf } = await appModule('categories.ts');
  for (const place of readPlaces(V1.clusters)) {
    const group = PIN_MARKS.find((mark) => mark.key === groupOf(place.latest.category));
    assert.deepEqual(pinMarkOf(place.latest), group, place.id);
    assert.equal(
      placeLabel(place, false, NOW),
      [place.latest.display_name, place.count === 1 ? '1 report' : `${place.count} reports`, placeDay(place, NOW), place.latest.address && `near ${place.latest.address}`, group.name].filter(Boolean).join(', '),
      place.id,
    );
  }
  const shown = Object.fromEntries(
    readPlaces(PUBLIC.clusters).map((place) => {
      const mark = pinMarkOf(place.latest);
      return [place.id, [placeName(place.latest), placeAgency(place.latest), mark.glyph, mark.tone, placeLabel(place, true, NOW)]];
    }),
  );
  assert.deepEqual(shown, {
    k97pubpothole: ['Pothole or street pavement damage', 'PW - Street and Sewer Repair', 'groupStreets', 'groupStreets', 'Pothole or street pavement damage, 3 reports, latest today, Streets and sidewalks, selected'],
    k97pubgraffiti: ['Graffiti', 'PW - Street and Environmental Services', 'groupCleanliness', 'groupCleanliness', 'Graffiti, 1 report, yesterday, Cleanliness, selected'],
    k97pubvehicle: ['Abandoned vehicle', 'MTA - Abandoned Vehicles Work', 'groupTraffic', 'groupTraffic', 'Abandoned vehicle, 2 reports, latest 2 days ago, Traffic and parking, selected'],
    k97publight: ['Streetlight out or damaged', 'PUC - Streetlights', 'groupOther', 'groupOther', 'Streetlight out or damaged, 1 report, 46 days ago, Other, selected'],
    k97pubsewer: ['Sewer problem, leak or flooding', 'PUC - Sewer Ops', 'groupWater', 'groupWater', 'Sewer problem, leak or flooding, 1 report, today, Water and sewer, selected'],
  });
});

test('a place missing the fields #160 removed never throws, and never shows undefined or NaN', async () => {
  const { readPlaces, pinMarkOf, placeName, placeAgency, placeAddress, placeCount, placeOrGroup } = await appModule('mapPlace.ts');
  const { agencyTitle, agencyUnit, authorityOf } = await appModule('categories.ts');
  const { pinLabel, sortPlaces } = await appModule('a11yText.ts');
  assert.equal(authorityOf(undefined).key, 'OTHER', 'main threw here: categories.ts read agency.split');
  assert.equal(authorityOf(null).key, 'OTHER');
  assert.equal(agencyUnit(undefined), null);
  assert.equal(agencyTitle(undefined), 'Other (incl. Healthy Streets)');
  assert.equal(agencyTitle(''), 'Other (incl. Healthy Streets)', 'an empty agency still names the agency');
  const bare = { id: 'bare', lat: 37.7, lng: -122.4, count: 2, latest: { category: 'not_a_category', lat: 37.7, lng: -122.4 } };
  for (const [shape, data] of [...SHAPES, ['bare', { clusters: [bare] }]]) {
    const places = readPlaces(data.clusters);
    for (const place of sortPlaces(places)) {
      const mark = pinMarkOf(place.latest);
      const count = placeCount(place, NOW);
      const texts = [placeName(place.latest), agencyTitle(placeAgency(place.latest)), mark.name, mark.glyph, mark.tone, placeOrGroup(place.latest), count.count, count.time ?? '', count.spoken, pinLabel(placeName(place.latest), place.count, placeAddress(place.latest), placeOrGroup(place.latest), false)];
      for (const text of texts) {
        assert.equal(typeof text, 'string', `${shape} ${place.id}`);
        assert.doesNotMatch(text, /undefined|NaN|null|\u2014/, `${shape} ${place.id}: ${text}`);
      }
    }
  }
  assert.equal(placeCount(bare, NOW).time, null, 'no time is shown when the server sends none');
  assert.equal(placeCount(bare, NOW).spoken, '2 reports within 160 meters');
});

test('the card count names the grouping radius of the data it reads: 160 m on #160, 75 m on the live v1 functions', async () => {
  const { V1_CLUSTER_RADIUS_M, mapRadius, placeCount, readPlaces } = await appModule('mapPlace.ts');
  assert.equal(V1_CLUSTER_RADIUS_M, V1.grouping_radius_m);
  assert.equal(mapRadius(readPlaces(PUBLIC.clusters)), 160);
  assert.equal(mapRadius(readPlaces(V1.clusters)), 75);
  assert.equal(mapRadius([]), null, 'with no places there is no row to read the grouping radius from');
  const counts = (data) => Object.fromEntries(readPlaces(data.clusters).map((place) => [place.id, placeCount(place, NOW)]));
  assert.deepEqual(counts(PUBLIC), {
    k97pubpothole: { count: '3 reports within 160\u00A0m', time: 'first 3 d ago', spoken: '3 reports within 160 meters, first 3 days ago' },
    k97pubgraffiti: { count: '1 report', time: 'yesterday', spoken: '1 report, yesterday' },
    k97pubvehicle: { count: '2 reports within 160\u00A0m', time: 'first 8 d ago', spoken: '2 reports within 160 meters, first 8 days ago' },
    k97publight: { count: '1 report', time: '46 d ago', spoken: '1 report, 46 days ago' },
    k97pubsewer: { count: '1 report', time: 'today', spoken: '1 report, today' },
  });
  assert.deepEqual(counts(V1), {
    j57v1pothole: { count: '3 reports within 75\u00A0m', time: 'first 3 d ago', spoken: '3 reports within 75 meters, first 3 days ago' },
    j57v1vehicle: { count: '1 report', time: '2 d ago', spoken: '1 report, 2 days ago' },
    j57v1graffiti: { count: '2 reports within 75\u00A0m', time: 'first 2 d ago', spoken: '2 reports within 75 meters, first 2 days ago' },
    j57v1light: { count: '1 report', time: '46 d ago', spoken: '1 report, 46 days ago' },
  });
  const code = readFileSync(MAP, 'utf8').replace(/\s+/g, ' ');
  assert.match(code, /const radius = mapRadius\(clusters\);/);
  assert.match(code, /\{radius === null \? null : \( <Text style=\{type\.small\}>Number on a pin = reports within \{shownMeters\(radius\)\}\. A ring groups nearby places; tap it to zoom in\.<\/Text> \)\}/);
  assert.doesNotMatch(code, /within 75 m/);
  const card = readFileSync(join(dirname(CLIENT), 'components', 'ClusterCard.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(card, /const count = placeCount\(cluster\);/);
  assert.match(card, /<View style=\{headerScrolls \? styles\.labels : styles\.topLabels\} accessible=\{count\.spoken !== null\} accessibilityLabel=\{count\.spoken \?\? undefined\}> \{count\.count \? <Label>\{count\.count\}<\/Label> : null\} \{count\.time \? <Label>\{count\.time\}<\/Label> : null\} <\/View>/);
  assert.doesNotMatch(card, /\b75\b|\b160\b/, 'the card takes its radius from placeCount');
});

test('pins take one colour scheme, the work groups Dhruv chose: no switch is left, and no surface reads the agency for its colour', async () => {
  const place = await appModule('mapPlace.ts');
  for (const gone of ['PIN_COLOURS', 'pinMarks', 'markFor', 'placeOrAgency']) {
    assert.equal(place[gone], undefined, `${gone} went with the agency scheme`);
  }
  assert.deepEqual(place.PIN_MARKS.map((mark) => Object.keys(mark).sort()), place.PIN_MARKS.map(() => ['glyph', 'key', 'name', 'tone']), 'a mark has a glyph and a group name, and no letter');
  const code = readFileSync(join(dirname(CLIENT), 'mapPlace.ts'), 'utf8');
  assert.doesNotMatch(code, /AUTHORITIES|authorityOf|letter|authority[A-Z]|'agency'/, 'the pin scheme never reads the agency');
  assert.match(code, /^export function pinMarkOf\(report: MapReport\): PinMark \{\n {2}const key = placeGroup\(report\);\n {2}return PIN_MARKS\.find\(\(mark\) => mark\.key === key\) \?\? PIN_MARKS\[PIN_MARKS\.length - 1\];\n\}$/m);
  for (const path of ['app/(tabs)/map.tsx', 'components/PlaceList.tsx', 'components/ClusterCard.tsx']) {
    const code = readFileSync(join(dirname(CLIENT), path), 'utf8');
    assert.doesNotMatch(code, /AUTHORITIES|authorityOf|colors\[(?!mark\.)|groupOf|\bPIN_COLOURS\b|\.letter\b/, `${path} reads its colours only through pinMarkOf and PIN_MARKS`);
  }
  assert.equal(place.pinMarkOf({ category: 'graffiti', lat: 0, lng: 0, agency: 'MTA - Sign Shop' }).key, 'cleanliness', 'a saved agency never picks the colour');
});

test('every dot wears the Result card glyph and colour for its work group, and the card names the group in text', async () => {
  const { PIN_MARKS, pinMarkOf, readPlaces } = await appModule('mapPlace.ts');
  const { GROUP_TONES } = await appModule('tokens.ts');
  const groups = JSON.parse(readFileSync(join(dirname(SERVER), '..', '..', 'contracts', 'work_groups.json'), 'utf8')).groups;
  assert.deepEqual(PIN_MARKS.map((mark) => [mark.key, mark.name]), groups.map((g) => [g.id, g.display_name]));
  assert.deepEqual(PIN_MARKS.map((mark) => mark.tone), [...GROUP_TONES]);
  const { GROUP_MARKS } = await appModule('groupMarks.ts');
  const result = Object.fromEntries(Object.entries(GROUP_MARKS).map(([id, mark]) => [id, [mark.glyph, mark.tone]]));
  assert.deepEqual(Object.fromEntries(PIN_MARKS.map((mark) => [mark.key, [mark.glyph, mark.tone]])), result, 'one report never wears two colour codes (row 13)');
  for (const path of ['mapPlace.ts', 'components/ResultParts.tsx']) {
    const code = readFileSync(join(dirname(CLIENT), path), 'utf8');
    assert.match(code, /import \{ GROUP_MARKS\b[^}]*\} from '\.{1,2}\/groupMarks';/, `${path} reads the one shared glyph table`);
    assert.doesNotMatch(code, /const GROUP_(?:MARKS|GLYPHS)\b|: \{ (?:icon|glyph): 'group\w+', tone: 'group\w+' \}/, `${path} keeps no copy of it`);
  }
  const keys = (data) => readPlaces(data.clusters).map((place) => pinMarkOf(place.latest).key);
  assert.deepEqual(keys(PUBLIC), ['streets', 'cleanliness', 'traffic', 'other', 'water_sewer']);
  assert.deepEqual(keys(V1), ['streets', 'traffic', 'cleanliness', 'other']);
  const card = readFileSync(join(dirname(CLIENT), 'components', 'ClusterCard.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(card, /<\/View> \{mark\.name === title \? null : <Text style=\{type\.footnote\}>\{mark\.name\}<\/Text>\} \{demo \? <Text style=\{styles\.demo\}>\{demoCardText\(cluster\.count !== 1\)\}<\/Text> : null\} <\/View>/, 'every card dot has its group name beside it, in its title or under it');
  assert.doesNotMatch(card, /mark\.kind/);
});

test('with no live map configured, the Map tab speaks to a resident, not a developer', () => {
  const code = readFileSync(MAP, 'utf8');
  const at = code.indexOf('function MapUnavailable()');
  const screen = code.slice(at).replace(/\s+/g, ' ');
  assert.match(
    screen,
    /^function MapUnavailable\(\) \{ return \( <EmptyState icon="map" title="The live map isn't available" message="This version of Fixline can't show the live map\. You can still make a report on the Report tab and file it with the city\." \/> \); \} export default function MapScreen\(\) \{ if \(!convex\) \{ return <MapUnavailable \/>; \}/,
  );
  const shown = [...screen.matchAll(/(?:title|message)="([^"]*)"/g)].map(([, text]) => text);
  assert.equal(shown.length, 2);
  for (const text of shown) {
    assert.doesNotMatch(text, /EXPO_PUBLIC|\.env\b|convex|expo\b|deployment|restart|URL|mobile\//i, text);
  }
  assert.doesNotMatch(code, /EXPO_PUBLIC/);
});

test('the Pacific day on the phone is the server\'s, and a day reads as today, yesterday or days ago across both clock changes', async () => {
  const { pacificDay, dayAgo, dayAgoSpoken } = await appModule('elapsed.ts');
  const server = readFileSync(SERVER, 'utf8');
  const client = readFileSync(join(dirname(CLIENT), 'elapsed.ts'), 'utf8');
  for (const head of ['function nthSunday(', 'export function pacificDay(']) {
    assert.equal(body(client, head, ') {'), body(server, head, ') {'), head);
  }
  const at = (iso) => Date.parse(iso);
  assert.equal(pacificDay(at('2026-12-18T07:59:00Z')), '2026-12-17');
  assert.equal(pacificDay(at('2026-12-18T08:00:00Z')), '2026-12-18');
  assert.equal(dayAgo('2026-12-18', at('2026-12-18T20:00:00Z')), 'today');
  assert.equal(dayAgo('2026-12-17', at('2026-12-18T07:59:00Z')), 'today', 'before midnight in San Francisco it is still the 17th');
  assert.equal(dayAgo('2026-12-17', at('2026-12-18T08:00:00Z')), 'yesterday');
  assert.equal(dayAgo('2027-03-14', at('2027-03-15T07:30:00Z')), 'yesterday', 'the 23-hour day when clocks go forward');
  assert.equal(dayAgo('2027-03-13', at('2027-03-15T07:30:00Z')), '2 d ago');
  assert.equal(dayAgo('2026-11-01', at('2026-11-02T08:30:00Z')), 'yesterday', 'the 25-hour day when clocks go back');
  assert.equal(dayAgoSpoken('2026-12-10', at('2026-12-18T20:00:00Z')), '8 days ago');
  assert.equal(dayAgoSpoken('2026-12-17', at('2026-12-18T20:00:00Z')), 'yesterday');
  assert.equal(dayAgo('2026-12-19', at('2026-12-18T20:00:00Z')), 'today', 'a day ahead of the phone clock never reads as the future');
  for (const bad of ['', 'yesterday', '12/18/2026', '2026-12-18T00:00:00Z']) {
    assert.equal(dayAgo(bad, NOW), null, bad);
    assert.equal(dayAgoSpoken(bad, NOW), null, bad);
  }
});

test('the card says a #160 pin is rounded to about 100 m, which is what 0.001 degree is in San Francisco', () => {
  for (const [dLat, dLng] of [
    [0.001, 0],
    [0, 0.001],
  ]) {
    const d = distanceM({ lat: 37.76, lng: -122.43 }, { lat: 37.76 + dLat, lng: -122.43 + dLng });
    assert.ok(d > 80 && d < 120, `${d}`);
  }
  const card = readFileSync(join(dirname(CLIENT), 'components', 'ClusterCard.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(card, /: `\$\{place \? `\$\{place\}, pin` : 'Pin'\} rounded to about 100 meters`;/);
});

const PUBLIC_KEYS = ['_id', 'authority_group', 'category', 'confirmations', 'day', 'jurisdiction', 'lat', 'lng', 'place'];

function v1EdgeRows() {
  const base = V1.clusters[0];
  const { address: _address, ...noAddress } = base.latest;
  return {
    'a v1 row as saved': base,
    'a v1 row with no address': { ...base, latest: noAddress },
    'a v1 row with a null address': { ...base, latest: { ...base.latest, address: null } },
    'a v1 row whose fields happen to be null': {
      ...base,
      first_reported_at: null,
      city_open_nearby: null,
      first_day: null,
      last_day: null,
      latest: {
        ...base.latest,
        address: null,
        title_en: null,
        submitted_label: null,
        city_open_nearby: null,
        location_source: null,
        language: null,
        jurisdiction: null,
        place: null,
        day: null,
        authority_group: null,
      },
    },
    "a v1 row with address null, title_en '' and no first_reported_at": (() => {
      const { first_reported_at: _first, ...rest } = base;
      return { ...rest, latest: { ...base.latest, address: null, title_en: '' } };
    })(),
  };
}

function publicEdgeRows() {
  const base = PUBLIC.clusters[0];
  const legacy = {
    address: '400 Van Ness Ave',
    title_en: 'Pothole opening through patched asphalt',
    display_name: 'Sign problem',
    agency: 'MTA - Sign Shop',
    confidence: 0.41,
    model_label: 'traffic_sign',
    chosen_by: 'resident',
    agrees_with_classifier: false,
    model_version: 'ens2-siglip2-dinov2-s13',
    location_source: 'gps',
    language: 'es',
    _creationTime: V1.clusters[0].last_reported_at,
  };
  const rows = { 'a #160 row as projected': base };
  for (const [field, value] of Object.entries(legacy)) {
    rows[`a #160 row with an extra legacy ${field}`] = { ...base, latest: { ...base.latest, [field]: value } };
  }
  rows['a #160 row with an extra legacy city_open_nearby'] = { ...base, city_open_nearby: 2 };
  rows['a #160 row with extra legacy timestamps'] = { ...base, first_reported_at: V1.clusters[0].first_reported_at, last_reported_at: V1.clusters[0].last_reported_at };
  rows['a #160 row with legacy latest fields and a cluster-level first_reported_at'] = {
    ...base,
    first_reported_at: V1.clusters[0].first_reported_at,
    latest: { ...base.latest, address: legacy.address, title_en: legacy.title_en, agency: legacy.agency, display_name: legacy.display_name },
  };
  rows['a #160 row with every legacy field at once'] = {
    ...base,
    city_open_nearby: 2,
    first_reported_at: V1.clusters[0].first_reported_at,
    last_reported_at: V1.clusters[0].last_reported_at,
    latest: { ...base.latest, ...legacy },
  };
  return rows;
}

test('v1 rows are never read as #160: 75 m and the saved fields, shown by Pacific day, even with no address or with null fields', async () => {
  const { shapeOf, placeRadius, mapRadius, placeCount, readPlaces, placeName, placeAddress, pinMarkOf } = await appModule('mapPlace.ts');
  for (const [name, row] of Object.entries(v1EdgeRows())) {
    assert.equal(shapeOf(row), 'v1', name);
    assert.equal(placeRadius(row), 75, name);
    assert.equal(mapRadius([row]), 75, name);
    const [place] = readPlaces([row]);
    assert.equal(place.latest.title_en, row.latest.title_en, `${name}: a v1 row keeps its own fields`);
    assert.equal(placeName(place.latest), 'Pothole or street pavement damage', name);
    assert.equal(placeAddress(place.latest), row.latest.address ?? null, name);
    assert.deepEqual([pinMarkOf(place.latest).glyph, pinMarkOf(place.latest).name], ['groupStreets', 'Streets and sidewalks'], name);
    const first = typeof row.first_reported_at === 'number' ? ['3 d ago', '3 days ago'] : ['today', 'today'];
    assert.deepEqual(
      placeCount(place, NOW),
      { count: '3 reports within 75\u00A0m', time: `first ${first[0]}`, spoken: `3 reports within 75 meters, first ${first[1]}` },
      name,
    );
    assert.equal(place.shape, 'v1', name);
    assert.deepEqual([place.lat, place.lng, place.latest.lat, place.latest.lng], [37.781, -122.421, 37.781, -122.421], `${name}: shown at the rounded point`);
  }
});

test('#160 rows are never read as v1: 160 m, Pacific days and only the public fields, even with an extra legacy field', async () => {
  const { shapeOf, placeRadius, mapRadius, placeCount, readPlaces, placeName, placeAddress, placeAgency, pinMarkOf } = await appModule('mapPlace.ts');
  const server = readFileSync(SERVER, 'utf8');
  const optional = optionalTypeFields(server, 'export type PublicReport = {');
  assert.deepEqual(optional, ['area', 'demo'], 'only the area name (#306) and the demo mark (#333) can be missing from a public report');
  assert.deepEqual(PUBLIC_KEYS, [...typeFields(server, 'export type PublicReport = {').filter((field) => !optional.includes(field)), '_id'].sort());
  for (const [name, row] of Object.entries(publicEdgeRows())) {
    assert.equal(shapeOf(row), 'public', name);
    assert.equal(placeRadius(row), 160, name);
    assert.equal(mapRadius([row]), 160, name);
    const [place] = readPlaces([row]);
    assert.deepEqual(Object.keys(place.latest).sort(), PUBLIC_KEYS, `${name}: a legacy field never reaches the map`);
    for (const field of ['city_open_nearby', 'first_reported_at', 'last_reported_at']) {
      assert.equal(place[field], undefined, `${name}: ${field}`);
    }
    assert.equal(placeName(place.latest), 'Pothole or street pavement damage', name);
    assert.equal(placeAgency(place.latest), 'PW - Street and Sewer Repair', name);
    assert.equal(placeAddress(place.latest), null, name);
    assert.deepEqual([pinMarkOf(place.latest).glyph, pinMarkOf(place.latest).name], ['groupStreets', 'Streets and sidewalks'], name);
    assert.deepEqual(placeCount(place, NOW), { count: '3 reports within 160\u00A0m', time: 'first 3 d ago', spoken: '3 reports within 160 meters, first 3 days ago' }, name);
    assert.deepEqual(placeCount(row, NOW), placeCount(place, NOW), `${name}: the raw row reads the same as the place`);
  }
});

async function rendered(path, name, props, data) {
  const { renderApp, screen } = await import('./renderApp.mjs');
  const realNow = Date.now;
  Date.now = () => NOW;
  screen.clusters = data;
  try {
    return await renderApp(path, name, props);
  } finally {
    Date.now = realNow;
    screen.clusters = undefined;
  }
}

const TITLES = V1.clusters.map((c) => c.latest.title_en).filter(Boolean);
const ADDRESSES = V1.clusters.map((c) => c.latest.address).filter(Boolean);
const LEAKY = publicEdgeRows()['a #160 row with every legacy field at once'];

test('render: the map list shows each place with its group glyph, group name and label, v1 addresses, no #160 address or title, and no encampment row', async () => {
  const { readPlaces } = await appModule('mapPlace.ts');
  const { shownText, labels, letters, glyphs, rows } = await import('./renderApp.mjs');
  const list = async (data) => {
    const html = await rendered('components/PlaceList.tsx', 'PlaceList', { clusters: readPlaces(data), selectedId: null, onSelect() {}, top: 0, bottom: 0 }, data);
    return { html, text: shownText(html), rows: rows(html).map((row) => ({ label: labels(`<div data-label=${row}`)[0], glyphs: glyphs(row), text: shownText(`<div data-label=${row}`) })) };
  };
  const v1 = await list(V1.clusters);
  assert.deepEqual(v1.rows.map((row) => [row.label, row.glyphs]), [
    ['Pothole or street pavement damage, 3 reports, latest today, near 400 Van Ness Ave, Streets and sidewalks', ['groupStreets']],
    ['Graffiti, 2 reports, latest today, near 1 Grant Ave, Cleanliness', ['groupCleanliness']],
    ['Abandoned vehicle, 1 report, 2 days ago, Traffic and parking', ['groupTraffic']],
    ['Streetlight out or damaged, 1 report, 46 days ago, Other', ['groupOther']],
  ]);
  assert.equal(v1.rows[0].text, 'Pothole or street pavement damage 3 reports, latest today, Streets and sidewalks 400 Van Ness Ave');
  assert.deepEqual(letters(v1.html), [], 'no agency letter is left (row 7)');
  assert.doesNotMatch(v1.text, /Encampment|Healthy Streets/, 'no encampment row');
  for (const title of TITLES) {
    assert.ok(!v1.text.includes(title), `the list never shows a title: ${title}`);
  }
  const pub = await list(PUBLIC.clusters);
  assert.deepEqual(pub.rows.map((row) => [row.label, row.glyphs]), [
    ['Pothole or street pavement damage, 3 reports, latest today, Streets and sidewalks', ['groupStreets']],
    ['Abandoned vehicle, 2 reports, latest 2 days ago, Traffic and parking', ['groupTraffic']],
    ['Sewer problem, leak or flooding, 1 report, today, Water and sewer', ['groupWater']],
    ['Graffiti, 1 report, yesterday, Cleanliness', ['groupCleanliness']],
    ['Streetlight out or damaged, 1 report, 46 days ago, Other', ['groupOther']],
  ]);
  const leaky = await list([LEAKY, V1.clusters.at(-1)]);
  assert.deepEqual(leaky.rows.map((row) => [row.label, row.glyphs]), [['Pothole or street pavement damage, 3 reports, latest today, Streets and sidewalks', ['groupStreets']]], 'a legacy field on a #160 row changes nothing, and the encampment is dropped');
  for (const shown of [pub, leaky]) {
    assert.doesNotMatch(shown.html, /near |Van Ness|Sign problem|SFMTA, 3|undefined|NaN|null/);
    for (const text of [...TITLES, ...ADDRESSES]) {
      assert.ok(!shown.text.includes(text) && !labels(shown.html).some((label) => label.includes(text)), `no address or title on #160 data: ${text}`);
    }
  }
});

test('render: the place card shows the group glyph, title, group name, rows and count for both shapes, with no #160 address, title or model row', async () => {
  const { readPlaces } = await appModule('mapPlace.ts');
  const { shownText, labels, letters, glyphs } = await import('./renderApp.mjs');
  const card = async (place) => {
    const html = await rendered('components/ClusterCard.tsx', 'ClusterCard', { cluster: place, reportId: place.id, focusKey: 1, onClose() {} }, undefined);
    return { html, text: shownText(html), labels: labels(html), letters: letters(html), glyphs: glyphs(html) };
  };
  const v1 = Object.fromEntries(await Promise.all(readPlaces(V1.clusters).map(async (place) => [place.id, await card(place)])));
  assert.deepEqual(Object.keys(v1), ['j57v1pothole', 'j57v1vehicle', 'j57v1graffiti', 'j57v1light'], 'no encampment card');
  assert.deepEqual(v1.j57v1pothole.glyphs, ['groupStreets']);
  assert.deepEqual(v1.j57v1pothole.labels, [
    '3 reports within 75 meters, first 3 days ago',
    'Close',
    'Issue: Pothole or street pavement damage, confidence 0.97',
    'Unit: Street and Sewer Repair',
    "Why: The usual agency for this category in SF's own 311 history. The model's top pick. Claude agreed with the category",
    "Location: Phone's location when the report was made, 400 Van Ness Ave",
    'Model: ens2-siglip2-dinov2-s13, report in Spanish',
    '+1 this report. Plus one: I see the same issue here',
    'Report it too',
  ]);
  assert.match(v1.j57v1pothole.text, /^3 reports within 75 m first 3 d ago Close SF Public Works Streets and sidewalks Plus 2 open city reports nearby \+1 added once on this map /);
  assert.deepEqual([v1.j57v1vehicle.glyphs, v1.j57v1light.glyphs], [['groupTraffic'], ['groupOther']]);
  assert.ok(v1.j57v1light.labels.includes('Model: Mock data: no model or Claude call was made, report in English'));
  const pub = Object.fromEntries(await Promise.all(readPlaces([...PUBLIC.clusters, { ...LEAKY, id: 'leaky' }]).map(async (place, i) => [i === PUBLIC.clusters.length ? 'leaky' : place.id, await card(place)])));
  assert.deepEqual(pub.k97pubpothole.labels, [
    '3 reports within 160 meters, first 3 days ago',
    'Close',
    'Issue: Pothole or street pavement damage',
    'Unit: Street and Sewer Repair',
    "Why: The usual agency for this category in SF's own 311 history",
    'Location: San Francisco, pin rounded to about 100 meters',
    '+1 this report. Plus one: I see the same issue here',
    'Report it too',
  ]);
  assert.match(pub.k97pubpothole.text, /^3 reports within 160 m first 3 d ago Close SF Public Works Streets and sidewalks \+1 added once on this map /);
  assert.deepEqual(pub.leaky.labels, pub.k97pubpothole.labels, 'legacy fields on a #160 row never reach the card');
  assert.equal(pub.leaky.text, pub.k97pubpothole.text);
  assert.deepEqual(pub.k97pubvehicle.labels.slice(0, 1).concat(pub.k97pubvehicle.labels.filter((l) => l.startsWith('Location'))), ['2 reports within 160 meters, first 8 days ago', 'Location: Pin rounded to about 100 meters']);
  assert.deepEqual(pub.k97publight.labels[0], '1 report, 46 days ago');
  for (const [id, shown] of Object.entries(pub)) {
    assert.equal(shown.glyphs.length, 1, id);
    assert.deepEqual(shown.letters, [], `${id}: no agency letter is left (row 7)`);
    assert.ok(!shown.labels.some((label) => label.startsWith('Model:')), `${id}: no model row on #160 data`);
    assert.doesNotMatch(shown.html, /open city report|undefined|NaN|null|Sign problem|MTA - Sign/, id);
    for (const text of [...TITLES, ...ADDRESSES]) {
      assert.ok(!shown.text.includes(text) && !shown.labels.some((label) => label.includes(text)), `${id}: no address or title on #160 data: ${text}`);
    }
  }
  for (const [id, shown] of Object.entries(v1)) {
    assert.doesNotMatch(shown.html, /undefined|NaN|null/, id);
    for (const title of TITLES) {
      assert.ok(!shown.text.includes(title), `${id}: the card never shows a title`);
    }
  }
});

test('render: the map summary, legend and pins for both shapes, with group glyphs and names, labels, the grouping radius and no encampment', async () => {
  const { shownText, labels, letters, glyphs } = await import('./renderApp.mjs');
  const { PIN_MARKS } = await appModule('mapPlace.ts');
  const glyphOf = Object.fromEntries(PIN_MARKS.map((mark) => [mark.name, mark.glyph]));
  const map = async (data) => {
    const html = await rendered('app/(tabs)/map.tsx', 'default', {}, data);
    const markers = [...html.matchAll(/<div data-label="([^"]*)" data-role="button" data-marker="true" data-lat="([^"]*)" data-lng="([^"]*)" data-title="[^"]*">(.*?)(?=<div data-label="[^"]*" data-role="button" data-marker="true"|$)/g)].map(([, label, lat, lng, inner]) => ({ label: labels(`<div data-label="${label}">`)[0], lat: Number(lat), lng: Number(lng), letters: letters(inner), glyphs: glyphs(inner) }));
    return { html, text: shownText(html), labels: labels(html), markers };
  };
  const v1 = await map(V1.clusters);
  assert.match(v1.text, /^San Francisco List 7 reports in 4 places Hide key Streets and sidewalks 3 Traffic and parking 1 Water and sewer 0 Cleanliness 2 Other 1 Number on a pin = reports within 75 m\. A ring groups nearby places; tap it to zoom in\./);
  assert.deepEqual(v1.labels.slice(0, 7), ['Show places as a list', 'Hide key', 'Streets and sidewalks, 3 reports', 'Traffic and parking, 1 report', 'Water and sewer, 0 reports', 'Cleanliness, 2 reports', 'Other, 1 report']);
  assert.deepEqual(glyphs(v1.html.slice(0, v1.html.indexOf('data-marker'))), PIN_MARKS.map((mark) => mark.glyph), 'the legend shows each group glyph beside its name');
  const pub = await map(PUBLIC.clusters);
  assert.match(pub.text, /^San Francisco List 8 reports in 5 places Hide key Streets and sidewalks 3 Traffic and parking 2 Water and sewer 1 Cleanliness 1 Other 1 Number on a pin = reports within 160 m\./);
  for (const [shape, shown, total] of [['v1', v1, 7], ['#160', pub, 8]]) {
    assert.ok(shown.markers.length >= 3, `${shape}: ${shown.markers.length} markers`);
    let reports = 0;
    for (const marker of shown.markers) {
      const pin = marker.label.match(/^(.+), (\d+) reports?, (?:latest )?(?:today|yesterday|\d+ days ago), (?:near .+, )?(Streets and sidewalks|Traffic and parking|Water and sewer|Cleanliness|Other)$/);
      const area = marker.label.match(/^(\d+) reports? in (\d+) places nearby\. Zoom in$/);
      assert.ok(pin || area, `${shape}: ${marker.label}`);
      if (pin) {
        reports += Number(pin[2]);
        assert.deepEqual(marker.glyphs, [glyphOf[pin[3]]], `${shape}: ${marker.label}`);
      } else {
        reports += Number(area[1]);
        assert.deepEqual(marker.glyphs, [], `${shape}: a ring shows its count, not a glyph`);
      }
      assert.deepEqual(marker.letters, [], `${shape}: no agency letter is left (row 7)`);
    }
    assert.equal(reports, total, `${shape}: every report is on a pin or a ring, and the encampment on none`);
    assert.doesNotMatch(shown.html, /Encampment|Healthy Streets|undefined|NaN/, shape);
  }
  for (const text of [...TITLES, ...ADDRESSES]) {
    assert.ok(!pub.text.includes(text) && !pub.labels.some((label) => label.includes(text)), `no address or title on the #160 map: ${text}`);
  }
});

test('every pin label names the place through mapPlace, and each pin marker sits on its fanned-out spot', () => {
  const code = readFileSync(MAP, 'utf8').replace(/\s+/g, ' ');
  assert.match(code, /const name = mark\.kind === 'pin' \? placeLabel\(mark\.cluster, mark\.cluster\.id === activeId\) : areaLabel\(/, 'one name, with the day, the place and the group, is the label and the title');
  const pin = code.slice(code.indexOf('mark.kind === \'pin\' ? ( <Marker'), code.indexOf('</Marker>'));
  assert.match(pin, / accessibilityLabel=\{name\} title=\{name\} /);
  assert.match(pin, /^mark\.kind === 'pin' \? \( <Marker key=\{mark\.cluster\.id\} coordinate=\{\{ latitude: mark\.lat, longitude: mark\.lng \}\}/, 'the marker sits where groupIntoAreas put it, so the fan-out shows');
  assert.doesNotMatch(code, /latitude: mark\.cluster\.lat|longitude: mark\.cluster\.lng/);
  const list = readFileSync(join(dirname(CLIENT), 'components', 'PlaceList.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(list, /accessibilityLabel=\{placeLabel\(item, false\)\}/, 'the row is named as its pin is');
  assert.match(list, /const mark = pinMarkOf\(item\.latest\); const name = placeName\(item\.latest\); const near = placeNear\(item\.latest\); const where = placeAddress\(item\.latest\) \?\? \(near \? `Near \$\{near\}` : null\); const tail = placeOrGroup\(item\.latest\);/);
  assert.match(list, /const reports = listCountText\(item\.count, placeDemo\(item\.latest\)\); const line = \[reports, placeDay\(item\), tail\]\.filter\(Boolean\)\.join\(', '\);/, 'the row text names the same count, place and group as its label');
  assert.match(list, /\{line \? <Text style=\{type\.small\}>\{line\}<\/Text> : null\}/);
  assert.match(readFileSync(join(dirname(CLIENT), 'mapPlace.ts'), 'utf8'), /export function placeOrGroup\(report: MapReport\) \{\n {2}const group = pinMarkOf\(report\)\.name;\n {2}return \[placeInSF\(report\) \|\| placeNear\(report\) \? null : text\(report\.place\), group === placeName\(report\) \? null : group\]\.filter\(Boolean\)\.join\(', '\);\n\}/, 'every pin and row names its group, and outside SF its place first, unless its name already is the group');
  assert.match(list, /<Text style=\{type\.data\}>\{name\}<\/Text>/);
  assert.doesNotMatch(list, /latest\.(?:display_name|address|agency)\b/, 'a #160 row has none of these, so a screen reader would hear no category');
});

test('the card header keeps its glyph dot on the first line of a wrapping agency name, as the Result card does; list rows stay centred', () => {
  const card = readFileSync(join(dirname(CLIENT), 'components', 'ClusterCard.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(card, /const markTop = Math\.max\(0, \(type\.title\.lineHeight \* Math\.min\(fontScale, MAX_TEXT_SCALE\) - markSize\) \/ 2\);/, 'the title shrinks below 1x while the dot does not, so the margin follows the real font scale, capped where the shared Text caps');
  assert.doesNotMatch(card, /const MAX_TEXT_SCALE|\* 2\b/, 'the cap comes from textScale.ts, not a copy');
  assert.match(card, /<View style=\{styles\.agency\}> <View style=\{\{ marginTop: markTop \}\}> <PinDot mark=\{mark\} diameter=\{markSize\} \/> <\/View> <Text ref=\{focusTarget\} accessibilityRole="header" style=\{\[type\.title, styles\.agencyName\]\}>/);
  assert.match(card, / agency: \{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 \},/);
  const list = readFileSync(join(dirname(CLIENT), 'components', 'PlaceList.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(list, / row: \{ minHeight: 48, flexDirection: 'row', alignItems: 'center',/);
});

test('render below 1x, at 1x and at 2x on a 360 pt phone: the card header dot is top-aligned and centred on the first title line, 2.52 pt, 5 pt then 10 pt down, with its group named under the title', async () => {
  const { readPlaces } = await appModule('mapPlace.ts');
  const { screen, dots } = await import('./renderApp.mjs');
  const header = /<div data-align="flex-start"><div data-mt="([\d.]+)">(<div data-align="center" data-w="\d+" data-bg="[^"]+"><div data-hidden="true"><svg[^>]*><path d="[^"]+"><\/path><\/svg><\/div><\/div>)<\/div><span data-role="header">([^<]*)<\/span><\/div><span>([^<]*)<\/span>/;
  const saved = { ...screen };
  try {
    for (const [fontScale, top, size] of [
      [0.823, 2.522, '18'],
      [1, 5, '18'],
      [2, 10, '36'],
      [3.1, 10, '36'],
    ]) {
      Object.assign(screen, { width: 360, height: 780, fontScale });
      for (const [data, ids] of [
        [V1, ['j57v1pothole', 'j57v1vehicle', 'j57v1light']],
        [PUBLIC, ['k97pubpothole', 'k97pubvehicle', 'k97publight']],
      ]) {
        const shown = [];
        for (const place of readPlaces(data.clusters).filter((p) => ids.includes(p.id))) {
          const html = await rendered('components/ClusterCard.tsx', 'ClusterCard', { cluster: place, reportId: place.id, focusKey: 1, onClose() {} }, undefined);
          const found = html.match(header);
          assert.ok(found, `${place.id} at ${fontScale}x: no top-aligned glyph header`);
          const [margin, dotHtml, title, group] = found.slice(1);
          assert.ok(Math.abs(Number(margin) - top) < 0.01, `${place.id} at ${fontScale}x: the dot sits ${margin} pt down, not ${top}`);
          const [dot] = dots(dotHtml);
          assert.equal(dot.size, Math.round(dot.diameter * 0.6), `${place.id} at ${fontScale}x: the glyph grows with the dot`);
          shown.push([String(dot.diameter), dot.glyph, title, group]);
        }
        assert.deepEqual(shown, [
          [size, 'groupStreets', 'SF Public Works', 'Streets and sidewalks'],
          [size, 'groupTraffic', 'SFMTA', 'Traffic and parking'],
          [size, 'groupOther', 'SF Public Utilities', 'Other'],
        ], `${fontScale}x`);
      }
    }
  } finally {
    Object.assign(screen, saved);
  }
});

async function renderAll(data) {
  const { readPlaces } = await appModule('mapPlace.ts');
  const places = readPlaces(data);
  const list = await rendered('components/PlaceList.tsx', 'PlaceList', { clusters: places, selectedId: null, onSelect() {}, top: 0, bottom: 0 }, data);
  const cards = [];
  for (const place of places) {
    cards.push(await rendered('components/ClusterCard.tsx', 'ClusterCard', { cluster: place, reportId: place.id, focusKey: 1, onClose() {} }, undefined));
  }
  const map = await rendered('app/(tabs)/map.tsx', 'default', {}, data);
  return { places, list, cards, map, all: [list, ...cards, map].join('\n') };
}

test('render: every dot on the legend, pins, list and card wears its work group colour with the glyph in onGroup ink, in light and dark, and no letter is left', async () => {
  const { TOKENS } = await appModule('tokens.ts');
  const { PIN_MARKS } = await appModule('mapPlace.ts');
  const { screen, dots, letters } = await import('./renderApp.mjs');
  const byGlyph = new Map(PIN_MARKS.map((mark) => [mark.glyph, mark]));
  const saved = { ...screen };
  try {
    for (const scheme of ['light', 'dark']) {
      screen.scheme = scheme;
      const t = TOKENS[scheme];
      for (const [shape, data] of SHAPES) {
        const shown = await renderAll(data.clusters);
        const all = [shown.list, ...shown.cards, shown.map];
        const drawn = all.flatMap((html) => dots(html));
        assert.ok(drawn.length >= PIN_MARKS.length + 2 * shown.places.length, `${scheme} ${shape}: legend, list and card dots, ${drawn.length}`);
        for (const dot of drawn) {
          const mark = byGlyph.get(dot.glyph);
          assert.ok(mark, `${scheme} ${shape}: ${dot.glyph} is a work-group glyph`);
          assert.equal(dot.tone, t[mark.tone], `${scheme} ${shape} ${mark.key}: the dot wears the group colour`);
          assert.equal(dot.ink, t.onGroup, `${scheme} ${shape} ${mark.key}: the glyph is drawn in onGroup`);
          assert.equal(dot.size, Math.round(dot.diameter * 0.6), `${scheme} ${shape} ${mark.key}: the glyph grows with the dot`);
        }
        assert.deepEqual(dots(shown.map).slice(0, PIN_MARKS.length).map((dot) => dot.glyph), PIN_MARKS.map((mark) => mark.glyph), `${scheme} ${shape}: the legend lists every group in order`);
        for (const html of all) {
          assert.deepEqual(letters(html), [], `${scheme} ${shape}: no agency letter is left (row 7)`);
        }
      }
    }
  } finally {
    Object.assign(screen, saved);
  }
});

const RAW_LABELS = ['not_a_category', 'encampments', 'Encampment', 'pothole_v2', 'mystery_label', 'another_label'];

function oddRows() {
  const [, , vehicle, light, sewer] = PUBLIC.clusters;
  const v1 = V1.clusters[1];
  return [
    { ...vehicle, id: 'odd1', latest: { ...vehicle.latest, category: 'not_a_category', authority_group: null } },
    { ...light, id: 'odd2', latest: { ...light.latest, category: 'encampments' } },
    { ...sewer, id: 'odd3', latest: { ...sewer.latest, category: ' Encampment ' } },
    {
      ...v1,
      id: 'odd4',
      latest: { ...v1.latest, _id: 'odd4', category: 'pothole_v2', display_name: '', model_label: 'mystery_label', submitted_label: 'another_label', chosen_by: 'resident', agrees_with_classifier: false },
    },
  ];
}

test('render: an unknown category shows a neutral name, never its raw label, in pin labels, list rows, the Issue row or the Claude text', async () => {
  const { shownText, labels } = await import('./renderApp.mjs');
  const shown = await renderAll(oddRows());
  assert.deepEqual(shown.places.map((p) => p.id), ['odd1', 'odd2', 'odd4'], 'an encampment in any case or spacing stays off the map');
  for (const raw of RAW_LABELS) {
    assert.ok(!shown.all.includes(raw), `${raw} reached the screen`);
  }
  assert.deepEqual(labels(shown.list).filter((l) => l.includes('report')), ['Other, 2 reports, latest 2 days ago', 'Other, 1 report, 2 days ago', 'Other, 1 report, 46 days ago'], 'an unknown category wears the Other group, whatever agency was saved, and names it once');
  const odd4 = labels(shown.cards[2]);
  assert.ok(odd4.includes("Issue: Other, Claude's pick"), odd4.join(' | '));
  assert.ok(odd4.includes("Why: The usual agency for this category in SF's own 311 history. Picked by the resident. The model's top guess was Other, 0.41. Claude changed it from Other to Other"), odd4.join(' | '));
  const markers = [...shown.map.matchAll(/<div data-label="([^"]*)" data-role="button" data-marker="true"/g)].map(([, label]) => labels(`<div data-label="${label}">`)[0]);
  assert.ok(markers.length >= 2 && markers.every((l) => /^Other, \d+ reports?, (?:latest )?(?:today|yesterday|\d+ days ago)$|places nearby\. Zoom in$/.test(l)), markers.join(" | "));
});

test('a place whose name is its group name says the group once: in its row, its pin label and its card, in and outside San Francisco', async () => {
  const { shownText, labels } = await import('./renderApp.mjs');
  const { placeOrGroup } = await appModule('mapPlace.ts');
  const vehicle = PUBLIC.clusters[2];
  const odd = (id, latest) => ({ ...vehicle, id, latest: { ...vehicle.latest, category: 'not_a_category', authority_group: null, ...latest } });
  const la = { lat: 34.05, lng: -118.25, jurisdiction: 'la' };
  const rows = [odd('sf', {}), { ...odd('la', { ...la, place: 'Downtown' }), lat: 34.05, lng: -118.25 }, { ...odd('la2', { ...la, place: null }), lat: 34.05, lng: -118.25 }];
  const shown = await renderAll(rows);
  assert.deepEqual(labels(shown.list).filter((l) => l.includes('report')), ['Other, 2 reports, latest 2 days ago', 'Other, 2 reports, latest 2 days ago, Downtown', 'Other, 2 reports, latest 2 days ago']);
  assert.equal(shownText(shown.list), 'Other 2 reports, latest 2 days ago Other 2 reports, latest 2 days ago, Downtown Other 2 reports, latest 2 days ago', 'each row names its group once');
  for (const card of shown.cards.slice(1)) {
    assert.match(shownText(card), /Close Other Why /, 'the card title names the group, so the line under it does not repeat it');
  }
  assert.match(shownText(shown.cards[0]), /Close Other \(incl\. Healthy Streets\) Other Issue /, 'an SF card titled by its agency still names the group under it');
  assert.equal(placeOrGroup({ category: 'graffiti', lat: 34.05, lng: -118.25, jurisdiction: 'la', place: 'Downtown' }), 'Downtown, Cleanliness', 'a named category keeps its group');
});

test('pinMarkOf takes a known authority_group as sent, and any other value falls back to the category, never to Other by default', async () => {
  const { pinMarkOf } = await appModule('mapPlace.ts');
  const at = { lat: 37.78, lng: -122.42 };
  assert.equal(pinMarkOf({ ...at, category: 'graffiti', authority_group: 'traffic' }).key, 'traffic', 'a known group wins over the category');
  for (const odd of ['parks', 'STREETS', 'Streets', ' streets', '', 'constructor', '__proto__', 'toString', 7, true, {}, ['streets'], null, undefined]) {
    assert.equal(pinMarkOf({ ...at, category: 'graffiti', authority_group: odd }).key, 'cleanliness', `${JSON.stringify(odd)}: the category decides`);
    assert.equal(pinMarkOf({ ...at, category: 'pavement_defect', authority_group: odd }).key, 'streets', JSON.stringify(odd));
    assert.equal(pinMarkOf({ ...at, category: 'not_a_category', authority_group: odd }).key, 'other', `${JSON.stringify(odd)}: an unknown category is Other`);
  }
});

test('a wrong-typed agency, name or address never throws on either shape; the group always comes from the category, never the saved agency', async () => {
  const { authorityOf, agencyTitle, agencyUnit } = await appModule('categories.ts');
  const { placeAgency, placeName, placeAddress, pinMarkOf } = await appModule('mapPlace.ts');
  const { labels, letters, glyphs } = await import('./renderApp.mjs');
  for (const odd of [42, {}, [], true]) {
    assert.equal(authorityOf(odd).key, 'OTHER');
    assert.equal(agencyTitle(odd), 'Other (incl. Healthy Streets)');
    assert.equal(agencyUnit(odd), null);
    assert.equal(placeAgency({ category: 'graffiti', lat: 0, lng: 0, agency: odd }), 'PW - Street and Environmental Services');
    assert.equal(placeName({ category: 'graffiti', lat: 0, lng: 0, display_name: odd }), 'Graffiti');
    assert.equal(placeAddress({ category: 'graffiti', lat: 0, lng: 0, address: odd }), null);
  }
  for (const agency of [42, {}]) {
    const v1 = { ...V1.clusters[0], latest: { ...V1.clusters[0].latest, agency, display_name: agency, address: agency } };
    const pub = { ...PUBLIC.clusters[0], latest: { ...PUBLIC.clusters[0].latest, agency } };
    for (const [shape, row] of [['v1', v1], ['#160', pub]]) {
      const shown = await renderAll([row]);
      assert.deepEqual(glyphs(shown.list), ['groupStreets'], `${shape} ${JSON.stringify(agency)}: the glyph comes from the category`);
      assert.deepEqual(letters(shown.all), [], shape);
      assert.match(shown.cards[0], /<span data-role="header">SF Public Works<\/span>/, shape);
      assert.deepEqual(labels(shown.list).filter((l) => l.includes('report')), ['Pothole or street pavement damage, 3 reports, latest today, Streets and sidewalks'], shape);
      assert.doesNotMatch(shown.all, /\[object Object\]|undefined|NaN|>42</, shape);
    }
  }
  const empty = { ...V1.clusters[0].latest, agency: '' };
  assert.equal(pinMarkOf(empty).key, 'streets', 'an empty saved agency changes nothing: the pothole is still Streets and sidewalks');
  assert.deepEqual(pinMarkOf(empty), pinMarkOf({ ...empty, agency: 'MTA - Sign Shop' }), 'any saved agency gives the same mark');
});

test('encampments stay off the map whatever their case or spacing', async () => {
  const { onMap } = await appModule('mapSave.ts');
  for (const label of ['encampment', 'Encampment', ' encampment ', 'ENCAMPMENT\t', '\nEncampment']) {
    assert.equal(onMap(label), false, JSON.stringify(label));
  }
  for (const label of ['graffiti', 'encampments', 'not_a_category', 42, undefined]) {
    assert.equal(onMap(label), true, String(label));
  }
});

test("render: a Los Angeles or San Diego place names its city's 311 service and request type from the pack, with no SF agency or Unit; other places show only category and place; SF is unchanged (row 19)", async () => {
  const { labels, letters, glyphs, shownText } = await import('./renderApp.mjs');
  const { readPlaces } = await appModule('mapPlace.ts');
  const base = PUBLIC.clusters[0];
  const at = (jurisdiction, place, category = base.latest.category) => ({ ...base, id: `in-${jurisdiction}`, latest: { ...base.latest, jurisdiction, place, category } });
  const card = async (row) => rendered('components/ClusterCard.tsx', 'ClusterCard', { cluster: readPlaces([row])[0], reportId: row.id, focusKey: 1, onClose() {} }, undefined);
  for (const [jurisdiction, place, where, why, footer] of [
    ['la', 'Los Angeles', 'Los Angeles, pin', 'Why: MyLA311 lists this as “Street Pavement Issues”.', '+1 counts on this map only. To tell the city, file it with MyLA311.'],
    ['sd', 'San Diego', 'San Diego, pin', 'Why: Get It Done lists this as “Pothole”.', '+1 counts on this map only. To tell the city, file it with Get It Done.'],
    ['ca_generic', null, 'Pin', null, '+1 counts on this map only.'],
    ['outside_ca', null, 'Pin', null, '+1 counts on this map only.'],
  ]) {
    const html = await card(at(jurisdiction, place));
    assert.deepEqual(labels(html), [
      '3 reports within 160 meters, first 3 days ago',
      'Close',
      ...(why ? [why] : []),
      `Location: ${where} rounded to about 100 meters`,
      '+1 this report. Plus one: I see the same issue here',
      'Report it too',
    ], jurisdiction);
    assert.match(html, /<span data-role="header">Pothole or street pavement damage<\/span>/, `${jurisdiction}: the title is the category`);
    assert.deepEqual(glyphs(html), ['groupStreets'], `${jurisdiction}: the dot wears the work group, which holds in every city`);
    assert.deepEqual(letters(html), [], `${jurisdiction}: no agency letter is left (row 7)`);
    assert.match(html, /<span>Streets and sidewalks<\/span>/, `${jurisdiction}: the group is named under the title`);
    assert.doesNotMatch(shownText(html), /\bSF\b|SF's own 311 history|Public Works|SFMTA|SFPUC|Utilities|sf311|Street and Sewer Repair/, jurisdiction);
    assert.ok(!labels(html).some((l) => /^(?:Issue|Unit|Model):/.test(l)), jurisdiction);
    assert.ok(shownText(html).endsWith(footer), `${jurisdiction}: ${footer}`);
    if (why) assert.ok(shownText(html).includes(`Why ${why.slice(5)}`), `${jurisdiction}: the Why row shows what it says`);
  }
  for (const jurisdiction of ['sf', null]) {
    const html = await card(at(jurisdiction, jurisdiction ? 'San Francisco' : null));
    assert.match(html, /<span data-role="header">SF Public Works<\/span>/, String(jurisdiction));
    assert.ok(labels(html).includes('Unit: Street and Sewer Repair'), String(jurisdiction));
    assert.ok(labels(html).includes("Why: The usual agency for this category in SF's own 311 history"), String(jurisdiction));
    assert.match(shownText(html), /To tell the city, file on sf311\.org\./);
  }
  const collapsed = await card(at('sd', 'San Diego', 'garbage_debris'));
  assert.ok(labels(collapsed).includes('Why: Get It Done lists this as “Illegal Dumping”.'), 'an exact "X / X" shows once (coordinator OK)');
  const { serviceWhyText, CITY_SERVICES } = await appModule('cityService.ts');
  for (const [type, shown] of [
    ['Illegal Dumping / Illegal Dumping', '“Illegal Dumping”'],
    ['Illegal Dumping /  Illegal Dumping ', '“Illegal Dumping”'],
    ['Illegal Dumping / illegal dumping', '“Illegal Dumping / illegal dumping”'],
    ['Illegal Dumping / Illegal Dumpings', '“Illegal Dumping / Illegal Dumpings”'],
    ['A / A / A', '“A / A / A”'],
    ['Trash/Recycling Collection / Street Litter Container', '“Trash/Recycling Collection / Street Litter Container”'],
    ['Sidewalk Repair Issue (all details)', '“Sidewalk Repair Issue”'],
    ['ROW Maintenance / SIGN - MAINT *', '“ROW Maintenance / SIGN - MAINT”'],
    ['Illegal Dumping / Illegal Dumping *', '“Illegal Dumping”'],
  ]) {
    assert.equal(serviceWhyText({ ...CITY_SERVICES.sd, requestTypes: { x: [type] } }, 'x'), `Get It Done lists this as ${shown}.`, type);
  }
  for (const [types, shown] of [
    [['Illegal Dumping / Illegal Dumping', 'Graffiti - Public'], '“Illegal Dumping” or “Graffiti - Public”'],
    [['A', 'B', 'C'], '“A”, “B” or “C”'],
  ]) {
    assert.equal(serviceWhyText({ ...CITY_SERVICES.sd, requestTypes: { x: types } }, 'x'), `Get It Done lists this as ${shown}.`, 'the notes go and the collapse applies per type, then each is quoted, before the join (round 9 L-d)');
  }
  const verbatim = await card(at('sd', 'San Diego', 'curb_ramp_defect'));
  assert.ok(labels(verbatim).includes('Why: Get It Done lists this as “Pavement Maintenance / DAMAGED CURB”, “Pavement Maintenance / CONCRETE CURB RAMPS REPAIR ISSUE” or “Sidewalk Repair Issue / Curb Maintenance”.'), "San Diego's slash values read as Get It Done shows them, one pack string per detail, in pack order, the bytes the display split produced (round 9 L-d, row 21)");
  const trees = await card(at('la', 'Los Angeles', 'tree_issue'));
  assert.ok(labels(trees).includes('Why: MyLA311 lists this as “Tree Emergency”, “Tree Obstruction” or “Street Tree Inspection”.'), 'one type of three never reads as the answer');
  for (const [jurisdiction, category, channel] of [
    ['la', 'abandoned_vehicle', 'MyLA311'],
    ['la', 'sewer_vent_cover', 'MyLA311'],
    ['sd', 'illegal_posting', 'Get It Done'],
    ['sd', 'sewer_flooding', 'Get It Done'],
    ['la', 'not_a_category', 'MyLA311'],
  ]) {
    const html = await card(at(jurisdiction, null, category));
    const whys = labels(html).filter((label) => label.startsWith('Why: '));
    assert.deepEqual(whys, [`Why: ${channel} has no matching category for this. Pick the closest one if you file.`], `${jurisdiction} ${category}: no request type in the pack names the 311 service only, never a guess`);
    assert.ok(shownText(html).endsWith(`To tell the city, file it with ${channel}.`), `${jurisdiction} ${category}`);
  }
});

test('the Summary heading names the one city every place shown is in, and California when they span cities or none are shown (gate copy b)', async () => {
  const { placeSetName } = await appModule('mapPlace.ts');
  const { shownText } = await import('./renderApp.mjs');
  const report = (jurisdiction, lat = 37.781, lng = -122.421) => ({ category: 'pavement_defect', lat, lng, jurisdiction });
  assert.equal(placeSetName(V1.clusters.map((cluster) => cluster.latest)), 'San Francisco', 'v1 rows carry no jurisdiction and are San Francisco');
  assert.equal(placeSetName(PUBLIC.clusters.map((cluster) => cluster.latest)), 'San Francisco');
  assert.equal(placeSetName([report('la'), report('la')]), 'Los Angeles');
  assert.equal(placeSetName([report('sd')]), 'San Diego');
  assert.equal(placeSetName([report('sf'), report(null), report(undefined)]), 'San Francisco');
  assert.equal(placeSetName([report('sf'), report('la')]), 'California');
  assert.equal(placeSetName([report('la'), report('ca_generic')]), 'California', 'a place in no enabled city is not counted as one');
  assert.equal(placeSetName([report('outside_ca')]), 'California');
  assert.equal(placeSetName([]), 'California', 'an empty map names no city');
  const at = (jurisdiction) => PUBLIC.clusters.map((cluster) => ({ ...cluster, id: `${jurisdiction}-${cluster.id}`, latest: { ...cluster.latest, jurisdiction } }));
  assert.match(shownText(await rendered('app/(tabs)/map.tsx', 'default', {}, at('la'))), /^Los Angeles List 8 reports in 5 places /);
  assert.match(shownText(await rendered('app/(tabs)/map.tsx', 'default', {}, at('sd'))), /^San Diego List 8 reports in 5 places /);
  assert.match(shownText(await rendered('app/(tabs)/map.tsx', 'default', {}, [...at('la').slice(0, 2), ...at('sd').slice(2)])), /^California List 8 reports in 5 places /);
  const code = readFileSync(join(dirname(SERVER), '..', '..', 'mobile', 'src', 'app', '(tabs)', 'map.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(code, /const heading = placeSetName\(clusters\.map\(\(cluster\) => cluster\.latest\)\);/);
  assert.match(code, /<Text ref=\{header\} accessibilityRole="header" style=\{type\.category\}>\{heading\}<\/Text>/, 'the heading keeps its header role');
});

test('a live map row with no jurisdiction takes its city from its rounded point, and a point in no enabled city is unknown, never SF (interim until row 17)', async () => {
  const { placeCity, placeInSF, placeSetName, readPlaces } = await appModule('mapPlace.ts');
  const { labels, shownText } = await import('./renderApp.mjs');
  const base = V1.clusters[0];
  const at = (lat, lng, extra = {}) => ({ ...base, id: `p-${lat}-${lng}`, lat, lng, latest: { ...base.latest, _id: `p-${lat}-${lng}`, lat, lng, ...extra } });
  const card = async (row) => rendered('components/ClusterCard.tsx', 'ClusterCard', { cluster: readPlaces([row])[0], reportId: row.id, focusKey: 1, onClose() {} }, undefined);
  const cases = [
    ['San Francisco', at(37.781, -122.421), 'sf'],
    ['Los Angeles', at(34.0537, -118.2428), 'la'],
    ['Van Nuys', at(34.1867, -118.4487), 'la'],
    ['San Diego', at(32.7157, -117.1611), 'sd'],
    ['Oakland', at(37.8044, -122.2712), null],
    ['Santa Monica', at(34.0195, -118.4912), null],
    ['open sea', at(0, 0), null],
  ];
  for (const [where, row, city] of cases) {
    const [place] = readPlaces([row]);
    assert.equal(place.latest.jurisdiction, undefined, `${where}: the row carries no jurisdiction`);
    assert.equal(placeCity(place.latest), city, where);
    assert.equal(placeInSF(place.latest), city === 'sf', `${where}: only a point in San Francisco is SF`);
  }
  assert.equal(placeCity({ ...at(37.781, -122.421).latest, jurisdiction: 'la' }), 'la', 'a jurisdiction the row carries wins');
  assert.equal(placeCity({ ...at(37.781, -122.421).latest, jurisdiction: 'ca_generic' }), null, 'a jurisdiction that is not an enabled city is unknown');
  const la = await card(at(34.0537, -118.2428));
  assert.ok(labels(la).includes('Why: MyLA311 lists this as “Street Pavement Issues”.'), 'a Los Angeles row with no jurisdiction names MyLA311');
  assert.doesNotMatch(shownText(la), /SF Public Works|sf311|SF's own 311 history/);
  assert.ok(shownText(la).endsWith('To tell the city, file it with MyLA311.'));
  for (const [lat, lng] of [[37.8044, -122.2712], [0, 0]]) {
    const html = await card(at(lat, lng));
    assert.doesNotMatch(shownText(html), /SF Public Works|sf311|SF's own 311 history|Street and Sewer Repair/, `${lat}, ${lng}: an unknown place gets no SF agency`);
    assert.ok(!labels(html).some((label) => /^(?:Unit|Why):/.test(label)), `${lat}, ${lng}`);
    assert.ok(shownText(html).endsWith('+1 counts on this map only.'), `${lat}, ${lng}`);
  }
  const sf = await card(at(37.781, -122.421));
  assert.match(sf, /<span data-role="header">SF Public Works<\/span>/, 'a San Francisco row reads exactly as before');
  const latest = (row) => readPlaces([row])[0].latest;
  assert.equal(placeSetName([latest(at(34.0537, -118.2428)), latest(at(34.1867, -118.4487))]), 'Los Angeles');
  assert.equal(placeSetName([latest(at(32.7157, -117.1611))]), 'San Diego');
  assert.equal(placeSetName([latest(at(37.781, -122.421)), latest(at(37.8044, -122.2712))]), 'California', 'a row in no enabled city is not counted as San Francisco');
  assert.equal(placeSetName(readPlaces(V1.clusters).map((place) => place.latest)), 'San Francisco', 'the live v1 rows all sit in San Francisco');
});

test('the map opens on the city the phone is in only when location is already allowed and the last known position is in an enabled city, else on San Francisco, and never asks (map opening frame)', async () => {
  const { CITY_REGIONS, LOS_ANGELES, SAN_DIEGO, SAN_FRANCISCO, openingRegion } = await appModule('mapOpening.ts');
  const { PLACE_CITIES, cityAt } = await appModule('place.ts');
  const reader = (status, last) => {
    const calls = [];
    return {
      calls,
      getForegroundPermissionsAsync: async () => (calls.push('permission'), { status }),
      getLastKnownPositionAsync: async () => (calls.push('last'), last),
      requestForegroundPermissionsAsync: async () => (calls.push('request'), { status: 'granted' }),
    };
  };
  const fixAt = (latitude, longitude) => ({ coords: { latitude, longitude } });
  const la = reader('granted', fixAt(34.0537, -118.2428));
  assert.deepEqual(await openingRegion(la), LOS_ANGELES, 'a granted permission with a Los Angeles fix opens on Los Angeles');
  assert.deepEqual(await openingRegion(reader('granted', fixAt(32.8328, -117.2713))), SAN_DIEGO);
  assert.deepEqual(await openingRegion(reader('granted', fixAt(37.7614, -122.4313))), SAN_FRANCISCO);
  for (const status of ['denied', 'undetermined']) {
    const asked = reader(status, fixAt(34.0537, -118.2428));
    assert.deepEqual(await openingRegion(asked), SAN_FRANCISCO, `${status} opens on San Francisco`);
    assert.deepEqual(asked.calls, ['permission'], `${status}: it reads the permission and nothing else, and never asks`);
  }
  for (const [name, last] of [['Oakland', fixAt(37.8044, -122.2712)], ['Santa Monica', fixAt(34.0195, -118.4912)], ['Reno', fixAt(39.5296, -119.8138)], ['no last fix', null]]) {
    const outside = reader('granted', last);
    assert.deepEqual(await openingRegion(outside), SAN_FRANCISCO, `${name}: a fix outside every city opens on San Francisco`);
    assert.ok(!outside.calls.includes('request'), name);
  }
  const broken = { getForegroundPermissionsAsync: async () => { throw new Error('no module'); }, getLastKnownPositionAsync: async () => null };
  assert.deepEqual(await openingRegion(broken), SAN_FRANCISCO, 'a failure opens on San Francisco');
  assert.deepEqual(Object.keys(CITY_REGIONS), PLACE_CITIES.map((city) => city.id), 'each enabled city has a region');
  for (const [id, region] of Object.entries(CITY_REGIONS)) {
    assert.equal(cityAt(region.latitude, region.longitude)?.id, id, `${id}: the region is centred in its city`);
    assert.deepEqual([region.latitudeDelta, region.longitudeDelta], [SAN_FRANCISCO.latitudeDelta, SAN_FRANCISCO.longitudeDelta], `${id}: about the same zoom as San Francisco`);
  }
  const map = readFileSync(join(dirname(SERVER), '..', '..', 'mobile', 'src', 'app', '(tabs)', 'map.tsx'), 'utf8');
  assert.doesNotMatch(map, /requestForegroundPermissionsAsync|getCurrentPositionAsync|locateHere/, 'the Map tab never asks for location');
  assert.match(map, /openingRegion\(Location\)/);
});

test('the opening frame moves the camera once, with no animation, only before any touch, and coming back to the tab keeps the last camera (map opening frame)', async () => {
  const { LOS_ANGELES, SAN_DIEGO, SAN_FRANCISCO, openingCamera, saveCamera, savedCamera } = await appModule('mapOpening.ts');
  const camera = () => {
    const moves = [];
    return { moves, ...openingCamera((region) => moves.push(region)) };
  };
  const early = camera();
  early.arrive(LOS_ANGELES);
  assert.deepEqual(early.moves, [], 'an answer before the map is ready waits, so Android cannot drop the move (review round 3)');
  early.ready();
  assert.deepEqual(early.moves, [LOS_ANGELES], 'it moves once the map is ready');
  early.arrive(SAN_DIEGO);
  early.ready();
  assert.deepEqual(early.moves, [LOS_ANGELES], 'it moves once');
  const ready = camera();
  ready.ready();
  ready.arrive(SAN_DIEGO);
  assert.deepEqual(ready.moves, [SAN_DIEGO], 'a ready map moves when the answer lands');
  const touchedFirst = camera();
  touchedFirst.arrive(LOS_ANGELES);
  touchedFirst.touched();
  touchedFirst.ready();
  assert.deepEqual(touchedFirst.moves, [], 'a touch before the map is ready keeps the camera where the person put it');
  const late = camera();
  late.ready();
  late.touched();
  late.arrive(LOS_ANGELES);
  assert.deepEqual(late.moves, [], 'after a touch the camera never moves for the opening frame');
  assert.equal(savedCamera(), null);
  const moved = { ...SAN_FRANCISCO, latitude: 37.78 };
  saveCamera(moved);
  assert.deepEqual(savedCamera(), moved);
  const code = readFileSync(join(dirname(SERVER), '..', '..', 'mobile', 'src', 'app', '(tabs)', 'map.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(code, /const \[startRegion\] = useState<Region>\(\(\) => savedCamera\(\) \?\? SAN_FRANCISCO\);/, 'a remount starts from the last camera of the session');
  assert.match(code, /const opening = useRef\(openingCamera\(\(to\) => map\.current\?\.animateToRegion\(to, 0\)\)\);/, 'the one move has no animation');
  assert.match(code, /useEffect\(\(\) => \{ if \(savedCamera\(\)\) \{ opening\.current\.touched\(\); return; \} let live = true; void openingRegion\(Location\)\.then\(\(to\) => \{ if \(live && to !== SAN_FRANCISCO\) \{ opening\.current\.arrive\(to\); \} \}\); return \(\) => \{ live = false; \}; \}, \[\]\);/);
  assert.match(code, /onTouchStart=\{\(\) => opening\.current\.touched\(\)\}/, 'any touch on the map counts before the answer lands');
  assert.match(code, /initialRegion=\{startRegion\}/);
  assert.match(code, /onMapReady=\{\(\) => opening\.current\.ready\(\)\}/, 'the opening move waits for the map');
  assert.match(code, /function chooseFromList\(cluster: ReportCluster\) \{ open\(cluster\); opening\.current\.touched\(\);/, 'L1: choosing a place from the list moves the camera, so the opening frame must not move it again');
  assert.match(code, /onPress=\{\(\) => \{ opening\.current\.touched\(\); open\(mark\.cluster\); \}\}/, 'L1: activating a pin, by touch or by VoiceOver or TalkBack, counts as a touch');
  assert.match(code, /onPress=\{\(\) => \{ opening\.current\.touched\(\); zoomInto\(mark\.area\); \}\}/, 'L1: so does activating a ring');
  assert.match(code, /onRegionChangeComplete=\{\(next\) => \{ setRegion\(next\); saveCamera\(next\); \}\}/);
});

test("the card's 311 service names and request types are the packs' own, verbatim, so they cannot drift (row 19)", async () => {
  const { CITY_SERVICES } = await appModule('cityService.ts');
  const packs = join(dirname(SERVER), '..', '..', 'contracts', 'jurisdictions');
  assert.deepEqual(Object.keys(CITY_SERVICES).sort(), ['la', 'sd']);
  for (const id of ['la', 'sd']) {
    const pack = JSON.parse(readFileSync(join(packs, `${id}.json`), 'utf8'));
    const service = CITY_SERVICES[id];
    assert.equal(service.channel, pack.channels.web.name, `${id}: the service is the pack's web channel name`);
    const fromPack = Object.fromEntries(Object.entries(pack.types).filter(([, type]) => type.request_type.length > 0).map(([label, type]) => [label, type.request_type]));
    assert.deepEqual(JSON.parse(JSON.stringify(service.requestTypes)), fromPack, `${id}: every request type the pack lists for each label, in pack order, verbatim`);
    assert.equal(service.url, pack.channels.web.url, `${id}: the bundled filing link is the pack's web channel`);
    assert.deepEqual(Object.keys(service).sort(), ['channel', 'requestTypes', 'url'], `${id}: the app bundles no match entries, so nothing can split a pack string (row 21)`);
    if (id === 'sd') {
      for (const [label, type] of Object.entries(pack.types)) {
        assert.equal(type.request_type.length, type.match.length, `sd ${label}: the pack lists one request type per Get It Done match entry, so each pack string is one option as is (row 21)`);
      }
    }
    for (const label of Object.keys(pack.not_handled)) {
      assert.ok(!Object.hasOwn(service.requestTypes, label), `${id}: ${label} has no request type in the pack, so the card names none`);
    }
  }
  const code = readFileSync(join(dirname(SERVER), '..', '..', 'mobile', 'src', 'cityService.ts'), 'utf8');
  assert.doesNotMatch(code, /department|\d{3}-\d{3}/i, 'the app copies no department or phone');
  assert.deepEqual([...code.matchAll(/https?:\/\/[^'\s]+/g)].map(([link]) => link), ['https://myla311.lacity.gov', 'https://www.sandiego.gov/get-it-done'], 'the only links are the two pack web channels');
});

test('render: a v1 row with a minute-level time and an exact point shows its Pacific day and its rounded point', async () => {
  const { readPlaces, placeCount } = await appModule('mapPlace.ts');
  const { labels } = await import('./renderApp.mjs');
  const fresh = {
    ...V1.clusters[1],
    id: 'j57v1fresh',
    lat: 37.77123,
    lng: -122.44671,
    last_reported_at: NOW - 5 * 60_000,
    first_reported_at: NOW - 5 * 60_000,
    latest: { ...V1.clusters[1].latest, _id: 'j57v1fresh', lat: 37.77123, lng: -122.44671, _creationTime: NOW - 5 * 60_000 },
  };
  const [place] = readPlaces([fresh]);
  assert.deepEqual([place.lat, place.lng, place.latest.lat, place.latest.lng], [37.771, -122.447, 37.771, -122.447]);
  assert.deepEqual([place.first_day, place.last_day], ['2026-12-18', '2026-12-18']);
  for (const field of ['first_reported_at', 'last_reported_at']) {
    assert.ok(!Object.hasOwn(place, field), field);
  }
  assert.ok(!Object.hasOwn(place.latest, '_creationTime'));
  const shown = await renderAll([...V1.clusters, fresh]);
  assert.doesNotMatch(shown.all, /\b\d+ (?:min|h|minutes?|hours?) ago\b|just now/, 'no clock time on the map');
  assert.ok(labels(shown.cards.at(-1)).includes('1 report, today'));
  const pins = [...shown.map.matchAll(/data-label="([^"]*)" data-role="button" data-marker="true" data-lat="([^"]*)" data-lng="([^"]*)"/g)].filter(([, label]) => !label.includes('Zoom in'));
  assert.ok(pins.length >= 3);
  for (const [, label, lat, lng] of pins) {
    assert.equal(roundCoord(Number(lat)), Number(lat), `${label}: a v1 pin sits on its rounded point`);
    assert.equal(roundCoord(Number(lng)), Number(lng), label);
  }
  assert.ok(pins.some(([, label, lat, lng]) => label.startsWith('Pothole') && Number(lat) === 37.781 && Number(lng) === -122.421), 'the pothole saved at 37.78116, -122.42067 shows at 37.781, -122.421');
  assert.equal(placeCount({ ...V1.clusters[0], last_reported_at: V1.clusters[0].last_reported_at }, NOW).count, '3 reports within 75\u00A0m', 'grouping on v1 is still 75 m');
});

function sfAgencyWords(authorities) {
  const classes = JSON.parse(readFileSync(join(dirname(SERVER), '..', '..', 'contracts', 'categories.json'), 'utf8')).classes;
  const words = new Set();
  for (const { primary_agency: agency } of classes) {
    words.add(agency);
    const [prefix, unit] = agency.split(' - ');
    words.add(prefix);
    if (unit) {
      words.add(unit);
    }
    const authority = authorities.find((a) => a.key === prefix);
    if (authority) {
      for (const name of [authority.name, authority.code]) {
        words.add(name);
      }
    }
  }
  for (const extra of ['Public Works', 'SFPUC', 'Public Utilities', 'Healthy Streets', "SF's own 311 history", 'sf311']) {
    words.add(extra);
  }
  return [...words];
}

test('render: outside San Francisco no list row, pin label or card says an SF agency, spoken or drawn; every row, pin and card names its work group as in SF', async () => {
  const { AUTHORITIES } = await appModule('categories.ts');
  const { shownText, labels, letters, glyphs, rows } = await import('./renderApp.mjs');
  const words = sfAgencyWords(AUTHORITIES);
  for (const expected of ['Public Works', 'SF Public Works', 'MTA', 'SFMTA', 'Public Utilities', 'SF Public Utilities', 'PUC', 'DPW', 'PW', 'Street and Sewer Repair', 'Healthy Streets Operation Center']) {
    assert.ok(words.includes(expected), `the word list covers ${expected}`);
  }
  const said = (text) => words.filter((word) => new RegExp(`(?:^|[^A-Za-z])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[^A-Za-z]|$)`).test(text));
  const cities = [
    ['la', 'Los Angeles'],
    ['sd', 'San Diego'],
    ['ca_generic', null],
  ];
  const rowsAt = (jurisdiction, place) =>
    PUBLIC.clusters.map((cluster) => ({ ...cluster, id: `${jurisdiction}-${cluster.id}`, latest: { ...cluster.latest, jurisdiction, place } }));
  for (const [jurisdiction, place] of cities) {
    const shown = await renderAll(rowsAt(jurisdiction, place));
    const tail = place ? `, ${place}` : '';
    const rowLabels = rows(shown.list).map((row) => labels(`<div data-label=${row}`)[0]);
    assert.deepEqual(rowLabels, [
      `Pothole or street pavement damage, 3 reports, latest today${tail}, Streets and sidewalks`,
      `Abandoned vehicle, 2 reports, latest 2 days ago${tail}, Traffic and parking`,
      `Sewer problem, leak or flooding, 1 report, today${tail}, Water and sewer`,
      `Graffiti, 1 report, yesterday${tail}, Cleanliness`,
      `Streetlight out or damaged, 1 report, 46 days ago${tail}, Other`,
    ], jurisdiction);
    assert.deepEqual(glyphs(shown.list), ['groupStreets', 'groupTraffic', 'groupWater', 'groupCleanliness', 'groupOther'], `${jurisdiction}: each row wears its work group glyph, as in SF`);
    assert.deepEqual(letters(shown.all), [], `${jurisdiction}: no agency letter is left (row 7)`);
    const pins = labels(shown.map).filter((label) => / reports?(?:,|$)/.test(label) && !/^[^,]+, \d+ reports?$/.test(label) && !label.endsWith('Zoom in'));
    assert.ok(pins.length >= 1, `${jurisdiction}: ${pins.join(' | ')}`);
    const rings = labels(shown.map).filter((label) => label.endsWith('Zoom in'));
    for (const label of pins) {
      assert.match(label, place ? new RegExp(`, \\d+ reports?, (?:latest )?(?:today|yesterday|\\d+ days ago), ${place}, (?:Streets and sidewalks|Traffic and parking|Water and sewer|Cleanliness|Other)$`) : /, \d+ reports?, (?:latest )?(?:today|yesterday|\d+ days ago), (?:Streets and sidewalks|Traffic and parking|Water and sewer|Cleanliness|Other)$/, `${jurisdiction}: the pin says the category, the count, the place and the group`);
    }
    const spokenAndDrawn = [
      ...rowLabels,
      shownText(shown.list),
      ...pins,
      ...rings,
      ...shown.cards.flatMap((card) => [shownText(card), ...labels(card)]),
    ];
    for (const text of spokenAndDrawn) {
      assert.deepEqual(said(text), [], `${jurisdiction}: "${text}"`);
    }
  }
  const sf = await renderAll(rowsAt('sf', 'San Francisco'));
  const sfLabels = rows(sf.list).map((row) => labels(`<div data-label=${row}`)[0]);
  assert.deepEqual(sfLabels, [
    'Pothole or street pavement damage, 3 reports, latest today, Streets and sidewalks',
    'Abandoned vehicle, 2 reports, latest 2 days ago, Traffic and parking',
    'Sewer problem, leak or flooding, 1 report, today, Water and sewer',
    'Graffiti, 1 report, yesterday, Cleanliness',
    'Streetlight out or damaged, 1 report, 46 days ago, Other',
  ], 'SF rows name the same work groups');
  assert.match(shownText(sf.list), /3 reports, latest today, Streets and sidewalks/);
});

test('a v1 row with a broken time never throws: NaN, Infinity or a time past the Date range hides the time and shows the rest', async () => {
  const { readPlaces, placeCount } = await appModule('mapPlace.ts');
  const { labels } = await import('./renderApp.mjs');
  const hidden = { count: '3 reports within 75\u00A0m', time: null, spoken: '3 reports within 75 meters' };
  for (const bad of [NaN, Infinity, -Infinity, 1e20, -1e20, 8.64e15]) {
    const row = { ...V1.clusters[0], first_reported_at: bad, last_reported_at: bad, latest: { ...V1.clusters[0].latest, _creationTime: bad } };
    const [place] = readPlaces([row]);
    assert.equal(place.shape, 'v1', String(bad));
    assert.deepEqual([place.first_day, place.last_day], [undefined, undefined], String(bad));
    assert.deepEqual(placeCount(place, NOW), hidden, String(bad));
    assert.deepEqual(placeCount(row, NOW), hidden, `${bad}: the raw row reads the same`);
    const shown = await renderAll([row]);
    assert.equal(labels(shown.cards[0])[0], '3 reports within 75 meters', String(bad));
    assert.ok(labels(shown.list).includes('Pothole or street pavement damage, 3 reports, near 400 Van Ness Ave, Streets and sidewalks'), String(bad));
    assert.doesNotMatch(shown.all, /NaN|Infinity|undefined|Invalid/, String(bad));
  }
  const firstBroken = { ...V1.clusters[0], first_reported_at: NaN };
  assert.equal(placeCount(readPlaces([firstBroken])[0], NOW).time, 'first today', 'a broken first time falls back to the last one');
});

test('the v1 Location row names only a known location source; anything else leaves just the address, or Not recorded', async () => {
  const { labels } = await import('./renderApp.mjs');
  for (const [source, address, expected] of [
    ['photo', '1 Grant Ave', "Location: From the photo's own GPS, 1 Grant Ave"],
    ['gps', null, "Location: Phone's location when the report was made"],
    ['typed', '1 Grant Ave', 'Location: Address the resident typed, 1 Grant Ave'],
    ['satellite', '400 Van Ness Ave', 'Location: 400 Van Ness Ave'],
    ['constructor', null, 'Location: Not recorded'],
    ['toString', '', 'Location: Not recorded'],
    ['__proto__', '1 Grant Ave', 'Location: 1 Grant Ave'],
    [42, '1 Grant Ave', 'Location: 1 Grant Ave'],
    [null, null, 'Location: Not recorded'],
  ]) {
    const row = { ...V1.clusters[0], latest: { ...V1.clusters[0].latest, location_source: source, address } };
    const shown = await renderAll([row]);
    assert.deepEqual(labels(shown.cards[0]).filter((label) => label.startsWith('Location:')), [expected], String(source));
    assert.doesNotMatch(shown.cards[0], /undefined|function|native code|\[object/, String(source));
  }
});

const markerPoints = (html) => [...html.matchAll(/data-marker="true" data-lat="([^"]*)" data-lng="([^"]*)"/g)].map(([, lat, lng]) => [Number(lat), Number(lng)]);

test('a v1-like row whose last_reported_at is missing, null or a string reads as public, and is still pinned at its rounded point', async () => {
  const { readPlaces, shapeOf } = await appModule('mapPlace.ts');
  const base = V1.clusters[0];
  assert.deepEqual([base.lat, base.lng, base.latest.lat, base.latest.lng], [37.78116, -122.42067, 37.78116, -122.42067], 'the fixture holds an exact point');
  const { last_reported_at: _last, ...missing } = base;
  const exact = { lat: 37.77349, lng: -122.41873 };
  const rows = {
    'missing last_reported_at': [missing, 37.781, -122.421],
    'null last_reported_at': [{ ...base, last_reported_at: null }, 37.781, -122.421],
    'a string last_reported_at': [{ ...base, last_reported_at: '2026-12-18T10:15:00Z' }, 37.781, -122.421],
    'a #160 row at an exact point': [{ ...PUBLIC.clusters[0], ...exact, latest: { ...PUBLIC.clusters[0].latest, ...exact } }, 37.773, -122.419],
  };
  for (const [name, [row, lat, lng]] of Object.entries(rows)) {
    assert.equal(shapeOf(row), 'public', name);
    const [place] = readPlaces([row]);
    assert.deepEqual([place.lat, place.lng, place.latest.lat, place.latest.lng], [lat, lng, lat, lng], `${name}: the place and its report are rounded`);
    const html = await rendered('app/(tabs)/map.tsx', 'default', {}, [row]);
    assert.deepEqual(markerPoints(html), [[lat, lng]], `${name}: the pin is drawn at the rounded point`);
    assert.doesNotMatch(html, /37\.78116|-122\.42067|37\.77349|-122\.41873/, name);
  }
});

test('a #160 row keeps a first, last or latest day only when it is a real calendar day; anything else never reaches the map', async () => {
  const { readPlaces, placeWhen } = await appModule('mapPlace.ts');
  const base = PUBLIC.clusters[0];
  for (const bad of ['2026-02-31', '2026-13-01', '2026-00-10', '2026-12-18T00:00', ' 2026-12-18', '20261218', '', 'today', '9999-99-99', 'x'.repeat(5000), 20261218, null, {}, ['2026-12-18'], true]) {
    const [place] = readPlaces([{ ...base, first_day: bad, last_day: bad, latest: { ...base.latest, day: bad } }]);
    const where = JSON.stringify(bad)?.slice(0, 40);
    assert.equal(place.shape, 'public', where);
    assert.deepEqual([place.first_day, place.last_day, place.latest.day], [undefined, undefined, undefined], where);
    assert.equal(placeWhen(place, NOW), null, `${where}: no time is shown`);
  }
  for (const good of ['2026-12-18', '2024-02-29', '2026-12-01']) {
    const [place] = readPlaces([{ ...base, first_day: good, last_day: good, latest: { ...base.latest, day: good } }]);
    assert.deepEqual([place.first_day, place.last_day, place.latest.day], [good, good, good], good);
  }
  const [mixed] = readPlaces([{ ...base, first_day: '2026-02-30', last_day: '2026-12-18' }]);
  assert.deepEqual([mixed.first_day, mixed.last_day], [undefined, '2026-12-18']);
  assert.equal(placeWhen(mixed, NOW)?.first, placeWhen(mixed, NOW)?.last, 'a broken first day falls back to the last');
});

test('readPlaces keeps only the first readable map row of an id the server sends twice, so no two pins or list rows share a key', async () => {
  const { readPlaces } = await appModule('mapPlace.ts');
  const { rows } = await import('./renderApp.mjs');
  const [a, b] = PUBLIC.clusters;
  const places = readPlaces([a, { ...b, id: a.id }, b, { ...a }, { ...b, latest: { ...b.latest, category: 'pavement_defect' } }]);
  assert.deepEqual(places.map((place) => place.id), [a.id, b.id]);
  assert.deepEqual(places.map((place) => place.latest.category), [a.latest.category, b.latest.category], 'the first row of each id wins');
  const [v1] = V1.clusters;
  assert.deepEqual(readPlaces([v1, { ...v1, count: 9 }]).map((place) => [place.id, place.count]), [[v1.id, v1.count]]);
  const camp = { ...b, id: 'shared', latest: { ...b.latest, category: 'encampment' } };
  const broken = { ...a, id: 'shared', lat: 'x' };
  assert.deepEqual(readPlaces([camp, broken, { ...a, id: 'shared' }]).map((place) => place.latest.category), [a.latest.category], 'a dropped row never hides the readable map row after it');
  const html = await rendered('components/PlaceList.tsx', 'PlaceList', { clusters: readPlaces([a, { ...a }, b]), selectedId: null, onSelect() {}, top: 0, bottom: 0 }, undefined);
  assert.equal(rows(html).length, 2, 'one list row per place');
});

test('readPlaces skips a row it cannot read, so the map never shows its error screen for one bad row', async () => {
  const { readPlaces } = await appModule('mapPlace.ts');
  const { shownText } = await import('./renderApp.mjs');
  const good = V1.clusters[0];
  const { latest: _latest, ...noLatest } = good;
  const bad = {
    null: null,
    undefined,
    'a number': 42,
    'a string': 'row',
    'an array': [],
    'no latest': noLatest,
    'a null latest': { ...good, latest: null },
    'a string latest': { ...good, latest: 'pothole' },
    'no id': { ...good, id: undefined },
    'a number id': { ...good, id: 7 },
    'a NaN lat': { ...good, lat: NaN },
    'an Infinity lng': { ...good, lng: Infinity },
    'a string lat': { ...good, lat: '37.781' },
    'no lng': { ...good, lng: undefined },
    'a bigint lat': { ...good, lat: 37n },
    'a lat past the pole': { ...good, lat: 90.0001 },
    'a lat past the south pole': { ...good, lat: -91 },
    'a lng past the antimeridian': { ...good, lng: 180.5 },
    'a lng past the other side': { ...good, lng: -181 },
  };
  for (const [name, row] of Object.entries(bad)) {
    assert.deepEqual(readPlaces([row]), [], name);
    assert.deepEqual(readPlaces([row, good, row]).map((place) => place.id), [good.id], `${name}: the good row still shows`);
    const html = await rendered('app/(tabs)/map.tsx', 'default', {}, [row, good]);
    assert.match(shownText(html), /^San Francisco List 3 reports in 1 place /, name);
    assert.deepEqual(markerPoints(html), [[37.781, -122.421]], name);
  }
  for (const [lat, lng] of [[90, 180], [-90, -180], [0, 0]]) {
    assert.deepEqual(readPlaces([{ ...good, lat, lng }]).map((place) => [place.lat, place.lng]), [[lat, lng]], `${lat}, ${lng} is a real point`);
  }
});

test('a query result that is not an array shows the map as not available, not as an empty map; undefined still means loading', async () => {
  const { readPlaces } = await appModule('mapPlace.ts');
  const { shownText } = await import('./renderApp.mjs');
  const unavailable = "The live map isn't available This version of Fixline can't show the live map. You can still make a report on the Report tab and file it with the city.";
  for (const result of [null, {}, { clusters: V1.clusters }, 'clusters', 42, true]) {
    const name = JSON.stringify(result);
    assert.equal(readPlaces(result), null, name);
    const html = await rendered('app/(tabs)/map.tsx', 'default', {}, result);
    assert.equal(shownText(html), unavailable, `${name}: a malformed answer is not "no reports here"`);
    assert.deepEqual(markerPoints(html), [], name);
  }
  assert.equal(readPlaces(undefined), undefined);
  assert.equal(shownText(await rendered('app/(tabs)/map.tsx', 'default', {}, undefined)), 'Connecting to the live map…');
  assert.deepEqual(readPlaces([]), []);
  assert.match(shownText(await rendered('app/(tabs)/map.tsx', 'default', {}, [])), /^California List 0 reports in 0 places /, 'an empty list is an empty map');
});

test('a bigint point on the latest report never throws on either shape: the report takes its place\'s rounded point', async () => {
  const { readPlaces } = await appModule('mapPlace.ts');
  const { shownText } = await import('./renderApp.mjs');
  for (const [shape, base] of [['v1', V1.clusters[0]], ['#160', PUBLIC.clusters[0]]]) {
    for (const odd of [{ lat: 37n }, { lng: -122n }, { lat: 37n, lng: -122n }, { lat: 91 }, { lng: '-122.4' }, { lat: NaN, lng: Infinity }]) {
      const row = { ...base, latest: { ...base.latest, ...odd } };
      const [place] = readPlaces([row]);
      assert.deepEqual([place.lat, place.lng, place.latest.lat, place.latest.lng], [37.781, -122.421, 37.781, -122.421], `${shape} ${Object.keys(odd)}`);
      const shown = await renderAll([row]);
      assert.match(shownText(shown.map), /^San Francisco List 3 reports in 1 place /, shape);
      assert.deepEqual(markerPoints(shown.map), [[37.781, -122.421]], shape);
    }
  }
});

test('a v1 count of open city reports nearby shows only when it is a whole number; anything else shows nothing and never throws', async () => {
  const { readPlaces } = await appModule('mapPlace.ts');
  const { shownText } = await import('./renderApp.mjs');
  const base = V1.clusters[0];
  for (const [value, line] of [
    [2, 'Plus 2 open city reports nearby'],
    [1, 'Plus 1 open city report nearby'],
    [0, null],
    [{}, null],
    [[], null],
    [{ count: 2 }, null],
    [NaN, null],
    [Infinity, null],
    [-1, null],
    [1.5, null],
    ['2', null],
    [null, null],
  ]) {
    const name = JSON.stringify(value) ?? String(value);
    const row = { ...base, city_open_nearby: value };
    const [place] = readPlaces([row]);
    assert.equal(place.city_open_nearby, typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined, name);
    const card = shownText((await renderAll([row])).cards[0]);
    if (line) {
      assert.ok(card.includes(line), `${name}: ${card}`);
    } else {
      assert.doesNotMatch(card, /open city report|\[object|NaN|Infinity/, name);
    }
  }
});

test('a count that is not a whole number from 1 to the server list size is unknown: the place shows without it, and nothing says 0, NaN or Infinity', async () => {
  const { MAX_PLACE_REPORTS, readPlaces, reportCount, placeCount } = await appModule('mapPlace.ts');
  const { labels, shownText, glyphs } = await import('./renderApp.mjs');
  assert.match(readFileSync(SERVER, 'utf8'), new RegExp(`^const MAX_LIST = ${MAX_PLACE_REPORTS};$`, 'm'), 'a place never holds more reports than the server lists');
  for (const bad of [0, -0, NaN, Infinity, -Infinity, -1, 1.5, '3', null, undefined, true, {}, 3n, MAX_PLACE_REPORTS + 1, 2 ** 53, 1e21]) {
    assert.equal(reportCount(bad), null, String(bad));
  }
  for (const good of [1, 3, MAX_PLACE_REPORTS]) {
    assert.equal(reportCount(good), good);
  }
  for (const bad of [0, NaN, Infinity, -Infinity, -1, 2.5, '3', null, MAX_PLACE_REPORTS + 1]) {
    for (const [shape, base, tail] of [['v1', V1.clusters[0], 'near 400 Van Ness Ave, Streets and sidewalks'], ['#160', PUBLIC.clusters[0], 'Streets and sidewalks']]) {
      const where = `${shape} ${String(bad)}`;
      const row = { ...base, count: bad };
      const [place] = readPlaces([row]);
      assert.equal(place.count, null, where);
      assert.deepEqual(placeCount(place, NOW), { count: null, time: 'today', spoken: 'today' }, `${where}: the card keeps the time and drops the count`);
      assert.deepEqual(placeCount(row, NOW), placeCount(place, NOW), `${where}: the raw row reads the same`);
      const shown = await renderAll([row]);
      assert.doesNotMatch(shown.all, /NaN|Infinity|undefined|null|-\d+ reports?|\d\.\d+ reports?|\b3 reports?\b|\b501\b/, where);
      assert.doesNotMatch([shownText(shown.list), shownText(shown.cards[0]), ...labels(shown.list), ...labels(shown.cards[0])].join(' | '), /\b0 reports?\b/, `${where}: no place says 0 reports`);
      assert.deepEqual(labels(shown.list).filter((l) => l.startsWith('Pothole')), [`Pothole or street pavement damage, today, ${tail}`], where);
      assert.equal(shownText(shown.list), shape === 'v1' ? 'Pothole or street pavement damage today, Streets and sidewalks 400 Van Ness Ave' : 'Pothole or street pavement damage today, Streets and sidewalks', where);
      assert.equal(labels(shown.cards[0])[0], 'today', `${where}: the card header speaks only the time`);
      assert.ok(labels(shown.map).includes(`Pothole or street pavement damage, today, ${tail}`), `${where}: the pin label leaves the count out`);
      assert.match(shownText(shown.map), /^San Francisco List At least 1 report in 1 place Hide key Streets and sidewalks 1\+ /, `${where}: in the totals a place holds at least one report, and the floor says so`);
      const pin = shown.map.slice(shown.map.indexOf('>', shown.map.indexOf('data-marker="true"')) + 1);
      assert.equal(shownText(pin), '', `${where}: the pin shows no count badge`);
      assert.deepEqual(glyphs(pin), ['groupStreets'], `${where}: the pin shows its group glyph`);
    }
  }
  const { mapLoadedText, sortPlaces } = await appModule('a11yText.ts');
  assert.deepEqual(sortPlaces([{ id: 'a', count: null }, { id: 'b', count: 2 }, { id: 'c', count: 1 }]).map((place) => place.id), ['b', 'a', 'c'], 'an unknown count sorts as one report');
  assert.equal(mapLoadedText([{ count: null }, { count: 2 }]), 'Live map loaded. At least 3 reports at 2 places.');
  const zero = { ...PUBLIC.clusters[0], count: 0 };
  assert.equal(readPlaces([zero])[0].count, null, 'a place with no reports is a broken count');
  assert.deepEqual(placeCount(zero, NOW), { count: null, time: 'today', spoken: 'today' });
  assert.equal(mapLoadedText(readPlaces([zero])), 'Live map loaded. At least 1 report at 1 place.', 'never "No reports yet" over a pin');
});

test('with no places the map hint names no radius, since there is no row to read the grouping from; v1 places keep 75 m and #160 places 160 m', async () => {
  const { mapRadius } = await appModule('mapPlace.ts');
  const { shownText } = await import('./renderApp.mjs');
  assert.equal(mapRadius([]), null);
  for (const data of [[], [V1.clusters.at(-1)]]) {
    const text = shownText(await rendered('app/(tabs)/map.tsx', 'default', {}, data));
    assert.equal(text, 'California List 0 reports in 0 places Hide key Streets and sidewalks 0 Traffic and parking 0 Water and sewer 0 Cleanliness 0 Other 0', 'an empty map, or one holding only an encampment');
  }
  assert.match(shownText(await rendered('app/(tabs)/map.tsx', 'default', {}, V1.clusters)), /Number on a pin = reports within 75 m\. A ring groups nearby places; tap it to zoom in\./);
  assert.match(shownText(await rendered('app/(tabs)/map.tsx', 'default', {}, PUBLIC.clusters)), /Number on a pin = reports within 160 m\. A ring groups nearby places; tap it to zoom in\./);
});

test('a +1 count shows only as a whole number from 0 to a million; anything else is unknown and the card says nothing about it', async () => {
  const { MAX_CONFIRMATIONS, confirmationCount, readPlaces } = await appModule('mapPlace.ts');
  const { shownText } = await import('./renderApp.mjs');
  assert.equal(MAX_CONFIRMATIONS, 1_000_000);
  for (const [shape, base] of [['v1', V1.clusters[0]], ['#160', PUBLIC.clusters[0]]]) {
    for (const [value, line] of [
      [1, '+1 added once on this map'],
      [3, '+1 added 3 times on this map'],
      [MAX_CONFIRMATIONS, `+1 added ${MAX_CONFIRMATIONS} times on this map`],
      [0, null],
      [undefined, null],
      [Infinity, null],
      [1e300, null],
      [2.5, null],
      ['5', null],
      [5n, null],
      [NaN, null],
      [-1, null],
      [{}, null],
      [MAX_CONFIRMATIONS + 1, null],
    ]) {
      const where = `${shape} ${String(value)}`;
      const [place] = readPlaces([{ ...base, confirmations: value }]);
      assert.equal(place.confirmations, confirmationCount(value), where);
      assert.equal(place.confirmations, line ? value : value === 0 ? 0 : null, where);
      const card = shownText((await renderAll([{ ...base, confirmations: value }])).cards[0]);
      if (line) {
        assert.ok(card.includes(line), `${where}: ${card}`);
      } else {
        assert.doesNotMatch(card, /\+1 added|Infinity|NaN|e\+|\[object/, where);
      }
    }
  }
});

test('a v1 confidence shows only from 0 to 1; NaN, Infinity, a negative or a string is never shown', async () => {
  const { labels, shownText } = await import('./renderApp.mjs');
  const [model, resident] = [V1.clusters[0], V1.clusters[1]];
  assert.deepEqual([model.latest.chosen_by, resident.latest.chosen_by], ['model', 'resident']);
  for (const [value, shown] of [[0.97, '0.97'], [0, '0.00'], [1, '1.00'], [NaN, null], [Infinity, null], [-Infinity, null], [-0.2, null], [1.5, null], ['0.9', null], [null, null]]) {
    for (const base of [model, resident]) {
      const where = `${base.latest.chosen_by} ${String(value)}`;
      const card = (await renderAll([{ ...base, latest: { ...base.latest, confidence: value } }])).cards[0];
      const text = [shownText(card), ...labels(card)].join(' | ');
      assert.doesNotMatch(text, /NaN|Infinity|-\d\.\d\d|1\.50|0\.90|confidence null|, null/, where);
      if (shown) {
        assert.ok(text.includes(shown), `${where}: ${text}`);
      }
    }
    const issue = labels((await renderAll([{ ...model, latest: { ...model.latest, confidence: value } }])).cards[0]).find((label) => label.startsWith('Issue:'));
    assert.equal(issue, shown ? `Issue: Pothole or street pavement damage, confidence ${shown}` : 'Issue: Pothole or street pavement damage', String(value));
  }
});

test('every name the server can send for an area passes the app\'s own area check in mapPlace.ts (#306)', () => {
  const place = readFileSync(join(dirname(CLIENT), 'mapPlace.ts'), 'utf8');
  const literal = place.match(/^const AREA_NAME = \/(.+)\/([a-z]*);$/m);
  assert.ok(literal, 'mapPlace.ts declares AREA_NAME as one regex literal');
  const areaName = new RegExp(literal[1], literal[2]);
  const tables = JSON.parse(readFileSync(join(dirname(SERVER), '..', '..', 'serve', 'cities', 'data', 'area_names.json'), 'utf8'));
  assert.deepEqual(Object.keys(tables).sort(), ['la', 'sd', 'sf']);
  const failing = [];
  for (const [city, table] of Object.entries(tables)) {
    assert.ok(Object.keys(table).length > 0, `${city} has names`);
    for (const shown of Object.values(table)) {
      if (!(typeof shown === 'string' && areaName.test(shown))) {
        failing.push(`${city}: ${JSON.stringify(shown)}`);
      }
    }
  }
  assert.deepEqual(failing, [], 'a shown name the app would drop');
});
