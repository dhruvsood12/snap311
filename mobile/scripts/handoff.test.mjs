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

const CONVEX = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'convex', 'functions');

function mapDraftNode() {
  const file = ts.createSourceFile('result.tsx', source('result.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const draft = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'mapDraft');
  assert.ok(draft, 'no mapDraft');
  return { file, draft };
}

async function buildMapDraft({ mock = false } = {}) {
  const { file, draft } = mapDraftNode();
  const { mapJurisdiction } = await import('../src/mapSave.ts');
  const js = ts.transpile(`${draft.getText(file)}\nreturn mapDraft;`, { target: ts.ScriptTarget.ES2022 });
  const categoryInfo = (label) => (label === 'pavement_defect' ? { display_name: 'Pothole or street pavement damage' } : null);
  return new Function('categoryInfo', 'usingMock', 'mapJurisdiction', js)(categoryInfo, mock, mapJurisdiction);
}

function convexFields(block) {
  const schema = readFileSync(join(CONVEX, 'schema.ts'), 'utf8');
  const start = schema.indexOf(`const ${block} = {`);
  assert.ok(start >= 0, `convex/functions/schema.ts has no ${block}`);
  const body = schema.slice(start, schema.indexOf('\n};', start));
  return [...body.matchAll(/^ {2}(\w+): (v\.optional\()?/gm)].map(([, name, optional]) => ({ name, optional: !!optional }));
}

const CLASSIFICATION = {
  model_version: 'convnext-v3',
  top_k: [{ label: 'pavement_defect', display_name: 'Pothole', agency: 'PW - Street and Sewer Repair', prob: 0.97 }],
  abstain: false,
  abstain_threshold: 0.78,
  latency_ms: 120,
  used_location: true,
};

function writtenReport(overrides = {}) {
  return {
    category: 'pavement_defect',
    agrees_with_classifier: true,
    agency: 'PW - Street and Sewer Repair',
    title: 'Bache grande',
    description: 'Hay un bache.',
    title_en: 'Large pothole at 3601 Lyon St',
    description_en: 'Deep pothole in front of 3601 Lyon St.',
    next_steps: 'Copy it into sf311.org.',
    emergency: false,
    language: 'es',
    claude_model: 'claude-opus-5-5',
    ...overrides,
  };
}

test('the live map draft sends no address and no title, since the public map keeps neither (#160)', () => {
  const { file, draft } = mapDraftNode();
  const returned = draft.body.statements.find(ts.isReturnStatement)?.expression;
  assert.ok(returned && ts.isObjectLiteralExpression(returned), 'mapDraft returns no object literal');
  for (const field of ['title_en', 'address']) {
    const props = returned.properties.filter((prop) => prop.name?.getText(file) === field);
    assert.deepEqual(props.map((prop) => prop.getText(file)), [], `mapDraft must not send ${field}`);
    const spreads = returned.properties.filter((prop) => ts.isSpreadAssignment(prop) && prop.getText(file).includes(field));
    assert.deepEqual(spreads.map((prop) => prop.getText(file)), [], `a spread must not add ${field}`);
  }
  assert.doesNotMatch(draft.getText(file), /\baddress\b|title_en|clipForMap/, 'mapDraft takes no address and clips no title');
  assert.doesNotMatch(source('result.tsx'), /import \{[^}]*\bclipForMap\b[^}]*\} from '\.\.\/mapText';/);
  const type = readFileSync(join(APP, '..', 'live.ts'), 'utf8');
  const newReport = type.slice(type.indexOf('export type NewReport = {'), type.indexOf('};', type.indexOf('export type NewReport = {')));
  assert.doesNotMatch(newReport, /\baddress\b|title_en/, 'the save payload type has no address or title_en');
});

test('the save payload carries only fields the Convex save accepts, every required one, and no legacy field', async () => {
  const common = convexFields('commonFields');
  const legacy = convexFields('legacyFields');
  assert.deepEqual(legacy.map((field) => field.name).sort(), ['address', 'title_en'], 'the legacy fields #160 stopped storing');
  const known = new Set(common.map((field) => field.name));
  const required = common.filter((field) => !field.optional).map((field) => field.name);
  const mapDraft = await buildMapDraft();
  const at = { lat: 37.78588, lng: -122.42106 };
  const context = {
    label: 'pavement_defect',
    address: '3601 LYON ST',
    nearby_open: [{ service_request_id: '1', distance_m: 38, requested_at: '2026-10-22T09:14:00', days_open: 2.4, status: 'Open', address: '3599 LYON ST' }],
    nearby_checked: true,
    fix_time: null,
    data_as_of: '2026-10-24T01:01:00',
    jurisdiction: { id: 'sf', kind: 'adapter_city', name: 'San Francisco', county: 'San Francisco', near_boundary: false },
  };
  const payloads = [
    mapDraft(writtenReport(), CLASSIFICATION, 'pavement_defect', at, 'gps', null),
    mapDraft(writtenReport(), CLASSIFICATION, 'pavement_defect', at, 'photo', context),
    mapDraft(writtenReport({ jurisdiction: { ...context.jurisdiction, id: 'la', name: 'Los Angeles' } }), CLASSIFICATION, 'pavement_defect', at, 'typed', null),
  ];
  for (const payload of payloads) {
    const keys = Object.keys(payload);
    assert.deepEqual(keys.filter((key) => !known.has(key)), [], `the save rejects unknown fields: ${keys}`);
    assert.deepEqual(required.filter((key) => !keys.includes(key)), [], `a required field is missing: ${keys}`);
    assert.ok(!('address' in payload) && !('title_en' in payload));
    assert.ok(!JSON.stringify(payload).includes('3601'), 'no street address reaches the map, from the report text or the city data');
    assert.ok(!JSON.stringify(payload).includes('Large pothole'), 'no report title reaches the map');
  }
  assert.equal(payloads[0].jurisdiction, undefined, 'no jurisdiction is sent when none is known');
  assert.equal(payloads[1].jurisdiction, 'sf');
  assert.equal(payloads[1].city_open_nearby, 1);
  assert.equal(payloads[2].jurisdiction, 'la', 'the report\'s own jurisdiction wins');
  assert.equal(payloads[0].model_version, 'convnext-v3');
  assert.equal((await buildMapDraft({ mock: true }))(writtenReport(), CLASSIFICATION, 'pavement_defect', at, 'gps', null).model_version, 'mock');
});

test('the save sends a jurisdiction only when the Convex save knows it, so a new pack id cannot make the map refuse a report', async () => {
  const { MAP_JURISDICTIONS, mapJurisdiction } = await import('../src/mapSave.ts');
  const server = readFileSync(join(CONVEX, 'reports.ts'), 'utf8');
  const listed = server.match(/export const JURISDICTIONS = new Set\(\[([^\]]*)\]\);/);
  assert.ok(listed, 'convex/functions/reports.ts lists its JURISDICTIONS');
  const ids = [...listed[1].matchAll(/'([a-z_]+)'/g)].map(([, id]) => id);
  assert.deepEqual([...MAP_JURISDICTIONS].sort(), ids.sort());
  for (const id of ids) {
    assert.equal(mapJurisdiction(id), id);
  }
  for (const id of ['caltrans', 'SF', '', null, undefined]) {
    assert.equal(mapJurisdiction(id), null, String(id));
  }
});
