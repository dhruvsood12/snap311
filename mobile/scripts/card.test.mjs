import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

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
  assert.deepEqual(sent, ['r9'], 'the +1 is sent for this report (its body is checked in mapwrite.test.mjs)');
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
    plusOneBusyLabel: (text) => `busy ${text}`,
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
