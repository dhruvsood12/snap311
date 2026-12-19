import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { after } from 'node:test';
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
const flat = (text) => text.replace(/\s+/g, ' ');
const sandbox = mkdtempSync(join(tmpdir(), 'photo-cache-'));
after(() => rmSync(sandbox, { recursive: true, force: true }));
const cacheDir = join(sandbox, 'cache');
const elsewhere = join(sandbox, 'elsewhere');
const sibling = join(sandbox, 'cache-evil');
const documentDir = join(sandbox, 'documents');
const pickerDir = join(cacheDir, 'ImagePicker');
const resizedDir = join(cacheDir, 'ImageManipulator');
for (const dir of [cacheDir, elsewhere, sibling, documentDir, pickerDir, resizedDir]) {
  mkdirSync(dir);
}
const cacheUri = `${pathToFileURL(cacheDir).href}/`;
const fileLog = { writes: [], moves: [] };
const behaviour = { listAsPrivate: false, throwOn: null, gate: null, failDelete: false, normalize: null };

stubModule('expo-file-system', {
  Paths: { cache: { uri: cacheUri }, document: { uri: `${pathToFileURL(documentDir).href}/` } },
  File: class File {
    constructor(...parts) {
      this.uri = parts.length > 1 ? `${parts[0].uri}${parts.slice(1).join('/')}` : parts[0];
      this.requested = this.uri;
      if (behaviour.normalize) {
        this.uri = behaviour.normalize(this.uri);
      }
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
    async move(destination, options) {
      fileLog.moves.push({ from: this.uri, to: destination.uri, overwrite: options?.overwrite === true });
      renameSync(new URL(this.uri), new URL(destination.uri));
    }
    delete() {
      if (behaviour.failDelete) {
        throw new Error('delete failed');
      }
      unlinkSync(new URL(this.uri));
    }
  },
  Directory: class Directory {
    constructor(base, name) {
      this.uri = `${base.uri}${name}/`;
      this.folder = name;
    }
    get exists() {
      return existsSync(new URL(this.uri));
    }
    list() {
      if (behaviour.throwOn === this.folder) {
        throw new Error('list failed');
      }
      const File = globalThis.__appStubs['expo-file-system'].File;
      return readdirSync(new URL(this.uri)).map((entry) => {
        const listed = new File(`${this.uri}${entry}`);
        if (behaviour.listAsPrivate) {
          listed.uri = listed.uri.replace('file://', 'file:///private');
        }
        return listed;
      });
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
          if (behaviour.gate) {
            await behaviour.gate;
          }
          const path = join(resizedDir, `${crypto.randomUUID()}.jpg`);
          writeFileSync(path, 'jpeg');
          return { uri: pathToFileURL(path).href, base64: 'anBlZw==' };
        },
      }),
    }),
  },
});

const photoModule = await appModule('photo.ts');
const fsStub = globalThis.__appStubs['expo-file-system'];
const uuid = () => crypto.randomUUID();
const asUri = (path) => pathToFileURL(path).href;
const settle = async () => {
  for (let turn = 0; turn < 6; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

function cacheFile(name, dir = pickerDir) {
  const path = join(dir, name);
  writeFileSync(path, 'pixels');
  return path;
}

function picked(dir = pickerDir, extension = 'jpg') {
  return cacheFile(`${uuid()}.${extension}`, dir);
}

test('discardPhoto deletes an image file in the picker or resize folder and is safe to call twice', () => {
  for (const [dir, extension] of [[pickerDir, 'jpg'], [resizedDir, 'JPEG'], [pickerDir, 'png'], [pickerDir, 'heic'], [pickerDir, 'bmp'], [pickerDir, 'webp'], [pickerDir, 'GIF'], [pickerDir, 'tiff'], [pickerDir, 'avif']]) {
    const path = picked(dir, extension);
    photoModule.discardPhoto(asUri(path));
    assert.equal(existsSync(path), false, `${dir} ${extension}`);
    assert.doesNotThrow(() => photoModule.discardPhoto(asUri(path)));
  }
});

test('discardPhoto refuses everything that is not a UUID-named image in the picker or resize folder', () => {
  const outside = cacheFile(`${uuid()}.jpg`, elsewhere);
  const lookalike = cacheFile(`${uuid()}.jpg`, sibling);
  const rootFile = cacheFile(`${uuid()}.jpg`, cacheDir);
  const named = cacheFile('keep.jpg', pickerDir);
  const gif = cacheFile(`${uuid()}.mov`, pickerDir);
  const text = cacheFile(`${uuid()}.txt`, pickerDir);
  const welcome = join(documentDir, 'welcome-seen');
  writeFileSync(welcome, '');
  const nested = join(pickerDir, 'sub');
  mkdirSync(nested);
  const deep = cacheFile(`${uuid()}.jpg`, nested);
  const id = uuid();
  const inside = cacheFile(`${id}.jpg`, pickerDir);
  const picker = `${cacheUri}ImagePicker/`;
  const refused = [
    asUri(outside),
    asUri(lookalike),
    asUri(rootFile),
    asUri(named),
    asUri(gif),
    asUri(text),
    asUri(deep),
    `${cacheUri}../elsewhere/${basename(outside)}`,
    `${picker}../../elsewhere/${basename(outside)}`,
    `${picker}%2e%2e/%2e%2e/elsewhere/${basename(outside)}`,
    `${picker}%2E%2E%2Felsewhere%2F${basename(outside)}`,
    `${picker}${id}.jpg%00.png`,
    `${picker}${id}.jpg?x=1`,
    `${picker}${id}.jpg#x`,
    `${picker}/${id}.jpg`,
    `${picker}./${id}.jpg`,
    `${picker}${id}.jpg\\..\\x`,
    `${cacheUri}.\t./documents/welcome-seen`,
    `${cacheUri}ImagePicker/\t${id}.jpg`,
    `${picker}${id}.jpg\n`,
    `${picker}\r${id}.jpg`,
    `${picker}${id}.jpg\u007f`,
    `${cacheUri}ImagePicker`,
    `${cacheUri}ImageManipulator`,
    picker,
    cacheUri,
    cacheUri.slice(0, -1),
    'content://media/external/images/media/42',
    'ph://9F983DBA-EC35-42B8-8773-B597CF782EDD/L0/001',
    'https://example.org/x.jpg',
    asUri(inside).replace('file://', ''),
    basename(inside),
    '',
    '   ',
    null,
    undefined,
    42,
    {},
  ];
  for (const uri of refused) {
    assert.doesNotThrow(() => photoModule.discardPhoto(uri), JSON.stringify(uri));
  }
  for (const file of [outside, lookalike, rootFile, named, gif, text, deep, inside, welcome]) {
    assert.ok(existsSync(file), `${file} was touched`);
  }
  assert.ok(existsSync(pickerDir) && existsSync(resizedDir), 'a folder was removed');
  rmSync(nested, { recursive: true });
  for (const file of [named, gif, text, inside, rootFile]) {
    unlinkSync(file);
  }
});

function basename(path) {
  return path.split('/').slice(-1)[0];
}

test('discardPhoto never throws into the screen when the delete itself fails', () => {
  assert.doesNotThrow(() => photoModule.discardPhoto(asUri(join(pickerDir, `${uuid()}.jpg`))));
});

test('the finished and hold marks follow the flow', () => {
  const uri = asUri(picked());
  photoModule.holdPhoto(uri);
  photoModule.finishPhoto(uri);
  assert.equal(photoModule.photoFinished(uri), true);
  photoModule.releasePhoto(uri);
  assert.equal(photoModule.photoFinished(uri), false);
  photoModule.discardPhoto(uri);
});

function sweepFixture() {
  return {
    stalePicker: picked(),
    stalePng: picked(pickerDir, 'png'),
    staleResized: picked(resizedDir),
    named: cacheFile('keep-me.jpg', pickerDir),
    rootFile: cacheFile(`${uuid()}.jpg`, cacheDir),
    otherName: cacheFile('notes.txt', pickerDir),
    libraryOriginal: cacheFile(`${uuid()}.jpg`, elsewhere),
  };
}

function removeFixture(files) {
  for (const file of Object.values(files)) {
    rmSync(file, { force: true });
  }
}

test('sweepPhotoCache removes stale UUID-named images from the two folders and nothing else', () => {
  const files = sweepFixture();
  photoModule.sweepPhotoCache();
  assert.equal(existsSync(files.stalePicker), false, 'a stale picker file survived');
  assert.equal(existsSync(files.stalePng), false, 'a stale picker png survived');
  assert.equal(existsSync(files.staleResized), false, 'a stale resized file survived');
  for (const kept of ['named', 'rootFile', 'otherName', 'libraryOriginal']) {
    assert.ok(existsSync(files[kept]), `${kept} was swept`);
  }
  removeFixture(files);
});

test('sweepPhotoCache keeps the files of a live flow and the photo just picked', async () => {
  const stale = picked();
  const live = picked();
  const justPicked = picked();
  photoModule.holdPhoto(asUri(live));
  const prepared = await photoModule.preparePhoto(asUri(live), 'asset-live');
  photoModule.sweepPhotoCache([asUri(justPicked)]);
  assert.equal(existsSync(stale), false);
  assert.ok(existsSync(live), 'the live picker copy was swept');
  assert.ok(existsSync(new URL(prepared.uri)), 'the live resized file was swept');
  assert.ok(existsSync(justPicked), 'the photo just picked was swept');
  photoModule.discardPhoto(asUri(live));
  photoModule.discardPhoto(prepared.uri);
  photoModule.sweepPhotoCache();
  assert.equal(existsSync(justPicked), false, 'a photo nobody keeps is swept on the next run');
});

test('sweepPhotoCache keeps matching when the listing resolves /var to /private/var', () => {
  behaviour.listAsPrivate = true;
  try {
    const live = picked();
    const stale = picked();
    photoModule.holdPhoto(asUri(live));
    photoModule.sweepPhotoCache();
    assert.ok(existsSync(live), 'the live photo was swept because its listed uri differed');
    assert.equal(existsSync(stale), false, 'a stale file survived because its listed uri differed');
    photoModule.discardPhoto(asUri(live));
  } finally {
    behaviour.listAsPrivate = false;
  }
});

test('sweepPhotoCache survives missing and throwing folders and still sweeps the other one', () => {
  const stale = picked(resizedDir);
  behaviour.throwOn = 'ImagePicker';
  try {
    assert.doesNotThrow(() => photoModule.sweepPhotoCache());
    assert.equal(existsSync(stale), false, 'a throwing folder stopped the sweep of the next one');
  } finally {
    behaviour.throwOn = null;
  }
  rmSync(pickerDir, { recursive: true });
  const other = picked(resizedDir);
  assert.doesNotThrow(() => photoModule.sweepPhotoCache());
  assert.equal(existsSync(other), false, 'a missing folder stopped the sweep of the next one');
  rmSync(resizedDir, { recursive: true });
  assert.doesNotThrow(() => photoModule.sweepPhotoCache());
  mkdirSync(pickerDir);
  mkdirSync(resizedDir);
});

test('a resize that finishes after the timeout is discarded', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let release;
  behaviour.gate = new Promise((resolve) => {
    release = resolve;
  });
  const attempt = photoModule.preparePhoto(asUri(picked()), 'slow');
  const failure = assert.rejects(attempt, /took too long/);
  await settle();
  t.mock.timers.tick(15_000);
  await failure;
  behaviour.gate = null;
  const before = readdirSync(resizedDir);
  release();
  await settle();
  const remaining = readdirSync(resizedDir);
  assert.equal(remaining.length, before.length, 'the late resized file is still in the cache');
  assert.equal(remaining.length, 0);
  photoModule.sweepPhotoCache();
});

const documentJournal = join(documentDir, 'picked-photos.json');
const caches = join(sandbox, 'Library', 'Caches');
const scopedCache = join(caches, 'ExponentExperienceData', '@anonymous', 'proj');
const sharedPicker = join(caches, 'ImagePicker');
const scopedPicker = join(scopedCache, 'ImagePicker');
for (const dir of [scopedPicker, sharedPicker]) {
  mkdirSync(dir, { recursive: true });
}

function underExpoGo() {
  fsStub.Paths.cache.uri = `${asUri(scopedCache)}/`;
}

function standalone() {
  fsStub.Paths.cache.uri = cacheUri;
}

function journalOnDisk() {
  return existsSync(documentJournal) ? JSON.parse(readFileSync(documentJournal, 'utf8')) : null;
}

async function freshJournal(contents) {
  await photoModule.flushJournal();
  rmSync(documentJournal, { force: true });
  if (contents !== undefined) {
    writeFileSync(documentJournal, typeof contents === 'string' ? contents : JSON.stringify(contents));
  }
  photoModule.loadJournal();
}

test('under Expo Go a journaled picker copy outside Paths.cache is deleted, and its entry is dropped', async () => {
  underExpoGo();
  try {
    await freshJournal();
    const file = picked(sharedPicker);
    photoModule.recordPicked(asUri(file));
    await photoModule.flushJournal();
    assert.deepEqual(journalOnDisk(), [basename(file)]);
    photoModule.discardPhoto(asUri(file));
    assert.equal(existsSync(file), false, 'the journaled picker copy is still there');
    await photoModule.flushJournal();
    assert.deepEqual(journalOnDisk(), [], 'the entry outlived its file');
    assert.doesNotThrow(() => photoModule.discardPhoto(asUri(file)));
  } finally {
    standalone();
  }
});

test('a shared-folder file that was not journaled, or that breaks the pattern, is refused', async () => {
  underExpoGo();
  try {
    const stranger = picked(sharedPicker);
    const notes = cacheFile('notes.txt', sharedPicker);
    const gif = picked(sharedPicker, 'mov');
    const wrongParent = picked(elsewhere);
    const nested = join(sharedPicker, 'sub');
    mkdirSync(nested, { recursive: true });
    const deep = picked(nested);
    const id = uuid();
    const encoded = cacheFile(`${id}.jpg`, sharedPicker);
    const dir = `${asUri(sharedPicker)}/`;
    const hostile = [
      asUri(notes),
      asUri(gif),
      asUri(wrongParent),
      asUri(deep),
      `${asUri(encoded)}?x=1`,
      `${asUri(encoded)}#frag`,
      `${dir}%2e%2e/elsewhere/${basename(wrongParent)}`,
      `${dir}../elsewhere/${basename(wrongParent)}`,
      `${dir}/${id}.jpg`,
      `${dir}${id}%2ejpg`,
      `${dir}\t${id}.jpg`,
      `${dir}${id}.jpg\n`,
      `${asUri(caches)}/ImagePicker`,
    ];
    await freshJournal(hostile);
    for (const uri of [asUri(stranger), ...hostile]) {
      photoModule.discardPhoto(uri);
    }
    photoModule.sweepPhotoCache();
    for (const file of [stranger, notes, gif, wrongParent, deep, encoded]) {
      assert.ok(existsSync(file), `${file} was deleted`);
    }
    assert.ok(existsSync(sharedPicker), 'the shared folder was removed');
    rmSync(nested, { recursive: true });
    for (const file of [stranger, notes, gif, wrongParent, encoded]) {
      unlinkSync(file);
    }
  } finally {
    standalone();
  }
});

test('a corrupt or unparsable journal is treated as empty and never swept', async () => {
  underExpoGo();
  try {
    const file = picked(sharedPicker);
    for (const text of ['not json{', '{"a":1}', '"file:///x"', '[1,2,null]', '']) {
      await freshJournal(text);
      photoModule.discardPhoto(asUri(file));
      photoModule.sweepPhotoCache();
      assert.ok(existsSync(file), `a journal reading ${JSON.stringify(text)} deleted a file`);
    }
    unlinkSync(file);
  } finally {
    standalone();
  }
});

test('in a standalone build no extra root is allowed', async () => {
  standalone();
  await freshJournal();
  const file = picked(sharedPicker);
  photoModule.recordPicked(asUri(file));
  await photoModule.flushJournal();
  assert.ok(!existsSync(documentJournal) || JSON.parse(readFileSync(documentJournal, 'utf8')).length === 0, 'a journal entry was written');
  await freshJournal([asUri(file)]);
  photoModule.discardPhoto(asUri(file));
  photoModule.sweepPhotoCache();
  assert.ok(existsSync(file), 'a file outside Paths.cache was deleted in a standalone build');
  unlinkSync(file);
});

test('the journal is capped at 20 entries and drops the oldest', async () => {
  underExpoGo();
  try {
    await freshJournal();
    const files = Array.from({ length: 25 }, () => picked(sharedPicker));
    for (const file of files) {
      photoModule.recordPicked(asUri(file));
    }
    await photoModule.flushJournal();
    assert.deepEqual(journalOnDisk(), files.slice(5).map(basename));
    for (const file of files) {
      photoModule.discardPhoto(asUri(file));
    }
  } finally {
    standalone();
  }
});

test('the journal is written to a temp file and moved into place', async () => {
  underExpoGo();
  try {
    await freshJournal();
    fileLog.writes.length = 0;
    fileLog.moves.length = 0;
    const file = picked(sharedPicker);
    photoModule.recordPicked(asUri(file));
    await photoModule.flushJournal();
    assert.ok(fileLog.writes.length > 0, 'nothing was written');
    assert.ok(fileLog.writes.every((uri) => uri.endsWith('.tmp')), 'the journal was written in place');
    assert.deepEqual(fileLog.moves.at(-1), { from: fileLog.writes.at(-1), to: asUri(documentJournal), overwrite: true });
    photoModule.discardPhoto(asUri(file));
  } finally {
    standalone();
  }
});

test('the journal sweep deletes journal entries only and never the live flow', async () => {
  underExpoGo();
  try {
    const stale = picked(sharedPicker);
    const gone = join(sharedPicker, `${uuid()}.jpg`);
    const live = picked(sharedPicker);
    const justPicked = picked(sharedPicker);
    const bystander = picked(sharedPicker);
    const scopedStale = picked(scopedPicker);
    await freshJournal([stale, gone, live, justPicked].map(asUri));
    photoModule.holdPhoto(asUri(live));
    photoModule.sweepPhotoCache([asUri(justPicked)]);
    await photoModule.flushJournal();
    assert.equal(existsSync(stale), false, 'a stale journal entry survived');
    assert.equal(existsSync(scopedStale), false, 'the scoped folder sweep stopped working');
    assert.ok(existsSync(live), 'the live flow entry was swept');
    assert.ok(existsSync(justPicked), 'the photo just picked was swept');
    assert.ok(existsSync(bystander), 'a file that is not in the journal was swept');
    assert.deepEqual(journalOnDisk(), [basename(live), basename(justPicked)]);
    photoModule.releasePhoto(asUri(live));
    photoModule.discardPhoto(asUri(live));
    photoModule.discardPhoto(asUri(justPicked));
    unlinkSync(bystander);
  } finally {
    standalone();
  }
});

function resultCallback(deps, params) {
  const file = ts.createSourceFile('result.tsx', readFileSync(join(APP, 'result.tsx'), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found = null;
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      node.expression.getText(file) === 'useEffect' &&
      node.arguments[1]?.getText(file) === deps &&
      node.arguments[0].getText(file).includes(params)
    ) {
      found = node;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(found, `no effect with ${deps} using ${params}`);
  return ts.transpile(`const effect = ${found.arguments[0].getText(file)};`, { target: ts.ScriptTarget.ES2022 });
}

const PREPARE_NAMES = [
  'photoUri',
  'input',
  'location',
  'api',
  'preparePhoto',
  'discardPhoto',
  'finishPhoto',
  'resizedUri',
  'classified',
  'setTiming',
  'setPhoto',
  'setClassification',
  'setSelected',
  'setPending',
  'setPicking',
  'setError',
  'focusSoon',
  'abstainText',
  'describeCategory',
  'classificationText',
  'agencyTitle',
  'classifyFailedText',
  'TimeoutError',
];

function mountResult({ photoUri, classify }) {
  const resizedUri = { current: null };
  const classified = { current: false };
  const state = { error: null, classification: null };
  const scope = {
    photoUri,
    input: { key: 'asset', uri: photoUri },
    location: null,
    api: { classify },
    preparePhoto: photoModule.preparePhoto,
    discardPhoto: photoModule.discardPhoto,
    finishPhoto: photoModule.finishPhoto,
    holdPhoto: photoModule.holdPhoto,
    endFlow: photoModule.endFlow,
    resizedUri,
    classified,
    setTiming: () => {},
    setPhoto: () => {},
    setClassification: (value) => {
      state.classification = value;
    },
    setSelected: () => {},
    setPending: () => {},
    setPicking: () => {},
    setError: (value) => {
      state.error = value;
    },
    focusSoon: () => {},
    abstainText: () => '',
    describeCategory: () => ({ name: '', agency: null }),
    classificationText: () => '',
    agencyTitle: () => '',
    classifyFailedText: () => '',
    TimeoutError: class TimeoutError extends Error {},
  };
  const run = (code, names) => new Function(...names, `${code}; return effect;`)(...names.map((name) => scope[name]));
  const unmountEffect = run(resultCallback('[]', 'holdPhoto(photoUri)'), ['photoUri', 'holdPhoto', 'endFlow', 'resizedUri', 'classified']);
  const prepareEffect = run(resultCallback('[photoUri, classifyAttempt]', 'preparePhoto'), PREPARE_NAMES);
  const cleanups = [];
  return {
    state,
    resizedUri,
    classified,
    mount() {
      cleanups.push(unmountEffect());
    },
    prepare() {
      const stop = prepareEffect();
      return stop;
    },
    unmount() {
      for (const stop of cleanups.splice(0)) {
        stop?.();
      }
    },
  };
}

const classifyOk = async () => ({ abstain: false, top_k: [{ label: 'pothole', prob: 0.9 }] });
const classifyFails = async () => {
  throw new Error('no network');
};

test('after a classification Result marks the photo finished at once and deletes both files on unmount', async () => {
  const file = picked();
  const flow = mountResult({ photoUri: asUri(file), classify: classifyOk });
  flow.mount();
  const stop = flow.prepare();
  await settle();
  const resized = new URL(flow.resizedUri.current);
  assert.equal(photoModule.photoFinished(asUri(file)), true, 'not finished when classification succeeded');
  assert.ok(existsSync(file) && existsSync(resized), 'files must survive while Result is mounted');
  stop();
  flow.unmount();
  assert.equal(existsSync(file), false);
  assert.equal(existsSync(resized), false);
  photoModule.releasePhoto(asUri(file));
});

test('the capture screen sees a finished photo whichever unmounts first', async () => {
  for (const focusFirst of [true, false]) {
    const file = picked();
    const flow = mountResult({ photoUri: asUri(file), classify: classifyOk });
    flow.mount();
    const stop = flow.prepare();
    await settle();
    const seen = [];
    const focus = () => seen.push(photoModule.photoFinished(asUri(file)));
    if (focusFirst) {
      focus();
      stop();
      flow.unmount();
    } else {
      stop();
      flow.unmount();
      focus();
    }
    assert.deepEqual(seen, [true], focusFirst ? 'focus ran first and saw nothing' : 'focus ran last');
    photoModule.releasePhoto(asUri(file));
  }
});

test('an error, then leaving Result, deletes only the resized file and releases the hold', async () => {
  const file = picked();
  const flow = mountResult({ photoUri: asUri(file), classify: classifyFails });
  flow.mount();
  const stop = flow.prepare();
  await settle();
  const resized = new URL(flow.resizedUri.current);
  assert.equal(flow.state.error, 'no network');
  assert.equal(photoModule.photoFinished(asUri(file)), false);
  stop();
  flow.unmount();
  assert.equal(existsSync(resized), false, 'the resized file survived the error flow');
  assert.ok(existsSync(file), 'the picker copy was deleted from the error state');
  photoModule.sweepPhotoCache();
  assert.equal(existsSync(file), false, 'the hold was not released, so the sweep never reaches it');
});

test('Cancel while identifying deletes only the resized file, and a late result changes nothing', async () => {
  const file = picked();
  let release;
  const flow = mountResult({
    photoUri: asUri(file),
    classify: () =>
      new Promise((resolve) => {
        release = () => resolve({ abstain: false, top_k: [{ label: 'pothole', prob: 0.9 }] });
      }),
  });
  flow.mount();
  const stop = flow.prepare();
  await settle();
  const resized = new URL(flow.resizedUri.current);
  assert.ok(existsSync(resized));
  stop();
  flow.unmount();
  release();
  await settle();
  assert.equal(existsSync(resized), false);
  assert.ok(existsSync(file), 'Cancel deleted the picker copy');
  assert.equal(flow.state.classification, null);
  assert.equal(photoModule.photoFinished(asUri(file)), false);
  photoModule.discardPhoto(asUri(file));
});

test('Cancel during the resize deletes the file the resize writes afterwards', async () => {
  const file = picked();
  let release;
  behaviour.gate = new Promise((resolve) => {
    release = resolve;
  });
  const flow = mountResult({ photoUri: asUri(file), classify: classifyOk });
  flow.mount();
  const stop = flow.prepare();
  await settle();
  stop();
  flow.unmount();
  behaviour.gate = null;
  release();
  await settle();
  assert.equal(readdirSync(resizedDir).length, 0, 'the late resized file leaked');
  assert.ok(existsSync(file));
  photoModule.discardPhoto(asUri(file));
});

test('Retry keeps the picker copy and deletes the resized file it replaces', async () => {
  const file = picked();
  const flow = mountResult({ photoUri: asUri(file), classify: classifyFails });
  flow.mount();
  let stop = flow.prepare();
  await settle();
  const first = new URL(flow.resizedUri.current);
  stop();
  stop = flow.prepare();
  await settle();
  const second = new URL(flow.resizedUri.current);
  assert.notEqual(first.href, second.href);
  assert.equal(existsSync(first), false, 'the replaced resized file leaked');
  assert.ok(existsSync(second));
  assert.ok(existsSync(file), 'Retry deleted the picker copy');
  stop();
  flow.unmount();
  assert.equal(existsSync(second), false);
  photoModule.discardPhoto(asUri(file));
});

function captureCallback(name) {
  const file = ts.createSourceFile('index.tsx', source('(tabs)/index.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found = null;
  const visit = (node) => {
    if (name === 'focus' && ts.isCallExpression(node) && node.expression.getText(file) === 'useFocusEffect') {
      found = node.arguments[0].arguments[0];
    }
    if (name !== 'focus' && ts.isFunctionDeclaration(node) && node.name?.text === name) {
      found = node;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(found, `no ${name} in the capture screen`);
  return ts.transpile(name === 'focus' ? `const focus = ${found.getText(file)};` : found.getText(file), { target: ts.ScriptTarget.ES2022 });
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
    `${captureCallback('resetCapture')}; return resetCapture;`,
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

test('the focus effect resets only a finished photo', () => {
  for (const [uri, finished] of [['file:///a.jpg', true], ['file:///b.jpg', false], [null, false]]) {
    const calls = [];
    const submitted = { current: true };
    const run = new Function(
      'photo',
      'photoFinished',
      'releasePhoto',
      'resetCapture',
      'submitted',
      `${captureCallback('focus')}; return focus;`,
    )(uri ? { uri } : null, () => finished, (value) => calls.push(['release', value]), () => calls.push(['reset']), submitted);
    run();
    assert.equal(submitted.current, false, 'the focus effect did not re-arm identify');
    assert.deepEqual(calls, finished ? [['release', uri], ['reset']] : [], `${uri} finished=${finished}`);
  }
});

test('capture journals the pick, discards the previous photo and sweeps; handoff no longer clears the photo', () => {
  const capture = source('(tabs)/index.tsx');
  const camera = capture.slice(capture.indexOf('async function takePhoto'), capture.indexOf('async function choosePhoto'));
  const library = capture.slice(capture.indexOf('async function choosePhoto'), capture.indexOf('function retake'));
  for (const [body, launch] of [[camera, 'launchCameraAsync'], [library, 'launchImageLibraryAsync']]) {
    assert.ok(body.includes(launch), `${launch} not found`);
    assert.match(flat(body), /recordPicked\(result\.assets\[0\]\.uri\); discardPhoto\(photo\?\.uri\); sweepPhotoCache\(\[result\.assets\[0\]\.uri\]\);/);
  }
  const identify = flat(capture).slice(flat(capture).indexOf('function identify()'), flat(capture).indexOf('const located ='));
  assert.doesNotMatch(identify, /setPhoto\(null\)/);
  assert.match(flat(source('_layout.tsx')), /useEffect\(\(\) => \{ loadJournal\(\); sweepPhotoCache\(\); \}, \[\]\)/);
});

test('a delete that throws keeps the journal entry, and a file that is already gone drops it', async () => {
  underExpoGo();
  try {
    await freshJournal();
    const file = picked(sharedPicker);
    photoModule.recordPicked(asUri(file));
    behaviour.failDelete = true;
    try {
      photoModule.discardPhoto(asUri(file));
    } finally {
      behaviour.failDelete = false;
    }
    await photoModule.flushJournal();
    assert.ok(existsSync(file));
    assert.deepEqual(journalOnDisk(), [basename(file)], 'a failed delete dropped the entry');
    unlinkSync(file);
    photoModule.discardPhoto(asUri(file));
    await photoModule.flushJournal();
    assert.deepEqual(journalOnDisk(), [], 'a file that is gone kept its entry');
  } finally {
    standalone();
  }
});

test('a refused uri never drops a journal entry', async () => {
  underExpoGo();
  try {
    const file = picked(sharedPicker);
    await freshJournal([asUri(file)]);
    const refused = `${asUri(file)}?x=1`;
    photoModule.discardPhoto(refused);
    photoModule.discardPhoto(null);
    await photoModule.flushJournal();
    assert.deepEqual(JSON.parse(readFileSync(documentJournal, 'utf8')), [asUri(file)]);
    photoModule.discardPhoto(asUri(file));
  } finally {
    standalone();
  }
});

test('a killed write cannot lose journal entries: a valid temp file is used and promoted', async () => {
  underExpoGo();
  try {
    const first = picked(sharedPicker);
    const second = picked(sharedPicker);
    const temp = `${documentJournal}.tmp`;
    rmSync(temp, { force: true });

    await freshJournal();
    writeFileSync(temp, JSON.stringify([asUri(first)]));
    rmSync(documentJournal, { force: true });
    photoModule.loadJournal();
    photoModule.discardPhoto(asUri(first));
    assert.equal(existsSync(first), false, 'a kill between remove and move lost the entry');
    await photoModule.flushJournal();
    assert.ok(existsSync(documentJournal), 'the temp journal was not promoted');
    assert.equal(existsSync(temp), false);

    const older = picked(sharedPicker);
    writeFileSync(documentJournal, JSON.stringify([asUri(older)]));
    writeFileSync(temp, JSON.stringify([asUri(older), asUri(second)]));
    photoModule.loadJournal();
    photoModule.discardPhoto(asUri(second));
    assert.equal(existsSync(second), false, 'the newer temp journal was ignored');
    await photoModule.flushJournal();

    writeFileSync(documentJournal, JSON.stringify([asUri(older)]));
    writeFileSync(temp, '["file:///half');
    photoModule.loadJournal();
    photoModule.discardPhoto(asUri(older));
    assert.equal(existsSync(older), false, 'a partial temp file hid a valid journal');

    const stranger = picked(sharedPicker);
    writeFileSync(documentJournal, '{broken');
    writeFileSync(temp, '[broken');
    photoModule.loadJournal();
    photoModule.discardPhoto(asUri(stranger));
    photoModule.sweepPhotoCache();
    assert.ok(existsSync(stranger), 'two corrupt files were read as something to sweep');
    unlinkSync(stranger);
    rmSync(temp, { force: true });
  } finally {
    standalone();
  }
});

test('a normalised uri that escapes the allowlist is refused even though the raw uri passes', () => {
  const inside = picked(pickerDir);
  const outside = picked(elsewhere);
  const raw = asUri(inside);
  behaviour.normalize = (uri) => (uri === raw ? asUri(outside) : uri);
  try {
    photoModule.discardPhoto(raw);
  } finally {
    behaviour.normalize = null;
  }
  assert.ok(existsSync(outside), 'a normalised path outside the cache was deleted');
  assert.ok(existsSync(inside));
  photoModule.discardPhoto(raw);
  assert.equal(existsSync(inside), false);
});

test('an Expo Go style root that is not under Library/Caches gets no extra root', async () => {
  const root = join(sandbox, 'Library', 'Other');
  const scopedOther = join(root, 'ExponentExperienceData', '@anonymous', 'proj');
  const shared = join(root, 'ImagePicker');
  mkdirSync(scopedOther, { recursive: true });
  mkdirSync(shared, { recursive: true });
  fsStub.Paths.cache.uri = `${asUri(scopedOther)}/`;
  try {
    const file = picked(shared);
    await freshJournal([asUri(file)]);
    photoModule.recordPicked(asUri(file));
    photoModule.discardPhoto(asUri(file));
    photoModule.sweepPhotoCache();
    assert.ok(existsSync(file), 'a root outside Library/Caches was accepted');
    unlinkSync(file);
  } finally {
    standalone();
  }
});

test('a journal longer than the cap is cut to the newest 20 entries on load', async () => {
  underExpoGo();
  try {
    const files = Array.from({ length: 30 }, () => picked(sharedPicker));
    await freshJournal(files.map(asUri));
    for (const file of files) {
      photoModule.discardPhoto(asUri(file));
    }
    assert.ok(files.slice(0, 10).every((file) => existsSync(file)), 'entries beyond the cap were honoured');
    assert.ok(files.slice(10).every((file) => !existsSync(file)));
    for (const file of files.slice(0, 10)) {
      unlinkSync(file);
    }
  } finally {
    standalone();
  }
});

test('discardPhoto releases the hold even when the delete fails, so a later sweep can reach the file', () => {
  const file = picked(pickerDir);
  photoModule.holdPhoto(asUri(file));
  behaviour.failDelete = true;
  try {
    photoModule.discardPhoto(asUri(file));
  } finally {
    behaviour.failDelete = false;
  }
  assert.ok(existsSync(file));
  photoModule.sweepPhotoCache();
  assert.equal(existsSync(file), false, 'the hold survived the discard');
});

const PICKER_EXTENSIONS = ['jpg', 'jpeg', 'png', 'heic', 'webp', 'gif', 'bmp', 'tiff', 'avif'];
const OTHER_EXTENSIONS = ['txt', 'json', 'db', 'mov', 'mp4', 'heif', 'dng', 'svg', 'jpg.txt'];

test('every extension the picker can write is accepted, in the scoped folders and in the journal', async () => {
  underExpoGo();
  try {
    await freshJournal();
    for (const extension of PICKER_EXTENSIONS.flatMap((name) => [name, name.toUpperCase()])) {
      const scopedFile = picked(scopedPicker, extension);
      photoModule.discardPhoto(asUri(scopedFile));
      assert.equal(existsSync(scopedFile), false, `scoped .${extension}`);
      const shared = picked(sharedPicker, extension);
      photoModule.recordPicked(asUri(shared));
      photoModule.discardPhoto(asUri(shared));
      assert.equal(existsSync(shared), false, `journaled .${extension}`);
    }
  } finally {
    standalone();
  }
});

test('a non-picker extension or a name with no extension is refused, even when journaled', async () => {
  underExpoGo();
  try {
    const kept = [];
    for (const extension of OTHER_EXTENSIONS) {
      kept.push(picked(scopedPicker, extension), picked(sharedPicker, extension));
    }
    kept.push(cacheFile(uuid(), scopedPicker), cacheFile(uuid(), sharedPicker), cacheFile(`${uuid()}.`, sharedPicker));
    await freshJournal(kept.map(asUri));
    for (const file of kept) {
      photoModule.recordPicked(asUri(file));
      photoModule.discardPhoto(asUri(file));
    }
    photoModule.sweepPhotoCache();
    for (const file of kept) {
      assert.ok(existsSync(file), `${file} was deleted`);
      unlinkSync(file);
    }
  } finally {
    standalone();
  }
});

test('refusing a uri never empties the journal, even when its file name matches an entry', async () => {
  underExpoGo();
  try {
    const live = picked(sharedPicker);
    await freshJournal([basename(live)]);
    const nestedScoped = join(scopedCache, 'sub');
    mkdirSync(nestedScoped, { recursive: true });
    const name = basename(live);
    for (const uri of [`${asUri(sharedPicker)}//${name}`, `content://media/external/${name}`, `${asUri(nestedScoped)}/${name}`, `${asUri(scopedCache)}/ImagePicker/sub/${name}`]) {
      photoModule.discardPhoto(uri);
    }
    await photoModule.flushJournal();
    assert.deepEqual(JSON.parse(readFileSync(documentJournal, 'utf8')), [name], 'a refused uri dropped the live entry');
    assert.ok(existsSync(live));
    photoModule.discardPhoto(asUri(live));
    assert.equal(existsSync(live), false, 'the live copy can no longer be deleted');
  } finally {
    standalone();
  }
});

test('a journaled copy whose normalised uri is refused keeps its journal entry and its file', async () => {
  underExpoGo();
  try {
    const file = picked(sharedPicker);
    const outside = picked(elsewhere);
    await freshJournal([basename(file)]);
    const raw = asUri(file);
    behaviour.normalize = (uri) => (uri === raw ? asUri(outside) : uri);
    try {
      photoModule.discardPhoto(raw);
    } finally {
      behaviour.normalize = null;
    }
    await photoModule.flushJournal();
    assert.ok(existsSync(file), 'the journaled file was deleted');
    assert.ok(existsSync(outside), 'a file outside the cache was deleted');
    assert.deepEqual(journalOnDisk(), [basename(file)], 'a refused normalised uri dropped the entry');
    photoModule.discardPhoto(raw);
    assert.equal(existsSync(file), false);
    unlinkSync(outside);
  } finally {
    standalone();
  }
});

test('a journal that lists one name several times loads it once, in first-seen order', async () => {
  underExpoGo();
  try {
    const first = picked(sharedPicker);
    const second = picked(sharedPicker);
    await freshJournal([basename(second), asUri(first), basename(second), basename(first), basename(second)]);
    assert.deepEqual(photoModule.loadJournal(), [basename(second), basename(first)]);
    photoModule.discardPhoto(asUri(first));
    photoModule.discardPhoto(asUri(second));
  } finally {
    standalone();
  }
});

test('with more than 20 entries and repeats, the 20 newest distinct names load in first-seen order', async () => {
  underExpoGo();
  try {
    const names = Array.from({ length: 22 }, () => `${uuid()}.jpg`);
    await freshJournal([...names, names[0], names[1], names[0]]);
    const loaded = photoModule.loadJournal();
    assert.equal(loaded.length, 20);
    assert.deepEqual(loaded, names.slice(2));
  } finally {
    standalone();
  }
});

test('a raw uri the guard refuses stays refused even when normalising would turn it into an allowed one', () => {
  const inside = picked(pickerDir);
  const raw = `${asUri(inside)}?x=1`;
  behaviour.normalize = (uri) => (uri === raw ? asUri(inside) : uri);
  try {
    photoModule.discardPhoto(raw);
  } finally {
    behaviour.normalize = null;
  }
  assert.ok(existsSync(inside), 'the raw check was bypassed by the normalised one');
  photoModule.discardPhoto(asUri(inside));
});

const pickerNames = {
  short: '0b9c1a52-7d3e-4c1f-9a8b-1f2e3d4c5b6.jpg',
  long: '0b9c1a52-7d3e-4c1f-9a8b-1f2e3d4c5b6a7.jpg',
  letter: '0b9c1a52-7d3e-4c1f-9a8b-1f2e3d4c5b6g.jpg',
  prefixed: 'x0b9c1a52-7d3e-4c1f-9a8b-1f2e3d4c5b6a.jpg',
  suffixed: '0b9c1a52-7d3e-4c1f-9a8b-1f2e3d4c5b6a.jpg.jpg',
  dashless: '0b9c1a527d3e4c1f9a8b1f2e3d4c5b6a.jpg',
  spaced: '0b9c1a52-7d3e-4c1f-9a8b-1f2e3d4c5b6a .jpg',
  misplaced: '0b9c1a527-d3e-4c1f-9a8b-1f2e3d4c5b6a.jpg',
  shifted: '0b9c1a52-7d3e4-c1f-9a8b-1f2e3d4c5b6a.jpg',
};

test('a name that is almost a UUID is refused in every allowed folder', async () => {
  underExpoGo();
  try {
    const files = [];
    for (const dir of [pickerDir, resizedDir, scopedPicker, sharedPicker]) {
      for (const name of Object.values(pickerNames)) {
        files.push(cacheFile(name, dir));
      }
    }
    await freshJournal(files.map(asUri));
    for (const file of files) {
      photoModule.recordPicked(asUri(file));
      photoModule.discardPhoto(asUri(file));
    }
    photoModule.sweepPhotoCache();
    for (const file of files) {
      assert.ok(existsSync(file), `${file} was deleted`);
    }
    for (const file of new Set(files)) {
      rmSync(file, { force: true });
    }
  } finally {
    standalone();
  }
});

test('a journal entry survives the data container moving, because only the name is stored', async () => {
  underExpoGo();
  try {
    await freshJournal();
    const name = `${uuid()}.jpg`;
    const before = cacheFile(name, sharedPicker);
    photoModule.recordPicked(asUri(before));
    await photoModule.flushJournal();
    assert.deepEqual(journalOnDisk(), [name]);
    const movedCaches = join(sandbox, 'moved', 'Library', 'Caches');
    const movedScoped = join(movedCaches, 'ExponentExperienceData', '@anonymous', 'proj');
    const movedShared = join(movedCaches, 'ImagePicker');
    mkdirSync(movedScoped, { recursive: true });
    mkdirSync(movedShared, { recursive: true });
    unlinkSync(before);
    const after = cacheFile(name, movedShared);
    fsStub.Paths.cache.uri = `${asUri(movedScoped)}/`;
    photoModule.loadJournal();
    photoModule.sweepPhotoCache();
    assert.equal(existsSync(after), false, 'a moved container left the picker copy behind');
  } finally {
    standalone();
  }
});

test('old absolute journal entries are read by name, and a bad name is dropped', async () => {
  underExpoGo();
  try {
    const kept = picked(sharedPicker);
    const bystander = picked(elsewhere);
    await freshJournal([asUri(kept), `file:///old/container/Library/Caches/ImagePicker/${basename(bystander)}`, 'file:///old/ImagePicker/notes.txt', `${uuid()}.jpg`, 42, null]);
    photoModule.sweepPhotoCache();
    await photoModule.flushJournal();
    assert.equal(existsSync(kept), false, 'an old absolute entry was not honoured');
    assert.ok(existsSync(bystander), 'a file outside the shared folder was reached through an old entry');
    for (const entry of journalOnDisk() ?? []) {
      assert.match(entry, /^[0-9a-f-]{36}\.jpg$/, 'the journal kept something that is not a bare name');
    }
    unlinkSync(bystander);
  } finally {
    standalone();
  }
});

const androidCaches = [
  ['double-encoded', '%40anonymous%2Fslug-0'],
  ['decoded', '@anonymous/slug-1'],
];

for (const [label, folder] of androidCaches) {
  test(`Android Expo Go style cache (${label}): delete and sweep work and the refusals still hold`, () => {
    const root = join(sandbox, `android-${label}`, folder);
    const picker = join(root, 'ImagePicker');
    const manip = join(root, 'ImageManipulator');
    mkdirSync(picker, { recursive: true });
    mkdirSync(manip, { recursive: true });
    const cacheForm = `${asUri(root)}/`;
    assert.ok(label === 'double-encoded' ? cacheForm.includes('%2540anonymous%252F') : cacheForm.includes('%40anonymous%2F') || cacheForm.includes('@anonymous'));
    fsStub.Paths.cache.uri = cacheForm;
    try {
      const delivered = cacheFile(`${uuid()}.jpeg`, picker);
      photoModule.discardPhoto(`${cacheForm}ImagePicker/${basename(delivered)}`);
      assert.equal(existsSync(delivered), false, 'the picker copy was not deleted');
      const resized = cacheFile(`${uuid()}.jpg`, manip);
      const stale = cacheFile(`${uuid()}.png`, picker);
      const live = cacheFile(`${uuid()}.jpg`, picker);
      photoModule.holdPhoto(`${cacheForm}ImagePicker/${basename(live)}`);
      photoModule.sweepPhotoCache();
      assert.equal(existsSync(resized), false, 'the sweep did not reach the resized file');
      assert.equal(existsSync(stale), false, 'the sweep did not reach the stale picker file');
      assert.ok(existsSync(live), 'the sweep deleted a held file');
      const outside = cacheFile(`${uuid()}.jpg`, elsewhere);
      const safe = cacheFile(`${uuid()}.jpg`, picker);
      const id = basename(safe);
      for (const uri of [
        `${cacheForm}ImagePicker/../${basename(outside)}`,
        `${cacheForm}ImagePicker/%2e%2e/%2e%2e/elsewhere/${basename(outside)}`,
        `${cacheForm}ImagePicker//${id}`,
        `${cacheForm}ImagePicker/${id}?x=1`,
        `${cacheForm}ImagePicker/${id}#x`,
        `${cacheForm}ImagePicker/\t${id}`,
        `${cacheForm}ImagePicker/${id}\\x`,
        `${cacheForm}ImagePicker/${id}%00`,
        asUri(outside),
      ]) {
        photoModule.discardPhoto(uri);
      }
      assert.ok(existsSync(safe), 'a refusal let a delete through');
      assert.ok(existsSync(outside), 'a file outside the cache was deleted');
      photoModule.discardPhoto(`${cacheForm}ImagePicker/${id}`);
      photoModule.discardPhoto(`${cacheForm}ImagePicker/${basename(live)}`);
      assert.equal(existsSync(safe), false);
    } finally {
      standalone();
    }
  });
}

test('a standalone cache never takes a root from the parent of Paths.cache', async () => {
  const parent = join(sandbox, 'standalone', 'Library', 'Caches');
  const own = join(parent, 'proj');
  const neighbour = join(parent, 'ImagePicker');
  mkdirSync(own, { recursive: true });
  mkdirSync(neighbour, { recursive: true });
  fsStub.Paths.cache.uri = `${asUri(own)}/`;
  try {
    const file = picked(neighbour);
    await freshJournal([asUri(file), basename(file)]);
    photoModule.recordPicked(asUri(file));
    photoModule.discardPhoto(asUri(file));
    photoModule.sweepPhotoCache();
    assert.ok(existsSync(file), 'a root derived from the parent of Paths.cache deleted a neighbour');
    unlinkSync(file);
  } finally {
    standalone();
  }
});

test('a temp journal that is valid JSON but not an array does not hide a valid main journal', async () => {
  underExpoGo();
  try {
    const file = picked(sharedPicker);
    const temp = `${documentJournal}.tmp`;
    await freshJournal([basename(file)]);
    for (const text of ['{"a":1}', '"x"', '42', 'null']) {
      writeFileSync(temp, text);
      photoModule.loadJournal();
      photoModule.discardPhoto(asUri(file));
      assert.equal(existsSync(file), false, `${text} hid the main journal`);
      writeFileSync(file, 'pixels');
    }
    unlinkSync(file);
    rmSync(temp, { force: true });
  } finally {
    standalone();
  }
});

test('a valid temp journal is promoted to the main journal on its own', async () => {
  underExpoGo();
  try {
    const file = picked(sharedPicker);
    const temp = `${documentJournal}.tmp`;
    await freshJournal();
    rmSync(documentJournal, { force: true });
    writeFileSync(temp, JSON.stringify([basename(file)]));
    photoModule.loadJournal();
    await photoModule.flushJournal();
    assert.deepEqual(journalOnDisk(), [basename(file)], 'the temp journal was not promoted');
    assert.equal(existsSync(temp), false, 'the temp journal was left behind');
    photoModule.discardPhoto(asUri(file));
  } finally {
    standalone();
  }
});

test('the sweep matches keep and held by name, so a differently spelled uri cannot get a live photo swept', () => {
  standalone();
  behaviour.listAsPrivate = true;
  try {
    const kept = picked();
    const live = picked();
    photoModule.holdPhoto(`file:///private${asUri(live).slice('file://'.length)}`);
    photoModule.sweepPhotoCache([`file:///private${asUri(kept).slice('file://'.length)}`]);
    assert.ok(existsSync(kept), 'a keep spelled differently was swept');
    assert.ok(existsSync(live), 'a hold spelled differently was swept');
    photoModule.discardPhoto(asUri(kept));
    photoModule.discardPhoto(asUri(live));
  } finally {
    behaviour.listAsPrivate = false;
  }
  photoModule.sweepPhotoCache();
});

test('identify() cannot hand off twice for one photo, and the focus effect re-arms it', () => {
  const calls = [];
  const submitted = { current: false };
  const identify = new Function(
    'photo',
    'blockedReason',
    'editingRef',
    'location',
    'language',
    'note',
    'router',
    'handOff',
    'submitted',
    `${captureCallback('identify')}; return identify;`,
  )(
    { uri: 'file:///p.jpg', assetId: 'a' },
    null,
    { current: false },
    { kind: 'idle' },
    'en',
    ' x ',
    { navigate: (value) => calls.push(value) },
    () => 'token',
    submitted,
  );
  identify();
  identify();
  assert.equal(calls.length, 1, 'a double tap pushed two Results');
  submitted.current = false;
  identify();
  assert.equal(calls.length, 2);
});

test('the picker quality stays below 1, so iOS never keeps a source extension the allowlist refuses', () => {
  const capture = source('(tabs)/index.tsx');
  const quality = capture.match(/const CAMERA_OPTIONS[^;]*quality: ([0-9.]+)/);
  assert.ok(quality, 'no quality in CAMERA_OPTIONS');
  assert.ok(Number(quality[1]) < 1);
  assert.match(capture, /const LIBRARY_OPTIONS[^;]*\.\.\.CAMERA_OPTIONS/);
  const library = capture.match(/const LIBRARY_OPTIONS[^;]*;/);
  assert.ok(library, 'no LIBRARY_OPTIONS');
  assert.doesNotMatch(library[0], /quality/, 'LIBRARY_OPTIONS overrides the CAMERA_OPTIONS quality');
  assert.match(capture, /launchImageLibraryAsync\(LIBRARY_OPTIONS\)/, 'the library call must pass LIBRARY_OPTIONS itself, with no override');
  assert.doesNotMatch(capture, /launch(?:ImageLibrary|Camera)Async\((?!LIBRARY_OPTIONS\)|CAMERA_OPTIONS\))/, 'a picker call passes options other than the pinned constants');
});

test('an old absolute journal entry is trusted only as a file uri inside Library/Caches/ImagePicker', async () => {
  underExpoGo();
  try {
    const target = picked(sharedPicker);
    const name = basename(target);
    await freshJournal([
      `file:///old/container/Documents/${name}`,
      `content://media/external/Library/Caches/ImagePicker/${name}`,
      `../../Library/Caches/ImagePicker/${name}`,
      `file:///old/Library/Caches/ImagePicker/../../Documents/${name}`,
      `https://example.org/Library/Caches/ImagePicker/${name}`,
    ]);
    photoModule.sweepPhotoCache();
    assert.ok(existsSync(target), 'an untrusted old entry was honoured');
    const later = picked(sharedPicker);
    photoModule.recordPicked(asUri(later));
    await photoModule.flushJournal();
    assert.deepEqual(journalOnDisk(), [basename(later)], 'an untrusted entry was kept in the journal');
    photoModule.discardPhoto(asUri(later));
    await freshJournal([`file:///old/container/Library/Caches/ImagePicker/${name}`]);
    photoModule.sweepPhotoCache();
    assert.equal(existsSync(target), false, 'a proper old entry was not honoured');
  } finally {
    standalone();
  }
});

test('identify() stays usable when the navigation throws', () => {
  const submitted = { current: false };
  let boom = true;
  const identify = new Function(
    'photo',
    'blockedReason',
    'editingRef',
    'location',
    'language',
    'note',
    'router',
    'handOff',
    'submitted',
    `${captureCallback('identify')}; return identify;`,
  )(
    { uri: 'file:///p.jpg', assetId: 'a' },
    null,
    { current: false },
    { kind: 'idle' },
    'en',
    '',
    {
      navigate: () => {
        if (boom) {
          throw new Error('navigate failed');
        }
      },
    },
    () => 'token',
    submitted,
  );
  assert.throws(() => identify(), /navigate failed/);
  assert.equal(submitted.current, false, 'a failed navigation left Identify dead');
  boom = false;
  identify();
  assert.equal(submitted.current, true);
});
