import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const BADGE_DIGIT_EM = 0.68;
const SCALES = [0.82, 1, Math.fround(1.15), Math.fround(1.3), 1.5, 1.75, 2, 2.35, 3.1];
const COUNTS = [1, 2, 9, 12, 99, 100, 500, 1000, 9999];
const textScale = (scale) => Math.min(2, Math.max(1, Math.round(scale * 100) / 100));
const VIEW_BOX = 24;
const PATH_ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, A: 7, Z: 0 };

function pinGlyphs() {
  const code = flat(source('groupMarks.ts'));
  const block = code.slice(code.indexOf('export const GROUP_MARKS'), code.indexOf('};', code.indexOf('export const GROUP_MARKS')));
  return [...block.matchAll(/(\w+): \{ glyph: '(\w+)', tone: '(\w+)' \}/g)].map(([, group, glyph, tone]) => ({ group, glyph, tone }));
}

function glyphShare() {
  const found = source('components/PinDot.tsx').match(/^const GLYPH_SHARE = ([\d.]+);$/m);
  assert.ok(found, 'PinDot sizes its glyph by GLYPH_SHARE');
  return Number(found[1]);
}

function iconPath(name) {
  const found = source('components/Icon.tsx').match(new RegExp(`\\b${name}: \\(?\\s*<Path\\s+(?:fillRule="evenodd"\\s+)?d="([^"]+)"`));
  assert.ok(found, `${name} is a filled glyph in Icon.tsx`);
  return found[1];
}

function inkPoints(d) {
  const tokens = d.match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)/g);
  const points = [];
  let [x, y, startX, startY, command, at] = [0, 0, 0, 0, '', 0];
  const line = (toX, toY) => {
    for (let step = 1; step <= 16; step += 1) {
      points.push([x + ((toX - x) * step) / 16, y + ((toY - y) * step) / 16]);
    }
    [x, y] = [toX, toY];
  };
  while (at < tokens.length) {
    if (/[A-Za-z]/.test(tokens[at])) {
      command = tokens[at];
      at += 1;
    }
    const upper = command.toUpperCase();
    assert.ok(Object.hasOwn(PATH_ARGS, upper), `path command ${command} is measured`);
    const [ox, oy] = command === upper ? [0, 0] : [x, y];
    const n = tokens.slice(at, at + PATH_ARGS[upper]).map(Number);
    at += PATH_ARGS[upper];
    if (upper === 'Z') {
      line(startX, startY);
    } else if (upper === 'M') {
      [x, y, startX, startY] = [ox + n[0], oy + n[1], ox + n[0], oy + n[1]];
      points.push([x, y]);
      command = command === upper ? 'L' : 'l';
    } else if (upper === 'L') {
      line(ox + n[0], oy + n[1]);
    } else if (upper === 'H') {
      line(ox + n[0], y);
    } else if (upper === 'V') {
      line(x, oy + n[0]);
    } else if (upper === 'C') {
      const [x1, y1, x2, y2, x3, y3] = [ox + n[0], oy + n[1], ox + n[2], oy + n[3], ox + n[4], oy + n[5]];
      for (let step = 1; step <= 64; step += 1) {
        const t = step / 64;
        const u = 1 - t;
        points.push([u ** 3 * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x3, u ** 3 * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y3]);
      }
      [x, y] = [x3, y3];
    } else {
      const [rx, ry, turn, large, sweep] = n;
      const [toX, toY] = [ox + n[5], oy + n[6]];
      assert.ok(rx === ry && turn === 0, 'the glyph arcs are circular');
      const [dx, dy] = [(x - toX) / 2, (y - toY) / 2];
      const r = Math.max(rx, Math.hypot(dx, dy));
      const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (r * r - dx * dx - dy * dy) / (dx * dx + dy * dy)));
      const [cx, cy] = [k * dy + (x + toX) / 2, -k * dx + (y + toY) / 2];
      const from = Math.atan2(y - cy, x - cx);
      let span = Math.atan2(toY - cy, toX - cx) - from;
      if (sweep && span < 0) span += 2 * Math.PI;
      if (!sweep && span > 0) span -= 2 * Math.PI;
      for (let step = 1; step <= 64; step += 1) {
        points.push([cx + r * Math.cos(from + (span * step) / 64), cy + r * Math.sin(from + (span * step) / 64)]);
      }
      [x, y] = [toX, toY];
    }
  }
  return points;
}

function glyphInk() {
  return pinGlyphs().map(({ glyph }) => [glyph, inkPoints(iconPath(glyph))]);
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

test('each work group has its own glyph and its own colour, so no two pins share a mark and no pin carries a letter', async () => {
  const { GROUP_TONES, TOKENS } = await import('../src/tokens.ts');
  const list = pinGlyphs();
  assert.deepEqual(list.map((g) => g.group), ['streets', 'traffic', 'water_sewer', 'cleanliness', 'other']);
  assert.deepEqual(list.map((g) => g.glyph), ['groupStreets', 'groupTraffic', 'groupWater', 'groupCleanliness', 'groupOther']);
  assert.deepEqual(list.map((g) => g.tone), [...GROUP_TONES], 'each group names its theme token, so pins follow the light or dark scheme');
  assert.equal(new Set(list.map((g) => iconPath(g.glyph))).size, list.length, 'every glyph is its own shape');
  const dark = TOKENS.dark;
  assert.ok(contrast(dark.groupStreets, dark.groupCleanliness) < 3, 'dark Streets and Cleanliness differ by hue alone, so only the glyph tells them apart (WCAG 1.4.1)');
  assert.notEqual(iconPath('groupStreets'), iconPath('groupCleanliness'));
  const marks = flat(source('groupMarks.ts'));
  assert.match(marks, /export type GroupTone = keyof Colors & `group\$\{string\}`;/);
  assert.match(marks, /export type GroupMark = \{ glyph: IconName; tone: GroupTone \};/);
  assert.match(flat(source('mapPlace.ts')), /export type PinMark = GroupMark & \{ key: WorkGroup; name: string \};/, 'a mark has a glyph and a group name, and no letter');
  for (const scheme of ['light', 'dark']) {
    assert.equal(Object.hasOwn(TOKENS[scheme], 'onAuthority'), false, `${scheme}: the letter ink went with the letters`);
  }
});

test('the glyph reads at 4.5:1 or better on every kind-of-work colour: white in light mode, black on lighter tones in dark mode', async () => {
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
  const { pinGeometry } = await import('../src/textScale.ts');
  assert.equal(glyphShare(), 0.6);
  assert.equal(pinGeometry(1, 1).dot, 18);
  assert.equal(pinGeometry(1, 2).dot, 36);
  assert.equal(pinGeometry(1, 3.1).dot, 36);
  assert.equal(pinGeometry(3, 1).dot, 24);
  assert.equal(pinGeometry(3, 2).dot, 48);
  assert.equal(pinGeometry(3, 0.82).dot, 24);
  assert.equal(pinGeometry(3, 1).ring, 32);
  assert.equal(pinGeometry(1, 2).ring, 44);
});

test('the glyph fits inside the dot, inside its border, at every text size, and is never smaller than the 10 pt letter it replaced', async () => {
  const { pinGeometry } = await import('../src/textScale.ts');
  const share = glyphShare();
  const ink = glyphInk();
  assert.equal(ink.length, 5, 'the measured ink covers exactly the glyphs in use');
  for (const scale of SCALES) {
    for (const count of COUNTS) {
      const { dot } = pinGeometry(count, scale);
      const size = Math.round(dot * share);
      assert.ok(size >= 10, `count ${count} at ${scale}: a ${size} pt glyph`);
      for (const [glyph, points] of ink) {
        const reach = (Math.max(...points.map(([x, y]) => Math.hypot(x - VIEW_BOX / 2, y - VIEW_BOX / 2))) * size) / VIEW_BOX;
        assert.ok(reach <= dot / 2 - 2, `${glyph}, count ${count} at ${scale}: ${reach.toFixed(2)} vs ${dot / 2 - 2}`);
      }
    }
  }
});

test('the count badge never covers the glyph, on either platform', async () => {
  const { pinGeometry } = await import('../src/textScale.ts');
  const share = glyphShare();
  const ink = glyphInk();
  for (const scale of SCALES) {
    for (const count of COUNTS.filter((n) => n > 1)) {
      for (const grow of [true, false]) {
        const { box, dot, badge } = pinGeometry(count, scale, grow);
        const size = Math.round(dot * share);
        const badgeBottom = VIEW_BOX / 2 + (0.5 * VIEW_BOX) / size;
        for (const [glyph, points] of ink) {
          const right = (Math.max(...points.filter(([, y]) => y <= badgeBottom).map(([x]) => x - VIEW_BOX / 2)) * size) / VIEW_BOX;
          assert.ok(badge.left - box / 2 >= right + 0.5, `${glyph}, count ${count} at ${scale}: badge edge ${badge.left - box / 2} vs glyph ${right.toFixed(2)}`);
        }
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

test('the pin draws its work-group glyph in the dot, hidden from screen readers since the pin is labelled, and no letter', () => {
  const code = flat(source('app/(tabs)/map.tsx'));
  assert.match(code, /import \{ areaCell, areaGeometry, pinGeometry(?:, \w+)* \} from '\.\.\/\.\.\/textScale';/);
  assert.match(code, /import \{ PinDot \} from '\.\.\/\.\.\/components\/PinDot';/);
  assert.doesNotMatch(code, /pinLetter|function PinDot\(/, 'the map draws its dots only through the shared PinDot');
  const shared = flat(source('components/PinDot.tsx'));
  assert.match(shared, /import \{ Icon \} from '\.\/Icon';/);
  assert.doesNotMatch(shared, /PIN_LETTER|pinLetter|onAuthority|mark\.letter|from '\.\/Text'/, 'the agency letter is retired (row 7)');
  const dot = shared.slice(shared.indexOf('export function PinDot('), shared.indexOf('const useStyles'));
  assert.match(dot, /export function PinDot\(\{ mark, diameter \}: \{ mark: PinMark; diameter: number \}\)/);
  assert.match(
    dot,
    /<View style=\{\[styles\.dot, \{ width: diameter, height: diameter, borderRadius: diameter \/ 2, backgroundColor: colors\[mark\.tone\] \}\]\}> <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"> <Icon name=\{mark\.glyph\} size=\{Math\.round\(diameter \* GLYPH_SHARE\)\} color=\{colors\.onGroup\} \/> <\/View> <\/View>/,
    'every dot draws its glyph in onGroup, the ink its contrast is checked with, and grows with the dot',
  );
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

test('the legend shows the same glyph dot as the pins, at the single pin size, with each group named in text', () => {
  const code = flat(source('app/(tabs)/map.tsx'));
  const summary = code.slice(code.indexOf('function Summary('), code.indexOf('function useAppActive('));
  assert.match(summary, /const \{ fontScale \} = useWindowDimensions\(\);/);
  assert.match(summary, /const legendDot = pinGeometry\(1, fontScale, false\)\.dot;/);
  assert.match(summary, /\{PIN_MARKS\.map\(\(mark\) => \(/);
  assert.match(summary, /<PinDot mark=\{mark\} diameter=\{legendDot\} \/>/);
  assert.match(summary, /const key = pinMarkOf\(cluster\.latest\)\.key;/, 'the legend counts each place under the mark its pin wears');
  assert.match(summary, /accessibilityLabel=\{legendLabel\(mark\.name, counts\.get\(mark\.key\) \?\? 0, unknown\.has\(mark\.key\)\)\} > <PinDot mark=\{mark\} diameter=\{legendDot\} \/> <Text style=\{styles\.legendText\}> \{mark\.name\} <Text style=\{styles\.legendCount\}>/, 'the group name sits beside its dot and is spoken with its count');
  assert.doesNotMatch(summary, /<Dot\b|AUTHORITIES|authorityOf|mark\.(?:code|short|letter)\b/);
});

test('each legend chip wraps its group name inside itself at large text, so a long name never runs past the summary', () => {
  const code = flat(source('app/(tabs)/map.tsx'));
  const styles = code.slice(code.indexOf('StyleSheet.create('));
  assert.match(styles, / legend: \{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 \},/, 'the chips wrap onto new lines');
  assert.match(styles, / legendItem: \{[^}]*\bmaxWidth: '100%',[^}]*\},/, 'a chip is never wider than the summary');
  assert.match(styles, / legendText: \{[^}]*\bflexShrink: 1\b[^}]*\},/, 'the name shrinks and wraps inside its chip, beside the fixed dot');
});

test('the list rows and the card header wear the same glyph dot as the pins, at the single pin size, with the group named in text', () => {
  for (const path of ['components/PlaceList.tsx', 'components/ClusterCard.tsx']) {
    const code = flat(source(path));
    assert.match(code, /import \{ PinDot \} from '\.\/PinDot';/, path);
    assert.match(code, /const \{ fontScale \} = useWindowDimensions\(\);/, path);
    assert.match(code, /const markSize = pinGeometry\(1, fontScale, false\)\.dot;/, path);
    assert.match(code, /const mark = pinMarkOf\((?:item|cluster)\.latest\);|const mark = pinMarkOf\(report\);/, path);
    assert.match(code, /<PinDot mark=\{mark\} diameter=\{markSize\} \/>/, path);
    assert.doesNotMatch(code, /<Dot\b|authorityOf|\.tone\]|mark\.(?:kind|code|short|letter)\b/, `${path}: no plain colour dot, so colour never carries the group alone (row 3)`);
  }
  const list = flat(source('components/PlaceList.tsx'));
  assert.match(list, /const tail = placeOrGroup\(item\.latest\);.*const line = \[reports, placeDay\(item\), tail\]\.filter\(Boolean\)\.join\(', '\);/, 'each row names its group in its second line');
  const card = flat(source('components/ClusterCard.tsx'));
  assert.match(card, /<PinDot mark=\{mark\} diameter=\{markSize\} \/> <\/View> <Text ref=\{focusTarget\} accessibilityRole="header" style=\{\[type\.title, styles\.agencyName\]\}> \{title\} <\/Text> <\/View> \{mark\.name === title \? null : <Text style=\{type\.footnote\}>\{mark\.name\}<\/Text>\}/, 'the card names the group under the title, beside the dot, unless the title already is the group');
});

test('the geometry rests on the badge style, the dot centring and the capped Text it was measured for', () => {
  const code = flat(source('app/(tabs)/map.tsx'));
  const styles = code.slice(code.indexOf('StyleSheet.create('));
  assert.match(code, /import \{ (?:\w+, )*Text(?:, \w+)* \} from '\.\.\/\.\.\/components\/Text';/, 'the shared Text caps the scale at 2, as pinGeometry does');
  assert.doesNotMatch(code, /import \{[^}]*\bText\b[^}]*\} from 'react-native';/);
  assert.match(styles, / badgeText: \{ fontWeight: '600', fontSize: 12, lineHeight: 15, color: colors\.onAccent, textAlign: 'center', fontVariant: figures, \},/, 'BADGE_DIGIT is 0.68 em of 12 pt semibold system digits, the widest SF Pro digit');
  const dot = flat(source('components/PinDot.tsx'));
  assert.doesNotMatch(dot, /import \{[^}]*\bText\b[^}]*\} from 'react-native';/);
  assert.match(dot.slice(dot.indexOf('StyleSheet.create(')), / dot: \{ borderWidth: 2, borderColor: colors\.bg, alignItems: 'center', justifyContent: 'center' \},/, 'the glyph sits in the middle of the dot');
});
