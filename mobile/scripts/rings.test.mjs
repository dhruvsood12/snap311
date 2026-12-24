import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { roundCoord } from '../src/clusterMatch.ts';
import { reportTally } from '../src/a11yText.ts';
import * as layout from '../src/mapLayout.ts';
import { appModule } from './appModules.mjs';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const MAP = 'app/(tabs)/map.tsx';
const SCALES = [0.82, 1, Math.fround(1.15), Math.fround(1.3), 1.5, 2, 3.1];
const REPORTS = [2, 9, 10, 40, 99, 100, 999, 1000];
const textScale = (scale) => Math.min(2, Math.max(1, Math.round(scale * 100) / 100));
const RAD = Math.PI / 180;
const POLE = 85.0511287798;
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (Math.min(POLE, Math.max(-POLE, lat)) * RAD) / 2)) / RAD;
const mercLat = (y) => (2 * Math.atan(Math.exp(y * RAD)) - Math.PI / 2) / RAD;
const perY = (region, size) => (mercY(region.latitude + region.latitudeDelta / 2) - mercY(region.latitude - region.latitudeDelta / 2)) / size.height;
const screenOf = (region, size) => {
  const y = perY(region, size);
  const x = region.longitudeDelta / size.width;
  return (m) => ({ x: m.lng / x, y: mercY(m.lat) / y });
};
const wrapped = (degrees) => ((((degrees + 180) % 360) + 360) % 360) - 180;
const gap = (region, size) => (a, b) => Math.hypot(wrapped(a.lng - b.lng) / (region.longitudeDelta / size.width), (mercY(a.lat) - mercY(b.lat)) / perY(region, size));

test('an area ring keeps its size at default text, and grows to hold its count at large text', async () => {
  const { areaGeometry } = await import('../src/textScale.ts');
  for (const reports of [2, 10, 40, 100]) {
    assert.equal(areaGeometry(reports, 1).size, Math.round(26 + Math.min(18, reports * 0.45)), `${reports} at 1x is unchanged`);
  }
  for (const scale of SCALES) {
    const s = textScale(scale);
    for (const reports of REPORTS) {
      for (const grow of [true, false]) {
        const { size } = areaGeometry(reports, scale, grow);
        const ink = Math.hypot(String(reports).length * 0.68 * 15 * s, 0.741 * 15 * s);
        assert.ok(size >= ink + 3 + 2, `${reports} at ${scale}: ring ${size} vs digits ${ink.toFixed(1)} plus border`);
      }
    }
  }
});

test('on Android the ring box grows to hold the ring, which the marker bitmap would clip; iOS keeps 48', async () => {
  const { areaGeometry } = await import('../src/textScale.ts');
  for (const scale of SCALES) {
    for (const reports of REPORTS) {
      const android = areaGeometry(reports, scale);
      assert.ok(android.box >= 48 && android.size <= android.box, `${reports} at ${scale}: ${android.size} in ${android.box}`);
      assert.equal(areaGeometry(reports, scale, false).box, 48);
    }
  }
  assert.equal(areaGeometry(999, 2).box, areaGeometry(999, 2).size);
  assert.equal(areaGeometry(12, 1).box, 48);
});

test('the grouping cell grows with an Android pin box, keeping the 1x ratio of box to cell at large text', async () => {
  const { areaCell, pinGeometry } = await import('../src/textScale.ts');
  assert.equal(areaCell(1), 56);
  assert.equal(areaCell(2), 112);
  assert.equal(areaCell(3.1), 112);
  assert.equal(areaCell(2, false), 56, 'iOS boxes stay 48, so its cell stays 56');
  for (const scale of SCALES) {
    assert.ok(areaCell(scale) >= pinGeometry(9, scale).box, `cell ${areaCell(scale)} covers a 1-digit counted box at ${scale}`);
  }
});

test('on Android the grouping cell covers the widest counted pin on the map, so a two-digit box never outgrows it', async () => {
  const { areaCell, pinGeometry } = await import('../src/textScale.ts');
  assert.equal(pinGeometry(12, 1).box, 68, 'SF Pro digits make a two-digit box 68 at 1x');
  assert.equal(areaCell(1, true, 12), 68);
  assert.equal(areaCell(1, true, 1), 56, 'with no counts above 9 the cell stays 56');
  assert.equal(areaCell(1, false, 500), 56, 'iOS boxes stay 48, so its cell stays 56 whatever the counts');
  for (const scale of SCALES) {
    for (const most of [1, 9, 12, 100, 1000]) {
      assert.ok(areaCell(scale, true, most) >= pinGeometry(most, scale).box, `cell covers a ${most} box at ${scale}`);
    }
  }
});

function grouping() {
  const file = ts.createSourceFile('map.tsx', source(MAP), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node) => (ts.isFunctionDeclaration(node) && node.name?.text === 'groupIntoAreas' ? node : ts.forEachChild(node, find));
  const fn = find(file);
  assert.ok(fn, 'no groupIntoAreas');
  const js = ts.transpile(fn.getText(file), { target: ts.ScriptTarget.ES2022 });
  return new Function('AREA_MIN_LNG_DELTA', 'roundCoord', 'mercatorY', 'mercatorLatitude', 'wrapLongitude', 'screenDegrees', 'MERCATOR_EDGE', 'reportTally', `${js}\nreturn groupIntoAreas;`)(
    0.015,
    roundCoord,
    layout.mercatorY,
    layout.mercatorLatitude,
    layout.wrapLongitude,
    layout.screenDegrees,
    layout.MERCATOR_EDGE,
    reportTally,
  );
}

test('two counted pins 80 pt apart in one 112 pt cell stay separate at default text and group into one ring at 2x on Android', () => {
  const group = grouping();
  const size = { width: 400, height: 800 };
  const region = { latitude: 37.77, longitude: -122.44, latitudeDelta: 0.16, longitudeDelta: 0.08 };
  const perPt = region.longitudeDelta / size.width;
  const cellLng = perPt * 112;
  const cellLat = (region.latitudeDelta / size.height) * 112;
  const start = Math.floor(-122.48 / cellLng) * cellLng;
  const a = { id: 'a', lat: (Math.floor(37.77 / cellLat) + 0.5) * cellLat, lng: start + perPt * 10, count: 3 };
  const b = { ...a, id: 'b', lng: a.lng + perPt * 80 };
  const kinds = (pins, cell) => group(pins, region, size, null, cell).map((m) => m.kind).sort().join(',');
  assert.equal(kinds([a, b], 56), 'pin,pin');
  assert.equal(kinds([a, b], 112), 'area');
  const c = { ...a, id: 'c', lng: start - perPt * 10 };
  const d = { ...a, id: 'd', lng: start + perPt * 10 };
  assert.equal(kinds([c, d], 112), 'pin,pin', 'pins either side of a cell edge stay apart, as at 1x: the grid keeps the 1x ratio, it does not prevent every overlap');
});

test('#160 places that share a rounded point fan out around it, so no pin hides another; a lone pin keeps its point', () => {
  const group = grouping();
  const size = { width: 400, height: 800 };
  const zoomedIn = { latitude: 37.78, longitude: -122.42, latitudeDelta: 0.02, longitudeDelta: 0.01 };
  const place = (id, category, lat, lng) => ({ id, lat, lng, count: 1, latest: { category, lat, lng } });
  const pins = [place('p1', 'pavement_defect', 37.781, -122.421), place('p2', 'graffiti', 37.781, -122.421), place('p3', 'streetlight', 37.781, -122.421), place('p4', 'graffiti', 37.79, -122.41)];
  for (const cell of [56, 112]) {
    const marks = group(pins, zoomedIn, size, null, cell);
    assert.deepEqual(marks.map((m) => m.kind), ['pin', 'pin', 'pin', 'pin']);
    const at = Object.fromEntries(marks.map((m) => [m.cluster.id, m]));
    assert.deepEqual([at.p4.lat, at.p4.lng], [37.79, -122.41], 'a pin alone keeps its point');
    const shared = ['p1', 'p2', 'p3'].map((id) => at[id]);
    const pt = screenOf(zoomedIn, size);
    for (let i = 0; i < shared.length; i += 1) {
      for (let j = i + 1; j < shared.length; j += 1) {
        const [a, b] = [pt(shared[i]), pt(shared[j])];
        assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= cell - 1e-6, `${shared[i].cluster.id} and ${shared[j].cluster.id} sit a whole cell apart at ${cell}`);
      }
      const centre = pt({ lat: 37.781, lng: -122.421 });
      assert.ok(Math.hypot(pt(shared[i]).x - centre.x, pt(shared[i]).y - centre.y) <= cell, 'and stay within a cell of the point');
      assert.equal(shared[i].cluster, pins[i], 'the pin still opens its own place');
    }
    const order = shared.map((m) => m.cluster.id).sort();
    const turns = shared.map((m) => Math.atan2(pt(m).x - pt({ lng: -122.421 }).x, pt(m).y - pt({ lat: 37.781 }).y));
    assert.deepEqual(order, ['p1', 'p2', 'p3']);
    assert.ok(Math.abs(turns[0]) < 1e-9, 'the first id sits due north, the rest follow round by id');
    const again = group([...pins].reverse(), zoomedIn, size, null, cell);
    const spot = (marks, id) => marks.find((m) => m.cluster.id === id);
    for (const id of ['p1', 'p2', 'p3']) {
      assert.deepEqual([spot(again, id).lat, spot(again, id).lng], [at[id].lat, at[id].lng], `${id} keeps its spot whatever order the server sends`);
    }
    assert.deepEqual([pins[0].lat, pins[0].lng], [37.781, -122.421], 'the places themselves are not moved');
  }
  const zoomedOut = { ...zoomedIn, latitudeDelta: 0.16, longitudeDelta: 0.08 };
  const out = group(pins.slice(0, 3), zoomedOut, size, 'p2', 56);
  assert.deepEqual(out.map((m) => m.kind).sort(), ['area', 'pin'], 'zoomed out, the shared point is a ring with the open pin kept beside it');
  const two = group(pins.slice(0, 2), zoomedOut, size, 'p2', 56);
  assert.deepEqual(two.map((m) => m.kind), ['pin', 'pin']);
  assert.notDeepEqual([two[0].lat, two[0].lng], [two[1].lat, two[1].lng], 'the open pin and the one left beside it still fan out');
});

test('a fanned-out pin sits by its rounded cell and its cluster id only: raw points, categories and other fields never move it', () => {
  const group = grouping();
  const size = { width: 400, height: 800 };
  const region = { latitude: 37.78, longitude: -122.42, latitudeDelta: 0.02, longitudeDelta: 0.01 };
  const place = (id, lat, lng, latest = {}) => ({ id, lat, lng, count: 1, latest: { category: 'graffiti', lat, lng, ...latest } });
  const spots = (pins) => Object.fromEntries(group(pins, region, size, null, 56).map((m) => [m.cluster.id, [m.lat, m.lng]]));
  const rounded = spots([place('a', 37.781, -122.421, { _creationTime: 1 }), place('b', 37.781, -122.421, { _creationTime: 2 })]);
  const raw = spots([place('a', 37.78112, -122.42071, { _creationTime: 1797623700000 }), place('b', 37.78094, -122.42129, { _creationTime: 1797357600000 })]);
  const rawAgain = spots([place('a', 37.78096, -122.42104, { category: 'pavement_defect', address: '1 Main St', confidence: 0.2, _creationTime: 7 }), place('b', 37.7809, -122.4206)]);
  for (const [lat, lng] of [...Object.values(rounded), ...Object.values(raw), ...Object.values(rawAgain)]) {
    assert.ok(Number.isFinite(lat) && Number.isFinite(lng), 'every spot is a real point');
  }
  assert.deepEqual(raw, rounded, 'two rows in the same rounded cell with the same ids land on the same spots, whatever their raw points');
  assert.deepEqual(rawAgain, rounded, 'and whatever their other fields');
  assert.notDeepEqual(rounded.a, rounded.b);
  const swapped = spots([place('b', 37.781, -122.421), place('a', 37.781, -122.421)]);
  assert.deepEqual(swapped, rounded, 'the server order does not move them');
  const renamed = spots([place('c', 37.781, -122.421), place('b', 37.781, -122.421)]);
  assert.deepEqual(renamed.b, rounded.a, 'the spot follows the id order: b now sorts first');
  for (const [lat, lng] of Object.values(raw)) {
    assert.ok(Math.abs(lat - 37.781) < 0.001 && Math.abs(lng - -122.421) < 0.001, 'each spot is within a cell of the rounded point');
  }
  const code = flat(source(MAP));
  const fan = code.slice(code.indexOf('const spots = new Map'), code.indexOf('return marks; }'));
  assert.doesNotMatch(fan.replace(/roundCoord\(mark\.cluster\.(?:lat|lng)\)/g, ''), /\.cluster\.(?:lat|lng|latest)\b|\.category|_creationTime|\+= /, 'only the rounded cell and the cluster id place a fanned-out pin');
});

test('the ring geometry rests on the ring text style and border it was measured for', () => {
  const code = flat(source(MAP));
  const styles = code.slice(code.indexOf('StyleSheet.create('));
  assert.match(styles, / areaText: \{ fontWeight: '600', fontSize: 15, lineHeight: 15, color: colors\.text, fontVariant: figures \},/);
  assert.match(styles, / area: \{ borderWidth: 1\.5,/);
});

test('the ring count has a line height equal to its size, so iOS draws the digit centred in the ring', () => {
  const code = flat(source(MAP));
  const styles = code.slice(code.indexOf('StyleSheet.create('));
  const areaText = styles.match(/ areaText: \{([^}]*)\}/);
  assert.ok(areaText, 'areaText style found');
  const fontSize = Number(areaText[1].match(/fontSize: ([\d.]+)/)?.[1]);
  const lineHeight = Number(areaText[1].match(/lineHeight: ([\d.]+)/)?.[1]);
  assert.equal(lineHeight, fontSize, `lineHeight ${lineHeight} drew the digit 3.3 pt below centre at AX5 on iOS when it was 17`);
});

test('the map passes the scaled cell to the grouping and the scaled geometry to the ring', () => {
  const code = flat(source(MAP));
  assert.match(code, /function groupIntoAreas\( clusters: ReportCluster\[\], region: Region, size: \{ width: number; height: number \}, keep: string \| null, cell: number, \): Mark\[\] \{/);
  assert.match(code, /const \{ perLng, perY \} = screenDegrees\(region, size\);/);
  assert.match(code, /const cellLng = perLng \* cell;/);
  assert.match(code, /const cellY = perY \* cell;/);
  assert.match(code, /const key = `\$\{Math\.floor\(mercatorY\(cluster\.lat\) \/ cellY\)\}:\$\{Math\.floor\(cluster\.lng \/ cellLng\)\}`;/, 'cells are square on the Mercator screen, not in degrees');
  assert.match(
    code,
    /groupIntoAreas\(clusters, region, area, activeId, areaCell\(size\.fontScale, GROW_PIN_BOX, clusters\.reduce\(\(most, cluster\) => Math\.max\(most, cluster\.count \?\? 1\), 1\)\)\)/,
    'the cell must know the widest counted pin',
  );
  assert.match(code, /\[clusters, region, area\.width, area\.height, activeId, size\.fontScale\]/);
  assert.doesNotMatch(code, /AREA_CELL_PT/);
  const ring = code.slice(code.indexOf('function AreaMark('), code.indexOf('function PinDot('));
  assert.match(ring, /const geometry = areaGeometry\(reports, fontScale, GROW_PIN_BOX, partial\);/);
  assert.match(ring, /<View style=\{\[styles\.pinBox, \{ width: geometry\.box, height: geometry\.box \}\]\}>/);
  assert.match(ring, /\{ width: geometry\.size, height: geometry\.size, borderRadius: geometry\.size \/ 2 \}/);
});

test('on iOS the ring count is lowered by the measured rise of SF Pro digits, growing with the text', async () => {
  const { areaGeometry } = await import('../src/textScale.ts');
  assert.equal(areaGeometry(7, 1).inkDrop, 1.34, 'on the Simulator the digit ink sat 1.33 pt above the ring centre at 1x');
  assert.equal(areaGeometry(7, 2).inkDrop, 2.67);
  assert.equal(areaGeometry(7, 3.12).inkDrop, 2.67, 'the shared Text caps at 2, so the drop does too');
  const code = flat(source(MAP));
  const ring = code.slice(code.indexOf('function AreaMark('), code.indexOf('function PinDot('));
  assert.match(ring, /<Text style=\{\[styles\.areaText, Platform\.OS === 'ios' && \{ transform: \[\{ translateY: geometry\.inkDrop \}\] \}\]\}>\{floorCount\(reports, partial\)\}<\/Text>/);
});

const ZOOMED_OUT = { latitude: 37.78, longitude: -122.42, latitudeDelta: 0.16, longitudeDelta: 0.08 };
const SIZE = { width: 400, height: 800 };
const shared = (id, lat = 37.781, lng = -122.421, count = 1) => ({ id, lat, lng, count, latest: { category: 'graffiti', lat, lng } });
const points = (region) => screenOf(region, SIZE);
const northOf = (lat, pts, region = ZOOMED_OUT) => mercLat(mercY(lat) + pts * perY(region, SIZE));
const near = (a, b) => Math.abs(a - b) < 1e-6;

test('zoomed out, the open pin and a ring at its point sit one cell apart: the pin north in the fan\'s first slot, the ring south', () => {
  const group = grouping();
  const pt = points(ZOOMED_OUT);
  const centre = pt({ lat: 37.781, lng: -122.421 });
  for (const cell of [56, 112]) {
    const marks = group(['p1', 'p2', 'p3'].map((id) => shared(id)), ZOOMED_OUT, SIZE, 'p2', cell);
    assert.deepEqual(marks.map((m) => m.kind), ['pin', 'area']);
    const [pin, ring] = marks;
    assert.equal(pin.cluster.id, 'p2');
    const [p, r] = [pt(pin), pt(ring.area)];
    assert.ok(near(Math.hypot(p.x - r.x, p.y - r.y), cell), `${cell}: the centres are one cell apart, not ${Math.hypot(p.x - r.x, p.y - r.y)}`);
    assert.ok(near(p.x, centre.x) && near(r.x, centre.x), `${cell}: one above the other`);
    assert.ok(near(p.y - centre.y, cell / 2), `${cell}: the pin sits half a cell north, clear of the card rising from the bottom`);
    assert.ok(near(centre.y - r.y, cell / 2), `${cell}: the ring sits half a cell south`);
  }
});

test('a ring a quarter or three quarters of a cell from the open pin is pushed apart with it along their bearing, to one cell, about their midpoint', () => {
  const group = grouping();
  const pt = points(ZOOMED_OUT);
  for (const [cell, share] of [[56, 0.25], [112, 0.25], [56, 0.75], [112, 0.75], [56, 0.99]]) {
    const perLng = ZOOMED_OUT.longitudeDelta / SIZE.width;
    const [east, north] = [0.6 * cell * share, 0.8 * cell * share];
    const open = shared('p2', northOf(37.781, north), -122.421 + east * perLng);
    const marks = group([shared('p1'), open, shared('p3')], ZOOMED_OUT, SIZE, 'p2', cell);
    assert.deepEqual(marks.map((m) => m.kind), ['pin', 'area']);
    const [pin, ring] = marks;
    const before = { pin: pt(open), ring: pt({ lat: 37.781, lng: -122.421 }) };
    const [p, r] = [pt(pin), pt(ring.area)];
    const where = `${share} of a ${cell} pt cell`;
    assert.ok(near(Math.hypot(p.x - r.x, p.y - r.y), cell), `${where}: one cell apart`);
    assert.ok(near((p.x - r.x) / cell, 0.6) && near((p.y - r.y) / cell, 0.8), `${where}: along the bearing from the ring to the pin`);
    assert.ok(near((p.x + r.x) / 2, (before.pin.x + before.ring.x) / 2) && near((p.y + r.y) / 2, (before.pin.y + before.ring.y) / 2), `${where}: about their midpoint`);
    const moved = Math.hypot(p.x - before.pin.x, p.y - before.pin.y);
    assert.ok(near(moved, ((1 - share) / 2) * cell) && moved <= cell / 2, `${where}: the pin moves ${moved}, under half a cell`);
  }
});

test('nothing moves with no place open, or when the open pin is a cell or more from every ring', () => {
  const group = grouping();
  const pt = points(ZOOMED_OUT);
  const cell = 56;
  const closed = group(['p1', 'p2', 'p3'].map((id) => shared(id)), ZOOMED_OUT, SIZE, null, cell);
  assert.deepEqual(closed.map((m) => [m.kind, m.area?.lat, m.area?.lng]), [['area', 37.781, -122.421]]);
  for (const [cells, exact] of [[1, false], [1.5, true], [3, true]]) {
    const open = shared('p2', northOf(37.781, cells * cell * (1 + 1e-9)));
    const marks = group([shared('p1'), open, shared('p3')], ZOOMED_OUT, SIZE, 'p2', cell);
    assert.deepEqual(marks.map((m) => m.kind), ['pin', 'area'], `${cells} cells`);
    const [pin, ring] = marks;
    if (exact) {
      assert.deepEqual([pin.lat, pin.lng, ring.area.lat, ring.area.lng], [open.lat, open.lng, 37.781, -122.421], `${cells} cells`);
    } else {
      const [p, q, r] = [pt(pin), pt(open), pt(ring.area)];
      assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 1e-9 && Math.hypot(r.x - pt({ lat: 37.781, lng: -122.421 }).x, r.y - pt({ lat: 37.781, lng: -122.421 }).y) < 1e-9, 'a pin one cell away stays put');
    }
  }
});

test('the moved pin and ring keep their places in the screen reader order and their labels: the pin still selected, the ring unchanged', async () => {
  const group = grouping();
  const { areaLabel, pinLabel } = await import('../src/a11yText.ts');
  const pins = ['p1', 'p2', 'p3'].map((id) => shared(id));
  const label = (m, keep) => (m.kind === 'pin' ? pinLabel('Graffiti', m.cluster.count, null, 'Public Works', m.cluster.id === keep) : areaLabel(m.area.reports, m.area.places));
  const paired = group(pins, ZOOMED_OUT, SIZE, 'p2', 56);
  const apart = group([pins[0], shared('p2', 37.881), pins[2]], ZOOMED_OUT, SIZE, 'p2', 56);
  assert.deepEqual(paired.map((m) => label(m, 'p2')), ['Graffiti, 1 report, Public Works, selected', '2 reports in 2 places nearby. Zoom in']);
  assert.deepEqual(paired.map((m) => label(m, 'p2')), apart.map((m) => label(m, 'p2')), 'the same marks, in the same order, as when they do not touch');
  assert.deepEqual(paired.map((m) => m.area?.id ?? m.cluster.id), apart.map((m) => m.area?.id ?? m.cluster.id));
  assert.deepEqual([pins[1].lat, pins[1].lng], [37.781, -122.421], 'the place itself is not moved');
  const code = flat(source(MAP));
  assert.match(code, /\{marks\.map\(\(mark\) => \{ const name = [^;]+; return mark\.kind === 'pin' \? \( <Marker key=\{mark\.cluster\.id\} coordinate=\{\{ latitude: mark\.lat, longitude: mark\.lng \}\}/);
  assert.match(code, /<Marker key=\{mark\.area\.id\} coordinate=\{\{ latitude: mark\.area\.lat, longitude: mark\.area\.lng \}\} anchor=\{MARKER_CENTER\} onPress=\{\(\) => \{ opening\.current\.touched\(\); zoomInto\(mark\.area\); \}\} accessibilityRole="button" accessibilityLabel=\{name\} title=\{name\}/);
});

test('a ring of places with unknown counts still sits between them, and counts an unknown place as one report', () => {
  const group = grouping();
  for (const counts of [[null, null], [null, 3], [2, null], [2, 2]]) {
    const pins = counts.map((count, i) => shared(`q${i}`, 37.781, -122.421 + i * 0.0001, count));
    const marks = group(pins, ZOOMED_OUT, SIZE, null, 56);
    assert.deepEqual(marks.map((m) => m.kind), ['area'], String(counts));
    const { area } = marks[0];
    assert.equal(area.lat, 37.781, String(counts));
    assert.ok(area.lng >= -122.421 && area.lng <= -122.4209, `${counts}: ${area.lng} lies between the places`);
    assert.equal(area.reports, counts.reduce((total, count) => total + (count ?? 1), 0), String(counts));
    assert.equal(area.places, 2);
  }
  const code = flat(source(MAP));
  assert.match(code, /groupIntoAreas\(clusters, region, area, activeId, areaCell\(size\.fontScale, GROW_PIN_BOX, clusters\.reduce\(\(most, cluster\) => Math\.max\(most, cluster\.count \?\? 1\), 1\)\)\)/, 'an unknown count draws a plain pin, so it widens no cell');
});

function nearCentre(cell) {
  const perLng = ZOOMED_OUT.longitudeDelta / SIZE.width;
  const [cellY, cellLng] = [perY(ZOOMED_OUT, SIZE) * cell, perLng * cell];
  const middle = { y: (Math.floor(mercY(37.781) / cellY) + 0.5) * cellY, lng: (Math.floor(-122.421 / cellLng) + 0.5) * cellLng };
  const centre = { lat: mercLat(middle.y), lng: middle.lng };
  const at = (id, east, north) => shared(id, mercLat(middle.y + north * cellY), middle.lng + east * cellLng);
  return { centre, at };
}

test('with two rings within a cell of the open pin, only the nearer pairs with it; the farther ring does not move, even listed first', () => {
  const group = grouping();
  const pt = points(ZOOMED_OUT);
  const cell = 56;
  const { at } = nearCentre(cell);
  const far = [at('b1', 0, 0.8), at('b2', 0, 0.8)];
  const nearer = [at('a1', 0.4, 0), at('a2', 0.4, 0)];
  const open = at('p2', 0, 0);
  const marks = group([...far, open, ...nearer], ZOOMED_OUT, SIZE, 'p2', cell);
  assert.deepEqual(marks.map((m) => m.kind), ['pin', 'area', 'area'], 'the farther ring comes first in the marks');
  const [pin, farRing, nearRing] = marks;
  assert.deepEqual([farRing.area.lat, farRing.area.lng], [far[0].lat, far[0].lng], 'the farther ring stays at its centroid');
  const [p, r] = [pt(pin), pt(nearRing.area)];
  assert.ok(near(Math.hypot(p.x - r.x, p.y - r.y), cell), 'the nearer ring and the pin sit one cell apart');
  assert.ok(near(p.y, pt(open).y) && p.x < pt(open).x, 'pushed apart east to west, away from the nearer ring');
});

test('known limit: the pin pairs with the nearest ring only, so moving it can bring it closer to a second ring, which stays put', () => {
  const group = grouping();
  const pt = points(ZOOMED_OUT);
  const cell = 56;
  const { at } = nearCentre(cell);
  const west = [at('b1', -0.8, 0), at('b2', -0.8, 0)];
  const east = [at('a1', 0.4, 0), at('a2', 0.4, 0)];
  const open = at('p2', 0, 0);
  const [pin, westRing, eastRing] = group([...west, open, ...east], ZOOMED_OUT, SIZE, 'p2', cell);
  assert.deepEqual([westRing.area.lat, westRing.area.lng], [west[0].lat, west[0].lng], 'the second ring does not move');
  assert.ok(near(Math.hypot(pt(pin).x - pt(eastRing.area).x, pt(pin).y - pt(eastRing.area).y), cell));
  assert.ok(near(pt(pin).x - pt(open).x, -0.3 * cell), 'the pin moves 0.3 cell west, away from the nearer ring');
  assert.ok(near(pt(pin).x - pt(westRing.area).x, 0.5 * cell), 'and ends half a cell from the second ring, closer than the 0.8 cell it started at');
});

test('the pin and ring stay put when the screen size or region gives no finite points per degree', () => {
  const group = grouping();
  const pins = ['p1', 'p2', 'p3'].map((id) => shared(id));
  for (const [size, region] of [
    [{ width: 400, height: 0 }, ZOOMED_OUT],
    [{ width: 0, height: 800 }, ZOOMED_OUT],
    [SIZE, { ...ZOOMED_OUT, latitudeDelta: NaN }],
    [SIZE, { ...ZOOMED_OUT, latitudeDelta: 0 }],
  ]) {
    const marks = group(pins, region, size, 'p2', 56);
    const pin = marks.find((m) => m.kind === 'pin');
    const ring = marks.find((m) => m.kind === 'area');
    const where = `${size.width}x${size.height}, delta ${region.latitudeDelta}`;
    assert.deepEqual([pin.lat, pin.lng], [37.781, -122.421], `${where}: the pin keeps its point`);
    if (ring) {
      assert.deepEqual([ring.area.lat, ring.area.lng], [37.781, -122.421], `${where}: the ring keeps its point`);
    }
  }
});

test('fanned pins, a paired pin and ring, and every other mark stay on the globe near the poles and at 180 degrees', () => {
  const group = grouping();
  const tall = { latitudeDelta: 0.5, longitudeDelta: 0.0149 };
  const onGlobe = (m) => {
    const at = m.kind === 'pin' ? m : m.area;
    return Number.isFinite(at.lat) && Number.isFinite(at.lng) && Math.abs(at.lat) <= 90 && Math.abs(at.lng) <= 180;
  };
  for (const [lat, lng] of [[90, 0], [89.999, 10], [-90, 0], [-89.999, -10], [0, 180], [10, 179.999], [0, -180], [-10, -179.999], [90, 180], [-90, -180]]) {
    const pins = ['f1', 'f2', 'f3', 'f4'].map((id) => shared(id, lat, lng));
    const fanned = group(pins, { latitude: lat, longitude: lng, ...tall }, SIZE, null, 56);
    assert.deepEqual(fanned.map((m) => m.kind), ['pin', 'pin', 'pin', 'pin'], `${lat}, ${lng}`);
    assert.ok(fanned.every(onGlobe), `${lat}, ${lng}: ${fanned.map((m) => `${m.lat},${m.lng}`).join(' ')}`);
    assert.equal(new Set(fanned.map((m) => `${m.lat},${m.lng}`)).size, 4, `${lat}, ${lng}: the four pins still sit apart`);
    assert.ok(fanned.every((m) => Math.abs(m.lat) <= POLE + 1e-9), `${lat}, ${lng}: every fanned pin stays on the Mercator map, which ends at ${POLE} degrees, so each can be tapped: ${fanned.map((m) => m.lat).join(' ')}`);
    const paired = group(pins, { latitude: lat, longitude: lng, ...ZOOMED_OUT, latitude: lat, longitude: lng }, SIZE, 'f2', 56);
    assert.deepEqual(paired.map((m) => m.kind), ['pin', 'area'], `${lat}, ${lng}`);
    assert.ok(paired.every(onGlobe), `${lat}, ${lng}: ${paired.map((m) => (m.kind === 'pin' ? `${m.lat},${m.lng}` : `${m.area.lat},${m.area.lng}`)).join(' ')}`);
  }
  const code = flat(source(MAP));
  assert.match(code, /for \(const mark of marks\) \{ const at = mark\.kind === 'pin' \? mark : mark\.area; at\.lat = Math\.min\(90, Math\.max\(-90, at\.lat\)\); at\.lng = Math\.min\(180, Math\.max\(-180, at\.lng\)\); \} return marks; \}/);
});

function consistent(latitude, latitudeDelta, longitude = -122.42) {
  const span = mercY(latitude + latitudeDelta / 2) - mercY(latitude - latitudeDelta / 2);
  return { latitude, longitude, latitudeDelta, longitudeDelta: Math.min(360, (span * SIZE.width) / SIZE.height) };
}

const WIDE = [
  ['a 20 degree span', consistent(37.78, 20)],
  ['a 60 degree span', consistent(40, 60)],
  ['world zoom', consistent(20, 150, 0)],
  ['world zoom, south', consistent(-30, 120, 0)],
];

test('zoomed far out on the Mercator screen, the open pin and its ring still sit one cell apart, at the top, middle and bottom of the view', () => {
  const group = grouping();
  for (const [name, region] of WIDE) {
    const middle = mercY(region.latitude);
    const half = (mercY(region.latitude + region.latitudeDelta / 2) - mercY(region.latitude - region.latitudeDelta / 2)) / 2;
    for (const [where, share] of [['top', 0.7], ['middle', 0], ['bottom', -0.7]]) {
      const lat = roundCoord(mercLat(middle + share * half));
      const lng = roundCoord(region.longitude + 1);
      for (const cell of [56, 112]) {
        const marks = group(['p1', 'p2', 'p3'].map((id) => shared(id, lat, lng)), region, SIZE, 'p2', cell);
        assert.deepEqual(marks.map((m) => m.kind), ['pin', 'area'], `${name} ${where}`);
        const [pin, ring] = marks;
        const apart = gap(region, SIZE)(pin, ring.area);
        assert.ok(Math.abs(apart - cell) < 1e-6 * cell, `${name}, ${where}, ${cell} pt cell: ${(apart / cell).toFixed(3)} of a cell apart`);
      }
    }
  }
});

test('zoomed far out on the Mercator screen, an open pin and a pin sharing its point fan a whole cell apart, at the top, middle and bottom of the view', () => {
  const group = grouping();
  for (const [name, region] of WIDE) {
    const middle = mercY(region.latitude);
    const half = (mercY(region.latitude + region.latitudeDelta / 2) - mercY(region.latitude - region.latitudeDelta / 2)) / 2;
    for (const [where, share] of [['top', 0.7], ['middle', 0], ['bottom', -0.7]]) {
      const lat = roundCoord(mercLat(middle + share * half));
      const lng = roundCoord(region.longitude + 1);
      const marks = group(['p1', 'p2'].map((id) => shared(id, lat, lng)), region, SIZE, 'p2', 56);
      assert.deepEqual(marks.map((m) => m.kind), ['pin', 'pin'], `${name} ${where}`);
      const apart = gap(region, SIZE)(marks[0], marks[1]);
      assert.ok(Math.abs(apart - 56) < 1e-6 * 56, `${name}, ${where}: ${(apart / 56).toFixed(3)} of a cell apart`);
    }
  }
  const zoomedIn = { latitude: 60, longitude: 10, latitudeDelta: 0.02, longitudeDelta: 0.01 };
  const four = group(['f1', 'f2', 'f3', 'f4'].map((id) => shared(id, 60.001, 10.001)), zoomedIn, SIZE, null, 56);
  const pt = gap(zoomedIn, SIZE);
  for (let i = 0; i < 4; i += 1) {
    assert.ok(pt(four[i], four[(i + 1) % 4]) >= 56 - 1e-6, `at 60 degrees north, fan neighbours ${i} and ${(i + 1) % 4} sit a whole cell apart`);
  }
});

test('a fan at 180 degrees wraps across the antimeridian, centred on its point, instead of sliding west of it', () => {
  const group = grouping();
  for (const lng of [180, -180, 179.999, -179.999]) {
    const region = { latitude: 10, longitude: lng, latitudeDelta: 0.02, longitudeDelta: 0.01 };
    const pins = ['f1', 'f2', 'f3', 'f4'].map((id) => shared(id, 10.001, lng));
    const marks = group(pins, region, SIZE, null, 56);
    assert.deepEqual(marks.map((m) => m.kind), ['pin', 'pin', 'pin', 'pin'], String(lng));
    const at = Object.fromEntries(marks.map((m) => [m.cluster.id, m]));
    for (const mark of marks) {
      assert.ok(mark.lng >= -180 && mark.lng <= 180, `${lng}: ${mark.lng} is on the globe`);
    }
    const perLng = region.longitudeDelta / SIZE.width;
    const east = (id) => wrapped(at[id].lng - lng) / perLng;
    assert.ok(Math.abs(east('f1')) < 1e-6 && Math.abs(east('f3')) < 1e-6, `${lng}: the north and south pins keep the point's longitude`);
    assert.ok(Math.abs(east('f2') - 28 * Math.SQRT2) < 1e-6, `${lng}: the east pin sits east of the point, ${east('f2')} pt`);
    assert.ok(Math.abs(east('f4') + 28 * Math.SQRT2) < 1e-6, `${lng}: the west pin sits west of it, ${east('f4')} pt`);
    const pt = gap(region, SIZE);
    for (let i = 0; i < 4; i += 1) {
      assert.ok(pt(marks[i], marks[(i + 1) % 4]) >= 56 - 1e-6, `${lng}: fan neighbours a whole cell apart across the line`);
    }
  }
  const region = { latitude: 10, longitude: 180, latitudeDelta: 0.5, longitudeDelta: 0.5 };
  const [pin, ring] = group([shared('a1', 10, 179.9995), shared('a2', 10, 179.9995), shared('p', 10, -179.9995)], region, SIZE, 'p', 56);
  assert.equal(pin.kind, 'pin');
  assert.ok(Math.abs(gap(region, SIZE)(pin, ring.area) - 56) < 1e-6, 'an open pin across the line from a ring is pushed one cell from it the short way round');
  const pt = gap(region, SIZE);
  assert.ok(pt(pin, { lat: 10, lng: -179.9995 }) <= 28 + 1e-6 && pt(ring.area, { lat: 10, lng: 179.9995 }) <= 28 + 1e-6, 'and each moves under half a cell, staying by the line instead of jumping to the far side of the globe');
});

test('a ring pushed east across 180 degrees wraps to the far side of the line instead of stopping at 180', () => {
  const group = grouping();
  const region = { latitude: 10, longitude: 180, latitudeDelta: 0.5, longitudeDelta: 0.5 };
  const marks = group([shared('r1', 10, 179.9999), shared('r2', 10, 179.9999), shared('p', 10, 179.9995)], region, SIZE, 'p', 56);
  assert.deepEqual(marks.map((m) => m.kind), ['pin', 'area']);
  const [pin, ring] = marks;
  assert.ok(Math.abs(pin.lng - 179.9647) < 1e-9, `the open pin moves west to ${pin.lng}`);
  assert.ok(Math.abs(ring.area.lng - -179.9653) < 1e-9, `the ring moves east across the line to ${ring.area.lng}, not to 180`);
  assert.ok(Math.abs(gap(region, SIZE)(pin, ring.area) - 56) < 1e-6, 'one cell apart on the screen');
});

test('every region the map moves to keeps its centre inside the poles by half its span, so MapKit never gets a region past them', async () => {
  const fallback = { latitude: 37.7599, longitude: -122.4348, latitudeDelta: 0.13, longitudeDelta: 0.1 };
  for (const latitude of [90, -90, 89.99, -89.99, 1e9, -1e9]) {
    for (const latitudeDelta of [0.001, 0.13, 10, 120, 179.9, 180, 500]) {
      const region = layout.validRegion({ latitude, longitude: 0, latitudeDelta, longitudeDelta: 1 }, fallback);
      assert.ok(region.latitudeDelta > 0 && region.latitudeDelta <= 180, `${latitude} ${latitudeDelta}`);
      assert.ok(Math.abs(region.latitude) + region.latitudeDelta / 2 <= 90 + 1e-9, `${latitude} ${latitudeDelta}: ${region.latitude} +- ${region.latitudeDelta / 2}`);
    }
  }
  assert.deepEqual(layout.validRegion({ latitude: 90, longitude: 0, latitudeDelta: 0.13, longitudeDelta: 0.1 }, fallback).latitude, 90 - 0.065);
  assert.deepEqual(layout.validRegion({ latitude: NaN, longitude: 0, latitudeDelta: 180, longitudeDelta: 0.1 }, fallback).latitude, 0, 'the fallback centre obeys the same bound');
  const file = ts.createSourceFile('map.tsx', source(MAP), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const pick = (name) => {
    const find = (node) => (ts.isFunctionDeclaration(node) && node.name?.text === name ? node : ts.forEachChild(node, find));
    return ts.transpile(find(file).getText(file), { target: ts.ScriptTarget.ES2022 });
  };
  const { readPlaces } = await appModule('mapPlace.ts');
  const hostile = readPlaces([90, -90].map((lat, i) => ({ id: `pole${i}`, lat, lng: 0, count: 2, last_day: '2026-12-18', latest: { category: 'graffiti', lat, lng: 0, day: '2026-12-18' } })));
  assert.equal(hostile.length, 2, 'rows at the poles are readable, so the map must cope with them');
  for (const region of [ZOOMED_OUT, { latitude: 0, longitude: 0, latitudeDelta: 150, longitudeDelta: 360 }]) {
    const moves = [];
    const deps = {
      open() {},
      opening: { current: { touched() {} } },
      map: { current: { animateToRegion: (to) => moves.push(to) } },
      region,
      validRegion: layout.validRegion,
      SAN_FRANCISCO: fallback,
      reduceMotion: false,
      focusBack() {},
      zoomedText: () => '',
    };
    const { chooseFromList, zoomInto } = new Function(...Object.keys(deps), `${pick('chooseFromList')}
${pick('zoomInto')}
return { chooseFromList, zoomInto };`)(...Object.values(deps));
    for (const place of hostile) {
      chooseFromList(place);
      zoomInto({ id: 'area', lat: place.lat, lng: 0, reports: 4, places: 2, partial: false });
    }
    assert.equal(moves.length, 4);
    for (const to of moves) {
      assert.ok(Math.abs(to.latitude) + to.latitudeDelta / 2 <= 90 + 1e-9, `${region.latitudeDelta}: ${to.latitude} +- ${to.latitudeDelta / 2}`);
    }
  }
});


test('every region the map moves to is one MapKit accepts: centre on the globe, spans finite and positive', async () => {
  const { validRegion } = await import('../src/mapLayout.ts');
  const fallback = { latitude: 37.7599, longitude: -122.4348, latitudeDelta: 0.13, longitudeDelta: 0.1 };
  assert.deepEqual(validRegion({ latitude: 37.78, longitude: -122.42, latitudeDelta: 0.04, longitudeDelta: 0.03 }, fallback), { latitude: 37.78, longitude: -122.42, latitudeDelta: 0.04, longitudeDelta: 0.03 }, 'a valid region is unchanged');
  assert.deepEqual(validRegion({ latitude: 90.0051, longitude: 180.0051, latitudeDelta: 200, longitudeDelta: 400 }, fallback), { latitude: 0, longitude: 180, latitudeDelta: 180, longitudeDelta: 360 }, 'a whole-globe span can only sit on the equator');
  assert.deepEqual(validRegion({ latitude: -90.0051, longitude: -180.0051, latitudeDelta: 0.01, longitudeDelta: 0.01 }, fallback), { latitude: -89.995, longitude: -180, latitudeDelta: 0.01, longitudeDelta: 0.01 });
  for (const bad of [NaN, Infinity, -Infinity]) {
    assert.deepEqual(validRegion({ latitude: bad, longitude: bad, latitudeDelta: bad, longitudeDelta: bad }, fallback), fallback, String(bad));
  }
  for (const bad of [0, -0.1]) {
    const { latitudeDelta, longitudeDelta } = validRegion({ latitude: 0, longitude: 0, latitudeDelta: bad, longitudeDelta: bad }, fallback);
    assert.deepEqual([latitudeDelta, longitudeDelta], [0.13, 0.1], String(bad));
  }
  const code = flat(source(MAP));
  const moves = [...code.matchAll(/animateToRegion\( (validRegion\( \{[^}]*\}, SAN_FRANCISCO, \))?/g)];
  assert.equal(moves.length, 2);
  assert.ok(moves.every(([, wrapped]) => wrapped), 'the ring zoom and the list jump both pass through validRegion');
});
