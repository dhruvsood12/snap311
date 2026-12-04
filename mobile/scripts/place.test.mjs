import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { inSanFrancisco, outsideNote, placeFix } from '../src/place.ts';

const CAPTURE = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app', '(tabs)', 'index.tsx');

const fix = (lat, lng) => ({ lat, lng, accuracy: 5, address: null, source: 'gps' });

test('points inside San Francisco are in the city', () => {
  for (const [lat, lng] of [
    [37.7614, -122.4313],
    [37.8024, -122.4058],
    [37.7128, -122.4041],
    [37.7599, -122.5107],
    [37.8235, -122.3707],
    [37.8106, -122.4771],
    [37.8267, -122.423],
  ]) {
    assert.equal(inSanFrancisco(lat, lng), true, `${lat}, ${lng}`);
  }
});

test('points outside San Francisco are not', () => {
  for (const [lat, lng] of [
    [39.2373, -123.15],
    [37.8044, -122.2712],
    [37.6879, -122.4702],
    [37.6808, -122.3999],
    [37.8591, -122.4853],
    [37.8324, -122.481],
    [37.8157, -122.5296],
    [37.8355, -122.4775],
    [Number.NaN, -122.43],
  ]) {
    assert.equal(inSanFrancisco(lat, lng), false, `${lat}, ${lng}`);
  }
});

test('a GPS or photo fix outside the city is flagged, not ready', () => {
  const mendocino = fix(39.2373, -123.15);
  assert.deepEqual(placeFix(mendocino), { kind: 'outside', fix: mendocino });
  const castro = fix(37.7614, -122.4313);
  assert.deepEqual(placeFix(castro), { kind: 'ready', fix: castro });
});

test('the note says where the fix came from and what to do', () => {
  assert.match(outsideNote('gps'), /^Your phone is outside San Francisco\./);
  assert.match(outsideNote('photo'), /^The photo was taken outside San Francisco\./);
  for (const source of ['gps', 'photo']) {
    assert.match(outsideNote(source), /enter a San Francisco address\.$/);
  }
});

test('the capture screen checks every GPS and photo fix against the city', () => {
  const source = readFileSync(CAPTURE, 'utf8');
  const locate = source.slice(source.indexOf('async function locate('), source.indexOf('async function takePhoto('));
  assert.ok(locate.length > 0);
  assert.match(locate, /placeFix\(/);
  assert.doesNotMatch(locate, /kind: 'ready'/);
});

test('an outside location never counts as located', () => {
  const source = readFileSync(CAPTURE, 'utf8');
  const located = source.match(/const located = ([^;]*);/);
  assert.ok(located);
  assert.doesNotMatch(located[1], /outside/);
});
