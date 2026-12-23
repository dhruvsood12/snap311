import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { appModule, fixture, stubModule } from './appModules.mjs';
import { FIXTURE, FIXTURE_DRAFT, FIXTURE_REQUEST_ID, fixtureText } from './mapSaveFixture.mjs';
import { labels, renderApp, shownText } from './renderApp.mjs';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const ROOT = join(SRC, '..', '..');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const API = 'https://api.example.test';
const HEX32 = /^[0-9a-f]{32}$/;

const types = await appModule('api/types.ts');
const unused = [];
stubModule('../api', { ...types, api: new Proxy({}, { get: (_, name) => () => unused.push(String(name)) }), usingMock: true });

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

function addToMap({
  draft = DRAFT,
  state = 'idle',
  run = null,
  sending = { current: false },
  api = httpApi(API),
  draftKey = mapWrite.draftKey,
  newRequestId = mapWrite.newRequestId,
} = {}) {
  const outcomes = [];
  const press = new Function(
    'sending', 'restored', 'remounted', 'draft', 'run', 'state', 'setWaiting', 'onState', 'api',
    'draftKey', 'newRequestId', 'saveBody', 'saveProblem', 'waitWords', 'writeWait', 'offersRetry',
    `${inner('components/AddToMap.tsx', 'AddToMap', 'add')}; return add;`,
  )(
    sending, { current: true }, { current: true }, draft, run, state, () => {}, (next, current) => outcomes.push([next, current]), api,
    draftKey, newRequestId, mapWrite.saveBody, mapSave.saveProblem, mapSave.waitWords, mapSave.writeWait, mapSave.offersRetry,
  );
  return { press, outcomes, last: () => outcomes.at(-1) };
}

const ROUTES = fixture('mapAnswers.json');

const replay = (name) => {
  const pinned = ROUTES[name];
  return answer(pinned.status, pinned.body, pinned.retry_after === null ? {} : { 'retry-after': pinned.retry_after });
};

const stalledBody = (status, headers = {}) => (call) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: '',
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
  json: () => new Promise(() => {}),
  call,
});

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

function parse(path) {
  return ts.createSourceFile(path, source(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function find(node, match) {
  return match(node) ? node : ts.forEachChild(node, (child) => find(child, match));
}

function mapPress() {
  const file = parse('app/(tabs)/map.tsx');
  const view = find(file, (node) => (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(file) === 'MapView');
  assert.ok(view, 'no MapView');
  const press = view.attributes.properties.find((p) => p.name?.getText(file) === 'onPress');
  assert.ok(press, 'MapView has no onPress');
  const js = ts.transpile(`const press = ${press.initializer.expression.getText(file)};`, { target: ts.ScriptTarget.ES2022 });
  return (opened, action) => {
    const calls = [];
    new Function('opened', 'closeCard', 'setOpened', 'focusBack', `${js}\nreturn press;`)(
      opened,
      (...args) => calls.push(['closeCard', ...args]),
      (value) => calls.push(['setOpened', value]),
      (...args) => calls.push(['focusBack', ...args]),
    )({ nativeEvent: { action } });
    return calls;
  };
}

test('tapping the map with a card open closes it and sends focus to the map header, never to a list row', () => {
  const press = mapPress();
  assert.deepEqual(press({ id: 'a' }, undefined), [['setOpened', null], ['focusBack', null]]);
  assert.deepEqual(press({ id: 'a' }, 'press'), [['setOpened', null], ['focusBack', null]]);
  const code = flat(source('app/(tabs)/map.tsx'));
  const deselect = code.match(/onPress=\{\(event\) => \{.*?\}\}/)?.[0] ?? '';
  assert.doesNotMatch(deselect, /closeCard/, 'closeCard focuses the list row, which is wrong in Map mode');
  assert.match(deselect, /action !== 'marker-press'/, "iOS fires the map's onPress for marker presses too");
});

test('tapping the map with no card open does nothing, so focus never jumps', () => {
  const press = mapPress();
  assert.deepEqual(press(null, undefined), []);
});

test('tapping a pin is not a map tap: the pin opens its own card', () => {
  const press = mapPress();
  assert.deepEqual(press({ id: 'a' }, 'marker-press'), []);
  assert.deepEqual(press({ id: 'a' }, 'callout-press'), [], "Android sends a pin's callout tap to the map as 'callout-press'");
});

test('the +1 store remembers which reports got a +1 in this session', async () => {
  const { plusOned, trackPlusOne } = await import('../src/plusOnes.ts');
  assert.equal(plusOned('r1'), false);
  await trackPlusOne('r1', Promise.resolve());
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(plusOned('r1'), true);
  assert.equal(plusOned('r2'), false);
});

function plusOneAdd() {
  const file = parse('components/ClusterCard.tsx');
  const plus = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'PlusOne');
  assert.ok(plus, 'no PlusOne');
  const named = (name) => {
    const fn = find(plus, (node) => ts.isFunctionDeclaration(node) && node.name?.text === name);
    assert.ok(fn, `no ${name} in PlusOne`);
    return fn.getText(file);
  };
  const js = ts.transpile(`${named('follow')}\n${named('add')}`, { target: ts.ScriptTarget.ES2022 });
  return async (reportId, confirm) => {
    const states = [];
    const store = await import('../src/plusOnes.ts');
    const { plusOneAnswered, plusOneProblem } = await import('../src/mapSave.ts');
    const fn = new Function(
      'reportId', 'sendPlusOne', 'setState', 'setBusy', 'trackPlusOne', 'plusOneProblem', 'markPlusOneGone', 'plusOnePending', 'plusOneAnswered',
      'plusOneBusyText', `${js}\nreturn add;`,
    )(
      reportId,
      confirm,
      (state) => states.push(state),
      () => {},
      store.trackPlusOne,
      plusOneProblem,
      store.markPlusOneGone,
      store.plusOnePending,
      plusOneAnswered,
      () => 'busy',
    );
    await fn();
    return states;
  };
}

test('a +1 that succeeds is remembered for the report, so closing and reopening the card keeps "+1 added"', async () => {
  const { plusOned } = await import('../src/plusOnes.ts');
  const add = plusOneAdd();
  const sent = [];
  assert.deepEqual(await add('r9', async (args) => sent.push(args)), ['saving', 'done']);
  assert.deepEqual(sent, ['r9'], 'the +1 is sent for this report (its body is checked below, through sendPlusOne)');
  assert.equal(plusOned('r9'), true);
});

test('a +1 on a removed report offers no Retry; a busy map and any other failure still do', async () => {
  const { plusOned } = await import('../src/plusOnes.ts');
  const { MapWriteError } = await import('../src/api/types.ts');
  const add = plusOneAdd();
  const fail = (error) => async () => {
    throw error;
  };
  assert.deepEqual(await add('g1', fail(new MapWriteError(404, 'not_found', null))), ['saving', 'gone']);
  assert.deepEqual(await add('g2', fail(new MapWriteError(429, 'rate_limited', null))), ['saving', 'busy']);
  assert.deepEqual(await add('g3', fail(new MapWriteError(404, null, null))), ['saving', 'error'], 'only {"error": "not_found"} means gone');
  assert.deepEqual(await add('g4', fail(new Error('client error'))), ['saving', 'error']);
  for (const id of ['g1', 'g2', 'g3', 'g4']) {
    assert.equal(plusOned(id), false, 'only a +1 the map took is remembered');
  }
});

test('a +1 still saving is shared, so a reopened card follows it instead of offering a second +1', async () => {
  const { plusOned, plusOnePending, trackPlusOne } = await import('../src/plusOnes.ts');
  let finish;
  const request = new Promise((resolve) => {
    finish = resolve;
  });
  trackPlusOne('p1', request);
  assert.equal(plusOnePending('p1'), request);
  assert.equal(plusOned('p1'), false);
  finish();
  await request;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(plusOnePending('p1'), null);
  assert.equal(plusOned('p1'), true);
  let refuse;
  const refused = new Promise((_, reject) => {
    refuse = reject;
  });
  trackPlusOne('p2', refused).catch(() => {});
  refuse(new Error('x'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(plusOnePending('p2'), null);
  assert.equal(plusOned('p2'), false);
  const code = flat(source('components/ClusterCard.tsx'));
  const plus = code.slice(code.indexOf('function PlusOne('), code.indexOf('export function ClusterCard('));
  assert.match(plus, /const pending = useRef\(plusOnePending\(reportId\)\);/, 'the pending +1 is looked up once, when the card opens');
  assert.match(plus, /useState<'idle' \| 'saving' \| 'done' \| 'error' \| 'busy' \| 'gone'>\(\(\) => plusOned\(reportId\) \? 'done' : plusOneGone\(reportId\) \? 'gone' : pending\.current \? 'saving' : 'idle', \)/);
  assert.match(plus, /useEffect\(\(\) => \{ if \(pending\.current\) \{ void follow\(pending\.current\); \} \}, \[\]\);/);
});

test('PlusOne starts as "+1 added" for a report that already got one, and a gone report is not pressable', () => {
  const code = flat(source('components/ClusterCard.tsx'));
  const plus = code.slice(code.indexOf('function PlusOne('), code.indexOf('export function ClusterCard('));
  assert.match(code, /import \{ markPlusOneGone, plusOneGone, plusOnePending, plusOned, trackPlusOne \} from '\.\.\/plusOnes';/);
  assert.match(code, /import \{ plusOneProblem \} from '\.\.\/mapSave';/);
  assert.doesNotMatch(plus, /isRateLimited/);
  assert.match(plus, /disabled=\{state === 'done' \|\| state === 'gone'\}/);
});

function plusOneSpeech() {
  const file = parse('components/ClusterCard.tsx');
  const plus = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'PlusOne');
  const call = find(plus, (node) => ts.isCallExpression(node) && node.expression.getText(file) === 'useEffect');
  assert.ok(call, 'no speech effect in PlusOne');
  const js = ts.transpile(`const effect = ${call.arguments[0].getText(file)};`, { target: ts.ScriptTarget.ES2022 });
  return (first, next) => {
    const said = [];
    const initial = { current: first };
    const scope = {
      announce: (text) => said.push(text),
      plusOneDoneText: () => 'done',
      plusOneFailedText: () => 'failed',
      plusOneGoneText: () => 'gone',
      busy: 'busy',
      initial,
    };
    const run = (state) =>
      new Function(...Object.keys(scope), 'state', `${js}\nreturn effect;`)(...Object.values(scope), state)();
    run(first);
    for (const state of next) {
      run(state);
    }
    return said;
  };
}

test('reopening a card whose report already has a +1 says nothing; only a change the user caused is spoken', () => {
  const speech = plusOneSpeech();
  assert.deepEqual(speech('done', []), [], 'a remembered "+1 added" is not announced again on every reopen');
  assert.deepEqual(speech('gone', []), [], 'a remembered "Report removed" is not announced again on reopen either');
  assert.deepEqual(speech('idle', ['saving', 'done']), ['done']);
  assert.deepEqual(speech('idle', ['saving', 'gone']), ['gone']);
  assert.deepEqual(speech('idle', ['saving', 'busy']), ['busy']);
  assert.deepEqual(speech('idle', ['saving', 'error']), ['failed']);
  assert.deepEqual(speech('idle', ['saving', 'error', 'saving', 'done']), ['failed', 'done']);
});

test('a gone report shows a plain, unpressable button that says why', () => {
  const code = flat(source('components/ClusterCard.tsx'));
  const plus = code.slice(code.indexOf('function PlusOne('), code.indexOf('export function ClusterCard('));
  assert.match(plus, /state === 'gone' \? 'Report removed'/);
  assert.match(plus, /state === 'gone' \? plusOneGoneLabel\(\)/);
  assert.match(plus, /const initial = useRef\(state\);/);
  assert.doesNotMatch(plus, /initial\.current = /, 'the ref keeps the state the card opened with');
});

test('a +1 that is saving is named "Saving…" and never carries the busy state TalkBack would read stale', () => {
  const file = parse('components/ClusterCard.tsx');
  const plus = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'PlusOne');
  const declaration = find(plus, (node) => ts.isVariableDeclaration(node) && node.name.getText(file) === 'label');
  const button = find(plus, (node) => ts.isJsxSelfClosingElement(node) && node.tagName.getText(file) === 'SecondaryButton');
  assert.ok(declaration && button, 'PlusOne has a label and a SecondaryButton');
  const attr = (name) => button.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(file) === name);
  const js = (expression) =>
    ts
      .transpile(`(${expression.getText(file)})`, { target: ts.ScriptTarget.ES2022 })
      .replace(/^"use strict";\s*/, '')
      .replace(/;\s*$/, '');
  const scope = {
    plusOneDoneLabel: () => 'done',
    plusOneGoneLabel: () => 'gone',
    plusOneRetryLabel: (text) => `retry ${text}`,
    plusOneErrorLabel: () => 'error',
    plusOneLabel: (visible) => `plus ${visible}`,
    busy: 'MB',
  };
  const names = (state, count) => {
    const label = new Function('state', 'cluster', `return ${js(declaration.initializer)};`)(state, { count });
    const spoken = new Function(...Object.keys(scope), 'state', 'label', `return ${js(attr('accessibilityLabel').initializer.expression)};`)(
      ...Object.values(scope),
      state,
      label,
    );
    return [label, spoken];
  };
  assert.deepEqual(names('saving', 1), ['Saving…', 'Saving…'], 'while saving TalkBack said the old +1 name and "disabled"');
  assert.deepEqual(names('saving', 3), ['Saving…', 'Saving…']);
  assert.deepEqual(names('idle', 1), ['Same issue? +1', 'plus Same issue? +1']);
  assert.deepEqual(names('idle', 3), ['+1 this report', 'plus +1 this report']);
  assert.deepEqual(names('done', 3), ['+1 added', 'done']);
  assert.deepEqual(names('busy', 3), ['Retry +1', 'retry MB'], 'a busy map and the caller cap read like any Retry, and the name carries the reason');
  assert.deepEqual(names('error', 3), ['Retry +1', 'error']);
  assert.equal(
    attr('busy')?.initializer?.expression?.getText(file),
    'false',
    "React Native on Android appends ', busy' to the name, and the new label can land before the busy state clears",
  );
});

test('a card that opens as its pending +1 settles still follows that +1, instead of sticking at "Saving…"', () => {
  const file = parse('components/ClusterCard.tsx');
  const plus = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'PlusOne');
  const effects = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'useEffect' && node.arguments[1]?.getText(file) === '[]') {
      effects.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(plus);
  assert.equal(effects.length, 1, 'PlusOne has one mount effect');
  const js = ts.transpile(`const effect = ${effects[0].arguments[0].getText(file)};`, { target: ts.ScriptTarget.ES2022 });
  const request = Promise.resolve('saved');
  const followed = [];
  new Function('pending', 'plusOnePending', 'reportId', 'follow', `${js}\nreturn effect;`)(
    { current: request },
    () => null,
    'p9',
    (each) => followed.push(each),
  )();
  assert.deepEqual(
    followed,
    [request],
    'the store drops a +1 as soon as it settles, so the effect follows the request the first render saw, not a second lookup',
  );
});

test('a +1 that found its report gone is remembered, so a reopened card says "Report removed" instead of offering +1 again', async () => {
  const store = await import('../src/plusOnes.ts');
  assert.equal(typeof store.plusOneGone, 'function', 'plusOnes remembers reports a +1 found gone');
  const { MapWriteError } = await import('../src/api/types.ts');
  const add = plusOneAdd();
  assert.deepEqual(await add('gone-1', () => Promise.reject(new MapWriteError(404, 'not_found', null))), ['saving', 'gone']);
  assert.deepEqual(await add('gone-2', () => Promise.reject(new MapWriteError(429, 'rate_limited', null))), ['saving', 'busy']);
  assert.deepEqual(await add('gone-3', () => Promise.reject(new Error('x'))), ['saving', 'error']);
  assert.equal(store.plusOneGone('gone-1'), true);
  assert.equal(store.plusOneGone('gone-2'), false, 'a busy map can be retried');
  assert.equal(store.plusOneGone('gone-3'), false, 'any other failure can be retried');
  assert.equal(store.plusOneGone('nope'), false);

  const file = parse('components/ClusterCard.tsx');
  const plus = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'PlusOne');
  const call = find(plus, (node) => ts.isCallExpression(node) && node.expression.getText(file) === 'useState');
  assert.ok(call, 'PlusOne has a state');
  const js = ts.transpile(`const init = ${call.arguments[0].getText(file)};`, { target: ts.ScriptTarget.ES2022 });
  const initial = ({ given = false, gone = false, pending = null }) =>
    new Function('plusOned', 'plusOneGone', 'pending', 'reportId', `${js}\nreturn init();`)(() => given, () => gone, { current: pending }, 'r');
  assert.equal(initial({ gone: true }), 'gone', 'the card reopens on "Report removed", which cannot be pressed');
  assert.equal(initial({ given: true }), 'done');
  assert.equal(initial({ pending: Promise.resolve() }), 'saving');
  assert.equal(initial({}), 'idle');
});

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
  const waiting = [];
  const calls = server(() => new Promise((resolve) => waiting.push(() => resolve(answer(200, { id: 'j57pin0000000000d' })))));
  const sending = { current: false };
  const first = addToMap({ sending }).press();
  const second = addToMap({ sending }).press();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 1, 'the second tap does not start a second save');
  waiting.forEach((release) => release());
  await Promise.all([first, second]);
  assert.equal(calls.length, 1);
  assert.equal(sending.current, false, 'the button can save again after an answer');
});

test("the app normally waits longer than the API's area lookup and its Convex call together, so a slow answer still reaches the app, and the request id makes a later Retry safe", async () => {
  const seconds = (path) => Number(readFileSync(join(ROOT, 'serve', path), 'utf8').match(/^TIMEOUT_S = ([\d.]+)$/m)?.[1]);
  const apiSeconds = seconds('mapwrite.py');
  const areaSeconds = seconds('area_name.py');
  const appSeconds = mapWrite.MAP_WRITE_TIMEOUT_MS / 1000;
  const MARGIN_S = 2;
  assert.ok(Number.isFinite(apiSeconds) && apiSeconds > 0, 'serve/mapwrite.py names TIMEOUT_S');
  assert.ok(Number.isFinite(areaSeconds) && areaSeconds > 0, 'serve/area_name.py names TIMEOUT_S');
  assert.ok(Number.isFinite(appSeconds) && appSeconds > 0);
  assert.ok(
    appSeconds >= areaSeconds + apiSeconds + MARGIN_S,
    `${appSeconds} s must be at least the area lookup's ${areaSeconds} s, plus the Convex call's ${apiSeconds} s, plus ${MARGIN_S} s; normally, since urllib's timeout is for each socket step`,
  );
  server(neverAnswers);
  const api = httpApi(API);
  for (const call of [() => api.mapSave(mapWrite.saveBody(DRAFT, mapWrite.newRequestId())), () => api.mapConfirm(mapWrite.confirmBody('j57pin0000000000e', mapWrite.newRequestId()))]) {
    let thrown = null;
    const asked = await withTimeoutsAtOnce(async () => {
      thrown = await call().then(() => null, (error) => error);
    });
    assert.ok(asked.includes(mapWrite.MAP_WRITE_TIMEOUT_MS), 'both map writes use MAP_WRITE_TIMEOUT_MS');
    assert.match(thrown?.message ?? '', new RegExp(`didn't answer within ${appSeconds} s`));
    assert.equal(mapSave.saveProblem(thrown), 'failed');
    assert.equal(mapSave.plusOneProblem(thrown), 'error');
  }
});

test('the outcome table: each answer maps to the agreed outcome, and only a busy map, a caller over its cap or a failure offers Retry', () => {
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
  assert.deepEqual(retry, ['busy', 'limited', 'failed']);
  assert.deepEqual(['busy', 'limited', 'rejected', 'gone', 'failed'].filter(mapSave.answered), ['rejected', 'gone'], 'only a refusal or a missing entry ends a write');
  const labelCode = source('components/AddToMap.tsx').match(/function buttonLabel\([^)]*\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(labelCode, 'AddToMap has buttonLabel()');
  const label = new Function('offersRetry', `${ts.transpile(labelCode)}; return buttonLabel;`)(mapSave.offersRetry);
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
    [answer(404, { error: 'not_found', detail: 'that report is not on the map' }), 'gone', 'gone'],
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
  const waiting = [];
  const calls = server(() => new Promise((resolve) => waiting.push(() => resolve(answer(200, { confirmations: 2 })))));
  const card = plusOne('dbl-1');
  const first = card.add();
  const second = card.add();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 1, 'the second tap follows the first +1 instead of sending another');
  waiting.forEach((release) => release());
  await Promise.all([first, second]);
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
  assert.deepEqual(limited.busy, [texts.plusOneLimitedText('5 minutes')], "a limited caller hears its own limit, not that the map is busy");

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

test('with a map address but no API address, Add to map is not offered and the app says plainly why', async () => {
  const html = await renderApp('components/AddToMap.tsx', 'AddToMap', { draft: { ...DRAFT, model_version: 'mock' }, state: 'idle', heard: false, run: null, onState() {}, onHeard() {}, say() {} });
  assert.ok(!labels(html).some((label) => /add to map/i.test(label)), 'no Add to map button');
  assert.equal(shownText(html), texts.mapNeedsServerText());
  assert.deepEqual(unused, []);
});

test('with a map address but no API address, the place card offers no +1, says why in the line under the buttons, and Report it too takes the row', async () => {
  const { readPlaces } = await appModule('mapPlace.ts');
  const [place] = readPlaces(fixture('mapClusters.public.json').clusters);
  const html = await renderApp('components/ClusterCard.tsx', 'ClusterCard', { cluster: place, reportId: place.id, focusKey: 1, onClose() {} });
  assert.ok(!labels(html).some((label) => /\+1|plus one/i.test(label)), 'no +1 button');
  const text = shownText(html);
  assert.ok(text.endsWith(`Report it too ${texts.plusOneNeedsServerText()}`), 'the no-server line takes the place of the +1 line, right under the buttons');
  assert.doesNotMatch(text, /\+1 counts on this map only/);
  const plus = flat(source('components/ClusterCard.tsx'));
  assert.match(plus, /if \(usingMock\) \{ return null; \}/, 'PlusOne leaves the row to Report it too, whose style is flex: 1');
  assert.deepEqual(unused, []);
});

test('the mock API never pretends a map write went through', async () => {
  const { mockApi } = await appModule('api/mock.ts');
  const { saveProblem, plusOneProblem } = await appModule('mapSave.ts');
  const save = await mockApi.mapSave({}).then(() => null, (error) => error);
  const confirm = await mockApi.mapConfirm({ id: 'x', request_id: '0'.repeat(32) }).then(() => null, (error) => error);
  assert.ok(save instanceof types.MapWriteError && confirm instanceof types.MapWriteError);
  assert.equal(saveProblem(save), 'failed');
  assert.equal(plusOneProblem(confirm), 'error');
});

test("each answer the real /map routes give, as pinned by serve/tests/test_map_write.py, reads as the agreed outcome", () => {
  const python = readFileSync(join(ROOT, 'serve', 'tests', 'test_map_write.py'), 'utf8');
  assert.ok(python.includes('(APP_FIXTURES / "mapAnswers.json")'), 'the serve test checks this fixture against the real routes');
  const expected = {
    save_caller_limited: ['save', 'limited', 'a minute'],
    confirm_caller_limited: ['confirm', 'limited', 'a minute'],
    save_rate_limited: ['save', 'busy', 'a minute'],
    confirm_rate_limited: ['confirm', 'busy', 'a minute'],
    confirm_not_found: ['confirm', 'gone', 'a minute'],
    save_rejected: ['save', 'rejected', 'a minute'],
    save_unavailable: ['save', 'failed', 'a minute'],
    save_map_busy: ['save', 'busy', '60 minutes'],
  };
  assert.deepEqual(Object.keys(ROUTES).sort(), Object.keys(expected).sort());
  for (const [name, [op, outcome, wait]] of Object.entries(expected)) {
    const pinned = ROUTES[name];
    const error = new types.MapWriteError(pinned.status, pinned.body.error, mapWrite.retryAfterSeconds(pinned.retry_after));
    assert.equal(mapSave.writeOutcome(op, error), outcome, name);
    assert.equal(mapSave.writeWait(error), wait, name);
  }
});

test('Add to map: a timeout that was written, then a Retry over the caller cap, then a Retry that goes through, all carry one request id', async () => {
  const pins = new Map();
  const calls = server((call, n) => {
    if (!pins.has(call.body.request_id)) {
      pins.set(call.body.request_id, `j57pin${String(pins.size).padStart(11, '0')}`);
    }
    if (n === 1) {
      return neverAnswers(call);
    }
    return n === 2 ? replay('save_caller_limited') : answer(200, { id: pins.get(call.body.request_id) });
  });
  const first = addToMap();
  await withTimeoutsAtOnce(() => first.press());
  const [timedOut, lostRun] = first.last();
  assert.equal(timedOut, 'failed');
  const second = addToMap({ state: timedOut, run: lostRun });
  await second.press();
  const [limited, limitedRun] = second.last();
  assert.equal(limited, 'limited', "the real route's caller_limited answer");
  assert.equal(limitedRun.wait, 'a minute', "the wait comes from the route's Retry-After");
  const third = addToMap({ state: limited, run: limitedRun });
  await third.press();
  assert.equal(third.last()[0], 'saved');
  assert.equal(calls.length, 3);
  assert.deepEqual(calls.map((call) => call.body.request_id), Array(3).fill(calls[0].body.request_id), 'one id across all three requests');
  assert.equal(pins.size, 1, 'so the map keeps one pin');
});

test('+1: a timeout that was written, then a Retry over the caller cap, then a Retry that goes through, all carry one request id', async () => {
  const counted = new Map();
  const calls = server((call, n) => {
    counted.set(call.body.request_id, (counted.get(call.body.request_id) ?? 0) + 1);
    if (n === 1) {
      return neverAnswers(call);
    }
    return n === 2 ? replay('confirm_caller_limited') : answer(200, { confirmations: 3 });
  });
  const card = plusOne('order-1');
  await withTimeoutsAtOnce(() => card.add());
  await card.add();
  assert.deepEqual(card.states, ['saving', 'error', 'saving', 'busy']);
  assert.deepEqual(card.busy.at(-1), texts.plusOneLimitedText('a minute'));
  const reopened = plusOne('order-1');
  await reopened.add();
  assert.deepEqual(reopened.states, ['saving', 'done']);
  assert.deepEqual(calls.map((call) => call.body.request_id), Array(3).fill(calls[0].body.request_id), 'one id across all three requests');
  assert.equal(counted.size, 1);
});

test("a save's Retry-After reaches the note: the run Add to map keeps for Result carries the wait in words", async () => {
  server(() => replay('save_map_busy'));
  const busy = addToMap();
  await busy.press();
  assert.deepEqual([busy.last()[0], busy.last()[1].wait], ['busy', '60 minutes']);
  server(() => answer(429, { error: 'caller_limited', detail: 'x' }, { 'retry-after': '7200' }));
  const limited = addToMap();
  await limited.press();
  assert.deepEqual([limited.last()[0], limited.last()[1].wait], ['limited', '2 hours']);
  server(() => answer(200, { id: 'j57pin0000000000h' }));
  const saved = addToMap();
  await saved.press();
  assert.equal(saved.last()[1].wait, 'a minute', 'a save that went through keeps the default');
});

test('a request id or draft key that throws once does not leave the button dead: the next tap sends', async () => {
  const calls = server(() => answer(200, { id: 'j57pin0000000000i' }));
  for (const broken of ['newRequestId', 'draftKey']) {
    let thrown = false;
    const sending = { current: false };
    const once = {
      newRequestId: () => {
        if (broken === 'newRequestId' && !thrown) {
          thrown = true;
          throw new Error('no randomness');
        }
        return mapWrite.newRequestId();
      },
      draftKey: (draft) => {
        if (broken === 'draftKey' && !thrown) {
          thrown = true;
          throw new Error('no key');
        }
        return mapWrite.draftKey(draft);
      },
    };
    const before = calls.length;
    await assert.rejects(addToMap({ sending, ...once }).press());
    assert.equal(sending.current, false, `${broken}: the guard is cleared`);
    const next = addToMap({ sending, ...once });
    await next.press();
    assert.equal(calls.length, before + 1, `${broken}: the next tap sends`);
    assert.equal(next.last()[0], 'saved');
  }
});

test('an answer whose headers arrive and whose body never does times out under the same timer, as a failure with Retry and the same id', async () => {
  const settles = (run) => Promise.race([run.then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), 1000))]);
  const saves = server(stalledBody(200));
  const first = addToMap();
  let asked = [];
  assert.equal(await settles(withTimeoutsAtOnce(() => first.press()).then((seen) => { asked = seen; })), true, 'the save settles instead of waiting on the body forever');
  assert.ok(asked.includes(mapWrite.MAP_WRITE_TIMEOUT_MS));
  const [failed, run] = first.last();
  assert.equal(failed, 'failed', 'not stuck at Saving');
  server(() => answer(200, { id: 'j57pin0000000000j' }));
  const retry = addToMap({ state: failed, run });
  await retry.press();
  assert.equal(retry.last()[0], 'saved');
  assert.equal(run.requestId, saves[0].body.request_id);
  assert.equal(retry.last()[1].requestId, run.requestId, 'Retry carries the same id');

  const confirms = server(stalledBody(200));
  const card = plusOne('stalled-1');
  assert.equal(await settles(withTimeoutsAtOnce(() => card.add())), true, 'the +1 settles instead of waiting on the body forever');
  assert.deepEqual(card.states, ['saving', 'error']);
  const again = server(() => answer(200, { confirmations: 2 }));
  await card.add();
  assert.equal(again[0].body.request_id, confirms[0].body.request_id, 'Retry +1 carries the same id');
  assert.deepEqual(card.states, ['saving', 'error', 'saving', 'done']);
});

test('an error the app does not know reads as a failure, offers Retry and keeps the request id', async () => {
  const api = { mapSave: () => Promise.reject(new Error('something new')) };
  const first = addToMap({ api });
  await first.press();
  const [state, run] = first.last();
  assert.equal(state, 'failed');
  assert.equal(mapSave.offersRetry(state), true);
  assert.equal(mapSave.plusOneProblem(new Error('something new')), 'error');
  const sent = [];
  await addToMap({ state, run, api: { mapSave: async (body) => sent.push(body.request_id) } }).press();
  assert.deepEqual(sent, [run.requestId]);
});

test("the card shows a +1 reason only for the report it belongs to, so switching reports in place never shows the last one's reason", () => {
  const file = parse('components/ClusterCard.tsx');
  const card = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'ClusterCard');
  const shown = find(card, (node) => ts.isVariableDeclaration(node) && node.name.getText(file) === 'shownNote');
  assert.ok(shown, 'ClusterCard derives shownNote');
  const js = ts
    .transpile(`(${shown.initializer.getText(file)})`, { target: ts.ScriptTarget.ES2022 })
    .replace(/^"use strict";\s*/, '')
    .replace(/;\s*$/, '');
  const shownFor = (plusOneNote, reportId) => new Function('plusOneNote', 'reportId', `return ${js};`)(plusOneNote, reportId);
  assert.equal(shownFor({ reportId: 'A', text: 'The map is busy.' }, 'A'), 'The map is busy.');
  assert.equal(shownFor({ reportId: 'A', text: 'The map is busy.' }, 'B'), null, "report A's reason is never shown on report B");
  assert.equal(shownFor(null, 'A'), null);
  const code = flat(source('components/ClusterCard.tsx'));
  assert.match(code, /onNote\(state === 'busy' \? \{ reportId, text: busy \} : null\);/, 'PlusOne tags its reason with its own report');
  assert.match(code, /<Text style=\{shownNote \? styles\.note : type\.small\}> \{shownNote \? shownNote :/);
});

test("the card's +1 reason is in the danger color, in the small text style, like Add to map's note", () => {
  const code = flat(source('components/ClusterCard.tsx'));
  assert.match(code, /const useStyles = themed\(\(\{ colors, type \}\) =>/);
  assert.match(code, /note: \{ \.\.\.type\.small, color: colors\.danger \},/);
  assert.match(flat(source('components/AddToMap.tsx')), /error: \{ \.\.\.type\.small, color: colors\.danger \},/);
});

test('a +1 whose request id throws is a failure with Retry, not a button stuck at Saving, and the next tap sends', async () => {
  const calls = server(() => answer(200, { confirmations: 2 }));
  const random = globalThis.crypto;
  let thrown = false;
  random.getRandomValues = (bytes) => {
    if (!thrown) {
      thrown = true;
      throw new Error('no randomness');
    }
    return Object.getPrototypeOf(random).getRandomValues.call(random, bytes);
  };
  try {
    const card = plusOne('throw-1');
    await card.add().catch(() => {});
    assert.deepEqual(card.states, ['saving', 'error'], 'the throw ends as the error state, which offers Retry +1');
    assert.equal(calls.length, 0);
    assert.equal(store.plusOnePending('throw-1'), null);
    await card.add();
    assert.equal(calls.length, 1, 'the next tap sends');
    assert.match(calls[0].body.request_id, HEX32);
    assert.deepEqual(card.states, ['saving', 'error', 'saving', 'done']);
  } finally {
    delete random.getRandomValues;
  }
});
