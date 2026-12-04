import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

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
  assertHeader('app/result.tsx', '{report.title}</Text>');
  assertHeader('app/result.tsx', 'What is this?</Text>');
});

test('Identifying status is a polite live region, not a heading', () => {
  const tag = openingTagBefore(source('app/result.tsx'), 'Identifying…</Text>');
  assert.doesNotMatch(tag, /accessibilityRole\s*=\s*["']header["']/);
  assert.match(tag, /accessibilityLiveRegion\s*=\s*["']polite["']/);
});

test('capture screen title is a heading', () => {
  assertHeader('app/(tabs)/index.tsx', 'Photograph a street problem</Text>');
});

test('map summary title is a heading', () => {
  assertHeader('app/(tabs)/map.tsx', 'San Francisco</Text>');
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

test('the cluster card close handle is at least 48 by 48 and holds the icon', () => {
  const text = source('components/ClusterCard.tsx');
  const label = text.indexOf('accessibilityLabel="Close"');
  assert.ok(label >= 0);
  const start = text.lastIndexOf('<Pressable', label);
  const tag = pressableTag(text, start);
  const styles = text.slice(text.indexOf('StyleSheet.create'));
  atLeast(sizesOf(tag, styles, 'minHeight'), 'close handle minHeight');
  atLeast(sizesOf(tag, styles, 'minWidth'), 'close handle minWidth');
  const end = text.indexOf('</Pressable>', start);
  assert.match(text.slice(start, end), /styles\.handle\b/);
  const handleBox = styleEntry(styles, 'handleBox');
  for (const margin of numbers(handleBox, 'marginTop')) {
    assert.ok(margin >= 0, `handleBox marginTop is ${margin}, outside the sheet bounds`);
  }
  assert.deepEqual(numbers(styleEntry(styles, 'sheet'), 'paddingTop'), [0]);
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
