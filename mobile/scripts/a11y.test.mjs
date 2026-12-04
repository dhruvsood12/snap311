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
