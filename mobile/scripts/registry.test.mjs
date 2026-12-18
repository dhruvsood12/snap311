import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const TEST_FILE = /\.tests?\.(?:mjs|js|ts|cjs|mts)$/;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('every mobile test file is in the npm test script or imported by a file that is', () => {
  const dir = join(ROOT, 'mobile', 'scripts');
  const listed = JSON.parse(readFileSync(join(ROOT, 'mobile', 'package.json'), 'utf8')).scripts.test;
  const files = readdirSync(dir).filter((file) => TEST_FILE.test(file));
  const reached = new Set([...listed.matchAll(/scripts\/([\w.-]+\.tests?\.(?:mjs|js|ts|cjs|mts))/g)].map((m) => m[1]));
  const queue = [...reached];
  while (queue.length) {
    const code = readFileSync(join(dir, queue.pop()), 'utf8');
    for (const m of code.matchAll(/(?:import\(\s*|from\s+)['"]\.\/([\w.-]+\.tests?\.(?:mjs|js|ts|cjs|mts))['"]/g)) {
      if (!reached.has(m[1])) {
        reached.add(m[1]);
        queue.push(m[1]);
      }
    }
  }
  assert.deepEqual(files.filter((file) => !reached.has(file)).sort(), []);
});

test('the test-file pattern catches every common orphan name', () => {
  for (const name of ['a.test.mjs', 'a.tests.mjs', 'a.test.js', 'a.test.ts', 'a.test.cjs']) {
    assert.ok(TEST_FILE.test(name), name);
  }
  for (const name of ['a.mjs', 'fixtures', 'a.test.json']) {
    assert.ok(!TEST_FILE.test(name), name);
  }
});
