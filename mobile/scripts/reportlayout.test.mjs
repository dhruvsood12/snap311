import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { appModule } from './appModules.mjs';
import { MAX_TEXT_SCALE, STACK_SCALE } from '../src/textScale.ts';
import { COMPACT_STEP_SCALE, FONT_SCALE_CAP, TARGET, compactHeader, estimatedWidth, inlineHeaderFits, rowMetrics } from '../src/reportLayout.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const { identifyBlockedReason } = await appModule('blockedReason.ts');
const report = readFileSync(join(SRC, 'app', '(tabs)', 'index.tsx'), 'utf8').replace(/\s+/g, ' ');

test('at font scale 2.0 on a 360 dp screen the brand and step label cannot share a row, so the header goes compact', () => {
  assert.equal(inlineHeaderFits(360, 2), false);
  assert.equal(compactHeader(2), true);
  assert.equal(inlineHeaderFits(360, 1), true);
  assert.equal(compactHeader(1), false);
});

test('every font scale that cannot fit inline on 360 dp is compact', () => {
  for (let scale = 1; scale <= 2.001; scale += 0.05) {
    if (!inlineHeaderFits(360, scale)) {
      assert.equal(compactHeader(scale), true, `scale ${scale.toFixed(2)}`);
    }
  }
  assert.ok(COMPACT_STEP_SCALE <= 1.3);
});

test('in the compact header "Step 1 of 2" has a full-width line of its own and fits at 2.0 on 360 dp', () => {
  assert.ok(estimatedWidth('Step 1 of 2', 13, 2, 2, 0.5) <= 360 - 32);
  assert.match(report, /compactHeader\(scale\) \? <BrandBar \/> : <BrandBar right=\{'Step 1\\u00A0of\\u00A02'\} \/>/);
  assert.match(report, /\{compactHeader\(scale\) \? \( <Text style=\{type\.label\} maxFontSizeMultiplier=\{CHROME_FONT_SCALE\}> \{'Step 1\\u00A0of\\u00A02'\} <\/Text>/);
});

test('the icon slot, the unrounded text line box and the Change link target share a centre line within a quarter point from 0.8x to the cap, and exactly at the sampled steps below 0.96', () => {
  const ROW_TOP = 4;
  const LINE = 20;
  const steps = [0.8, 0.823, 0.85, 0.882, 0.9, 0.941, 0.95, 0.97, 1, 1.0245, 1.05, 1.118, 1.15, 1.235, 1.3, 1.353, 1.5, 1.786, 2, 3];
  let worst = 0;
  for (const scale of steps) {
    const m = rowMetrics(LINE, scale);
    const lineTop = ROW_TOP + m.pad;
    const iconCentre = lineTop + m.slot / 2;
    const lineBox = LINE * Math.min(scale, FONT_SCALE_CAP);
    assert.ok(m.textInset >= 0, `inset is never negative at ${scale}`);
    const textCentre = lineTop + m.textInset + lineBox / 2;
    const linkCentre = ROW_TOP + TARGET / 2;
    const tolerance = scale < 0.96 ? 0.001 : 0.26;
    worst = Math.max(worst, Math.abs(iconCentre - textCentre), Math.abs(textCentre - linkCentre));
    assert.ok(Math.abs(iconCentre - textCentre) < tolerance, `icon vs text at ${scale}`);
    assert.ok(Math.abs(textCentre - linkCentre) < tolerance, `text vs link at ${scale}`);
    assert.ok(m.rowHeight >= TARGET, `row is a 48 pt target at ${scale}`);
  }
  assert.ok(worst > 0.24 && worst < 0.26, `the sampled worst case ${worst} pins the bound to a quarter point`);
  assert.ok(rowMetrics(20, 0.8).slot >= 18, 'icon stays visible when text shrinks');
});

test('the slot follows the text size, capped at 2x like the Text component', () => {
  assert.equal(rowMetrics(20, 1).slot, 20);
  assert.equal(rowMetrics(20, 1.3).slot, 26);
  assert.equal(rowMetrics(20, 2).slot, 40);
  assert.equal(rowMetrics(20, 3).slot, 40);
  assert.equal(rowMetrics(20, 0.5).slot, 18);
});

test('at default scale the row is centred: 56 pt, text, icon and link all at 28', () => {
  const m = rowMetrics(20, 1);
  assert.equal(m.pad, 14);
  assert.equal(4 + m.iconCentre, 28);
  assert.equal(4 + m.linkCentre, 28);
});

test('Report applies the metrics: icon slot with no extra margin, row top padded, link wrapper pulled up', () => {
  assert.match(report, /const rowFit = rowMetrics\(type\.body\.lineHeight, fontScale\);/);
  assert.match(report, /<View style=\{\[styles\.listRow, \{ paddingTop: 4 \+ rowFit\.pad \}\]\}> <View style=\{\[styles\.iconSlot, \{ height: rowFit\.slot \}\]\}> <Icon name="pin" size=\{18\} \/> <\/View>/);
  assert.match(report, /<View style=\{\{ marginTop: -rowFit\.pad \}\}> <TextLink label="Change"/);
  assert.match(report, /listRow: \{ flexDirection: 'row', alignItems: 'flex-start'/);
  assert.match(report, /iconSlot: \{ justifyContent: 'center' \}/);
});

test('the language row is aligned like the address row: top padded by the pad, link wrapper pulled up by it', () => {
  assert.match(
    report,
    /<GroupedList style=\{styles\.languageBox\}> <View style=\{\[styles\.listRow, \{ paddingTop: 4 \+ rowFit\.pad \}\]\}> <View style=\{\[styles\.iconSlot, \{ height: rowFit\.slot \}\]\}> <Icon name="language"/,
  );
  assert.match(report, /<View style=\{\{ marginTop: -rowFit\.pad \}\}> <TextLink label=\{languageOpen \? 'Done' : 'Change'\}/);
});

test('Identify is blocked with a spoken reason while the address is being edited', () => {
  assert.match(report, /const blockedReason = identifyBlockedReason\(\{ hasPhoto: !!photo, editing, locationKind: location\.kind \}\);/);
  assert.match(report, /disabled=\{!!blockedReason\} accessibilityHint=\{blockedReason \?\? undefined\}/);
  assert.match(report, /function identify\(\) \{ if \(!photo \|\| blockedReason \|\| editingRef\.current \|\| submitted\.current\) \{ return; \}/);
});

test('identifyBlockedReason gives each reason, with editing winning over a ready location', () => {
  const gate = (over) => identifyBlockedReason({ hasPhoto: true, editing: false, locationKind: 'ready', ...over });
  assert.equal(gate({}), null);
  assert.equal(gate({ locationKind: 'address' }), null);
  assert.equal(gate({ editing: true }), 'Choose an address above or cancel the change first.');
  assert.equal(gate({ editing: true, locationKind: 'address' }), 'Choose an address above or cancel the change first.');
  assert.equal(gate({ hasPhoto: false, editing: true }), 'Take or choose a photo first.');
  assert.equal(gate({ locationKind: 'locating' }), 'Finding the location…');
  assert.equal(gate({ locationKind: 'outside' }), 'Needs a location in San Francisco, Los Angeles or San Diego. Enter an address above.');
  assert.equal(gate({ locationKind: 'denied' }), 'Needs a location to route. Enter an address above.');
  assert.equal(gate({ locationKind: 'failed' }), 'Needs a location to route. Enter an address above.');
});

test('the visible status line shows the blocked reason or the ready text, exactly', () => {
  assert.match(report, /<Text style=\{\[type\.small, styles\.center\]\}>\{blockedReason \?\? 'Photo and location ready'\}<\/Text>/);
});

test('Report rows are at least 48 pt tall', () => {
  const row = report.match(/listRow: \{[^}]*minHeight: (\d+)/);
  assert.ok(row && Number(row[1]) >= 48);
});

test('the compact header starts exactly at 1.3', () => {
  assert.equal(compactHeader(1.3), true);
  assert.equal(compactHeader(1.29), false);
});

test('the language icon sits in the icon slot', () => {
  assert.match(report, /<View style=\{\[styles\.iconSlot, \{ height: rowFit\.slot \}\]\}> <Icon name="language" size=\{18\} \/> <\/View>/);
});

test('the Report heading is a header in the large title style', () => {
  assert.match(report, /<Text accessibilityRole="header" style=\{type\.largeTitle\}[^>]*> Report <\/Text>/);
});

test('reportLayout scales match textScale.ts and the Text cap, so they cannot drift', () => {
  assert.equal(COMPACT_STEP_SCALE, STACK_SCALE);
  assert.equal(FONT_SCALE_CAP, MAX_TEXT_SCALE);
  const text = readFileSync(join(SRC, 'components', 'Text.tsx'), 'utf8');
  assert.match(text, new RegExp(`const DEFAULT_MAX_FONT_SCALE = ${FONT_SCALE_CAP};`));
  assert.match(text, new RegExp(`export const CHROME_FONT_SCALE = ${FONT_SCALE_CAP};`));
});

test('the summary text is inset by rowMetrics, so rows stay aligned below 1x', () => {
  assert.doesNotMatch(report, /const textInset/);
  assert.equal(report.match(/styles\.grow, \{ paddingTop: rowFit\.textInset \}\]\}>/g)?.length, 2);
});

test('identify() returns early on the live editing ref, so a stale closure cannot send while editing', () => {
  assert.match(report, /const editingRef = useRef\(false\); function setEditing\(next: boolean\) \{ editingRef\.current = next; setEditingState\(next\); \}/);
  assert.equal(report.match(/setEditingState\(/g)?.length, 1);
  const guard = report.match(/function identify\(\) \{ if \((.+?)\) \{ return; \}/)[1];
  const sends = new Function('photo', 'blockedReason', 'editingRef', 'submitted', `return !(${guard});`);
  const staleClosure = { photo: { uri: 'x' }, blockedReason: null };
  assert.equal(sends(staleClosure.photo, staleClosure.blockedReason, { current: false }, { current: false }), true);
  assert.equal(sends(staleClosure.photo, staleClosure.blockedReason, { current: true }, { current: false }), false);
  assert.equal(sends(staleClosure.photo, staleClosure.blockedReason, { current: false }, { current: true }), false);
});

const TABLE = [
  [false, false, 'idle', 'Take or choose a photo first.'],
  [false, false, 'locating', 'Take or choose a photo first.'],
  [false, false, 'ready', 'Take or choose a photo first.'],
  [false, false, 'address', 'Take or choose a photo first.'],
  [false, false, 'denied', 'Take or choose a photo first.'],
  [false, false, 'failed', 'Take or choose a photo first.'],
  [false, false, 'outside', 'Take or choose a photo first.'],
  [false, true, 'idle', 'Take or choose a photo first.'],
  [false, true, 'locating', 'Take or choose a photo first.'],
  [false, true, 'ready', 'Take or choose a photo first.'],
  [false, true, 'address', 'Take or choose a photo first.'],
  [false, true, 'denied', 'Take or choose a photo first.'],
  [false, true, 'failed', 'Take or choose a photo first.'],
  [false, true, 'outside', 'Take or choose a photo first.'],
  [true, false, 'idle', 'Needs a location to route. Enter an address above.'],
  [true, false, 'locating', 'Finding the location…'],
  [true, false, 'ready', null],
  [true, false, 'address', null],
  [true, false, 'denied', 'Needs a location to route. Enter an address above.'],
  [true, false, 'failed', 'Needs a location to route. Enter an address above.'],
  [true, false, 'outside', 'Needs a location in San Francisco, Los Angeles or San Diego. Enter an address above.'],
  [true, true, 'idle', 'Choose an address above or cancel the change first.'],
  [true, true, 'locating', 'Choose an address above or cancel the change first.'],
  [true, true, 'ready', 'Choose an address above or cancel the change first.'],
  [true, true, 'address', 'Choose an address above or cancel the change first.'],
  [true, true, 'denied', 'Choose an address above or cancel the change first.'],
  [true, true, 'failed', 'Choose an address above or cancel the change first.'],
  [true, true, 'outside', 'Choose an address above or cancel the change first.'],
];

test('regression table: 28 rows of photo x editing x location state give the expected reason', () => {
  assert.equal(TABLE.length, 28);
  assert.equal(new Set(TABLE.map(([p, e, k]) => `${p}/${e}/${k}`)).size, 28);
  for (const [hasPhoto, editing, locationKind, expected] of TABLE) {
    assert.equal(identifyBlockedReason({ hasPhoto, editing, locationKind }), expected, `${hasPhoto}/${editing}/${locationKind}`);
  }
});
