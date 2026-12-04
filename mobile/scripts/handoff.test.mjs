import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { handOff, handedOff } from '../src/handoff.ts';
import { MAP_TEXT_LIMIT, clipForMap } from '../src/mapText.ts';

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

test('clipForMap keeps text within the live map limit and never splits a character', () => {
  assert.equal(MAP_TEXT_LIMIT, 200, 'the live map (convex/functions/reports.ts save) accepts 200 characters for title_en and address');
  assert.equal(clipForMap('a'.repeat(300)), 'a'.repeat(200));
  assert.equal(clipForMap('Market St & Van Ness'), 'Market St & Van Ness');
  assert.equal(clipForMap(''), '');
  assert.equal(clipForMap(`${'a'.repeat(199)}\u{1F4CD} rear`), 'a'.repeat(199));
  assert.equal(clipForMap(`${'a'.repeat(198)}\u{1F4CD}x`), `${'a'.repeat(198)}\u{1F4CD}`);
  for (let n = 190; n <= 210; n += 1) {
    const clipped = clipForMap(`${'a'.repeat(n)}${'\u{1F4CD}'.repeat(8)}`);
    assert.ok(clipped.length <= MAP_TEXT_LIMIT, `${n}: ${clipped.length}`);
    assert.ok(clipped.isWellFormed(), `${n}: ends in a lone surrogate`);
  }
});

test('the live map draft sends title_en and address through clipForMap', () => {
  const file = ts.createSourceFile('result.tsx', source('result.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const draft = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'mapDraft');
  assert.ok(draft, 'no mapDraft');
  const returned = draft.body.statements.find(ts.isReturnStatement)?.expression;
  assert.ok(returned && ts.isObjectLiteralExpression(returned), 'mapDraft returns no object literal');
  const clipped = (node) => ts.isCallExpression(node) && node.expression.getText(file) === 'clipForMap';
  for (const field of ['title_en', 'address']) {
    const props = returned.properties.filter((prop) => prop.name?.getText(file) === field);
    assert.equal(props.length, 1, `mapDraft sets ${field} once`);
    const value = props[0].initializer;
    const ok =
      clipped(value) ||
      (ts.isConditionalExpression(value) && clipped(value.whenTrue) && value.whenFalse.kind === ts.SyntaxKind.NullKeyword);
    assert.ok(ok, `mapDraft sends ${field} without clipForMap: ${value.getText(file)}`);
    const spreads = returned.properties.filter((prop) => ts.isSpreadAssignment(prop) && prop.getText(file).includes(field));
    assert.deepEqual(spreads, [], `a spread may override ${field}`);
  }
});
