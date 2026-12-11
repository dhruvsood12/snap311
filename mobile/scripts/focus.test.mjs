import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const MIGRATED = ['components/ui.tsx', 'components/AddToMap.tsx', 'components/ClusterCard.tsx', 'app/welcome.tsx', 'app/(tabs)/map.tsx'];
const NOT_YET = ['app/(tabs)/index.tsx', 'app/result.tsx'];

function moveFocus(accessibility) {
  const file = ts.createSourceFile('ui.tsx', source('components/ui.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found = null;
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'moveFocus') {
      found = node;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(found, 'no moveFocus in ui.tsx');
  const js = ts.transpile(found.getText(file).replace(/^export /, ''), { target: ts.ScriptTarget.ES2022 });
  return new Function('AccessibilityInfo', `${js}\nreturn moveFocus;`)(accessibility);
}

test('moveFocus sends a focus event to the view, the API React Native 0.88 keeps', () => {
  const sent = [];
  const accessibility = {
    sendAccessibilityEvent: (target, type) => sent.push([target, type]),
    setAccessibilityFocus: () => assert.fail('setAccessibilityFocus is deprecated in React Native 0.88'),
  };
  const focus = moveFocus(accessibility);
  const view = { tag: 7 };
  focus(view);
  assert.deepEqual(sent, [[view, 'focus']]);
});

test('moveFocus does nothing when the view is gone', () => {
  const sent = [];
  const focus = moveFocus({ sendAccessibilityEvent: (...args) => sent.push(args) });
  focus(null);
  focus(undefined);
  assert.deepEqual(sent, []);
});

test('ui.tsx owns the 250 ms focus delay and the helper, for every screen to share', () => {
  const ui = flat(source('components/ui.tsx'));
  assert.match(ui, /export const FOCUS_DELAY_MS = 250;/);
  assert.match(ui, /export function moveFocus\(target: HostInstance \| null \| undefined\) \{ if \(target\) \{ AccessibilityInfo\.sendAccessibilityEvent\(target, 'focus'\); \} \}/);
});

test('the design lane screens move focus only through moveFocus, with the shared delay', () => {
  for (const path of MIGRATED) {
    const code = flat(source(path));
    assert.doesNotMatch(code, /setAccessibilityFocus/, `${path} still calls the deprecated API`);
    assert.doesNotMatch(code, /findNodeHandle/, `${path} still looks up a node handle`);
    if (path !== 'components/ui.tsx') {
      assert.doesNotMatch(code, /const FOCUS_DELAY_MS =/, `${path} keeps its own delay`);
      assert.match(code, /import \{[^}]*\bFOCUS_DELAY_MS\b[^}]*\bmoveFocus\b[^}]*\} from '(\.\.\/)+components\/ui';|import \{[^}]*\bFOCUS_DELAY_MS\b[^}]*\bmoveFocus\b[^}]*\} from '\.\/ui';/, `${path} imports the shared helper`);
      assert.match(code, /moveFocus\(/, `${path} calls moveFocus`);
    }
  }
});

test('only the App lane files still use the deprecated call, until App migrates them', () => {
  for (const path of NOT_YET) {
    assert.match(source(path), /AccessibilityInfo\.setAccessibilityFocus\(/, `${path}: update this list when App migrates it`);
  }
});
