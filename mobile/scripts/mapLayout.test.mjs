import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { CARD_SHARE, MIN_LIST_PT, mapLayout, sheetDismissed, sheetPulled } from '../src/mapLayout.ts';
import * as layouts from '../src/mapLayout.ts';
import { closedSummaryHeight, tabBarHeight } from './screenModel.mjs';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const PORTRAIT = { screen: 761, top: 47, fullSummary: 150, summary: 150 };
const LANDSCAPE_LARGE = { screen: 340, top: 0, fullSummary: 220, summary: 220 };
const NOTHING = { compact: false, cover: false, cardTop: null, cardMax: null };

test('the card share and the shortest list are fixed', () => {
  assert.equal(CARD_SHARE, 0.6);
  assert.equal(MIN_LIST_PT, 72);
});

test('with no card open nothing changes, and the map and list start below the full Summary', () => {
  for (const list of [false, true]) {
    assert.deepEqual(mapLayout({ ...LANDSCAPE_LARGE, cardOpen: false, list }), {
      ...NOTHING,
      below: 0 + 4 + 220 + 8,
      mapTop: 0 + 4 + 220 + 8,
    });
  }
});

test('in portrait at default text, an open card changes nothing', () => {
  for (const list of [false, true]) {
    assert.deepEqual(mapLayout({ ...PORTRAIT, cardOpen: true, list }), {
      ...NOTHING,
      below: 47 + 4 + 150 + 8,
      mapTop: 47 + 4 + 150 + 8,
    });
  }
});

test('when the full Summary would reach the card, it collapses and the card covers everything below it, map or list', () => {
  for (const list of [false, true]) {
    const layout = mapLayout({ ...LANDSCAPE_LARGE, summary: 60, cardOpen: true, list });
    assert.equal(layout.compact, true, `list ${list}`);
    assert.equal(layout.cover, true, `list ${list}`);
    assert.equal(layout.below, 0 + 4 + 60 + 8);
    assert.equal(layout.cardTop, 72);
    assert.equal(layout.cardMax, 340 - 72);
  }
});

test('a collapsed Summary in List mode always covers the list, so the list never shrinks to nothing behind a tall card', () => {
  const layout = mapLayout({ screen: 761, top: 47, fullSummary: 280, summary: 80, cardOpen: true, list: true });
  assert.equal(layout.compact, true);
  assert.equal(layout.cover, true);
  assert.equal(layout.cardTop, 47 + 4 + 80 + 8);
  assert.equal(layout.cardMax, 761 - (47 + 4 + 80 + 8));
});

test('the map keeps its top at the full Summary line while the Summary is collapsed, so it never resizes or regroups', () => {
  const full = mapLayout({ ...LANDSCAPE_LARGE, cardOpen: true, list: false });
  const collapsed = mapLayout({ ...LANDSCAPE_LARGE, summary: 60, cardOpen: true, list: false });
  assert.equal(full.mapTop, 0 + 4 + 220 + 8);
  assert.equal(collapsed.mapTop, full.mapTop);
});

test('the collapse depends only on the full Summary, so collapsing cannot undo itself', () => {
  const full = mapLayout({ ...LANDSCAPE_LARGE, cardOpen: true, list: true });
  const collapsed = mapLayout({ ...LANDSCAPE_LARGE, summary: 60, cardOpen: true, list: true });
  assert.equal(full.compact, true);
  assert.equal(collapsed.compact, true);
  assert.equal(full.cover, true);
  assert.equal(collapsed.cover, true);
});

test('a Summary that just fits above the card stays whole', () => {
  const edge = { screen: 500, top: 0, fullSummary: 500 * 0.4 - 12, summary: 500 * 0.4 - 12, cardOpen: true, list: false };
  assert.equal(mapLayout(edge).compact, false);
  assert.equal(mapLayout(edge).cover, true, 'it leaves no map above the card, so the card covers it');
  assert.equal(mapLayout({ ...edge, fullSummary: edge.fullSummary + 1, summary: edge.summary + 1 }).compact, true);
});

test('with a whole Summary, exactly the shortest list or map strip still shows, and one point less is covered', () => {
  const fits = { screen: 500, top: 0, fullSummary: 116, summary: 116, cardOpen: true, list: true };
  assert.equal(500 - 500 * CARD_SHARE - mapLayout(fits).below, MIN_LIST_PT);
  assert.equal(mapLayout(fits).compact, false);
  assert.equal(mapLayout(fits).cover, false);
  const short = mapLayout({ ...fits, fullSummary: 117, summary: 117 });
  assert.equal(short.compact, false);
  assert.equal(short.cover, true);
  assert.equal(short.cardTop, 0 + 4 + 117 + 8);
  assert.equal(short.cardMax, 500 - (0 + 4 + 117 + 8));
  assert.equal(mapLayout({ ...fits, list: false }).cover, false, 'exactly the shortest map strip still shows');
  assert.equal(mapLayout({ ...fits, fullSummary: 117, summary: 117, list: false }).cover, true, 'a thinner map strip is covered too');
});

test('in landscape at default text, a sliver of map above the card is covered, so its pins leave the screen reader too', () => {
  const layout = mapLayout({ screen: 350, top: 0, fullSummary: 120, summary: 120, cardOpen: true, list: false });
  assert.equal(layout.compact, false, 'the Summary stays whole');
  assert.equal(layout.cover, true);
  assert.equal(layout.cardTop, 0 + 4 + 120 + 8);
});

test('at text scale 2.0 with the key closed, a 360x640 phone keeps at least MIN_LIST_PT of map under the summary, about 350 pt', () => {
  const screen = 640 - tabBarHeight(2, 0);
  const summary = closedSummaryHeight(2);
  assert.equal(screen, 530, 'the tab bar at 2x is 110 pt with no bottom inset');
  assert.equal(summary, 148, 'padding 20, borders 2, header 32, gap 10, totals 36 and the 48 pt toggle on its own line');
  const layout = mapLayout({ screen, top: 24, fullSummary: summary, summary, cardOpen: false, list: false });
  const strip = screen - layout.mapTop;
  assert.ok(strip >= MIN_LIST_PT, `the map keeps ${strip} pt`);
  assert.ok(Math.abs(strip - 356) <= 12, `design estimated about 356 pt: ${strip}`);
  assert.deepEqual(mapLayout({ screen, top: 24, fullSummary: summary, summary, cardOpen: true, list: false }).compact, false, 'a card opening over it leaves the closed summary whole');
});

function openKeyFloor(fontScale) {
  const map = flat(source('app/(tabs)/map.tsx'));
  const theme = flat(source('theme.ts'));
  const styles = map.slice(map.indexOf('StyleSheet.create('));
  const entry = (name) => styles.match(new RegExp(` ${name}: \\{([^}]*)\\}`))?.[1] ?? '';
  const number = (text, pattern, what) => {
    const found = text.match(pattern);
    assert.ok(found, `${what} not found`);
    return Number(found[1]);
  };
  const content = entry('keyContent');
  return (
    number(entry('summary'), /gap: (\d+)/, 'summary gap') +
    number(content, /paddingTop: (\d+)/, 'keyContent paddingTop') +
    number(entry('legendItem'), /minHeight: (\d+)/, 'chip minHeight') +
    number(content, /gap: (\d+)/, 'keyContent gap') +
    number(theme, /small: \{[^}]*lineHeight: (\d+)/, 'small lineHeight') * Math.min(Math.max(fontScale, 1), 2)
  );
}

const PHONES = [
  ['360x640', 640, 24, 0, 176, true],
  ['iPhone SE 375x667', 667, 20, 0, 190.8, true],
  ['iPhone 15 390x844', 844, 47, 34, 221, true],
  ['Pro Max 430x932', 932, 59, 34, 244.2, false],
];

test('at text scale 2.0 with a card open, the smallest open key would collapse the summary on three of the four phones; held to the room above the card, it never does (#218)', () => {
  const closed = closedSummaryHeight(2);
  const open = closed + openKeyFloor(2);
  assert.equal(open, 230, 'the smallest open summary at 2.0 is the closed 148 pt, a 10 pt gap, 2 pt of padding, one 28 pt chip row, a 10 pt gap and one 32 pt note line');
  for (const [phone, height, top, bottom, threshold, collapsed] of PHONES) {
    const screen = height - tabBarHeight(2, bottom);
    const card = { screen, top, cardOpen: true, list: false };
    assert.ok(Math.abs(screen - screen * CARD_SHARE - top - 4 - 8 - threshold) < 1e-9, `${phone}: the compact threshold is ${threshold} pt`);
    assert.equal(mapLayout({ ...card, fullSummary: closed, summary: closed }).compact, false, `${phone}: the closed summary fits above the card`);
    assert.equal(mapLayout({ ...card, fullSummary: open, summary: open }).compact, collapsed, `${phone}: the rule is unchanged, so an open key that is not held ${collapsed ? 'collapses' : 'keeps'} the summary`);
    const room = layouts.roomAboveCard(screen, top);
    assert.ok(Math.abs(room - (threshold - 1)) < 1e-9, `${phone}: the room is the threshold less 1 pt for pixel rounding, ${room}`);
    const held = Math.min(open, room);
    for (const measured of [held, held + 0.99]) {
      assert.equal(mapLayout({ ...card, fullSummary: measured, summary: measured }).compact, false, `${phone}: held, the open summary stays whole, even rounded up to ${measured} pt`);
    }
    assert.ok(room - closed - 10 >= 0, `${phone}: the key gets ${room - closed - 10} pt above the card`);
  }
  assert.equal(layouts.roomAboveCard(0, 47), null, 'before the screen is measured there is no room to hold the key to');
});

test('below STACK_SCALE the key held above an open card keeps a window of at least 30 pt on all four phones', () => {
  for (const fontScale of [1, 1.29]) {
    for (const [phone, height, top, bottom] of PHONES) {
      const screen = height - tabBarHeight(fontScale, bottom);
      const window = layouts.roomAboveCard(screen, top) - closedSummaryHeight(fontScale) - 10;
      assert.ok(window >= 30, `${phone} at ${fontScale}: ${window} pt`);
    }
  }
});

test('before the screen is measured, nothing changes', () => {
  assert.deepEqual(mapLayout({ ...LANDSCAPE_LARGE, screen: 0, cardOpen: true, list: true }), {
    ...NOTHING,
    below: 0 + 4 + 220 + 8,
    mapTop: 0 + 4 + 220 + 8,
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
    /const layout = mapLayout\(\{ screen: screenHeight, top: insets\.top, fullSummary: fullSummaryHeight, summary: summaryHeight, cardOpen, list, fits: keyStacked\(size\.fontScale\) \|\| whole\.current \? closedSummaryHeight : Math\.max\(closedSummaryHeight, fullSummaryHeight\), \}\);/,
  );
  assert.doesNotMatch(code, /insets\.top \+ 4 \+ summaryHeight \+ 8/);
  assert.doesNotMatch(code, /\bbelow\b/, 'the map and the list use layout.mapTop, the card layout.cardTop');
  assert.match(code, /<View style=\{styles\.screen\} onLayout=\{\(event\) => setScreenHeight\(event\.nativeEvent\.layout\.height\)\}>/);
  assert.match(code, /<Summary[^>]*compact=\{layout\.compact\}[^>]*onHeight=\{measureSummary\}/);
  assert.match(code, /<View style=\{\[styles\.mapArea, \{ top: layout\.mapTop \}\]\}/);
  assert.match(code, /const cardOpen = !!\(selected && opened\);/);
  assert.match(code, /const hidden = layout\.cover \|\| squeezedOut\(screenHeight, layout\.mapTop\);/);
  assert.match(code, /const mapHidden = list \|\| !clusters \|\| hidden;/, 'pins behind a covering card are hidden from screen readers');
  const list = code.slice(code.indexOf('<PlaceList'), code.indexOf('/>', code.indexOf('<PlaceList')));
  assert.match(list, /top=\{layout\.mapTop \+ \(stale && !joined \? noticeInset\(noticeHeight\) : 0\)\}/);
  assert.match(list, /hidden=\{hidden\}/);
  const card = code.slice(code.indexOf('<ClusterCard'), code.indexOf('/>', code.indexOf('<ClusterCard')));
  assert.match(card, /maxHeight=\{layout\.cardMax \?\? undefined\} top=\{layout\.cardTop \?\? undefined\} room=\{cardRoom\(layout, screenHeight\)\}/);
});

test('a collapsed Summary keeps the heading and the toggle and drops the totals, the key toggle, the legend and hint', () => {
  const code = flat(source('app/(tabs)/map.tsx'));
  const start = code.indexOf('function Summary(');
  const summary = code.slice(start, code.indexOf('function LiveStatus(', start));
  assert.match(summary, /onLayout=\{\(event\) => onHeight\(event\.nativeEvent\.layout\.height, compact\)\}/);
  assert.match(summary, /<Text ref=\{header\} accessibilityRole="header" style=\{type\.category\}>\{heading\}<\/Text> <Pressable/);
  assert.match(summary, /\{compact \? null : \( <> <View style=\{stacked \? styles\.keyLineStacked : styles\.keyLine\} onLayout=.*?> <Text style=\{\[styles\.totals, !stacked && styles\.totalsBeside\]\}>.*<TextLink .*\{keyOpen \? \( <ScrollView .*<View style=\{styles\.legend\}>.*<Text style=\{type\.small\}>Number on a pin/);
  assert.equal(summary.split('compact ? null').length - 1, 1, 'one switch drops the totals, the key, the legend and hint together');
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

test('the sheet takes a mostly downward pull on its header and closes when it is pulled far or fast enough', () => {
  assert.equal(sheetPulled(24, 2), true);
  assert.equal(sheetPulled(12, 0), false, 'a tap on Close that drifts down is still a tap, inside Pressable\'s own retention');
  assert.equal(sheetPulled(20, 0), false);
  assert.equal(sheetPulled(-20, 0), false, 'pulling up does nothing');
  assert.equal(sheetPulled(20, 30), false, 'a sideways drag is left alone');
  assert.equal(sheetDismissed(60, 0.1), true);
  assert.equal(sheetDismissed(20, 1), true, 'a flick closes it');
  assert.equal(sheetDismissed(20, 0.2), false, 'a short slow pull snaps back');
});

test('the card is a bottom sheet whose grabber is decorative and whose header pull calls the same close as the Close button', () => {
  const code = flat(source('components/ClusterCard.tsx'));
  assert.match(code, /<View style=\{styles\.header\} \{\.\.\.swipe\.panHandlers\}>/);
  assert.match(code, /<View style=\{styles\.grabber\} accessibilityElementsHidden importantForAccessibility="no" \/>/);
  assert.match(code, /onMoveShouldSetPanResponder: \(_event, gesture\) => sheetPulled\(gesture\.dy, gesture\.dx\)/);
  assert.match(code, /onPanResponderRelease: \(_event, gesture\) => \{ if \(sheetDismissed\(gesture\.dy, gesture\.vy\)\) \{ close\.current\(\); \} \}/);
  assert.match(code, /close\.current = onClose;/);
  assert.doesNotMatch(code, /onStartShouldSetPanResponder/, 'claiming the touch at the start would take every tap on Close');
  assert.match(code, /onAccessibilityEscape=\{onClose\}/, 'VoiceOver escape still closes it');
});
