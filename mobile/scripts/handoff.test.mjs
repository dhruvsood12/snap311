import assert from 'node:assert/strict';
import test from 'node:test';
import { handOff, handedOff } from '../src/handoff.ts';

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

test('only the 8 newest hand-offs are kept', () => {
  const tokens = Array.from({ length: 9 }, (_, i) => handOff(request({ note: `n${i}` })));
  assert.equal(handedOff(tokens[0]), undefined);
  for (let i = 1; i < 9; i += 1) {
    assert.equal(handedOff(tokens[i]).note, `n${i}`);
  }
});
