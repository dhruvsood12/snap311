import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { handOff, handedOff } from '../src/handoff.ts';
import { MAP_TEXT_LIMIT, clipForMap } from '../src/mapText.ts';
import { stubModule, appModule } from './appModules.mjs';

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

function valid(spec, payload) {
  const problems = [];
  for (const key of Object.keys(payload)) {
    if (!(key in spec)) {
      problems.push(`unknown field ${key}`);
    }
  }
  for (const [name, rule] of Object.entries(spec)) {
    if (!(name in payload)) {
      if (!rule.optional) {
        problems.push(`missing ${name}`);
      }
      continue;
    }
    const value = payload[name];
    const ok =
      rule.type === 'string' ? typeof value === 'string'
      : rule.type === 'number' ? typeof value === 'number'
      : rule.type === 'boolean' ? typeof value === 'boolean'
      : rule.type === 'string|null' ? typeof value === 'string' || value === null
      : rule.type === 'literal' ? rule.values.includes(value)
      : true;
    if (!ok) {
      problems.push(`bad ${name}`);
    }
  }
  return problems;
}

function convexSpec() {
  const v1 = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'v1ReportFields.json'), 'utf8')).fields;
  const spec = {};
  for (const block of ['commonFields', 'legacyFields']) {
    for (const { name, optional } of convexFields(block)) {
      spec[name] = { ...(v1[name] ?? { type: 'any' }), optional };
    }
  }
  return spec;
}

async function payloadsForSave() {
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
  return [
    mapDraft(writtenReport(), CLASSIFICATION, 'pavement_defect', at, 'gps', null),
    mapDraft(writtenReport(), CLASSIFICATION, 'pavement_defect', at, 'photo', context),
    mapDraft(writtenReport({ jurisdiction: { ...context.jurisdiction, id: 'la', name: 'Los Angeles' } }), CLASSIFICATION, 'pavement_defect', at, 'typed', null),
  ];
}

test('the save payload passes the LIVE v1 validator (9500df9): address null, title_en empty, no jurisdiction', async () => {
  const v1 = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'v1ReportFields.json'), 'utf8')).fields;
  for (const payload of await payloadsForSave()) {
    assert.deepEqual(valid(v1, payload), [], JSON.stringify(Object.keys(payload)));
    assert.equal(payload.address, null);
    assert.equal(payload.title_en, '');
    assert.ok(!('jurisdiction' in payload), 'v1 rejects an unknown jurisdiction field, so none is sent until #160 is deployed');
  }
});

test('the save payload also passes the validator on main (#160)', async () => {
  const spec = convexSpec();
  assert.ok('jurisdiction' in spec && spec.jurisdiction.optional, 'main accepts an optional jurisdiction');
  for (const payload of await payloadsForSave()) {
    assert.deepEqual(valid(spec, payload), [], JSON.stringify(Object.keys(payload)));
  }
});

test('the save payload carries no street address and no report title', async () => {
  for (const payload of await payloadsForSave()) {
    assert.ok(!JSON.stringify(payload).includes('3601'), 'no street address reaches the map, from the report text or the city data');
    assert.ok(!JSON.stringify(payload).includes('Large pothole'), 'no report title reaches the map');
  }
  const { file, draft } = mapDraftNode();
  assert.doesNotMatch(draft.getText(file), /clipForMap|report\.title_en|context\??\.address|jurisdiction/);
  const payloads = await payloadsForSave();
  assert.equal(payloads[1].city_open_nearby, 1);
  assert.equal(payloads[0].model_version, 'convnext-v3');
  const at = { lat: 37.78588, lng: -122.42106 };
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

const SRC = join(APP, '..');
const sandbox = mkdtempSync(join(tmpdir(), 'photo-cache-'));
const cacheDir = join(sandbox, 'cache');
const elsewhere = join(sandbox, 'elsewhere');
const sibling = join(sandbox, 'cache-evil');
for (const dir of [cacheDir, elsewhere, sibling]) {
  mkdirSync(dir);
}
const cacheUri = `${pathToFileURL(cacheDir).href}/`;

stubModule('expo-file-system', {
  Paths: { cache: { uri: cacheUri } },
  File: class {
    constructor(uri) {
      this.uri = uri;
    }
    delete() {
      unlinkSync(new URL(this.uri));
    }
  },
});
stubModule('react-native', { Platform: { OS: 'ios' } });
stubModule('expo-image-manipulator', {
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: () => ({
      renderAsync: async () => ({
        saveAsync: async () => {
          const path = join(cacheDir, `resized-${Date.now()}.jpg`);
          writeFileSync(path, 'jpeg');
          return { uri: pathToFileURL(path).href, base64: 'anBlZw==' };
        },
      }),
    }),
  },
});

const photoModule = await appModule('photo.ts');

function cacheFile(name, dir = cacheDir) {
  const path = join(dir, name);
  writeFileSync(path, 'pixels');
  return path;
}

test('the picker copy and the resized JPEG are gone once the report flow ends', async () => {
  const pickerCopy = cacheFile('picked.jpg');
  const prepared = await photoModule.preparePhoto(pathToFileURL(pickerCopy).href, 'asset-1');
  const resized = new URL(prepared.uri);
  assert.ok(existsSync(pickerCopy) && existsSync(resized), 'both files exist while the flow is running');
  photoModule.discardPhoto?.(pathToFileURL(pickerCopy).href);
  photoModule.discardPhoto?.(prepared.uri);
  assert.equal(existsSync(pickerCopy), false, 'the picker copy is still in the cache');
  assert.equal(existsSync(resized), false, 'the resized JPEG is still in the cache');
});

test('result.tsx and the capture screen discard the flow files', () => {
  const flat = (text) => text.replace(/\s+/g, ' ');
  const result = source('result.tsx');
  assert.equal(result.match(/discardPhoto\(photoUri\)/g)?.length, 1, 'the picker copy is discarded once, on unmount');
  assert.match(flat(result), /useEffect\( ?\(\) => \(\) => \{[^}]*discardPhoto\(photoUri\)/);
  const capture = source('(tabs)/index.tsx');
  const camera = capture.slice(capture.indexOf('async function takePhoto'), capture.indexOf('async function choosePhoto'));
  const library = capture.slice(capture.indexOf('async function choosePhoto'), capture.indexOf('function retake'));
  for (const [body, launch] of [[camera, 'launchCameraAsync'], [library, 'launchImageLibraryAsync']]) {
    assert.ok(body.includes(launch), `${launch} not found`);
    assert.match(body, /discardPhoto\(photo\?\.uri\)/, `${launch} does not discard the previous photo`);
  }
});

test('discardPhoto deletes a file inside the cache and is safe to call twice', () => {
  const path = cacheFile('once.jpg');
  const uri = pathToFileURL(path).href;
  photoModule.discardPhoto(uri);
  assert.equal(existsSync(path), false);
  assert.doesNotThrow(() => photoModule.discardPhoto(uri));
  const nested = join(cacheDir, 'ImageManipulator');
  mkdirSync(nested, { recursive: true });
  const inner = cacheFile('a b.jpg', nested);
  photoModule.discardPhoto(pathToFileURL(inner).href);
  assert.equal(existsSync(inner), false);
});

test('discardPhoto refuses everything that is not a file inside the cache', () => {
  const outside = cacheFile('library-original.jpg', elsewhere);
  const lookalike = cacheFile('lookalike.jpg', sibling);
  const inside = cacheFile('keep.jpg');
  const refused = [
    pathToFileURL(outside).href,
    pathToFileURL(lookalike).href,
    `${cacheUri}../elsewhere/library-original.jpg`,
    `${cacheUri}sub/../../elsewhere/library-original.jpg`,
    `${cacheUri}%2e%2e/elsewhere/library-original.jpg`,
    `${cacheUri}%2E%2E%2Felsewhere%2Flibrary-original.jpg`,
    `${cacheUri}..%2Felsewhere/library-original.jpg`,
    `${cacheUri}..%5Celsewhere%5Clibrary-original.jpg`,
    `${cacheUri}..\\elsewhere\\library-original.jpg`,
    `${cacheUri}keep.jpg%00.png`,
    `${cacheUri}./keep.jpg`,
    `${cacheUri}/keep.jpg`,
    `${cacheUri}`,
    cacheUri.slice(0, -1),
    'content://media/external/images/media/42',
    'ph://9F983DBA-EC35-42B8-8773-B597CF782EDD/L0/001',
    'assets-library://asset/asset.JPG?id=1',
    'https://example.org/keep.jpg',
    'file:/' + inside,
    inside,
    'keep.jpg',
    '',
    '   ',
    null,
    undefined,
    42,
    {},
  ];
  for (const uri of refused) {
    assert.doesNotThrow(() => photoModule.discardPhoto(uri), String(uri));
  }
  assert.ok(existsSync(outside), 'the library original outside the cache was touched');
  assert.ok(existsSync(lookalike), 'a sibling folder with the cache name as prefix was touched');
  assert.ok(existsSync(inside), 'a refused uri deleted a file in the cache');
});

test('a failed delete never throws into the screen', () => {
  assert.doesNotThrow(() => photoModule.discardPhoto(pathToFileURL(join(cacheDir, 'missing.jpg')).href));
});
