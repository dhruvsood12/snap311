import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ConvexError } from 'convex/values';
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
  assert.match(deselect, /event\.nativeEvent\.action !== 'marker-press'/, "iOS fires the map's onPress for marker presses too");
});

test('tapping the map with no card open does nothing, so focus never jumps', () => {
  const press = mapPress();
  assert.deepEqual(press(null, undefined), []);
});

test('tapping a pin is not a map tap: the pin opens its own card', () => {
  const press = mapPress();
  assert.deepEqual(press({ id: 'a' }, 'marker-press'), []);
});

test('the +1 store remembers which reports got a +1 in this session', async () => {
  const { plusOned, rememberPlusOne } = await import('../src/plusOnes.ts');
  assert.equal(plusOned('r1'), false);
  rememberPlusOne('r1');
  assert.equal(plusOned('r1'), true);
  assert.equal(plusOned('r2'), false);
});

function plusOneAdd() {
  const file = parse('components/ClusterCard.tsx');
  const plus = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'PlusOne');
  assert.ok(plus, 'no PlusOne');
  const add = find(plus, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'add');
  assert.ok(add, 'no add in PlusOne');
  const js = ts.transpile(add.getText(file), { target: ts.ScriptTarget.ES2022 });
  return async (reportId, confirm, remembered) => {
    const states = [];
    const fn = new Function('reportId', 'confirm', 'setState', 'rememberPlusOne', 'saveProblem', `${js}\nreturn add;`)(
      reportId,
      confirm,
      (state) => states.push(state),
      (id) => remembered.push(id),
      (await import('../src/mapSave.ts')).saveProblem,
    );
    await fn();
    return states;
  };
}

test('a +1 that succeeds is remembered for the report, so closing and reopening the card keeps "+1 added"', async () => {
  const add = plusOneAdd();
  const remembered = [];
  const sent = [];
  assert.deepEqual(await add('r9', async (args) => sent.push(args), remembered), ['saving', 'done']);
  assert.deepEqual(sent, [{ id: 'r9' }]);
  assert.deepEqual(remembered, ['r9']);
});

test('a +1 the map refuses, such as a report that is gone, offers no Retry; a busy map and a lost connection still do', async () => {
  const add = plusOneAdd();
  const remembered = [];
  const fail = (error) => async () => {
    throw error;
  };
  assert.deepEqual(await add('r1', fail(new ConvexError('report not found')), remembered), ['saving', 'gone']);
  assert.deepEqual(await add('r1', fail(new ConvexError('rate_limited')), remembered), ['saving', 'busy']);
  assert.deepEqual(await add('r1', fail(new Error('network')), remembered), ['saving', 'error']);
  assert.deepEqual(remembered, [], 'only a +1 the map took is remembered');
});

test('PlusOne starts as "+1 added" for a report that already got one, and a gone report is not pressable', () => {
  const code = flat(source('components/ClusterCard.tsx'));
  const plus = code.slice(code.indexOf('function PlusOne('), code.indexOf('export function ClusterCard('));
  assert.match(plus, /useState<'idle' \| 'saving' \| 'done' \| 'error' \| 'busy' \| 'gone'>\(\(\) => \(plusOned\(reportId\) \? 'done' : 'idle'\)\)/);
  assert.match(code, /import \{ plusOned, rememberPlusOne \} from '\.\.\/plusOnes';/);
  assert.match(code, /import \{ saveProblem \} from '\.\.\/mapSave';/);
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
      MAP_BUSY: 'busy',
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
