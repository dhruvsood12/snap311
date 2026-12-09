import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { CARD_SHARE, MIN_LIST_PT, mapLayout } from '../src/mapLayout.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const PORTRAIT = { screen: 761, top: 47, fullSummary: 120, summary: 120 };
const LANDSCAPE_LARGE = { screen: 340, top: 0, fullSummary: 220, summary: 220 };

test('the card share and the shortest list are fixed', () => {
  assert.equal(CARD_SHARE, 0.6);
  assert.equal(MIN_LIST_PT, 72);
});

test('with no card open nothing changes, and the map starts below the Summary', () => {
  for (const list of [false, true]) {
    assert.deepEqual(mapLayout({ ...LANDSCAPE_LARGE, cardOpen: false, list }), {
      compact: false,
      below: 0 + 4 + 220 + 8,
      cardMax: null,
      cardTop: null,
      listHidden: false,
    });
  }
});

test('in portrait at default text, an open card changes nothing', () => {
  for (const list of [false, true]) {
    assert.deepEqual(mapLayout({ ...PORTRAIT, cardOpen: true, list }), {
      compact: false,
      below: 47 + 4 + 120 + 8,
      cardMax: null,
      cardTop: null,
      listHidden: false,
    });
  }
});

test('when the full Summary would reach the card, it collapses', () => {
  assert.equal(mapLayout({ ...LANDSCAPE_LARGE, cardOpen: true, list: false }).compact, true);
});

test('the collapse depends only on the full Summary, so collapsing cannot undo itself', () => {
  const full = mapLayout({ ...LANDSCAPE_LARGE, cardOpen: true, list: false });
  const collapsed = mapLayout({ ...LANDSCAPE_LARGE, summary: 60, cardOpen: true, list: false });
  assert.equal(full.compact, true);
  assert.equal(collapsed.compact, true);
});

test('a Summary that just fits above the card stays whole', () => {
  const edge = { screen: 500, top: 0, fullSummary: 500 * 0.4 - 12, summary: 500 * 0.4 - 12, cardOpen: true, list: false };
  assert.equal(mapLayout(edge).compact, false);
  assert.equal(mapLayout({ ...edge, fullSummary: edge.fullSummary + 1, summary: edge.summary + 1 }).compact, true);
});

test('once collapsed, the card may grow up to the collapsed Summary, and never shrinks below its share', () => {
  const layout = mapLayout({ ...LANDSCAPE_LARGE, summary: 60, cardOpen: true, list: false });
  assert.equal(layout.below, 0 + 4 + 60 + 8);
  assert.equal(layout.cardMax, 340 - 72);
  assert.equal(layout.cardTop, null);
  const tall = mapLayout({ screen: 340, top: 0, fullSummary: 400, summary: 300, cardOpen: true, list: false });
  assert.equal(tall.cardMax, Math.round(340 * 0.6));
});

test('in List mode, when too little list would show above the card, the card covers the list instead', () => {
  const layout = mapLayout({ ...LANDSCAPE_LARGE, summary: 60, cardOpen: true, list: true });
  assert.equal(layout.listHidden, true);
  assert.equal(layout.cardTop, 72);
  assert.equal(layout.cardMax, 340 - 72);
});

test('in List mode, exactly the shortest list still shows, and one point less is covered', () => {
  const fits = { screen: 500, top: 0, fullSummary: 116, summary: 116, cardOpen: true, list: true };
  assert.equal(500 - 500 * CARD_SHARE - mapLayout(fits).below, MIN_LIST_PT);
  assert.equal(mapLayout(fits).listHidden, false);
  assert.equal(mapLayout({ ...fits, fullSummary: 117, summary: 117 }).listHidden, true);
});

test('in List mode with room for the list, the list stays and the card keeps its share', () => {
  const layout = mapLayout({ ...PORTRAIT, cardOpen: true, list: true });
  assert.ok(761 * 0.4 - layout.below >= MIN_LIST_PT);
  assert.equal(layout.listHidden, false);
  assert.equal(layout.cardTop, null);
});

test('before the screen is measured, nothing changes', () => {
  assert.deepEqual(mapLayout({ ...LANDSCAPE_LARGE, screen: 0, cardOpen: true, list: true }), {
    compact: false,
    below: 0 + 4 + 220 + 8,
    cardMax: null,
    cardTop: null,
    listHidden: false,
  });
});

function parse(path) {
  return ts.createSourceFile(path, source(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function find(node, match) {
  return match(node) ? node : ts.forEachChild(node, (child) => find(child, match));
}

test('the map measures the full Summary only from a full render', () => {
  const file = parse('app/(tabs)/map.tsx');
  const declaration = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'measureSummary');
  assert.ok(declaration, 'no measureSummary in map.tsx');
  const js = ts.transpile(declaration.getText(file), { target: ts.ScriptTarget.ES2022 });
  const seen = { summary: [], full: [] };
  const measureSummary = new Function(
    'setSummaryHeight',
    'setFullSummaryHeight',
    `${js}\nreturn measureSummary;`,
  )((h) => seen.summary.push(h), (h) => seen.full.push(h));
  measureSummary(220, false);
  measureSummary(60, true);
  assert.deepEqual(seen, { summary: [220, 60], full: [220] });
});

test('the map feeds its measurements to mapLayout and uses every result', () => {
  const code = flat(source('app/(tabs)/map.tsx'));
  assert.match(
    code,
    /const layout = mapLayout\(\{ screen: screenHeight, top: insets\.top, fullSummary: fullSummaryHeight, summary: summaryHeight, cardOpen: !!\(selected && opened\), list, \}\);/,
  );
  assert.match(code, /const below = layout\.below;/);
  assert.doesNotMatch(code, /insets\.top \+ 4 \+ summaryHeight \+ 8/);
  assert.match(code, /<View style=\{styles\.screen\} onLayout=\{\(event\) => setScreenHeight\(event\.nativeEvent\.layout\.height\)\}>/);
  assert.match(code, /<Summary[^>]*compact=\{layout\.compact\}[^>]*onHeight=\{measureSummary\}/);
  assert.match(code, /<PlaceList[^>]*hidden=\{layout\.listHidden\}/);
  const card = code.slice(code.indexOf('<ClusterCard'), code.indexOf('/>', code.indexOf('<ClusterCard')));
  assert.match(card, /maxHeight=\{layout\.cardMax \?\? undefined\} top=\{layout\.cardTop \?\? undefined\}/);
});

test('a collapsed Summary keeps the heading and the toggle and drops the totals, legend and hint', () => {
  const code = flat(source('app/(tabs)/map.tsx'));
  const start = code.indexOf('function Summary(');
  const summary = code.slice(start, code.indexOf('function LiveStatus(', start));
  assert.match(summary, /onLayout=\{\(event\) => onHeight\(event\.nativeEvent\.layout\.height, compact\)\}/);
  assert.match(summary, /<Text ref=\{header\} accessibilityRole="header" style=\{type\.category\}>San Francisco<\/Text> <Pressable/);
  assert.match(summary, /\{compact \? null : \( <Text style=\{styles\.totals\}>/);
  assert.match(summary, /\{compact \? null : \( <> <View style=\{styles\.legend\}>.*<Text style=\{type\.small\}>Number on a pin/);
  assert.equal(summary.split('compact ? null').length - 1, 2);
});

test('the card takes the height and top it is given', () => {
  const code = flat(source('components/ClusterCard.tsx'));
  assert.match(code, /maxHeight\?: number; top\?: number;/);
  assert.match(
    code,
    /<View style=\{\[styles\.sheet, maxHeight !== undefined && \{ maxHeight \}, top !== undefined && \{ top \}\]\} onLayout=\{onLayout\} onAccessibilityEscape=\{onClose\} ?>/,
  );
});

test('a covered list is hidden from screen readers', () => {
  const code = flat(source('components/PlaceList.tsx'));
  assert.match(code, /hidden\?: boolean;/);
  assert.match(code, /accessibilityElementsHidden=\{hidden\} importantForAccessibility=\{hidden \? 'no-hide-descendants' : 'auto'\}/);
});
