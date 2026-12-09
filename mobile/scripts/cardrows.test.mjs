import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ago, agoSpoken } from '../src/elapsed.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const card = () => readFileSync(join(SRC, 'components', 'ClusterCard.tsx'), 'utf8').replace(/\s+/g, ' ');

const NOW = 1_800_000_000_000;
const MIN = 60_000;

test('the short time on the card is unchanged', () => {
  assert.equal(ago(NOW - 20_000, NOW), 'just now');
  assert.equal(ago(NOW - 5 * MIN, NOW), '5 min ago');
  assert.equal(ago(NOW - 3 * 60 * MIN, NOW), '3 h ago');
  assert.equal(ago(NOW - 41 * 24 * 60 * MIN, NOW), '41 d ago');
  assert.equal(ago(NOW - 36 * 60 * MIN, NOW), '2 d ago', 'a day and a half rounds to two, as before');
  assert.equal(ago(NOW - 90 * MIN, NOW), '2 h ago');
});

test('the spoken time spells out its unit, singular and plural', () => {
  assert.equal(agoSpoken(NOW - 20_000, NOW), 'just now');
  assert.equal(agoSpoken(NOW - MIN, NOW), '1 minute ago');
  assert.equal(agoSpoken(NOW - 5 * MIN, NOW), '5 minutes ago');
  assert.equal(agoSpoken(NOW - 60 * MIN, NOW), '1 hour ago');
  assert.equal(agoSpoken(NOW - 3 * 60 * MIN, NOW), '3 hours ago');
  assert.equal(agoSpoken(NOW - 24 * 60 * MIN, NOW), '1 day ago');
  assert.equal(agoSpoken(NOW - 41 * 24 * 60 * MIN, NOW), '41 days ago');
});

test('the spoken and short times round the same way', () => {
  for (const minutes of [0, 1, 29, 30, 59, 60, 89, 90, 1439, 1440, 2159, 2160, 59_040]) {
    const short = ago(NOW - minutes * MIN, NOW);
    const spoken = agoSpoken(NOW - minutes * MIN, NOW);
    const shortNumber = short.match(/\d+/)?.[0] ?? null;
    const spokenNumber = spoken.match(/\d+/)?.[0] ?? null;
    assert.equal(spokenNumber, shortNumber, `${minutes} min: ${short} vs ${spoken}`);
  }
});

test('ClusterCard takes both times from elapsed.ts and keeps no copy of its own', () => {
  const code = card();
  assert.match(code, /import \{ ago, agoSpoken \} from '\.\.\/elapsed';/);
  assert.doesNotMatch(code, /function ago\(/);
});

test('each card row is one screen reader stop, named "label: value"', () => {
  const code = card();
  assert.match(code, /function Row\(\{ label, spoken, children \}: \{ label: string; spoken: string; children: ReactNode \}\)/);
  assert.match(code, /<View style=\{styles\.row\} accessible accessibilityLabel=\{`\$\{label\}: \$\{spoken\}`\}>/);
});

test('every row passes a spoken value, and none uses the middle dot', () => {
  const code = card();
  const rows = code.match(/<Row label="[^"]+"/g) ?? [];
  const spoken = code.match(/<Row label="[^"]+" spoken=\{[^}]+\}/g) ?? [];
  assert.equal(rows.length, 5);
  assert.equal(spoken.length, rows.length);
  for (const row of spoken) {
    assert.doesNotMatch(row, /·/, row);
  }
  for (const name of ['issueSpoken', 'locationSpoken', 'modelSpoken']) {
    const value = code.match(new RegExp(`const ${name} = ([^;]+);`))?.[1];
    assert.ok(value, `no ${name}`);
    assert.doesNotMatch(value, /·/, name);
  }
});

test('the count and time at the top are one stop with meters and the time spelled out', () => {
  const code = card();
  assert.match(code, /<View style=\{styles\.topLabels\} accessible accessibilityLabel=\{countSpoken\}>/);
  assert.match(
    code,
    /const countSpoken = cluster\.count > 1 \? `\$\{cluster\.count\} reports within 75 meters, first \$\{agoSpoken\(cluster\.first_reported_at\)\}` : `1 report, \$\{agoSpoken\(cluster\.last_reported_at\)\}`;/,
  );
});
