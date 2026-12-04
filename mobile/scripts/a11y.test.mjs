import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');

function openingTagBefore(code, marker) {
  const at = code.indexOf(marker);
  assert.notEqual(at, -1, `missing ${marker}`);
  const start = code.lastIndexOf('<Text', at);
  assert.notEqual(start, -1, `no Text before ${marker}`);
  return code.slice(start, at);
}

function assertHeader(path, marker) {
  const tag = openingTagBefore(source(path), marker);
  assert.match(tag, /accessibilityRole\s*=\s*["']header["']/, `${path}: ${marker}`);
}

test('SectionHead title is a heading', () => {
  assertHeader('components/ui.tsx', '{left}</Text>');
});

test('FaultCard title is a heading', () => {
  assertHeader('components/ResultParts.tsx', '{title}</Text>');
});

test('EmptyState title is a heading', () => {
  assertHeader('components/EmptyState.tsx', '{title}</Text>');
});

test('result screen section titles are headings', () => {
  assertHeader('app/result.tsx', '{report.title}</Text>');
  assertHeader('app/result.tsx', 'Identifying…</Text>');
  assertHeader('app/result.tsx', 'What is this?</Text>');
});

test('map summary title is a heading', () => {
  assertHeader('app/(tabs)/map.tsx', 'San Francisco</Text>');
});
