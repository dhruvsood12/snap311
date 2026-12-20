import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const EXT = '(?:mjs|js|ts|cjs|mts|cts|jsx|tsx)';
const TEST_FILE = new RegExp(`\\.(?:tests?|spec)\\.${EXT}$`);
const LISTED = new RegExp(`scripts/([\\w./-]+\\.(?:tests?|spec)\\.${EXT})`, 'g');
const IMPORTED = new RegExp(`(?:import\\(\\s*|import\\s+|from\\s+)['"](\\.{1,2}/[\\w./-]+\\.(?:tests?|spec)\\.${EXT})['"]`, 'g');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const made = [];

function orphans(dir, listed) {
  const files = readdirSync(dir, { recursive: true })
    .map((name) => name.split('\\').join('/'))
    .filter((name) => !name.split('/').includes('node_modules') && TEST_FILE.test(name));
  const reached = new Set([...listed.matchAll(LISTED)].map((m) => m[1]));
  const queue = [...reached];
  while (queue.length) {
    const current = queue.pop();
    let code;
    try {
      code = readFileSync(join(dir, current), 'utf8');
    } catch {
      continue;
    }
    for (const m of code.matchAll(IMPORTED)) {
      const next = posix.normalize(posix.join(posix.dirname(current), m[1]));
      if (!reached.has(next)) {
        reached.add(next);
        queue.push(next);
      }
    }
  }
  return files.filter((file) => !reached.has(file)).sort();
}

test('every mobile test file, in scripts or any folder under it, is in the npm test script or imported by a file that is', () => {
  const listed = JSON.parse(readFileSync(join(ROOT, 'mobile', 'package.json'), 'utf8')).scripts.test;
  assert.deepEqual(orphans(join(ROOT, 'mobile', 'scripts'), listed), []);
});

test('the test-file pattern catches every common orphan name', () => {
  for (const name of ['a.test.mjs', 'a.tests.mjs', 'a.test.js', 'a.test.ts', 'a.test.cjs', 'a.spec.mjs', 'a.spec.ts', 'sub/a.test.mjs', 'a.test.tsx']) {
    assert.ok(TEST_FILE.test(name), name);
  }
  for (const name of ['a.mjs', 'fixtures', 'a.test.json', 'a.spec.json']) {
    assert.ok(!TEST_FILE.test(name), name);
  }
});

test('an unlisted test in a subfolder or named .spec is reported, and a listed or imported one is not', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'registry-'));
  made.push(dir);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'sub', 'deep'), { recursive: true });
  mkdirSync(join(dir, 'node_modules', 'pkg'), { recursive: true });
  for (const name of ['a.test.mjs', 'b.spec.mjs', 'sub/c.test.mjs', 'sub/d.spec.mjs', 'sub/deep/e.test.mjs', 'node_modules/pkg/x.test.mjs']) {
    writeFileSync(join(dir, name), name === 'sub/c.test.mjs' ? "import './deep/e.test.mjs';\n" : '');
  }
  const listed = 'node --test scripts/a.test.mjs scripts/sub/c.test.mjs';
  assert.deepEqual(orphans(dir, listed), ['b.spec.mjs', 'sub/d.spec.mjs']);
  assert.deepEqual(orphans(dir, `${listed} scripts/b.spec.mjs scripts/sub/d.spec.mjs`), []);
});

test('the orphan check removes the temporary folder it made', () => {
  assert.equal(made.length, 1);
  assert.deepEqual(made.filter((dir) => existsSync(dir)), [], 'no registry- folder is left in the temp directory');
});
