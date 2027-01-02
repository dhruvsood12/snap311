import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');

function luminance(hex) {
  const channels = [1, 3, 5]
    .map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const tokens = await import('../src/tokens.ts');
const SCHEMES = ['light', 'dark'];

test('every token is a six-digit hex colour, except the scrim, in both themes', () => {
  for (const scheme of SCHEMES) {
    for (const [name, value] of Object.entries(tokens.TOKENS[scheme])) {
      if (name === 'scrim') {
        assert.match(value, /^rgba\(/);
        continue;
      }
      assert.match(value, /^#[0-9A-F]{6}$/, `${scheme}.${name} = ${value}`);
    }
  }
  assert.deepEqual(Object.keys(tokens.TOKENS.light).sort(), Object.keys(tokens.TOKENS.dark).sort(), 'both themes define the same tokens');
});

test('text tokens reach 4.5:1 on every surface they sit on, in both themes (WCAG 1.4.3)', () => {
  const failures = [];
  for (const scheme of SCHEMES) {
    const t = tokens.TOKENS[scheme];
    for (const fg of tokens.CONTRAST_TEXT) {
      for (const bg of tokens.CONTRAST_GROUNDS) {
        const ratio = contrast(t[fg], t[bg]);
        if (ratio < 4.5) failures.push(`${scheme}: ${fg} on ${bg} = ${ratio.toFixed(2)}`);
      }
    }
    for (const [fg, bg] of tokens.CONTRAST_ON) {
      const ratio = contrast(t[fg], t[bg]);
      if (ratio < 4.5) failures.push(`${scheme}: ${fg} on ${bg} = ${ratio.toFixed(2)}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('UI parts and work-group colours reach 3:1 against the surfaces they sit on, in both themes (WCAG 1.4.11); the agency colours are retired', () => {
  const failures = [];
  for (const scheme of SCHEMES) {
    const t = tokens.TOKENS[scheme];
    assert.deepEqual(Object.keys(t).filter((name) => /authority/i.test(name)), [], `${scheme}: work groups are the one colour code (row 13)`);
    for (const fg of tokens.CONTRAST_UI) {
      for (const bg of tokens.CONTRAST_UI_GROUNDS) {
        const ratio = contrast(t[fg], t[bg]);
        if (ratio < 3) failures.push(`${scheme}: ${fg} on ${bg} = ${ratio.toFixed(2)}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('the pair lists cover every text, fill and group token, so a new token cannot skip the check', () => {
  const t = tokens.TOKENS.dark;
  const checked = new Set([
    ...tokens.CONTRAST_TEXT,
    ...tokens.CONTRAST_GROUNDS,
    ...tokens.CONTRAST_ON.flat(),
    ...tokens.CONTRAST_UI,
    ...tokens.CONTRAST_UI_GROUNDS,
  ]);
  const roles = new Set(['background', 'fill', 'muted', 'faint', 'rule', 'warning', 'warningSoft']);
  const exempt = new Set(['border', 'scrim']);
  const unchecked = Object.keys(t).filter((name) => !checked.has(name) && !roles.has(name) && !exempt.has(name));
  assert.deepEqual(unchecked, [], 'border is a decorative hairline and the scrim is a translucent overlay; everything else is checked');
});

test('the theme follows the phone: app.json is automatic and the hook reads the system scheme, dark first', () => {
  const app = JSON.parse(readFileSync(join(SRC, '..', 'app.json'), 'utf8'));
  assert.equal(app.expo.userInterfaceStyle, 'automatic');
  const theme = source('theme.ts').replace(/\s+/g, ' ');
  assert.match(theme, /export function useTheme\(\): Theme \{ return THEMES\[schemeOf\(useColorScheme\(\)\)\]; \}/);
  assert.match(theme, /export function schemeOf\(system: string \| null \| undefined\): Scheme \{ return system === 'light' \? 'light' : 'dark'; \}/);
});

function sourceFiles() {
  return readdirSync(SRC, { recursive: true })
    .filter((path) => /\.tsx?$/.test(path) && !['tokens.ts', 'theme.ts'].includes(path))
    .map((path) => ({ path, text: source(path) }));
}

test('the accent yellow is only ever a fill; text, icons, borders and spinners use accentText or accentBorder', () => {
  const misuses = [];
  for (const { path, text } of sourceFiles()) {
    for (const match of text.matchAll(/colors\.accent\b(?![A-Za-z])/g)) {
      const before = text.slice(Math.max(0, match.index - 20), match.index);
      if (!/backgroundColor(?::\s*|=\{\s*)$/.test(before)) {
        const line = text.slice(0, match.index).split('\n').length;
        misuses.push(`${path}:${line}`);
      }
    }
  }
  assert.deepEqual(misuses, [], 'light-mode accent is 1.6:1 on white, readable only as a fill under onAccent text');
});

test('no colour literals outside the tokens, except the Android dark map style', () => {
  const literals = [];
  for (const { path, text } of sourceFiles()) {
    let scanned = text;
    if (path === join('app', '(tabs)', 'map.tsx')) {
      const start = scanned.indexOf('function androidMapStyle(');
      assert.ok(start >= 0, 'map.tsx keeps its Android map style in one function');
      scanned = scanned.slice(0, start) + scanned.slice(scanned.indexOf('\n}\n', start));
    }
    for (const match of scanned.matchAll(/['"]#[0-9A-Fa-f]{3,8}['"]|rgba?\(/g)) {
      const line = scanned.slice(0, match.index).split('\n').length;
      literals.push(`${path}:${line} ${match[0]}`);
    }
  }
  assert.deepEqual(literals, [], 'a literal colour stays the same in both themes, so it is checked by nothing');
});

test('the iOS map follows the phone through UIKit, not a prop update after mount', () => {
  const map = source(join('app', '(tabs)', 'map.tsx')).replace(/\s+/g, ' ');
  assert.doesNotMatch(map, /userInterfaceStyle=/, 'left out, react-native-maps sends "system" and MapKit follows the phone; a style prop updated while the map was off screen once left the tiles light in dark mode');
  assert.match(map, /customMapStyle=\{Platform\.OS === 'android' \? androidMapStyle\(scheme, colors\) : undefined\}/, 'Android styles its map from the scheme');
});

test('no screen pins the keyboard to one appearance; the shared TextInput follows the scheme', () => {
  const pinned = [];
  for (const { path, text } of sourceFiles()) {
    for (const match of text.matchAll(/keyboardAppearance=(?!\{scheme\})/g)) {
      pinned.push(`${path}:${text.slice(0, match.index).split('\n').length}`);
    }
  }
  assert.deepEqual(pinned, [], 'a dark keyboard under a light screen');
  assert.match(source(join('components', 'Text.tsx')), /keyboardAppearance=\{scheme\}/);
});

test('the selected tint keeps its bar and pin dots readable: 3:1 for accentBorder and the work-group tones on accentSoft and pressed', () => {
  const failures = [];
  for (const scheme of SCHEMES) {
    const t = tokens.TOKENS[scheme];
    const parts = ['accentBorder', ...tokens.GROUP_TONES];
    for (const part of parts) {
      for (const ground of ['accentSoft', 'pressed']) {
        if (part === 'accentBorder' && ground === 'pressed') continue;
        const ratio = contrast(t[part], t[ground]);
        if (ratio < 3) failures.push(`${scheme} ${part} on ${ground} ${ratio.toFixed(2)}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('the design lane files use plain punctuation, not a middle dot, between parts of a line', () => {
  const files = [
    join('app', '(tabs)', 'map.tsx'),
    join('app', '(tabs)', 'about.tsx'),
    join('app', 'welcome.tsx'),
    join('components', 'AddressEntry.tsx'),
    join('components', 'AddToMap.tsx'),
    join('components', 'ClusterCard.tsx'),
    join('components', 'PlaceList.tsx'),
    join('components', 'ui.tsx'),
    'a11yText.ts',
  ];
  const middleDot = String.fromCharCode(0xb7);
  const escaped = String.fromCharCode(92) + 'u00b7';
  const dots = [];
  for (const path of files) {
    const text = source(path);
    for (const needle of [middleDot, escaped]) {
      let at = text.indexOf(needle);
      while (at >= 0) {
        dots.push(`${path}:${text.slice(0, at).split('\n').length}`);
        at = text.indexOf(needle, at + 1);
      }
    }
  }
  assert.deepEqual(dots, []);
  const map = source(join('app', '(tabs)', 'map.tsx')).replace(/\s+/g, ' ');
  assert.ok(map.includes('{totalsNoun(tally)} in </Text>'), 'the totals read "7 reports in 5 places"');
});

test('the V2 palette: raspberry tint, a black primary button that turns white in dark mode, and secondary text at 4.5:1', () => {
  const { light, dark } = tokens.TOKENS;
  assert.equal(light.tint, '#C81E5B');
  assert.equal(dark.tint, '#FF6B9D');
  assert.equal(light.accentText, light.tint);
  assert.equal(dark.accentText, dark.tint);
  assert.deepEqual([light.accent, light.onAccent], ['#000000', '#FFFFFF']);
  assert.deepEqual([dark.accent, dark.onAccent], ['#FFFFFF', '#000000']);
  for (const scheme of SCHEMES) {
    const t = tokens.TOKENS[scheme];
    for (const fg of ['textMuted', 'textFaint']) {
      for (const bg of ['bg', 'grouped', 'surface', 'raised', 'pressed', 'glass']) {
        const ratio = contrast(t[fg], t[bg]);
        assert.ok(ratio >= 4.5, `${scheme}: ${fg} on ${bg} = ${ratio.toFixed(2)}`);
      }
    }
  }
});

test('the kind-of-work tones and the tint are in the checked lists: 4.5:1 under their glyph, 3:1 on every surface and on the glass token at full opacity', () => {
  for (const tone of tokens.GROUP_TONES) {
    assert.ok(tokens.CONTRAST_ON.some(([fg, bg]) => fg === 'onGroup' && bg === tone), `${tone} under onGroup`);
    assert.ok(tokens.CONTRAST_UI.includes(tone), `${tone} as a UI part`);
  }
  assert.ok(tokens.CONTRAST_ON.some(([fg, bg]) => fg === 'onTint' && bg === 'tint'));
  for (const ground of ['grouped', 'glass']) {
    assert.ok(tokens.CONTRAST_GROUNDS.includes(ground), `text is checked on ${ground}`);
    assert.ok(tokens.CONTRAST_UI_GROUNDS.includes(ground), `UI parts are checked on ${ground}`);
  }
  assert.match(tokens.TOKENS.light.glass, /^#[0-9A-F]{6}$/, 'the lists check glass as an opaque colour; what shows through the 0.84 fill is not checked here, so glass sits only on a solid ground (see the glass call-site guard)');
});

test('the selected tint and a pressed row keep the kind-of-work dots readable: 3:1 on accentSoft and on pressed, in both themes', () => {
  const failures = [];
  for (const scheme of SCHEMES) {
    const t = tokens.TOKENS[scheme];
    for (const tone of tokens.GROUP_TONES) {
      for (const ground of ['accentSoft', 'pressed']) {
        const ratio = contrast(t[tone], t[ground]);
        if (ratio < 3) failures.push(`${scheme} ${tone} on ${ground} ${ratio.toFixed(2)}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('the foundation keeps the system font and the iOS type scale', () => {
  const theme = source('theme.ts');
  assert.doesNotMatch(theme.replace(/mono: \{ fontFamily: fonts\.mono/, ''), /fontFamily/, 'only the mono style names a family');
  const flat = theme.replace(/\s+/g, ' ');
  for (const style of [
    "largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: '700'",
    "title1: { fontSize: 28, lineHeight: 34",
    "title2: { fontSize: 22, lineHeight: 28",
    "title3: { fontSize: 20, lineHeight: 25",
    "headline: { fontSize: 17, lineHeight: 22, fontWeight: '600'",
    'bodyLarge: { fontSize: 17, lineHeight: 22',
    'callout: { fontSize: 16, lineHeight: 21',
    'subhead: { fontSize: 15, lineHeight: 20',
    'footnote: { fontSize: 13, lineHeight: 18',
    'caption1: { fontSize: 12, lineHeight: 16',
    'caption2: { fontSize: 11, lineHeight: 13',
  ]) {
    assert.ok(flat.includes(style), style);
  }
  assert.match(flat, /export const radius = \{ sm: 10, md: 16, lg: 22, control: 26, sheet: 34 \};/);
});

test('the tinted secondary button: tint label on the soft tint at 4.5:1, inside a 1 pt tint border at 3:1, in both themes', () => {
  const ui = source(join('components', 'ui.tsx')).replace(/\s+/g, ' ');
  assert.match(ui, /secondaryTinted: \{ borderColor: colors\.accentBorder, backgroundColor: colors\.accentSoft \},/);
  assert.match(ui, /secondaryTextTinted: \{ color: colors\.accentText \},/);
  assert.match(ui, /function tintedInk\(colors: Colors\) \{ return \{ \.\.\.colors, text: colors\.accentText \}; \}/, 'the icon and spinner take the label colour');
  assert.match(ui, /secondary: \{[^}]*borderWidth: 1,/, 'the tinted variant keeps the 1 pt border of the base style');
  for (const scheme of SCHEMES) {
    const t = tokens.TOKENS[scheme];
    const label = contrast(t.accentText, t.accentSoft);
    assert.ok(label >= 4.5, `${scheme}: label ${label.toFixed(2)}`);
    for (const ground of ['accentSoft', 'bg', 'grouped', 'surface', 'raised']) {
      const edge = contrast(t.accentBorder, t[ground]);
      assert.ok(edge >= 3, `${scheme}: border on ${ground} ${edge.toFixed(2)}`);
    }
  }
});

test('a list row with a leading icon starts its separator after the icon', () => {
  const ui = source(join('components', 'ui.tsx')).replace(/\s+/g, ' ');
  assert.match(ui, /\{last \? null : <View style=\{\[styles\.listRowRule, leading \? styles\.listRowRuleAfterIcon : null\]\} \/>\}/);
  assert.match(ui, /listRowRuleAfterIcon: \{ left: space\.margin \+ LEADING_ICON \+ LEADING_GAP \},/);
  assert.match(ui, /export const LEADING_ICON = 40; const LEADING_GAP = 12;/, '16 + 40 + 12 = 68 pt');
});

test('the destructive button is as tall as the primary button', () => {
  const ui = source(join('components', 'ui.tsx')).replace(/\s+/g, ' ');
  const body = ui.slice(ui.indexOf('export function DestructiveButton('), ui.indexOf('export function SecondaryButton('));
  assert.match(body, /height = control\.primary,/);
  assert.match(source('theme.ts'), /export const control = \{ primary: 52,/);
});

test('glass is checked as an opaque colour, so it may only sit on a solid ground: the tab capsule on its dock', () => {
  const allowed = { [join('components', 'ui.tsx')]: 1, [join('components', 'TabBar.tsx')]: 1 };
  const uses = {};
  const placed = [];
  for (const path of readdirSync(SRC, { recursive: true }).filter((name) => /\.tsx?$/.test(name))) {
    const text = source(path);
    const count = (text.match(/colors\.glass\b/g) ?? []).length;
    if (count) uses[path] = count;
    for (const match of text.matchAll(/<Glass\b|glassOpacity/g)) {
      if (![join('components', 'ui.tsx'), join('components', 'TabBar.tsx'), 'theme.ts'].includes(path)) {
        placed.push(`${path}:${text.slice(0, match.index).split('\n').length}`);
      }
    }
  }
  assert.deepEqual(uses, allowed, 'the glass token is read once by the Glass primitive and once by the tab capsule');
  assert.deepEqual(placed, [], 'a screen that puts Glass over a photo or the map first needs composite contrast tests for the 0.84 fill over its darkest and lightest underlay');
  const bar = source(join('components', 'TabBar.tsx')).replace(/\s+/g, ' ');
  assert.match(bar, /<View style=\{\[styles\.dock, \{ paddingBottom: insets\.bottom, backgroundColor: page\?\.backgroundColor \?\? colors\.background \}\]\}> <View style=\{styles\.capsule\}> <View style=\{styles\.glass\} \/>/, 'the glass layer sits inside the dock');
});

test('the area behind the tab bar has the colour of the page it stands on, so About shows no white band (#345)', async () => {
  const { renderApp, screen } = await import('./renderApp.mjs');
  const { stubModule } = await import('./appModules.mjs');
  let layout;
  const Tabs = Object.assign((props) => ((layout = props), null), { Screen: () => null });
  stubModule('expo-router', { ...globalThis.__appStubs['expo-router'], Redirect: () => null, Tabs });
  stubModule('expo-constants', { default: { expoConfig: null } });
  stubModule('react-native-safe-area-context', { SafeAreaView: (props) => createElement('div', { 'data-bg': Object.assign({}, ...[props.style].flat()).backgroundColor }, props.children) });
  stubModule('../../welcomeStore', { welcome: { shouldShow: () => false } });
  const saved = screen.scheme;
  try {
    for (const scheme of SCHEMES) {
      screen.scheme = scheme;
      await renderApp('app/(tabs)/_layout.tsx', 'default');
      const tabs = layout.children.map(({ props }) => ({ name: props.name, options: { ...layout.screenOptions, ...props.options } }));
      assert.deepEqual(tabs.map(({ name }) => name), ['index', 'map', 'about']);
      const about = (await renderApp('app/(tabs)/about.tsx', 'default')).match(/^<div[^>]*data-bg="([^"]+)"/)[1];
      const plain = tokens.TOKENS[scheme].bg;
      for (const [at, page] of [plain, plain, about].entries()) {
        const bar = await renderApp('components/TabBar.tsx', 'TabBar', {
          state: { index: at, routes: tabs.map(({ name }) => ({ key: name, name })) },
          descriptors: Object.fromEntries(tabs.map(({ name, options }) => [name, { options }])),
          emitter: { emit: () => ({}) },
          navigateToTab() {},
          insets: { bottom: 34 },
        });
        assert.equal(bar.match(/^<div[^>]*data-bg="([^"]+)"/)[1], page, `${scheme}: the bar on ${tabs[at].name}`);
        assert.equal(tabs[at].options.sceneStyle.backgroundColor, page, `${scheme}: the page under ${tabs[at].name}`);
      }
      assert.equal(about, tokens.TOKENS[scheme].grouped);
    }
  } finally {
    screen.scheme = saved;
  }
});

test('the words on the tab capsule stay readable with the grey of About showing through its glass', async () => {
  const theme = source('theme.ts');
  const alpha = Number(theme.match(/const GLASS_OPACITY = ([\d.]+);/)[1]);
  const mix = (over, under, alpha) =>
    `#${[1, 3, 5].map((at) => Math.round(parseInt(over.slice(at, at + 2), 16) * alpha + parseInt(under.slice(at, at + 2), 16) * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`;
  for (const scheme of SCHEMES) {
    const t = tokens.TOKENS[scheme];
    const ground = mix(t.glass, t.grouped, alpha);
    assert.ok(contrast(t.text, ground) >= 4.5, `${scheme}: ${contrast(t.text, ground).toFixed(2)}`);
    assert.ok(contrast(t.accentText, t.raised) >= 4.5, `${scheme}: the selected tab stands on its own solid patch`);
  }
});

test('the design nits: a firmer light border, a dark destructive fill that holds on a pressed row, and no control under 48', () => {
  const { light, dark } = tokens.TOKENS;
  assert.equal(light.borderStrong, '#848489');
  assert.ok(contrast(light.borderStrong, light.pressed) >= 3, `light borderStrong on pressed ${contrast(light.borderStrong, light.pressed).toFixed(2)}`);
  assert.ok(contrast(dark.dangerFill, dark.pressed) >= 3, `dark dangerFill on pressed ${contrast(dark.dangerFill, dark.pressed).toFixed(2)}`);
  assert.ok(tokens.CONTRAST_UI_GROUNDS.includes('pressed'), 'every UI part is checked on pressed');
  const ui = source(join('components', 'ui.tsx')).replace(/\s+/g, ' ');
  assert.doesNotMatch(ui, /export function Chip\(/, 'the selectable Chip had no reader and is gone; the map legend chip marks nothing selected');
  const sizes = source('theme.ts').match(/export const control = \{([^}]*)\}/)?.[1] ?? '';
  const values = [...sizes.matchAll(/: (\d+)/g)].map((match) => Number(match[1]));
  assert.ok(values.length >= 3 && Math.min(...values) >= 48, `control sizes ${values.join(', ')}`);
});

test('the grouped card has a visible hairline edge in the separator colour, lighter than a control outline', () => {
  const ui = source(join('components', 'ui.tsx')).replace(/\s+/g, ' ');
  assert.match(ui, /<View style=\{\[styles\.card, styles\.groupedEdge, style\]\}>/);
  assert.match(ui, /groupedEdge: \{ borderWidth: hairline, borderColor: colors\.border \},/);
  const { light, dark } = tokens.TOKENS;
  assert.ok(contrast(light.border, light.surface) >= 1.5, 'light border on surface');
  assert.ok(contrast(light.border, light.bg) >= 1.5, 'light border on bg');
  assert.ok(contrast(dark.border, dark.surface) >= 1.4, 'dark border on surface');
  for (const t of [light, dark]) {
    assert.ok(contrast(t.border, t.surface) < contrast(t.borderStrong, t.surface), 'lighter than a control outline');
  }
  assert.ok(contrast(dark.surface, dark.bg) >= 1.2, 'dark card stays distinct from the screen');
});
