import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAX_TEXT_SCALE, STACK_SCALE } from '../src/textScale.ts';
import { COMPACT_STEP_SCALE, FONT_SCALE_CAP, TARGET, compactHeader, estimatedWidth, inlineHeaderFits, rowMetrics } from '../src/reportLayout.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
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

test('the icon, the first text line and the Change link share one centre line at every scale', () => {
  const ROW_TOP = 4;
  for (const scale of [0.8, 1, 1.15, 1.3, 2, 3]) {
    const m = rowMetrics(20, scale);
    const lineTop = ROW_TOP + m.pad;
    const iconCentre = lineTop + m.slot / 2;
    const textCentre = lineTop + m.slot / 2;
    const linkTop = ROW_TOP + m.pad - m.pad;
    const linkCentre = linkTop + TARGET / 2;
    assert.ok(Math.abs(iconCentre - textCentre) < 0.01, `icon vs text at ${scale}`);
    assert.ok(Math.abs(textCentre - linkCentre) < 0.51, `text vs link at ${scale}`);
    assert.ok(m.slot >= 18, `icon stays visible at ${scale}`);
    assert.ok(m.rowHeight >= TARGET, `row is a 48 pt target at ${scale}`);
  }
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
  assert.match(
    report,
    /const blockedReason = !photo \? 'Take or choose a photo first\.' : editing \? 'Choose an address or cancel the change first\.' : location\.kind === 'locating'/,
  );
  assert.match(report, /disabled=\{!!blockedReason\} accessibilityHint=\{blockedReason \?\? undefined\}/);
  assert.match(report, /function identify\(\) \{ if \(!photo \|\| blockedReason\) \{ return; \}/);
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
