import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { asPhone } from './asPhone.mjs';
import { addressFullText, addressLimitText } from '../src/a11yText.ts';
import { offersRetry } from '../src/mapSave.ts';
import { revealOffset } from '../src/scroll.ts';
import { validRegion } from '../src/mapLayout.ts';
import { LIMIT_SETTLE_MS, keyRefused } from '../src/typingLimit.ts';
import { STACK_SCALE, stackedButton, textScale } from '../src/textScale.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');

function openingTagBefore(code, marker) {
  assert.equal(code.split(marker).length - 1, 1, `${marker} must occur exactly once`);
  const at = code.indexOf(marker);
  let start = -1;
  for (const match of code.slice(0, at).matchAll(/<Text\b/g)) start = match.index;
  assert.notEqual(start, -1, `no Text before ${marker}`);
  return code.slice(start, at);
}

function assertHeader(path, marker) {
  const tag = openingTagBefore(source(path), marker);
  assert.match(tag, /accessibilityRole\s*=\s*["']header["']/, `${path}: ${marker}`);
  return tag;
}

test('SectionHead title is a heading', () => {
  const tag = assertHeader('components/ui.tsx', '{left}</Text>');
  assert.match(tag, /type\.label/);
});

test('FaultCard title is a heading', () => {
  assertHeader('components/ResultParts.tsx', '{title}</Text>');
});

test('EmptyState title is a heading', () => {
  assertHeader('components/EmptyState.tsx', '{title}</Text>');
});

test('result screen section titles are headings', () => {
  assert.match(
    source('app/result.tsx').replace(/\s+/g, ' '),
    /<LangText ref=\{titleRef\} lang=\{report\.language\} heading style=\{type\.category\}>\{report\.title\}<\/LangText>/,
    'the report title is a heading, through LangText',
  );
  assertHeader('app/result.tsx', 'What is this?</Text>');
});

test('Identifying status is not a heading, and Retry moves focus to it instead of a live region that VoiceOver ignores', () => {
  const tag = openingTagBefore(source('app/result.tsx'), 'Identifying…</Text>');
  assert.doesNotMatch(tag, /accessibilityRole\s*=\s*["']header["']/);
  assert.doesNotMatch(tag, /accessibilityLiveRegion/);
  assert.match(tag, /\bref=\{heading\}/);
});

test('capture screen title is a heading', () => {
  assertHeader('app/(tabs)/index.tsx', 'Photograph a street problem</Text>');
});

test('map summary title is a heading', () => {
  assertHeader('app/(tabs)/map.tsx', '{heading}</Text>');
});

test('source guard: SectionHead puts nativeID on its title Text', () => {
  const tag = openingTagBefore(source('components/ui.tsx'), '{left}</Text>');
  assert.match(tag, /nativeID\s*=\s*\{nativeID\}/);
});

test('source guard: Label puts nativeID on its Text', () => {
  const tag = openingTagBefore(source('components/ui.tsx'), '{children}</Text>');
  assert.match(tag, /nativeID\s*=\s*\{nativeID\}/);
});

test('source guard: the note TextInput is labelled by the note SectionHead', () => {
  const code = source('app/(tabs)/index.tsx');
  const head = code.match(/<SectionHead[^>]*?nativeID\s*=\s*["']([^"']+)["']/);
  assert.ok(head, 'note SectionHead needs a nativeID');
  const input = code.slice(code.indexOf('<TextInput'), code.indexOf('/>', code.indexOf('<TextInput')));
  assert.match(input, new RegExp(`accessibilityLabelledBy\\s*=\\s*["']${head[1]}["']`));
  assert.match(input, /accessibilityLabel\s*=/);
});

test('source guard: the address TextInput is labelled by its visible Label', () => {
  const code = source('components/AddressEntry.tsx');
  const label = code.match(/<Label[^>]*?nativeID\s*=\s*["']([^"']+)["']/);
  assert.ok(label, 'address Label needs a nativeID');
  const input = code.slice(code.indexOf('<TextInput'), code.indexOf('/>', code.indexOf('<TextInput')));
  assert.match(input, new RegExp(`accessibilityLabelledBy\\s*=\\s*["']${label[1]}["']`));
});

test('source guard: CategoryOption uses optionLabel', () => {
  const code = source('components/ResultParts.tsx');
  assert.match(code, /accessibilityLabel=\{optionLabel\(option\)\}/);
});

const MIN_TARGET = 48;

function braced(text, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(openIndex, i + 1);
    }
  }
  throw new Error('unbalanced braces');
}

function styleEntry(text, name) {
  const match = new RegExp(`\\b${name}\\s*:\\s*\\{`).exec(text);
  assert.ok(match, `no StyleSheet entry named ${name}`);
  return braced(text, match.index + match[0].length - 1);
}

function numbers(text, prop) {
  return [...text.matchAll(new RegExp(`\\b${prop}\\s*:\\s*(\\d+(?:\\.\\d+)?)`, 'g'))].map((m) => Number(m[1]));
}

function pressableTag(text, from) {
  const start = text.indexOf('<Pressable', from);
  assert.ok(start >= 0, 'no Pressable found');
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    if (text[i] === '}') depth -= 1;
    if (text[i] === '>' && depth === 0 && text[i - 1] !== '=') return text.slice(start, i + 1);
  }
  throw new Error('unterminated Pressable');
}

function referencedStyles(tag) {
  return [...tag.matchAll(/styles\.(\w+)/g)].map((m) => m[1]);
}

function sizesOf(tag, styles, prop) {
  const found = numbers(tag, prop);
  for (const name of referencedStyles(tag)) found.push(...numbers(styleEntry(styles, name), prop));
  return found;
}

function atLeast(values, label) {
  assert.ok(values.length > 0, `${label} sets no size`);
  assert.ok(Math.max(...values) >= MIN_TARGET, `${label} is ${Math.max(...values)}, below ${MIN_TARGET}`);
}

test('the helpers read sizes from inline and StyleSheet styles', () => {
  const styles = 'const styles = StyleSheet.create({ row: { minHeight: 44, flex: 1 }, big: {\n  minHeight:\n 52 } });';
  assert.deepEqual(numbers(styleEntry(styles, 'row'), 'minHeight'), [44]);
  assert.deepEqual(numbers(styleEntry(styles, 'big'), 'minHeight'), [52]);
  const tag = pressableTag('<Pressable style={[styles.row, { minHeight: 48 }]} onPress={() => {}}>x</Pressable>', 0);
  assert.deepEqual(sizesOf(tag, styles, 'minHeight'), [48, 44]);
});

test('TextLink is at least 48 by 48', () => {
  const text = source('components/ui.tsx');
  const start = text.indexOf('export function TextLink');
  assert.ok(start >= 0);
  const tag = pressableTag(text, start);
  const styles = text.slice(text.indexOf('StyleSheet.create'));
  atLeast(sizesOf(tag, styles, 'minHeight'), 'TextLink minHeight');
  atLeast(sizesOf(tag, styles, 'minWidth'), 'TextLink minWidth');
});

test('SecondaryButton is at least 48 high by default', () => {
  const text = source('components/ui.tsx');
  const start = text.indexOf('export function SecondaryButton');
  assert.ok(start >= 0);
  const signature = text.slice(start, text.indexOf('}: {', start));
  const dflt = /\bheight\s*=\s*(\d+)/.exec(signature);
  assert.ok(dflt, 'SecondaryButton has no default height');
  assert.ok(Number(dflt[1]) >= MIN_TARGET, `default height is ${dflt[1]}`);
  const tag = pressableTag(text, start);
  assert.match(tag, /minHeight\s*:\s*height\b/);
});

test('every address result row is at least 48 high', () => {
  const text = source('components/AddressEntry.tsx');
  const styles = text.slice(text.indexOf('StyleSheet.create'));
  let from = 0;
  let rows = 0;
  while (text.indexOf('<Pressable', from) >= 0) {
    const tag = pressableTag(text, from);
    atLeast(sizesOf(tag, styles, 'minHeight'), 'address result row minHeight');
    rows += 1;
    from = text.indexOf('<Pressable', from) + 1;
  }
  assert.equal(rows, 2);
});

test('TitleBar Back is at least 48 by 48 (2.5.5)', () => {
  const text = source('components/ui.tsx');
  const start = text.indexOf('export function TitleBar(');
  assert.ok(start >= 0);
  const tag = pressableTag(text, start);
  const styles = text.slice(text.indexOf('StyleSheet.create'));
  atLeast(sizesOf(tag, styles, 'minHeight'), 'TitleBar Back minHeight');
  atLeast(sizesOf(tag, styles, 'minWidth'), 'TitleBar Back minWidth');
  assert.match(tag, /onBack \? styles\.titleLeftBack : null/, 'only a bar with Back grows to 48');
  assert.doesNotMatch(styleEntry(styles, 'titleLeft'), /minHeight|minWidth/, 'a bar without Back keeps its height');
});

test('the acknowledgement checkbox row is at least 48 high (2.5.5)', () => {
  const text = source('components/ResultParts.tsx');
  const start = text.indexOf('export function AckBox(');
  assert.ok(start >= 0);
  const tag = pressableTag(text, start);
  const styles = text.slice(text.indexOf('StyleSheet.create'));
  atLeast(sizesOf(tag, styles, 'minHeight'), 'AckBox minHeight');
});

test('the address input is at least 48 high and takes at most 200 characters', () => {
  const text = source('components/AddressEntry.tsx');
  const input = text.slice(text.indexOf('<TextInput'), text.indexOf('/>', text.indexOf('<TextInput')));
  const styles = text.slice(text.indexOf('StyleSheet.create'));
  atLeast(sizesOf(input, styles, 'minHeight'), 'address input minHeight');
  assert.match(input, /\bmaxLength=\{ADDRESS_LIMIT\}/, 'an address needs no more than 200 characters');
  assert.match(text, /const ADDRESS_LIMIT = MAP_TEXT_LIMIT;/, 'the field stops where the map would clip');
  assert.match(source('mapText.ts'), /export const MAP_TEXT_LIMIT = 200;/);
});

test('the address links wrap instead of running into Cancel at large text (1.4.10, 1.4.4)', () => {
  const text = source('components/AddressEntry.tsx');
  const styles = text.slice(text.indexOf('StyleSheet.create'));
  const links = styleEntry(styles, 'links');
  assert.match(links, /flexWrap:\s*'wrap'/, 'the link row must wrap');
  assert.match(links, /columnGap:\s*\d+/, 'the links need a gap between them');
  assert.match(styleEntry(styles, 'linkStack'), /flexShrink:\s*1/, 'the link column must shrink so Cancel can wrap');
});

test('a fault card head wraps its action under the label at large text (1.4.10, 1.4.4)', () => {
  const text = source('components/ResultParts.tsx');
  const styles = text.slice(text.indexOf('StyleSheet.create'));
  const head = styleEntry(styles, 'faultHead');
  assert.match(head, /flexWrap:\s*'wrap'/, 'the fault card head must wrap');
  assert.match(head, /columnGap:\s*\d+/, 'the label and the action need a gap between them');
  const card = text.slice(text.indexOf('export function FaultCard('), text.indexOf('export function AckBox('));
  assert.match(card, /<View\s+style=\{styles\.faultCode\}/, 'the label uses faultCode');
  assert.match(styleEntry(styles, 'faultCode'), /flexShrink:\s*1/, 'the label must shrink so a long one wraps');
  assert.match(styleEntry(styles, 'faultCode'), /flexDirection:\s*'row',\s*alignItems:\s*'center',\s*gap:\s*6/, 'the icon sits beside the label');
  assert.doesNotMatch(styles, /^\s+code: \{/m, 'the agency code row style left with the agency dot; nothing else is named for it');
  assert.doesNotMatch(text, /styles\.code\b/);
});

test('a fault card heading wraps beside its icon when it has to, and the icon keeps its size, on the red 911 card too (1.4.10, 1.4.4)', async () => {
  const { liveApp } = await import('./renderApp.mjs');
  const flat = (style) => (Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : style || {});
  const PAGE_PADDING = 16;
  for (const { kicker, icon, oneLineAt26pt, narrow, wide, ...props } of [
    { kicker: 'Duplicate check incomplete', compact: true, icon: 16, oneLineAt26pt: 326.5, narrow: 402, wide: 411 },
    { kicker: 'Duplicate check incomplete', compact: true, icon: 16, oneLineAt26pt: 326.5, narrow: 390, wide: 430 },
    { kicker: 'Possible emergency', title: 'This looks dangerous. Call 911.', titleLabel: 'Possible emergency. Call 911.', icon: 18, oneLineAt26pt: 237, narrow: 320, wide: 360 },
  ]) {
    const app = await liveApp('components/ResultParts.tsx', 'FaultCard', { kicker, body: 'Body.', ...props });
    const hosts = app.parts().filter((part) => part.host);
    const heading = hosts.find((part) => part.props.children === kicker);
    const around = hosts.filter((part) => heading.id.startsWith(`${part.id}/`)).map((part) => flat(part.props.style));
    const card = around[0];
    const row = around.at(-1);
    const glyph = hosts.find((part) => part.props.width === icon && part.props.viewBox);
    assert.ok(glyph, `${kicker}: the icon is ${icon} wide`);
    assert.equal(flat(glyph.props.style).flexShrink ?? 0, 0, `${kicker}: the icon keeps its size`);
    assert.equal(row.flexDirection, 'row', `${kicker}: the icon and the heading share a row`);
    const shrink = flat(heading.props.style).flexShrink ?? 0;
    const width = (screen) => {
      const inner = screen - 2 * (PAGE_PADDING + card.borderWidth + card.padding);
      const offered = Math.min(oneLineAt26pt, inner);
      const over = Math.max(0, icon + row.gap + offered - inner);
      return { room: inner - icon - row.gap, heading: offered - (shrink ? over : 0) };
    };
    const tight = width(narrow);
    assert.ok(tight.heading < oneLineAt26pt, `${kicker}: on ${narrow} pt it has to wrap`);
    assert.ok(tight.heading <= tight.room, `${kicker}: on ${narrow} pt the heading is ${tight.heading} pt wide and has ${tight.room}`);
    assert.equal(width(wide).heading, oneLineAt26pt, `${kicker}: on ${wide} pt it stays on one line`);
    app.unmount();
  }
});

test('only a card whose title is named with the whole warning hides its kicker; every other fault card keeps it as text to read (#305)', async () => {
  const { renderApp } = await import('./renderApp.mjs');
  const kicker = async (props) => {
    const html = await renderApp('components/ResultParts.tsx', 'FaultCard', { kicker: 'Timed out', body: 'Try again.', ...props });
    const at = html.indexOf('Timed out</span>');
    assert.ok(at > 0);
    return html.slice(html.lastIndexOf('<div', at), at);
  };
  assert.doesNotMatch(await kicker({}), /^<div[^>]*data-hidden/);
  assert.doesNotMatch(await kicker({ title: 'Classification timed out' }), /^<div[^>]*data-hidden/);
  assert.match(await kicker({ title: 'Classification timed out', titleLabel: 'Timed out. Classification timed out.' }), /^<div[^>]*data-hidden="true"/);
  const code = source('components/ResultParts.tsx').replace(/\s+/g, ' ');
  const box = code.match(/<View style=\{styles\.faultCode\}([^>]*)>/)?.[1] ?? '';
  assert.match(box, /accessibilityElementsHidden=\{!!titleLabel\}/, 'iPhone hides it by this property');
  assert.match(box, /importantForAccessibility=\{titleLabel \? 'no-hide-descendants' : 'auto'\}/, 'Android by this one');
});

test('PrimaryButton hands its hint to the button a screen reader focuses, and adds none of its own', async () => {
  const { renderApp } = await import('./renderApp.mjs');
  const hinted = await renderApp('components/ui.tsx', 'PrimaryButton', { label: 'Write my report', onPress() {}, accessibilityHint: 'Pick a category above first' });
  assert.match(hinted, /^<div data-label="Write my report" data-role="button"[^>]* data-hint="Pick a category above first"[^>]*>/);
  assert.equal(hinted.split('data-hint=').length - 1, 1, 'only the button carries it');
  const plain = await renderApp('components/ui.tsx', 'PrimaryButton', { label: 'Write my report', onPress() {} });
  assert.doesNotMatch(plain, /data-hint/);
  const busy = await renderApp('components/ui.tsx', 'PrimaryButton', { label: 'Write my report', onPress() {}, loading: true, accessibilityHint: 'Writing' });
  assert.match(busy, /^<div data-label="Write my report" data-role="button"[^>]* data-hint="Writing"/, 'the hint stays while it loads');
});

test('ui.tsx no longer carries the agency Dot or the unused Chip, and every agency name left in categories.ts has a reader in the app', () => {
  const ui = source('components/ui.tsx');
  assert.doesNotMatch(ui, /export function (?:Dot|Chip)\(|\bchip(?:Selected|Text|TextSelected)?: \{/, 'Dot and Chip had no reader after the agency dot went (row 13)');
  const files = readdirSync(SRC, { recursive: true }).filter((name) => /\.tsx?$/.test(name)).map((name) => name.split('\\').join('/'));
  for (const path of files) {
    assert.doesNotMatch(source(path), /<(?:Dot|Chip)\b|\b(?:Dot|Chip)\b[^\n]*from '\.\/ui'|import \{[^}]*\b(?:Dot|Chip)\b[^}]*\} from '[./]*components\/ui'/, path);
  }
  const readers = (name) => files.filter((path) => path !== 'categories.ts' && new RegExp(`\\b${name}\\b`).test(source(path)));
  assert.deepEqual(readers('authorityOf'), ['components/ResultParts.tsx'], 'the Result route card shows the agency code');
  assert.deepEqual(readers('agencyTitle').sort(), ['app/result.tsx', 'cityService.ts', 'components/ClusterCard.tsx']);
  assert.deepEqual(readers('agencyUnit').sort(), ['app/result.tsx', 'components/ClusterCard.tsx']);
  assert.match(source('categories.ts'), /return AUTHORITIES\.find\(\(authority\) => authority\.key === prefix\)/, 'AUTHORITIES is read by authorityOf');
});

test('pressing Search cancels the pending delayed search, so one press is one lookup', () => {
  const text = source('components/AddressEntry.tsx');
  const delay = text.indexOf('SEARCH_DELAY_MS);');
  const effectStart = text.lastIndexOf('useEffect(() => {', delay);
  assert.ok(delay >= 0 && effectStart >= 0, 'the typing delay runs in an effect');
  const effect = braced(text, text.indexOf('{', effectStart)).replace(/\s+/g, ' ');
  const set = /const (\w+) = setTimeout\(\(\) => find\(address\), SEARCH_DELAY_MS\); timer\.current = \1;/.exec(effect);
  assert.ok(set, 'the typing delay keeps its timer in a ref');
  assert.match(effect, new RegExp(`return \\(\\) => \\{? ?clearTimeout\\(${set[1]}\\);? ?\\}?`), 'the effect clears its own timer when the address changes or the entry closes');
  assert.match(text, /onSubmitEditing=\{searchNow\}/);
  const head = /(?:function searchNow\(\)|const searchNow = \(\) =>)\s*\{/.exec(text);
  assert.ok(head, 'Search runs searchNow');
  const body = braced(text, head.index + head[0].length - 1);
  const clear = body.search(/clearTimeout\(timer\.current\)/);
  const find = body.indexOf('find(address)');
  assert.ok(clear >= 0, 'Search must cancel the pending timer');
  assert.ok(find >= 0, 'Search must look the address up');
  assert.ok(clear < find, 'cancel before searching');
});

test('the cluster card Close button is 48 by 48, shows the word Close and is a labelled button', () => {
  const text = source('components/ClusterCard.tsx');
  const label = text.indexOf('accessibilityLabel="Close"');
  assert.ok(label >= 0);
  const start = text.lastIndexOf('<Pressable', label);
  const tag = pressableTag(text, start);
  const styles = text.slice(text.indexOf('StyleSheet.create'));
  atLeast(sizesOf(tag, styles, 'minHeight'), 'Close minHeight');
  atLeast(sizesOf(tag, styles, 'minWidth'), 'Close minWidth');
  const end = text.indexOf('</Pressable>', start);
  assert.match(text.slice(start, end).replace(/\s+/g, ' '), /<Label[^>]*>Close<\/Label>|<Text[^>]*>Close<\/Text>/);
  assert.match(tag, /accessibilityRole="button"/);
  assert.doesNotMatch(styles, /\bhandle(Box)?\s*:/);
});

test('source guard: the cluster card sheet is height capped and scrolls below a fixed header', () => {
  const text = source('components/ClusterCard.tsx');
  const styles = text.slice(text.indexOf('StyleSheet.create'));
  const cap = styleEntry(styles, 'sheet').match(/\bmaxHeight\s*:\s*'(\d+)%'/);
  assert.ok(cap, 'the sheet needs a percentage maxHeight');
  assert.ok(Number(cap[1]) <= 60, `the sheet may cover at most 60% of the map, not ${cap[1]}%`);
  assert.match(text, /import\s*\{[^}]*\bScrollView\b[^}]*\}\s*from 'react-native'/);
  const scroll = text.indexOf('<ScrollView');
  assert.ok(scroll >= 0, 'ScrollView is not used');
  const scrollTag = text.slice(scroll, text.indexOf('>', scroll));
  assert.match(scrollTag, /alwaysBounceVertical=\{false\}/);
  const focus = text.indexOf('ref={focusTarget}');
  assert.ok(focus >= 0 && focus < scroll, 'the focus target must sit in the fixed header');
  const close = text.indexOf('accessibilityLabel="Close"');
  assert.ok(close >= 0 && close < scroll, 'the Close button must sit in the fixed header');
  const code = text.replace(/\s+/g, ' ');
  assert.match(code, /<View style=\{\[styles\.sheet, maxHeight !== undefined && \{ maxHeight \}, top !== undefined && \{ top \}\]\} onLayout=\{onLayout\} onAccessibilityEscape=\{onClose\} ?> <View style=\{styles\.header\} \{\.\.\.swipe\.panHandlers\}>/);
  assert.match(code, /<\/View> <ScrollView /, 'the ScrollView must follow the header directly, with no wrapper');
  assert.match(code, /<\/ScrollView> <\/View> \); \}/, 'the ScrollView must be the last child of the sheet');
});

test('source guard: Android Back closes the cluster card only while the map is focused', () => {
  const code = source('components/ClusterCard.tsx').replace(/\s+/g, ' ');
  assert.match(code, /import \{[^}]*\buseFocusEffect\b[^}]*\} from 'expo-router'/);
  const at = code.indexOf("BackHandler.addEventListener('hardwareBackPress', ");
  assert.ok(at >= 0, 'no hardwareBackPress listener');
  const effect = code.lastIndexOf('useFocusEffect( useCallback(', at);
  assert.ok(effect >= 0, 'Back must be registered in useFocusEffect(useCallback(...))');
  assert.doesNotMatch(code.slice(effect, at), /\buseEffect\(/);
  const handler = code.slice(at, code.indexOf('});', at));
  assert.match(handler, /\{ onClose\(\); return true; $/, 'the handler must close the card and consume the press');
  assert.match(code.slice(at), /^[^]*?return \(\) => subscription\.remove\(\); \}, \[onClose\]\), \);/);
});

test('the Retake button is at least 48 high', () => {
  const text = source('app/(tabs)/index.tsx');
  const at = text.indexOf('label="Retake"');
  assert.ok(at >= 0, 'no Retake button');
  const start = text.lastIndexOf('<SecondaryButton', at);
  const end = text.indexOf('/>', at);
  const tag = text.slice(start, end);
  const given = /\bheight\s*=\s*\{?\s*(\d+)/.exec(tag);
  if (given) assert.ok(Number(given[1]) >= MIN_TARGET, `Retake height is ${given[1]}`);
  const styles = text.slice(text.indexOf('StyleSheet.create'));
  for (const name of referencedStyles(tag)) {
    const heights = numbers(styleEntry(styles, name), 'minHeight');
    for (const h of heights) assert.ok(h >= MIN_TARGET, `${name} minHeight is ${h}`);
  }
});

test('the map pin box is at least 48 by 48', () => {
  const text = source('app/(tabs)/map.tsx');
  const styles = text.slice(text.indexOf('StyleSheet.create'));
  const pinBox = styleEntry(styles, 'pinBox');
  assert.ok(pinBox, 'no pinBox style');
  atLeast(numbers(pinBox, 'width'), 'pinBox width');
  atLeast(numbers(pinBox, 'height'), 'pinBox height');
});

function declaration(text, name) {
  const start = text.indexOf(`export function ${name}(`);
  assert.ok(start >= 0, `no ${name}`);
  const rest = text.slice(start + 1);
  const next = rest.search(/\n(?:export )?(?:function|const) /);
  return text.slice(start, next < 0 ? text.length : start + 1 + next);
}

function normalized(text) {
  return text.replace(/\s+/g, ' ');
}

for (const name of ['PrimaryButton', 'SecondaryButton']) {
  test(`${name} keeps its accessible name while loading`, () => {
    const body = normalized(declaration(source('components/ui.tsx'), name));
    assert.match(body, /accessibilityLabel=\{accessibilityLabel \?\? label\}/);
    assert.match(body, /accessibilityState=\{/);
    if (name === 'SecondaryButton') {
      assert.equal((body.match(/busy: busy \?\? !!loading/g) ?? []).length, 2, 'both the radio and the button state take the busy override');
      assert.doesNotMatch(body, /busy: !!loading/);
    } else {
      assert.match(body, /busy: !!loading/);
    }
    assert.match(body, /disabled: !!\(disabled \|\| loading\)/);
    assert.doesNotMatch(body, /disabled: !!disabled\b/);
    assert.match(body.slice(0, body.indexOf('}: {')), /accessibilityLabel/);
  });
}

test('ConfidenceBar is a fixed reading named label first, not a progressbar', () => {
  const body = normalized(declaration(source('components/ResultParts.tsx'), 'ConfidenceBar'));
  const tag = body.slice(body.indexOf('<View'), body.indexOf('>', body.indexOf('<View')));
  assert.match(tag, /\baccessible\b(?!=)/);
  assert.match(tag, /accessibilityLabel=\{`Confidence \$\{value\.toFixed\(2\)\}, floor \$\{threshold\.toFixed\(2\)\}`\}/);
  assert.doesNotMatch(body, /progressbar/);
  assert.doesNotMatch(body, /accessibilityValue|accessibilityRole|\brole=/);
  assert.match(body, /const percent = Math\.round\(Math\.min\(1, value\) \* 100\)/);
});

test('CategoryOption is a radio that reports checked, not selected', () => {
  const body = normalized(declaration(source('components/ResultParts.tsx'), 'CategoryOption'));
  assert.match(body, /accessibilityRole=\{action \? 'button' : 'radio'\}/);
  assert.match(body, /accessibilityState=\{action \? undefined : \{ checked: selected \}\}/);
  assert.doesNotMatch(body, /accessibilityState=\{\{\s*selected/);
});

test('the Something else control that opens the list is a button', () => {
  const body = normalized(declaration(source('components/ResultParts.tsx'), 'CategoryOption'));
  assert.match(body.slice(0, body.indexOf('}: {')), /\baction\b/);
  assert.match(body, /action\?: boolean/);
});

test('the Something else button draws no radio circle', () => {
  const body = normalized(declaration(source('components/ResultParts.tsx'), 'CategoryOption'));
  const radio = body.indexOf('<View style={[styles.radio, selected && styles.radioOn]}>');
  assert.ok(radio >= 0, 'the radio circle moved');
  assert.match(body.slice(0, radio), /\{action \? \( <View style=\{styles\.more\}> <Icon name="back" [^>]*\/> <\/View> \) : \( $/);
  assert.equal(body.split('styles.radio,').length - 1, 1);
});

test('the routing skeleton is hidden from screen readers', () => {
  const body = normalized(declaration(source('components/ResultParts.tsx'), 'RoutedSkeleton'));
  const outer = body.slice(body.indexOf('return ( <') + 9, body.indexOf('>', body.indexOf('return ( <')) + 1);
  assert.match(outer, /^<View\b/);
  assert.match(outer, /\baccessibilityElementsHidden\b(?!=)/);
  assert.match(outer, /\bimportantForAccessibility="no-hide-descendants"/);
});

test('the elapsed clock shows whole seconds and ticks twice a second, so no second is skipped', async () => {
  const { clock, stepTime } = await import('../src/elapsed.ts');
  assert.equal(clock(0), '00:00');
  assert.equal(clock(-5), '00:00');
  assert.equal(clock(3999), '00:03');
  assert.equal(clock(61000), '01:01');
  assert.equal(clock(600000), '10:00');
  assert.equal(stepTime({ state: 'running', ms: 2999 }), '2 s');
  assert.equal(stepTime({ state: 'done', ms: 1234 }), '1.2 s');
  assert.equal(stepTime({ state: 'failed', ms: 30000 }), '30.0 s');
  assert.equal(stepTime({ state: 'skipped' }), 'skipped');
  assert.equal(stepTime({ state: 'skipped', note: 'no map point' }), 'no map point');
  assert.equal(stepTime({ state: 'waiting', note: 'when you ask' }), 'when you ask');
  assert.equal(stepTime({ state: 'waiting', ms: null }), '');
  assert.equal(stepTime({ state: 'done', ms: 1200, note: '' }), '');
  const parts = normalized(source('components/ResultParts.tsx'));
  const elapsed = normalized(declaration(source('components/ResultParts.tsx'), 'useElapsed'));
  assert.match(elapsed, /setInterval\(\(\) => setNow\(Date\.now\(\)\), 500\)/);
  assert.doesNotMatch(parts, /export function clock\(/);
  assert.match(parts, /const time = stepTime\(step\);/);
  assert.match(normalized(source('app/result.tsx')), /import \{ clock, monthDay \} from '\.\.\/elapsed';/);
});

function localFunction(text, name) {
  const start = text.search(new RegExp(`\\n(?:export )?function ${name}\\(`));
  assert.ok(start >= 0, `no ${name}`);
  const rest = text.slice(start + 1);
  const next = rest.slice(1).search(/\n(?:export )?(?:function|const) /);
  return rest.slice(0, next < 0 ? rest.length : next + 1);
}

test('labelWidth grows a label column with the text and stacks it above the value from 1.3', async () => {
  const { labelWidth } = await import('../src/textScale.ts');
  for (const [base, at115, at1235] of [
    [92, 106, 114],
    [72, 83, 89],
  ]) {
    assert.equal(labelWidth(0.82, base), base);
    assert.equal(labelWidth(1, base), base);
    assert.equal(labelWidth(Math.fround(1.15), base), at115);
    assert.equal(labelWidth(1.235, base), at1235);
    assert.equal(labelWidth(Math.fround(1.3), base), '100%', 'Android reports its 1.3 text size as a float just under 1.3');
    assert.equal(labelWidth(2, base), '100%');
    assert.equal(labelWidth(3.1, base), '100%');
  }
});

test('textScale follows the font scale between 1 and the cap', async () => {
  const { MAX_TEXT_SCALE, textScale } = await import('../src/textScale.ts');
  assert.equal(MAX_TEXT_SCALE, 2);
  assert.equal(textScale(0.82), 1);
  assert.equal(textScale(1), 1);
  assert.equal(textScale(Math.fround(1.3)), 1.3);
  assert.equal(textScale(1.5), 1.5);
  assert.equal(textScale(2), 2);
  assert.equal(textScale(3.1), 2);
  assert.equal(textScale(3.1, 1.5), 1.5);
  assert.equal(textScale(1.2, 1.5), 1.2);
  const text = source('components/Text.tsx');
  for (const name of ['CHROME_FONT_SCALE', 'DEFAULT_MAX_FONT_SCALE']) {
    assert.equal(Number(text.match(new RegExp(`const ${name} = ([\\d.]+);`))?.[1]), MAX_TEXT_SCALE, `${name} must match textScale's cap`);
  }
});

test('the evidence table key column uses labelWidth', () => {
  const code = source('components/ResultParts.tsx');
  const body = normalized(declaration(code, 'EvidenceTable'));
  assert.match(body, /const \{ fontScale \} = useWindowDimensions\(\);/);
  assert.match(body, /const keyWidth = labelWidth\(fontScale, EVIDENCE_KEY_WIDTH\);/);
  assert.match(body, /<Text style=\{\[type\.label, styles\.evidenceKey, \{ width: keyWidth \}\]\}>\{row\.key\}<\/Text>/);
  assert.match(code, /const EVIDENCE_KEY_WIDTH = 92;/);
  assert.match(code, /import \{ labelWidth, STACK_SCALE, textScale \} from '\.\.\/textScale';/);
  assert.doesNotMatch(code, /EVIDENCE_STACK_SCALE|Math\.round\(fontScale/);
  const styles = normalized(code.slice(code.indexOf('StyleSheet.create(')));
  assert.match(styles, /evidence: \{ flexDirection: 'row', flexWrap: 'wrap',/);
  assert.match(styles, /evidenceKey: \{\},/, 'the key keeps its style slot, with no letter-spacing in sentence case');
  assert.match(styles, /evidenceMark: \{ minWidth: 16,/);
});

test('the map card row label grows with the text and stacks above the value instead of breaking mid-word', () => {
  const code = source('components/ClusterCard.tsx');
  const row = normalized(localFunction(code, 'Row'));
  assert.match(row, /const \{ fontScale \} = useWindowDimensions\(\);/);
  assert.match(row, /<Label style=\{\[styles\.rowLabel, \{ width: labelWidth\(fontScale, ROW_LABEL_WIDTH\) \}\]\}>\{label\}<\/Label>/);
  assert.match(row, /<Text style=\{styles\.rowValue\}>\{children\}<\/Text>/);
  assert.match(code, /const ROW_LABEL_WIDTH = 72;/);
  assert.match(code, /import \{ MAX_TEXT_SCALE, labelWidth, pinGeometry, textScale \} from '\.\.\/textScale';/);
  const styles = code.slice(code.indexOf('StyleSheet.create('));
  assert.equal(normalized(styleEntry(styles, 'row')), "{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 2, paddingVertical: 8, borderBottomWidth: hairline, borderBottomColor: colors.border }");
  assert.equal(normalized(styleEntry(styles, 'rowLabel')), '{ lineHeight: 18 }');
  assert.match(normalized(styleEntry(styles, 'rowValue')), /^\{ flex: 1,/);
});

test('source guard: the counted pin badge sizes from pinGeometry and sits in the pin box, not in a fixed 20 pt box', () => {
  const code = source('app/(tabs)/map.tsx');
  const pin = normalized(localFunction(code, 'Pin'));
  assert.match(pin, /const \{ fontScale \} = useWindowDimensions\(\);/);
  assert.match(pin, /const count = cluster\.count \?\? 1; const geometry = pinGeometry\(count, fontScale, GROW_PIN_BOX\);/, 'an unknown count draws a plain dot');
  assert.match(normalized(code), /const GROW_PIN_BOX = Platform\.OS === 'android';/);
  assert.match(pin, /<View style=\{\[styles\.pinBox, \{ width: geometry\.box, height: geometry\.box \}\]\}>/);
  assert.match(pin, /\{dot\}<\/View> \{count > 1 \? \( <View style=\{\[styles\.badge, geometry\.badge\]\}> <Text style=\{styles\.badgeText\}>\{count\}<\/Text> <\/View> \) : null\} <\/View> \);/);
  assert.equal((pin.match(/styles\.badge\b/g) ?? []).length, 1);
  const styles = code.slice(code.indexOf('StyleSheet.create('));
  const badge = normalized(styleEntry(styles, 'badge'));
  assert.equal(
    badge,
    "{ position: 'absolute', borderRadius: 999, backgroundColor: colors.accent, borderWidth: 1.5, borderColor: colors.bg, alignItems: 'center', justifyContent: 'center', }",
  );
  assert.match(normalized(styleEntry(styles, 'pinBox')), /^\{ width: 48, height: 48,/);
  assert.match(code, /import \{ areaCell, areaGeometry, pinGeometry(?:, \w+)* \} from '\.\.\/\.\.\/textScale';/);
  assert.match(normalized(source('components/PinDot.tsx')), /<Icon name=\{mark\.glyph\} size=\{Math\.round\(diameter \* GLYPH_SHARE\)\} color=\{colors\.onGroup\} \/>/, 'the glyph grows with the dot pinGeometry sizes');
  assert.doesNotMatch(source('components/PinDot.tsx'), /PIN_LETTER|textScale/, 'no fixed letter size is left in the dot');
});

test('source guard: both markers anchor at their centre, so on Android each dot sits on its point instead of 24 dp above it', () => {
  const code = normalized(source('app/(tabs)/map.tsx'));
  assert.match(code, /const MARKER_CENTER = \{ x: 0\.5, y: 0\.5 \};/);
  const markers = [...code.matchAll(/<Marker\b/g)].map((m) => code.slice(m.index).split('</Marker>')[0]);
  assert.equal(markers.length, 2, 'pin and area markers');
  for (const tag of markers) {
    assert.equal((tag.match(/\banchor=/g) ?? []).length, 1, tag);
    assert.match(tag, /\banchor=\{MARKER_CENTER\}/, tag);
  }
  assert.match(markers[0], /<Pin cluster=\{mark\.cluster\}/);
  assert.match(markers[1], /<AreaMark reports=\{mark\.area\.reports\} partial=\{mark\.area\.partial\} \/>/);
  for (const name of ['pinBox', 'area']) {
    assert.doesNotMatch(normalized(styleEntry(code.slice(code.indexOf('StyleSheet.create(')), name)), /position|top|left|margin/, `${name} stays centred in its box`);
  }
  const dot = normalized(source('components/PinDot.tsx'));
  const dotStyle = normalized(styleEntry(dot.slice(dot.indexOf('StyleSheet.create(')), 'dot'));
  assert.match(dotStyle, /alignItems: 'center', justifyContent: 'center'/);
  assert.doesNotMatch(dotStyle, /position|top|left|margin/, 'dot stays centred in its box');
  assert.match(normalized(styleEntry(code.slice(code.indexOf('StyleSheet.create(')), 'pinBox')), /alignItems: 'center', justifyContent: 'center'/);
});

test('the primary button icon grows with the label up to the chrome cap', () => {
  const body = normalized(declaration(source('components/ui.tsx'), 'PrimaryButton'));
  assert.match(body, /const \{ fontScale \} = useWindowDimensions\(\);/);
  assert.match(body, /\{icon \? <Icon name=\{icon\} size=\{Math\.round\(16 \* textScale\(fontScale, CHROME_FONT_SCALE\)\)\} color=\{colors\.onAccent\} \/> : null\}/);
});

test('the secondary button check mark and icon grow with the label up to the chrome cap', () => {
  const body = normalized(declaration(source('components/ui.tsx'), 'SecondaryButton'));
  assert.match(body, /const \{ fontScale \} = useWindowDimensions\(\);/);
  assert.match(
    body,
    /const markSize = Math\.round\(15 \* textScale\(fontScale, CHROME_FONT_SCALE\)\);.*\{mark \? <Icon name=\{mark\} size=\{markSize\} color=\{selected \? colors\.accentText : colors\.text\} \/> : null\}/,
  );
  assert.match(normalized(source('components/ui.tsx')), /import \{ (?:\w+, )*textScale(?:, \w+)* \} from '\.\.\/textScale';/);
});

test('Thumb is an accessible image named Your photo', () => {
  const body = normalized(declaration(source('components/ResultParts.tsx'), 'Thumb'));
  const image = /<Image\b[^>]*\/>/.exec(body);
  assert.ok(image, 'no Image in Thumb');
  assert.match(image[0], /\baccessible\b/);
  assert.match(image[0], /accessibilityLabel="Your photo"/);
  assert.match(image[0], /accessibilityRole="image"/);
});

test('SecondaryButton can be a radio that reports checked', () => {
  const body = normalized(declaration(source('components/ui.tsx'), 'SecondaryButton'));
  assert.match(body.slice(0, body.indexOf('}: {')), /accessibilityRole/);
  assert.match(body, /accessibilityRole=\{accessibilityRole \?\? 'button'\}/);
  assert.match(body, /accessibilityRole === 'radio' \? \{[^}]*checked: !!selected/);
});

test('the capture screen photo is an accessible image named Your photo', () => {
  const text = normalized(source('app/(tabs)/index.tsx'));
  const start = text.indexOf('<Image ');
  assert.ok(start >= 0, 'no Image');
  const tag = text.slice(start, text.indexOf('/>', start));
  assert.match(tag, /\baccessible\b/);
  assert.match(tag, /accessibilityRole="image"/);
  assert.match(tag, /accessibilityLabel="Your photo"/);
});

test('language chips are radios, and their row is a plain View, since a kept radiogroup takes TalkBack focus from the locale overlay on native builds (F-A3 follow-up)', () => {
  const text = normalized(source('app/(tabs)/index.tsx'));
  const row = text.indexOf('<View style={styles.languages}>');
  assert.ok(row >= 0, 'the language row is a plain View');
  assert.doesNotMatch(text, /\b(?:accessibilityRole|role)="radiogroup"/, 'no radiogroup on the Report tab');
  const start = text.indexOf('<SecondaryButton', row);
  const tag = text.slice(start, text.indexOf('/>', start));
  assert.match(tag, /accessibilityRole="radio"/);
  assert.match(tag, /selected=\{option\.tag === language\}/);
  assert.match(tag, /accessibilityLanguage=\{option\.tag\}/);
});

test('the Something else option is passed as an action', () => {
  const text = normalized(source('app/result.tsx'));
  const at = text.indexOf("label: 'Something else'");
  assert.ok(at >= 0);
  const start = text.lastIndexOf('<CategoryOption', at);
  const tag = text.slice(start, text.indexOf('/>', at));
  assert.match(tag, /\baction\b/);
  assert.match(tag, /onPress=\{showMore\}/);
});

test('the result header photo is named by Thumb', () => {
  const text = normalized(source('app/result.tsx'));
  assert.match(text, /<Thumb uri=\{photoUri\} \/>/);
  assert.doesNotMatch(text, /<Image\b/);
});

test('source guard: map markers are buttons, the label carries selected and the place is the address', () => {
  const code = source('app/(tabs)/map.tsx').replace(/\s+/g, ' ');
  const starts = [...code.matchAll(/<Marker\b/g)].map((match) => match.index);
  const markers = starts.map((at) => code.slice(at).split('</Marker>')[0]);
  assert.equal(markers.length, 2, 'pin and area markers');
  for (const tag of markers) {
    assert.match(tag, /accessibilityRole\s*=\s*["']button["']/, tag);
    assert.match(tag, /accessibilityLabel=\{name\}/, tag);
    assert.doesNotMatch(tag, /accessibilityState/, tag);
    assert.doesNotMatch(tag, /accessibilityLabel=\{`/);
  }
  assert.match(code, /const name = mark\.kind === 'pin' \? placeLabel\(mark\.cluster, mark\.cluster\.id === activeId\) : areaLabel\(mark\.area\.reports, mark\.area\.places, mark\.area\.partial, mark\.area\.demos, mark\.area\.demoPartial\);/);
  assert.doesNotMatch(code, /agencyTitle|authorityOf|latest\.(?:display_name|address|agency)\b/, 'the pin reads the place through mapPlace, which fills what the privacy projection drops');
});

test('source guard: closing the card moves focus to its row when the list shows it, else the map header', () => {
  const text = source('app/(tabs)/map.tsx');
  const code = text.replace(/\s+/g, ' ');
  assert.match(code, /<Text ref=\{header\}[^>]*accessibilityRole="header"|accessibilityRole="header"[^>]*ref=\{header\}/);
  assert.match(code, /moveFocus\(/);
  const closeAt = text.indexOf('function closeCard() {');
  assert.ok(closeAt >= 0, 'closeCard is a press handler, so it must take no arguments: the press event would arrive as one');
  const closeBody = braced(text, text.indexOf('{', closeAt)).replace(/\s+/g, ' ');
  assert.match(closeBody, /^\{ const row = opened\?\.id \?\? null; setOpened\(null\); focusBack\(row\); \}$/);
  const backAt = text.indexOf('function focusBack(row: string | null, speech?: string) {');
  assert.ok(backAt >= 0, 'no focusBack');
  const back = braced(text, text.indexOf('{', backAt)).replace(/\s+/g, ' ');
  assert.match(back, /if \(focusTimer\.current\) \{ clearTimeout\(focusTimer\.current\); \}/);
  assert.match(
    back,
    /focusTimer\.current = setTimeout\(\(\) => \{ moveFocus\(\(row && rows\.current\.get\(row\)\) \|\| header\.current\); if \(speech\) \{ focusTimer\.current = setTimeout\(\(\) => announce\(speech\), SPEECH_AFTER_FOCUS_MS\); \} \}, FOCUS_DELAY_MS\);/,
    'focus the row, else the header, and speak only after the focus move so it is not cut off',
  );
  assert.match(code, /const SPEECH_AFTER_FOCUS_MS = 500;/);
  assert.match(code, /<PlaceList\b[^>]*\browRef=\{rememberRow\}/, 'the list hands its rows to the map');
  const remember = braced(text, text.indexOf('{', text.indexOf('function rememberRow('))).replace(/\s+/g, ' ');
  assert.match(remember, /rows\.current\.set\(id, node\)/);
  assert.match(remember, /rows\.current\.delete\(id\)/, 'an unmounted row must not be focused');
  assert.match(code, /function chooseFromList\(cluster: ReportCluster\) \{ open\(cluster\);/);
  assert.match(code, /onPress=\{\(\) => \{ opening\.current\.touched\(\); open\(mark\.cluster\); \}\}/);
  assert.match(code, /setTimeout\(/);
  assert.match(code, /clearTimeout\(/);
  const close = code.match(/onClose=\{([^}]*)\}/)?.[1] ?? '';
  assert.match(close, /closeCard/);
  const deselect = code.match(/onPress=\{\(event\) => \{.*?\}\}/)?.[0] ?? '';
  assert.match(
    deselect,
    /const action: string \| undefined = event\.nativeEvent\.action; if \(action !== 'marker-press' && action !== 'callout-press' && opened\) \{ setOpened\(null\); focusBack\(null\); \}/,
    'a map tap closes the card and moves focus to the map header, not through closeCard, which would pick a list row',
  );
});

test('source guard: the card takes screen reader focus after it mounts, with a delay cleared on unmount', () => {
  const code = source('components/ClusterCard.tsx').replace(/\s+/g, ' ');
  assert.match(code, /const timer = setTimeout\(\(\) => moveFocus\(focusTarget\.current\), FOCUS_DELAY_MS\);/);
  assert.match(code, /<Text ref=\{focusTarget\}/);
  assert.match(code, /return \(\) => clearTimeout\(timer\); \}, \[focusKey\]\);/, 'focus moves when a place is opened, not when its id changes');
  assert.match(code, /<PlusOne key=\{reportId\} reportId=\{reportId\} cluster=\{cluster\} onNote=\{setPlusOneNote\} \/>/, '"+1 added" lasts while the card shows the report the user opened, and the +1 goes on that report');
  assert.match(code, /reportId: string;/);
  assert.doesNotMatch(code, /<PlusOne key=\{cluster\.id\}/, 'a regroup changes cluster.id and would reset "+1 added"');
  const map = source('app/(tabs)/map.tsx').replace(/\s+/g, ' ');
  const card = map.slice(map.indexOf('<ClusterCard'), map.indexOf('/>', map.indexOf('<ClusterCard')));
  assert.match(card, /reportId=\{opened\.report\._id\}/, 'followOpened keeps opened.report across regroups, so the key stays');
  assert.doesNotMatch(code, /placeKey|\}, \[cluster\.id\]\);/);
  assert.match(code, /<View style=\{\[styles\.sheet, maxHeight !== undefined && \{ maxHeight \}, top !== undefined && \{ top \}\]\} onLayout=\{onLayout\} onAccessibilityEscape=\{onClose\} ?>/, 'the VoiceOver escape gesture closes the card');
  assert.match(code, /setTimeout\(/);
  assert.match(code, /clearTimeout\(/);
  const delay = Number(source('components/ui.tsx').match(/export const FOCUS_DELAY_MS\s*=\s*(\d+)/)?.[1]);
  assert.ok(delay >= 100 && delay <= 300, `delay ${delay}`);
});

test('source guard: the PlaceList row is a 48 high button named by placeLabel', () => {
  const text = source('components/PlaceList.tsx');
  const tag = pressableTag(text, text.indexOf('<Pressable')).replace(/\s+/g, ' ');
  assert.match(tag, /accessibilityRole\s*=\s*["']button["']/);
  assert.match(tag, /accessibilityLabel=\{placeLabel\(item, false\)\}/, 'the selection is in accessibilityState, not the label');
  assert.match(tag, /accessibilityState=\{\{ selected: item\.id === selectedId \}\}/);
  assert.match(tag, /item\.id === selectedId && styles\.selected/, 'the selected row looks selected');
  const listStyles = text.slice(text.indexOf('StyleSheet.create'));
  assert.match(styleEntry(listStyles, 'selected'), /borderLeftColor:\s*colors\.accentBorder\b/);
  assert.match(text.replace(/\s+/g, ' '), /\{item\.id === selectedId \? <Icon name="check"/, 'a check mark, not only colour');
  atLeast(sizesOf(tag, text.slice(text.indexOf('StyleSheet.create')), 'minHeight'), 'PlaceList row minHeight');
  assert.doesNotMatch(text, /numberOfLines/);
  assert.match(text, /sortPlaces\(/);
  assert.match(text, /No reports on the map yet\./);
});

test('source guard: the map list toggle is a 48 button that names its visible word', () => {
  const code = source('app/(tabs)/map.tsx');
  const at = code.indexOf('Show places as a list');
  assert.ok(at >= 0, 'no list toggle label');
  assert.match(code, /Show the map/);
  assert.match(code, /<PlaceList\b/);
  const start = code.lastIndexOf('<Pressable', at);
  assert.ok(start >= 0 && at - start < 600, 'toggle must be a Pressable');
  const tag = pressableTag(code, start).replace(/\s+/g, ' ');
  assert.match(tag, /accessibilityRole\s*=\s*["']button["']/);
  const styles = code.slice(code.indexOf('StyleSheet.create'));
  atLeast(sizesOf(tag, styles, 'minHeight'), 'toggle minHeight');
  atLeast(sizesOf(tag, styles, 'minWidth'), 'toggle minWidth');
  assert.match(code, /'List'/);
  assert.match(code, /'Map'/);
  assert.match(code, /announce\(modeText\(/);
});

test('source guard: SilentCallout keeps a real child and the map wrapper is not flattened', () => {
  const code = source('app/(tabs)/map.tsx').replace(/\s+/g, ' ');
  const at = code.indexOf('function SilentCallout()');
  assert.ok(at >= 0, 'SilentCallout is missing');
  const callout = code.slice(at, code.indexOf('</Callout>', at));
  assert.match(callout, /<Callout tooltip \{\.\.\.\(Platform\.OS === 'ios' \? TOUCH_THROUGH : null\)\}>\s*<View collapsable=\{false\} style=\{styles\.silent\} \/>/);
  assert.match(code, /\bsilent: \{ width: 1, height: 1 \}/);
  assert.match(code, /<View style=\{\[styles\.mapArea, \{ top: layout\.mapTop \}\]\} collapsable=\{false\}/);
  assert.equal((code.match(/<SilentCallout \/>/g) ?? []).length, 2);
});

test('source guard: an open card follows its place when a new report regroups it', () => {
  const code = source('app/(tabs)/map.tsx').replace(/\s+/g, ' ');
  assert.match(code, /import \{ followOpened, openCluster, roundCoord \} from '\.\.\/\.\.\/clusterMatch';/);
  assert.match(code, /import \{ (type ErrorBoundaryProps, )?useIsFocused \} from 'expo-router';/);
  assert.match(code, /const shownTab = useIsFocused\(\);/);
  assert.match(code, /const selected = openCluster\(opened, clusters\);/, 'the card shows the place the user opened');
  assert.match(code, /const activeId = selected\?\.id \?\? null;/);
  const text = source('app/(tabs)/map.tsx');
  const effectAt = text.lastIndexOf('useEffect(() => {', text.indexOf('followOpened(opened, clusters)'));
  const effect = braced(text, text.indexOf('{', effectAt)).replace(/\s+/g, ' ');
  assert.match(
    effect,
    /^\{ if \(!opened \|\| !clusters\) \{ return; \} const next = followOpened\(opened, clusters\); if \(next === opened\) \{ return; \} setOpened\(\(current\) => \(current === opened \? next : current\)\); if \(!next && shownTab\) \{ focusBack\(null, placeGoneText\(\)\); \} \}$/,
    'follow the regroup or close a vanished place, without undoing a newer open; speak only on the Map tab',
  );
  const deps = text.slice(effectAt).match(/\n  \}, \[([^\]]*)\]\);/)?.[1];
  assert.equal(deps, 'opened, clusters, shownTab', 'the effect must rerun when the clusters change');
  const openFn = braced(text, text.indexOf('{', text.indexOf('function open(cluster: ReportCluster)'))).replace(/\s+/g, ' ');
  assert.match(
    openFn,
    /setOpened\(\(last\) => \(\{ id: cluster\.id, report: last && last\.id === cluster\.id \? last\.report : cluster\.latest, focus: \(last\?\.focus \?\? 0\) \+ 1, unfolded: last\?\.unfolded \?\? false, \}\)\);/,
    'opening the place already open keeps the report it is anchored on',
  );
  assert.match(code, /<ClusterCard\b[^>]*\bfocusKey=\{opened\.focus\}/);
  for (const use of ['groupIntoAreas(clusters, region, area, activeId, ', 'selected={mark.cluster.id === activeId}', 'selectedId={activeId}']) {
    assert.ok(code.includes(use), `the followed place is the active one: ${use}`);
  }
  assert.doesNotMatch(code, /setSelectedId|const \[selectedId/, 'one source of truth for the open place');
});

test('source guard: the list sits below the summary and above the card, rows know the selection', () => {
  const code = source('app/(tabs)/map.tsx').replace(/\s+/g, ' ');
  assert.match(code, /<ClusterCard[^>]*onLayout=/);
  assert.doesNotMatch(code, /320/);
  const list = source('components/PlaceList.tsx').replace(/\s+/g, ' ');
  assert.match(list, /accessibilityState=\{\{ selected: item\.id === selectedId \}\}/);
  assert.match(code, /animateToRegion\(/);
});

test('source guard: the summary comes first and the map starts below it, so screen readers reach the heading and List before the pins (2.4.3)', () => {
  const text = source('app/(tabs)/map.tsx');
  const view = text.slice(text.indexOf('return (', text.indexOf('function LiveMap()')));
  const summaryAt = view.indexOf('<Summary');
  const mapAt = view.indexOf('<MapView');
  assert.ok(summaryAt >= 0 && mapAt > summaryAt, 'the Summary must come before the map in the tree');
  const code = text.replace(/\s+/g, ' ');
  assert.match(code, /fullSummary: fullSummaryHeight,/, 'the summary keeps its place while loading, so the map does not jump when the places arrive');
  assert.match(code, /const \[fullSummaryHeight, setFullSummaryHeight\] = useState\(120\);/);
  assert.match(code, /const mapHidden = list \|\| !clusters \|\| hidden;/, 'with no places the map is empty, and TalkBack would reach it before the offline panel');
  const flat = view.replace(/\s+/g, ' ');
  const wrapperAt = flat.lastIndexOf('<View', flat.indexOf('<MapView'));
  const wrapper = flat.slice(wrapperAt, flat.indexOf('<MapView'));
  assert.match(wrapper, /^<View style=\{\[styles\.mapArea, \{ top: layout\.mapTop \}\]\}/, 'Android and iOS order siblings by position, so the map must start below the summary');
  assert.doesNotMatch(wrapper, /absoluteFill/);
  assert.match(
    wrapper,
    /onLayout=\{\(event\) => setMapSize\(\{ width: event\.nativeEvent\.layout\.width, height: event\.nativeEvent\.layout\.height \}\)\}/,
    'pins group by the size of the map, not the window',
  );
  assert.match(code, /const \[mapSize, setMapSize\] = useState<\{ width: number; height: number \} \| null>\(null\);/);
  assert.match(code, /const area = mapSize && mapSize\.width > 0 && mapSize\.height > 0 \? mapSize : size;/, 'a map squeezed to nothing must not group every pin into one cell');
  assert.match(code, /\[clusters, region, area\.width, area\.height, activeId, size\.fontScale\]/);
  assert.equal(normalized(styleEntry(text, 'mapArea')), "{ position: 'absolute', left: 0, right: 0, bottom: 0 }");
  const list = flat.slice(flat.indexOf('<PlaceList'), flat.indexOf('/>', flat.indexOf('<PlaceList')));
  assert.match(list, /\btop=\{layout\.mapTop \+ \(stale && !joined \? noticeInset\(noticeHeight\) : 0\)\}/, 'the list starts where the map does, below the stale panel when that stays put');
});

test('source guard: the map shows an offline state and says when it goes offline or loads, only on the Map tab (4.1.3)', () => {
  const text = source('app/(tabs)/map.tsx');
  const code = text.replace(/\s+/g, ' ');
  assert.match(code, /import \{ useConvexConnectionState, useQuery \} from 'convex\/react';/);
  assert.match(code, /import \{ CONNECTING, CONNECTING_SPOKEN_MS, type MapNews, OFFLINE_AFTER_MS, mapStatus, statusNews \} from '\.\.\/\.\.\/mapStatus';/);
  const at = text.indexOf('function LiveStatus(');
  assert.ok(at >= 0, 'the status lives in its own component, so connection changes do not re-render the map');
  const body = braced(text, text.indexOf('}) {', at) + 3).replace(/\s+/g, ' ');
  const live = braced(text, text.indexOf('{', text.indexOf('function LiveMap()'))).replace(/\s+/g, ' ');
  assert.doesNotMatch(live, /useConvexConnectionState/, 'LiveMap must not subscribe to the connection state');
  assert.match(live, /<LiveStatus clusters=\{clusters\} shownTab=\{shownTab\} top=\{insets\.top\} mapTop=\{layout\.mapTop\} away=\{hidden \|\| joined\} notice=\{noticeHeight\} room=\{noticeRoom\(floor, layout\.mapTop\)\} onStale=\{setStale\} onNotice=\{setNoticeHeight\} \/>/);
  assert.equal((text.match(/useConvexConnectionState\(\)/g) ?? []).length, 2, 'only the stale panel after a load and Try again read the socket');
  assert.doesNotMatch(body.slice(0, body.indexOf('const down =')), /connection\./, 'loading and offline before a load are still decided by waiting, not by the socket, which can look open while dead');
  assert.match(body, /const \[said, setSaid\] = useState<MapNews \| null>\(null\);/);
  assert.match(body, /const loaded = clusters !== undefined;/);
  assert.match(body, /const status = mapStatus\(\{ loaded, waited, warned: said === 'offline' \}\);/);
  assert.match(
    body,
    /useEffect\(\(\) => \{ if \(loaded\) \{ return; \} const wait = setTimeout\(\(\) => setWaited\(true\), OFFLINE_AFTER_MS\); return \(\) => clearTimeout\(wait\); \}, \[loaded\]\);/,
    'the wait starts when the map mounts without places and is cleared on unmount',
  );
  const effectAt = text.lastIndexOf('useEffect(() => {', text.indexOf('statusNews(said, status)'));
  const effect = braced(text, text.indexOf('{', effectAt)).replace(/\s+/g, ' ');
  assert.equal(
    effect,
    "{ const news = statusNews(said, status); if (!news || !shownTab) { return; } if (timer.current) { clearTimeout(timer.current); } timer.current = setTimeout(() => { setSaid(news); announce(news === 'loaded' ? mapLoadedText(latest.current ?? []) : mapOfflineText()); }, SPEECH_AFTER_FOCUS_MS); }",
    'speak after TalkBack has settled focus on the new content, or the focus move cuts the message off',
  );
  assert.equal(
    text.slice(effectAt).match(/\n  \}, \[([^\]]*)\]\);/)?.[1],
    'status, said, shownTab',
    'a place update must not restart the wait, so the latest places are read when it ends',
  );
  assert.match(
    body,
    /useEffect\( \(\) => \(\) => \{ if \(timer\.current\) \{ clearTimeout\(timer\.current\); timer\.current = null; \} \}, \[shownTab\], \);/,
    'a message waiting to be spoken is dropped when the tab loses focus or the map unmounts',
  );
  assert.match(body, /if \(status === 'loading'\) \{ return \( <View style=\{styles\.loading\}> <ActivityIndicator color=\{colors\.accentText\} \/> <Text style=\{type\.data\}>\{CONNECTING\}<\/Text> <\/View> \); \}/);
  assert.match(
    body,
    /if \(status === 'offline'\) \{ return \( <View style=\{\[styles\.offline, \{ top: top \+ 4 \}\]\}> <Text accessibilityRole="header" style=\{type\.heading\}>\{mapOfflineTitle\(\)\}<\/Text> <Text style=\{type\.bodyMuted\}>\{mapOfflineMessage\(\)\}<\/Text> <\/View> \); \}/,
    'the offline title is the screen heading while no summary is drawn, and the panel sits at the top so it fits in landscape',
  );
  assert.doesNotMatch(normalized(styleEntry(text, 'offline')), /top:/);
  assert.doesNotMatch(code, /clusters === undefined \?/, 'Connecting must not stay up forever');
});

test('source guard: a map that fails to load shows a failure screen with Try again and says so (3.3.1, 4.1.3)', () => {
  const text = source('app/(tabs)/map.tsx');
  const code = text.replace(/\s+/g, ' ');
  assert.match(code, /import \{ type ErrorBoundaryProps, useIsFocused \} from 'expo-router';/);
  const at = text.indexOf('export function ErrorBoundary({ retry }: ErrorBoundaryProps) {');
  assert.ok(at >= 0, 'map.tsx must export an ErrorBoundary, or a failed query crashes the app');
  const body = braced(text, text.indexOf('{', text.indexOf(') {', at))).replace(/\s+/g, ' ');
  assert.match(body, /const shownTab = useIsFocused\(\);/);
  assert.match(
    body,
    /useEffect\(\(\) => \{ if \(!shownTab\) \{ return; \} const timer = setTimeout\(\(\) => announce\(mapFailedText\(\)\), SPEECH_AFTER_FOCUS_MS\); return \(\) => clearTimeout\(timer\); \}, \[shownTab\]\);/,
  );
  assert.match(body, /<EmptyState icon="map" title=\{mapFailedTitle\(\)\} message=\{mapFailedMessage\(\)\}> <SecondaryButton label="Try again" onPress=\{tryAgain\} \/> \{waiting \? <Text style=\{type\.bodyMuted\}>\{mapStillOfflineText\(\)\}<\/Text> : null\} <\/EmptyState>/);
  const empty = source('components/EmptyState.tsx').replace(/\s+/g, ' ');
  assert.match(empty, /children\?: ReactNode;/);
  assert.match(empty, /<Text style=\{\[type\.bodyMuted, styles\.center\]\}>\{message\}<\/Text> \{children\} <\/ScrollView>/);
});

test('source guard: both platforms give both markers a title and the silent callout', () => {
  const code = source('app/(tabs)/map.tsx').replace(/\s+/g, ' ');
  const markers = [...code.matchAll(/<Marker\b/g)].map((m) => code.slice(m.index).split('</Marker>')[0]);
  assert.equal(markers.length, 2, 'pin and area markers');
  for (const tag of markers) {
    assert.match(tag, / title=\{name\} /, tag);
    assert.equal((tag.match(/\btitle=/g) ?? []).length, 1, tag);
    assert.match(tag, /<SilentCallout \/> $/, tag);
    assert.doesNotMatch(tag, /Platform/, tag);
  }
  assert.match(code, /import MapView, \{[^}]*\bCallout\b[^}]*\} from 'react-native-maps'/);
  assert.doesNotMatch(code, /<Callout tooltip>\s*<View \/>/);
});

test('source guard: the legend label comes from legendLabel', () => {
  const code = source('app/(tabs)/map.tsx');
  assert.match(code, /legendLabel\(/);
  assert.doesNotMatch(code, /\$\{counts\.get\(authority\.key\) \?\? 0\} reports/);
});

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('secondary button borders reach 3:1 against the background, in both themes', async () => {
  const { TOKENS } = await import('../src/tokens.ts');
  const ui = source('components/ui.tsx');
  const border = styleEntry(ui.slice(ui.indexOf('StyleSheet.create')), 'secondary').match(/borderColor:\s*colors\.(\w+)/)?.[1];
  assert.ok(border, 'secondary needs a theme border colour');
  for (const scheme of ['light', 'dark']) {
    const ratio = contrast(TOKENS[scheme][border], TOKENS[scheme].background);
    assert.ok(ratio >= 3, `${scheme}: secondary border ${border} is ${ratio.toFixed(2)}:1`);
  }
});

test('revealOffset puts a target at the top of the viewport, clamped to the scrollable range', () => {
  assert.equal(revealOffset(300, 1200, 800), 300);
  assert.equal(revealOffset(500, 1200, 800), 400);
  assert.equal(revealOffset(300, 600, 800), 0);
  assert.equal(revealOffset(0, 1200, 800), 0);
});

test('source guard: FaultCard passes a focus ref to its heading', () => {
  const code = source('components/ResultParts.tsx').replace(/\s+/g, ' ');
  assert.match(code, /titleRef\?: ComponentProps<typeof Text>\['ref'\];/);
  assert.match(code, /\{title \? <Text ref=\{titleRef\} accessibilityRole="header" accessibilityLabel=\{titleLabel\}/);
});

test('source guard: the 911 card takes screen reader focus on its title, after a delay cleared on unmount', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.match(code, /<FaultCard titleRef=\{titleRef\} titleLabel=\{emergencyText\(\)\} kicker="Possible emergency" title="This looks dangerous\. Call 911\."/);
  assert.equal(
    functionText('app/result.tsx', ['sayWarning']).replace(/\s+/g, ' '),
    "function sayWarning() { warningGiven.current = false; pendingSpeech.current = null; focusSoon('report'); }",
    'the warning goes through the one focus queue, so an older move cannot land after it',
  );
  assert.doesNotMatch(code, /const FOCUS_DELAY_MS =/, 'the delay is the shared one from ui.tsx');
});

test('source guard: the result screen scrolls the 911 card into view, clamped to the content', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.equal(code.split('<ScrollView ref={scroller}').length - 1, 1, 'one ScrollView holds the scroller ref');
  const open = code.slice(code.indexOf('<ScrollView ref={scroller}'));
  const tag = open.slice(0, open.indexOf('<CategoryHeader'));
  assert.ok(tag.length > 0, 'the scroller starts with the category header');
  assert.match(tag, /onLayout=\{\(event\) => \{ viewportHeight\.current = event\.nativeEvent\.layout\.height; \}\}/);
  assert.match(tag, /onContentSizeChange=\{\(_, height\) => \{ contentHeight\.current = height; revealEmergency\('size'\); \}\}/);
  assert.ok(open.indexOf('<ReportCard report={report} titleRef={reportTitle} />') > 0, 'the report card sits in the scroller');
  assert.match(
    code,
    /<View key=\{report\.emergency \? 'warning' : 'report'\} style=\{styles\.section\} onLayout=\{\(event\) => \{ emergencyTop\.current = event\.nativeEvent\.layout\.y; revealEmergency\('layout'\); \}\} ?> <ReportCard report=\{report\} titleRef=\{reportTitle\} \/>/,
  );
  const at = code.indexOf('function revealEmergency(');
  assert.ok(at >= 0, 'no revealEmergency');
  const reveal = code.slice(at, code.indexOf('const classifying', at));
  assert.match(reveal, /scroller\.current\?\.scrollTo\(\{ y: revealOffset\(emergencyTop\.current, contentHeight\.current, viewportHeight\.current\), animated: !reduceMotion \}\)/);
});

const functionText = (path, names) => {
  const file = ts.createSourceFile(path, source(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = {};
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && names.includes(node.name?.text)) found[node.name.text] = node.getText(file);
    ts.forEachChild(node, visit);
  };
  visit(file);
  for (const name of names) assert.ok(found[name], `${name} moved`);
  return names.map((name) => found[name]).join('\n');
};

const build = (code, names, deps) => {
  const js = ts.transpile(`function make() { ${code}\nreturn { ${names.join(', ')} }; }`, { target: ts.ScriptTarget.ES2022 });
  return new Function(...Object.keys(deps), `${js}\nreturn make();`)(...Object.values(deps));
};

const focusParts = (deps, { deferred = false } = {}) => {
  const file = ts.createSourceFile('result.tsx', source('app/result.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let effect = null;
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'useEffect' && node.arguments[1]?.getText(file) === '[focusRequest]') {
      effect = node.arguments[0].getText(file);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(effect, 'focus moves are scheduled by an effect on focusRequest, after React commits the new view');
  const holder = {};
  let cleanup;
  let waiting = null;
  const commit = () => {
    if (waiting) {
      const next = waiting.next;
      waiting = null;
      cleanup?.();
      cleanup = holder.runFocus(next);
    }
  };
  const scope = {
    ...deps,
    setFocusRequest: (next) => {
      waiting = { next };
      if (!deferred) {
        commit();
      }
    },
  };
  const built = build(`${functionText('app/result.tsx', ['focusSoon', 'say'])}\nconst runFocus = (focusRequest) => (${effect})();`, ['focusSoon', 'say', 'runFocus'], scope);
  holder.runFocus = built.runFocus;
  return { focusSoon: built.focusSoon, say: built.say, commit, unmountFocus: () => cleanup?.() };
};

const revealDeps = (emergency, top, scrolls, reduceMotion = false, animated = []) => ({
  reduceMotion,
  report: { emergency },
  reveal: { current: { layout: false, size: false, done: false } },
  emergencyTop: { current: top },
  contentHeight: { current: 2000 },
  viewportHeight: { current: 700 },
  scroller: {
    current: {
      scrollTo: (to) => {
        scrolls.push(to.y);
        animated.push(to.animated);
      },
    },
  },
  revealOffset,
});

test('the 911 card is scrolled into view when it is laid out and again once the content size is known, then not on later layout changes', () => {
  const run = (order) => {
    const scrolls = [];
    const deps = revealDeps(true, null, scrolls);
    const { revealEmergency } = build(functionText('app/result.tsx', ['revealEmergency']), ['revealEmergency'], deps);
    for (const seen of order) {
      if (seen === 'layout') deps.emergencyTop.current = 600;
      revealEmergency(seen);
    }
    return scrolls;
  };
  assert.deepEqual(run(['size', 'layout', 'size', 'layout']), [600]);
  assert.deepEqual(run(['layout', 'size', 'size', 'layout']), [600, 600]);
  const none = [];
  build(functionText('app/result.tsx', ['revealEmergency']), ['revealEmergency'], revealDeps(false, 600, none)).revealEmergency('layout');
  assert.deepEqual(none, [], 'no 911 card, no scroll');
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.match(code, /setReport\(null\); emergencyTop\.current = null; reveal\.current = \{ layout: false, size: false, done: false \};/);
});

test('a focus move lands after 250 ms, its speech and any said meanwhile follow 500 ms after the focus call, and nothing happens once Result is gone', () => {
  const log = [];
  let now = 0;
  let timers = [];
  let next = 1;
  const deps = {
    heading: { current: 'heading' },
    firstMore: { current: 'more' },
    reportTitle: { current: null },
    checkingText: { current: null },
    noCheckMessage: { current: null },
    duplicateRow: { current: null },
    retryLink: { current: null },
    faultLine: { current: 'fault' },
    routeName: { current: 'route' },
    pendingSpeech: { current: null },
    focusTimer: { current: undefined },
    live: { current: true },
    FOCUS_DELAY_MS: 250,
    SPEECH_AFTER_FOCUS_MS: 500,
    moveFocus: realMoveFocus((node) => log.push(`${now} focus ${node}`)),
    announce: (text) => log.push(`${now} say ${text}`),
    setTimeout: (fn, ms) => {
      const id = next++;
      timers.push({ id, at: now + ms, fn });
      return id;
    },
    clearTimeout: (id) => {
      timers = timers.filter((timer) => timer.id !== id);
    },
  };
  const advance = (ms) => {
    const until = now + ms;
    for (;;) {
      const due = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) {
        break;
      }
      timers = timers.filter((timer) => timer !== due);
      now = due.at;
      due.fn();
    }
    now = until;
  };
  const { focusSoon, say } = focusParts(deps);

  focusSoon('heading', ['Pothole.']);
  say('Checking.');
  advance(249);
  assert.deepEqual(log, []);
  advance(1);
  assert.deepEqual(log, ['250 focus heading']);
  advance(100);
  say('No open reports.');
  advance(399);
  assert.deepEqual(log, ['250 focus heading'], 'nothing is said until 500 ms after the focus call');
  advance(1);
  assert.deepEqual(log, ['250 focus heading', '750 say Pothole.', '750 say Checking.', '750 say No open reports.']);
  say('Later.');
  assert.equal(log.at(-1), '750 say Later.', 'with no move pending, speech is said at once');

  log.length = 0;
  focusSoon('heading', ['A']);
  focusSoon('more');
  advance(250);
  advance(500);
  assert.deepEqual(log, ['1000 focus more', '1500 say A'], 'a newer move replaces the target and keeps the speech');

  log.length = 0;
  focusSoon('heading', ['B']);
  advance(300);
  focusSoon('more', ['C']);
  advance(250);
  advance(500);
  assert.deepEqual(log, ['1750 focus heading', '2050 focus more', '2550 say B', '2550 say C'], 'a move made while speech waits carries it to the new move');

  log.length = 0;
  focusSoon('report', ['Ready.']);
  advance(750);
  assert.deepEqual(log, ['3300 say Ready.'], 'speech is still said when the focus target is gone');

  log.length = 0;
  deps.live.current = false;
  focusSoon('report', ['Your report is ready.']);
  say('Late.');
  advance(1000);
  assert.deepEqual(log, [], 'once Result has unmounted, a late result neither moves focus nor speaks, and say() after an await is dropped too');
  assert.equal(timers.length, 0);

  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.match(code, /type FocusTarget = 'heading' \| 'more' \| 'report' \| 'checking' \| 'duplicate' \| 'retry' \| 'noCheck' \| 'fault' \| 'route';/);
  assert.match(code, /const SPEECH_AFTER_FOCUS_MS = 500;/);
  assert.doesNotMatch(code, /const FOCUS_DELAY_MS =/);
  assert.match(code, /useEffect\(\(\) => \{ live\.current = true; return \(\) => \{ live\.current = false; clearTimeout\(focusTimer\.current\); pendingSpeech\.current = null; \}; \}, \[\]\);/);
});

test('when Result unmounts or its effects re-run mid-move, queued speech is dropped, so later speech is neither swallowed nor replayed', () => {
  const file = ts.createSourceFile('result.tsx', source('app/result.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let mount = null;
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'useEffect' && node.arguments[0]?.getText(file).includes('live.current = true')) {
      mount = node.arguments[0].getText(file);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(mount, 'no mount effect');
  const log = [];
  let now = 0;
  let timers = [];
  let next = 1;
  const deps = {
    heading: { current: 'heading' },
    firstMore: { current: 'more' },
    reportTitle: { current: null },
    checkingText: { current: null },
    noCheckMessage: { current: null },
    duplicateRow: { current: null },
    retryLink: { current: null },
    faultLine: { current: 'fault' },
    routeName: { current: 'route' },
    pendingSpeech: { current: null },
    focusTimer: { current: undefined },
    live: { current: true },
    FOCUS_DELAY_MS: 250,
    SPEECH_AFTER_FOCUS_MS: 500,
    moveFocus: realMoveFocus((node) => log.push(`focus ${node}`)),
    announce: (text) => log.push(`say ${text}`),
    setTimeout: (fn, ms) => {
      const id = next++;
      timers.push({ id, at: now + ms, fn });
      return id;
    },
    clearTimeout: (id) => {
      timers = timers.filter((timer) => timer.id !== id);
    },
  };
  const advance = (ms) => {
    const until = now + ms;
    for (;;) {
      const due = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) {
        break;
      }
      timers = timers.filter((timer) => timer !== due);
      now = due.at;
      due.fn();
    }
    now = until;
  };
  const { mountEffect } = build(`const mountEffect = ${mount};`, ['mountEffect'], deps);
  const { focusSoon, say } = focusParts(deps);
  let cleanup = mountEffect();
  focusSoon('heading', ['Pothole.']);
  advance(300);
  cleanup();
  cleanup = mountEffect();
  say('Checking.');
  assert.deepEqual(log, ['focus heading', 'say Checking.'], 'speech after the re-run is said at once, not queued behind a move that was cancelled');
  log.length = 0;
  focusSoon('more');
  advance(1000);
  assert.deepEqual(log, ['focus more'], 'the cancelled move\'s speech is not replayed by a later move');
  focusSoon('heading', ['Again.']);
  advance(300);
  cleanup();
  assert.equal(timers.length, 0, 'unmounting mid-move cancels the speech still to come');
  advance(2000);
  assert.deepEqual(log, ['focus more', 'focus heading'], 'nothing is said after unmount');
});

test('each Result view swap moves focus to the new heading, and what was announced is said after it', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.match(code, /setPicking\(true\); focusSoon\('heading', \[abstainText\(\)\]\);/);
  assert.match(
    code,
    /setPicking\(false\); const top = result\.top_k\[0\]; const \{ name, agency \} = describeCategory\(top\.label, result\); focusSoon\('heading', \[classificationText\(name, top\.prob, routedName\(location, agency\)\)\]\);/,
  );
  assert.match(code, /setError\(\(e instanceof Error \? e\.message : String\(e\)\) \|\| "Couldn't identify this photo\."\); focusSoon\('heading', \[classifyFailedText\(e instanceof TimeoutError\)\]\);/);
  assert.doesNotMatch(code, /announce\((abstainText|classificationText|classifyFailedText|reportWrittenText)\(/);
  assert.match(code, /function retryClassify\(\) \{ setError\(null\); setClassification\(null\); setClassifyAttempt\(\(n\) => n \+ 1\); focusSoon\('heading'\); \}/);
  assert.match(code, /function openPicker\(\) \{ if \(justWarned\.current\) \{ return; \} setPending\(selected\); setShowAll\([^;]*\); setPicking\(true\); focusSoon\('heading'\); \}/);
  assert.match(code, /const changed = pending !== selected; if \(changed\) \{ dropReport\(\); setSelected\(pending\); \} closePicker\(changed\); \}/);
  assert.match(code, /function closePicker\(changed = false\) \{ if \(justWarned\.current\) \{ return; \} reveal\.current = \{ layout: false, size: false, done: false \}; setPicking\(false\);/);
  assert.match(code, /<SecondaryButton label="Cancel" onPress=\{\(\) => closePicker\(\)\} \/>/, 'Cancel must not pass its press event as "changed"');
  assert.match(code, /function showMore\(\) \{ if \(justWarned\.current\) \{ return; \} setShowAll\(true\); focusSoon\('more'\); \}/);
  assert.match(code, /<Text ref=\{heading\} style=\{type\.category\}>Identifying…<\/Text>/);
  assert.match(code, /<FaultCard titleRef=\{heading\} kicker=\{`\$\{timedOut/);
  assert.match(code, /<Text ref=\{heading\} accessibilityRole="header" style=\{type\.heading\}>What is this\?<\/Text>/);
  assert.match(code, /<CategoryHeader titleRef=\{heading\} uri=\{photoUri\}/);
  assert.equal(code.match(/\b(?:ref|titleRef)=\{heading\}/g)?.length, 4, 'one heading per view');
  const parts = source('components/ResultParts.tsx').replace(/\s+/g, ' ');
  assert.match(parts, /titleRef\?: ComponentProps<typeof Text>\['ref'\]; \}\) \{ const styles = useStyles\(\); const \{ type \} = useTheme\(\); return \( <View style=\{styles\.categoryRow\}>/);
  assert.match(parts, /<Text ref=\{titleRef\} style=\{\[type\.(?:category|title2), styles\.grow\]\} accessibilityRole="header">/);
});

test('"Something else" moves focus to the first new category, and the categories are one radio group', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.match(code, /others\.map\(\(category, index\) => \( <CategoryOption key=\{category\.label\} optionRef=\{index === 0 \? firstMore : undefined\}/);
  const open = code.indexOf('<View accessibilityRole="radiogroup" collapsable={false}>');
  assert.ok(open >= 0, 'no radiogroup');
  const inside = code.slice(open, code.indexOf("label: 'Something else'", open));
  assert.match(inside, /classification\.top_k\.map/);
  assert.match(inside, /\{showAll \? others\.map\(/);
  assert.match(inside, /: null\} <\/View> \{showAll \? null : \( <CategoryOption option=\{\{ id: 'more', $/);
  const parts = source('components/ResultParts.tsx').replace(/\s+/g, ' ');
  assert.match(parts, /optionRef\?: ComponentProps<typeof Pressable>\['ref'\];/);
  assert.match(parts, /<Pressable ref=\{optionRef\} onPress=\{onPress\}/);
});

test('the duplicate choices are one radio group of two radios, so a screen reader says which is chosen and that there are two (F-A3, 1.3.1)', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.ok(
    code.includes(
      "{contextState === 'ready' && hasDuplicate && canReport ? ( <View style={styles.dupChoice} accessibilityRole=\"radiogroup\" collapsable={false}> <SecondaryButton label=\"Same issue, add mine\" accessibilityRole=\"radio\" selected={duplicate === 'confirm'} onPress={() => setDuplicate('confirm')} style={styles.cell} /> <SecondaryButton label=\"Different, file anyway\" accessibilityRole=\"radio\" selected={duplicate === 'file'} onPress={() => setDuplicate('file')} style={styles.cell} /> </View> ) : null}",
    ),
    'the two choices sit alone in a radiogroup and each is a radio checked by its own value',
  );
  assert.equal(code.split('accessibilityRole="radiogroup"').length - 1, 2, 'the categories and the duplicate choices');
});

test('every radiogroup keeps its own native view, since Fabric flattens a layout-only View and drops its role (F-A3 review)', () => {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.name.endsWith('.tsx')) {
        files.push(path);
      }
    }
  };
  walk(SRC);
  let groups = 0;
  for (const path of files) {
    const code = readFileSync(path, 'utf8').replace(/\s+/g, ' ');
    for (const match of code.matchAll(/\b(?:accessibilityRole|role)="radiogroup"/g)) {
      groups += 1;
      const start = code.lastIndexOf('<', match.index);
      const tag = code.slice(start, code.indexOf('>', match.index) + 1);
      assert.match(tag, /^<View\b/, `${path}: ${tag}`);
      assert.match(tag, /\bcollapsable=\{false\}/, `${path}: ${tag}`);
    }
  }
  assert.equal(groups, 2, 'the categories and the duplicate choices');
});

test('the written report takes focus at its title, then says it is ready; writing and the duplicate check say when they start', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.match(code, /setReportState\('loading'\); setReportError\(null\); say\(writingReportText\(languageName\(input\.language\)\)\);/);
  assert.match(
    code,
    /if \(written\.emergency\) \{ showEmergency\(written, selected, id\); \} else if \(id === reportRequest\.current\) \{ setReportFor\(selected\); setReport\(written\); setReportState\('idle'\); const news = reportWrittenText\(languageName\(written\.language\)\); if \(pickerOpen\.current\) \{ reportNews\.current = news; \} else \{ focusSoon\('report', \[news\]\); \} \}/,
  );
  assert.match(code, /function ReportCard\(\{ report, titleRef \}: \{ report: Report; titleRef: ComponentProps<typeof Text>\['ref'\] \}\)/);
  assert.match(code, /<LangText ref=\{titleRef\} lang=\{report\.language\} heading style=\{type\.category\}>\{report\.title\}<\/LangText>/);
  assert.match(code, /setContextState\('loading'\); const lost = refused === 'place'; tell\(lost \? placeNews\('finding', retry\) : checkStarts\(location, NEARBY_RADIUS_M, retry\)\);/);
});

test('both Copy buttons say "Copied" the same way while copied, and copied is not a selected state', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  const copy = code.slice(code.indexOf('function CopyButton('), code.indexOf('function OpenSf311('));
  assert.equal(copy.split('accessibilityLabel={copied ? `Copied. ${label}` : label}').length - 1, 2);
  assert.doesNotMatch(copy, /\bselected=/);
  assert.match(copy, /icon=\{copied \? 'check' : undefined\}/);
});

test('source guard: a new report clears the old 911 card position, and only a new category, a retried check, an emergency or an alert that speaks for the card drops a report', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.equal(code.split('dropReport();').length - 1, 4);
  assert.equal(code.split('setReport(null)').length - 1, 1, 'the report is reset in one place');
  assert.ok(/setReport\(null\); emergencyTop\.current = null;/.test(code), 'the report reset must clear emergencyTop');
});

test('source guard: the 911 card section is a direct child of the scroller, so its y is a scroll offset', () => {
  const file = ts.createSourceFile('result.tsx', source('app/result.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const unwrap = (node) => (ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node);
  const hasRef = (element) =>
    element.attributes.properties.some((prop) => ts.isJsxAttribute(prop) && prop.name.getText(file) === 'ref' && prop.initializer?.getText(file) === '{scroller}');
  const scroller = find(file, (node) => ts.isJsxElement(node) && node.openingElement.tagName.getText(file) === 'ScrollView' && hasRef(node.openingElement));
  assert.ok(scroller, 'no ScrollView with ref={scroller}');
  const sections = scroller.children
    .filter((child) => ts.isJsxExpression(child) && child.expression && ts.isConditionalExpression(child.expression))
    .map((child) => unwrap(child.expression.whenTrue))
    .filter((node) => ts.isJsxElement(node) && node.openingElement.getText(file).includes('emergencyTop.current = event.nativeEvent.layout.y'));
  assert.equal(sections.length, 1, 'the section that measures emergencyTop must be a direct child of the scroller');
  assert.ok(
    find(sections[0], (node) => ts.isJsxSelfClosingElement(node) && node.tagName.getText(file) === 'ReportCard'),
    'the measured section holds the report card',
  );
});

const startsWithWord = (spoken, visible) =>
  new RegExp(`^${visible.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(spoken);

test('source guard: index.tsx link and button names start with their visible label (WCAG 2.5.3)', () => {
  const file = ts.createSourceFile('index.tsx', source('app/(tabs)/index.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const unwrap = (node) => (ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node);
  const literal = (node) => (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : null);
  const read = (attr) => {
    const init = attr.initializer;
    if (init && ts.isStringLiteral(init)) {
      return { condition: null, values: [init.text] };
    }
    const value = init && ts.isJsxExpression(init) && init.expression ? unwrap(init.expression) : null;
    if (value && literal(value) !== null) {
      return { condition: null, values: [literal(value)] };
    }
    if (value && ts.isConditionalExpression(value)) {
      const values = [literal(unwrap(value.whenTrue)), literal(unwrap(value.whenFalse))];
      if (!values.includes(null)) {
        return { condition: unwrap(value.condition).getText(file), values };
      }
    }
    return null;
  };
  const checked = [];
  const visit = (node) => {
    const element = ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node);
    const attrs = element
      ? new Map(node.attributes.properties.filter(ts.isJsxAttribute).map((attr) => [attr.name.getText(file), attr]))
      : new Map();
    if (element && (['TextLink', 'PrimaryButton', 'SecondaryButton'].includes(node.tagName.getText(file)) || attrs.has('label'))) {
      const where = `index.tsx:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1}`;
      assert.ok(!node.attributes.properties.some(ts.isJsxSpreadAttribute), `${where}: no spread props on a labelled control`);
      if (attrs.has('accessibilityLabel')) {
        const name = read(attrs.get('accessibilityLabel'));
        const label = attrs.has('label') ? read(attrs.get('label')) : null;
        assert.ok(name && label, `${where}: label and accessibilityLabel must be string literals or ternaries of them`);
        const pairs =
          label.condition === null
            ? name.values.map((spoken) => [label.values[0], spoken])
            : (assert.equal(name.condition, label.condition, `${where}: the name must branch on the label's condition`),
              label.values.map((visible, i) => [visible, name.values[i]]));
        for (const [visible, spoken] of pairs) {
          assert.ok(startsWithWord(spoken, visible), `${where}: "${spoken}" should start with the word(s) "${visible}"`);
          checked.push(visible);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(checked.includes('Done') && checked.length >= 3, `checked only ${JSON.stringify(checked)}`);
});

test('source guard: the classify loading and error states scroll, each in its own scroller, so their buttons stay reachable in landscape and at large text', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.ok(!code.includes('<View style={styles.body}>'), 'a classify state body is a plain View again');
  const scroller = (key) => `<ScrollView (?=[^>]*\\bkey="${key}")(?=[^>]*\\bcontentContainerStyle=\\{styles\\.body\\})[^>]*>`;
  assert.ok(
    new RegExp(`if \\(error\\) \\{ return shell\\( ${scroller('classify-error')} \\{stepLine\\} <FaultCard[^]*?<PrimaryButton label="Retry"[^]*?<SecondaryButton label="Back to the photo"[^>]*/> </View> </ScrollView>, \\); \\}`).test(code),
    'the error state must scroll in its own keyed scroller, with Retry and Back to the photo inside it',
  );
  assert.ok(
    new RegExp(`return shell\\( ${scroller('classify-loading')} \\{stepLine\\} <View style=\\{styles\\.identRow\\}>[^]*?<SecondaryButton label="Cancel"[^>]*/> </View> </ScrollView>, \\); \\}`).test(code),
    'the loading state must scroll in its own keyed scroller, with Cancel inside it',
  );
  const body = code.match(/\bbody: \{([^}]*)\}/);
  assert.ok(body, 'styles.body is missing');
  assert.ok(/\bflexGrow: 1\b/.test(body[1]) && !/\bflex: 1\b/.test(body[1]), 'the state body must grow to the screen so the footer stays at the bottom when it fits');
});

test('the app follows the device orientation (WCAG 1.3.4)', () => {
  const app = JSON.parse(readFileSync(join(SRC, '..', 'app.json'), 'utf8'));
  assert.equal(app.expo.orientation, 'default');
  assert.equal(app.expo.ios?.infoPlist?.UISupportedInterfaceOrientations, undefined, 'an Info.plist orientation list would override "default" on iOS');
});

test('source guard: each screen is padded clear of the side safe areas, so the stack still reaches the screen edge for the iOS back swipe', () => {
  const code = source('app/_layout.tsx').replace(/\s+/g, ' ');
  assert.match(code, /import \{ useSafeAreaInsets \} from 'react-native-safe-area-context';/);
  const screens = code.slice(code.indexOf('function Screens()'), code.indexOf('export default function RootLayout()'));
  assert.match(screens, /const insets = useSafeAreaInsets\(\);/);
  assert.match(screens, /contentStyle: \{ backgroundColor: colors\.background, paddingLeft: insets\.left, paddingRight: insets\.right \}/, 'landscape content must stay clear of the Dynamic Island');
  const root = code.slice(code.indexOf('export default function RootLayout()'));
  assert.doesNotMatch(root, /SafeAreaView/, 'insetting the whole stack keeps the iOS 18 edge swipe back from starting in landscape');
  assert.doesNotMatch(code, /\borientation:/, 'a Stack orientation option would lock the orientation again');
});

test('source guard: TextLink is a button by default and passes a role and state through (4.1.2)', () => {
  const code = source('components/ui.tsx').replace(/\s+/g, ' ');
  const fn = code.slice(code.indexOf('export function TextLink('), code.indexOf('export function Square('));
  assert.match(fn, /accessibilityRole = 'button'/, 'every TextLink runs an action in the app, so a screen reader must call it a button, not a link');
  assert.match(fn, /accessibilityRole\?: 'link' \| 'button'/, 'TextLink takes only the link or button role');
  assert.match(fn, /<Pressable [^>]*accessibilityRole=\{accessibilityRole\}/);
  assert.match(fn, /<Pressable [^>]*accessibilityState=\{accessibilityState\}/);
});

const jsxAttrs = (node, file) => new Map(node.attributes.properties.filter(ts.isJsxAttribute).map((attr) => [attr.name.getText(file), attr]));
const jsxValue = (attr) => {
  const init = attr?.initializer;
  return init && ts.isJsxExpression(init) ? init.expression : init;
};
const jsxTrue = (attr) => !!attr && (!attr.initializer || jsxValue(attr)?.kind === ts.SyntaxKind.TrueKeyword);
const jsxMaybeTrue = (attr) => {
  if (!attr) return false;
  const value = jsxValue(attr);
  if (!value) return true;
  return !(value.kind === ts.SyntaxKind.FalseKeyword || (ts.isStringLiteral(value) && value.text === 'false'));
};
const jsxString = (attr) => {
  const value = jsxValue(attr);
  return value && (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) ? value.text : null;
};
const jsxTags = (root, names) => {
  const out = [];
  const visit = (node) => {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && names.includes(node.tagName.getText(root.getSourceFile()))) out.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return out;
};

test('the text copied for the city keeps the location when a fix has no street address', () => {
  const text = source('app/result.tsx');
  const file = ts.createSourceFile('result.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const declared = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'placeText');
  assert.ok(declared, 'result.tsx has placeText()');
  const placeText = new Function(`${ts.transpile(declared.getText(file), { target: ts.ScriptTarget.ES2022 })} return placeText;`)();
  const point = { lat: 37.774929, lng: -122.419416 };
  assert.equal(placeText('', point), '37.77493, -122.41942', 'a GPS fix with an empty address still copies its coordinates');
  assert.equal(placeText(undefined, point), '37.77493, -122.41942');
  assert.equal(placeText('400 Van Ness Ave', point), '400 Van Ness Ave (37.77493, -122.41942)');
  assert.equal(placeText('400 Van Ness Ave', null), '400 Van Ness Ave');
  assert.equal(placeText(undefined, null), '');
  assert.equal(placeText('', null), '');
});

test('the photo chip is one text, so a screen reader reads the source and the coordinates together', () => {
  const code = source('app/(tabs)/index.tsx').replace(/\s+/g, ' ');
  assert.ok(code.includes('<Text style={styles.chipText}> <Text style={styles.chipTag}>{SOURCE_TAG[fix.source]}</Text>'), 'the source is a span inside the chip text');
});

test('the report heading names its language, so heading navigation says which language the report is in', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.ok(code.includes('<SectionHead left={`Your report in ${languageName(report.language)}`} />'));
});

test('the fix time is one element named with the full sentence, after the duplicate count and its choice', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.ok(
    code.includes(
      "accessible accessibilityLabel={`Similar issues are typically fixed in about ${days(context.fix_time.median_days)}, most within ${days(context.fix_time.p75_days)}. ${context.fix_time.scope}`}",
    ),
    'the fix-time row reads the whole sentence as one element',
  );
  const count = code.indexOf('<DuplicateRow rowRef={duplicateRow}');
  const choice = code.indexOf('<View style={styles.dupChoice} accessibilityRole="radiogroup"');
  const fix = code.indexOf('Similar issues are typically fixed');
  assert.ok(count >= 0 && count < choice && choice < fix, 'swiping from the count reaches its Same issue or Different choice before the fix time');
});

test('a TextLink with an expanded state runs its own Expand or Collapse from the TalkBack actions menu (4.1.2)', () => {
  const text = source('components/ui.tsx');
  const file = ts.createSourceFile('ui.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const declared = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'toggleAction');
  assert.ok(declared, 'ui.tsx has toggleAction()');
  const toggleAction = new Function(`${ts.transpile(declared.getText(file).replace(/^export /, ''), { target: ts.ScriptTarget.ES2022 })} return toggleAction;`)();
  assert.equal(toggleAction(false, 'android'), 'expand');
  assert.equal(toggleAction(true, 'android'), 'collapse');
  assert.equal(toggleAction(undefined, 'android'), null, 'a TextLink with nothing to expand gets no action');
  assert.equal(toggleAction(false, 'ios'), null, 'iOS would list it as a custom action beside double-tap');
  const code = text.replace(/\s+/g, ' ');
  const fn = code.slice(code.indexOf('export function TextLink('), code.indexOf('export function Square('));
  assert.match(fn, /const toggle = toggleAction\(accessibilityState\?\.expanded, Platform\.OS\);/);
  assert.match(fn, /<Pressable [^>]*accessibilityActions=\{toggle \? \[\{ name: toggle \}\] : undefined\}/, 'React Native sends Expand or Collapse to JS only for listed actions');
  assert.match(
    fn,
    /onAccessibilityAction=\{ ?toggle \? \(event\) => \{ if \(event\.nativeEvent\.actionName === toggle\) \{ onPress\(\); \} \} : undefined ?\}/,
    'without this, the action flips the spoken state and opens or closes nothing',
  );
});

test('source guard: no TextLink claims the link role unless it opens a URL (4.1.2)', () => {
  const mentionsLink = (node) =>
    ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text === 'link') || !!ts.forEachChild(node, (child) => mentionsLink(child) || undefined);
  let seen = 0;
  for (const path of readdirSync(SRC, { recursive: true }).filter((name) => /\.tsx$/.test(name))) {
    const file = ts.createSourceFile(path, source(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    for (const link of jsxTags(file, ['TextLink'])) {
      seen += 1;
      const where = `${path}:${file.getLineAndCharacterOfPosition(link.getStart(file)).line + 1}`;
      const attrs = jsxAttrs(link, file);
      const role = [attrs.get('accessibilityRole'), attrs.get('role')].filter(Boolean);
      if (role.some((attr) => attr.initializer && mentionsLink(attr.initializer))) {
        const held = link.attributes.properties.find((one) => ts.isJsxSpreadAttribute(one) && one.expression.getText(file).startsWith('noLatePress('));
        assert.match((attrs.get('onPress') ?? held)?.getText(file) ?? '', /Linking\.openURL|openBrowserAsync|^\{\.\.\.noLatePress\(call911\)\}$/, `${where}: called a link but opens no URL`);
      }
    }
  }
  assert.ok(seen >= 5, `expected the app's TextLinks, found ${seen}`);
});

test('source guard: the brand bar is one accessible heading, so iOS reads its header role and label (1.3.1)', () => {
  const file = ts.createSourceFile('ui.tsx', source('components/ui.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const fn = file.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'BrandBar');
  assert.ok(fn, 'BrandBar exists');
  const byStyle = (style) => jsxTags(fn, ['View']).find((view) => jsxAttrs(view, file).get('style')?.initializer?.getText(file) === `{styles.${style}}`);
  const outer = byStyle('brandBar');
  const brand = byStyle('brand');
  assert.ok(outer && brand, 'BrandBar keeps its brandBar and brand Views');
  const hidden = (attrs) => {
    const important = attrs.get('importantForAccessibility');
    return (
      jsxMaybeTrue(attrs.get('accessibilityElementsHidden')) ||
      jsxMaybeTrue(attrs.get('aria-hidden')) ||
      (!!important && !['yes', 'auto'].includes(jsxString(important)))
    );
  };
  const b = jsxAttrs(brand, file);
  assert.ok(!brand.attributes.properties.some(ts.isJsxSpreadAttribute), 'no spread props on the brand View');
  assert.ok(jsxTrue(b.get('accessible')), 'without accessible, iOS ignores the role and label on a View and reads FIXLINE as plain text');
  assert.equal(jsxString(b.get('accessibilityRole')), 'header');
  assert.equal(b.get('accessibilityLabel')?.initializer?.getText(file), '{BRAND.name}', 'spoken "Fixline, heading"');
  assert.ok(!hidden(b), 'the heading must not be hidden from screen readers');
  for (const name of ['role', 'aria-label', 'aria-labelledby', 'accessibilityLabelledBy', 'accessibilityViewIsModal', 'aria-modal']) {
    assert.ok(!b.has(name), `${name} on the brand View would override its header role or "Fixline" label`);
  }
  const o = jsxAttrs(outer, file);
  assert.ok(!outer.attributes.properties.some(ts.isJsxSpreadAttribute), 'no spread props on the outer bar');
  for (const name of ['accessible', 'accessibilityRole', 'role', 'accessibilityLabel', 'aria-label', 'accessibilityLabelledBy', 'aria-labelledby', 'accessibilityViewIsModal', 'aria-modal']) {
    assert.ok(!(name === 'accessible' ? jsxMaybeTrue(o.get(name)) : o.has(name)), `the outer bar must not group the right-hand text into the heading (${name})`);
  }
  assert.ok(!hidden(o), 'the outer bar must not hide the heading');
});

test('release polish S5: v2.0 is named just "Fixline"; no user-visible "Fixline SF" is left in mobile/src or app.json (Dhruv: "Drop SF (Recommended)")', async () => {
  const app = JSON.parse(readFileSync(join(SRC, '..', 'app.json'), 'utf8')).expo;
  assert.equal(app.name, 'Fixline', 'the home-screen name');
  assert.deepEqual([app.slug, app.scheme], ['snap311', 'snap311'], 'slug and scheme stay');
  const SF_LOCKUP = /Fixline(?:\s|\\u00A0| |&nbsp;)*SF\b/;
  const files = readdirSync(SRC, { recursive: true }).filter((name) => /\.(?:tsx?|json)$/.test(name));
  assert.ok(files.length > 40, `expected the app's sources, found ${files.length}`);
  for (const path of files) {
    const text = source(path);
    assert.doesNotMatch(text, SF_LOCKUP, path);
    assert.doesNotMatch(text, /BRAND\.suffix|brandSuffix/, path);
  }
  const ui = source('components/ui.tsx');
  assert.match(ui, /^export const BRAND = \{ name: 'Fixline' \};$/m);
  const { renderApp } = await import('./renderApp.mjs');
  const html = await renderApp('components/ui.tsx', 'BrandBar', {});
  assert.match(html, /data-label="Fixline" data-role="header"/);
  const { shownText } = await import('./renderApp.mjs');
  assert.equal(shownText(html), 'Fixline', 'the lockup draws the mark and "Fixline" only');
  assert.doesNotMatch(readFileSync(join(SRC, '..', 'README.md'), 'utf8'), SF_LOCKUP, 'mobile/README.md');
});

test('source guard: the language Change/Done control is a button that says whether the list is expanded (WCAG 4.1.2)', () => {
  const code = source('app/(tabs)/index.tsx').replace(/\s+/g, ' ');
  const at = code.indexOf("label={languageOpen ? 'Done' : 'Change'}");
  assert.notEqual(at, -1, 'the language toggle label moved');
  const tag = code.slice(code.lastIndexOf('<TextLink', at), code.indexOf('/>', at));
  assert.match(tag, /accessibilityRole="button"/, 'the toggle opens and closes a list, so it is a button');
  assert.match(tag, /accessibilityState=\{\{ expanded: languageOpen \}\}/, 'the toggle must report expanded while the list is open');
});

test('source guard: every Result scroller has its own key, so no state opens at another state\'s scroll offset', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  const tags = code.match(/<ScrollView\b[^>]*>/g) ?? [];
  assert.equal(tags.length, 4, `expected the error, loading, picker and report scrollers, found ${tags.length}`);
  const keys = tags.map((tag) => tag.match(/\bkey="([^"]+)"/)?.[1]);
  assert.ok(keys.every(Boolean), `a Result ScrollView has no key: ${JSON.stringify(keys)}`);
  assert.equal(new Set(keys).size, keys.length, `Result ScrollView keys repeat: ${JSON.stringify(keys)}`);
  const pick = code.indexOf('if (picking) {');
  assert.ok(pick >= 0, 'the picker branch moved');
  assert.match(code.slice(pick), /^if \(picking\) \{[^]*?return shell\( <ScrollView (?=[^>]*\bkey="pick")[^>]*>/, 'the picker scroller must be keyed pick');
  assert.match(code, /<ScrollView (?=[^>]*\bkey="report")(?=[^>]*\bref=\{scroller\})[^>]*>/, 'the report scroller must be keyed report');
});

test('source guard: the Show/Hide English copy control is a button that says whether the copy is expanded (WCAG 4.1.2)', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  const at = code.indexOf("label={`${showEnglish ? 'Hide' : 'Show'} the English copy for the city`}");
  assert.notEqual(at, -1, 'the English copy toggle label moved');
  const tag = code.slice(code.lastIndexOf('<TextLink', at), code.indexOf('/>', at));
  assert.match(tag, /accessibilityRole="button"/, 'the toggle shows and hides the English copy in place, so it is a button');
  assert.match(tag, /accessibilityState=\{\{ expanded: showEnglish \}\}/, 'the toggle must report expanded while the English copy shows');
});

test('source guard: in list mode the place list reaches the tab bar, which already pads the home indicator', () => {
  const code = source('app/(tabs)/map.tsx').replace(/\s+/g, ' ');
  const start = code.indexOf('<PlaceList');
  assert.ok(start >= 0, 'no PlaceList on the map screen');
  const tag = code.slice(start, code.indexOf('/>', start));
  assert.match(tag, /\bbottom=\{selected \? cardHeight : 0\}/, 'with no card open the list must end at the tab bar, or live map shows under it');
  assert.doesNotMatch(tag, /insets\.bottom/, 'the tab bar already pads insets.bottom');
  const bar = source('components/TabBar.tsx').replace(/\s+/g, ' ');
  assert.match(bar, /paddingBottom: insets\.bottom/, 'the list relies on the tab bar padding the home indicator');
});

test('source guard: in list mode the hidden map takes no touches, in map mode it does', () => {
  const code = source('app/(tabs)/map.tsx').replace(/\s+/g, ' ');
  const at = code.indexOf('accessibilityElementsHidden={mapHidden}');
  assert.ok(at >= 0, 'the map wrapper no longer hides the map from screen readers in list mode');
  assert.match(code.slice(at), /^accessibilityElementsHidden=\{mapHidden\} importantForAccessibility=\{mapHidden \? 'no-hide-descendants' : 'auto'\}/);
  const start = code.lastIndexOf('<View', at);
  const tag = code.slice(start, code.indexOf('>', at) + 1);
  assert.match(tag, /\bpointerEvents=\{list \? 'none' : 'auto'\}/, 'gaps around the list must not pass pans and taps to the hidden map');
  assert.match(code.slice(start + tag.length), /^ <MapView\b/, 'the wrapper must hold the MapView');
});

const MODULE = join(dirname(fileURLToPath(import.meta.url)), '..', 'modules', 'locale-a11y');
const moduleFile = (path) => readFileSync(join(MODULE, path), 'utf8');

test('source guard: text in the report language goes through LangText, so VoiceOver and TalkBack read it in that voice (3.1.2)', () => {
  const result = source('app/result.tsx').replace(/\s+/g, ' ');
  for (const field of ['title', 'description', 'next_steps']) {
    const at = result.indexOf(`>{report.${field}}</LangText>`);
    assert.ok(at >= 0, `the report ${field} must be a LangText`);
    const tag = result.slice(result.lastIndexOf('<LangText', at), at);
    assert.match(tag, /\blang=\{report\.language\}/, `the report ${field} must carry the report language`);
  }
  const title = result.slice(result.lastIndexOf('<LangText', result.indexOf('>{report.title}</LangText>')), result.indexOf('>{report.title}</LangText>'));
  assert.match(title, /\bheading\b/, 'the report title stays a heading');
  const card = result.slice(result.indexOf('<FaultCard', result.indexOf('title="This looks dangerous. Call 911."') - 200));
  assert.match(card.slice(0, card.indexOf(' /> );')), /\bbodyLanguage=\{report\.language\}/, "the 911 card's body is the report description, in the report language");
  const parts = source('components/ResultParts.tsx').replace(/\s+/g, ' ');
  assert.match(parts, /<LangText ref=\{bodyRef\} lang=\{bodyLanguage\} style=\{title \? type\.bodyMuted : type\.body\}>\{body\}<\/LangText>/, 'FaultCard must pass bodyLanguage to its body');
});

test('source guard: only LangText and SecondaryButton set accessibilityLanguage, so no tagged text skips the Android path (3.1.2)', () => {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]));
  const setters = walk(SRC)
    .filter((file) => /\.tsx?$/.test(file))
    .filter((file) => /\baccessibilityLanguage=\{(?!accessibilityLanguage\}|lang\})/.test(readFileSync(file, 'utf8')))
    .map((file) => file.slice(SRC.length + 1));
  assert.deepEqual(setters, ['app/(tabs)/index.tsx'], 'outside LangText and SecondaryButton, only the chips pass a language, through SecondaryButton');
});

test('LangText keeps the iOS tag and, on Android, hands the text and language to LocaleA11yView (3.1.2)', () => {
  const code = source('components/LangText.tsx').replace(/\s+/g, ' ');
  assert.match(code, /import \{ LocaleA11yView, type LocaleA11yViewHandle \} from '\.\.\/\.\.\/modules\/locale-a11y';/);
  assert.match(code, /if \(!lang \|\| !LocaleA11yView\) \{ return \( <Text ref=\{ref\} accessibilityRole=\{heading \? 'header' : undefined\} accessibilityLanguage=\{lang\} style=\{style\}> \{children\} <\/Text>/, 'without the native view (iOS, Expo Go) the Text keeps accessibilityLanguage and the heading role');
  assert.match(code, /<LocaleA11yView ref=\{nativeRef\} lang=\{lang\} text=\{children\} heading=\{heading\} importantForAccessibility="yes">/, 'on Android the native view carries the text, language and heading');
  assert.match(code, /<Text importantForAccessibility="no-hide-descendants" style=\{style\}> \{children\} <\/Text> <\/LocaleA11yView>/, 'the visible Text is hidden from TalkBack so it is read once');
});

test('LangText gives its ref the host view the screen reader focuses: the native view, unwrapped from its Expo wrapper, else the Text', () => {
  const code = functionText('components/LangText.tsx', ['hostRef', 'LangText']).replace(/^export /gm, '');
  const js = ts.transpile(`function make() { ${code}\nreturn LangText; }`, { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }, 'LangText.tsx');
  const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) };
  const render = (view, props) => new Function('React', 'Text', 'LocaleA11yView', 'useMemo', `${js}\nreturn make();`)(React, 'Text', view, (fn) => fn())(props);
  const ref = { current: null };
  const ios = render(null, { lang: 'es', heading: true, ref, children: 'Bache' });
  assert.equal(ios.type, 'Text');
  assert.equal(ios.props.ref, ref, 'without the native view the Text takes the ref');
  const android = render('LocaleA11yView', { lang: 'es', heading: true, ref, children: 'Bache' });
  assert.equal(android.type, 'LocaleA11yView');
  assert.equal(typeof android.props.ref, 'function', 'the native view gets a ref that unwraps the Expo wrapper');
  android.props.ref({ getNativeRef: () => 'host view' });
  assert.equal(ref.current, 'host view', 'the caller gets the host view, not the wrapper');
  android.props.ref(null);
  assert.equal(ref.current, null);
  assert.equal(android.children[0].type, 'Text');
  assert.equal(android.children[0].props.ref, undefined, 'the hidden Text does not take the ref');
  const seen = [];
  const cleanup = () => {};
  const called = render('LocaleA11yView', { lang: 'es', ref: (host) => (seen.push(host), cleanup), children: 'Bache' });
  assert.equal(called.props.ref({ getNativeRef: () => 'host view' }), cleanup, 'a callback ref gets the host view and keeps its cleanup');
  assert.deepEqual(seen, ['host view']);
  const untagged = render('LocaleA11yView', { ref, children: 'Pothole' });
  assert.equal(untagged.type, 'Text');
  assert.equal(untagged.props.ref, ref, 'text with no language keeps the ref on the Text');
  const component = source('components/LangText.tsx').replace(/\s+/g, ' ');
  assert.match(component, /\}\) \{ const nativeRef = useMemo\(\(\) => hostRef\(ref\), \[ref\]\); if \(!lang \|\| !LocaleA11yView\) \{/, 'the hook runs on every render, before the early return, and follows the caller\'s ref');
  const index = moduleFile('index.ts').replace(/\s+/g, ' ');
  assert.match(index, /export type LocaleA11yViewHandle = \{ getNativeRef\(\): HostInstance \| null; \};/);
  assert.match(index, /ref\?: Ref<LocaleA11yViewHandle>;/);
});

test('source guard: the locale module is Android only and found only on Android, so iOS and Expo Go keep the old path', () => {
  const config = JSON.parse(moduleFile('expo-module.config.json'));
  assert.deepEqual(config.platforms, ['android']);
  assert.deepEqual(config.android.modules, ['expo.modules.localea11y.LocaleA11yModule']);
  const index = moduleFile('index.ts').replace(/\s+/g, ' ');
  assert.match(index, /Platform\.OS === 'android' && requireOptionalNativeModule\('LocaleA11y'\) \? requireNativeView\('LocaleA11y'\) : null/);
  const module = moduleFile('android/src/main/java/expo/modules/localea11y/LocaleA11yModule.kt').replace(/\s+/g, ' ');
  assert.match(module, /Name\("LocaleA11y"\)/);
  assert.match(module, /Events\("onActivate"\)/);
  assert.match(module, /OnViewDidUpdateProps \{ view: LocaleA11yView -> view\.refresh\(\) \}/, 'the content description follows the props');
  for (const prop of ['lang', 'text', 'heading', 'role', 'checked', 'disabled']) {
    assert.match(module, new RegExp(`Prop\\("${prop}"\\) \\{ view: LocaleA11yView, ${prop}: \\w+\\?? -> view\\.${prop} = ${prop} \\}`), `the ${prop} prop reaches the view`);
  }
});

test('source guard: the Android view puts a LocaleSpan over the whole node text and acts as the radio for TalkBack (3.1.2, 4.1.2)', () => {
  const view = moduleFile('android/src/main/java/expo/modules/localea11y/LocaleA11yView.kt').replace(/\s+/g, ' ');
  assert.match(view, /setSpan\(LocaleSpan\(Locale\.forLanguageTag\(lang\)\), 0, length, Spanned\.SPAN_INCLUSIVE_INCLUSIVE\)/, 'the span covers the whole text in the given language');
  assert.match(view, /private val actionable: Boolean get\(\) = role == "radio" \|\| role == "button"/, 'only the radio and button roles take a press');
  assert.match(view, /if \(actionable\) \{ node\.text = localeTagged\(text, lang\) node\.contentDescription = null \}/, 'a control carries the span in its node text, which a content description would replace');
  assert.match(view, /fun refresh\(\) \{ isFocusable = actionable && !disabled contentDescription = if \(actionable \|\| text\.isEmpty\(\)\) null else localeTagged\(text, lang\) \}/, 'plain text carries the span in the view content description, so TalkBack can read it by character, word and paragraph');
  assert.match(view, /node\.isScreenReaderFocusable = text\.isNotEmpty\(\)/, 'empty text is not a silent TalkBack stop');
  assert.match(view, /fun refresh\(\) \{ isFocusable = actionable && !disabled /, 'a control is the keyboard stop, so TalkBack announces it when Tab lands on it');
  assert.match(view, /private fun confirmKey\(keyCode: Int\) = actionable && !disabled && \(keyCode == KeyEvent\.KEYCODE_ENTER \|\| keyCode == KeyEvent\.KEYCODE_NUMPAD_ENTER \|\| keyCode == KeyEvent\.KEYCODE_DPAD_CENTER \|\| keyCode == KeyEvent\.KEYCODE_SPACE\)/);
  assert.match(view, /override fun onKeyDown\(keyCode: Int, event: KeyEvent\): Boolean \{ if \(confirmKey\(keyCode\)\) \{ event\.startTracking\(\) return true \} return super\.onKeyDown\(keyCode, event\) \}/, 'the key press is consumed, so Space does not also scroll the page');
  assert.match(view, /override fun onKeyUp\(keyCode: Int, event: KeyEvent\): Boolean \{ if \(confirmKey\(keyCode\)\) \{ if \(event\.isTracking && !event\.isCanceled\) \{ onActivate\(mapOf\(\)\) \} return true \} return super\.onKeyUp\(keyCode, event\) \}/, 'Enter or Space on the focused chip runs the press once, and only when the key went down on this chip and was not cancelled');
  assert.doesNotMatch(view, /setOnClickListener|setClickable\(|(?<!node\.)isClickable = true|parent/, 'the overlay is never clickable, so a tap runs the press once, through the Pressable; and it leaves its parent alone');
  assert.match(view, /node\.isHeading = heading/);
  assert.match(view, /"radio" -> RadioButton::class\.java\.name/);
  assert.match(view, /if \(role == "radio"\) \{ node\.isCheckable = true node\.isChecked = checked \}/);
  assert.match(view, /node\.isEnabled = !disabled/);
  assert.match(view, /if \(actionable && !disabled\) \{ node\.isClickable = true node\.addAction\(AccessibilityActionCompat\.ACTION_CLICK\) \}/);
  assert.match(view, /if \(actionable && !disabled && action == AccessibilityNodeInfo\.ACTION_CLICK\) \{ onActivate\(mapOf\(\)\) return true \}/, 'a TalkBack double tap runs the press');
});

test('source guard: each language chip is tagged with its own language, and on Android a LocaleA11yView overlay is the radio (3.1.2)', () => {
  const capture = source('app/(tabs)/index.tsx').replace(/\s+/g, ' ');
  const start = capture.indexOf('{LANGUAGES.map((option) => (');
  assert.ok(start >= 0, 'the language chips moved');
  const chip = capture.slice(start, capture.indexOf('/>', start));
  assert.match(chip, /\baccessibilityLanguage=\{option\.tag\}/, 'a chip like 中文 must be read in its own language');
  const ui = source('components/ui.tsx').replace(/\s+/g, ' ');
  const button = ui.slice(ui.indexOf('export function SecondaryButton('), ui.indexOf('export function TextLink('));
  assert.match(button, /<Pressable onPress=\{onPress\}[^>]*?\baccessibilityLanguage=\{accessibilityLanguage\}/, 'SecondaryButton must pass the language to its Pressable for iOS');
  assert.match(button, /const tagged = !!accessibilityLanguage && !!LocaleA11yView;/);
  const pressable = button.slice(button.indexOf('<Pressable onPress={onPress}'), button.indexOf('style={({ pressed })', button.indexOf('<Pressable onPress={onPress}')));
  assert.match(pressable, /\bimportantForAccessibility=\{tagged \? 'no' : 'auto'\}/, 'on Android the Pressable steps aside for the overlay');
  assert.match(pressable, /\baccessible=\{!tagged\} focusable=\{!tagged\}/, 'the overlay takes keyboard focus, so the Pressable gives up both flags; with only accessible={false}, Pressable sends focusable: true and the two race');
  assert.match(button, /<View style=\{\[styles\.buttonRow, stackedButton\(fontScale\) \? styles\.stackRow : styles\.markRow, \{ paddingVertical: markRoom \}\]\} importantForAccessibility=\{tagged \? 'no-hide-descendants' : 'auto'\}>/, 'the visible label is read once');
  assert.match(
    button,
    /\{accessibilityLanguage && LocaleA11yView \? \( <LocaleA11yView style=\{StyleSheet\.absoluteFill\} lang=\{accessibilityLanguage\} text=\{accessibilityLabel \?\? label\} role=\{accessibilityRole === 'radio' \? 'radio' : 'button'\} checked=\{!!selected\} disabled=\{!!\(disabled \|\| loading\)\} onActivate=\{onPress\} importantForAccessibility="yes" \/> \) : null\}/,
    'the overlay covers the chip and carries the name, language, role, state and press',
  );
  assert.doesNotMatch(
    button,
    /pointerEvents/,
    'React Native drops hover events under pointerEvents="none", so TalkBack explore-by-touch would miss the overlay; taps still reach the Pressable because the overlay is its child',
  );
  const tags = [...source('languages.ts').matchAll(/tag: '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(tags, ['en', 'es', 'zh-Hans', 'fil', 'vi', 'ru'], 'the chips use the app language tags');
  for (const tag of tags) assert.deepEqual(Intl.getCanonicalLocales(tag), [tag], `${tag} must be a canonical BCP 47 tag`);
});

async function loadLanguages() {
  const original = source('languages.ts');
  const code = original.replace("import { getLocales } from 'expo-localization';", 'const getLocales = () => [];');
  assert.notEqual(code, original, 'languages.ts no longer imports getLocales from expo-localization; update this loader');
  const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return import(`data:text/javascript,${encodeURIComponent(js)}`);
}

test('languageName gives the English name, so English text never carries a language name in another script (3.1.2)', async () => {
  const { LANGUAGES, languageName } = await loadLanguages();
  assert.deepEqual(
    LANGUAGES.map((language) => languageName(language.tag)),
    ['English', 'Spanish', 'Simplified Chinese', 'Filipino', 'Vietnamese', 'Russian'],
    '"Report in …" and the other English text must name the language in English',
  );
  for (const { tag } of LANGUAGES) assert.match(languageName(tag), /^[A-Za-z ]+$/, `${tag}: the English voice must be able to read the name`);
  assert.deepEqual(
    LANGUAGES.map((language) => language.label),
    ['English', 'Español', '中文', 'Filipino', 'Tiếng Việt', 'Русский'],
    'the chips keep each language in its own script, so a reader can find their language',
  );
  assert.equal(languageName('xx'), 'xx', 'an unknown tag falls back to the tag');
  const capture = source('app/(tabs)/index.tsx').replace(/\s+/g, ' ');
  const start = capture.indexOf('{LANGUAGES.map((option) => (');
  assert.ok(start >= 0, 'the language chips moved');
  const chip = capture.slice(start, capture.indexOf('/>', start));
  assert.match(chip, /\blabel=\{option\.label\}/, 'each chip shows the native label it is tagged with');
  assert.equal(capture.split('LANGUAGES').length - 1, 2, 'outside its import, Report uses LANGUAGES only for the chips');
  for (const path of ['app/result.tsx', 'components/ClusterCard.tsx']) {
    const imports = source(path).match(/import \{([^}]*)\} from '(?:\.\.\/)+languages';/);
    assert.deepEqual(imports?.[1].trim(), 'languageName', `${path} must name languages through languageName, not the native LANGUAGES labels`);
  }
});

test('chrome text grows to 200% like body text, so no label stops short of resize text (1.4.4)', () => {
  const text = source('components/Text.tsx');
  const cap = (name) => Number(text.match(new RegExp(`const ${name} = ([\\d.]+);`))?.[1]);
  assert.ok(cap('CHROME_FONT_SCALE') >= 2, 'button, tab and title-bar labels must reach 200%');
  assert.ok(cap('DEFAULT_MAX_FONT_SCALE') >= 2, 'body text must reach 200%');
  const files = readdirSync(SRC, { recursive: true }).filter((path) => /\.tsx?$/.test(path));
  assert.ok(files.length > 20, 'the source walk found too few files');
  for (const path of files) {
    const code = source(path);
    if (path !== join('components', 'Text.tsx')) assert.doesNotMatch(code, /const (CHROME_FONT_SCALE|DEFAULT_MAX_FONT_SCALE)\b/, `${path}: the text caps live only in Text.tsx`);
    assert.doesNotMatch(code, /allowFontScaling\s*[=:]\s*\{?\s*false/, `${path}: text must follow the system text size`);
    assert.doesNotMatch(code, /adjustsFontSizeToFit|minimumFontScale/, `${path}: shrinking text to fit undoes the user's text size`);
    for (const [, value] of code.matchAll(/maxFontSizeMultiplier\s*[=:]\s*\{?\s*([\w.]+)/g)) {
      if (/^[\d.]+$/.test(value)) assert.ok(Number(value) >= 2, `${path}: a text cap of ${value} stops text short of 200%`);
      else if (value === 'maxFontSizeMultiplier') assert.equal(path, join('components', 'Text.tsx'), `${path}: only Text passes the cap through`);
      else assert.ok(['CHROME_FONT_SCALE', 'DEFAULT_MAX_FONT_SCALE'].includes(value), `${path}: unchecked text cap ${value}`);
    }
  }
});

test('source guard: at 2x a title in the title bar and a button label can wrap, and the step and the time on Result keep a gap (1.4.4)', () => {
  const ui = source('components/ui.tsx').replace(/\s+/g, ' ');
  const style = (name) => ui.match(new RegExp(`\\b${name}: \\{([^}]*)\\}`))?.[1] ?? '';
  assert.match(style('title'), /\bflexShrink: 1\b/, 'a long title must wrap');
  assert.match(source('app/result.tsx').replace(/\s+/g, ' '), / stepLine: \{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: space\.md \}/, 'the step and the time need a gap, and the time goes under the step when both do not fit');
  assert.match(style('primaryText'), /\bflexShrink: 1\b/, 'a long PrimaryButton label must wrap inside the button');
});

test('at every text size nothing stands beside a title that could squeeze it: the title bar holds Back and the title, and on Result the step and the time are a line of their own (row 15, #380)', async () => {
  const { renderApp, screen, shownText } = await import('./renderApp.mjs');
  const saved = screen.fontScale;
  try {
    for (const fontScale of [1, 1.15, 1.29, 1.2999, 1.3, 1.5, 2, 3.1]) {
      screen.fontScale = fontScale;
      const html = await renderApp('components/ui.tsx', 'TitleBar', { title: 'Privacy Policy', onBack() {} });
      assert.match(html, /^<div data-align="center"><div data-label="Back\. Privacy Policy"/, `${fontScale}`);
      assert.equal(shownText(html), 'Privacy Policy', `${fontScale}`);
    }
  } finally {
    screen.fontScale = saved;
  }
  const result = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.match(result, /<View style=\{\[styles\.stepLine, classifying \|\| error \? null : styles\.stepAbove\]\}> <Label>\{STEP\}<\/Label> <Text style=\{\[styles\.time, timeColor \? \{ color: timeColor \} : null\]\}>\{time\}<\/Text> <\/View>/);
  assert.equal(result.split('{stepLine}').length - 1, 4, 'the first line of all four views with a photo');
});

test('source guard: the step counters stay on one line on Report and on Result', () => {
  assert.ok(source('app/result.tsx').includes("const STEP = 'Step\\u00A02\\u00A0of\\u00A02';"), 'the step on Result needs visible no-break-space escapes');
  assert.ok(source('app/(tabs)/index.tsx').includes("<BrandBar right={'Step 1\\u00A0of\\u00A02'} />"), 'Report step needs no-break-space escapes, in a JS string so they are not literal text');
});

test('source guard: the 911 link shares the row with the Report title and wraps under it when both do not fit (#305)', () => {
  const capture = source('app/(tabs)/index.tsx').replace(/\s+/g, ' ');
  assert.match(capture, /<View style=\{styles\.titleRow\}> <Text accessibilityRole="header"[^>]*> Report <\/Text> <DangerLink \/> <\/View>/);
  assert.match(capture, / titleRow: \{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 \}/);
});

test('source guard: the language chips go two to a row, then one at accessibility sizes, so names keep room as they grow (S9)', () => {
  const capture = source('app/(tabs)/index.tsx').replace(/\s+/g, ' ');
  assert.match(capture, /const \{ fontScale \} = useWindowDimensions\(\);/, 'Report must read the system font scale');
  assert.match(
    capture,
    /const chipWidth = scale >= 1\.75 \? styles\.languageChipFull : null;/,
    'two chips a row up to 1.75x (iOS AX1), then one, by a fixed rule and never by measuring a name',
  );
  const start = capture.indexOf('{LANGUAGES.map((option) => (');
  assert.ok(start >= 0, 'the language chips moved');
  const chip = capture.slice(start, capture.indexOf('/>', start));
  assert.match(chip, /style=\{\[styles\.languageChip, chipWidth\]\}/, 'each chip takes the width for the text size');
  assert.match(capture, /languageChip: \{ flexGrow: 1, width: '45%' \}/, 'two chips a row, with no padding of their own beside the button label\'s');
  assert.match(capture, /languageChipFull: \{ width: '100%' \}/, 'one chip a row at accessibility sizes');
});

test('no language name breaks inside a word on a 360, 375, 390 or 402 pt phone at the text sizes phones offer below 1.75x, chosen or not (S9)', () => {
  const capture = source('app/(tabs)/index.tsx').replace(/\s+/g, ' ');
  const ui = source('components/ui.tsx').replace(/\s+/g, ' ');
  const number = (code, pattern) => {
    const found = code.match(pattern);
    assert.ok(found, String(pattern));
    return Number(found[1]);
  };
  const page = number(capture, / body: \{[^}]*paddingHorizontal: (\d+)/);
  const row = capture.match(/ languages: \{([^}]*)\}/)?.[1] ?? '';
  const gap = number(row, /gap: (\d+)/);
  const inset = number(row, /paddingHorizontal: (\d+)/);
  const label = number(ui, / buttonRow: \{[^}]*paddingHorizontal: (\d+)/);
  const markGap = number(ui, / buttonRow: \{[^}]*[^n]gap: (\d+)/);
  assert.match(ui, / secondary: \{[^}]*borderWidth: 1,/);
  assert.match(ui, / groupedEdge: \{ borderWidth: hairline/);
  const WORDS = { English: 53.8, 'Espa\u00f1ol': 58.2, '\u4e2d\u6587': 30, Filipino: 53.5, 'Ti\u1ebfng': 41.8, 'Vi\u1ec7t': 29.8, '\u0420\u0443\u0441\u0441\u043a\u0438\u0439': 64 };
  for (const width of [360, 375, 390, 402]) {
    const chip = (width - 2 * page - 2 / 3 - 2 * inset - gap) / 2;
    for (const scale of [1, 1.118, 1.15, 1.235, 1.29, 1.3, 1.353, 1.5, 1.7]) {
      const room = chip - 2 - 2 * label;
      const chosen = stackedButton(scale) ? room : room - markGap - Math.round(15 * scale);
      for (const [word, points] of Object.entries(WORDS)) {
        assert.ok(points * scale <= chosen, `${word} at ${scale}x on ${width} pt: ${(points * scale).toFixed(1)} in ${chosen.toFixed(1)}`);
      }
    }
  }
});

test('source guard: every flexBasis is a fixed number of points, so a text size change while the app runs re-flows the language chips', () => {
  const offenders = readdirSync(SRC, { recursive: true })
    .filter((path) => /\.tsx?$/.test(path))
    .flatMap((path) =>
      [...source(path).matchAll(/['"`]?\bflexBasis['"`]?\s*:\s*([^,}\n]*)/g)]
        .filter(([, value]) => !/^\d+$/.test(value.trim()))
        .map(([hit]) => `${path}: ${hit.trim()}`),
    );
  assert.deepEqual(
    offenders,
    [],
    'Fabric keeps a mounted view\'s cached flex basis when its style changes, so switching to AX5 left the chips three to a row and split names mid-word; size by width, which Yoga works out again on every layout',
  );
});

test('source guard: the tab bar exposes a role VoiceOver reads, button tabs in a tabbar on iOS and tab in a tablist on Android', () => {
  const code = source('components/TabBar.tsx').replace(/\s+/g, ' ');
  const roles = code.match(/const TAB_ROLES = Platform\.select\(\{ ios: \{ bar: 'tabbar', tab: 'button' \}, default: \{ bar: 'tablist', tab: 'tab' \} \}(?: as const)?\)/);
  assert.ok(roles, "iOS maps 'tab' and 'tablist' to no trait, so iOS needs 'button' tabs in a 'tabbar'; Android keeps 'tab' in a 'tablist'");
  const bar = code.slice(code.lastIndexOf('<View', code.indexOf('{state.routes.map')), code.indexOf('{state.routes.map'));
  assert.match(bar, /\baccessibilityRole=\{TAB_ROLES\.bar\}/, 'the bar must take its role from TAB_ROLES');
  const start = code.indexOf('<Pressable');
  const tab = code.slice(start, code.indexOf('onPress=', start));
  assert.match(tab, /\baccessibilityRole=\{TAB_ROLES\.tab\}/, 'each tab must take its role from TAB_ROLES');
  assert.match(tab, /\baccessibilityState=\{\{ selected: focused \}\}/, 'the current tab must stay selected');
  assert.doesNotMatch(code, /accessibilityRole="(tab|tablist)"/, "a literal 'tab' or 'tablist' gives VoiceOver no role on iOS");
});

test('source guard: a selected SecondaryButton shows a check mark, so selection is not shown by colour alone (1.4.1)', () => {
  const code = source('components/ui.tsx').replace(/\s+/g, ' ');
  const start = code.indexOf('export function SecondaryButton(');
  assert.ok(start >= 0, 'SecondaryButton moved');
  const body = code.slice(start, code.indexOf('export function', start + 1));
  assert.match(body, /const mark = selected \? 'check' : icon;/, 'a selected button must show the check icon');
  assert.match(body, /\{mark \? <Icon name=\{mark\}/, 'the button must render the chosen mark');
  assert.doesNotMatch(body, /\{icon \? <Icon name=\{icon\}/, 'rendering only the caller icon drops the check mark');  const label = code.slice(code.indexOf('secondaryText: {'), code.indexOf('}', code.indexOf('secondaryText: {')));
  assert.match(label, /\bflexShrink: 1\b/, 'at large text the label must wrap beside the mark, or it pushes the check out of the button');
});

test('source guard: at large text a button label moves under its icon instead of breaking inside a word (1.4.4)', () => {
  const code = source('components/ui.tsx').replace(/\s+/g, ' ');
  const row = code.slice(code.indexOf('buttonRow: {'), code.indexOf('}', code.indexOf('buttonRow: {')));
  assert.match(row, /flexDirection: 'row'/, 'buttonRow moved');
  assert.match(row, /flexWrap: 'wrap'/, 'without wrap, a half-width button squeezes its label beside the icon, and at AX5 "Choose photo" breaks as "Choos / e"');
  for (const name of ['PrimaryButton', 'SecondaryButton']) {
    const start = code.indexOf(`export function ${name}(`);
    assert.ok(start >= 0, `${name} moved`);
    const body = code.slice(start, code.indexOf('export function', start + 1));
    assert.match(body, /<View style=\{\[?styles\.buttonRow\b/, `${name} lays out its icon and label in buttonRow`);
  }
  const secondary = code.slice(code.indexOf('export function SecondaryButton('), code.indexOf('export function', code.indexOf('export function SecondaryButton(') + 1));
  assert.match(
    secondary,
    /<View style=\{\[styles\.buttonRow, stackedButton\(fontScale\) \? styles\.stackRow : styles\.markRow, \{ paddingVertical: markRoom \}\]\}/,
    'a half-width button decides by text size, not by width, so a Take and Choose pair always lays out the same way',
  );
  const markRow = code.slice(code.indexOf('markRow: {'), code.indexOf('}', code.indexOf('markRow: {')));
  assert.match(markRow, /flexWrap: 'nowrap'/, 'below the stacking size the mark stays beside the label');
  const stackRow = code.slice(code.indexOf('stackRow: {'), code.indexOf('}', code.indexOf('stackRow: {')));
  assert.match(stackRow, /flexDirection: 'column'/, 'at large text the mark goes above the label, which gets the full width');
});

test('a secondary button stacks its mark above the label from the same text size that stacks card labels', () => {
  assert.equal(stackedButton(1), false);
  assert.equal(stackedButton(1.24), false, 'xxLarge keeps the icon beside the label');
  assert.equal(stackedButton(STACK_SCALE), true);
  assert.equal(stackedButton(2), true, 'AX2: a selected "Different, file anyway" gets the full width, so "Different" does not break');
  assert.equal(stackedButton(3.12), true);
});

function secondaryRow(fontScale, props) {
  const ui = source('components/ui.tsx');
  const js = ts.transpile(`${declaration(ui, 'SecondaryButton').replace(/^export /, '')}\nreturn SecondaryButton;`, { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }, 'ui.tsx');
  const entry = (name) => styleEntry(ui.slice(ui.indexOf('StyleSheet.create(')), name);
  const gap = (name) => Number(entry(name).match(/\bgap: (\w+)/)[1].replace('STACK_GAP', ui.match(/const STACK_GAP = (\d+);/)?.[1]));
  const React = { createElement: (type, given, ...children) => ({ type, props: given ?? {}, children: children.flat() }) };
  const sheet = new Proxy({}, { get: (_, name) => (name === 'stackRow' ? { flexDirection: 'column', gap: gap('stackRow') } : name === 'buttonRow' ? { flexDirection: 'row', gap: gap('buttonRow') } : {}) });
  const names = { React, STACK_GAP: gap('stackRow'), useStyles: () => sheet, useTheme: () => ({ colors: {} }), useWindowDimensions: () => ({ fontScale }), stackedButton, textScale, CHROME_FONT_SCALE: 2, tintedInk: (colors) => colors, LocaleA11yView: null, StyleSheet: {}, Pressable: 'Pressable', View: 'View', Text: 'Text', Icon: 'Icon', ActivityIndicator: 'ActivityIndicator' };
  const button = new Function(...Object.keys(names), js)(...Object.values(names))({ label: 'Add to map', onPress() {}, ...props });
  const row = button.children.find((child) => child?.type === 'View');
  const style = Object.assign({}, ...[row.props.style].flat(9).filter(Boolean));
  const parts = row.children.filter(Boolean).map((child) => (child.type === 'Text' ? 'words' : child.type === 'Icon' ? child.props.size : child.props.style.height));
  const pad = (side) => style[side] ?? style.paddingVertical ?? 0;
  const at = parts.indexOf('words');
  const sum = (sizes) => sizes.reduce((total, size) => total + size + style.gap, 0);
  const stacked = style.flexDirection === 'column';
  return { stacked, above: pad('paddingTop') + (stacked ? sum(parts.slice(0, at)) : 0), below: pad('paddingBottom') + (stacked ? sum(parts.slice(at + 1)) : 0), icon: row.children.some((child) => child?.type === 'Icon') };
}

test('from 1.3x a selectable button without its check keeps the height and has its words in the middle, so nothing looks missing and choosing it does not push the screen down (#388)', () => {
  for (const fontScale of [1.3, 1.35, 1.5, 1.786, 2, 3.12]) {
    const resting = secondaryRow(fontScale, { selected: false });
    const chosen = secondaryRow(fontScale, { selected: true });
    assert.deepEqual([resting.stacked, resting.icon, chosen.stacked, chosen.icon], [true, false, true, true], `${fontScale}`);
    assert.equal(resting.above, resting.below, `${fontScale}: the same space above and below the words`);
    assert.equal(resting.above + resting.below, chosen.above + chosen.below, `${fontScale}: as high with the check as without it`);
    assert.ok(chosen.above >= 15 * 1.3 && chosen.below === 0, `${fontScale}: the check stands above the words`);
    assert.deepEqual(secondaryRow(fontScale, { selected: false, disabled: true }), resting, `${fontScale}: a button that can't be pressed right now stays as high`);
    const plain = secondaryRow(fontScale, {});
    assert.deepEqual([plain.above, plain.below], [0, 0], `${fontScale}: a button that never gets a check keeps no space for one`);
    const linked = secondaryRow(fontScale, { selected: false, icon: 'arrowUpRight' });
    assert.deepEqual([linked.icon, linked.below], [true, 0], `${fontScale}: an icon of its own stays above the words`);
  }
  for (const fontScale of [0.9, 1, 1.29]) {
    for (const props of [{}, { selected: false }, { selected: true }]) {
      const row = secondaryRow(fontScale, props);
      assert.deepEqual([row.stacked, row.above, row.below], [false, 0, 0], `${fontScale}: as before below 1.3x`);
    }
  }
});

test('source guard: CopyButton names start with what they show, so "Copied" comes first while copied (WCAG 2.5.3)', () => {
  const file = ts.createSourceFile('result.tsx', source('app/result.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let copyButton = null;
  ts.forEachChild(file, (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'CopyButton') copyButton = node;
  });
  assert.ok(copyButton, 'CopyButton moved');
  let shown = null;
  const buttons = [];
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === 'shown') shown = node.initializer;
    if (ts.isJsxSelfClosingElement(node) && ['PrimaryButton', 'SecondaryButton'].includes(node.tagName.getText(file))) buttons.push(node);
    ts.forEachChild(node, visit);
  };
  visit(copyButton);
  assert.ok(shown, 'CopyButton no longer computes shown');
  assert.deepEqual(buttons.map((button) => button.tagName.getText(file)).sort(), ['PrimaryButton', 'SecondaryButton']);
  const evaluate = (node, copied, label) => {
    const js = ts.transpile(`var value = (${node.getText(file)});`, { target: ts.ScriptTarget.ES2022 });
    return new Function('copied', 'label', `${js}\nreturn value;`)(copied, label);
  };
  const label = 'Copy details for the city';
  for (const button of buttons) {
    const tag = button.tagName.getText(file);
    const attrs = new Map(button.attributes.properties.filter(ts.isJsxAttribute).map((attr) => [attr.name.getText(file), attr.initializer]));
    assert.ok(!button.attributes.properties.some(ts.isJsxSpreadAttribute), `${tag}: no spread props`);
    assert.equal(attrs.get('label')?.getText(file), '{shown}', `${tag} shows \`shown\``);
    const name = attrs.has('accessibilityLabel') ? attrs.get('accessibilityLabel').expression : shown;
    for (const copied of [false, true]) {
      const visible = evaluate(shown, copied, label);
      const spoken = evaluate(name, copied, label);
      assert.ok(startsWithWord(spoken, visible), `${tag}, copied=${copied}: the name "${spoken}" must start with the visible "${visible}"`);
      if (tag === 'SecondaryButton') assert.ok(spoken.includes(label), `${tag}, copied=${copied}: the name "${spoken}" must still say what it copies`);
    }
  }
});

test('a copy of the app without a server never promises the live map to a report with no location (#329)', () => {
  const HINT = 'Add a location with a map point to put this on the live map.';
  const NO_SERVER = "This copy of Fixline isn't connected to its server, so it can't add to the live map.";
  const script = (mock) => `
    const { CLASSIFIED, example, json, open, reports } = await import('./scripts/resultScreen.mjs');
    globalThis.__appStubs['../api'].usingMock = ${mock};
    const after = [];
    const screen = await open({ after: (run) => after.push(run) }, { where: {} });
    await screen.press('Write my report');
    await screen.answer(0, { ...example('report.response.json'), title: 'Pothole', language: 'en', emergency: false });
    await screen.pass(2000);
    tell(screen.text());
  `;
  const without = asPhone('ios', script(true));
  assert.ok(without.includes(`${NO_SERVER} We never file for you. Paste the report into sf311.org or the SF311 app.`), without);
  assert.ok(!without.includes(HINT), without);
  const normal = asPhone('ios', script(false));
  assert.ok(normal.includes(HINT) && !normal.includes(NO_SERVER), 'the build that people have keeps its words');
});

test('source guard: Add to map changes one button in place, drops Retry when it cannot succeed, and says what went wrong (4.1.3, 3.3.1, 2.4.3)', () => {
  const text = source('components/AddToMap.tsx');
  const code = text.replace(/\s+/g, ' ');
  assert.match(code, /import \{ type SaveProblem, offersRetry, saveProblem, waitWords, writeWait \} from '\.\.\/mapSave';/);
  assert.match(code, /import \{ api, usingMock \} from '\.\.\/api';/, 'the save goes to our server through the API client');
  assert.doesNotMatch(code, /from 'convex\/react'|useConvexConnectionState|useMutation/, 'Add to map neither writes to Convex nor reads its socket (#251)');
  assert.doesNotMatch(code, /isRateLimited|Couldn't reach the live map|mapErrorText/, 'every error got the same message');
  assert.doesNotMatch(
    code,
    /accessibilityLanguage/,
    "a tagged SecondaryButton is read through its LocaleA11yView overlay, so its ref would move focus to a node TalkBack skips",
  );
  assert.match(code, /import \{ FOCUS_DELAY_MS, SecondaryButton, moveFocus \} from '\.\/ui';/);
  assert.doesNotMatch(code, /const FOCUS_DELAY_MS =/);
  assert.match(code, /const SPEECH_AFTER_FOCUS_MS = 500;/);
  assert.match(code, /const WAIT_GRACE_MS = 1500;/);
  assert.match(code, /export type SaveRun = \{ readonly started: number; settled: boolean; noted: boolean; readonly key: string; readonly requestId: string; wait: string; \};/);
  assert.match(code, /const \[mountedAt\] = useState\(\(\) => Date\.now\(\)\);/, 'a button takes its mount time once, so a flapping socket cannot push its wait back');
  assert.doesNotMatch(
    code,
    /useRef\(Date\.now\(\)\)|const settled = useRef|const started = useRef/,
    'a button that mounts mid-save takes the clock and the settled mark from the save itself, not from its own mount',
  );
  const add = braced(text, text.indexOf('{', text.indexOf('async function add()'))).replace(/\s+/g, ' ');
  assert.equal(
    add,
    "{ if (sending.current) { return; } sending.current = true; try { const key = draftKey(draft); const requestId = run !== null && run.key === key && offersRetry(state) ? run.requestId : newRequestId(); restored.current = false; remounted.current = false; const current: SaveRun = { started: Date.now(), settled: false, noted: false, key, requestId, wait: waitWords(null) }; setWaiting(false); onState('saving', current); let next: SaveState; try { await api.mapSave(saveBody(draft, requestId)); next = 'saved'; } catch (error) { next = saveProblem(error); current.wait = writeWait(error); } current.settled = true; onState(next, current); } finally { sending.current = false; } }",
    "a save marks its run settled before Result hears the outcome, so the grace timer of any button showing that save stays quiet if it fires before the re-render; a second tap while it is out sends nothing, the guard is cleared whatever throws, and only Retry of the same draft reuses its request id",
  );
  assert.equal((code.match(/<SecondaryButton\b/g) ?? []).length, 1, 'one button that changes in place keeps keyboard and screen reader focus when the report is saved');
  assert.match(
    code,
    /\{usingMock \? \( <Text style=\{type\.small\}>\{mapNeedsServerText\(\)\}<\/Text> \) : state === 'rejected' \? null : \( <SecondaryButton ref=\{button\} label=\{buttonLabel\(state\)\} selected=\{state === 'saved'\} loading=\{state === 'saving'\} busy=\{false\} onPress=\{state === 'saved' \? \(\) => router\.navigate\('\/map'\) : add\} \/> \)\}/,
    'no Retry for a report the map will never take, Retry at the caller cap as for a busy map, and no button at all without our server',
  );
  const label = braced(text, text.indexOf('{', text.indexOf('function buttonLabel('))).replace(/\s+/g, ' ');
  assert.equal(
    label,
    "{ if (state === 'saved') { return 'On the map, see it'; } if (state === 'saving') { return 'Saving…'; } return offersRetry(state) ? 'Retry add to map' : 'Add to map'; }",
  );
  assert.match(
    code,
    /\{state === 'busy' \|\| state === 'failed' \|\| state === 'rejected' \|\| state === 'limited' \? \( <Text ref=\{note\} style=\{styles\.error\}> \{outcomeText\(state, filingName, run\?\.wait\)\} <\/Text> \) : null\}/,
  );
  assert.match(
    code,
    /\{state === 'saving' && waiting \? \( <Text style=\{type\.small\}>\{mapWaitingText\(\)\}<\/Text> \) : null\}/,
    'the note shows while a save is still waiting, whatever the socket says',
  );
  const outcome = braced(text, text.indexOf('{', text.indexOf('function outcomeText('))).replace(/\s+/g, ' ');
  assert.equal(
    outcome,
    "{ if (outcome === 'saved') { return mapSavedText(); } if (outcome === 'busy') { return mapBusyText(wait); } if (outcome === 'limited') { return mapSaveLimitedText(wait, filingName); } return outcome === 'rejected' ? mapRejectedText(filingName) : mapSaveFailedText(filingName); }",
  );
  const button = normalized(declaration(source('components/ui.tsx'), 'SecondaryButton'));
  assert.match(button, /\bref\?: Ref<HostInstance>;/, 'SecondaryButton takes a ref so focus can move to it');
  assert.match(button, /<Pressable onPress=\{onPress\} ref=\{ref\}/);
});

function realMoveFocus(onEvent) {
  const file = ts.createSourceFile('ui.tsx', source('components/ui.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found = null;
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'moveFocus') {
      found = node;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(found, 'no moveFocus in ui.tsx');
  const js = ts.transpile(found.getText(file).replace(/^export /, ''), { target: ts.ScriptTarget.ES2022 });
  return new Function('AccessibilityInfo', `${js}\nreturn moveFocus;`)({ sendAccessibilityEvent: onEvent });
}

function addToMapEffect(deps) {
  const text = source('components/AddToMap.tsx');
  const file = ts.createSourceFile('AddToMap.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const call = find(
    file,
    (node) => ts.isCallExpression(node) && node.expression.getText(file) === 'useEffect' && node.arguments[1]?.getText(file) === deps,
  );
  assert.ok(call, `no AddToMap effect with ${deps}`);
  return ts.transpile(`const effect = ${call.arguments[0].getText(file)};`, { target: ts.ScriptTarget.ES2022 });
}

function fakeClock() {
  let now = 0;
  let timers = [];
  let next = 1;
  return {
    setTimeout: (fn, ms) => {
      const id = next++;
      timers.push({ id, at: now + ms, fn });
      return id;
    },
    clearTimeout: (id) => {
      timers = timers.filter((timer) => timer.id !== id);
    },
    now: () => now,
    pending: () => timers.length,
    advance(ms) {
      const until = now + ms;
      for (;;) {
        const due = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!due) {
          break;
        }
        timers = timers.filter((timer) => timer !== due);
        now = due.at;
        due.fn();
      }
      now = until;
    },
  };
}

test('Add to map: a save the user waited on moves focus to the button and then speaks; a refusal takes focus; a late outcome only speaks (4.1.3)', () => {
  const js = addToMapEffect('[state, waiting]');
  const run = (state, waiting, mounted = true, restored = false, remounted = false) => {
    const clock = fakeClock();
    const log = [];
    const timer = { current: null };
    const heard = [];
    const effect = new Function(
      'state', 'waiting', 'restored', 'remounted', 'button', 'note', 'timer', 'setTimeout', 'clearTimeout', 'moveFocus',
      'announce', 'say', 'outcomeText', 'onHeard', 'FOCUS_DELAY_MS', 'SPEECH_AFTER_FOCUS_MS', 'filingName', 'run', 'offersRetry', `${js}; return effect;`,
    )(
      state, waiting, { current: restored }, { current: remounted }, { current: mounted ? 'B' : null }, { current: mounted ? 'N' : null }, timer, clock.setTimeout, clock.clearTimeout,
      realMoveFocus((target, type) => log.push([type, clock.now(), `node:${target}`])),
      (text) => log.push(['say', clock.now(), text]),
      (text) => log.push(['queue', clock.now(), text]),
      (outcome) => `text:${outcome}`,
      () => heard.push(clock.now()),
      250, 500, undefined, null, offersRetry,
    );
    const cleanup = effect();
    return { log, clock, cleanup, timer, heard };
  };

  for (const state of ['idle', 'saving']) {
    const quiet = run(state, false);
    quiet.clock.advance(5000);
    assert.deepEqual(quiet.log, [], `${state} says nothing`);
  }

  const saved = run('saved', false);
  saved.clock.advance(249);
  assert.deepEqual(saved.log, [], 'nothing before the button has had time to change');
  saved.clock.advance(1);
  assert.deepEqual(saved.log, [['focus', 250, 'node:B']]);
  saved.clock.advance(499);
  assert.equal(saved.log.length, 1, 'the speech waits after the focus move');
  saved.clock.advance(1);
  assert.deepEqual(saved.log.slice(1), [['say', 750, 'text:saved']]);
  saved.clock.advance(5000);
  assert.equal(saved.log.length, 2);
  assert.deepEqual(saved.heard, [750], 'Result learns the outcome was heard only once it is spoken');

  const refused = run('rejected', false);
  refused.clock.advance(5000);
  assert.deepEqual(refused.log, [['focus', 250, 'node:N']], 'focus on the refusal reads it; nothing speaks over it');
  assert.deepEqual(refused.heard, [250]);

  for (const waiting of [false, true]) {
    const returned = run('rejected', waiting, true, false, true);
    returned.clock.advance(5000);
    assert.deepEqual(
      returned.log,
      [['queue', 0, 'text:rejected']],
      "a refusal that landed behind the picker goes through Result's speech queue, so it is said after the focus move that closing the picker makes, and focus stays where Cancel left it",
    );
    assert.deepEqual(returned.heard, [0]);
  }

  for (const state of ['busy', 'limited', 'failed']) {
    for (const waiting of [false, true]) {
      const retry = run(state, waiting);
      assert.deepEqual(retry.log, [['queue', 0, `text:${state}`]], `${state}: Retry keeps focus and hears the reason through Result's queue, at once when no focus move is pending`);
      retry.clock.advance(5000);
      assert.equal(retry.log.length, 1);
      assert.deepEqual(retry.heard, [0]);
    }
  }

  const late = run('saved', true);
  assert.deepEqual(late.log, [['queue', 0, 'text:saved']], 'saved after "No connection": the button stayed in place and the user may have moved on, so it only speaks, through the queue');
  late.clock.advance(5000);
  assert.equal(late.log.length, 1, 'focus never jumps after a save the user stopped waiting for');
  assert.equal(late.clock.pending(), 0);
  assert.deepEqual(late.heard, [0]);

  const lateRefusal = run('rejected', true);
  lateRefusal.clock.advance(5000);
  assert.deepEqual(
    lateRefusal.log,
    [['focus', 250, 'node:N']],
    'a refusal removes the button, so even after "No connection" focus goes to the refusal instead of being dropped',
  );

  const early = run('saved', false);
  early.clock.advance(100);
  early.cleanup();
  early.clock.advance(5000);
  assert.deepEqual(early.log, [], 'a state change or unmount before the focus move cancels it');
  assert.deepEqual(early.heard, [], 'an outcome cut off by the picker is still unheard, so the button that comes back says it');

  const between = run('saved', false);
  between.clock.advance(300);
  between.cleanup();
  between.clock.advance(5000);
  assert.deepEqual(between.log, [['focus', 250, 'node:B']], 'a state change or unmount after the focus move cancels the speech');
  assert.equal(between.timer.current, null);
  assert.equal(between.clock.pending(), 0);
  assert.deepEqual(between.heard, [], 'a save whose speech was cut off is still unheard');

  const gone = run('saved', false, false);
  gone.clock.advance(5000);
  assert.deepEqual(gone.log, [['say', 750, 'text:saved']], 'with no node to focus the result is still spoken');

  for (const waiting of [false, true]) {
    const restored = run('saved', waiting, true, true);
    restored.clock.advance(5000);
    assert.deepEqual(restored.log, [], 'a button that comes back already saved, after the picker, neither moves focus nor speaks again');
    assert.equal(restored.clock.pending(), 0);
    assert.deepEqual(restored.heard, []);
  }
});

test('Add to map keeps its state in Result, per report, so the category picker cannot reset it and Cancel cannot add the same report twice (gate 1)', async () => {
  const text = source('components/AddToMap.tsx');
  const code = text.replace(/\s+/g, ' ');
  assert.match(code, /export type SaveState = 'idle' \| 'saving' \| 'saved' \| SaveProblem;/);
  assert.match(
    code,
    /export function AddToMap\(\{ draft, state, heard, run, onState, onHeard, say, filingName, style, \}: \{ draft: NewReport; state: SaveState; heard: boolean; run: SaveRun \| null; onState: \(next: SaveState, run: SaveRun\) => void; onHeard: \(\) => void; say: \(text: string\) => void; filingName\?: string; style\?: StyleProp<ViewStyle>; \}\) \{/,
  );
  assert.doesNotMatch(code, /useState<SaveState>|setState\(/, 'a local copy of the save state is lost when the picker unmounts the button');
  const restoredInit = code.match(/const restored = useRef\(([^;]+)\);/);
  assert.ok(restoredInit, 'AddToMap knows whether its outcome was already heard when it mounted');
  const waitingInit = code.match(/const \[waiting, setWaiting\] = useState\(([^;]+)\);/);
  assert.ok(waitingInit, 'AddToMap knows whether it mounted mid-save');
  const remountedInit = code.match(/const remounted = useRef\(([^;]+)\);/);
  assert.ok(remountedInit, 'AddToMap knows whether it came back with a save already started');
  assert.match(code, /useEffect\(\(\) => \{ if \(state === 'idle' \|\| state === 'saving' \|\| restored\.current\) \{ return; \}/);
  assert.match(code, /loading=\{state === 'saving'\}/, 'a button mounted mid-save is disabled by the state Result passes down');

  const result = source('app/result.tsx');
  const flat = result.replace(/\s+/g, ' ');
  assert.match(flat, /import \{ AddToMap, type SaveRun, type SaveState \} from '\.\.\/components\/AddToMap';/);
  assert.match(flat, /type MapSave = \{ state: SaveState; heard: boolean; run: SaveRun \| null \};/);
  assert.match(flat, /const \[mapSaves, setMapSaves\] = useState<ReadonlyMap<Report, MapSave>>\(\(\) => new Map\(\)\);/);
  assert.match(flat, /<ScrollView key="pick"/, 'the picker still replaces the report, which is what unmounts Add to map');

  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const resultFile = ts.createSourceFile('result.tsx', result, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const element = find(resultFile, (node) => ts.isJsxSelfClosingElement(node) && node.tagName.getText(resultFile) === 'AddToMap');
  assert.ok(element, 'Result renders AddToMap');
  const attribute = (name) => {
    const found = element.attributes.properties.find((each) => ts.isJsxAttribute(each) && each.name.getText(resultFile) === name);
    assert.ok(found?.initializer && ts.isJsxExpression(found.initializer), `AddToMap gets ${name}`);
    return ts
      .transpile(`(${found.initializer.expression.getText(resultFile)})`, { target: ts.ScriptTarget.ES2022 })
      .replace(/^"use strict";\s*/, '');
  };
  const stateOf = new Function('mapSaves', 'report', `return ${attribute('state')}`);
  const heardOf = new Function('mapSaves', 'report', `return ${attribute('heard')}`);
  const runOf = new Function('mapSaves', 'report', `return ${attribute('run')}`);
  const onStateOf = new Function('setMapSaves', 'report', `return ${attribute('onState')}`);
  const onHeardOf = new Function('setMapSaves', 'report', `return ${attribute('onHeard')}`);
  assert.equal(attribute('say').trim(), '(say);', "Add to map speaks through Result's say(), which waits behind a pending focus move");

  const file = ts.createSourceFile('AddToMap.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declared = (name) => {
    const node = find(file, (each) => ts.isFunctionDeclaration(each) && each.name?.text === name);
    assert.ok(node, `AddToMap has ${name}()`);
    return ts.transpile(node.getText(file), { target: ts.ScriptTarget.ES2022 });
  };
  const label = new Function('offersRetry', `${declared('buttonLabel')}; return buttonLabel;`)(offersRetry);
  const addJs = declared('add');
  const restoredOf = new Function('state', 'heard', `return ${restoredInit[1]};`);
  const waitingOf = new Function('state', 'heard', 'run', `return ${waitingInit[1]};`);
  const said = { started: 0, settled: false, noted: true };
  const unsaid = { ...said, noted: false };
  assert.equal(waitingOf('saving', false, said), true, 'a button that comes back to a save whose waiting note was already said shows the note at once and does not say it again');
  assert.equal(waitingOf('saving', false, unsaid), false, 'a note that was never said is not shown unsaid, whatever the socket says, so the grace wait can show and say it');
  assert.equal(waitingOf('saving', false, null), false);
  assert.equal(waitingOf('saved', true, said), false, 'only a save still in flight shows the note');
  const remountedOf = new Function('state', 'heard', `return ${remountedInit[1]};`);
  const effectJs = addToMapEffect('[state, waiting]');

  let saves = new Map();
  const setMapSaves = (update) => {
    saves = typeof update === 'function' ? update(saves) : update;
  };
  const deferred = () => {
    const handle = {};
    handle.promise = new Promise((resolve, reject) => Object.assign(handle, { resolve, reject }));
    return handle;
  };
  const problem = (kind) => Object.assign(new Error(kind), { kind });
  const mount = (report) => {
    const state = stateOf(saves, report);
    const heard = heardOf(saves, report);
    const restored = { current: restoredOf(state, heard) };
    const remounted = { current: remountedOf(state, heard) };
    let waiting = waitingOf(state, heard, runOf(saves, report));
    const onState = onStateOf(setMapSaves, report);
    const onHeard = onHeardOf(setMapSaves, report);
    const sending = { current: false };
    const press = (pending) =>
      new Function(
        'sending', 'restored', 'remounted', 'setWaiting', 'onState', 'api', 'draft', 'run', 'state', 'draftKey', 'newRequestId', 'saveBody', 'saveProblem',
        'waitWords', 'writeWait', 'offersRetry', `${addJs}; return add;`,
      )(
        sending, restored, remounted, (value) => {
          waiting = value;
        }, onState, { mapSave: () => pending.promise }, {}, runOf(saves, report), stateOf(saves, report), () => 'draft', () => 'id', () => ({}),
        (error) => error.kind, () => 'a minute', () => 'a minute', offersRetry,
      )();
    const speak = () => {
      const clock = fakeClock();
      const log = [];
      const live = stateOf(saves, report);
      new Function(
        'state', 'waiting', 'restored', 'remounted', 'button', 'note', 'timer', 'setTimeout', 'clearTimeout', 'moveFocus',
        'announce', 'say', 'outcomeText', 'onHeard', 'FOCUS_DELAY_MS', 'SPEECH_AFTER_FOCUS_MS', 'filingName', 'run', 'offersRetry', `${effectJs}; return effect;`,
      )(
        live, waiting, restored, remounted, { current: 'B' }, { current: 'N' }, { current: null }, clock.setTimeout, clock.clearTimeout,
        realMoveFocus((target, type) => log.push([type, `node:${target}`])),
        (said) => log.push(['say', said]),
        (said) => log.push(['queue', said]),
        (outcome) => `text:${outcome}`,
        onHeard,
        250, 500, undefined, runOf(saves, report), offersRetry,
      )();
      clock.advance(5000);
      return log;
    };
    return { state, label: label(state), loading: state === 'saving', restored, waiting: () => waiting, press, speak, live: () => stateOf(saves, report), run: () => runOf(saves, report) };
  };

  const first = { category: 'graffiti' };
  const fresh = mount(first);
  assert.deepEqual([fresh.state, fresh.label, fresh.loading], ['idle', 'Add to map', false]);
  const queued = deferred();
  const saving = fresh.press(queued);
  assert.equal(fresh.live(), 'saving', 'Result knows about the save before it settles');
  const run = fresh.run();
  assert.deepEqual([typeof run?.started, run?.settled, run?.noted], ['number', false, false], 'Result keeps the save itself, with its start time, so a button that comes back can count from the tap');
  assert.equal(label('saving'), 'Saving…', 'while saving, the button says so in its name instead of only "disabled"');
  run.noted = true;
  const afterNote = mount(first);
  assert.equal(afterNote.waiting(), true, 'once the waiting note was said, the button that comes back shows it without saying it again');
  run.noted = false;
  const midSave = mount(first);
  assert.deepEqual(
    [midSave.state, midSave.loading, midSave.restored.current, midSave.waiting()],
    ['saving', true, false, false],
    'Change then Cancel while the save is in flight brings back a disabled spinner, not a second "Add to map", and with no note said yet it shows none',
  );
  assert.equal(midSave.run(), run, 'the button that comes back shows the same save');
  queued.resolve('id');
  await saving;
  assert.equal(run.settled, true, 'the save marks its own run settled, so every button showing it sees that');
  assert.equal(fresh.run(), run, 'the outcome keeps the run');
  assert.equal(midSave.live(), 'saved', 'the save made before the picker reaches the button that replaced it');
  assert.equal(label(midSave.live()), 'On the map, see it');
  assert.deepEqual(midSave.speak(), [['queue', 'text:saved']], 'a save started before the picker is spoken when it lands, without pulling focus from where Cancel left it');
  const afterSave = mount(first);
  assert.equal(heardOf(saves, first), true, 'the outcome is marked heard once spoken');
  assert.deepEqual([afterSave.label, afterSave.restored.current], ['On the map, see it', true], 'after Change then Cancel the button is still the saved one, which only opens the map');
  assert.deepEqual(afterSave.speak(), [], 'a saved button that comes back after the picker stays silent');

  const away = { category: 'streetlight' };
  const whileAway = deferred();
  const awaySave = mount(away).press(whileAway);
  whileAway.resolve('id');
  await awaySave;
  const backFromPicker = mount(away);
  assert.deepEqual([backFromPicker.label, backFromPicker.restored.current], ['On the map, see it', false], 'a save that lands while the picker is open has not been heard yet');
  assert.deepEqual(backFromPicker.speak(), [['queue', 'text:saved']], 'so the button that comes back says it, once, without moving focus');
  const thirdTrip = mount(away);
  assert.deepEqual([thirdTrip.restored.current, thirdTrip.speak()], [true, []], 'and after that it stays silent');

  const busy = { category: 'litter' };
  const failing = deferred();
  const firstTry = mount(busy);
  const tried = firstTry.press(failing);
  failing.reject(problem('busy'));
  await tried;
  assert.deepEqual(firstTry.speak(), [['queue', 'text:busy']]);
  const back = mount(busy);
  assert.deepEqual([back.label, back.restored.current], ['Retry add to map', true]);
  assert.deepEqual(back.speak(), [], 'a failure that comes back after the picker is not said again');
  const again = deferred();
  const firstRun = back.run();
  const retried = back.press(again);
  assert.equal(back.restored.current, false, 'Retry after the picker counts as a new save');
  assert.notEqual(back.run(), firstRun, 'Retry starts its own save run');
  assert.equal(back.run().settled, false, 'so the settled first try cannot silence the waiting note of the Retry');
  again.reject(problem('failed'));
  await retried;
  assert.deepEqual(back.speak(), [['queue', 'text:failed']], 'and its outcome is spoken');

  const refused = { category: 'other' };
  const refusing = deferred();
  const refusedHere = mount(refused);
  const sent = refusedHere.press(refusing);
  refusing.reject(problem('rejected'));
  await sent;
  assert.deepEqual(refusedHere.speak(), [['focus', 'node:N']]);
  const stillRefused = mount(refused);
  assert.deepEqual([stillRefused.state, stillRefused.restored.current], ['rejected', true], 'a refusal is remembered, so Retry never comes back for it');
  assert.deepEqual(stillRefused.speak(), [], 'and focus does not jump to the refusal again');

  const refusedAway = { category: 'tree' };
  const refusingAway = deferred();
  const sentAway = mount(refusedAway).press(refusingAway);
  refusingAway.reject(problem('rejected'));
  await sentAway;
  const refusedBack = mount(refusedAway);
  assert.deepEqual(refusedBack.speak(), [['queue', 'text:rejected']], 'a refusal that lands while the picker is open is said when the button comes back, without pulling focus');
  assert.deepEqual(mount(refusedAway).speak(), [], 'and only once');

  const retryRefused = { category: 'sidewalk' };
  const firstFailure = deferred();
  const failedOnce = mount(retryRefused).press(firstFailure);
  firstFailure.reject(problem('failed'));
  await failedOnce;
  const retryHere = mount(retryRefused);
  const secondTry = deferred();
  const retriedHere = retryHere.press(secondTry);
  secondTry.reject(problem('rejected'));
  await retriedHere;
  assert.deepEqual(retryHere.speak(), [['focus', 'node:N']], 'a refusal of a Retry pressed on a button that came back takes focus, since that button disappears');

  const old = { category: 'pothole' };
  const slow = deferred();
  const oldSave = mount(old).press(slow);
  const replaced = { category: 'pothole' };
  const newer = mount(replaced);
  assert.equal(newer.state, 'idle', 'a report written again after a category change can be added once, even with equal fields');
  const newSave = deferred();
  const newRun = newer.press(newSave);
  slow.resolve('id');
  await oldSave;
  assert.equal(stateOf(saves, old), 'saved');
  assert.equal(newer.live(), 'saving', 'a save that settles after its report was replaced does not touch the new report');
  newSave.resolve('id');
  await newRun;
  assert.equal(newer.live(), 'saved');
});

test('Add to map: the waiting note is shown and said together, once, 2 s after the tap, from the save clock alone (#251)', () => {
  const js = addToMapEffect('[state, waiting, run, mountedAt]');
  assert.doesNotMatch(js, /connection/, 'the note is timed from the tap alone');
  assert.match(source('components/AddToMap.tsx'), /^import \{ WAIT_SPEECH_MS, announce \} from '\.\/announce';$/m);
  assert.doesNotMatch(source('components/AddToMap.tsx'), /WAIT_NOTE_MS|mapSavingText/, 'one waiting note, on the shared 2 s constant');
  assert.match(source('components/announce.ts'), /^export const WAIT_SPEECH_MS = 2000;$/m);
  const run = (state, waiting, shared = {}, back = false) => {
    const { clock = fakeClock(), log = [], save = { started: 0, settled: false, noted: false } } = shared;
    const effect = new Function(
      'state', 'waiting', 'run', 'remounted', 'mountedAt', 'Date', 'setTimeout', 'clearTimeout', 'setWaiting', 'announce', 'mapWaitingText',
      'WAIT_GRACE_MS', 'WAIT_SPEECH_MS',
      `${js}; return effect;`,
    )(
      state, waiting, 'save' in shared ? shared.save : save, { current: back }, shared.mountedAt ?? clock.now(), { now: clock.now }, clock.setTimeout, clock.clearTimeout,
      (value) => log.push(['waiting', clock.now(), value]),
      (text) => log.push(['say', clock.now(), text]),
      () => 'Waiting.',
      1500,
      2000,
    );
    const cleanup = effect();
    return { log, clock, cleanup };
  };
  const note = (at) => [['waiting', at, true], ['say', at, 'Waiting.']];

  const once = run('saving', false);
  once.clock.advance(1999);
  assert.deepEqual(once.log, [], 'nothing at 1,999 ms');
  once.clock.advance(1);
  assert.deepEqual(once.log, note(2000), 'shown and said together at 2,000 ms');
  once.clock.advance(60000);
  assert.deepEqual(once.log, note(2000), 'and never again');

  const settles = run('saving', false);
  settles.clock.advance(1000);
  settles.cleanup();
  settles.clock.advance(10000);
  assert.deepEqual(settles.log, [], 'a save that settles first says nothing');

  const rerender = { clock: fakeClock(), log: [] };
  let current = run('saving', false, rerender);
  for (let step = 0; step < 3; step += 1) {
    rerender.clock.advance(500);
    current.cleanup();
    current = run('saving', false, rerender);
  }
  assert.deepEqual(rerender.log, [], 'renders while the save is young do not push the note back');
  rerender.clock.advance(500);
  assert.deepEqual(rerender.log, note(2000));

  const race = { clock: fakeClock(), log: [], save: { started: 0, settled: false, noted: false } };
  run('saving', false, race);
  race.clock.advance(1000);
  race.save.settled = true;
  race.clock.advance(10000);
  assert.deepEqual(race.log, [], 'a save that settled before the screen could show it says nothing');
  assert.equal(race.save.noted, false);

  const said = { clock: fakeClock(), log: [], save: { started: 0, settled: false, noted: false } };
  run('saving', false, said);
  said.clock.advance(2000);
  assert.deepEqual(said.log, note(2000));
  assert.equal(said.save.noted, true, 'the save remembers that its note was said');

  const early = { clock: fakeClock(), log: [], save: { started: 0, settled: false, noted: false } };
  const beforeEarly = run('saving', false, early);
  early.clock.advance(300);
  beforeEarly.cleanup();
  run('saving', early.save.noted, early, true);
  early.clock.advance(1699);
  assert.deepEqual(early.log, [], 'Change then Cancel 0.3 s into the save');
  early.clock.advance(1);
  assert.deepEqual(early.log, note(2000), 'the button that comes back keeps the save clock when the grace has already passed by then');

  const graced = { clock: fakeClock(), log: [], save: { started: 0, settled: false, noted: false } };
  const beforeGraced = run('saving', false, graced);
  graced.clock.advance(1000);
  beforeGraced.cleanup();
  run('saving', graced.save.noted, graced, true);
  graced.clock.advance(1499);
  assert.deepEqual(graced.log, [], 'Change then Cancel 1 s into the save');
  graced.clock.advance(1);
  assert.deepEqual(graced.log, note(2500), 'the button that comes back waits 1.5 s after the picker, so its news is not cut off by the focus move');

  const shown = { clock: fakeClock(), log: [], save: { started: 0, settled: false, noted: false } };
  const first = run('saving', false, shown);
  shown.clock.advance(3000);
  first.cleanup();
  run('saving', shown.save.noted, shown, true);
  shown.clock.advance(20000);
  assert.deepEqual(shown.log, note(2000), 'Change then Cancel after the note was said brings the note back shown, and it is not said a second time');

  const shared = { clock: fakeClock(), log: [], save: { started: 0, settled: false, noted: false } };
  const gone = run('saving', false, shared);
  shared.clock.advance(1000);
  gone.cleanup();
  run('saving', false, shared, true);
  shared.clock.advance(1000);
  shared.save.settled = true;
  shared.clock.advance(10000);
  assert.deepEqual(shared.log, [], 'the save settled by the button that went away also silences the grace timer of the button that came back');

  const late = { clock: fakeClock(), log: [], save: { started: 0, settled: false, noted: false } };
  late.clock.advance(12000);
  run('saving', false, late, true);
  late.clock.advance(1499);
  assert.deepEqual(late.log, [], 'a button that comes back to a save past 2 s waits 1.5 s');
  late.clock.advance(1);
  assert.deepEqual(late.log, note(13500), 'then shows the note and says it, once');

  const fresh = { clock: fakeClock(), log: [], save: { started: 0, settled: false, noted: false } };
  fresh.clock.advance(12000);
  run('saving', false, fresh, false);
  fresh.clock.advance(0);
  assert.deepEqual(fresh.log, note(12000), 'the button that started the save has no picker to wait out');

  for (const [state, waiting] of [['saving', true], ['idle', false], ['saved', false], ['busy', false], ['limited', false], ['failed', false], ['rejected', false]]) {
    const quiet = run(state, waiting);
    quiet.clock.advance(10000);
    assert.deepEqual(quiet.log, [], `${state}, waiting=${waiting}`);
    assert.equal(quiet.clock.pending(), 0);
  }
  const noRun = run('saving', false, { save: null });
  noRun.clock.advance(10000);
  assert.deepEqual(noRun.log, [], 'a save with no run says nothing');
  assert.equal(noRun.clock.pending(), 0);
});

test('a fault card is not an alert container, since its news is spoken by announce and the role did nothing for VoiceOver (a11y 7)', () => {
  const text = source('components/ResultParts.tsx');
  const card = normalized(text.slice(text.indexOf('export function FaultCard('), text.indexOf('export function AckBox(')));
  assert.doesNotMatch(card, /accessibilityRole="alert"/);
  assert.match(card, /<View style=\{\[styles\.fault, compact && styles\.faultCompact\]\}>/);
});

test('"Open sf311.org" leaves the app, so it is announced as a link (a11y 9)', () => {
  const code = normalized(source('app/result.tsx'));
  assert.match(
    code,
    /function OpenSf311\(\) \{ return <OpenFiling label="Open sf311\.org" url="https:\/\/sf311\.org" \/>; \}/,
  );
  const button = normalized(declaration(source('components/ui.tsx'), 'SecondaryButton'));
  assert.match(button, /accessibilityRole\?: 'button' \| 'radio' \| 'link';/);
  assert.match(button, /accessibilityRole=\{accessibilityRole \?\? 'button'\}/, 'the role reaches the Pressable');
});

test('focus moves are scheduled after React commits the new view, not from the handler (#110 follow-up)', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.match(code, /const \[focusRequest, setFocusRequest\] = useState<\{ target: FocusTarget \} \| null>\(null\);/);
  const soon = functionText('app/result.tsx', ['focusSoon']).replace(/\s+/g, ' ');
  assert.equal(
    soon,
    'function focusSoon(target: FocusTarget, speech: string[] = []) { if (!live.current) { return; } clearTimeout(focusTimer.current); pendingSpeech.current = [...(pendingSpeech.current ?? []), ...speech]; setFocusRequest({ target }); }',
    'the handler cancels the older move at once and records the new one; its timer starts in the effect',
  );
  assert.match(code, /return \(\) => clearTimeout\(focusTimer\.current\); \}, \[focusRequest\]\);/);
});

test('a normal report that arrives while the category picker is open waits for it to close; closing focuses the kept report and says it is ready, a kept 911 report gives its warning again, and otherwise the heading takes focus (#110 follow-ups; #304 closes the picker for a 911 report)', () => {
  const run = (report, news, changed, { failed = null, queued = null, just = false } = {}) => {
    const calls = [];
    const deps = {
      reveal: { current: {} },
      setPicking: (value) => calls.push(['picking', value]),
      reportNews: { current: news },
      reportFailed: { current: failed },
      report,
      justWarned: { current: just },
      pendingSpeech: { current: queued },
      warningGiven: { current: true },
      focusSoon: (target, speech = []) => calls.push(['focus', target, speech]),
    };
    const { closePicker } = build(functionText('app/result.tsx', ['sayWarning', 'closePicker']), ['closePicker'], deps);
    closePicker(changed);
    return { calls, news: deps.reportNews.current, failed: deps.reportFailed.current, queued: deps.pendingSpeech.current, given: deps.warningGiven.current };
  };
  const plain = { emergency: false };
  const urgent = { emergency: true };
  const closed = ['picking', false];
  const heading = ['focus', 'heading', []];
  const failure = "Couldn't write the report. Your photo, category and choices are kept.";
  assert.deepEqual(run(plain, 'Your report is ready.', false).calls, [closed, ['focus', 'report', ['Your report is ready.']]]);
  assert.deepEqual(run(plain, null, false).calls, [closed, heading], 'a report already announced is not announced again');
  assert.deepEqual(
    run(urgent, null, false, { queued: ['Writing your report in English…'] }),
    { calls: [closed, ['focus', 'report', []]], news: null, failed: null, queued: null, given: false },
    'the warning is said again with one focus move, and older lines still waiting are dropped so none is said over it',
  );
  assert.deepEqual(run(null, null, false, { just: true }).calls, [], 'a tap that lands just after an emergency closed the list does nothing');
  assert.deepEqual(run(plain, 'Your report is ready.', true).calls, [closed, heading], 'a new category drops the old report and its news');
  assert.deepEqual(run(urgent, null, true).calls, [closed, heading]);
  assert.deepEqual(run(null, null, false).calls, [closed, heading]);
  assert.deepEqual(
    run(null, null, false, { failed: failure }),
    { calls: [closed, ['focus', 'heading', [failure]]], news: null, failed: null, queued: null, given: true },
    'a report that failed while the picker was open is said after the heading move, not over the picker',
  );
  assert.deepEqual(run(null, null, true, { failed: failure }).calls, [closed, heading], 'a new category drops the old failure');

  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.match(code, /const pickerOpen = useRef\(false\);/);
  assert.match(code, /const reportNews = useRef<string \| null>\(null\);/);
  assert.match(code, /const reportFailed = useRef<string \| null>\(null\);/);
  assert.match(code, /useEffect\(\(\) => \{ pickerOpen\.current = picking; \}, \[picking\]\);/);
  assert.match(code, /const id = \+\+reportRequest\.current; reportNews\.current = null; reportFailed\.current = null; setReportState\('loading'\);/, 'a new write drops news held from an earlier one, so a late failure is never said after a retry');
  assert.match(code, /const news = reportNews\.current; reportNews\.current = null; const failed = reportFailed\.current; reportFailed\.current = null; const kept = changed \? null : report;/, 'every close spends the news, so it never outlives the picker');
});

test('"Couldn\'t write the report" goes through the speech queue, so it is said after a pending focus move, not over it (#110 follow-up)', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  assert.match(
    code,
    /useEffect\(\(\) => \{ if \(reportState !== 'error' \|\| warned\.current\) \{ return; \} const line = notYetLine \?\? reportFailedText\(reportError\); if \(pickerOpen\.current\) \{ reportFailed\.current = line; \} else if \(notYetLine\) \{ focusSoon\('fault'\); \} else \{ say\(line\); \} \}, \[reportState\]\);/,
  );
  assert.doesNotMatch(code, /announce\(reportFailedText\(\)\)/);
});

test('"Copied" is announced only on iOS; TalkBack already reads the focused button\'s new name, so Android hears it once (#110 follow-up)', () => {
  const code = source('app/result.tsx').replace(/\s+/g, ' ');
  const copy = code.slice(code.indexOf('function CopyButton('), code.indexOf('function OpenSf311('));
  assert.match(copy, /await Clipboard\.setStringAsync\(text\); setCopied\(true\); if \(Platform\.OS === 'ios'\) \{ AccessibilityInfo\.announceForAccessibility\('Copied'\); \} \}/);
  assert.equal(copy.split("announceForAccessibility('Copied')").length - 1, 1);
});

test('a new focus move cancels the older move\'s timers at once, so speech queued before React commits is never said early (review)', () => {
  const log = [];
  let now = 0;
  let timers = [];
  let next = 1;
  const deps = {
    heading: { current: 'heading' },
    firstMore: { current: 'more' },
    reportTitle: { current: null },
    checkingText: { current: 'checking' },
    noCheckMessage: { current: 'noCheck' },
    duplicateRow: { current: 'row' },
    retryLink: { current: null },
    faultLine: { current: 'fault' },
    routeName: { current: 'route' },
    pendingSpeech: { current: null },
    focusTimer: { current: undefined },
    live: { current: true },
    FOCUS_DELAY_MS: 250,
    SPEECH_AFTER_FOCUS_MS: 500,
    moveFocus: realMoveFocus((node) => log.push(`${now} focus ${node}`)),
    announce: (text) => log.push(`${now} say ${text}`),
    setTimeout: (fn, ms) => {
      const id = next++;
      timers.push({ id, at: now + ms, fn });
      return id;
    },
    clearTimeout: (id) => {
      timers = timers.filter((timer) => timer.id !== id);
    },
  };
  const advance = (ms) => {
    const until = now + ms;
    for (;;) {
      const due = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) {
        break;
      }
      timers = timers.filter((timer) => timer !== due);
      now = due.at;
      due.fn();
    }
    now = until;
  };
  const { focusSoon, commit } = focusParts(deps, { deferred: true });
  focusSoon('checking');
  commit();
  advance(745);
  focusSoon('duplicate', ['Choose Same issue or Different.']);
  advance(10);
  assert.deepEqual(log, ['250 focus checking'], 'the older move\'s speech timer, due before React commits the newer move, must not say the newer move\'s speech');
  commit();
  advance(750);
  assert.deepEqual(log, ['250 focus checking', '1005 focus row', '1505 say Choose Same issue or Different.']);
  focusSoon('fault');
  commit();
  advance(750);
  assert.deepEqual(log.slice(3), ['1755 focus fault'], 'a not yet moves focus to the error line and says nothing else, so the line is read once (round 10)');
});

test('source guard: every About row, figure and the headline result is one screen reader stop (1.3.1)', () => {
  const code = normalized(source('app/(tabs)/about.tsx'));
  assert.match(code, /<View style=\{styles\.row\} accessible accessibilityLabel=\{marker \? aboutStepLabel\(Number\(marker\), text\) : text\}>/, 'a numbered row reads "1. …", not "zero one" then the text');
  assert.match(code, /<StatRow value=\{percent\(accuracy\.top3\)\} label="The filed category is among its top 3 guesses\." \/>/, 'a figure and its sentence are one stop, through StatRow');
  assert.equal((code.match(/<StatRow /g) ?? []).length, 4, 'every figure row is a StatRow');
  assert.match(
    code,
    /<View style=\{\[styles\.headline, stacked && styles\.headlineStacked\]\} accessible accessibilityLabel=\{inScreenOrder\(percent\(accuracy\.top1\), HEADLINE, interval\)\} ?>/,
    'the headline figure, its sentence and the interval are one stop',
  );
  assert.match(code, /<Text style=\{styles\.rowText\}>\{HEADLINE\}<\/Text>/, 'the visible headline and the spoken one share one string');
});

test('source guard: the address field announces its limit and refused keys like the Report note, and shows the limit when full (3.3.1)', () => {
  const code = normalized(source('components/AddressEntry.tsx'));
  assert.match(code, /import \{ LIMIT_SETTLE_MS, keyRefused, type TextSelection \} from '\.\.\/typingLimit';/);
  assert.match(code, /const length = useRef\(initial\.length\); const selection = useRef<TextSelection>\(\{ start: 0, end: 0 \}\); const fullTimer = useRef<ReturnType<typeof setTimeout> \| undefined>\(undefined\);/);
  assert.match(code, /useEffect\(\(\) => \(\) => clearTimeout\(fullTimer\.current\), \[\]\);/, 'a pending refusal line is dropped when the field goes away');
  assert.doesNotMatch(code, /refusedKeyDue|fullSaidAt/, 'no shared pause with the limit line, which a key echo could have cut off');
  assert.match(
    code,
    /function changeText\(next: string\) \{ if \(next\.length >= ADDRESS_LIMIT && text\.length < ADDRESS_LIMIT\) \{ announce\(addressLimitText\(ADDRESS_LIMIT\)\); \} if \(next\.length < ADDRESS_LIMIT\) \{ clearTimeout\(fullTimer\.current\); \} length\.current = next\.length; setText\(next\); \}/,
    'crossing the limit says so once; dropping below it cancels a pending refusal line',
  );
  assert.match(
    code,
    /function keyOnAddress\(key: string\) \{ if \(!keyRefused\(key, length\.current, ADDRESS_LIMIT, selection\.current\)\) \{ return; \} clearTimeout\(fullTimer\.current\); fullTimer\.current = setTimeout\(\(\) => announce\(addressFullText\(ADDRESS_LIMIT\)\), LIMIT_SETTLE_MS\); \}/,
    'a refused key at the limit says why typing stopped once the keys stop, like the note',
  );
  assert.match(code, /onChangeText=\{changeText\}/);
  assert.match(code, /onKeyPress=\{\(event\) => keyOnAddress\(event\.nativeEvent\.key\)\}/);
  assert.match(code, /onSelectionChange=\{\(event\) => \{ selection\.current = event\.nativeEvent\.selection; \}\}/);
  assert.match(code, /\{text\.length >= ADDRESS_LIMIT \? <Text style=\{type\.small\}>\{addressLimitText\(ADDRESS_LIMIT\)\}<\/Text> : null\}/, 'a sighted user sees why typing stopped');
  const limitLine = code.indexOf('{text.length >= ADDRESS_LIMIT ?');
  assert.ok(limitLine > code.indexOf('<TextInput') && limitLine < code.indexOf('{current ? ('), 'the limit line sits right under the field, before the lookup result, which repeats the whole address');
  assert.match(code, /accessibilityHint=\{`Up to \$\{ADDRESS_LIMIT\} characters\.`\}/, 'screen reader users hear the limit before they reach it, as the note says its own');
});

test('the address field says refused keys 1.5 s after the last one, and drops the line once the address is below 200', () => {
  const text = source('components/AddressEntry.tsx');
  const file = ts.createSourceFile('AddressEntry.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, name) =>
    ts.isFunctionDeclaration(node) && node.name?.text === name ? node : ts.forEachChild(node, (child) => find(child, name));
  const js = ['changeText', 'keyOnAddress']
    .map((name) => {
      const node = find(file, name);
      assert.ok(node, `no ${name} in AddressEntry.tsx`);
      return ts.transpile(node.getText(file), { target: ts.ScriptTarget.ES2022 });
    })
    .join('\n');
  let now = 10_000;
  let timers = [];
  let nextId = 1;
  const setTimer = (fn, ms) => {
    const id = nextId++;
    timers.push({ id, at: now + ms, fn });
    return id;
  };
  const clearTimer = (id) => {
    timers = timers.filter((timer) => timer.id !== id);
  };
  const advance = (ms) => {
    const until = now + ms;
    for (;;) {
      const due = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers = timers.filter((timer) => timer !== due);
      now = due.at;
      due.fn();
    }
    now = until;
  };
  let value = '';
  const said = [];
  const length = { current: 0 };
  const selection = { current: { start: 0, end: 0 } };
  const fullTimer = { current: undefined };
  const render = () =>
    new Function(
      'ADDRESS_LIMIT', 'text', 'setText', 'announce', 'addressLimitText', 'addressFullText', 'keyRefused', 'LIMIT_SETTLE_MS',
      'length', 'selection', 'fullTimer', 'setTimeout', 'clearTimeout',
      `${js}; return { changeText, keyOnAddress };`,
    )(
      200, value, (next) => { value = next; }, (line) => said.push([now, line]), addressLimitText, addressFullText, keyRefused, LIMIT_SETTLE_MS,
      length, selection, fullTimer, setTimer, clearTimer,
    );
  const LIMIT = 'Address is at the 200 character limit.';
  const FULL = 'Address is full at 200 characters. Delete some text to type more.';

  render().changeText('a'.repeat(199));
  render().changeText('a'.repeat(200));
  assert.deepEqual(said, [[10_000, LIMIT]], 'reaching the limit is said at once');
  selection.current = { start: 200, end: 200 };
  advance(18);
  render().keyOnAddress('b');
  advance(1_000);
  render().keyOnAddress('c');
  advance(1_499);
  assert.deepEqual(said, [[10_000, LIMIT]], 'nothing while refused keys keep coming');
  advance(1);
  assert.deepEqual(said, [[10_000, LIMIT], [12_518, FULL]], 'said 1.5 s after the last refused key, even right after the limit line');

  render().keyOnAddress('d');
  advance(400);
  render().keyOnAddress('Backspace');
  selection.current = { start: 199, end: 199 };
  render().changeText('a'.repeat(199));
  advance(5_000);
  assert.equal(said.length, 2, 'a delete before the line is due drops it, since the address is no longer full');

  render().changeText('a'.repeat(200));
  selection.current = { start: 200, end: 200 };
  render().keyOnAddress('e');
  render().changeText('b'.repeat(200));
  advance(1_500);
  assert.deepEqual(said.at(-1), [now, FULL], 'a change that keeps it at 200 keeps the line, since it is still full');

  const before = said.length;
  render().keyOnAddress('g');
  advance(300);
  render().keyOnAddress('Backspace');
  advance(1_500);
  assert.equal(said.length, before + 1, 'a Backspace that leaves the address at 200, as Gboard does while composing, keeps the pending line');

  selection.current = { start: 0, end: 10 };
  render().keyOnAddress('f');
  selection.current = { start: 200, end: 200 };
  render().keyOnAddress('Backspace');
  assert.equal(timers.length, 0, 'typing over a selection and Backspace start nothing');
});

test('"Open [city 311]" is a tinted button announced as a link that opens the city\'s own filing page (council, a11y 9)', () => {
  const code = normalized(source('app/result.tsx'));
  assert.match(
    code,
    /function OpenFiling\(\{ label, url \}: \{ label: string; url: string \}\) \{ const styles = useStyles\(\); return \( <SecondaryButton label=\{label\} accessibilityRole="link" tinted icon="arrowUpRight" onPress=\{\(\) => Linking\.openURL\(url\)\} style=\{styles\.cell\} \/> \); \}/,
  );
  assert.ok(
    code.includes('const filingLink = plan ? ( plan.url ? ( <OpenFiling label={elsewhere ? openReportPageLabel(plan) : openFilingLabel(plan)} url={plan.url} /> ) : null ) : sf ? ( <OpenSf311 /> ) : null;'),
    'another city opens its own https page; San Francisco keeps Open sf311.org, and only San Francisco has it (#319)',
  );
  assert.equal(code.split('<OpenSf311 />').length - 1, 1, 'SF opens sf311.org through the one filing link');
  assert.equal(code.split('<OpenFiling ').length - 1, 2, 'SF and every other city open their page through the same tinted link');
  assert.equal(code.split('<SecondaryButton label={label} accessibilityRole="link" tinted').length - 1, 1, 'one tinted link button, shared by every city');
});

test('the filing link is never inside a radio group or beside a selectable button, so its tint cannot read as a selection (council)', () => {
  const file = ts.createSourceFile('result.tsx', source('app/result.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const uses = [];
  const visit = (node) => {
    if (ts.isJsxExpression(node) && node.expression && ts.isIdentifier(node.expression) && node.expression.text === 'filingLink') uses.push(node);
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.equal(uses.length, 3, 'the link shows before and after the report is written, and where no report can be');
  for (const use of uses) {
    let parent = use.parent;
    while (parent && !ts.isJsxElement(parent)) parent = parent.parent;
    assert.ok(parent, 'the link sits in a row');
    const row = parent.getText(file);
    assert.doesNotMatch(row, /radiogroup|accessibilityRole="radio"|\bselected=|<AddToMap\b/, row);
    let up = parent.parent;
    while (up && !(ts.isJsxElement(up) && up.openingElement.getText(file).includes('radiogroup'))) up = up.parent;
    assert.equal(up, undefined, 'no radiogroup holds the link');
  }
  const add = normalized(source('app/result.tsx'));
  assert.ok(add.includes('{filingLink ? <View style={styles.grid}>{filingLink}</View> : null} {callLink} {convex && location && !notCityIssue && mapped ? ( <View style={styles.grid}> <AddToMap'), 'Add to map, a selectable button, gets its own row after the link');
});

test('the city phone is a link that dials only a checked number, and no TextLink calls itself a link without opening one', () => {
  const code = normalized(source('app/result.tsx'));
  assert.match(code, /function CallFiling\(\{ label, name, caption, tel \}: \{ label: string; name: string; caption: string; tel: string \}\) \{ const styles = useStyles\(\); return \( <View> <TextLink label=\{label\} accessibilityLabel=\{name\} accessibilityRole="link" onPress=\{\(\) => Linking\.openURL\(tel\)\} style=\{styles\.callText\} \/> <Text style=\{styles\.callCaption\} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"> \{caption\} <\/Text> <\/View> \); \}/);
  for (const name of ['callText', 'callCaption']) {
    assert.match(normalized(styleEntry(source('app/result.tsx').slice(source('app/result.tsx').indexOf('StyleSheet.create(')), name)), /textAlign: 'center'/, `${name} is centred, also when it wraps at the largest text (#334)`);
  }
  assert.match(normalized(styleEntry(source('app/result.tsx').slice(source('app/result.tsx').indexOf('StyleSheet.create(')), 'callText')), /alignSelf: 'center'/, 'the words stand in the middle and the whole row still takes the tap');
  assert.ok(code.includes('const callLink = plan?.tel && plan.phoneLabel ? ( <CallFiling label={callFilingLabel(plan)} name={callFilingName(plan)} caption={plan.phoneLabel} tel={plan.tel} /> ) : null;'));
  const filing = source('filing.ts');
  assert.match(filing, /return `tel:\$\{phone\.startsWith\('\+'\) \? '\+' : ''\}\$\{digits\}`;/, 'the dialled URL is built from digits only');
});

test('San Francisco reads exactly as before: every sf311.org string in Result is on the SF path, and other cities take theirs from filing', () => {
  const raw = source('app/result.tsx');
  const code = normalized(raw);
  const lines = raw.split('\n').filter((line) => /sf311|SF311/.test(line)).map((line) => line.trim());
  assert.deepEqual(lines, [
    "const SF_FILE_HINT = 'We never file for you. Paste the report into sf311.org or the SF311 app.';",
    "const SF_FAILED_HINT = 'Try again, or copy the details and file them on sf311.org yourself.';",
    'return <OpenFiling label="Open sf311.org" url="https://sf311.org" />;',
  ]);
  assert.ok(code.includes('const fileHint = plan ? fileHintText(plan) : sf ? SF_FILE_HINT : NO_REPORT_HINT;'));
  assert.ok(code.includes("const failedHint = plan ? reportFailedHintText(plan) : sf ? SF_FAILED_HINT : '';"));
  assert.ok(code.includes('Your photo, category and choices are kept. ${failedHint}`.trim() }'));
  assert.ok(code.includes("const lost = refused === 'place' && !city?.jurisdiction; const sf = !lost && isSanFrancisco(city, location);"), 'the SF path is for a point in San Francisco, not for any point without a plan (#319)');
  assert.ok(code.includes('const plan = resultPlan(city, location);'), 'the plan is the server\'s, or the bundled pack\'s for an LA or SD point, so an LA or SD Result never takes the SF path');
  assert.ok(
    code.includes('const checked = report && reportFor === selected ? report : null; const city = checked?.jurisdiction ? checked : context;'),
    'the written report\'s filing wins over the earlier /context one, unless the category has changed since it was asked for (#304)',
  );
  assert.doesNotMatch(source('filing.ts'), /sf311|SF311/);
  assert.equal(source('cityService.ts').match(/sf311|SF311/g)?.length, 1, 'and the name in the no-report line, used only when no other city answers');
});

test('the route row marks the kind of work with its glyph and names it in text, never by colour alone (WCAG 1.4.1)', () => {
  const parts = source('components/ResultParts.tsx');
  const card = normalized(declaration(parts, 'RoutedCard'));
  const tile = card.indexOf('<GroupTile group={group} />');
  assert.ok(tile >= 0, 'the route row draws the group glyph');
  assert.ok(card.indexOf('{groupName(group)}</Text>', tile) > tile, 'and names the group in text beside it');
  assert.equal(normalized(parts).split('<Dot').length - 1, 0, 'no colour dot on the Result card: the group glyph is its one colour code (row 13)');
  assert.doesNotMatch(normalized(parts), /authority\.tone|colors\[authority/, 'the agency code is text, with no agency colour');
  const marks = normalized(source('groupMarks.ts'));
  assert.match(normalized(parts), /import \{ GROUP_MARKS \} from '\.\.\/groupMarks';/, 'the Result card reads the one shared glyph table');
  assert.doesNotMatch(parts, /const GROUP_MARKS|GroupTone/, 'and keeps no copy of its own');
  for (const [group, glyph] of [
    ['streets', 'groupStreets'],
    ['traffic', 'groupTraffic'],
    ['water_sewer', 'groupWater'],
    ['cleanliness', 'groupCleanliness'],
    ['other', 'groupOther'],
  ]) {
    assert.ok(marks.includes(`${group}: { glyph: '${glyph}', tone: '${glyph}' }`), group);
  }
  assert.match(normalized(parts), /new Map\(workGroups\.groups\.map\(\(group\) => \[group\.id, group\.display_name\]\)\)/, 'group names come from contracts/work_groups.json');
  const groupTile = normalized(declaration(parts, 'GroupTile'));
  assert.match(groupTile, /<Icon name=\{mark\.glyph\} size=\{22\} color=\{colors\.onGroup\} \/>/, 'the glyph is drawn in onGroup, checked at 4.5:1 on every group tone');
  assert.match(groupTile, /accessibilityElementsHidden importantForAccessibility="no-hide-descendants"/, 'the glyph is decoration; the group name is read as text');
  const result = normalized(source('app/result.tsx'));
  assert.equal(result.split('<RoutedCard').length - 1, 5, 'the picker for SF and for a city with a service, the SF route, another city\'s route, and a place not known yet');
  assert.equal(result.split('group={group}').length - 1, 3);
  assert.ok(result.includes('group={groupOf(pending)}'));
});

test('Why this route opens in place, a button that says whether it is expanded and offers Expand or Collapse to TalkBack (4.1.2)', () => {
  const table = normalized(declaration(source('components/ResultParts.tsx'), 'EvidenceTable'));
  assert.match(table, /const \[open, setOpen\] = useState\(false\); const toggle = toggleAction\(open, Platform\.OS\);/);
  const press = table.slice(table.indexOf('<Pressable'), table.indexOf('</Pressable>'));
  assert.match(press, /accessibilityRole="button"/);
  assert.match(press, /accessibilityState=\{\{ expanded: open \}\}/);
  const value = press.match(/accessibilityValue=\{(.*?undefined)\}/)?.[1];
  assert.ok(value, 'React Native on iOS says "expanded" but has no word for closed (S5)');
  const spoken = (OS, open) => new Function('Platform', 'open', `return (${value});`)({ OS }, open);
  assert.deepEqual(spoken('ios', false), { text: 'collapsed' });
  assert.equal(spoken('ios', true), undefined, 'open, iOS already says "expanded"');
  assert.equal(spoken('android', false), undefined, 'TalkBack has its own Expand and Collapse');
  assert.match(press, /accessibilityActions=\{toggle \? \[\{ name: toggle \}\] : undefined\}/);
  assert.match(press, /<Text style=\{styles\.whyTitle\}>Why this route<\/Text>/);
  assert.match(table, /\{right \?\? null\} <\/View> \{open \? \( <Card>/, 'Change stays visible while the rows are closed');
  const styles = source('components/ResultParts.tsx');
  assert.match(styleEntry(styles.slice(styles.indexOf('StyleSheet.create')), 'whyToggle'), /minHeight: 48/);
});

test('the photo hero is an image named Your photo, with a solid place chip and no glass over the photo', () => {
  const hero = normalized(declaration(source('components/ResultParts.tsx'), 'PhotoHero'));
  const image = /<Image\b[^>]*\/>/.exec(hero);
  assert.ok(image, 'no Image in PhotoHero');
  assert.match(image[0], /\baccessible\b/);
  assert.match(image[0], /accessibilityRole="image"/);
  assert.match(image[0], /accessibilityLabel="Your photo"/);
  assert.doesNotMatch(hero, /Glass|glass/);
  const styles = source('components/ResultParts.tsx');
  assert.match(styleEntry(styles.slice(styles.indexOf('StyleSheet.create')), 'heroChip'), /backgroundColor: colors\.surface/);
  const header = normalized(declaration(source('components/ResultParts.tsx'), 'CategoryHeader'));
  assert.match(header, /<PhotoHero uri=\{uri\} place=\{place\} \/>/);
  assert.ok(normalized(source('app/result.tsx')).includes('threshold={classification.abstain_threshold} place={where} />'));
});

const GLYPH_EM = (char) => ('ijlI.,\'()'.includes(char) ? 0.3 : 'frt'.includes(char) ? 0.4 : 'mwMW'.includes(char) ? 0.9 : 0.6);

test('the category heading is a title2 that keeps its longest word on one line at the 2x text cap, on 360 and 320 dp screens (1.4.4, 1.4.10)', () => {
  const parts = normalized(source('components/ResultParts.tsx'));
  const style = parts.match(/<Text ref=\{titleRef\} style=\{\[type\.(\w+), styles\.grow\]\} accessibilityRole="header">/)?.[1];
  assert.equal(style, 'title2', 'the design ruling for #169: title2, since largeTitle and title1 break "Encampment" at 2x');
  const theme = normalized(source('theme.ts'));
  const fontSize = Number(theme.match(new RegExp(`\\b${style}: \\{ fontSize: (\\d+)`))?.[1]);
  assert.ok(fontSize > 0, `no fontSize for ${style}`);
  const categories = JSON.parse(readFileSync(join(SRC, '..', '..', 'contracts', 'categories.json'), 'utf8'));
  const words = categories.classes.flatMap((category) => category.display_name.split(/\s+/));
  const longest = Math.max(...words.map((word) => word.length));
  assert.ok(longest * fontSize * 2 * 0.6 <= 328, `${longest} letters at ${fontSize} pt x 2 x 0.6 em is over the 328 pt a 360 dp screen leaves`);
  const widest = words.map((word) => ({ word, pt: [...word].reduce((sum, char) => sum + GLYPH_EM(char), 0) * fontSize * 2 })).sort((a, b) => b.pt - a.pt)[0];
  assert.ok(widest.pt <= 320 - 2 * 16, `"${widest.word}" needs ${widest.pt.toFixed(0)} pt at 2x, over the 288 pt a 320 dp screen leaves inside its margins`);
  assert.equal(widest.word, 'Encampment', 'the widest word is the one the design measured');
});

test('Add to map names the city\'s own 311 in its failure notes, and SF keeps sf311.org (design ruling 3 on #169)', async () => {
  const result = normalized(source('app/result.tsx'));
  assert.match(result, /<AddToMap [^>]*filingName=\{plan\?\.name\}/, 'Result passes the filing name, undefined for SF');
  const texts = await import('../src/a11yText.ts');
  assert.match(texts.mapRejectedText(), /file it on sf311\.org\.$/);
  assert.match(texts.mapSaveFailedText(), /file it on sf311\.org\.$/);
  for (const text of [texts.mapRejectedText('MyLA311'), texts.mapSaveFailedText('MyLA311')]) {
    assert.match(text, /file it with MyLA311\.$/);
    assert.doesNotMatch(text, /sf311/i);
  }
  const code = normalized(source('components/AddToMap.tsx'));
  assert.match(code, /function outcomeText\(outcome: 'saved' \| SaveProblem, filingName\?: string, wait: string = waitWords\(null\)\) \{/);
  assert.equal(code.split('outcomeText(state, filingName, run?.wait)').length - 1, 2, 'the spoken and the shown note both name the city and the wait');
  assert.doesNotMatch(code, /outcomeText\(state\)/);
  const js = addToMapEffect('[state, waiting]');
  const clock = fakeClock();
  const said = [];
  new Function(
    'state', 'waiting', 'restored', 'remounted', 'button', 'note', 'timer', 'setTimeout', 'clearTimeout', 'moveFocus',
    'announce', 'say', 'outcomeText', 'onHeard', 'FOCUS_DELAY_MS', 'SPEECH_AFTER_FOCUS_MS', 'filingName', 'run', 'offersRetry', `${js}; return effect;`,
  )(
    'busy', false, { current: false }, { current: false }, { current: 'B' }, { current: 'N' }, { current: null }, clock.setTimeout, clock.clearTimeout,
    () => {}, () => {}, (text) => said.push(text), (outcome, name, wait) => `${outcome}:${name}:${wait}`, () => {}, 250, 500, 'MyLA311', { wait: '2 hours' }, offersRetry,
  )();
  assert.deepEqual(said, ['busy:MyLA311:2 hours'], 'the effect speaks the outcome with the filing name and the wait the server gave');
});

test('from the 1.3 text scale up, the place chip moves below the photo and shows the whole place, with no line cap (1.4.4, 1.4.10)', async () => {
  const hero = normalized(declaration(source('components/ResultParts.tsx'), 'PhotoHero'));
  assert.match(hero, /const \{ fontScale \} = useWindowDimensions\(\); const below = textScale\(fontScale\) >= STACK_SCALE;/);
  assert.match(hero, /<Text style=\{styles\.heroChipText\} numberOfLines=\{below \? undefined : 2\}>/, 'two lines over the photo, no cap below it');
  const photo = hero.indexOf('<View style={styles.hero}>');
  const image = hero.indexOf('<Image ', photo);
  const over = hero.indexOf('{chip && !below ? <View style={styles.heroChipRow}>{chip}</View> : null}');
  const close = hero.indexOf('</View>', over);
  const under = hero.indexOf('{chip && below ? <View style={styles.heroChipBelow}>{chip}</View> : null}');
  assert.ok(photo >= 0 && image > photo && over > image, 'at default sizes the chip sits on the photo');
  assert.ok(under > close, 'from 1.3 up the chip follows the photo, outside its clipped 176 pt box');
  const styles = source('components/ResultParts.tsx');
  assert.doesNotMatch(styleEntry(styles.slice(styles.indexOf('StyleSheet.create')), 'heroChipBelow'), /position/);
  const { STACK_SCALE: stack, textScale: scale } = await import('../src/textScale.ts');
  assert.equal(stack, 1.3);
  for (const [fontScale, below] of [[1, false], [1.29, false], [1.3, true], [2, true], [3.1, true]]) {
    assert.equal(scale(fontScale) >= stack, below, `font scale ${fontScale}`);
  }
});

test('SF\'s route card keeps its agency code (DPW, MTA, PUC or OTH) as text with no agency colour, so the card wears one colour code (ruling 6 on #169, row 13)', () => {
  const card = normalized(declaration(source('components/ResultParts.tsx'), 'RoutedCard'));
  assert.match(card, /agency\?: string;/);
  assert.match(card, /const authority = agency \? authorityOf\(agency\) : null;/);
  assert.ok(
    card.includes('{right ? ( <Badge label={right} tone={right === \'Your pick\' ? \'accent\' : \'neutral\'} /> ) : authority ? ( <Text style={styles.codeText}>{authority.code}</Text> ) : null}'),
    'the head shows the agency code as text, with no agency colour dot beside the group glyph',
  );
  assert.ok(card.indexOf('{authority.code}') < card.indexOf('<GroupTile group={group} />'), 'the code sits in the head, above the group glyph');
  const result = normalized(source('app/result.tsx'));
  const sf = result.slice(result.indexOf(') : chosen.agency ? ( <RoutedCard'), result.indexOf('/>', result.indexOf(') : chosen.agency ? ( <RoutedCard')));
  assert.match(sf, /\bagency=\{chosen\.agency\}/, 'SF\'s card names its agency, so it shows the code');
  const city = result.slice(result.indexOf('{plan ? ( <RoutedCard'), result.indexOf('/>', result.indexOf('{plan ? ( <RoutedCard')));
  assert.doesNotMatch(city, /\bagency=/, 'another city has no SF agency code');
  assert.doesNotMatch(card, /<Dot\b|colors\[/, 'nothing on the route head is coloured by agency');
  const categories = normalized(source('categories.ts'));
  assert.match(categories, /export type Authority = \{ key: string; code: string; name: string \};/, 'an agency keeps its code and name, and no colour');
  for (const code of ["code: 'DPW'", "code: 'MTA'", "code: 'PUC'", "code: 'OTH'"]) {
    assert.ok(categories.includes(code), `${code} is the route card's agency code`);
  }
  assert.doesNotMatch(normalized(source('app/(tabs)/map.tsx')), /mark\.code|AUTHORITIES|authorityOf/, 'the map legend no longer shows the agency codes');
});

function fakeMotionInfo() {
  const listeners = new Set();
  let answer;
  const info = {
    listeners,
    reads: 0,
    isReduceMotionEnabled: () => {
      info.reads += 1;
      return new Promise((resolve) => {
        answer = resolve;
      });
    },
    addEventListener: (name, listener) => {
      assert.equal(name, 'reduceMotionChanged');
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
    answer: async (enabled) => {
      answer(enabled);
      await new Promise((resolve) => setImmediate(resolve));
    },
    flip: (enabled) => listeners.forEach((listener) => listener(enabled)),
  };
  return info;
}

function mountReduceMotion(info) {
  const text = functionText('reduceMotion.ts', ['useReduceMotion']).replace(/^export /, '');
  let state = null;
  let effect = null;
  let cleanup = null;
  const useState = (initial) => {
    state ??= { value: initial };
    return [state.value, (next) => {
      state.value = next;
    }];
  };
  const useEffect = (run, deps) => {
    assert.deepEqual(deps, [], 'the hook subscribes once, on mount');
    effect ??= run;
  };
  const { useReduceMotion } = build(text, ['useReduceMotion'], { useState, useEffect, AccessibilityInfo: info });
  const first = useReduceMotion();
  return {
    first,
    mount: () => {
      cleanup = effect();
    },
    value: () => useReduceMotion(),
    unmount: () => cleanup(),
  };
}

test('useReduceMotion starts off, reads the setting once, follows reduceMotionChanged, and drops its listener on unmount', async () => {
  const info = fakeMotionInfo();
  const hook = mountReduceMotion(info);
  assert.equal(hook.first, false, 'motion stays on until the setting is read');
  hook.mount();
  assert.equal(info.reads, 1);
  assert.equal(info.listeners.size, 1);
  await info.answer(true);
  assert.equal(hook.value(), true, 'Reduce Motion was on at launch');
  info.flip(false);
  assert.equal(hook.value(), false, 'turned off in Settings');
  info.flip(true);
  assert.equal(hook.value(), true, 'turned on again');
  hook.unmount();
  assert.equal(info.listeners.size, 0, 'the listener is removed on unmount');
  info.flip(false);
  assert.equal(hook.value(), true, 'a change after unmount reaches nothing');
  assert.equal(info.reads, 1, 'the setting is read once');
});

test('useReduceMotion keeps a change heard before the first read lands, and sets nothing once unmounted', async () => {
  const early = fakeMotionInfo();
  const hook = mountReduceMotion(early);
  hook.mount();
  early.flip(true);
  await early.answer(false);
  assert.equal(hook.value(), true, 'the stale first read does not undo the newer change');
  hook.unmount();
  const late = fakeMotionInfo();
  const gone = mountReduceMotion(late);
  gone.mount();
  gone.unmount();
  await late.answer(true);
  assert.equal(gone.value(), false, 'a read that lands after unmount is dropped');
  assert.equal(late.listeners.size, 0);
  assert.match(normalized(source('reduceMotion.ts')), /import \{ AccessibilityInfo \} from 'react-native';/);
});

test('Reduce Motion reaches all three motions: the ring zoom, the 911 scroll and the Result push', () => {
  const map = normalized(source('app/(tabs)/map.tsx'));
  assert.match(map, /import \{ useReduceMotion \} from '\.\.\/\.\.\/reduceMotion';/);
  assert.match(map.slice(map.indexOf('function LiveMap()')), /const reduceMotion = useReduceMotion\(\);/);
  const zooms = (reduceMotion) => {
    const calls = [];
    const { zoomInto } = build(functionText('app/(tabs)/map.tsx', ['zoomInto']), ['zoomInto'], {
      reduceMotion,
      validRegion,
      SAN_FRANCISCO: { latitude: 37.7599, longitude: -122.4348, latitudeDelta: 0.13, longitudeDelta: 0.1 },
      map: { current: { animateToRegion: (to, duration) => calls.push([to, duration]) } },
      region: { latitude: 37.77, longitude: -122.43, latitudeDelta: 0.12, longitudeDelta: 0.09 },
      focusBack() {},
      zoomedText: (places) => `Zoomed in on ${places} places.`,
    });
    zoomInto({ id: 'area-1', lat: 37.781, lng: -122.421, reports: 4, places: 2 });
    return calls;
  };
  assert.deepEqual(zooms(false).map(([, duration]) => duration), [350]);
  assert.deepEqual(zooms(true).map(([, duration]) => duration), [0], 'with Reduce Motion the ring tap jumps');
  assert.deepEqual(zooms(true)[0][0], zooms(false)[0][0], 'to the same region');
  const result = normalized(source('app/result.tsx'));
  assert.match(result, /import \{ useReduceMotion \} from '\.\.\/reduceMotion';/);
  assert.match(result.slice(result.indexOf('function Result(')), /const reduceMotion = useReduceMotion\(\);/);
  for (const [reduceMotion, expected] of [[false, true], [true, false]]) {
    const scrolls = [];
    const animated = [];
    const deps = revealDeps(true, 600, scrolls, reduceMotion, animated);
    const { revealEmergency } = build(functionText('app/result.tsx', ['revealEmergency']), ['revealEmergency'], deps);
    revealEmergency('layout');
    assert.deepEqual([scrolls, animated], [[600], [expected]], `Reduce Motion ${reduceMotion}`);
  }
  const layout = normalized(source('app/_layout.tsx'));
  assert.match(layout, /import \{ useReduceMotion \} from '\.\.\/reduceMotion';/);
  const pushes = (reduceMotion) => {
    const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }) };
    const Stack = (props) => props;
    Stack.Screen = (props) => props;
    const text = functionText('app/_layout.tsx', ['Screens']);
    const js = ts.transpile(`${text}\nreturn Screens;`, { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React });
    const Screens = new Function('React', 'Stack', 'useSafeAreaInsets', 'useTheme', 'useReduceMotion', js)(
      React,
      Stack,
      () => ({ left: 0, right: 0 }),
      () => ({ colors: { background: '#fff' } }),
      () => reduceMotion,
    );
    return Object.fromEntries(Screens().children.map((screen) => [screen.props.name, screen.props.options]));
  };
  assert.deepEqual(pushes(false).result, { animation: 'default' });
  assert.deepEqual(pushes(true).result, { animation: 'fade' }, 'with Reduce Motion the Result screen fades in instead of sliding');
  assert.deepEqual(pushes(true)['(tabs)'], { animation: 'fade' });
  assert.equal(pushes(true).welcome({ route: {} }).animation, 'fade');
});

const MAP_MOVES = ['animateToRegion', 'animateCamera', 'animateToCoordinate', 'fitToCoordinates', 'fitToElements', 'fitToSuppliedMarkers'];
const SCROLLS = ['scrollTo', 'scrollToEnd', 'scrollToIndex', 'scrollToOffset', 'scrollToLocation'];
const STILL = ["'none'", "'fade'", '"none"', '"fade"'];
const STILL_VALUES = ['none', 'fade'];

function motionProblems(path, text) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const said = (node) => node.getText(file).replace(/\s+/g, ' ');
  const switched = (node) => /\breduceMotion\b/.test(node.getText(file));
  const reduced = (node) => {
    try {
      return { value: new Function('reduceMotion', `return (${node.getText(file)});`)(true) };
    } catch {
      return null;
    }
  };
  const stillWhenReduced = (node, still) => {
    const seen = switched(node) ? reduced(node) : null;
    return seen !== null && still(seen.value);
  };
  const inside = (outer, inner) => !!outer && inner.pos >= outer.pos && inner.end <= outer.end;
  const branch = (at, node) => {
    if (ts.isIfStatement(at)) {
      return inside(at.thenStatement, node) ? [at.expression, true] : inside(at.elseStatement, node) ? [at.expression, false] : null;
    }
    if (ts.isConditionalExpression(at)) {
      return inside(at.whenTrue, node) ? [at.condition, true] : inside(at.whenFalse, node) ? [at.condition, false] : null;
    }
    if (ts.isBinaryExpression(at) && inside(at.right, node)) {
      const operator = at.operatorToken.kind;
      return operator === ts.SyntaxKind.AmpersandAmpersandToken ? [at.left, true] : operator === ts.SyntaxKind.BarBarToken ? [at.left, false] : null;
    }
    return null;
  };
  const guarded = (node) => {
    for (let at = node.parent; at && !ts.isSourceFile(at) && !ts.isFunctionLike(at); at = at.parent) {
      const found = branch(at, node);
      if (found && switched(found[0])) {
        const [test, runsWhenTrue] = found;
        const seen = reduced(test);
        return seen !== null && Boolean(seen.value) !== runsWhenTrue;
      }
    }
    return false;
  };
  const problems = [];
  const found = { moves: 0, scrolls: 0, animations: 0 };
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const name = node.expression.name.text;
      const owner = node.expression.expression.getText(file);
      if (MAP_MOVES.includes(name)) {
        found.moves += 1;
        const duration = node.arguments[1];
        if (name !== 'animateToRegion') {
          problems.push(`${path}: ${name} needs a Reduce Motion check before it is used: ${said(node)}`);
        } else if (!duration || !(duration.getText(file) === '0' || stillWhenReduced(duration, (value) => value === 0))) {
          problems.push(`${path}: animateToRegion passes a fixed duration: ${said(node)}`);
        }
      }
      if (SCROLLS.includes(name)) {
        found.scrolls += 1;
        const options = node.arguments[0];
        const animated = options && ts.isObjectLiteralExpression(options) ? options.properties.find((property) => property.name?.getText(file) === 'animated') : null;
        if (!animated || !ts.isPropertyAssignment(animated)) {
          problems.push(`${path}: ${name} animates by default, so it must say animated: ${said(node)}`);
        } else if (!(animated.initializer.getText(file) === 'false' || stillWhenReduced(animated.initializer, (value) => value === false))) {
          problems.push(`${path}: ${name} animates without the switch: ${said(node)}`);
        }
      }
      if ((owner === 'Animated' || owner === 'LayoutAnimation') && !guarded(node)) {
        problems.push(`${path}: ${owner}.${name} runs without the Reduce Motion switch: ${said(node)}`);
      }
    }
    const named = (ts.isPropertyAssignment(node) || ts.isJsxAttribute(node)) && ['animation', 'animationType'].includes(node.name.getText(file));
    if (named) {
      found.animations += 1;
      const value = ts.isJsxAttribute(node) ? node.initializer : node.initializer;
      const shown = value ? (ts.isJsxExpression(value) && value.expression ? value.expression : value) : null;
      if (!shown || !(STILL.includes(shown.getText(file)) || stillWhenReduced(shown, (value) => STILL_VALUES.includes(value)))) {
        problems.push(`${path}: ${node.name.getText(file)} moves without the Reduce Motion switch: ${said(node)}`);
      }
    }
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && /^(?:Stack|Tabs)\.Screen$/.test(node.tagName.getText(file))) {
      const options = node.attributes.properties.find((attr) => ts.isJsxAttribute(attr) && attr.name.getText(file) === 'options');
      if (node.tagName.getText(file) === 'Stack.Screen' && !(options && /\banimation:/.test(options.getText(file)))) {
        problems.push(`${path}: a Stack.Screen with no animation option slides in: ${said(node)}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { problems, found };
}

test('the Reduce Motion guard catches each kind of motion, including a switch that runs the wrong way, and passes each switched or still form', () => {
  const bad = {
    'a fixed map move': "map.current?.animateToRegion(region, 350);",
    'a map move with no duration': 'map.current?.animateToRegion(region);',
    'an unchecked camera move': 'map.current?.animateCamera(camera, { duration: 0 });',
    'a scroll that animates by default': 'scroller.current?.scrollTo({ y: 10 });',
    'an animated scroll': 'list.current?.scrollToIndex({ index: 2, animated: true });',
    'a sliding Tabs scene': "const options = { headerShown: false, animation: 'shift' };",
    'a default Stack push': '<Stack.Screen name="result" />',
    'a sliding Stack push': "<Stack.Screen name=\"result\" options={{ animation: 'slide_from_right' }} />",
    'a sliding modal': '<Modal visible animationType="slide" />',
    'a timed animation': 'Animated.timing(value, { toValue: 1, useNativeDriver: true }).start();',
    'a layout animation': 'LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);',
    'a backwards map move': 'map.current?.animateToRegion(region, reduceMotion ? 350 : 0);',
    'a negated backwards map move': 'map.current?.animateToRegion(region, !reduceMotion ? 0 : 350);',
    'a backwards scroll': 'scroller.current?.scrollTo({ y: 10, animated: reduceMotion });',
    'a doubly negated scroll': 'scroller.current?.scrollTo({ y: 10, animated: !!reduceMotion });',
    'a backwards push': "<Stack.Screen name=\"result\" options={{ animation: reduceMotion ? 'default' : 'fade' }} />",
    'a backwards modal': "<Modal visible animationType={reduceMotion ? 'slide' : 'none'} />",
    'a backwards animation': 'if (reduceMotion) { Animated.timing(value, { toValue: 1, useNativeDriver: true }).start(); }',
    'an animation in the else of the still branch': 'if (!reduceMotion) { jump(); } else { Animated.timing(value, { toValue: 1, useNativeDriver: true }).start(); }',
    'a backwards layout animation': 'reduceMotion && LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);',
    'a backwards or-guard': '!reduceMotion || LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);',
    'a check the guard cannot read': 'map.current?.animateToRegion(region, reduceMotion && other ? 0 : 350);',
    'a scroll switch the guard cannot read': 'scroller.current?.scrollTo({ y: 10, animated: reduceMotion && other });',
    'a guard the check cannot read': 'if (!(reduceMotion && other)) { Animated.timing(value, { toValue: 1, useNativeDriver: true }).start(); }',
  };
  for (const [name, text] of Object.entries(bad)) {
    assert.ok(motionProblems('bad.tsx', text).problems.length > 0, name);
  }
  const good = {
    'a switched map move': 'map.current?.animateToRegion(region, reduceMotion ? 0 : 350);',
    'a jump': 'map.current?.animateToRegion(region, 0);',
    'a switched scroll': 'scroller.current?.scrollTo({ y: 10, animated: !reduceMotion });',
    'a still scroll': 'list.current?.scrollToEnd({ animated: false });',
    'a fading Tabs scene': "const options = { animation: 'fade' };",
    'a switched push': "<Stack.Screen name=\"result\" options={{ animation: reduceMotion ? 'fade' : 'default' }} />",
    'a still modal': '<Modal visible animationType="none" />',
    'a switched modal': "<Modal visible animationType={reduceMotion ? 'none' : 'slide'} />",
    'a guarded animation': 'if (!reduceMotion) { Animated.timing(value, { toValue: 1, useNativeDriver: true }).start(); }',
    'a guarded layout animation': '!reduceMotion && LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);',
    'a negated switched map move': 'map.current?.animateToRegion(region, !reduceMotion ? 350 : 0);',
    'an animation in the else of the reduced branch': 'if (reduceMotion) { jump(); } else { Animated.timing(value, { toValue: 1, useNativeDriver: true }).start(); }',
    'an or-guarded animation': 'reduceMotion || Animated.timing(value, { toValue: 1, useNativeDriver: true }).start();',
    'a fading switched push': "<Stack.Screen name=\"result\" options={{ animation: !reduceMotion ? 'default' : 'none' }} />",
  };
  for (const [name, text] of Object.entries(good)) {
    assert.deepEqual(motionProblems('good.tsx', text).problems, [], name);
  }
});

test('source guard: no map move, scroll, scene change or animation in the app moves without the Reduce Motion switch', () => {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(join(SRC, dir), { withFileTypes: true })) {
      const path = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(path);
      } else if (/\.tsx?$/.test(entry.name)) {
        files.push(path);
      }
    }
  };
  walk('');
  const total = { moves: 0, scrolls: 0, animations: 0 };
  for (const path of files) {
    const { problems, found } = motionProblems(path, source(path));
    assert.deepEqual(problems, [], path);
    for (const key of Object.keys(total)) {
      total[key] += found[key];
    }
  }
  assert.deepEqual(total, { moves: 3, scrolls: 3, animations: 5 }, 'three map moves (the ring zoom, the list jump and the opening frame, which always has duration 0), three scrolls (the 911 card, and the place card going back to its top when it opens and when its header starts to scroll, which never animate) and five Stack animations are checked');
});
