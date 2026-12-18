import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('every mobile test file is in the npm test script or imported by a file that is', () => {
  const dir = join(ROOT, 'mobile', 'scripts');
  const listed = JSON.parse(readFileSync(join(ROOT, 'mobile', 'package.json'), 'utf8')).scripts.test;
  const files = readdirSync(dir).filter((file) => file.endsWith('.test.mjs'));
  const reached = new Set([...listed.matchAll(/scripts\/([\w.-]+\.test\.mjs)/g)].map((m) => m[1]));
  const queue = [...reached];
  while (queue.length) {
    const code = readFileSync(join(dir, queue.pop()), 'utf8');
    for (const m of code.matchAll(/(?:import\(\s*|from\s+)['"]\.\/([\w.-]+\.test\.mjs)['"]/g)) {
      if (!reached.has(m[1])) {
        reached.add(m[1]);
        queue.push(m[1]);
      }
    }
  }
  assert.deepEqual(files.filter((file) => !reached.has(file)).sort(), []);
});
