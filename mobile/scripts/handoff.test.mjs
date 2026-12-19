import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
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
for (const dir of [cacheDir, elsewhere, sibling, join(cacheDir, 'ImagePicker'), join(cacheDir, 'ImageManipulator')]) {
  mkdirSync(dir);
}
const cacheUri = `${pathToFileURL(cacheDir).href}/`;

const documentDir = join(sandbox, 'documents');
mkdirSync(documentDir);
const fileLog = { writes: [], moves: [] };

stubModule('expo-file-system', {
  Paths: { cache: { uri: cacheUri }, document: { uri: `${pathToFileURL(documentDir).href}/` } },
  File: class File {
    constructor(...parts) {
      this.uri = parts.length > 1 ? `${parts[0].uri}${parts.slice(1).join('/')}` : parts[0];
    }
    get name() {
      return decodeURIComponent(this.uri.split('/').pop());
    }
    get exists() {
      return existsSync(new URL(this.uri));
    }
    textSync() {
      return readFileSync(new URL(this.uri), 'utf8');
    }
    writeSync(content) {
      fileLog.writes.push(this.uri);
      writeFileSync(new URL(this.uri), content);
    }
    create() {
      writeFileSync(new URL(this.uri), '');
    }
    async move(destination, options) {
      fileLog.moves.push({ from: this.uri, to: destination.uri, overwrite: options?.overwrite === true });
      renameSync(new URL(this.uri), new URL(destination.uri));
    }
    delete() {
      unlinkSync(new URL(this.uri));
    }
  },
  Directory: class Directory {
    constructor(base, name) {
      this.uri = `${base.uri}${name}/`;
    }
    get exists() {
      return existsSync(new URL(this.uri));
    }
    list() {
      return readdirSync(new URL(this.uri)).map((entry) => new globalThis.__appStubs['expo-file-system'].File(`${this.uri}${entry}`));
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
          const path = join(cacheDir, 'ImageManipulator', `${crypto.randomUUID()}.jpg`);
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
  assert.match(flat(result), /useEffect\(\(\) => \{ holdPhoto\(photoUri\); return \(\) => endFlow\(photoUri, resizedUri\.current, classified\.current\);/);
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

function sweepFixture() {
  return {
    stalePicker: cacheFile('0b9c1a52-7d3e-4c1f-9a8b-1f2e3d4c5b6a.jpg', join(cacheDir, 'ImagePicker')),
    stalePng: cacheFile('7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d.png', join(cacheDir, 'ImagePicker')),
    staleResized: cacheFile('5f6e7d8c-9b0a-4c1d-8e2f-3a4b5c6d7e8f.jpg', join(cacheDir, 'ImageManipulator')),
    unrelated: cacheFile('keep-me.jpg'),
    unrelatedNested: cacheFile('thumb.jpg', cacheDir),
    otherName: cacheFile('notes.txt', join(cacheDir, 'ImagePicker')),
    libraryOriginal: cacheFile('0b9c1a52-7d3e-4c1f-9a8b-1f2e3d4c5b6a.jpg', elsewhere),
  };
}

test('sweepPhotoCache removes stale picker and resized files and nothing else', () => {
  const files = sweepFixture();
  photoModule.sweepPhotoCache();
  assert.equal(existsSync(files.stalePicker), false, 'a stale picker file survived');
  assert.equal(existsSync(files.stalePng), false, 'a stale picker png survived');
  assert.equal(existsSync(files.staleResized), false, 'a stale resized file survived');
  assert.ok(existsSync(files.unrelated), 'an unrelated cache file was swept');
  assert.ok(existsSync(files.unrelatedNested), 'an unrelated cache file was swept');
  assert.ok(existsSync(files.otherName), 'a file with another name pattern was swept');
  assert.ok(existsSync(files.libraryOriginal), 'a file outside the cache was swept');
});

test('sweepPhotoCache keeps the files of a flow that is still live', async () => {
  const files = sweepFixture();
  const livePicker = cacheFile('11111111-2222-4333-8444-555555555555.jpg', join(cacheDir, 'ImagePicker'));
  const justPicked = cacheFile('66666666-7777-4888-9999-000000000000.jpg', join(cacheDir, 'ImagePicker'));
  photoModule.holdPhoto(pathToFileURL(livePicker).href);
  const prepared = await photoModule.preparePhoto(pathToFileURL(livePicker).href, 'asset-live');
  photoModule.sweepPhotoCache([pathToFileURL(justPicked).href]);
  assert.equal(existsSync(files.stalePicker), false);
  assert.ok(existsSync(livePicker), 'the live picker copy was swept');
  assert.ok(existsSync(new URL(prepared.uri)), 'the live resized file was swept');
  assert.ok(existsSync(justPicked), 'the photo just picked was swept');
  photoModule.discardPhoto(pathToFileURL(livePicker).href);
  photoModule.discardPhoto(prepared.uri);
  photoModule.sweepPhotoCache();
  assert.equal(existsSync(justPicked), false, 'a photo nobody keeps is swept on the next run');
});

test('sweepPhotoCache never throws, even when the folders are missing', () => {
  assert.doesNotThrow(() => photoModule.sweepPhotoCache());
});

test('the sweep runs at app start and after a new capture, and the result screen holds its files', () => {
  assert.match(source('_layout.tsx'), /useEffect\(\(\) => \{\s*loadJournal\(\);\s*sweepPhotoCache\(\);\s*\}, \[\]\)/);
  const capture = source('(tabs)/index.tsx');
  const camera = capture.slice(capture.indexOf('async function takePhoto'), capture.indexOf('async function choosePhoto'));
  const library = capture.slice(capture.indexOf('async function choosePhoto'), capture.indexOf('function retake'));
  for (const body of [camera, library]) {
    assert.match(body, /sweepPhotoCache\(\[result\.assets\[0\]\.uri\]\)/);
  }
  assert.match(source('result.tsx'), /holdPhoto\(photoUri\)/);
});

function pickedAndResized() {
  const picked = cacheFile(`${crypto.randomUUID()}.jpg`, join(cacheDir, 'ImagePicker'));
  const resized = cacheFile(`${crypto.randomUUID()}.jpg`, join(cacheDir, 'ImageManipulator'));
  return { picked, resized, pickedUri: pathToFileURL(picked).href, resizedUri: pathToFileURL(resized).href };
}

test('Result unmounting after a classification deletes both files and marks the photo finished', () => {
  const flow = pickedAndResized();
  photoModule.holdPhoto(flow.pickedUri);
  photoModule.endFlow(flow.pickedUri, flow.resizedUri, true);
  assert.equal(existsSync(flow.picked), false, 'the picker copy survived a classified result');
  assert.equal(existsSync(flow.resized), false, 'the resized JPEG survived a classified result');
  assert.equal(photoModule.photoFinished(flow.pickedUri), true);
  photoModule.releasePhoto(flow.pickedUri);
  assert.equal(photoModule.photoFinished(flow.pickedUri), false);
});

test('Result unmounting from the error state or while identifying deletes only the resized JPEG', () => {
  for (const state of ['error', 'identifying']) {
    const flow = pickedAndResized();
    photoModule.holdPhoto(flow.pickedUri);
    photoModule.endFlow(flow.pickedUri, flow.resizedUri, false);
    assert.equal(existsSync(flow.resized), false, `${state}: the resized JPEG survived`);
    assert.ok(existsSync(flow.picked), `${state}: the picker copy was deleted`);
    assert.equal(photoModule.photoFinished(flow.pickedUri), false, `${state}: the photo was marked finished`);
    assert.doesNotThrow(() => photoModule.endFlow(flow.pickedUri, null, false));
  }
});

function captureFunction(name) {
  const file = ts.createSourceFile('index.tsx', source('(tabs)/index.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found = null;
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
      found = node;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(found, `no ${name} in the capture screen`);
  return ts.transpile(found.getText(file), { target: ts.ScriptTarget.ES2022 });
}

test('a finished photo resets the capture screen to its first-open state and keeps the language', () => {
  const calls = [];
  const rec = (name) => (value) => calls.push([name, value]);
  const locateRequest = { current: 4 };
  const noteLength = { current: 12 };
  const reset = new Function(
    'setPhoto',
    'setLocation',
    'setNote',
    'setEditing',
    'setLanguageOpen',
    'setLanguage',
    'locateRequest',
    'noteLength',
    `${captureFunction('resetCapture')}; return resetCapture;`,
  )(rec('photo'), rec('location'), rec('note'), rec('editing'), rec('languageOpen'), rec('language'), locateRequest, noteLength);
  reset();
  assert.deepEqual(calls.sort((a, b) => a[0].localeCompare(b[0])), [
    ['editing', false],
    ['languageOpen', false],
    ['location', { kind: 'idle' }],
    ['note', ''],
    ['photo', null],
  ]);
  assert.equal(locateRequest.current, 5, 'a locate still in flight would land after the reset');
  assert.equal(noteLength.current, 0);
});

test('the capture screen resets on focus only for a finished photo, and handoff no longer clears the photo', () => {
  const capture = source('(tabs)/index.tsx').replace(/\s+/g, ' ');
  assert.match(capture, /useFocusEffect\( useCallback\(\(\) => \{ if \(photo && photoFinished\(photo\.uri\)\) \{ releasePhoto\(photo\.uri\); resetCapture\(\); \}/);
  const identify = capture.slice(capture.indexOf('function identify()'), capture.indexOf('const located ='));
  assert.doesNotMatch(identify, /setPhoto\(null\)/);
  assert.match(source('result.tsx').replace(/\s+/g, ' '), /endFlow\(photoUri, resizedUri\.current, classified\.current\)/);
});

const fsStub = globalThis.__appStubs['expo-file-system'];
const caches = join(sandbox, 'Library', 'Caches');
const scopedCache = join(caches, 'ExponentExperienceData', '@anonymous', 'proj');
const sharedPicker = join(caches, 'ImagePicker');
for (const dir of [scopedCache, sharedPicker]) {
  mkdirSync(dir, { recursive: true });
}
const journalPath = join(documentDir, 'picked-photos.json');
const asUri = (path) => pathToFileURL(path).href;
const uuid = () => crypto.randomUUID();

function underExpoGo() {
  fsStub.Paths.cache.uri = `${asUri(scopedCache)}/`;
}

function standalone() {
  fsStub.Paths.cache.uri = cacheUri;
}

function journalOnDisk() {
  return existsSync(journalPath) ? JSON.parse(readFileSync(journalPath, 'utf8')) : null;
}

async function freshJournal(entries) {
  await photoModule.flushJournal?.();
  if (entries === undefined) {
    if (existsSync(journalPath)) {
      unlinkSync(journalPath);
    }
  } else {
    writeFileSync(journalPath, typeof entries === 'string' ? entries : JSON.stringify(entries));
  }
  photoModule.loadJournal?.();
}

test('under Expo Go a journaled picker copy outside Paths.cache is deleted, and its entry is dropped', async () => {
  underExpoGo();
  await freshJournal();
  const picked = cacheFile(`${uuid()}.jpg`, sharedPicker);
  photoModule.recordPicked?.(asUri(picked));
  await photoModule.flushJournal?.();
  assert.deepEqual(journalOnDisk(), [asUri(picked)]);
  photoModule.discardPhoto(asUri(picked));
  assert.equal(existsSync(picked), false, 'the journaled picker copy is still there');
  await photoModule.flushJournal?.();
  assert.deepEqual(journalOnDisk(), [], 'the entry outlived its file');
  assert.doesNotThrow(() => photoModule.discardPhoto(asUri(picked)));
});

test('a picker file that was not journaled is refused, and so is anything outside the pattern', async () => {
  underExpoGo();
  const stranger = cacheFile(`${uuid()}.jpg`, sharedPicker);
  const notes = cacheFile('notes.txt', sharedPicker);
  const wrongParent = cacheFile(`${uuid()}.jpg`, elsewhere);
  const nested = join(sharedPicker, 'sub');
  mkdirSync(nested, { recursive: true });
  const deep = cacheFile(`${uuid()}.jpg`, nested);
  const id = uuid();
  const encoded = cacheFile(`${id}.jpg`, sharedPicker);
  const hostile = [
    asUri(notes),
    asUri(wrongParent),
    asUri(deep),
    `${asUri(encoded)}?x=1`,
    `${asUri(encoded)}#frag`,
    `${asUri(sharedPicker)}/%2e%2e/elsewhere/${path(wrongParent)}`,
    `${asUri(sharedPicker)}/../elsewhere/${path(wrongParent)}`,
    `${asUri(sharedPicker)}//${id}.jpg`,
    `${asUri(sharedPicker)}/${id}%2ejpg`,
    `${asUri(sharedPicker)}/${id}.gif`,
  ];
  await freshJournal(hostile);
  for (const uri of [asUri(stranger), ...hostile]) {
    photoModule.discardPhoto(uri);
  }
  photoModule.sweepPhotoCache();
  for (const file of [stranger, notes, wrongParent, deep, encoded]) {
    assert.ok(existsSync(file), `${file} was deleted`);
  }
});

function path(file) {
  return file.split('/').slice(-1)[0];
}

test('a corrupt or unparsable journal is treated as empty and never swept', async () => {
  underExpoGo();
  const picked = cacheFile(`${uuid()}.jpg`, sharedPicker);
  for (const text of ['not json{', '{"a":1}', '"file:///x"', '[1,2,null]', '']) {
    await freshJournal(text);
    photoModule.discardPhoto(asUri(picked));
    photoModule.sweepPhotoCache();
    assert.ok(existsSync(picked), `a journal reading ${JSON.stringify(text)} deleted a file`);
  }
});

test('in a standalone build no extra root is allowed', async () => {
  standalone();
  await freshJournal();
  const picked = cacheFile(`${uuid()}.jpg`, sharedPicker);
  photoModule.recordPicked?.(asUri(picked));
  await photoModule.flushJournal?.();
  assert.ok(!existsSync(journalPath) || JSON.parse(readFileSync(journalPath, 'utf8')).length === 0, 'a journal entry was written');
  await freshJournal([asUri(picked)]);
  photoModule.discardPhoto(asUri(picked));
  photoModule.sweepPhotoCache();
  assert.ok(existsSync(picked), 'a file outside Paths.cache was deleted in a standalone build');
});

test('the journal is capped at 20 entries and drops the oldest', async () => {
  underExpoGo();
  await freshJournal();
  const files = Array.from({ length: 25 }, () => cacheFile(`${uuid()}.jpg`, sharedPicker));
  for (const file of files) {
    photoModule.recordPicked?.(asUri(file));
  }
  await photoModule.flushJournal?.();
  assert.deepEqual(journalOnDisk(), files.slice(5).map(asUri));
  for (const file of files) {
    photoModule.discardPhoto(asUri(file));
  }
});

test('the journal is written to a temp file and moved into place', async () => {
  underExpoGo();
  await freshJournal();
  fileLog.writes.length = 0;
  fileLog.moves.length = 0;
  const picked = cacheFile(`${uuid()}.jpg`, sharedPicker);
  photoModule.recordPicked?.(asUri(picked));
  await photoModule.flushJournal?.();
  assert.ok(fileLog.writes.length > 0, 'nothing was written');
  assert.ok(fileLog.writes.every((uri) => uri.endsWith('.tmp')), 'the journal was written in place');
  assert.deepEqual(fileLog.moves.at(-1), { from: fileLog.writes.at(-1), to: asUri(journalPath), overwrite: true });
  photoModule.discardPhoto(asUri(picked));
});

test('the sweep deletes journal entries only and never the live flow', async () => {
  underExpoGo();
  const stale = cacheFile(`${uuid()}.jpg`, sharedPicker);
  const gone = join(sharedPicker, `${uuid()}.jpg`);
  const live = cacheFile(`${uuid()}.jpg`, sharedPicker);
  const justPicked = cacheFile(`${uuid()}.jpg`, sharedPicker);
  const bystander = cacheFile(`${uuid()}.jpg`, sharedPicker);
  const scopedStale = cacheFile(`${uuid()}.jpg`, (() => {
    const dir = join(scopedCache, 'ImagePicker');
    mkdirSync(dir, { recursive: true });
    return dir;
  })());
  await freshJournal([stale, gone, live, justPicked].map(asUri));
  photoModule.holdPhoto(asUri(live));
  photoModule.sweepPhotoCache([asUri(justPicked)]);
  await photoModule.flushJournal?.();
  assert.equal(existsSync(stale), false, 'a stale journal entry survived');
  assert.equal(existsSync(scopedStale), false, 'the scoped folder sweep stopped working');
  assert.ok(existsSync(live), 'the live flow entry was swept');
  assert.ok(existsSync(justPicked), 'the photo just picked was swept');
  assert.ok(existsSync(bystander), 'a file that is not in the journal was swept');
  assert.deepEqual(journalOnDisk(), [asUri(live), asUri(justPicked)], 'entries for deleted or missing files stay in the journal');
  photoModule.releasePhoto(asUri(live));
  photoModule.discardPhoto(asUri(live));
  photoModule.discardPhoto(asUri(justPicked));
});

test('the picked URI is journaled at pick time and the journal is read at app start', () => {
  const capture = source('(tabs)/index.tsx');
  const camera = capture.slice(capture.indexOf('async function takePhoto'), capture.indexOf('async function choosePhoto'));
  const library = capture.slice(capture.indexOf('async function choosePhoto'), capture.indexOf('function retake'));
  for (const body of [camera, library]) {
    assert.match(body, /recordPicked\(result\.assets\[0\]\.uri\)/);
  }
  assert.match(source('_layout.tsx').replace(/\s+/g, ' '), /useEffect\(\(\) => \{ loadJournal\(\); sweepPhotoCache\(\); \}, \[\]\)/);
});
