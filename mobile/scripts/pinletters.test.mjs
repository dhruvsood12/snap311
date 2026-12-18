import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const ADVANCE_EM = { D: 0.74, M: 0.896, U: 0.752, H: 0.77 };
const CAP_EM = 0.74;
const BADGE_DIGIT_EM = 0.68;
const SCALES = [0.82, 1, Math.fround(1.15), Math.fround(1.3), 1.5, 1.75, 2, 2.35, 3.1];
const COUNTS = [1, 2, 9, 12, 99, 100, 500, 1000, 9999];
const textScale = (scale) => Math.min(2, Math.max(1, Math.round(scale * 100) / 100));

function authorities() {
  const code = flat(source('categories.ts'));
  const block = code.slice(code.indexOf('export const AUTHORITIES'), code.indexOf('];', code.indexOf('export const AUTHORITIES')));
  return [...block.matchAll(/\{ key: '(\w+)', code: '(\w+)', letter: '(\w)', name: '([^']+)', short: '([^']+)', tone: '(\w+)' \}/g)].map(
    ([, key, code, letter, name, short, tone]) => ({ key, code, letter, name, short, tone }),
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

test('each agency has its own letter, found in the code the legend shows, and none reads as a digit or as another agency', () => {
  const list = authorities();
  assert.deepEqual(list.map((a) => a.key), ['PW', 'MTA', 'PUC', 'OTHER']);
  assert.deepEqual(list.map((a) => a.letter), ['D', 'M', 'U', 'H']);
  assert.equal(new Set(list.map((a) => a.letter)).size, list.length);
  for (const a of list) {
    assert.ok(a.code.includes(a.letter), `${a.key}: ${a.letter} should appear in ${a.code}`);
    assert.ok(!'OIQLSZBG'.includes(a.letter), `${a.key}: ${a.letter} could be read as a digit next to a count badge`);
    for (const other of list.filter((o) => o !== a)) {
      const words = `${other.name} ${other.short}`.split(/[^A-Za-z]+/).filter(Boolean);
      assert.ok(!words.some((word) => word[0] === a.letter), `${a.key}: ${a.letter} starts a word in ${other.key}'s name, so it could point there`);
      assert.ok(!other.code.includes(a.letter), `${a.key}: ${a.letter} should not also be in ${other.code}`);
    }
  }
  const names = flat(source('categories.ts'));
  assert.match(names, /letter: 'U', name: 'SF Public Utilities'/, 'U for Utilities, which covers both its sewer and its streetlight reports');
  assert.match(names, /letter: 'H', name: 'Other \(incl\. Healthy Streets\)'/, 'H for Healthy Streets, the only other agency the categories route to');
  assert.match(names, /export type Authority = \{ key: string; code: string; letter: string; name: string; short: string; tone: keyof Colors & `authority\$\{string\}` \};/);
  assert.deepEqual(list.map((a) => a.tone), ['authorityPW', 'authorityMTA', 'authorityPUC', 'authorityOther'], 'each agency names its theme token, so pins follow the light or dark scheme');
});

test('the letter reads at 4.5:1 or better on every agency colour, in both themes', async () => {
  const { TOKENS } = await import('../src/tokens.ts');
  for (const scheme of ['light', 'dark']) {
    const t = TOKENS[scheme];
    for (const tone of ['authorityPW', 'authorityMTA', 'authorityPUC', 'authorityOther']) {
      assert.ok(contrast(t.onAuthority, t[tone]) >= 4.5, `${scheme} ${tone}: ${contrast(t.onAuthority, t[tone]).toFixed(2)}`);
    }
  }
  const dot = flat(source('components/PinDot.tsx'));
  const styles = dot.slice(dot.indexOf('StyleSheet.create('));
  assert.match(styles, /pinLetter: \{ fontWeight: '600', fontSize: PIN_LETTER, lineHeight: PIN_LETTER \+ 2, color: colors\.onAuthority, textAlign: 'center', includeFontPadding: false \}/);
  assert.doesNotMatch(flat(source('app/(tabs)/map.tsx')), /pinLetter|function PinDot\(/, 'the map draws its dots only through the shared PinDot');
});

test('the glyph or letter reads at 4.5:1 or better on every kind-of-work colour: white in light mode, black on lighter tones in dark mode', async () => {
  const { TOKENS, GROUP_TONES, CONTRAST_ON } = await import('../src/tokens.ts');
  assert.deepEqual([...GROUP_TONES], ['groupStreets', 'groupTraffic', 'groupWater', 'groupCleanliness', 'groupOther']);
  for (const scheme of ['light', 'dark']) {
    const t = TOKENS[scheme];
    assert.equal(t.onGroup, scheme === 'light' ? '#FFFFFF' : '#000000', `${scheme}: the glyph on a kind-of-work pin`);
    for (const tone of GROUP_TONES) {
      assert.ok(contrast(t.onGroup, t[tone]) >= 4.5, `${scheme} ${tone}: ${contrast(t.onGroup, t[tone]).toFixed(2)}`);
      assert.ok(CONTRAST_ON.some(([fg, bg]) => fg === 'onGroup' && bg === tone), `${tone} is in the checked pairs`);
    }
    assert.equal(new Set(GROUP_TONES.map((tone) => t[tone])).size, GROUP_TONES.length, `${scheme}: each kind of work has its own colour`);
  }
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
  assert.deepEqual(Object.keys(ADVANCE_EM).sort(), authorities().map((a) => a.letter).sort(), 'the measured widths cover exactly the letters in use');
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
    badge: { left: 29.5, bottom: 23.5, minWidth: 20, minHeight: 20, paddingHorizontal: 4 },
  });
  assert.deepEqual(pinGeometry(3, 1), {
    box: 52,
    dot: 24,
    ring: 32,
    badge: { left: 31.5, bottom: 25.5, minWidth: 20, minHeight: 20, paddingHorizontal: 4 },
  });
  assert.deepEqual(pinGeometry(3, 2), {
    box: 102,
    dot: 48,
    ring: 56,
    badge: { left: 62, bottom: 50.5, minWidth: 40, minHeight: 40, paddingHorizontal: 8 },
  });
  assert.equal(pinGeometry(12, 1).box, 68, 'system digits are wider than Barlow Condensed, so the Android box makes room for them');
  assert.equal(pinGeometry(12, 2).box, 128);
  assert.equal(pinGeometry(100, 1).box, 84);
  assert.equal(pinGeometry(500, 2).box, 160);
  assert.equal(pinGeometry(1000, 1).box, 101);
  assert.deepEqual(pinGeometry(3, 3.1), pinGeometry(3, 2), 'the text stops growing at 2x, so the pin does too');
  assert.deepEqual(pinGeometry(12, 2, false), {
    box: 48,
    dot: 48,
    ring: 56,
    badge: { left: 35, bottom: 23.5, minWidth: 40, minHeight: 40, paddingHorizontal: 8 },
  });
});

test('the pin draws its agency letter in the dot, hidden from screen readers since the pin is labelled', () => {
  const code = flat(source('app/(tabs)/map.tsx'));
  assert.match(code, /import \{ areaCell, areaGeometry, pinGeometry(?:, \w+)* \} from '\.\.\/\.\.\/textScale';/);
  assert.match(code, /import \{ PinDot \} from '\.\.\/\.\.\/components\/PinDot';/);
  const shared = flat(source('components/PinDot.tsx'));
  assert.match(shared, /import \{ PIN_LETTER \} from '\.\.\/textScale';/);
  assert.match(shared, /import \{ Text \} from '\.\/Text';/, 'the shared Text caps the letter at 2x, as pinGeometry does');
  const dot = shared.slice(shared.indexOf('export function PinDot('), shared.indexOf('const useStyles'));
  assert.match(dot, /export function PinDot\(\{ mark, diameter \}: \{ mark: PinMark; diameter: number \}\)/);
  assert.match(dot, /<View style=\{\[styles\.dot, \{ width: diameter, height: diameter, borderRadius: diameter \/ 2, backgroundColor: colors\[mark\.tone\] \}\]\}>/);
  assert.match(dot, /<Text style=\{styles\.pinLetter\} accessibilityElementsHidden importantForAccessibility="no"> \{mark\.letter\} <\/Text>/);
  assert.match(dot, /\{mark\.glyph \? \( <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"> <Icon name=\{mark\.glyph\} size=\{Math\.round\(diameter \* GLYPH_SHARE\)\} color=\{colors\.onGroup\} \/> <\/View> \) : \(/, 'a work-group dot draws its glyph in onGroup, the ink its contrast is checked with');
  const pin = code.slice(code.indexOf('function Pin('), code.indexOf('function SilentCallout('));
  assert.match(pin, /const count = cluster\.count \?\? 1; const geometry = pinGeometry\(count, fontScale, GROW_PIN_BOX\);/);
  assert.match(pin, /const mark = pinMarkOf\(cluster\.latest\);/);
  assert.match(pin, /const dot = <PinDot mark=\{mark\} diameter=\{geometry\.dot\} \/>;/);
  assert.doesNotMatch(pin, /authorityOf|\.agency\b/, 'the pin reads its mark from pinMarkOf, never straight from the saved agency, which the privacy projection drops');
  assert.match(
    pin,
    /const ring = \{ width: geometry\.ring, height: geometry\.ring, borderRadius: geometry\.ring \/ 2 \};.*<View style=\{\[styles\.ring, ring, \{ borderColor: selected \? colors\.text : 'transparent' \}\]\}>\{dot\}<\/View> \{count > 1 \?/,
  );
  assert.doesNotMatch(pin, /selected \? \(/, 'the ring stays mounted, so selecting a pin never adds a marker child, which iOS would draw over the count');
  const styles = code.slice(code.indexOf('StyleSheet.create('));
  assert.match(styles, / ring: \{ borderWidth: 2, alignItems: 'center', justifyContent: 'center' \},/);
  assert.doesNotMatch(styles, / dot: \{| pinLetter: \{/, 'one dot style, in PinDot');
  assert.doesNotMatch(styles, / selected: \{/);
  assert.match(pin, /<View style=\{\[styles\.pinBox, \{ width: geometry\.box, height: geometry\.box \}\]\}>/);
  assert.match(pin, /\{count > 1 \? \( <View style=\{\[styles\.badge, geometry\.badge\]\}> <Text style=\{styles\.badgeText\}>\{count\}<\/Text> <\/View> \) : null\}/);
  assert.doesNotMatch(pin, /size \+ 4|size \+ 8|backgroundColor: color \}/);
});

test('the legend shows the same lettered dot as the pins, at the single pin size', () => {
  const code = flat(source('app/(tabs)/map.tsx'));
  const summary = code.slice(code.indexOf('function Summary('), code.indexOf('function ', code.indexOf('function Summary(') + 10));
  assert.match(summary, /const \{ fontScale \} = useWindowDimensions\(\);/);
  assert.match(summary, /const legendDot = pinGeometry\(1, fontScale, false\)\.dot;/);
  assert.match(summary, /\{PIN_MARKS\.map\(\(mark\) => \(/);
  assert.match(summary, /<PinDot mark=\{mark\} diameter=\{legendDot\} \/>/);
  assert.match(summary, /const key = pinMarkOf\(cluster\.latest\)\.key;/, 'the legend counts each place under the mark its pin wears');
  assert.doesNotMatch(summary, /<Dot\b|AUTHORITIES|authorityOf/);
});

test('the list rows and the card header wear the same lettered dot as the pins, at the single pin size', () => {
  for (const path of ['components/PlaceList.tsx', 'components/ClusterCard.tsx']) {
    const code = flat(source(path));
    assert.match(code, /import \{ PinDot \} from '\.\/PinDot';/, path);
    assert.match(code, /const \{ fontScale \} = useWindowDimensions\(\);/, path);
    assert.match(code, /const markSize = pinGeometry\(1, fontScale, false\)\.dot;/, path);
    assert.match(code, /const mark = pinMarkOf\((?:item|cluster)\.latest\);|const mark = pinMarkOf\(report\);/, path);
    assert.match(code, /<PinDot mark=\{mark\} diameter=\{markSize\} \/>/, path);
    assert.doesNotMatch(code, /<Dot\b|authorityOf|\.tone\]/, `${path}: no plain colour dot, so colour never carries the agency alone (row 3)`);
  }
});

test('the geometry rests on the badge style, the dot centring and the capped Text it was measured for', () => {
  const code = flat(source('app/(tabs)/map.tsx'));
  const styles = code.slice(code.indexOf('StyleSheet.create('));
  assert.match(code, /import \{ (?:\w+, )*Text(?:, \w+)* \} from '\.\.\/\.\.\/components\/Text';/, 'the shared Text caps the scale at 2, as pinGeometry does');
  assert.doesNotMatch(code, /import \{[^}]*\bText\b[^}]*\} from 'react-native';/);
  assert.match(styles, / badgeText: \{ fontWeight: '600', fontSize: 12, lineHeight: 15, color: colors\.onAccent, textAlign: 'center', fontVariant: figures, \},/, 'BADGE_DIGIT is 0.68 em of 12 pt semibold system digits, the widest SF Pro digit');
  const dot = flat(source('components/PinDot.tsx'));
  assert.doesNotMatch(dot, /import \{[^}]*\bText\b[^}]*\} from 'react-native';/);
  assert.match(dot.slice(dot.indexOf('StyleSheet.create(')), / dot: \{ borderWidth: 2, borderColor: colors\.bg, alignItems: 'center', justifyContent: 'center' \},/, 'the letter sits in the middle of the dot');
});
