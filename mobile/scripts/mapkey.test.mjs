import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as layout from '../src/mapLayout.ts';
import { STACK_SCALE, textScale } from '../src/textScale.ts';
import { appModule, fixture } from './appModules.mjs';
import { dots, labels, liveApp, presses, renderApp, screen, shownText } from './renderApp.mjs';
import { closedSummaryHeight, tabBarHeight } from './screenModel.mjs';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const V1 = fixture('mapClusters.v1.json');
const PUBLIC = fixture('mapClusters.public.json');
const NOW = PUBLIC.now;
const BELOW = [0.82, 1, 1.29];
const FROM = [Math.fround(1.3), STACK_SCALE, 1.5, 2, 3.1];
const CHIPS = ['Streets and sidewalks, 3 reports', 'Traffic and parking, 1 report', 'Water and sewer, 0 reports', 'Cleanliness, 2 reports', 'Other, 1 report'];

async function map(data = V1.clusters, fontScale = 1) {
  const realNow = Date.now;
  const saved = { ...screen };
  Date.now = () => NOW;
  screen.clusters = data;
  screen.fontScale = fontScale;
  try {
    return await renderApp('app/(tabs)/map.tsx', 'default');
  } finally {
    Date.now = realNow;
    Object.assign(screen, saved);
  }
}

const summaryOf = (html) => html.slice(0, html.lastIndexOf('<div', html.indexOf('data-map="true"')));

function element(html, label) {
  const at = html.indexOf(`data-label="${label}"`);
  if (at < 0) {
    return null;
  }
  const tag = html.slice(html.lastIndexOf('<', at), html.indexOf('>', at));
  return Object.fromEntries([...tag.matchAll(/data-([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
}

function subtree(html, at) {
  const start = html.lastIndexOf('<div', at);
  const tags = /<div\b|<\/div>/g;
  tags.lastIndex = start;
  let depth = 0;
  for (let found = tags.exec(html); found; found = tags.exec(html)) {
    depth += found[0] === '</div>' ? -1 : 1;
    if (depth === 0) {
      return html.slice(start, found.index + 6);
    }
  }
  return html.slice(start);
}

async function setKey(open, fontScale = 1) {
  const html = await map(V1.clusters, fontScale);
  const shown = element(html, 'Hide key') !== null;
  if (shown !== open) {
    presses.get(shown ? 'Hide key' : 'Show key')();
  }
}

function freshKeyModule() {
  const js = ts.transpileModule(source('mapKey.ts').replace(/^import .*$/gm, ''), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  new Function('module', 'exports', 'STACK_SCALE', 'textScale', js)(module, module.exports, STACK_SCALE, textScale);
  return module.exports;
}

async function summaryHost(fontScale) {
  const file = ts.createSourceFile('map.tsx', source('app/(tabs)/map.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const pick = (name) => {
    const find = (node) => (ts.isFunctionDeclaration(node) && node.name?.text === name ? node : ts.forEachChild(node, find));
    const node = find(file);
    assert.ok(node, `no ${name} in map.tsx`);
    return node.getText(file);
  };
  const js = ts.transpile(`${pick('plural')}\n${pick('Summary')}\nreturn Summary;`, { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React });
  const key = freshKeyModule();
  const place = await appModule('mapPlace.ts');
  const texts = await appModule('a11yText.ts');
  const scale = await appModule('textScale.ts');
  const anything = new Proxy({}, { get: () => ({}) });
  let state = 0;
  let renders = 0;
  const deps = {
    React: { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }), Fragment: 'Fragment' },
    useReducer: (reducer) => [
      state,
      () => {
        const next = reducer(state);
        if (!Object.is(next, state)) {
          state = next;
          renders += 1;
        }
      },
    ],
    useStyles: () => anything,
    useTheme: () => ({ colors: anything, type: anything }),
    useWindowDimensions: () => ({ fontScale }),
    keyStacked: key.keyStacked,
    keyShown: key.keyShown,
    chooseKey: key.chooseKey,
    HIDE_KEY: key.HIDE_KEY,
    SHOW_KEY: key.SHOW_KEY,
    pinGeometry: scale.pinGeometry,
    textScale: scale.textScale,
    CHROME_FONT_SCALE: 2,
    placeSetName: place.placeSetName,
    mapRadius: place.mapRadius,
    pinMarkOf: place.pinMarkOf,
    PIN_MARKS: place.PIN_MARKS,
    legendLabel: texts.legendLabel,
    floorCount: texts.floorCount,
    AT_LEAST: texts.AT_LEAST,
    reportTally: texts.reportTally,
    demoShareText: texts.demoShareText,
    totalsNoun: texts.totalsNoun,
    demoKeyText: texts.demoKeyText,
    Icon: 'Icon',
    Text: 'Text',
    View: 'View',
    Pressable: 'Pressable',
    ScrollView: 'ScrollView',
    TextLink: 'TextLink',
    PinDot: 'PinDot',
  };
  const Summary = new Function(...Object.keys(deps), js)(...Object.values(deps));
  const props = { clusters: place.readPlaces(V1.clusters), top: 0, header: { current: null }, list: false, compact: false, maxHeight: null, onToggle() {}, onHeight() {} };
  const find = (node, type) =>
    !node || typeof node !== 'object' ? null : node.type === type ? node : ((node.children ?? []).map((child) => find(child, type)).find(Boolean) ?? null);
  return { render: () => Summary(props), renders: () => renders, find };
}

test('pressing the toggle updates the summary\'s own state, so React draws the new label and key in place, with no remount', async () => {
  for (const [fontScale, first, then] of [[1, 'Hide key', 'Show key'], [2, 'Show key', 'Hide key']]) {
    const host = await summaryHost(fontScale);
    const before = host.render();
    const toggle = host.find(before, 'TextLink');
    assert.equal(toggle.props.label, first, `${fontScale}`);
    toggle.props.onPress();
    assert.equal(host.renders(), 1, `${fontScale}: one press asks for one redraw of the same summary`);
    const after = host.render();
    assert.equal(host.find(after, 'TextLink').props.label, then, `${fontScale}`);
    assert.equal(host.find(after, 'TextLink').props.accessibilityState.expanded, then === 'Hide key', `${fontScale}`);
    assert.equal(host.find(after, 'ScrollView') !== null, then === 'Hide key', `${fontScale}: the key opens or closes with the label`);
    host.find(after, 'TextLink').props.onPress();
    assert.equal(host.renders(), 2, `${fontScale}: and the next press asks again`);
    assert.equal(host.find(host.render(), 'TextLink').props.label, first, `${fontScale}`);
  }
});

test('the key opens by default below STACK_SCALE and starts closed from STACK_SCALE up, Android\'s 1.3 just under it included', async () => {
  for (const fontScale of BELOW) {
    const summary = summaryOf(await map(V1.clusters, fontScale));
    assert.deepEqual(element(summary, 'Hide key')?.expanded, 'true', `${fontScale}: open`);
    assert.equal(element(summary, 'Show key'), null, `${fontScale}`);
    assert.deepEqual(labels(summary).slice(2), CHIPS, `${fontScale}: the chips show`);
  }
  for (const fontScale of FROM) {
    const summary = summaryOf(await map(V1.clusters, fontScale));
    assert.deepEqual(element(summary, 'Show key')?.expanded, 'false', `${fontScale}: closed`);
    assert.equal(element(summary, 'Hide key'), null, `${fontScale}`);
    assert.deepEqual(labels(summary), ['Show places as a list', 'Show key'], `${fontScale}: no chip`);
  }
  const fresh = freshKeyModule();
  assert.deepEqual(BELOW.map(fresh.keyShown), BELOW.map(() => true));
  assert.deepEqual(FROM.map(fresh.keyShown), FROM.map(() => false));
});

test('the resident\'s choice holds for the session across remounts, tabs and text sizes, and a new app start takes the default again', async () => {
  assert.ok(element(await map(V1.clusters, 1), 'Hide key'), 'open by default at 1x');
  presses.get('Hide key')();
  for (const fontScale of [1, 2, 0.82]) {
    const summary = summaryOf(await map(V1.clusters, fontScale));
    assert.equal(element(summary, 'Show key')?.expanded, 'false', `${fontScale}: still closed after a remount`);
    assert.deepEqual(dots(summary), [], `${fontScale}`);
  }
  presses.get('Show key')();
  for (const fontScale of [2, 3.1, 1]) {
    const summary = summaryOf(await map(PUBLIC.clusters, fontScale));
    assert.equal(element(summary, 'Hide key')?.expanded, 'true', `${fontScale}: still open after a remount, even from STACK_SCALE`);
    assert.equal(dots(summary).length, 5, `${fontScale}`);
  }
  const fresh = freshKeyModule();
  assert.equal(fresh.keyShown(1), true, 'a new app start forgets the choice');
  assert.equal(fresh.keyShown(2), false);
  fresh.chooseKey(true);
  assert.equal(fresh.keyShown(2), true);
  const code = source('mapKey.ts');
  assert.match(code, /^let chosen: boolean \| null = null;$/m, 'the choice lives in module state and starts unset');
  assert.deepEqual([...code.matchAll(/^import .*$/gm)].map(([line]) => line), ["import { STACK_SCALE, textScale } from './textScale';"], 'nothing stores it past the session');
  const mapCode = flat(source('app/(tabs)/map.tsx'));
  assert.match(mapCode, /import \{ HIDE_KEY, SHOW_KEY, chooseKey, keyShown, keyStacked \} from '\.\.\/\.\.\/mapKey';/);
});

test('a closed key keeps the header, the totals and the toggle, and draws no glyph dot and no note', async () => {
  await setKey(false);
  for (const [data, totals] of [[V1.clusters, '7 reports in 4 places'], [PUBLIC.clusters, '8 reports in 5 places']]) {
    for (const fontScale of [1, 2]) {
      const summary = summaryOf(await map(data, fontScale));
      assert.equal(shownText(summary), `San Francisco List ${totals} Show key`, `${fontScale}`);
      assert.deepEqual(dots(summary), [], `${fontScale}: no PinDot at all`);
      assert.doesNotMatch(summary, /data-scroll|Number on a pin/, `${fontScale}`);
    }
  }
  const code = flat(source('app/(tabs)/map.tsx'));
  const body = code.slice(code.indexOf('function Summary('), code.indexOf('function useAppActive('));
  assert.equal(body.split('<PinDot').length - 1, 1, 'the one PinDot in the Summary is the chip dot inside the key');
  assert.ok(body.indexOf('{keyOpen ? ( <ScrollView') < body.indexOf('<PinDot'), 'and it renders only while the key is open');
});

test('the toggle is a 48 pt button that names its action and says whether the key is expanded, with no animation', async () => {
  for (const open of [true, false]) {
    await setKey(open);
    for (const fontScale of [1, 2]) {
      const summary = summaryOf(await map(V1.clusters, fontScale));
      const label = open ? 'Hide key' : 'Show key';
      const toggle = element(summary, label);
      assert.ok(toggle, `${open} ${fontScale}`);
      assert.equal(toggle.role, 'button');
      assert.equal(toggle.expanded, String(open));
      assert.ok(Number(toggle.minh) >= 48 && Number(toggle.minw) >= 48, `${open} ${fontScale}: ${toggle.minh} x ${toggle.minw}`);
      assert.match(shownText(subtree(summary, summary.indexOf(`data-label="${label}"`))), new RegExp(`^${label}$`), 'the visible text is the label');
    }
  }
  const code = flat(source('app/(tabs)/map.tsx'));
  const body = code.slice(code.indexOf('function Summary('), code.indexOf('function useAppActive('));
  assert.match(body, /<TextLink label=\{keyOpen \? HIDE_KEY : SHOW_KEY\} accessibilityLabel=\{keyOpen \? HIDE_KEY : SHOW_KEY\} accessibilityState=\{\{ expanded: keyOpen \}\} onPress=\{toggleKey\} style=\{styles\.keyText\} \/>/, 'TextLink also offers Android\'s expand and collapse actions');
  assert.doesNotMatch(body, /Animated|LayoutAnimation|animation/, 'the key opens and closes with no motion');
  assert.match(source('mapKey.ts'), /export const SHOW_KEY = 'Show key';\nexport const HIDE_KEY = 'Hide key';/);
});

test('each legend chip is one screen reader element that names its group and count, and its dot and text are not read again', async () => {
  await setKey(true);
  for (const [data, chips] of [[V1.clusters, CHIPS], [PUBLIC.clusters, ['Streets and sidewalks, 3 reports', 'Traffic and parking, 2 reports', 'Water and sewer, 1 report', 'Cleanliness, 1 report', 'Other, 1 report']]]) {
    const summary = summaryOf(await map(data, 1));
    const found = [...summary.matchAll(/<div data-label="([^"]*)"[^>]*>/g)].filter(([tag]) => !tag.includes('data-role')).map(([tag, label]) => [label, /data-accessible="true"/.test(tag)]);
    assert.deepEqual(found, chips.map((chip) => [chip, true]));
    for (const chip of chips) {
      const inner = subtree(summary, summary.indexOf(`data-label="${chip}"`));
      assert.equal(labels(inner).length, 1, `${chip}: nothing inside it is labelled again`);
      assert.match(inner, /<div data-hidden="true"><svg/, `${chip}: its glyph is hidden`);
    }
  }
});

test('open, the summary is capped at the space above the tab bar, and the chips and note scroll under the toggle row', async () => {
  assert.equal(layout.summaryMax(0, 47, 112), null, 'before the screen is measured nothing is capped');
  assert.equal(layout.summaryMax(10, 24, 112), 0, 'a screen shorter than its insets caps the card at 0, never at a negative height');
  assert.equal(layout.summaryMax(36, 24, 112), 0);
  assert.equal(layout.summaryMax(37, 24, 112), 1);
  for (const [width, height, top, bottom] of [[360, 640, 24, 0], [375, 667, 20, 0], [390, 844, 47, 34]]) {
    for (const fontScale of [1, 2]) {
      const screenAbove = height - tabBarHeight(fontScale, bottom);
      const cap = layout.summaryMax(screenAbove, top, closedSummaryHeight(fontScale));
      assert.equal(top + 4 + cap + 8, screenAbove - layout.MIN_LIST_PT, `${width}x${height} at ${fontScale}: the card leaves the shortest map or list above the tab bar (#219)`);
      assert.ok(cap > 0);
    }
  }
  assert.equal(layout.summaryMax(640 - tabBarHeight(2, 0), 24, closedSummaryHeight(2)), 640 - 110 - 24 - 12 - 72, 'a 360x640 phone at 2x leaves 422 pt for the open summary');
  const code = flat(source('app/(tabs)/map.tsx'));
  assert.match(code, /<Summary[^>]*maxHeight=\{summaryMax\(screenHeight, insets\.top, closedSummaryHeight\)\}/, 'the screen height is measured above the tab bar, which the tabs layout places below the scene');
  const body = code.slice(code.indexOf('function Summary('), code.indexOf('function useAppActive('));
  assert.match(body, /style=\{\[styles\.summary, \{ top: top \+ 4 \}, keyOpen && maxHeight !== null && \{ maxHeight \}\]\}/, 'the cap applies only while the key is open');
  assert.match(code, / key: \{ flexGrow: 0 \},/, 'the key scrolls inside the capped card instead of pushing it taller');
  await setKey(true);
  for (const [data, note] of [[V1.clusters, 75], [PUBLIC.clusters, 160]]) {
    for (const fontScale of [1, 2]) {
      const summary = summaryOf(await map(data, fontScale));
      const at = summary.indexOf('data-scroll="true"');
      assert.ok(at > 0, `${fontScale}: the key is a ScrollView`);
      const key = subtree(summary, at);
      assert.equal(dots(key).length, 5, `${fontScale}: every chip is inside it`);
      assert.match(shownText(key), new RegExp(`Number on a pin = reports within ${note} m\\. A ring groups nearby places; tap it to zoom in\\.$`), `${fontScale}: the note too`);
      assert.ok(summary.indexOf('data-label="Hide key"') < at && !key.includes('Hide key'), `${fontScale}: the toggle sits above the ScrollView, so it never scrolls away`);
    }
  }
});

test('from STACK_SCALE a hairline rule tops the open key, as in the mock; below it there is none', async () => {
  await setKey(true);
  for (const fontScale of [...BELOW, ...FROM]) {
    const summary = summaryOf(await map(V1.clusters, fontScale));
    const at = summary.indexOf('data-scroll="true"');
    assert.ok(at > 0, `${fontScale}: the key is open`);
    const tag = summary.slice(summary.lastIndexOf('<div', at), summary.indexOf('>', at));
    assert.equal(/data-rule="true"/.test(tag), fontScale >= STACK_SCALE || fontScale === Math.fround(1.3), `${fontScale}: ${tag}`);
  }
  const code = flat(source('app/(tabs)/map.tsx'));
  assert.match(code, / keyRule: \{ borderTopWidth: hairline, borderTopColor: colors\.border \},/, 'the rule is a hairline in the border colour');
});

test('the screen reader meets the header, Map/List, the totals, the toggle, then the chips and the note, and the toggle keeps its place when pressed', async () => {
  await setKey(true);
  const open = summaryOf(await map(V1.clusters, 1));
  assert.match(shownText(open), /^San Francisco List 7 reports in 4 places Hide key Streets and sidewalks 3 Traffic and parking 1 Water and sewer 0 Cleanliness 2 Other 1 Number on a pin = reports within 75 m\./);
  assert.deepEqual(labels(open), ['Show places as a list', 'Hide key', ...CHIPS]);
  for (const fontScale of [1, 2]) {
    await setKey(true);
    const shown = summaryOf(await map(V1.clusters, fontScale));
    await setKey(false);
    const hidden = summaryOf(await map(V1.clusters, fontScale));
    const before = (html, label) => html.slice(0, html.indexOf(`data-label="${label}"`));
    assert.equal(before(shown, 'Hide key'), before(hidden, 'Show key'), `${fontScale}: the same tree up to the toggle, so focus stays on it`);
  }
  for (const [fontScale, align] of [[1, 'center'], [1.29, 'center'], [Math.fround(1.3), 'flex-start'], [2, 'flex-start']]) {
    const summary = summaryOf(await map(V1.clusters, fontScale));
    const totals = summary.indexOf('<span>7<span>');
    assert.ok(totals > 0, `${fontScale}: the totals line`);
    const line = summary.slice(summary.lastIndexOf('<div', totals), totals);
    assert.match(line, new RegExp(`data-align="${align}"`), `${fontScale}: the totals and toggle line`);
  }
  const code = flat(source('app/(tabs)/map.tsx'));
  const styles = code.slice(code.indexOf('StyleSheet.create('));
  assert.match(styles, / keyLine: \{ flexDirection: 'row', alignItems: 'center', columnGap: 8 \},/, 'below STACK_SCALE the toggle sits on the totals line');
  assert.match(styles, / totalsBeside: \{ flex: 1 \},/, 'and the totals push it to the right');
  assert.match(styles, / keyLineStacked: \{ alignItems: 'flex-start' \},/, 'from STACK_SCALE it takes its own line, on the left');
  const body = code.slice(code.indexOf('function Summary('), code.indexOf('function useAppActive('));
  assert.match(body, /const stacked = keyStacked\(fontScale\);/);
  assert.match(body, /<View style=\{stacked \? styles\.keyLineStacked : styles\.keyLine\} onLayout=.*?> <Text style=\{\[styles\.totals, !stacked && styles\.totalsBeside\]\}>/);
});

test('the live harness draws the same markup as the static renderer until a layout arrives', async () => {
  for (const fontScale of [1, 2]) {
    const still = await map(V1.clusters, fontScale);
    const realNow = Date.now;
    const saved = { ...screen };
    Date.now = () => NOW;
    screen.clusters = V1.clusters;
    screen.fontScale = fontScale;
    const live = await liveApp('app/(tabs)/map.tsx', 'default');
    try {
      assert.equal(live.html(), still, `${fontScale}`);
    } finally {
      live.unmount();
      Date.now = realNow;
      Object.assign(screen, saved);
    }
  }
});

const TOGGLE_LINE = 48;

function laidOut(view) {
  return ({ owner, html }) => {
    if (owner === 'LiveMap' && html.includes('data-label="Show places as a list"')) {
      return { width: screen.width, height: view.above };
    }
    if (owner !== 'Summary') {
      return null;
    }
    if (!html.includes('data-label="Show places as a list"')) {
      return { width: screen.width - 48, height: (/data-label="(?:Show|Hide) key"/.test(html) ? view.closed : view.bare) - 63, y: 52 };
    }
    const cap = Number(html.slice(0, html.indexOf('>')).match(/data-maxh="([\d.]+)"/)?.[1] ?? Infinity);
    const totals = / in \d+ places?\b/.test(shownText(html));
    const toggle = /data-label="(?:Show|Hide) key"/.test(html);
    const natural = !totals ? 54 : !toggle ? view.bare : html.includes('data-scroll="true"') ? view.closed + 10 + view.key : view.closed;
    const height = Math.min(natural, cap);
    view.heights.push(height);
    return { width: screen.width - 24, height };
  };
}

async function onLiveMap({ fontScale, key, open, width = screen.width, height = screen.height }, check) {
  await setKey(open, fontScale);
  const insets = globalThis.__appStubs['react-native-safe-area-context'].useSafeAreaInsets();
  const above = height - tabBarHeight(fontScale, insets.bottom);
  const closed = closedSummaryHeight(fontScale);
  const view = {
    above,
    closed,
    bare: textScale(fontScale) >= STACK_SCALE ? closed - TOGGLE_LINE : closed,
    key,
    top: insets.top,
    cardLine: above - above * layout.CARD_SHARE,
    heights: [],
  };
  const realNow = Date.now;
  const saved = { ...screen };
  Object.assign(screen, { width, height, fontScale, clusters: V1.clusters });
  Date.now = () => NOW;
  const live = await liveApp('app/(tabs)/map.tsx', 'default', {}, laidOut(view));
  try {
    await check(live, view);
  } finally {
    live.unmount();
    Date.now = realNow;
    Object.assign(screen, saved);
  }
}

const firstPin = (live) => labels([...live.html().matchAll(/<div data-label="[^"]*"[^>]*data-marker="true"[^>]*>/g)].map(([tag]) => tag).join(''))[0];
const summaryCap = (summary) => summary.match(/^<div[^>]*><div[^>]*data-maxh="([\d.]+)"/)?.[1] ?? null;

test('below STACK_SCALE, with a place card open, Show key keeps the totals and the toggle in place, flips it to expanded, and the summary stays above the card (#218)', async () => {
  for (const fontScale of [1, 1.29]) {
    for (const key of [72, 400]) {
      await onLiveMap({ fontScale, key, open: false }, async (live, view) => {
        const at = `${fontScale} ${key}`;
        assert.ok(view.top + 4 + view.closed + 8 <= view.cardLine, `${at}: the closed summary fits above the card, so the card leaves it whole`);
        const pin = firstPin(live);
        live.press(pin);
        assert.ok(live.idOf('Close'), `${at}: the place card is open`);
        let summary = summaryOf(live.html());
        assert.equal(shownText(summary), 'San Francisco List 7 reports in 4 places Show key', at);
        assert.equal(element(summary, 'Show key')?.expanded, 'false', at);
        const toggle = live.idOf('Show key');
        live.press('Show key');
        summary = summaryOf(live.html());
        assert.equal(element(summary, 'Hide key')?.expanded, 'true', `${at}: the toggle is still in the tree, now expanded`);
        assert.equal(element(summary, 'Show key'), null, at);
        assert.equal(live.idOf('Hide key'), toggle, `${at}: the same element, so screen reader focus stays on it`);
        assert.deepEqual(labels(summary), ['Show places as a list', 'Hide key', ...CHIPS], `${at}: the key opens under the totals`);
        assert.match(shownText(summary), /^San Francisco List 7 reports in 4 places Hide key Streets and sidewalks 3 /, at);
        assert.ok(live.idOf('Close'), `${at}: the card stays open`);
        assert.ok(view.top + 4 + view.heights.at(-1) + 8 <= view.cardLine, `${at}: the open summary (${view.heights.at(-1)} pt) stays above the card line`);
        assert.ok(view.heights.at(-1) > view.closed, `${at}: and the key gets the room left above the card`);
        live.press('Hide key');
        summary = summaryOf(live.html());
        assert.equal(shownText(summary), 'San Francisco List 7 reports in 4 places Show key', at);
        assert.equal(live.idOf('Show key'), toggle, at);
        live.press('Show key');
        live.press('Close');
        assert.equal(live.idOf('Close'), null, `${at}: the card closed`);
        const full = view.heights.at(-1);
        assert.equal(full, Math.min(view.closed + 10 + key, layout.summaryMax(view.above, view.top, view.closed)), `${at}: with the card closed the key takes its full height again`);
        assert.equal(element(summaryOf(live.html()), 'Hide key')?.expanded, 'true', at);
        live.press(pin);
        summary = summaryOf(live.html());
        if (view.top + 4 + full + 8 <= view.cardLine) {
          assert.deepEqual(labels(summary), ['Show places as a list', 'Hide key', ...CHIPS], `${at}: a key already open that fits above the card stays open with it`);
          assert.equal(summaryCap(summary), String(layout.roomAboveCard(view.above, view.top)), `${at}: held to the room above the card`);
        } else {
          assert.deepEqual(labels(summary), ['Show places as a list'], `${at}: a key already open that does not fit still collapses the summary to its header, as before`);
          assert.equal(summaryCap(summary), String(layout.summaryMax(view.above, view.top, view.closed)), `${at}: and the header is never held to the room above the card`);
        }
        live.press('Close');
      });
    }
  }
});

test('from STACK_SCALE an open place card hides Show key and the key, keeps the totals, and leaves the resident\'s choice for when it closes', async () => {
  for (const fontScale of [STACK_SCALE, Math.fround(1.3), 2]) {
    for (const open of [false, true]) {
      await onLiveMap({ fontScale, key: 72, open, width: 430, height: 932 }, async (live, view) => {
        const at = `${fontScale} ${open ? 'open' : 'closed'}${fontScale === STACK_SCALE ? ', exactly STACK_SCALE' : ''}`;
        const label = open ? 'Hide key' : 'Show key';
        const shown = open ? ['Show places as a list', 'Hide key', ...CHIPS] : ['Show places as a list', 'Show key'];
        assert.ok(view.top + 4 + (open ? view.closed + 10 + view.key : view.closed) + 8 <= view.cardLine, `${at}: the summary fits above the card, so it is not collapsed`);
        let summary = summaryOf(live.html());
        assert.deepEqual(labels(summary), shown, `${at}: before the card`);
        live.press(firstPin(live));
        assert.ok(live.idOf('Close'), `${at}: the card is open`);
        summary = summaryOf(live.html());
        assert.equal(shownText(summary), 'San Francisco List 7 reports in 4 places', `${at}: the totals stay`);
        assert.deepEqual(labels(summary), ['Show places as a list'], `${at}: no Show key or Hide key`);
        assert.deepEqual(dots(summary), [], `${at}: no PinDot`);
        assert.doesNotMatch(summary, /data-scroll|Number on a pin/, `${at}: no key`);
        live.press('Close');
        summary = summaryOf(live.html());
        assert.equal(element(summary, label)?.expanded, String(open), `${at}: the toggle comes back as the resident left it`);
        assert.deepEqual(labels(summary), shown, `${at}: and so does the key`);
      });
    }
  }
});
