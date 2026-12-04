import assert from 'node:assert/strict';
import test from 'node:test';
import { inSanFrancisco, placeFix } from '../src/place.ts';

const fix = (lat, lng) => ({ lat, lng, accuracy: 5, address: null, source: 'gps' });

test('points inside San Francisco are in the city', () => {
  for (const [lat, lng] of [
    [37.7614, -122.4313],
    [37.8024, -122.4058],
    [37.7128, -122.4041],
    [37.7599, -122.5107],
    [37.8235, -122.3707],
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
