import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { COMPACT_STEP_SCALE, STEP_LABEL, compactHeader, estimatedWidth, inlineHeaderFits, lineBox } from '../src/reportLayout.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const report = readFileSync(join(SRC, 'app', '(tabs)', 'index.tsx'), 'utf8').replace(/\s+/g, ' ');

test('the step label is wrapped only after Step', () => {
  assert.equal(STEP_LABEL, 'Step 1 of 2');
  assert.equal(STEP_LABEL.split(String.fromCharCode(32)).length, 2, 'only the space after Step may break');
});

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
  assert.ok(estimatedWidth(STEP_LABEL, 13, 2, 2, 0.5) <= 360 - 32);
  assert.match(report, /compactHeader\(scale\) \? <BrandBar \/> : <BrandBar right=\{'Step 1\\u00A0of\\u00A02'\} \/>/);
  assert.match(report, /\{compactHeader\(scale\) \? \( <Text style=\{type\.label\} maxFontSizeMultiplier=\{CHROME_FONT_SCALE\}> \{'Step 1\\u00A0of\\u00A02'\} <\/Text>/);
});

test('the pin and language icons sit in a slot as tall as the first text line, at the top of the row (AX5)', () => {
  assert.equal(lineBox(20, 1), 20);
  assert.equal(lineBox(20, 3), 40);
  assert.match(report, /listRow: \{ flexDirection: 'row', alignItems: 'flex-start'/);
  assert.match(report, /<View style=\{\[styles\.iconSlot, \{ height: lineBox\(type\.body\.lineHeight, fontScale\) \}\]\}> <Icon name="pin" size=\{18\} \/> <\/View>/);
  assert.match(report, /iconSlot: \{ justifyContent: 'center'/);
});

test('Report rows are at least 48 pt tall', () => {
  const row = report.match(/listRow: \{[^}]*minHeight: (\d+)/);
  assert.ok(row && Number(row[1]) >= 48);
});
