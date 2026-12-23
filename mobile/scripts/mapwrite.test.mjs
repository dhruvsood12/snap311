import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { appModule, fixture, stubModule } from './appModules.mjs';
import { FIXTURE, FIXTURE_DRAFT, FIXTURE_REQUEST_ID, fixtureText } from './mapSaveFixture.mjs';
import { labels, renderApp, shownText } from './renderApp.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');
const ROOT = join(HERE, '..', '..');
const API = 'https://api.example.test';
const HEX32 = /^[0-9a-f]{32}$/;
const source = (path) => readFileSync(join(SRC, path), 'utf8');

const types = await appModule('api/types.ts');
const unusedApi = new Proxy({}, { get: (_, name) => () => assert.fail(`the render called api.${String(name)}`) });
stubModule('../api', { ...types, api: unusedApi, usingMock: false });

const { httpApi } = await appModule('api/http.ts');
const mapWrite = await appModule('mapWrite.ts');
const mapSave = await appModule('mapSave.ts');
const texts = await appModule('a11yText.ts');
const store = await appModule('plusOnes.ts');
const plusOneWrite = await appModule('plusOneWrite.ts');

const DRAFT = {
  category: 'graffiti',
  display_name: 'Graffiti',
  agency: 'PW - Graffiti',
  lat: 37.7651234,
  lng: -122.4194567,
  address: null,
  location_source: 'photo',
  language: 'es',
  title_en: '',
  model_label: 'graffiti',
  submitted_label: 'graffiti',
  confidence: 0.81,
  chosen_by: 'model',
  agrees_with_classifier: true,
  model_version: 'ens2-siglip2-dinov2-s13',
};

const SAVE_KEYS = [
  'request_id', 'category', 'display_name', 'agency', 'lat', 'lng', 'location_source', 'language', 'model_label', 'confidence',
  'chosen_by', 'agrees_with_classifier', 'model_version', 'submitted_label',
];

function answer(status, body, headers = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: async () => JSON.parse(text),
  };
}

function server(reply) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const call = { url: String(url), init, body: JSON.parse(init.body) };
    calls.push(call);
    return reply(call, calls.length);
  };
  return calls;
}

const neverAnswers = (call) =>
  new Promise((_, reject) => call.init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));

async function withTimeoutsAtOnce(run) {
  const real = globalThis.setTimeout;
  const asked = [];
  globalThis.setTimeout = (fn, ms, ...rest) => {
    asked.push(ms);
    return real(fn, ms === mapWrite.MAP_WRITE_TIMEOUT_MS ? 0 : ms, ...rest);
  };
  try {
    await run();
  } finally {
    globalThis.setTimeout = real;
  }
  return asked;
}

function inner(path, outer, name) {
  const text = source(path);
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const scope = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === outer);
  assert.ok(scope, `no ${outer} in ${path}`);
  const fn = find(scope, (node) => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(fn, `no ${name} in ${outer}`);
  return ts.transpile(fn.getText(file), { target: ts.ScriptTarget.ES2022 });
}

function addToMap({ draft = DRAFT, state = 'idle', run = null, sending = { current: false }, api = httpApi(API) } = {}) {
  const outcomes = [];
  const press = new Function(
    'sending', 'restored', 'remounted', 'draft', 'run', 'state', 'setWaiting', 'onState', 'api',
    'draftKey', 'newRequestId', 'saveBody', 'saveProblem', 'waitWords', 'writeWait',
    `${inner('components/AddToMap.tsx', 'AddToMap', 'add')}; return add;`,
  )(
    sending, { current: true }, { current: true }, draft, run, state, () => {}, (next, current) => outcomes.push([next, current]), api,
    mapWrite.draftKey, mapWrite.newRequestId, mapWrite.saveBody, mapSave.saveProblem, mapSave.waitWords, mapSave.writeWait,
  );
  return { press, outcomes, last: () => outcomes.at(-1) };
}

function plusOne(reportId) {
  const states = [];
  const busy = [];
  const js = `${inner('components/ClusterCard.tsx', 'PlusOne', 'follow')}\n${inner('components/ClusterCard.tsx', 'PlusOne', 'add')}`;
  const add = new Function(
    'reportId', 'sendPlusOne', 'setState', 'setBusy', 'trackPlusOne', 'plusOneProblem', 'markPlusOneGone', 'plusOnePending', 'plusOneAnswered',
    'plusOneBusyText', `${js}\nreturn add;`,
  )(
    reportId, plusOneWrite.sendPlusOne, (state) => states.push(state), (text) => busy.push(text), store.trackPlusOne, mapSave.plusOneProblem,
    store.markPlusOneGone, store.plusOnePending, plusOneWrite.plusOneAnswered, plusOneWrite.plusOneBusyText,
  );
  return { add, states, busy };
}

test('Add to map sends our server only the rounded point: 37.765 and -122.419 as JSON, with no address or title', async () => {
  const calls = server(() => answer(200, { id: 'j57pin0000000000a' }));
  const tap = addToMap();
  await tap.press();
  assert.equal(calls.length, 1, 'one tap, one request');
  const [call] = calls;
  assert.equal(call.url, `${API}/map/save`);
  assert.equal(call.init.method, 'POST');
  assert.deepEqual(call.init.headers, { 'Content-Type': 'application/json' });
  assert.ok(call.init.signal, 'the request has a timeout');
  assert.equal(typeof call.init.body, 'string');
  assert.equal(call.body.lat, 37.765);
  assert.equal(call.body.lng, -122.419);
  assert.ok(!('address' in call.body) && !('title_en' in call.body), 'no address and no title go out');
  assert.deepEqual(Object.keys(call.body), SAVE_KEYS, 'only the fields /map/save takes');
  assert.match(call.body.request_id, HEX32);
  assert.doesNotMatch(call.init.body, /37\.7651|122\.4194|address|title_en/);
  assert.equal(tap.last()[0], 'saved');
});

test('the app and the server round with one table: roundCoord gives every answer in the shared fixture, never -0', () => {
  const table = fixture('roundCoord.json');
  assert.ok(table.cases.length >= 20);
  for (const [value, rounded] of table.cases) {
    assert.equal(mapWrite.roundCoord(value), rounded, String(value));
    assert.ok(!Object.is(mapWrite.roundCoord(value), -0), `${value} rounds to 0, not -0`);
  }
  for (const value of [-122.4195, 37.7655, 37.765, 0.0005, -0.0005]) {
    assert.ok(table.cases.some(([given]) => given === value), `the table has ${value}`);
  }
  const convex = readFileSync(join(ROOT, 'convex', 'functions', 'reports.ts'), 'utf8');
  assert.match(convex, /export function roundCoord\(value: number\) \{\s*return Math\.round\(value \* 1000\) \/ 1000 \|\| 0;\s*\}/, 'Convex stores points by the same rule');
});

test("the app's exact save body is the fixture the Python test posts to the real routes, byte for byte, built by saveBody", async () => {
  assert.equal(readFileSync(FIXTURE, 'utf8'), await fixtureText(), 'regenerate with: node scripts/mapSaveFixture.mjs');
  const body = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  assert.equal(body.request_id, FIXTURE_REQUEST_ID);
  assert.deepEqual([FIXTURE_DRAFT.lat, FIXTURE_DRAFT.lng], [37.7651234, -122.4194567], 'the draft is off the grid');
  assert.ok('address' in FIXTURE_DRAFT && 'title_en' in FIXTURE_DRAFT, 'the draft carries what the builder must drop');
  assert.deepEqual([body.lat, body.lng], [37.765, -122.419]);
  assert.ok(!('address' in body) && !('title_en' in body));
  const python = readFileSync(join(ROOT, 'serve', 'tests', 'test_map_write.py'), 'utf8');
  assert.ok(python.includes('"mapSaveBody.json"') && python.includes('contract_client.post("/map/save", content=raw'), 'the Python test posts this file to the real app');
});

test('a timeout, then Retry add to map, sends the same request id, so a pin that was saved while the answer was lost comes back as the same pin', async () => {
  const pins = new Map();
  let lost = true;
  const calls = server((call) => {
    if (!pins.has(call.body.request_id)) {
      pins.set(call.body.request_id, `j57pin${String(pins.size).padStart(11, '0')}`);
    }
    if (lost) {
      lost = false;
      return neverAnswers(call);
    }
    return answer(200, { id: pins.get(call.body.request_id) });
  });
  const first = addToMap();
  const asked = await withTimeoutsAtOnce(() => first.press());
  assert.ok(asked.includes(mapWrite.MAP_WRITE_TIMEOUT_MS), 'the save waits MAP_WRITE_TIMEOUT_MS before giving up');
  const [failed, lostRun] = first.last();
  assert.equal(failed, 'failed', 'a timeout offers Retry');
  assert.equal(pins.size, 1, 'the map did save it');
  const retry = addToMap({ state: failed, run: lostRun });
  await retry.press();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.request_id, calls[0].body.request_id, 'Retry carries the same request id');
  assert.equal(retry.last()[1].requestId, lostRun.requestId);
  assert.equal(retry.last()[0], 'saved');
  assert.equal(pins.size, 1, 'still one pin');
});

test('a busy map or a failed save keeps the id for Retry; a new draft, a new report or a tap after a definite answer gets a new id', async () => {
  const calls = server((call, n) => (n === 1 ? answer(429, { error: 'rate_limited', detail: 'the map is busy, try again in a minute' }) : answer(200, { id: 'j57pin0000000000b' })));
  const first = addToMap();
  await first.press();
  const [busy, busyRun] = first.last();
  assert.equal(busy, 'busy');
  await addToMap({ state: busy, run: busyRun }).press();
  assert.equal(calls[1].body.request_id, calls[0].body.request_id, 'Retry after a busy map reuses the id');

  const changed = { ...DRAFT, city_open_nearby: 3 };
  await addToMap({ draft: changed, state: busy, run: busyRun }).press();
  assert.notEqual(calls[2].body.request_id, calls[0].body.request_id, 'new content gets a new id');

  await addToMap({ state: 'idle', run: null }).press();
  assert.notEqual(calls[3].body.request_id, calls[0].body.request_id, 'a new report gets a new id');

  server(() => answer(422, { error: 'map_rejected', detail: 'the map did not accept this report' }));
  const refused = addToMap();
  await refused.press();
  const [rejected, refusedRun] = refused.last();
  assert.equal(rejected, 'rejected');
  const after = server(() => answer(200, { id: 'j57pin0000000000c' }));
  await addToMap({ state: rejected, run: refusedRun }).press();
  assert.notEqual(after[0].body.request_id, refusedRun.requestId, 'a refused write is a definite answer, so its id is not used again');
});

test('two quick taps on Add to map send one request', async () => {
  let release;
  const calls = server(() => new Promise((resolve) => {
    release = () => resolve(answer(200, { id: 'j57pin0000000000d' }));
  }));
  const sending = { current: false };
  const tap = addToMap({ sending });
  const first = tap.press();
  const second = addToMap({ sending }).press();
  await second;
  assert.equal(calls.length, 1, 'the second tap does not start a second save');
  release();
  await first;
  assert.equal(calls.length, 1);
  assert.equal(sending.current, false, 'the button can save again after an answer');
});

test("the app waits longer for a map write than the API's worst case: TIMEOUT_S in serve/mapwrite.py plus 2 s for the area-name lookup", async () => {
  const python = readFileSync(join(ROOT, 'serve', 'mapwrite.py'), 'utf8');
  const apiSeconds = Number(python.match(/^TIMEOUT_S = (\d+)$/m)?.[1]);
  assert.equal(apiSeconds, 8);
  const AREA_NAME_S = 2;
  assert.ok(mapWrite.MAP_WRITE_TIMEOUT_MS / 1000 > apiSeconds + AREA_NAME_S, `${mapWrite.MAP_WRITE_TIMEOUT_MS / 1000} s must be more than ${apiSeconds + AREA_NAME_S} s`);
  server(neverAnswers);
  const api = httpApi(API);
  for (const call of [() => api.mapSave(mapWrite.saveBody(DRAFT, mapWrite.newRequestId())), () => api.mapConfirm(mapWrite.confirmBody('j57pin0000000000e', mapWrite.newRequestId()))]) {
    let thrown = null;
    const asked = await withTimeoutsAtOnce(async () => {
      thrown = await call().then(() => null, (error) => error);
    });
    assert.ok(asked.includes(mapWrite.MAP_WRITE_TIMEOUT_MS), 'both map writes use MAP_WRITE_TIMEOUT_MS');
    assert.match(thrown?.message ?? '', /didn't answer within 12 s/);
    assert.equal(mapSave.saveProblem(thrown), 'failed');
    assert.equal(mapSave.plusOneProblem(thrown), 'error');
  }
});

test('the outcome table: each answer maps to the agreed outcome, and only a busy map or a failure offers Retry', () => {
  const table = [
    ['save', 429, 'rate_limited', 'busy'],
    ['save', 429, 'caller_limited', 'limited'],
    ['save', 429, null, 'failed'],
    ['save', 422, 'map_rejected', 'rejected'],
    ['save', 422, 'encampment_not_mapped', 'rejected'],
    ['save', 422, 'something_new', 'failed'],
    ['save', 422, null, 'failed'],
    ['save', 400, 'bad_request', 'rejected'],
    ['save', 413, 'too_large', 'rejected'],
    ['save', 415, 'unsupported_media_type', 'rejected'],
    ['save', 503, 'map_unavailable', 'failed'],
    ['save', 404, 'not_found', 'failed'],
    ['save', 404, null, 'failed'],
    ['save', 500, null, 'failed'],
    ['save', 502, null, 'failed'],
    ['save', 200, null, 'failed'],
    ['confirm', 404, 'not_found', 'gone'],
    ['confirm', 404, null, 'failed'],
    ['confirm', 429, 'rate_limited', 'busy'],
    ['confirm', 429, 'caller_limited', 'limited'],
    ['confirm', 422, 'map_rejected', 'rejected'],
    ['confirm', 503, 'map_unavailable', 'failed'],
  ];
  for (const [op, status, error, outcome] of table) {
    assert.equal(mapSave.mapOutcome(op, { status, error }), outcome, `${op} ${status} ${error}`);
  }
  assert.equal(mapSave.mapOutcome('save', null), 'failed', 'a timeout or no network is a failure');
  const retry = ['busy', 'limited', 'rejected', 'gone', 'failed'].filter(mapSave.offersRetry);
  assert.deepEqual(retry, ['busy', 'failed']);
  assert.deepEqual(['busy', 'limited', 'rejected', 'gone', 'failed'].filter(mapSave.answered), ['rejected', 'gone'], 'only a refusal or a missing entry ends a write');
  const labelCode = source('components/AddToMap.tsx').match(/function buttonLabel\([^)]*\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(labelCode, 'AddToMap has buttonLabel()');
  const label = new Function(`${ts.transpile(labelCode)}; return buttonLabel;`)();
  for (const state of ['busy', 'limited', 'rejected', 'failed']) {
    assert.equal(label(state) === 'Retry add to map', retry.includes(state), state);
  }
  const python = readFileSync(join(ROOT, 'serve', 'mapwrite.py'), 'utf8');
  const sent = new Set([...python.matchAll(/"error": "([a-z_]+)"/g)].map(([, code]) => code));
  const known = new Set(table.map(([, , error]) => error).filter(Boolean));
  assert.ok(sent.size >= 9, [...sent].join());
  for (const code of sent) {
    assert.ok(known.has(code), `the app has an outcome for the server's ${code}`);
  }
});

test('the client reads the error code and Retry-After, and a 404 without {"error": "not_found"} is never "gone"', async () => {
  const api = httpApi(API);
  const body = mapWrite.confirmBody('j57pin0000000000f', mapWrite.newRequestId());
  const cases = [
    [answer(404, { error: 'not_found', detail: 'that report is not on the map' }), 'gone', 'error'],
    [answer(404, { detail: 'Not Found' }), 'failed', 'error'],
    [answer(404, '<html>Not Found</html>'), 'failed', 'error'],
    [answer(429, { error: 'rate_limited', detail: 'the map is busy, try again in 2 hours' }, { 'retry-after': '7200' }), 'busy', 'busy'],
    [answer(200, { confirmations: 'two' }), 'failed', 'error'],
    [answer(302, ''), 'failed', 'error'],
  ];
  for (const [reply, outcome, problem] of cases) {
    server(() => reply);
    const error = await api.mapConfirm(body).then(() => null, (thrown) => thrown);
    assert.ok(error instanceof types.MapWriteError, `${reply.status}: a MapWriteError`);
    assert.equal(mapSave.writeOutcome('confirm', error), outcome, `${reply.status} ${outcome}`);
    assert.equal(mapSave.plusOneProblem(error), problem);
  }
  server(() => answer(429, { error: 'caller_limited', detail: 'x' }, { 'retry-after': '300' }));
  const limited = await api.mapSave(mapWrite.saveBody(DRAFT, mapWrite.newRequestId())).then(() => null, (thrown) => thrown);
  assert.deepEqual([limited.status, limited.error, limited.retryAfter], [429, 'caller_limited', 300]);
  assert.equal(mapSave.saveProblem(limited), 'limited');
  assert.equal(mapSave.writeWait(limited), '5 minutes');
  assert.equal(mapWrite.retryAfterSeconds('Wed, 21 Oct 2026 07:28:00 GMT'), null, 'a date is not read as seconds');
  server(() => answer(200, { confirmations: 4 }));
  assert.deepEqual(await api.mapConfirm(body), { confirmations: 4 });
  server(() => answer(200, { id: 'j57pin0000000000g' }));
  assert.deepEqual(await api.mapSave(mapWrite.saveBody(DRAFT, mapWrite.newRequestId())), { id: 'j57pin0000000000g' });
});

test('the wait is put in words as the server words it, and a busy map without Retry-After waits a minute', () => {
  const python = readFileSync(join(ROOT, 'serve', 'tests', 'test_map_write.py'), 'utf8');
  const block = python.slice(python.indexOf('@pytest.mark.parametrize("seconds, words"'), python.indexOf('def test_the_wait_is_put_in_words'));
  const pairs = [...block.matchAll(/\((\d+), "([^"]+)"\)/g)].map(([, seconds, words]) => [Number(seconds), words]);
  assert.ok(pairs.length >= 7);
  for (const [seconds, words] of pairs) {
    assert.equal(mapSave.waitWords(seconds), words, String(seconds));
  }
  assert.equal(mapSave.waitWords(null), 'a minute');
  assert.equal(texts.mapBusyText(mapSave.waitWords(null)), 'The map is busy. Try again in a minute.');
  assert.equal(texts.mapBusyText(mapSave.waitWords(7200)), 'The map is busy. Try again in 2 hours.');
});

test('request ids are 32 lower-case hex digits, from crypto.getRandomValues when there is one and Math.random when not', () => {
  const ids = new Set();
  for (let i = 0; i < 500; i++) {
    ids.add(mapWrite.newRequestId());
    ids.add(mapWrite.newRequestId({}));
  }
  assert.equal(ids.size, 1000);
  for (const id of ids) {
    assert.match(id, HEX32);
  }
  assert.equal(mapWrite.newRequestId({ getRandomValues: (bytes) => bytes.fill(0xab) }), 'ab'.repeat(16));
  const random = Math.random;
  Math.random = () => 0.5;
  try {
    assert.equal(mapWrite.newRequestId({}), '80'.repeat(16), 'with no getRandomValues, Math.random fills the bytes');
  } finally {
    Math.random = random;
  }
});

test('a +1 double tap counts once', async () => {
  let release;
  const calls = server(() => new Promise((resolve) => {
    release = () => resolve(answer(200, { confirmations: 2 }));
  }));
  const card = plusOne('dbl-1');
  const first = card.add();
  const second = card.add();
  await second;
  assert.equal(calls.length, 1, 'the second tap follows the first +1 instead of sending another');
  release();
  await first;
  assert.deepEqual(card.states, ['saving', 'done']);
  assert.equal(store.plusOned('dbl-1'), true);
});

test('a +1 keeps its request id until the map answers: Retry after a timeout and a +1 after closing and reopening the card send the same id', async () => {
  const pins = new Map();
  let fails = 2;
  const calls = server((call) => {
    pins.set(call.body.request_id, (pins.get(call.body.request_id) ?? 0) + 1);
    if (fails > 0) {
      fails -= 1;
      return neverAnswers(call);
    }
    return answer(200, { confirmations: 5 });
  });
  const card = plusOne('keep-1');
  await withTimeoutsAtOnce(() => card.add());
  assert.deepEqual(card.states, ['saving', 'error']);
  await withTimeoutsAtOnce(() => card.add());
  assert.equal(calls[1].body.request_id, calls[0].body.request_id, 'Retry +1 sends the same id');
  const reopened = plusOne('keep-1');
  await reopened.add();
  assert.equal(calls[2].body.request_id, calls[0].body.request_id, 'the card was closed and opened again, and the +1 still sends the pending id');
  assert.deepEqual(calls.map((call) => call.body), calls.map(() => ({ id: 'keep-1', request_id: calls[0].body.request_id })), 'a +1 sends only the entry and the id');
  assert.match(calls[0].url, /^https:\/\/[^/]+\/map\/confirm$/, '+1 goes to our server, not to Convex');
  assert.deepEqual(calls[0].init.headers, { 'Content-Type': 'application/json' });
  assert.match(calls[0].body.request_id, HEX32);
  assert.deepEqual(reopened.states, ['saving', 'done']);
  assert.equal(pins.size, 1, 'one id for one +1, so the server counts it once');
  assert.notEqual(store.plusOneRequestId('keep-1', mapWrite.newRequestId), calls[0].body.request_id, 'after the map answered, the id is let go');
});

test('a +1 that found its entry gone or refused lets its id go; a busy map keeps it, and says the real wait', async () => {
  server(() => answer(404, { error: 'not_found', detail: 'that report is not on the map' }));
  const gone = plusOne('gone-9');
  await gone.add();
  assert.deepEqual(gone.states, ['saving', 'gone']);
  assert.equal(store.plusOneGone('gone-9'), true);

  const fastapi = server(() => answer(404, { detail: 'Not Found' }));
  const missing = plusOne('route-9');
  await missing.add();
  assert.deepEqual(missing.states, ['saving', 'error'], "a server without the routes answers FastAPI's own 404: that is a failure with Retry, never gone");
  assert.equal(store.plusOneGone('route-9'), false);
  assert.equal(store.plusOneRequestId('route-9', mapWrite.newRequestId), fastapi[0].body.request_id);

  const busy = server(() => answer(429, { error: 'rate_limited', detail: 'the map is busy, try again in 2 hours' }, { 'retry-after': '7200' }));
  const waiting = plusOne('busy-9');
  await waiting.add();
  assert.deepEqual(waiting.states, ['saving', 'busy']);
  assert.deepEqual(waiting.busy, ['The map is busy. Try again in 2 hours.'], 'the wait comes from Retry-After, not an assumed minute');
  assert.equal(store.plusOneRequestId('busy-9', mapWrite.newRequestId), busy[0].body.request_id);

  server(() => answer(429, { error: 'caller_limited', detail: 'x' }, { 'retry-after': '300' }));
  const limited = plusOne('limit-9');
  await limited.add();
  assert.deepEqual(limited.busy, [texts.mapLimitedText('5 minutes')], "a limited caller hears its own limit, not that the map is busy");

  const refused = server(() => answer(422, { error: 'map_rejected', detail: 'the map did not accept this report' }));
  const no = plusOne('no-9');
  await no.add();
  assert.deepEqual(no.states, ['saving', 'error']);
  assert.notEqual(store.plusOneRequestId('no-9', mapWrite.newRequestId), refused[0].body.request_id, 'a refusal is a definite answer');
});

test('no reports:save or reports:confirm reference, and no Convex mutation, is left anywhere in mobile/src', () => {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        walk(path);
      } else if (/\.(ts|tsx|js|json)$/.test(name)) {
        files.push(path);
      }
    }
  };
  walk(SRC);
  assert.ok(files.length > 40);
  for (const path of files) {
    const text = readFileSync(path, 'utf8');
    assert.doesNotMatch(text, /reports:(save|confirm)\b/, path);
    assert.doesNotMatch(text, /\buseMutation\b|makeFunctionReference<'mutation'/, path);
  }
});

test('render: a limited caller and a refusal get no Retry; a busy map and a failure keep it, and busy says the real wait', async () => {
  const run = { started: 0, settled: true, noted: false, key: '', requestId: '0'.repeat(32), wait: '2 hours' };
  const shown = async (state) => {
    const html = await renderApp('components/AddToMap.tsx', 'AddToMap', { draft: DRAFT, state, heard: true, run, onState() {}, onHeard() {}, say() {} });
    return { labels: labels(html), text: shownText(html) };
  };
  const busy = await shown('busy');
  assert.ok(busy.labels.includes('Retry add to map'));
  assert.ok(busy.text.includes('The map is busy. Try again in 2 hours.'));
  assert.ok((await shown('failed')).labels.includes('Retry add to map'));
  for (const state of ['limited', 'rejected']) {
    const page = await shown(state);
    assert.deepEqual(page.labels, [], `${state}: no button`);
  }
  assert.equal((await shown('limited')).text, texts.mapSaveLimitedText('2 hours'));
  assert.ok((await shown('idle')).labels.includes('Add to map'));
});
