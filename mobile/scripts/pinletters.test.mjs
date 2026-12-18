import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const contract = (name) => JSON.parse(readFileSync(join(SRC, '..', '..', 'contracts', name), 'utf8'));
const WORK_GROUPS = contract('work_groups.json');
const CATEGORIES = contract('categories.json').classes;
const AGENCY_TONES = ['authorityPW', 'authorityMTA', 'authorityPUC', 'authorityOther'];
const DIGIT_LOOKALIKES = 'OIQLSZBG';

const ADVANCE_EM = { S: 0.663, T: 0.651, W: 0.996, C: 0.733, O: 0.781 };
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

let hooked = false;

async function categories() {
  if (!hooked) {
    hooked = true;
    registerHooks({
      load(url, context, next) {
        if (url.startsWith('file:') && url.endsWith('.json')) {
          return { format: 'module', source: `export default ${readFileSync(fileURLToPath(url), 'utf8')};`, shortCircuit: true };
        }
        return next(url, context);
      },
    });
  }
  return import('../src/categories.ts');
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

test('each kind-of-work group has its own letter, its initial, found in the code the legend shows, and none points at another group', () => {
  const list = authorities();
  assert.deepEqual(list.map((a) => a.key), ['streets', 'traffic', 'water_sewer', 'cleanliness', 'other']);
  assert.deepEqual(list.map((a) => a.key), WORK_GROUPS.groups.map((group) => group.id), 'the groups and their order come from contracts/work_groups.json');
  assert.deepEqual(list.map((a) => a.name), WORK_GROUPS.groups.map((group) => group.display_name));
  assert.deepEqual(list.map((a) => a.letter), ['S', 'T', 'W', 'C', 'O']);
  assert.equal(new Set(list.map((a) => a.letter)).size, list.length);
  for (const a of list) {
    assert.equal(a.name[0], a.letter, `${a.key}: ${a.letter} is the initial of ${a.name}`);
    assert.ok(a.code.includes(a.letter), `${a.key}: ${a.letter} should appear in ${a.code}`);
    assert.ok(a.short.includes(a.letter), `${a.key}: ${a.letter} should appear in ${a.short}`);
    for (const other of list.filter((o) => o !== a)) {
      const words = `${other.name} ${other.short}`.split(/[^A-Za-z]+/).filter(Boolean);
      assert.ok(!words.some((word) => word[0] === a.letter), `${a.key}: ${a.letter} starts a word in ${other.key}'s name, so it could point there`);
      assert.ok(!other.code.includes(a.letter), `${a.key}: ${a.letter} should not also be in ${other.code}`);
    }
  }
  for (const a of list.filter((a) => !['S', 'O'].includes(a.letter))) {
    assert.ok(!DIGIT_LOOKALIKES.includes(a.letter), `${a.key}: ${a.letter} could be read as a digit next to a count badge`);
  }
  assert.deepEqual(
    list.filter((a) => DIGIT_LOOKALIKES.includes(a.letter)).map((a) => a.letter),
    ['S', 'O'],
    'only the two letters the V2 brief sets, S for Streets and O for Other, look like a digit (5 and 0); the count badge keeps its own fill so they never sit side by side on one colour',
  );
  const names = flat(source('categories.ts'));
  assert.match(names, /export type Authority = \{ key: WorkGroup; code: string; letter: string; name: string; short: string; tone: keyof Colors & `authority\$\{string\}` \};/);
  assert.match(names, /import workGroups from '\.\.\/\.\.\/contracts\/work_groups\.json';/, 'the label to group map is read from the contract, never copied');
  assert.deepEqual(
    list.map((a) => a.tone),
    ['authorityPW', 'authorityMTA', 'authorityPUC', 'authorityPW', 'authorityOther'],
    'each group names its theme token, so pins follow the light or dark scheme; tokens.ts has four agency tones until P3b adds a fifth, so Cleanliness shares the Public Works tone that SF cleaning reports already had',
  );
});

test('every label pins to its group from contracts/work_groups.json, and anything else, an SF agency string included, reads as Other', async () => {
  const { AUTHORITIES, AUTHORITY_COUNT, agencyTitle, agencyUnit, authorityOf } = await categories();
  assert.equal(AUTHORITY_COUNT, 5);
  assert.deepEqual(AUTHORITIES, authorities(), 'the parsed block is the exported list');
  assert.deepEqual(Object.keys(WORK_GROUPS.labels).sort(), CATEGORIES.map((c) => c.label).sort(), 'every one of the 17 labels has a group');
  for (const { label } of CATEGORIES) {
    assert.equal(authorityOf(label).key, WORK_GROUPS.labels[label], label);
  }
  assert.deepEqual(
    Object.fromEntries(AUTHORITIES.map((a) => [a.key, CATEGORIES.filter((c) => authorityOf(c.label) === a).map((c) => c.label).sort()])),
    {
      streets: ['curb_ramp_defect', 'pavement_defect', 'sewer_vent_cover', 'sidewalk_defect'],
      traffic: ['abandoned_vehicle', 'blocked_sidewalk', 'blocking_driveway', 'parked_on_sidewalk', 'traffic_sign'],
      water_sewer: ['sewer_flooding'],
      cleanliness: ['garbage_debris', 'graffiti', 'illegal_posting', 'litter_receptacle'],
      other: ['encampment', 'streetlight', 'tree_issue'],
    },
  );
  for (const stray of ['', 'PW - Street and Sewer Repair', 'MTA - Sign Shop', 'constructor', '__proto__', 'toString', undefined, null]) {
    assert.equal(authorityOf(stray).key, 'other', String(stray));
  }
  assert.equal(agencyTitle('PW - Street and Sewer Repair'), 'SF Public Works', 'the department name still follows the SF agency, not the group');
  assert.equal(agencyTitle('MTA - Sign Shop'), 'SFMTA');
  assert.equal(agencyTitle('PUC - Streetlights'), 'SF Public Utilities');
  assert.equal(agencyTitle('Healthy Streets Operation Center'), 'Healthy Streets Operation Center');
  assert.equal(agencyTitle('constructor - x'), 'constructor - x');
  assert.equal(agencyUnit('PUC - Sewer Ops'), 'Sewer Ops');
  assert.equal(agencyUnit('Healthy Streets Operation Center'), null);
});

test('the letter reads at 4.5:1 or better on every group colour, in both themes', async () => {
  const { TOKENS } = await import('../src/tokens.ts');
  const tones = [...new Set([...AGENCY_TONES, ...authorities().map((a) => a.tone)])];
  assert.deepEqual(tones, AGENCY_TONES, 'every group tone is one of the checked tokens');
  for (const scheme of ['light', 'dark']) {
    const t = TOKENS[scheme];
    for (const tone of tones) {
      assert.match(t[tone] ?? '', /^#[0-9A-F]{6}$/i, `${scheme} ${tone} is a colour`);
      assert.ok(contrast(t.onAuthority, t[tone]) >= 4.5, `${scheme} ${tone}: ${contrast(t.onAuthority, t[tone]).toFixed(2)}`);
    }
  }
  const map = flat(source('app/(tabs)/map.tsx'));
  const styles = map.slice(map.indexOf('StyleSheet.create('));
  assert.match(styles, /pinLetter: \{ fontWeight: '600', fontSize: PIN_LETTER, lineHeight: PIN_LETTER \+ 2, color: colors\.onAuthority, textAlign: 'center', includeFontPadding: false \}/);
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

test('the count badge sits on its own fill, never on a group colour, so S and O are not read as 5 and 0 beside a count', async () => {
  const { TOKENS } = await import('../src/tokens.ts');
  const map = flat(source('app/(tabs)/map.tsx'));
  const styles = map.slice(map.indexOf('StyleSheet.create('));
  assert.match(styles, / badge: \{ position: 'absolute', borderRadius: 999, backgroundColor: colors\.accent,/);
  for (const scheme of ['light', 'dark']) {
    const t = TOKENS[scheme];
    for (const a of authorities()) {
      assert.notEqual(t.accent.toUpperCase(), t[a.tone].toUpperCase(), `${scheme}: the badge fill differs from ${a.key}`);
    }
  }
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
  assert.match(code, /import \{ PIN_LETTER, areaCell, areaGeometry, pinGeometry(?:, \w+)* \} from '\.\.\/\.\.\/textScale';/);
  const dot = code.slice(code.indexOf('function PinDot('), code.indexOf('function Pin('));
  assert.match(dot, /function PinDot\(\{ color, letter, diameter \}: \{ color: string; letter: string; diameter: number \}\)/);
  assert.match(dot, /<View style=\{\[styles\.dot, \{ width: diameter, height: diameter, borderRadius: diameter \/ 2, backgroundColor: color \}\]\}>/);
  assert.match(dot, /<Text style=\{styles\.pinLetter\} accessibilityElementsHidden importantForAccessibility="no"> \{letter\} <\/Text>/);
  const pin = code.slice(code.indexOf('function Pin('), code.indexOf('function SilentCallout('));
  assert.match(pin, /const geometry = pinGeometry\(cluster\.count, fontScale, GROW_PIN_BOX\);/);
  assert.match(pin, /const authority = authorityOf\(cluster\.latest\.agency\);/);
  assert.match(pin, /const dot = <PinDot color=\{colors\[authority\.tone\]\} letter=\{authority\.letter\} diameter=\{geometry\.dot\} \/>;/);
  assert.match(
    pin,
    /const ring = \{ width: geometry\.ring, height: geometry\.ring, borderRadius: geometry\.ring \/ 2 \};.*<View style=\{\[styles\.ring, ring, \{ borderColor: selected \? colors\.text : 'transparent' \}\]\}>\{dot\}<\/View> \{cluster\.count > 1 \?/,
  );
  assert.doesNotMatch(pin, /selected \? \(/, 'the ring stays mounted, so selecting a pin never adds a marker child, which iOS would draw over the count');
  const styles = code.slice(code.indexOf('StyleSheet.create('));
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
  assert.match(summary, /<PinDot color=\{colors\[authority\.tone\]\} letter=\{authority\.letter\} diameter=\{legendDot\} \/>/);
  assert.doesNotMatch(summary, /<Dot color=\{colors\[authority\.tone\]\}/);
});

test('the geometry rests on the badge style, the dot centring and the capped Text it was measured for', () => {
  const code = flat(source('app/(tabs)/map.tsx'));
  const styles = code.slice(code.indexOf('StyleSheet.create('));
  assert.match(code, /import \{ (?:\w+, )*Text(?:, \w+)* \} from '\.\.\/\.\.\/components\/Text';/, 'the shared Text caps the scale at 2, as pinGeometry does');
  assert.doesNotMatch(code, /import \{[^}]*\bText\b[^}]*\} from 'react-native';/);
  assert.match(styles, / badgeText: \{ fontWeight: '600', fontSize: 12, lineHeight: 15, color: colors\.onAccent, textAlign: 'center', fontVariant: figures, \},/, 'BADGE_DIGIT is 0.68 em of 12 pt semibold system digits, the widest SF Pro digit');
  assert.match(styles, / dot: \{ borderWidth: 2, borderColor: colors\.bg, alignItems: 'center', justifyContent: 'center' \},/, 'the letter sits in the middle of the dot');
});
