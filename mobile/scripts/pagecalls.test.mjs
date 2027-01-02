import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { appModule, stubModule } from './appModules.mjs';
import { LINK } from './linkInBar.mjs';
import { liveApp, shownText } from './renderApp.mjs';
import { alerts, breakAppState, closeAlerts, dialWith, example, keyboard, looks, open, opened, phoneIs, pressAlert, reports, setKeyboard, showing, turnApp, watching } from './resultScreen.mjs';

stubModule('../../location', { ...(await appModule('location.ts')), photoLocation: async () => null, locateHere: async () => 'denied' });
stubModule('../../photo', { discardPhoto() {}, photoFinished: () => false, recordPicked() {}, releasePhoto() {}, sweepPhotoCache() {} });
stubModule('expo-image-picker', {
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  launchCameraAsync: async () => ({ canceled: true }),
  launchImageLibraryAsync: async () => ({ canceled: true }),
});

const DANGER = { ...example('report.response.json'), language: 'en', title: 'Power line down', description: 'A power line is down across the sidewalk.', emergency: true };
const WRITE = 'Write my report';
const CLOSE = 'Close';
const CALL = 'Call 911';
const HOLD = 2100;
const WAIT = 10000;
const TYPING = { visible: true, cursor: true };
const cannotCall = () => Promise.reject(new Error('Unable to open URL: tel:911'));

const BUTTONS = [
  ['the link on Result', { card: false, press: (screen) => screen.tap(LINK) }],
  ['the link on Report', { card: false, press: (screen, report) => report.press(LINK) }],
  ['Call 911 on the red card', { card: true, press: (screen) => screen.tap(CALL) }],
];

/**
 * Result with the link in its bar, over Report, and as many reports still being written as `older` says, each from a page
 * the person has left. With `card`, the red card is on Result, which then watches the app itself: `own` counts that.
 */
async function pages(t, os, { older = 1, card = false } = {}) {
  const screen = await open(t);
  phoneIs(os);
  t.after(() => phoneIs('ios'));
  for (let at = 0; at < older; at += 1) {
    await screen.press(WRITE);
    await screen.replacePhoto(`photo${at}`);
  }
  if (card) {
    await screen.press(WRITE);
    await screen.answer(older, DANGER);
    await screen.pass(3000);
  }
  const report = await liveApp('app/(tabs)/index.tsx', 'default');
  t.after(() => report.unmount());
  assert.deepEqual([reports.length, alerts.length, opened.length, screen.has(CALL)], [older + (card ? 1 : 0), 0, 0, card]);
  return { screen, report, own: watching() };
}

let element = 900000;
const shown = (nodes) => nodes.map((node) => (typeof node === 'string' ? node : shown(node.children))).join('').replace(/\s+/g, ' ');

const nothingInFront = (asks, why) => assert.equal(alerts.length, asks, `an alert came up in front of the call: ${why}`);

function assertUp(asks, why) {
  assert.deepEqual([alerts.length, showing().length], [asks, 1], `${why}: asked for, up`);
}

/** Longer than 45 seconds ends a report that is still being written, so a test that answers one afterwards says less. */
async function away(screen, ms = 60000) {
  turnApp('background');
  await screen.pass(ms);
  turnApp('active');
  await screen.settle();
}

/** The alert is up for the first time after a call: Close is held for 2.1 seconds, and then one Close ends everything. */
async function endsAfterTheHold({ screen, own }, asks, why) {
  assertUp(asks, why);
  await pressAlert(CLOSE);
  assertUp(asks + 1, `${why}, and a Close at once only asks again`);
  await screen.pass(HOLD);
  await pressAlert(CLOSE);
  assert.deepEqual([alerts.length, showing().length, watching()], [asks + 1, 0, own], `${why}, and one Close after 2.1 seconds ends it`);
}

for (const os of ['ios', 'android']) {
  for (const [button, { card, press }] of BUTTONS) {
    test(`${os}, ${button} calls once for each press, also while somebody types, a warning waits or another call is opening (#383)`, async (t) => {
      const { screen, report } = await pages(t, os, { card });
      let calls = 0;
      const pressed = (why) => {
        press(screen, report);
        calls += 1;
        assert.deepEqual(opened, Array(calls).fill('tel:911'), why);
      };
      pressed('nobody types');
      pressed('another call is opening');
      setKeyboard(TYPING);
      pressed('somebody types');
      await screen.answer(0, DANGER);
      pressed('a warning has landed');
      await away(screen);
      setKeyboard();
      pressed('back in the app');
    });

    test(`${os}, a warning that lands while the call from ${button} is starting waits, and comes up once when the person is back, with Close held for 2.1 seconds (#383)`, async (t) => {
      const { screen, report, own } = await pages(t, os, { card });
      press(screen, report);
      await screen.answer(0, DANGER);
      nothingInFront(0, 'the warning landed while the call was starting');
      await away(screen);
      assert.deepEqual(opened, ['tel:911']);
      await endsAfterTheHold({ screen, own }, 1, 'back from the call');
    });

    test(`${os}, the call from ${button} doesn't come: a warning that landed comes up after ten seconds in front, not before (#383)`, async (t) => {
      const { screen, report, own } = await pages(t, os, { card });
      press(screen, report);
      await screen.answer(0, DANGER);
      if (os === 'ios') {
        turnApp('inactive');
        await screen.pass(4000);
        turnApp('active');
      }
      await screen.pass(WAIT - 100);
      nothingInFront(0, os === 'ios' ? '9.9 seconds after the person said no to the phone' : '9.9 seconds after the press');
      await screen.pass(100);
      await endsAfterTheHold({ screen, own }, 1, 'ten seconds in front');
      assert.deepEqual(opened, ['tel:911']);
    });

    test(`${os}, the call from ${button} can't start: a warning that waited comes up at once, Close held and Call 911 free (#383)`, async (t) => {
      const { screen, report } = await pages(t, os, { card });
      let fails = null;
      dialWith(() => new Promise((_, reject) => {
        fails = () => reject(new Error('Unable to open URL: tel:911'));
      }));
      press(screen, report);
      await screen.answer(0, DANGER);
      nothingInFront(0, 'nobody knows yet whether the call can start');
      fails();
      await screen.settle();
      assertUp(1, 'the call has failed');
      await pressAlert(CLOSE);
      assertUp(2, 'Close is held');
      dialWith(async () => true);
      await pressAlert(CALL);
      assert.deepEqual([opened, alerts.length, showing().length], [['tel:911', 'tel:911'], 2, 0], 'Call 911 calls at once');
    });

    test(`${os}, asking the phone for the call from ${button} throws at once: that is a call that couldn't start, not an error, and the next warning comes up at once (#383)`, async (t) => {
      const { screen, report } = await pages(t, os, { card });
      dialWith(() => {
        throw new Error('No phone module');
      });
      assert.doesNotThrow(() => press(screen, report));
      await screen.settle();
      assert.deepEqual([opened, alerts], [['tel:911'], []]);
      dialWith(async () => true);
      await screen.answer(0, DANGER);
      assertUp(1, 'no call is on its way');
    });

    test(`${os}, the call from ${button} can't start and no warning is open: no alert, no error, the number stays readable, and nothing of it is left for the next warning (#383)`, async (t) => {
      const { screen, report, own } = await pages(t, os, { card });
      dialWith(cannotCall);
      press(screen, report);
      await screen.pass(WAIT + HOLD);
      assert.deepEqual([opened, alerts], [['tel:911'], []]);
      assert.ok(screen.text().includes(LINK) && shownText(report.html()).includes(LINK));
      assert.equal(screen.has(CALL), card);
      await away(screen, 5000);
      assert.deepEqual([opened, alerts, watching()], [['tel:911'], [], own], 'back in the app');
      await screen.pass(HOLD);
      await screen.answer(0, DANGER);
      assertUp(1, 'the next warning comes up at once');
      await pressAlert(CLOSE);
      assert.deepEqual([opened, alerts.length, showing().length], [['tel:911'], 1, 0], 'and one Close ends it, because nobody typed or pressed just before');
    });

    test(`${os}, a call from ${button} answers no warning: both that landed around it still need an answer (#383, point 3)`, async (t) => {
      const { screen, report } = await pages(t, os, { older: 2, card });
      press(screen, report);
      await screen.answer(0, DANGER);
      await screen.answer(1, DANGER);
      await away(screen);
      assert.ok(showing().length > 0, 'back from the call, an alert is up');
      await screen.pass(HOLD);
      await closeAlerts();
      assert.deepEqual([opened, showing().length], [['tel:911'], 0]);
    });

    test(`${os}, the page is gone when the call from ${button} fails: the warning that waited still comes up (#383)`, async (t) => {
      const { screen, report } = await pages(t, os, { card });
      let fails = null;
      dialWith(() => new Promise((_, reject) => {
        fails = () => reject(new Error('Unable to open URL: tel:911'));
      }));
      press(screen, report);
      screen.gone();
      await screen.answer(0, DANGER);
      nothingInFront(0, 'nobody knows yet whether the call can start');
      fails();
      await screen.settle();
      assertUp(1, 'the call has failed, and nobody is on Result any more');
    });

    test(`${os}, the app's state can't be read: the call from ${button} goes out all the same, before the app looks at anything, and no error leaves the press (#383)`, async (t) => {
      const { screen, report } = await pages(t, os, { card });
      const looked = () => [looks(), keyboard.asked];
      let atTheCall = null;
      dialWith(async () => {
        atTheCall = looked();
        return true;
      });
      const before = looked();
      breakAppState();
      assert.doesNotThrow(() => press(screen, report));
      breakAppState(false);
      assert.deepEqual([opened, atTheCall], [['tel:911'], before]);
      await screen.answer(0, DANGER);
      await away(screen);
      assert.ok(showing().length > 0, 'and the warning that landed afterwards is there on return');
    });

    test(`${os}, listening for the app fails when ${button} is pressed: the call goes out, and a warning that lands then comes up after ten seconds in front, although nobody leaves the app, and no error leaves the press (#383, Civic)`, async (t) => {
      const { screen, report } = await pages(t, os, { card });
      breakAppState('listening');
      assert.doesNotThrow(() => press(screen, report));
      breakAppState(false);
      assert.deepEqual(opened, ['tel:911']);
      await screen.answer(0, DANGER);
      await screen.pass(WAIT - 100);
      nothingInFront(0, '9.9 seconds after the press');
      await screen.pass(100);
      assertUp(1, 'ten seconds after the press');
    });

    test(`${os}, the call from ${button} throws at once and listening fails too: the alert of a warning that waits comes up all the same, and no error leaves the press (#383, point 14, Civic)`, async (t) => {
      const { screen, report } = await pages(t, os, { card });
      press(screen, report);
      await screen.answer(0, DANGER);
      nothingInFront(0, 'the first call is starting');
      dialWith(() => {
        throw new Error('No phone module');
      });
      breakAppState('listening');
      assert.doesNotThrow(() => press(screen, report));
      await screen.settle();
      breakAppState(false);
      assertUp(1, 'the second call could not start');
      assert.deepEqual(opened, ['tel:911', 'tel:911']);
    });

    test(`${os}, an old press on ${button} that belongs to no finger on it is stopped first: nothing calls, and the late alert hears of no call (#393, #383)`, async (t) => {
      const { screen, report } = await pages(t, os, { card });
      const label = card ? CALL : LINK;
      const on = button.endsWith('Report') ? report : screen;
      const { props } = on.parts().find((part) => part.host && part.props.onPress && part.props.onTouchStart && shown(part.hosts) === label);
      const finger = { identifier: 7, target: (element += 1) };
      props.onPress({ nativeEvent: { touches: [], changedTouches: [finger] } });
      assert.deepEqual(opened, []);
      await screen.answer(0, DANGER);
      assertUp(1, 'no call is on its way');
      await pressAlert(CLOSE);
      assert.deepEqual([alerts.length, showing().length], [1, 0], 'and Close is free, because nobody pressed');
      props.onTouchStart({ nativeEvent: { touches: [finger], changedTouches: [finger] } });
      props.onPress({ nativeEvent: { touches: [], changedTouches: [finger] } });
      assert.deepEqual(opened, ['tel:911'], 'a finger that landed on it calls');
    });
  }

  test(`${os}, the ten seconds of the late alert's call end while the link's call is starting: nothing comes in front of it, and the time starts anew (#383)`, async (t) => {
    const { screen, own } = await pages(t, os, { older: 2 });
    await screen.answer(0, DANGER);
    await pressAlert(CALL);
    await screen.answer(1, DANGER);
    nothingInFront(1, "the late alert's own call");
    await screen.pass(9000);
    screen.tap(LINK);
    assert.deepEqual(opened, ['tel:911', 'tel:911']);
    await screen.pass(WAIT - 100);
    nothingInFront(1, "9.9 seconds after the link, 18.9 after the late alert's call");
    await screen.pass(100);
    await endsAfterTheHold({ screen, own }, 2, 'ten seconds after the link');
  });

  test(`${os}, Call 911 on the red card while a late warning from an older report is open: the call goes out, and the warning stays open and comes up when the person is back (#383, Civic)`, async (t) => {
    const { screen, own } = await pages(t, os, { older: 2, card: true });
    await screen.answer(0, DANGER);
    assertUp(1, 'the first older report, over the red card');
    await pressAlert(CALL);
    await screen.answer(1, DANGER);
    nothingInFront(1, "the late alert's own call");
    await screen.pass(9000);
    screen.tap(CALL);
    assert.deepEqual(opened, ['tel:911', 'tel:911'], 'the red card calls');
    await screen.pass(5000);
    nothingInFront(1, 'five seconds after the red card');
    await away(screen);
    await endsAfterTheHold({ screen, own }, 2, 'back from the call');
    assert.deepEqual(opened, ['tel:911', 'tel:911']);
  });

  for (const [button, { card, press }] of BUTTONS) {
    test(`${os}, known limit: the alert was asked for just before the press on ${button}, so it stays up; the call goes out, and the warning stays open (#383)`, async (t) => {
      const { screen, report } = await pages(t, os, { card });
      await screen.answer(0, DANGER);
      assertUp(1, 'just before the press');
      press(screen, report);
      assert.deepEqual([opened, showing().length], [['tel:911'], 1]);
      await away(screen);
      assert.ok(showing().length > 0, 'nobody has answered it');
      await screen.pass(HOLD);
      await closeAlerts();
      assert.deepEqual([opened, showing().length], [['tel:911'], 0]);
    });
  }

  test(`${os}, known limit: the late alert's call reports only now that it couldn't start, while the link's call is starting: its alert comes up at once, with Call 911 free, so nobody is held back (#383, point 14)`, async (t) => {
    const { screen } = await pages(t, os);
    const calls = [];
    dialWith(() => new Promise((_, reject) => {
      calls.push(() => reject(new Error('Unable to open URL: tel:911')));
    }));
    await screen.answer(0, DANGER);
    await pressAlert(CALL);
    screen.tap(LINK);
    calls[0]();
    await screen.settle();
    assertUp(2, 'the first call has failed');
    await pressAlert(CALL);
    assert.deepEqual([opened.length, showing().length], [3, 0], 'and Call 911 on it calls at once');
  });

  for (const [button, { card, press }] of BUTTONS) {
    test(`${os}, known limit, the other way round: the call from ${button} reports only now that it couldn't start, while the late alert's own call is starting: a warning that waits comes up at once, with Call 911 free (#383, point 14, Civic)`, async (t) => {
      const { screen, report } = await pages(t, os, { older: 2, card });
      const calls = [];
      dialWith(() => new Promise((_, reject) => {
        calls.push(() => reject(new Error('Unable to open URL: tel:911')));
      }));
      await screen.answer(0, DANGER);
      press(screen, report);
      await screen.pass(HOLD);
      await pressAlert(CALL);
      await screen.answer(1, DANGER);
      nothingInFront(1, 'both calls are starting');
      calls[0]();
      await screen.settle();
      assertUp(2, 'the page call has failed');
      await pressAlert(CALL);
      assert.deepEqual([opened.length, showing().length], [3, 0], 'and Call 911 on it calls at once');
    });
  }
}

const SRC = new URL('../src/', import.meta.url);

/**
 * Every text that a source file can build, as far as it can be read without running it: joined with +, in a template,
 * with concat or join, or through a name of the same file. What can't be read becomes "?".
 */
function builtTexts(path, code) {
  const file = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const named = new Map();
  const collect = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      named.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, collect);
  };
  collect(file);
  const read = (node, depth) => {
    const next = (one) => read(one, depth + 1);
    if (depth > 20) {
      return '?';
    }
    if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) {
      return node.text;
    }
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
      return next(node.expression);
    }
    if (ts.isTemplateExpression(node)) {
      return node.head.text + node.templateSpans.map((span) => next(span.expression) + span.literal.text).join('');
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      return next(node.left) + next(node.right);
    }
    if (ts.isIdentifier(node) && named.has(node.text)) {
      return next(named.get(node.text));
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { expression: on, name } = node.expression;
      if (name.text === 'concat') {
        return next(on) + node.arguments.map((one) => next(one)).join('');
      }
      if (name.text === 'join' && ts.isArrayLiteralExpression(on)) {
        return on.elements.map((one) => next(one)).join(node.arguments.length ? next(node.arguments[0]) : ',');
      }
    }
    return '?';
  };
  const found = [];
  const look = (node) => {
    const text = ts.isExpression(node) ? read(node, 0) : '';
    if (/tel:/i.test(text)) {
      found.push({ where: path, text });
      return;
    }
    ts.forEachChild(node, look);
  };
  look(file);
  return found;
}

const sources = () => readdirSync(SRC, { recursive: true }).filter((path) => /\.tsx?$/.test(path)).sort();
const read = (path) => readFileSync(new URL(path, SRC), 'utf8');

test('the search for a number that is built from parts finds each way to build it, and nothing else', () => {
  for (const code of ["f('tel:911')", "f('tel:' + 911)", "f('te' + 'l:9' + '11')", 'f(`tel:${9}11`)', "f(['tel', '911'].join(':'))", "f('tel:'.concat('911'))", "const N = '911'; f(`tel:${N}`)", "const A = 'tel:'; f(A + '911')"]) {
    assert.ok(builtTexts('one.ts', code).some(({ text }) => /tel:.*911/i.test(text)), code);
  }
  for (const code of ["f('tel:311')", 'f(`tel:${digits}`)', "f('Call 911')", "const label = 'tel'; f(label, 911)"]) {
    assert.ok(!builtTexts('one.ts', code).some(({ text }) => /tel:.*911/i.test(text)), code);
  }
  assert.deepEqual(builtTexts('one.ts', 'f(`tel:${digits}`)').map(({ text }) => text), ['tel:?'], 'a number it cannot read is named, not left out');
});

test('every call to 911 starts in one place: tel: with 911 in it stands once in the source, also built from parts, and only the filing numbers are put together while the app runs (#383)', () => {
  const texts = sources().flatMap((path) => builtTexts(path, read(path)));
  assert.deepEqual(texts.filter(({ text }) => /911/.test(text)), [{ where: 'lateWarning.ts', text: 'tel:911' }]);
  assert.deepEqual(texts.filter(({ text }) => !/911/.test(text)), [{ where: 'filing.ts', text: 'tel:??' }]);
});

test('nothing else asks the phone to open an address than these four places, so no call to 911 can start beside the one place (#383)', () => {
  const asks = [];
  for (const path of sources()) {
    const file = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const look = (node) => {
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'openURL') {
        asks.push(`${path}: ${ts.isCallExpression(node.parent) ? node.parent.arguments.map((one) => one.getText(file)).join(', ') : 'not called here'}`);
      }
      ts.forEachChild(node, look);
    };
    look(file);
  }
  assert.deepEqual(asks.sort(), ['app/result.tsx: tel', 'app/result.tsx: url', 'components/PolicyScreen.tsx: row.url', "lateWarning.ts: 'tel:911'"]);
});

/**
 * Every place of a page that calls 911 or has a button with 911 on it: the element, and what it is given for a press.
 * `call911` may stand nowhere but in `{...noLatePress(call911)}`.
 */
function buttonsIn(path, code) {
  const file = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const HELD = 'noLatePress(call911)';
  const found = [];
  const add = (element, how) => found.push(`${path}: ${element}, ${how}`);
  const texts = (node) => {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      return '';
    }
    return ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)
      ? node.text
      : node.getChildren(file).map(texts).join(' ');
  };
  const look = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const all = node.attributes.properties;
      const own = ts.isJsxOpeningElement(node) ? node.parent.children : [];
      const spread = all.filter((one) => ts.isJsxSpreadAttribute(one)).map((one) => one.expression.getText(file));
      const presses = all.filter((one) => ts.isJsxAttribute(one) && /^on(Press|LongPress|Accessibility(Tap|Action)|Click|Touch|Responder)/.test(one.name.getText(file)));
      if (spread.includes(HELD) || (/911/.test([...all, ...own].map(texts).join(' ')) && (spread.length > 0 || presses.length > 0))) {
        add(node.tagName.getText(file), presses.length === 0 && spread.join() === HELD ? 'held' : 'not by the one way');
      }
    }
    if (ts.isIdentifier(node) && node.text === 'call911' && !ts.isImportSpecifier(node.parent)) {
      const call = node.parent;
      if (!(ts.isCallExpression(call) && call.getText(file) === HELD && ts.isJsxSpreadAttribute(call.parent))) {
        add(call.getText(file), 'not by the one way');
      }
    }
    if (ts.isImportSpecifier(node) && node.propertyName?.text === 'call911') {
      add(node.getText(file), 'under another name');
    }
    ts.forEachChild(node, look);
  };
  look(file);
  return found;
}

test('the search for 911 buttons finds one that calls by another way, and leaves plain text alone', () => {
  const held = '<A label="Call 911" {...noLatePress(call911)} />';
  assert.deepEqual(buttonsIn('a.tsx', `const a = ${held};`), ['a.tsx: A, held']);
  for (const code of [
    '<A label="Call 911" onPress={call911} />',
    '<A label="Call 911" onPress={() => Linking.openURL(url)} />',
    '<A onPress={go}>Call 911</A>',
    '<A label="Help" onPress={() => call911()} />',
    '<A label="Help" {...noLatePress(() => call911())} />',
    '<A label="Call 911" {...noLatePress(other)} />',
    '<A label="Call 911" {...noLatePress(call911)} onPress={go} />',
    '<A label="Call 911" {...noLatePress(call911)} {...more} />',
  ]) {
    const found = buttonsIn('a.tsx', `const a = ${code};`);
    assert.ok(found.length > 0 && found.some((one) => !one.endsWith(', held')), code);
  }
  assert.ok(buttonsIn('a.tsx', "import { call911 as go } from './lateWarning';").length > 0);
  for (const code of ['<A title="Call 911." />', '<A>Call 911 if someone is in danger.</A>', '<A label="311" onPress={go} />', `<Card title="Call 911." lead={${held}} />`]) {
    assert.deepEqual(buttonsIn('a.tsx', `const a = ${code};`).filter((one) => one !== 'a.tsx: A, held'), [], code);
  }
});

test('every 911 button on a page calls through call911, behind the check for old presses, and each place that shows one is tested above (#383, #393)', () => {
  const pages = sources().filter((path) => path !== 'lateWarning.ts');
  assert.deepEqual(pages.flatMap((path) => buttonsIn(path, read(path))), ['app/result.tsx: DestructiveButton, held', 'components/DangerLink.tsx: TextLink, held']);
  const links = pages.flatMap((path) => Array(read(path).split('<DangerLink').length - 1).fill(path));
  assert.deepEqual(links, ['app/(tabs)/index.tsx', 'components/ResultBar.tsx']);
});
