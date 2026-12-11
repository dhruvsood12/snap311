import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const ADVANCE_EM = { D: 0.472, M: 0.538, P: 0.457, O: 0.467 };
const CAP_EM = 0.716;
const BADGE_DIGIT_EM = 0.475;
const SCALES = [0.82, 1, Math.fround(1.15), Math.fround(1.3), 1.5, 1.75, 2, 2.35, 3.1];
const COUNTS = [1, 2, 9, 12, 99, 100, 500, 1000, 9999];
const textScale = (scale) => Math.min(2, Math.max(1, Math.round(scale * 100) / 100));

function authorities() {
  const code = flat(source('categories.ts'));
  const block = code.slice(code.indexOf('export const AUTHORITIES'), code.indexOf('];', code.indexOf('export const AUTHORITIES')));
  return [...block.matchAll(/\{ key: '(\w+)', code: '(\w+)', letter: '(\w)', name: '[^']+', short: '[^']+', color: colors\.(\w+) \}/g)].map(
    ([, key, code, letter, color]) => ({ key, code, letter, color }),
  );
}

function luminance(hex) {
  const channels = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('each agency has its own letter, the first letter of the code the legend shows', () => {
  const list = authorities();
  assert.deepEqual(list.map((a) => a.key), ['PW', 'MTA', 'PUC', 'OTHER']);
  assert.deepEqual(list.map((a) => a.letter), ['D', 'M', 'P', 'O']);
  for (const a of list) {
    assert.equal(a.letter, a.code[0], a.key);
  }
  assert.match(flat(source('categories.ts')), /export type Authority = \{ key: string; code: string; letter: string; name: string; short: string; color: string \};/);
});

test('the letter reads at 4.5:1 or better on every agency colour, which are unchanged', () => {
  const theme = flat(source('theme.ts'));
  const hex = (name) => theme.match(new RegExp(`${name}: '(#[0-9A-Fa-f]{6})'`))?.[1];
  assert.deepEqual(
    ['PW', 'MTA', 'PUC', 'OTHER'].map((key) => theme.match(new RegExp(`agencyColors = \\{[^}]*\\b${key}: '(#[0-9A-Fa-f]{6})'`))?.[1]),
    ['#7FA6CC', '#D5849A', '#A795D4', '#62B5A3'],
  );
  const letter = hex('asphalt');
  assert.equal(letter, '#161513');
  for (const color of ['#7FA6CC', '#D5849A', '#A795D4', '#62B5A3']) {
    assert.ok(contrast(letter, color) >= 4.5, `${color}: ${contrast(letter, color).toFixed(2)}`);
  }
  const map = flat(source('app/(tabs)/map.tsx'));
  const styles = map.slice(map.indexOf('const styles = StyleSheet.create('));
  assert.match(styles, /pinLetter: \{ fontFamily: fonts\.heading, fontSize: PIN_LETTER, lineHeight: PIN_LETTER \+ 2, color: palette\.asphalt, textAlign: 'center', includeFontPadding: false \}/);
});

test('pin dots grow with the text up to 2x, single and counted', async () => {
  const { PIN_LETTER, pinGeometry } = await import('../src/textScale.ts');
  assert.equal(PIN_LETTER, 10);
  assert.equal(pinGeometry(1, 1).dot, 18);
  assert.equal(pinGeometry(1, 2).dot, 36);
  assert.equal(pinGeometry(1, 3.1).dot, 36);
  assert.equal(pinGeometry(3, 1).dot, 24);
  assert.equal(pinGeometry(3, 2).dot, 48);
  assert.equal(pinGeometry(3, 0.82).dot, 24);
  assert.equal(pinGeometry(3, 1).ring, 32);
  assert.equal(pinGeometry(1, 2).ring, 44);
});

test('the letter fits inside the dot, inside its border, at every text size', async () => {
  const { PIN_LETTER, pinGeometry } = await import('../src/textScale.ts');
  const widest = Math.max(...Object.values(ADVANCE_EM));
  for (const scale of SCALES) {
    const size = PIN_LETTER * textScale(scale);
    const halfDiagonal = Math.hypot((widest * size) / 2, (CAP_EM * size) / 2);
    for (const count of COUNTS) {
      const { dot } = pinGeometry(count, scale);
      assert.ok(halfDiagonal <= dot / 2 - 2, `count ${count} at ${scale}: ${halfDiagonal.toFixed(2)} vs ${dot / 2 - 2}`);
    }
  }
});

test('the count badge never covers the letter, on either platform', async () => {
  const { PIN_LETTER, pinGeometry } = await import('../src/textScale.ts');
  const widest = Math.max(...Object.values(ADVANCE_EM));
  for (const scale of SCALES) {
    const letterHalf = (widest * PIN_LETTER * textScale(scale)) / 2;
    for (const count of COUNTS.filter((n) => n > 1)) {
      for (const grow of [true, false]) {
        const { box, badge } = pinGeometry(count, scale, grow);
        assert.ok(badge.left - box / 2 >= letterHalf + 0.5, `count ${count} at ${scale}: badge edge ${badge.left - box / 2} vs letter ${letterHalf}`);
        assert.equal(box / 2 - badge.bottom, 0.5, 'the badge still starts at the dot centre line');
      }
    }
  }
});

test('on Android the counted pin box holds the dot, its ring and the whole badge; single pins keep the 48 box', async () => {
  const { PIN_BOX, pinGeometry } = await import('../src/textScale.ts');
  assert.equal(PIN_BOX, 48);
  for (const scale of SCALES) {
    const s = textScale(scale);
    for (const count of COUNTS) {
      const { box, ring, badge } = pinGeometry(count, scale);
      assert.ok(ring <= box, `ring ${ring} in box ${box} at ${scale}`);
      if (count === 1) {
        assert.equal(box, PIN_BOX, 'a single report has no badge, so its tap box stays 48');
        continue;
      }
      assert.ok(box >= Math.round(PIN_BOX * s), `box ${box} at ${scale}`);
      const text = String(count).length * BADGE_DIGIT_EM * 12 * s + 2 * badge.paddingHorizontal + 3;
      const width = Math.max(badge.minWidth, text + 1);
      assert.ok(badge.left + width <= box, `count ${count} at ${scale}: a badge sized by its digits keeps 1 pt for Android's pixel rounding, right ${badge.left + width} vs box ${box}`);
      assert.ok(badge.bottom + badge.minHeight <= box, `count ${count} at ${scale}: badge top`);
      assert.ok(badge.minHeight >= Math.round(15 * s) + 3, `badge holds its scaled line at ${scale}`);
    }
  }
});

test('on iOS every pin keeps the 48 box, since Apple Maps misplaces bigger marker views', async () => {
  const { pinGeometry } = await import('../src/textScale.ts');
  for (const scale of SCALES) {
    for (const count of COUNTS) {
      assert.equal(pinGeometry(count, scale, false).box, 48, `count ${count} at ${scale}`);
    }
  }
});

test('pin geometry at the sizes the evidence shows', async () => {
  const { pinGeometry } = await import('../src/textScale.ts');
  assert.deepEqual(pinGeometry(1, 1), {
    box: 48,
    dot: 18,
    ring: 26,
    badge: { left: 27.7, bottom: 23.5, minWidth: 20, minHeight: 20, paddingHorizontal: 4 },
  });
  assert.deepEqual(pinGeometry(3, 1), {
    box: 48,
    dot: 24,
    ring: 32,
    badge: { left: 27.7, bottom: 23.5, minWidth: 20, minHeight: 20, paddingHorizontal: 4 },
  });
  assert.deepEqual(pinGeometry(3, 2), {
    box: 96,
    dot: 48,
    ring: 56,
    badge: { left: 55.4, bottom: 47.5, minWidth: 40, minHeight: 40, paddingHorizontal: 8 },
  });
  assert.equal(pinGeometry(12, 1).box, 55, 'two digits need a little more room beside the letter');
  assert.equal(pinGeometry(12, 2).box, 101);
  assert.equal(pinGeometry(100, 1).box, 66);
  assert.equal(pinGeometry(500, 2).box, 124);
  assert.equal(pinGeometry(1000, 1).box, 77);
  assert.deepEqual(pinGeometry(3, 3.1), pinGeometry(3, 2), 'the text stops growing at 2x, so the pin does too');
  assert.deepEqual(pinGeometry(12, 2, false), {
    box: 48,
    dot: 48,
    ring: 56,
    badge: { left: 31.4, bottom: 23.5, minWidth: 40, minHeight: 40, paddingHorizontal: 8 },
  });
});

test('the pin draws its agency letter in the dot, hidden from screen readers since the pin is labelled', () => {
  const code = flat(source('app/(tabs)/map.tsx'));
  assert.match(code, /import \{ PIN_LETTER, areaCell, areaGeometry, pinGeometry \} from '\.\.\/\.\.\/textScale';/);
  const dot = code.slice(code.indexOf('function PinDot('), code.indexOf('function Pin('));
  assert.match(dot, /function PinDot\(\{ color, letter, diameter \}: \{ color: string; letter: string; diameter: number \}\)/);
  assert.match(dot, /<View style=\{\[styles\.dot, \{ width: diameter, height: diameter, borderRadius: diameter \/ 2, backgroundColor: color \}\]\}>/);
  assert.match(dot, /<Text style=\{styles\.pinLetter\} accessibilityElementsHidden importantForAccessibility="no"> \{letter\} <\/Text>/);
  const pin = code.slice(code.indexOf('function Pin('), code.indexOf('function SilentCallout('));
  assert.match(pin, /const geometry = pinGeometry\(cluster\.count, fontScale, GROW_PIN_BOX\);/);
  assert.match(pin, /const authority = authorityOf\(cluster\.latest\.agency\);/);
  assert.match(pin, /const dot = <PinDot color=\{authority\.color\} letter=\{authority\.letter\} diameter=\{geometry\.dot\} \/>;/);
  assert.match(
    pin,
    /const ring = \{ width: geometry\.ring, height: geometry\.ring, borderRadius: geometry\.ring \/ 2 \};.*<View style=\{\[styles\.ring, ring, \{ borderColor: selected \? colors\.text : 'transparent' \}\]\}>\{dot\}<\/View> \{cluster\.count > 1 \?/,
  );
  assert.doesNotMatch(pin, /selected \? \(/, 'the ring stays mounted, so selecting a pin never adds a marker child, which iOS would draw over the count');
  const styles = code.slice(code.indexOf('const styles = StyleSheet.create('));
  assert.match(styles, / ring: \{ borderWidth: 2, alignItems: 'center', justifyContent: 'center' \},/);
  assert.doesNotMatch(styles, / selected: \{/);
  assert.match(pin, /<View style=\{\[styles\.pinBox, \{ width: geometry\.box, height: geometry\.box \}\]\}>/);
  assert.match(pin, /\{cluster\.count > 1 \? \( <View style=\{\[styles\.badge, geometry\.badge\]\}> <Text style=\{styles\.badgeText\}>\{cluster\.count\}<\/Text> <\/View> \) : null\}/);
  assert.doesNotMatch(pin, /size \+ 4|size \+ 8|backgroundColor: color \}/);
});

test('the legend shows the same lettered dot as the pins, at the single pin size', () => {
  const code = flat(source('app/(tabs)/map.tsx'));
  const summary = code.slice(code.indexOf('function Summary('), code.indexOf('function ', code.indexOf('function Summary(') + 10));
  assert.match(summary, /const \{ fontScale \} = useWindowDimensions\(\);/);
  assert.match(summary, /const legendDot = pinGeometry\(1, fontScale, false\)\.dot;/);
  assert.match(summary, /<PinDot color=\{authority\.color\} letter=\{authority\.letter\} diameter=\{legendDot\} \/>/);
  assert.doesNotMatch(summary, /<Dot color=\{authority\.color\}/);
});

test('the geometry rests on the badge style, the dot centring and the capped Text it was measured for', () => {
  const code = flat(source('app/(tabs)/map.tsx'));
  const styles = code.slice(code.indexOf('const styles = StyleSheet.create('));
  assert.match(code, /import \{ Text \} from '\.\.\/\.\.\/components\/Text';/, 'the shared Text caps the scale at 2, as pinGeometry does');
  assert.doesNotMatch(code, /import \{[^}]*\bText\b[^}]*\} from 'react-native';/);
  assert.match(styles, / badgeText: \{ fontFamily: fonts\.heading, fontSize: 12, lineHeight: 15, color: colors\.onAccent, textAlign: 'center', fontVariant: figures, \},/, 'BADGE_DIGIT is 0.475 em of 12 pt tabular Barlow Condensed');
  assert.match(styles, / dot: \{ borderWidth: 2, borderColor: palette\.ground, alignItems: 'center', justifyContent: 'center' \},/, 'the letter sits in the middle of the dot');
});
