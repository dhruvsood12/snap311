import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { GROUP_TONES, TOKENS } from '../src/tokens.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const NAMES = 'Streets|Traffic|Water|Cleanliness|Other';
const READS = [
  new RegExp(`\\b(?:colors|TOKENS\\.\\w+|theme)\\.group(?:${NAMES})\\b`),
  /\bcolors\.onGroup\b/,
  /\bcolors\[[^\]]*tone[^\]]*\]/i,
  /\.tone\b/,
  /\bGROUP_TONES\b/,
  new RegExp(`\\{[^}]*\\bgroup(?:${NAMES})\\b[^}]*\\}\\s*=`),
  /\bonGroup\b\s*[,}]/,
];
const reads = (code) => READS.filter((pattern) => pattern.test(code)).length > 0;
const TILE = ['export function GroupTile(', 'export function RoutedCard('];
const PIN = join('components', 'PinDot.tsx');
const RESULT_PARTS = join('components', 'ResultParts.tsx');
const TOKENS_FILE = 'tokens.ts';

function withoutTile(code) {
  const start = code.indexOf(TILE[0]);
  const end = code.indexOf(TILE[1]);
  assert.ok(start >= 0 && end > start, 'GroupTile moved: update this guard with it');
  return code.slice(0, start) + code.slice(end);
}

test('the group tone scan catches the ways a component can read a tone', () => {
  for (const code of [
    'backgroundColor: colors.groupWater',
    'color={colors.onGroup}',
    'backgroundColor: colors[mark.tone]',
    'const tone = mark.tone;',
    'GROUP_TONES.map(f)',
    'const { groupStreets } = colors;',
    'TOKENS.dark.groupOther',
  ]) {
    assert.ok(reads(code), code);
  }
  for (const code of ["tone: 'groupStreets'", "name: 'groupWater'", 'colors.accent', 'colors.text']) {
    assert.ok(!reads(code), code);
  }
});

test('only PinDot and GroupTile read the group tone tokens, so colour never carries a group without its glyph and name (row 3)', () => {
  const files = readdirSync(SRC, { recursive: true }).filter((name) => /\.(?:ts|tsx)$/.test(name));
  assert.ok(files.includes(PIN) && files.includes(RESULT_PARTS), 'the scan did not find the two allowed components');
  const offenders = [];
  for (const path of files) {
    if (path === TOKENS_FILE || path === PIN) continue;
    const code = path === RESULT_PARTS ? withoutTile(source(path)) : source(path);
    if (reads(code)) offenders.push(path);
  }
  assert.deepEqual(offenders, [], 'a group tone is read outside PinDot and GroupTile: draw it through one of them so the glyph comes with the colour');
});

test('the two allowed components do read the tones, so the guard is not scanning the wrong thing', () => {
  assert.ok(reads(source(PIN)));
  const code = source(RESULT_PARTS);
  const tile = code.slice(code.indexOf(TILE[0]), code.indexOf(TILE[1]));
  assert.ok(reads(tile));
  assert.match(tile, /<Icon\b/, 'GroupTile draws the glyph with its tone');
  assert.match(source(PIN), /<Icon\b/, 'PinDot draws the glyph with its tone');
});

test('the tone tokens the guard protects exist in both schemes', () => {
  assert.equal(GROUP_TONES.length, 5);
  for (const scheme of ['dark', 'light']) {
    for (const tone of GROUP_TONES) assert.match(TOKENS[scheme][tone], /^#[0-9A-F]{6}$/);
  }
});
