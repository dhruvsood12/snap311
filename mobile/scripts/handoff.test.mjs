import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { handOff, handedOff } from '../src/handoff.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app');
const source = (path) => readFileSync(join(APP, path), 'utf8');

function request(overrides = {}) {
  return {
    uri: 'file:///photo.jpg',
    key: 'asset-1',
    language: 'en',
    note: '',
    ...overrides,
  };
}

test('a note and address come back exactly as handed off', () => {
  const sent = request({
    note: 'see https://example.org/a%20b and 100% blocked, 50%25 off',
    address: '3601 Lyon St %2F rear',
    lat: 37.80314,
    lng: -122.4492,
    source: 'typed',
    accuracy: 12,
  });
  const token = handOff(sent);
  assert.deepEqual(handedOff(token), sent);
});

test('each hand-off gets its own token', () => {
  const first = handOff(request({ note: 'first' }));
  const second = handOff(request({ note: 'second' }));
  assert.notEqual(first, second);
  assert.equal(handedOff(first).note, 'first');
  assert.equal(handedOff(second).note, 'second');
});

test('an unknown or missing token gives undefined', () => {
  assert.equal(handedOff(undefined), undefined);
  assert.equal(handedOff(''), undefined);
  assert.equal(handedOff('no-such-token'), undefined);
});

function keysOf(objectLiteral) {
  return [...objectLiteral.matchAll(/(?:^|[{,])\s*['"]?(\w+)['"]?\s*[:?,}]/g)].map((m) => m[1]).sort();
}

test('capture sends the result screen only a handoff token, never note or address in the route', () => {
  const capture = source('(tabs)/index.tsx');
  const navigations = capture.match(/router\.(?:navigate|push|replace)\(\{[^]*?'\/result'[^]*?\}\s*\)/g) ?? [];
  assert.equal(navigations.length, 1, 'expected one navigation to /result');
  const params = navigations[0].match(/params:\s*(\{[^{}]*?(?:\([^()]*\))?[^{}]*\})/);
  assert.ok(params, 'expected a params object');
  assert.deepEqual(keysOf(params[1]), ['handoff']);
  assert.match(params[1], /^\{\s*handoff:\s*handOff\(\w+\)\s*,?\s*\}$/);
});

test('the result screen reads only the handoff token from the route', () => {
  const result = source('result.tsx');
  assert.match(result, /handedOff\(/);
  const reads = [...result.matchAll(/(?:const|let)\s+([^=;]+?)=\s*use(?:Local|Global)SearchParams\s*(?:<([^>]*)>)?\(/g)];
  assert.ok(reads.length >= 1, 'expected a search-params read');
  for (const [, binding, type] of reads) {
    assert.match(binding.trim(), /^\{\s*handoff\s*\}$/, `route read binds ${binding.trim()}`);
    if (type) {
      assert.deepEqual(keysOf(type), ['handoff']);
    }
  }
  assert.doesNotMatch(result, /\[\s*['"](note|address|lat|lng|accuracy|source|language|key|uri)['"]\s*\]/);
});

test('only the 8 newest hand-offs are kept', () => {
  const tokens = Array.from({ length: 9 }, (_, i) => handOff(request({ note: `n${i}` })));
  assert.equal(handedOff(tokens[0]), undefined);
  for (let i = 1; i < 9; i += 1) {
    assert.equal(handedOff(tokens[i]).note, `n${i}`);
  }
});
