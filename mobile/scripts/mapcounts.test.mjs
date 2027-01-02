import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { appModule, fixture } from './appModules.mjs';
import { labels, renderApp, screen, shownText } from './renderApp.mjs';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const V1 = fixture('mapClusters.v1.json');
const PUBLIC = fixture('mapClusters.public.json');
const NOW = PUBLIC.now;
const PLATFORM = globalThis.__appStubs['react-native'].Platform;

const counted = (rows, counts) => rows.map((cluster) => (cluster.id in counts ? { ...cluster, count: counts[cluster.id] } : cluster));
const NONE = {};
const ONE = { k97pubpothole: null };
const ELSEWHERE = { k97pubvehicle: null };
const ALL = Object.fromEntries(PUBLIC.clusters.map((cluster) => [cluster.id, null]));

async function map(rows, { fontScale = 1, os = 'ios' } = {}) {
  const realNow = Date.now;
  const saved = { ...screen };
  const savedOs = PLATFORM.OS;
  Date.now = () => NOW;
  screen.clusters = rows;
  screen.fontScale = fontScale;
  PLATFORM.OS = os;
  try {
    return await renderApp('app/(tabs)/map.tsx', 'default');
  } finally {
    Date.now = realNow;
    PLATFORM.OS = savedOs;
    Object.assign(screen, saved);
  }
}

const summaryOf = (html) => html.slice(0, html.lastIndexOf('<div', html.indexOf('data-map="true"')));

function rings(html) {
  return [...html.matchAll(/<div data-label="([^"]*)" data-role="button" data-marker="true" data-lat="[^"]*" data-lng="[^"]*"(?: data-title="([^"]*)")?><div data-align="center" data-w="(\d+)"><div data-align="center" data-w="(\d+)"[^>]*><span>([^<]*)<\/span>/g)].map(
    ([, label, title, box, size, text]) => ({
      label: labels(`<div data-label="${label}">`)[0],
      title: title === undefined ? undefined : labels(`<div data-label="${title}">`)[0],
      box: Number(box),
      size: Number(size),
      text,
    }),
  );
}

test('the totals line says "At least N" once any place has an unknown count, with N the floor of count or 1, and is unchanged otherwise', async () => {
  for (const [counts, text] of [
    [NONE, '8 reports in 5 places'],
    [ONE, 'At least 6 reports in 5 places'],
    [ELSEWHERE, 'At least 7 reports in 5 places'],
    [ALL, 'At least 5 reports in 5 places'],
  ]) {
    const summary = summaryOf(await map(counted(PUBLIC.clusters, counts)));
    assert.match(shownText(summary), new RegExp(`^San Francisco List ${text} Hide key `), JSON.stringify(counts));
  }
  const one = summaryOf(await map([{ ...PUBLIC.clusters[3], count: null }]));
  assert.match(shownText(one), /^San Francisco List At least 1 report in 1 place Hide key /, 'plurals follow N');
  const code = flat(source('app/(tabs)/map.tsx'));
  assert.match(code, /<Text style=\{\[styles\.totals, !stacked && styles\.totalsBeside\]\}> \{partial \? <Text style=\{styles\.totalsWord\}>\{AT_LEAST\} <\/Text> : null\} \{reports\}/, '"At least " takes the totalsWord style and the numbers stay bold');
  assert.match(code, /const partial = clusters\.some\(\(cluster\) => cluster\.count === null\);/);
});

test('a legend chip shows "N+" and says "at least N reports" only for a group holding a place with an unknown count; a group of 0 stays 0', async () => {
  for (const [counts, shown, spoken] of [
    [NONE, ['Streets and sidewalks 3', 'Traffic and parking 2', 'Water and sewer 1', 'Cleanliness 1', 'Other 1'], ['Streets and sidewalks, 3 reports', 'Traffic and parking, 2 reports', 'Water and sewer, 1 report', 'Cleanliness, 1 report', 'Other, 1 report']],
    [ONE, ['Streets and sidewalks 1+', 'Traffic and parking 2', 'Water and sewer 1', 'Cleanliness 1', 'Other 1'], ['Streets and sidewalks, at least 1 report', 'Traffic and parking, 2 reports', 'Water and sewer, 1 report', 'Cleanliness, 1 report', 'Other, 1 report']],
    [ELSEWHERE, ['Streets and sidewalks 3', 'Traffic and parking 1+', 'Water and sewer 1', 'Cleanliness 1', 'Other 1'], ['Streets and sidewalks, 3 reports', 'Traffic and parking, at least 1 report', 'Water and sewer, 1 report', 'Cleanliness, 1 report', 'Other, 1 report']],
    [ALL, ['Streets and sidewalks 1+', 'Traffic and parking 1+', 'Water and sewer 1+', 'Cleanliness 1+', 'Other 1+'], ['Streets and sidewalks, at least 1 report', 'Traffic and parking, at least 1 report', 'Water and sewer, at least 1 report', 'Cleanliness, at least 1 report', 'Other, at least 1 report']],
  ]) {
    const summary = summaryOf(await map(counted(PUBLIC.clusters, counts)));
    assert.deepEqual(labels(summary).slice(2), spoken, JSON.stringify(counts));
    const chips = [...summary.matchAll(/data-accessible="true">.*?(<span>[^<]*<span>[^<]*<\/span><\/span>)<\/div>/g)].map(([, text]) => shownText(text));
    assert.deepEqual(chips, shown, JSON.stringify(counts));
  }
  const mixed = [...counted(PUBLIC.clusters, ONE), { ...PUBLIC.clusters[0], id: 'k97pubpothole2', count: 2, lat: 37.79, lng: -122.41 }];
  assert.deepEqual(labels(summaryOf(await map(mixed))).slice(2, 4), ['Streets and sidewalks, at least 3 reports', 'Traffic and parking, 2 reports'], 'a known 2 and an unknown 1 make at least 3; another group keeps its exact count');
  const v1 = summaryOf(await map(counted(V1.clusters, { j57v1pothole: null })));
  assert.deepEqual(labels(v1).slice(2), ['Streets and sidewalks, at least 1 report', 'Traffic and parking, 1 report', 'Water and sewer, 0 reports', 'Cleanliness, 2 reports', 'Other, 1 report']);
  assert.match(shownText(v1), / Water and sewer 0 Cleanliness 2 /, 'a group with no place stays 0, never 0+');
  const code = flat(source('app/(tabs)/map.tsx'));
  assert.match(
    code,
    /accessibilityLabel=\{legendLabel\(mark\.name, counts\.get\(mark\.key\) \?\? 0, unknown\.has\(mark\.key\)\)\} > <PinDot mark=\{mark\} diameter=\{legendDot\} \/> <Text style=\{styles\.legendText\}> \{mark\.name\} <Text style=\{styles\.legendCount\}>\{floorCount\(counts\.get\(mark\.key\) \?\? 0, unknown\.has\(mark\.key\)\)\}<\/Text>/,
    'the "+" takes the legendCount style',
  );
  const styles = code.slice(code.indexOf('StyleSheet.create('));
  assert.doesNotMatch(styles.match(/ legendItem: \{[^}]*\}/)[0], /\b(?:width|minWidth): \d/, 'a chip hugs the text it shows, "+" included');
});

test('the load announcement says "At least N reports" in words once any count is unknown, and is unchanged otherwise', async () => {
  const { mapLoadedText } = await appModule('a11yText.ts');
  const { readPlaces } = await appModule('mapPlace.ts');
  for (const [counts, text] of [
    [NONE, 'Live map loaded. 8 reports at 5 places.'],
    [ONE, 'Live map loaded. At least 6 reports at 5 places.'],
    [ALL, 'Live map loaded. At least 5 reports at 5 places.'],
  ]) {
    assert.equal(mapLoadedText(readPlaces(counted(PUBLIC.clusters, counts))), text, JSON.stringify(counts));
  }
  assert.equal(mapLoadedText(readPlaces([{ ...PUBLIC.clusters[3], count: null }])), 'Live map loaded. At least 1 report at 1 place.');
  assert.equal(mapLoadedText([]), 'Live map loaded. No reports yet.');
  assert.doesNotMatch(mapLoadedText([{ count: null }, { count: 2 }]), /\+/, 'speech never says plus');
});

test('a ring shows "N+" and says "At least N reports in M places nearby" when one of its own places has an unknown count, on its label and its title', async () => {
  for (const [counts, text, label] of [
    [NONE, '4', '4 reports in 2 places nearby. Zoom in'],
    [ONE, '2+', 'At least 2 reports in 2 places nearby. Zoom in'],
    [ELSEWHERE, '4', '4 reports in 2 places nearby. Zoom in'],
    [ALL, '2+', 'At least 2 reports in 2 places nearby. Zoom in'],
  ]) {
    for (const os of ['ios', 'android']) {
      const found = rings(await map(counted(PUBLIC.clusters, counts), { os }));
      const where = `${JSON.stringify(counts)} ${os}`;
      assert.equal(found.length, 1, where);
      assert.equal(found[0].text, text, `${where}: partial applies per area`);
      assert.equal(found[0].label, label, where);
      assert.equal(found[0].title, label, `${where}: the title says the same words`);
      assert.doesNotMatch(found[0].label, /\+/);
    }
  }
  const { areaLabel } = await appModule('a11yText.ts');
  assert.equal(areaLabel(12, 5, true), 'At least 12 reports in 5 places nearby. Zoom in');
  assert.equal(areaLabel(3, 3, true), 'At least 3 reports in 3 places nearby. Zoom in');
  assert.equal(areaLabel(12, 5), '12 reports in 5 places nearby. Zoom in');
});

test('at MAX_TEXT_SCALE 2 the ring is sized for the text it shows, "+" included, up to the widest floor a full server list can give', async () => {
  const { MAX_TEXT_SCALE, areaGeometry } = await appModule('textScale.ts');
  const { MAX_PLACE_REPORTS } = await appModule('mapPlace.ts');
  assert.equal(MAX_TEXT_SCALE, 2);
  const pair = (a, b, extra = []) => [{ ...PUBLIC.clusters[0], count: a }, { ...PUBLIC.clusters[1], count: b }, ...extra];
  for (const [rows, text] of [
    [pair(MAX_PLACE_REPORTS - 1, null), `${MAX_PLACE_REPORTS}+`],
    [pair(null, null), '2+'],
    [pair(MAX_PLACE_REPORTS, MAX_PLACE_REPORTS, [{ ...PUBLIC.clusters[0], id: 'third', count: null }]), `${2 * MAX_PLACE_REPORTS + 1}+`],
    [pair(MAX_PLACE_REPORTS, MAX_PLACE_REPORTS - 1), `${2 * MAX_PLACE_REPORTS - 1}`],
  ]) {
    for (const os of ['ios', 'android']) {
      const [ring] = rings(await map(rows, { fontScale: MAX_TEXT_SCALE, os }));
      assert.equal(ring?.text, text, `${text} ${os}`);
      const ink = Math.hypot(text.length * 0.68 * 15 * MAX_TEXT_SCALE, 0.741 * 15 * MAX_TEXT_SCALE);
      assert.ok(ring.size >= ink + 3 + 2, `${text} ${os}: ring ${ring.size} holds its ${text.length} characters, ${ink.toFixed(1)} plus border`);
    }
  }
  for (const scale of [1, 1.5, 2, 3.1]) {
    for (const reports of [2, 9, 99, 500, 1001]) {
      const s = Math.min(2, Math.max(1, scale));
      const ink = Math.hypot((String(reports).length + 1) * 0.68 * 15 * s, 0.741 * 15 * s);
      for (const grow of [true, false]) {
        assert.ok(areaGeometry(reports, scale, grow, true).size >= ink + 5, `${reports}+ at ${scale}`);
        assert.ok(areaGeometry(reports, scale, grow, true).size >= areaGeometry(reports, scale, grow).size, `${reports}+ at ${scale} is never smaller than ${reports}`);
      }
      assert.ok(areaGeometry(reports, scale, true, true).box >= areaGeometry(reports, scale, true, true).size, 'Android grows the box with the ring');
    }
  }
});

test('a single pin with an unknown count keeps no badge, and its label leaves the count out', async () => {
  const html = await map([{ ...PUBLIC.clusters[3], count: null }]);
  const pin = html.slice(html.indexOf('data-marker="true"'));
  assert.equal(shownText(pin.slice(pin.indexOf('>') + 1)), '', 'no count badge');
  assert.ok(labels(html).some((label) => /^[^,]+, 46 days ago, Other$/.test(label)), labels(html).join(' | '));
});

const demoed = (rows, ids) => rows.map((cluster) => (ids.includes(cluster.id) ? { ...cluster, latest: { ...cluster.latest, demo: true } } : cluster));
const EVERY = PUBLIC.clusters.map((cluster) => cluster.id);

test('the totals line and the load announcement say "demo reports" when every place is a demo and "N of them demo" when some are, with "at least" as today, and read as today with none', async () => {
  const { mapLoadedText } = await appModule('a11yText.ts');
  const { readPlaces } = await appModule('mapPlace.ts');
  for (const [demos, counts, seen, spoken] of [
    [[], NONE, '8 reports in 5 places', 'Live map loaded. 8 reports at 5 places.'],
    [['k97pubpothole'], NONE, '8 reports in 5 places, 3 of them demo', 'Live map loaded. 8 reports at 5 places, 3 of them demo.'],
    [EVERY, NONE, '8 demo reports in 5 places', 'Live map loaded. 8 demo reports at 5 places.'],
    [[], ONE, 'At least 6 reports in 5 places', 'Live map loaded. At least 6 reports at 5 places.'],
    [['k97pubpothole'], ONE, 'At least 6 reports in 5 places, at least 1 of them demo', 'Live map loaded. At least 6 reports at 5 places, at least 1 of them demo.'],
    [['k97pubpothole'], ELSEWHERE, 'At least 7 reports in 5 places, 3 of them demo', 'Live map loaded. At least 7 reports at 5 places, 3 of them demo.'],
    [EVERY, ONE, 'At least 6 demo reports in 5 places', 'Live map loaded. At least 6 demo reports at 5 places.'],
  ]) {
    const rows = demoed(counted(PUBLIC.clusters, counts), demos);
    const where = JSON.stringify([demos, counts]);
    assert.ok(shownText(summaryOf(await map(rows))).startsWith(`San Francisco List ${seen} Hide key `), where);
    assert.equal(mapLoadedText(readPlaces(rows)), spoken, where);
  }
  const seven = demoed(counted(PUBLIC.clusters, { k97pubpothole: 2 }), EVERY);
  assert.ok(shownText(summaryOf(await map(seven))).startsWith('San Francisco List 7 demo reports in 5 places Hide key '));
  assert.equal(mapLoadedText(readPlaces(seven)), 'Live map loaded. 7 demo reports at 5 places.');
  const nine = [...seven, { ...PUBLIC.clusters[3], id: 'k97publight2', count: 2, lat: 37.79, lng: -122.39 }];
  assert.ok(shownText(summaryOf(await map(nine))).startsWith('San Francisco List 9 reports in 6 places, 7 of them demo Hide key '));
  assert.equal(mapLoadedText(readPlaces(nine)), 'Live map loaded. 9 reports at 6 places, 7 of them demo.');
});

test('the map key opens with the demo sentence only while a demo is on the map, and its counts per kind of work stay as they are', async () => {
  const { demoKeyText } = await appModule('a11yText.ts');
  assert.equal(demoKeyText(), 'Demo reports are made up to show how the map works.');
  const plain = summaryOf(await map(PUBLIC.clusters));
  for (const [demos, shown] of [[[], false], [['k97publight'], true], [EVERY, true]]) {
    const summary = summaryOf(await map(demoed(PUBLIC.clusters, demos)));
    const key = shownText(summary).split(' Hide key ')[1];
    assert.equal(key.startsWith(`${demoKeyText()} Streets and sidewalks 3 `), shown, JSON.stringify(demos));
    assert.equal(key.startsWith('Streets and sidewalks 3 '), !shown, JSON.stringify(demos));
    assert.deepEqual(labels(summary), labels(plain), 'the legend chips say the same counts');
  }
});

test('a ring holding demos says how many of its reports are demos on its label and title, "demo reports" when all are, and reads as today with none', async () => {
  for (const [demos, counts, text, label] of [
    [[], NONE, '4', '4 reports in 2 places nearby. Zoom in'],
    [['k97pubvehicle'], NONE, '4', '4 reports in 2 places nearby. Zoom in'],
    [['k97pubpothole'], NONE, '4', '4 reports in 2 places nearby, 3 of them demo. Zoom in'],
    [['k97pubgraffiti'], NONE, '4', '4 reports in 2 places nearby, 1 of them demo. Zoom in'],
    [['k97pubpothole', 'k97pubgraffiti'], NONE, '4', '4 demo reports in 2 places nearby. Zoom in'],
    [['k97pubpothole'], ONE, '2+', 'At least 2 reports in 2 places nearby, at least 1 of them demo. Zoom in'],
    [['k97pubgraffiti'], ONE, '2+', 'At least 2 reports in 2 places nearby, 1 of them demo. Zoom in'],
    [EVERY, ONE, '2+', 'At least 2 demo reports in 2 places nearby. Zoom in'],
  ]) {
    for (const os of ['ios', 'android']) {
      const found = rings(await map(demoed(counted(PUBLIC.clusters, counts), demos), { os }));
      const where = `${JSON.stringify([demos, counts])} ${os}`;
      assert.equal(found.length, 1, where);
      assert.equal(found[0].text, text, where);
      assert.equal(found[0].label, label, where);
      assert.equal(found[0].title, label, where);
    }
  }
  const { areaLabel } = await appModule('a11yText.ts');
  assert.equal(areaLabel(7, 5, false, 7), '7 demo reports in 5 places nearby. Zoom in');
  assert.equal(areaLabel(9, 6, false, 7), '9 reports in 6 places nearby, 7 of them demo. Zoom in');
  assert.equal(areaLabel(9, 6, true, 7, true), 'At least 9 reports in 6 places nearby, at least 7 of them demo. Zoom in');
  assert.equal(areaLabel(9, 6, true, 7), 'At least 9 reports in 6 places nearby, 7 of them demo. Zoom in');
  assert.equal(areaLabel(1, 1, false, 1), '1 demo report in 1 place nearby. Zoom in');
});

test("a demo place's pin name and list row say demo reports where the count goes, for one, several and an unknown count; a real place reads as today", async () => {
  const { readPlaces, placeLabel } = await appModule('mapPlace.ts');
  const { listCountText } = await appModule('a11yText.ts');
  const pothole = { ...PUBLIC.clusters[0], latest: { ...PUBLIC.clusters[0].latest, area: 'Mission' } };
  const realNow = Date.now;
  Date.now = () => NOW;
  try {
    for (const [count, demo, pin, row] of [
      [3, true, 'Pothole or street pavement damage, 3 demo reports, near Mission, Streets and sidewalks', '3 demo reports, Streets and sidewalks'],
      [1, true, 'Pothole or street pavement damage, 1 demo report, near Mission, Streets and sidewalks', '1 demo report, Streets and sidewalks'],
      [null, true, 'Pothole or street pavement damage, demo reports, near Mission, Streets and sidewalks', 'demo reports, Streets and sidewalks'],
      [3, false, 'Pothole or street pavement damage, 3 reports, latest today, near Mission, Streets and sidewalks', '3 reports, latest today, Streets and sidewalks'],
      [1, false, 'Pothole or street pavement damage, 1 report, today, near Mission, Streets and sidewalks', '1 report, today, Streets and sidewalks'],
      [null, false, 'Pothole or street pavement damage, today, near Mission, Streets and sidewalks', 'today, Streets and sidewalks'],
    ]) {
      const raw = demoed([{ ...pothole, count }], demo ? [pothole.id] : []);
      const [place] = readPlaces(raw);
      const where = JSON.stringify([count, demo]);
      assert.equal(placeLabel(place, false, NOW), pin, where);
      assert.ok(labels(await map(raw)).includes(pin), `${where}: the pin on the map carries the name`);
      const list = await renderApp('components/PlaceList.tsx', 'PlaceList', { clusters: [place], selectedId: null, onSelect() {}, top: 0, bottom: 0 });
      assert.equal(shownText(list), `Pothole or street pavement damage ${row} Near Mission`, where);
      assert.deepEqual(labels(list).filter((label) => label.startsWith('Pothole')), [pin], `${where}: the row is named as its pin is`);
      assert.equal(/demo/i.test(list), demo, where);
    }
    const [demoPlace] = readPlaces(demoed([pothole], [pothole.id]));
    assert.equal(placeLabel(demoPlace, false, NOW + 3 * 86_400_000), 'Pothole or street pavement damage, 3 demo reports, near Mission, Streets and sidewalks', 'a demo report stays for good, so its age is left out (#343)');
    const [realPlace] = readPlaces([pothole]);
    assert.equal(placeLabel(realPlace, false, NOW + 3 * 86_400_000), 'Pothole or street pavement damage, 3 reports, latest 3 days ago, near Mission, Streets and sidewalks', 'a real one keeps its age');
  } finally {
    Date.now = realNow;
  }
  assert.deepEqual([listCountText(1, true), listCountText(4, true), listCountText(null, true)], ['1 demo report', '4 demo reports', 'demo reports']);
  assert.deepEqual([listCountText(1, false), listCountText(4, false), listCountText(null, false)], ['1 report', '4 reports', null]);
});
