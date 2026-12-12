import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const MAP = 'app/(tabs)/map.tsx';
const SCALES = [0.82, 1, Math.fround(1.15), Math.fround(1.3), 1.5, 2, 3.1];
const REPORTS = [2, 9, 10, 40, 99, 100, 999, 1000];
const textScale = (scale) => Math.min(2, Math.max(1, Math.round(scale * 100) / 100));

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
  return new Function('AREA_MIN_LNG_DELTA', `${js}\nreturn groupIntoAreas;`)(0.015);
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
  assert.match(code, /const cellLng = \(region\.longitudeDelta \/ size\.width\) \* cell;/);
  assert.match(code, /const cellLat = \(region\.latitudeDelta \/ size\.height\) \* cell;/);
  assert.match(
    code,
    /groupIntoAreas\(clusters, region, area, activeId, areaCell\(size\.fontScale, GROW_PIN_BOX, clusters\.reduce\(\(most, cluster\) => Math\.max\(most, cluster\.count\), 1\)\)\)/,
    'the cell must know the widest counted pin',
  );
  assert.match(code, /\[clusters, region, area\.width, area\.height, activeId, size\.fontScale\]/);
  assert.doesNotMatch(code, /AREA_CELL_PT/);
  const ring = code.slice(code.indexOf('function AreaMark('), code.indexOf('function PinDot('));
  assert.match(ring, /const geometry = areaGeometry\(reports, fontScale, GROW_PIN_BOX\);/);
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
  assert.match(ring, /<Text style=\{\[styles\.areaText, Platform\.OS === 'ios' && \{ transform: \[\{ translateY: geometry\.inkDrop \}\] \}\]\}>\{reports\}<\/Text>/);
});
