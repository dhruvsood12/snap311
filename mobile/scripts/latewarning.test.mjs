import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { appModule, freshModule, stubModule } from './appModules.mjs';
import { liveApp, shownText } from './renderApp.mjs';
import { BACK, LINK, assertLinkInBar } from './linkInBar.mjs';
import { clock, passTime as pass } from './phoneClock.mjs';
import { alerts, asked, breakAppState, closeAlerts, dialWith, drawAlerts, example, falseActiveWhen, front, keyboard, log, looks, open, opened, pausePhone, phoneIs, pressAlert, rebuildScreen, reports, rest, setKeyboard, settle, showing, takeDown, tellApp, turnApp, type, watching } from './resultScreen.mjs';

const HERE = { lat: 37.7614, lng: -122.4313, address: '200 Main St', accuracy: 12, source: 'gps' };
stubModule('../../location', { ...(await appModule('location.ts')), photoLocation: async () => null, locateHere: async () => HERE });
stubModule('../../photo', { discardPhoto() {}, photoFinished: () => false, recordPicked() {}, releasePhoto() {}, sweepPhotoCache() {} });
stubModule('expo-image-picker', {
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  launchCameraAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///two.jpg', exif: null }] }),
  launchImageLibraryAsync: async () => ({ canceled: true }),
});

const looksBefore = looks();
phoneIs('android');
await appModule('lateWarning.ts');
phoneIs('ios');
const looksOnLoad = looks() - looksBefore;

const SAFE = { ...example('report.response.json'), title: 'Pothole', language: 'en' };
const DANGER = { ...SAFE, title: 'Power line down', description: 'A power line is down across the sidewalk.', emergency: true };
const CARD = 'This looks dangerous. Call 911.';
const TITLE = 'Possible emergency';
const TEXT = 'What you sent earlier looks dangerous. If anyone is in danger, call 911.';
const LATER_TITLE = 'Another possible emergency';
const LATER_TEXT = 'This is a new warning about something you sent. If anyone is in danger, call 911.';
const CHANGE = 'Change category';
const WRITE = 'Write my report';
const CLOSE = 'Close';
const CALL = 'Call 911';
const HOLD = 2100;
const SECONDS = `${HOLD / 1000} seconds`;
const WAIT = 10000;
const AWAY = { ios: ['inactive', 'background'], android: ['background'] };
const noCall = () => Promise.reject(new Error('Unable to open URL: tel:911'));

async function writing(t, os = 'ios') {
  const screen = await open(t);
  phoneIs(os);
  t.after(() => phoneIs('ios'));
  await screen.press(WRITE);
  assert.equal(reports.length, 1);
  log.length = 0;
  return screen;
}

function leaveAndReturn() {
  turnApp('background');
  turnApp('active');
}

const card = (screen) => screen.up() && screen.text().includes(CARD);

function assertAlert(asks, why) {
  assert.equal(alerts.length, asks, `${why}: the phone was asked ${alerts.length} times`);
  const up = showing();
  assert.equal(up.length, 1, `${why}: ${up.length} alerts are up`);
  assert.deepEqual([up[0].title, up[0].text], up[0].title === LATER_TITLE ? [LATER_TITLE, LATER_TEXT] : [TITLE, TEXT], why);
}

test('the alert: Close, then Call 911, which both phones make the main button; a tap outside does not close it', async (t) => {
  const screen = await writing(t);
  screen.tap(BACK);
  await screen.answer(0, DANGER);
  assertAlert(1, 'the alert');
  const { buttons, options } = alerts[0];
  assert.deepEqual(buttons.map((button) => button.text), [CLOSE, CALL], 'Android gives the last button the main place');
  assert.deepEqual(buttons.map((button) => button.isPreferred), [undefined, true], 'an iPhone gives it to the preferred one, and to the cancel one if none is');
  assert.deepEqual(buttons.map((button) => button.style), ['cancel', undefined], 'and nothing is styled as destructive');
  assert.equal(options.cancelable, false);
});

for (const [name, leave] of [
  ['Back', (screen) => screen.tap(BACK)],
  ['a swipe back', (screen) => screen.swipeBack()],
]) {
  test(`an emergency that arrives after ${name} shows the phone's own alert, once, and nothing else (#317)`, async (t) => {
    const screen = await writing(t);
    leave(screen);
    assert.equal(screen.up(), false);
    const sent = asked.length;
    await screen.answer(0, DANGER);
    await screen.pass(5000);
    assertAlert(1, name);
    assert.deepEqual(log, [], 'no speech and no focus move from the app: the phone reads its own alert');
    assert.equal(asked.length, sent, 'nothing is sent');
    await pressAlert(CLOSE);
    await screen.pass(5000);
    assert.deepEqual([showing().length, alerts.length, opened], [0, 1, []], 'Close closes it for good and does nothing else');
  });
}

test('a normal answer or a failure that arrives after Back stays silent, as before', async (t) => {
  for (const [name, land] of [['a normal answer', (one) => one.answer(SAFE)], ['a failure', (one) => one.fail()]]) {
    await t.test(name, async (one) => {
      const screen = await writing(one);
      screen.tap(BACK);
      land(reports[0]);
      await screen.pass(5000);
      assert.deepEqual([alerts.length, log], [0, []]);
    });
  }
});

const LEAVING = {
  Back: { start: (screen) => screen.tap(BACK), finish: (screen) => screen.gone() },
  'a swipe back': { start: (screen) => screen.swipeBack(), finish: (screen) => screen.gone() },
  'another screen opening on top': {
    start: (screen) => {
      screen.holdFrames();
      screen.cover();
    },
    finish: (screen) => screen.release(),
  },
};
const LANDS = {
  'just before it starts, not drawn yet': async (screen, way) => {
    screen.holdFrames();
    await screen.answer(0, DANGER);
    way.start(screen);
    way.finish(screen);
  },
  'just before it starts, drawn, with React still to run its effects': async (screen, way) => {
    screen.holdEffects();
    await screen.answer(0, DANGER);
    way.start(screen);
    way.finish(screen);
  },
  'after it starts and before the screen goes': async (screen, way) => {
    way.start(screen);
    await screen.answer(0, DANGER);
    way.finish(screen);
  },
  'after the screen has gone': async (screen, way) => {
    way.start(screen);
    way.finish(screen);
    await screen.answer(0, DANGER);
  },
};

for (const [way, steps] of Object.entries(LEAVING)) {
  for (const [when, land] of Object.entries(LANDS)) {
    test(`${way}, and the emergency lands ${when}: exactly one of card or alert (#317)`, async (t) => {
      const screen = await writing(t);
      screen.slowly();
      await land(screen, steps);
      await screen.pass(3000);
      assert.equal(card(screen), false, 'never both: no card is left under the alert');
      assertAlert(1, 'never neither');
      await pressAlert(CLOSE);
      if (screen.up()) {
        screen.uncover();
        await screen.pass(3000);
        assert.equal(card(screen), false, 'nor when the person comes back to Result');
        assert.ok(screen.has(WRITE) && !screen.text().includes('Claude is writing it'), 'which is ready to use again');
      }
      assert.equal(showing().length, 0);
      assert.equal(watching(), 0, 'nothing is left watching the app');
    });
  }
}

test('leaving in the first second of the card brings the alert once; after a second on screen the card counts as seen', async (t) => {
  for (const [ms, count, leave] of [
    [0, 1, 'swipeBack'],
    [950, 1, 'swipeBack'],
    [950, 1, 'cover'],
    [1000, 0, 'swipeBack'],
    [1000, 0, 'cover'],
  ]) {
    await t.test(`${leave} at ${ms} ms`, async (one) => {
      const screen = await writing(one);
      await screen.answer(0, DANGER);
      assert.ok(card(screen));
      await screen.pass(ms);
      assert.equal(alerts.length, 0, 'never while the card is up');
      screen[leave]();
      await screen.pass(3000);
      assert.equal(alerts.length, count);
      await closeAlerts();
      if (leave === 'cover') {
        screen.uncover();
        await screen.pass(500);
        assert.equal(card(screen), count === 0, 'a seen card is still there; one the alert spoke for is not');
        screen.cover();
        assert.equal(alerts.length, count, 'and never twice for one answer');
        screen.uncover();
        await screen.pass(500);
        screen.swipeBack();
        await screen.pass(3000);
        assert.ok(!screen.up());
        assert.equal(alerts.length, count, 'nor when they then go back');
      }
      assert.equal(watching(), 0, 'nothing is left watching the app');
    });
  }
});

test('a card does not count as seen while it is covered by another screen, by the category list or by another app', async (t) => {
  await t.test('covered from the first moment, then left', async (one) => {
    const screen = await writing(one);
    screen.holdFrames();
    screen.cover();
    await screen.answer(0, DANGER);
    screen.release();
    await screen.pass(5000);
    screen.gone();
    assertAlert(1, 'covered');
  });
  await t.test('the list opened half a second after the app came back, then left', async (one) => {
    const screen = await writing(one);
    turnApp('background');
    await screen.answer(0, DANGER);
    await screen.pass(60000);
    turnApp('active');
    await screen.pass(500);
    screen.tap(CHANGE);
    await screen.pass(5000);
    assert.ok(screen.text().includes('What is this?'));
    screen.tap(BACK);
    assert.ok(card(screen), 'Back closes the list and brings the card back (M7)');
    screen.tap(BACK);
    assertAlert(1, 'half a second is not a second');
  });
  for (const [ms, count] of [[950, 1], [1000, 0]]) {
    await t.test(`arrived in the background, left ${ms} ms after opening the app`, async (one) => {
      const screen = await writing(one);
      turnApp('background');
      await screen.answer(0, DANGER);
      await screen.pass(60000);
      turnApp('active');
      await screen.pass(ms);
      screen.swipeBack();
      assert.equal(showing().length, count);
    });
  }
  await t.test('the app put away in the first second starts the second again', async (one) => {
    const screen = await writing(one);
    await screen.answer(0, DANGER);
    await screen.pass(500);
    turnApp('inactive');
    await screen.pass(5000);
    turnApp('active');
    await screen.pass(950);
    screen.swipeBack();
    assertAlert(1, 'not a full second on screen');
  });
});

test('with a new photo already started, the alert comes up over it and Close leaves that photo exactly as it was', async (t) => {
  const screen = await writing(t);
  await screen.replacePhoto('two');
  log.length = 0;
  const before = screen.html();
  await screen.answer(0, DANGER);
  await screen.pass(3000);
  assertAlert(1, 'new photo');
  assert.equal(screen.html(), before, 'no card on the new photo');
  await pressAlert(CLOSE);
  assert.equal(screen.html(), before);
  assert.ok(screen.up() && screen.has(WRITE));
  assert.deepEqual(log, []);
  await screen.press(WRITE);
  await screen.answer(1, DANGER);
  await screen.pass(3000);
  assert.ok(card(screen), 'an emergency about the new photo is its own card');
  assert.equal(alerts.length, 1, 'with no alert beside it');
});

test('over the Report screen, with a photo taken and a note half typed, Close leaves both exactly as they were', async (t) => {
  const screen = await writing(t);
  screen.tap(BACK);
  const report = await liveApp('app/(tabs)/index.tsx', 'default');
  t.after(() => report.unmount());
  report.press('Take photo');
  await screen.pass(2000);
  type('Note, optional', 'Deep hole by the g');
  const before = report.html();
  assert.match(shownText(before), /200 Main St .* Deep hole by the g /);
  log.length = 0;
  await screen.answer(0, DANGER);
  await screen.pass(2000);
  assertAlert(1, 'over Report');
  assert.equal(report.html(), before);
  await pressAlert(CLOSE);
  await screen.pass(2000);
  assert.equal(report.html(), before);
  assert.deepEqual([log, opened], [[], []]);
});

for (const [os, name] of [['ios', 'ios'], ['android', "Android's alert over a page loaded as on an iPhone"]]) {
  test(`${name}, two late alerts over Result, one after the other: Close moves no focus, says nothing, and leaves the page and the 911 link in its bar exactly as they were (#379, #380)`, async (t) => {
    const screen = await writing(t, os);
    await screen.replacePhoto('two');
    await screen.press(WRITE);
    await screen.replacePhoto('three');
    log.length = 0;
    const before = screen.html();
    await screen.answer(0, DANGER);
    await screen.answer(1, DANGER);
    assertAlert(1, 'the first one');
    await pressAlert(CLOSE);
    assertAlert(2, 'the second one, after the answer');
    await screen.pass(HOLD);
    await pressAlert(CLOSE);
    await screen.pass(3000);
    assert.deepEqual([showing().length, watching()], [0, 0]);
    assert.deepEqual(log, [], 'no focus move and no speech');
    assert.equal(screen.html(), before);
    assertLinkInBar(screen.html(), 'after both alerts');
    screen.tap(LINK);
    assert.deepEqual([opened, alerts.length], [['tel:911'], 2], 'the link calls once and asks for no alert');
  });

  test(`${name}, a call from the late alert, and the person comes back to Result: the page and the 911 link in its bar are as they were, and the link calls once (#379, #380)`, async (t) => {
    const screen = await writing(t, os);
    await screen.replacePhoto('two');
    log.length = 0;
    const before = screen.html();
    await screen.answer(0, DANGER);
    await pressAlert(CALL);
    leaveAndReturn();
    await screen.pass(3000);
    assert.deepEqual([opened, showing().length, watching(), log], [['tel:911'], 0, 0, []]);
    assert.equal(screen.html(), before);
    assertLinkInBar(screen.html(), 'back from the call');
    screen.tap(LINK);
    assert.deepEqual([opened, alerts.length], [['tel:911', 'tel:911'], 1]);
  });
}

test('Result covered while Claude writes, by a link that opens another screen for example: the alert, then a Result that works again', async (t) => {
  const screen = await writing(t);
  screen.cover();
  await screen.pass(1000);
  log.length = 0;
  await screen.answer(0, DANGER);
  await screen.pass(3000);
  assertAlert(1, 'covered');
  assert.deepEqual(log, [], 'the hidden Result stays silent');
  await pressAlert(CLOSE);
  screen.uncover();
  await screen.pass(3000);
  assert.ok(!card(screen) && !screen.text().includes('Claude is writing it'));
  await screen.press(WRITE);
  assert.equal(reports.length, 2, 'Write my report is not dead');
});

test('a late emergency that lands on a covered Result does not stop the newer request it is still waiting for', async (t) => {
  const screen = await writing(t);
  await screen.press(CHANGE);
  await screen.press('Damaged sidewalk, Image model, 0.11');
  await screen.press('Use this category');
  await screen.press(WRITE);
  screen.cover();
  await screen.answer(0, DANGER);
  assertAlert(1, 'the older request');
  assert.ok(screen.text().includes('Claude is writing it'), 'the newer one is still being written');
  await screen.answer(1, SAFE);
  assert.ok(screen.has('Copy report'));
});

test('an emergency that arrives while the app is in the background waits, and shows once when the app is opened, and on an iPhone once more after each later trip (#359)', async (t) => {
  for (const [state, then] of [['background', 'inactive'], ['inactive', 'background']]) {
    await t.test(state, async (one) => {
      const screen = await writing(one);
      screen.tap(BACK);
      turnApp(state);
      await screen.answer(0, DANGER);
      await screen.pass(60000);
      assert.equal(alerts.length, 0);
      turnApp(then);
      assert.equal(alerts.length, 0);
      turnApp('active');
      assertAlert(1, 'opened again');
      turnApp('background');
      turnApp('active');
      assert.deepEqual([alerts.length, showing().length], [2, 2], 'an iPhone keeps the alert it was given, and the app asks for one more');
      await closeAlerts();
      assert.deepEqual([alerts.length, watching()], [2, 0]);
    });
  }
});

test('on an iPhone, a warning that arrives while the app is only inactive, under Notification Center for example, shows once when it is active again', async (t) => {
  const screen = await writing(t);
  screen.tap(BACK);
  turnApp('inactive');
  await screen.answer(0, DANGER);
  await screen.pass(5000);
  assert.equal(alerts.length, 0);
  turnApp('active');
  assertAlert(1, 'active again');
  turnApp('inactive');
  turnApp('active');
  assertAlert(1, 'and it is not asked twice');
  await pressAlert(CLOSE);
  assert.equal(watching(), 0);
});

test('Android drops the alert without a word if it is asked just as the app is paused: it shows when the app comes back, and a later one still shows (#317)', async (t) => {
  const screen = await writing(t, 'android');
  await screen.replacePhoto('two');
  await screen.press(WRITE);
  screen.tap(BACK);
  pausePhone();
  await screen.answer(0, DANGER);
  assert.deepEqual([alerts.length, showing().length], [1, 0], 'asked, and dropped: nothing is up and nobody was told');
  turnApp('background');
  await screen.pass(30000);
  turnApp('active');
  assertAlert(2, 'back in the app');
  await pressAlert(CLOSE);
  assert.equal(showing().length, 0);
  turnApp('background');
  turnApp('active');
  assert.equal(showing().length, 0, 'answered, so it is not shown again');
  await screen.answer(1, DANGER);
  assertAlert(3, 'a later emergency');
});

test('on Android a warning stays owed until a button is pressed: each return to the app shows it once, never two at a time', async (t) => {
  const screen = await writing(t, 'android');
  screen.tap(BACK);
  await screen.answer(0, DANGER);
  assertAlert(1, 'shown');
  for (const asks of [2, 3]) {
    turnApp('background');
    await screen.pass(60000);
    assert.equal(alerts.length, asks - 1, 'nothing is asked while the app is away');
    turnApp('active');
    await screen.pass(1000);
    assertAlert(asks, 'on return');
  }
  await pressAlert(CLOSE);
  turnApp('background');
  turnApp('active');
  assert.deepEqual([showing().length, watching()], [0, 0]);
});

test(`loading lateWarning.ts on Android already uses AppState, so the false 'active' that Android sends after the first use is over before any report is sent; used later, it can cost a 911 warning`, () => {
  assert.ok(looksOnLoad > 0, 'keep the look at AppState.currentState at the top of lateWarning.ts: it is not a plain starting value');
});

test('Result loads lateWarning.ts together with itself, not only when a warning comes: later, its look at AppState can cost a 911 warning', () => {
  const app = (path) => new URL(`../${path}`, import.meta.url);
  assert.match(readFileSync(app('src/app/result.tsx'), 'utf8'), /^import \{ (?:\w+, )*warnAway(?:, \w+)* \} from '\.\.\/lateWarning';$/m, 'result.tsx imports it at the top');
  if (existsSync(app('metro.config.js'))) {
    const metro = readFileSync(app('metro.config.js'), 'utf8');
    assert.match(metro, /require\('expo\/metro-config'\)/, 'the bundler starts from the defaults of Expo; those of React Native turn inlineRequires on');
    assert.doesNotMatch(metro, /inlineRequires(?!: false)/, 'with inlineRequires on, an import runs only when it is first used');
  }
});

for (const [when, moment] of [
  ['as soon as the app is watched', 'watched'],
  ['before the first alert call has returned', 'asked'],
  ['right after the first alert call', 'after'],
]) {
  for (const times of [1, 2]) {
    test(`Android says 'active' ${times === 1 ? 'once' : 'twice'} by itself ${when}, with the app open all along: one alert, and Close leaves nothing behind it`, async (t) => {
      const screen = await writing(t, 'android');
      await screen.replacePhoto('two');
      await screen.press(WRITE);
      screen.tap(BACK);
      const warn = async (which) => {
        const early = moment === 'after' ? null : falseActiveWhen(moment, times);
        reports[which].answer(DANGER);
        if (moment === 'after') {
          for (let i = 0; showing().length === 0; i += 1) {
            assert.ok(i < 20, 'the warning never came up');
            await new Promise((resolve) => setImmediate(resolve));
          }
          for (let i = 0; i < times; i += 1) {
            tellApp('active');
          }
        }
        await screen.settle();
        assert.equal(early?.sent ?? times, times, 'the phone really said it');
      };
      await warn(0);
      assertAlert(1, 'the first warning');
      turnApp('background');
      turnApp('active');
      assertAlert(2, 'a real return still asks again');
      await pressAlert(CLOSE);
      assert.deepEqual([showing().length, watching()], [0, 0], 'nothing is left under it');
      await warn(1);
      assertAlert(3, 'a later warning, after one that was seen on a return');
      await screen.pass(HOLD);
      await pressAlert(CLOSE);
      assert.deepEqual([showing().length, watching()], [0, 0], 'nothing is left under it');
    });
  }
}

for (const [name, arrive] of [
  ['was asked for just as the app paused and dropped without a word', async (screen) => {
    pausePhone();
    await screen.answer(0, DANGER);
    assert.deepEqual([alerts.length, showing().length], [1, 0], 'asked and dropped');
    turnApp('background');
  }],
  ['arrived when the app was already away', async (screen) => {
    turnApp('background');
    await screen.answer(0, DANGER);
    assert.equal(alerts.length, 0, 'not asked for yet');
  }],
]) {
  for (const times of [0, 1, 2]) {
    test(`Android: a warning that ${name} is up on return, after ${times} false 'active' while still away`, async (t) => {
      const screen = await writing(t, 'android');
      screen.tap(BACK);
      await arrive(screen);
      for (let i = 0; i < times; i += 1) {
        tellApp('active');
        assert.equal(showing().length, 0, 'a paused Android drops what is asked now');
      }
      await screen.pass(30000);
      const before = alerts.length;
      turnApp('active');
      assertAlert(before + 1, 'the real return');
      await pressAlert(CLOSE);
      assert.deepEqual([showing().length, watching()], [0, 0]);
    });
  }
}

test('if Android takes the alert down to show another one, it comes back', async (t) => {
  const screen = await writing(t, 'android');
  screen.tap(BACK);
  await screen.answer(0, DANGER);
  takeDown(alerts[0]);
  assertAlert(2, 'taken down, not closed');
});

async function twoAfterBack(t, os) {
  const screen = await writing(t, os);
  await screen.replacePhoto('two');
  await screen.press(WRITE);
  assert.equal(reports.length, 2);
  screen.tap(BACK);
  return screen;
}

for (const os of ['ios', 'android']) {
  test(`${os}, a second emergency while the alert is up waits behind it and gets an alert of its own after the answer (#379)`, async (t) => {
    const screen = await twoAfterBack(t, os);
    await screen.answer(0, DANGER);
    await screen.answer(1, DANGER);
    assertAlert(1, 'one alert at a time');
    await pressAlert(CLOSE);
    assertAlert(2, 'Close has answered the first one only');
    await screen.pass(5000);
    await pressAlert(CLOSE);
    await screen.pass(5000);
    assert.deepEqual([showing().length, watching()], [0, 0], 'and Close really closes that one, with no third one behind it');
  });
}

test('a second emergency while one waits in the background adds nothing', async (t) => {
  const screen = await twoAfterBack(t);
  turnApp('background');
  await screen.answer(0, DANGER);
  await screen.answer(1, DANGER);
  await screen.pass(60000);
  assert.equal(watching(), 1, 'one waits, not two');
  turnApp('active');
  assertAlert(1, 'one alert');
  await pressAlert(CLOSE);
  turnApp('background');
  turnApp('active');
  assert.equal(alerts.length, 1);
});

test('an emergency that arrives after Close shows again', async (t) => {
  const screen = await twoAfterBack(t);
  await screen.answer(0, DANGER);
  await pressAlert(CLOSE);
  await screen.answer(1, DANGER);
  assertAlert(2, 'a new alert');
});

test('Call 911 on the alert opens the dialler once and closes the alert', async (t) => {
  const screen = await writing(t);
  screen.tap(BACK);
  await screen.answer(0, DANGER);
  await pressAlert(CALL);
  assert.deepEqual([opened, showing().length, alerts.length], [['tel:911'], 0, 1]);
});

test('if the dialler cannot open, the alert comes back, so 911 stays on screen to dial by hand', async (t) => {
  const screen = await writing(t);
  screen.tap(BACK);
  await screen.answer(0, DANGER);
  dialWith(async () => {
    throw new Error('Unable to open URL: tel:911');
  });
  await pressAlert(CALL);
  assertAlert(2, 'the same words, with the number in them');
  await pressAlert(CLOSE);
  assertAlert(3, `for ${SECONDS} the second tap of a double tap cannot close it`);
  await screen.pass(HOLD);
  await pressAlert(CLOSE);
  assert.equal(showing().length, 0);
});

for (const [name, opens] of [['opens', true], ['fails', false]]) {
  test(`an emergency that arrives after Call 911 is pressed, before the dialler ${name}, does not get in its way and shows once: not lost, and not twice`, async (t) => {
    const screen = await twoAfterBack(t);
    await screen.answer(0, DANGER);
    let dial = null;
    dialWith(() => new Promise((resolve, reject) => {
      dial = () => (opens ? resolve(true) : reject(new Error('Unable to open URL: tel:911')));
    }));
    await pressAlert(CALL);
    assert.equal(showing().length, 0, 'the alert is down while the phone dials');
    await screen.answer(1, DANGER);
    assert.deepEqual([alerts.length, showing().length], [1, 0], 'the new one waits');
    dial();
    await screen.settle();
    if (opens) {
      assert.equal(alerts.length, 1, 'and it still waits while the call is on its way');
      turnApp('background');
      await screen.pass(60000);
      turnApp('active');
    }
    assertAlert(2, opens ? 'back from the call' : 'one alert for both');
    turnApp('inactive');
    turnApp('active');
    assertAlert(2, 'and no second one');
    await screen.pass(HOLD);
    await pressAlert(CLOSE);
    assert.deepEqual([showing().length, alerts.length, watching()], [0, 2, 0], 'one Close ends it');
  });
}

const TYPING = { visible: true, cursor: true };
const NOBODY = {};

async function phone(t, os, state = TYPING) {
  const { warnAway } = await appModule('lateWarning.ts');
  alerts.length = 0;
  opened.length = 0;
  phoneIs(os);
  dialWith(async () => true);
  setKeyboard(state);
  t.after(async () => {
    await rest();
    phoneIs('ios');
  });
  return warnAway;
}

function finger(text) {
  const alert = front();
  assert.ok(alert, `an alert is up to press ${text} on`);
  alert.up = false;
  return alert.buttons.find((button) => button.text === text).onPress;
}

const tap = (text) => finger(text)();
const press = (alert, text) => {
  alert.up = false;
  alert.buttons.find((button) => button.text === text).onPress();
};
const gone = (why) => assert.deepEqual([showing().length, watching()], [0, 0], why);

/** An iPhone keeps the alerts from before a trip behind the front one. Once that is answered, Close on them only takes them away. */
const closeTheRest = () => showing().forEach((alert) => press(alert, CLOSE));
const called = (why) => {
  assert.equal(showing().length, 0, why);
  assert.ok(watching() <= 1, `${why}: only one may watch for the return, and ${watching()} do`);
  leaveAndReturn();
  gone(`${why}, and back in the app`);
};
const held = (asks, why) => {
  assertAlert(asks, why);
  assert.deepEqual(opened, [], `${why}: nothing is dialled`);
};

/**
 * Keeps the rule of #379 and #359 beside the code, for the tests with every order. It goes by what the phone shows and what the
 * person presses, never by the code: which warnings are open, what each alert stood for when it came up, until when
 * Close and the first Call 911 are held, and whether the next alert has to wait for a call. On an iPhone the alerts from
 * before a trip to the background stay up behind the one that was asked for on return, and an alert that is up already when
 * Call 911 is pressed on another one stays up while the call opens: the app can't take it back.
 */
function ruleKeeper(os, isTyping) {
  let open = [];
  let seen = 0;
  let pressedAt = -Infinity;
  let closeFrom = 0;
  let callFrom = 0;
  let heldOnce = false;
  let call = null;
  let afterCall = false;
  let first = true;
  const meaning = new Map();
  let calls = 0;
  let says = 'active';
  let trips = 0;
  const isOpenOn = (alert) => meaning.get(alert).all.some((warning) => open.includes(warning));
  const answer = (warnings) => {
    const left = open.filter((warning) => !warnings.includes(warning));
    heldOnce = left.length === open.length && heldOnce;
    open = left;
    afterCall = afterCall && open.length > 0;
    for (const alert of showing()) {
      meaning.get(alert).leftOver ||= !isOpenOn(alert);
    }
  };
  const callIsOver = () => {
    call = null;
    afterCall = open.length > 0;
  };
  return {
    lands() {
      open = [...open, { shown: false, words: first ? TITLE : LATER_TITLE }];
      first = false;
    },
    pressed(alert, text) {
      const { all, fresh, closeUntil, callUntil } = meaning.get(alert);
      pressedAt = clock.now;
      if (text === CLOSE) {
        answer(clock.now < closeFrom ? [] : all);
      } else if (clock.now < Math.min(callUntil, callFrom)) {
        heldOnce = true;
        callFrom = 0;
      } else {
        calls += 1;
        answer(clock.now < closeUntil ? all.filter((warning) => !fresh.includes(warning)) : all);
        heldOnce = false;
        for (const other of showing()) {
          meaning.get(other).wasUp = true;
        }
        call = { left: false, since: clock.now };
      }
    },
    callFails(alert) {
      const { all } = meaning.get(alert);
      for (const warning of all) {
        warning.words = TITLE;
      }
      open = [...open, ...all.filter((warning) => !open.includes(warning))];
      callIsOver();
    },
    /** A call from a page: it goes out at once and answers no warning (#383). */
    pageCalls() {
      pressedAt = clock.now;
      calls += 1;
      call = { left: false, since: clock.now };
    },
    pageCallFails: callIsOver,
    appIs(state) {
      says = state;
      trips += state === 'background' ? 1 : 0;
      if (!call) {
        return;
      }
      call.left ||= state === 'background';
      call.since = clock.now;
      if (state === 'active' && call.left) {
        callIsOver();
      }
    },
    timePasses(isOpen) {
      if (call && says === 'active' && (isOpen || os === 'ios') && clock.now >= call.since + WAIT) {
        callIsOver();
      }
    },
    look(isOpen, flying = false) {
      let wrong = null;
      for (const alert of alerts.slice(seen)) {
        const all = [...open];
        const fresh = all.filter((warning) => !warning.shown);
        if (call || all.length === 0 || says !== 'active') {
          return `an alert came up with ${all.length} warnings open, ${call ? 'in front of a call' : 'no call'}, the app is told to be ${says}`;
        }
        if (fresh.length > 0 && isTyping) {
          closeFrom = alert.at + HOLD;
          callFrom = heldOnce ? 0 : closeFrom;
        } else if (afterCall || (fresh.length > 0 && alert.at < pressedAt + HOLD)) {
          closeFrom = alert.at + HOLD;
        }
        const words = all.some((warning) => warning.words === TITLE) ? TITLE : LATER_TITLE;
        if (alert.title !== words) {
          wrong ??= `the alert says "${alert.title}" and not "${words}"`;
        }
        if (alert.text !== (words === TITLE ? TEXT : LATER_TEXT)) {
          wrong ??= `the alert "${alert.title}" says "${alert.text}"`;
        }
        afterCall = false;
        for (const warning of fresh) {
          warning.shown = true;
        }
        meaning.set(alert, { all, fresh, trips, closeUntil: closeFrom, callUntil: callFrom, leftOver: false, wasUp: false });
      }
      seen = alerts.length;
      const up = showing().filter((alert) => os === 'android' || (meaning.get(alert).trips === trips && (isOpenOn(alert) || !meaning.get(alert).leftOver) && !(call && meaning.get(alert).wasUp)));
      if (up.length > 1 || (up.length === 1 && !isOpenOn(up[0]))) {
        return `${up.length} up, and nothing open that it stands for`;
      }
      const due = open.length > 0 && !call;
      if (isOpen && !flying && up.length !== (due ? 1 : 0)) {
        return `${up.length} up, ${open.length} open, ${call ? 'a call is on its way' : 'no call'}`;
      }
      return opened.length === calls ? wrong : `${opened.length} calls for ${calls}`;
    },
    owes: () => open.length > 0,
    forget() {
      alerts.length = 0;
      opened.length = 0;
      calls = 0;
      seen = 0;
      meaning.clear();
    },
  };
}

/** What the app does once a promise is settled runs at the end of the same step, before the phone's next message. */
async function promises() {
  for (let i = 0; i < 4; i += 1) {
    await null;
  }
}

const orderOf = (names, length, code) => Array.from({ length }, (_, at) => names[Math.floor(code / names.length ** at) % names.length]);

for (const os of ['ios', 'android']) {
  test(`${os}, whatever happens, in any order: never two alerts without a trip out of the app in between, a warning not answered is up whenever the app is open and no call is on its way, Call 911 calls at every press, and a later warning always shows`, async (t) => {
    const { warnAway } = await freshModule('lateWarning.ts');
    await phone(t, os, NOBODY);
    let failDial = null;
    let from = null;
    let heard = false;
    dialWith(() => {
      const call = { from, again: null };
      failDial = call;
      heard = true;
      return { then: (_, again) => {
        call.again = again;
      } };
    });
    const rule = ruleKeeper(os, false);
    let isOpen = true;
    let told = true;
    let left = false;
    const turn = (state) => {
      rule.appIs(state);
      turnApp(state);
    };
    const tellAway = () => {
      if (!told) {
        told = true;
        turn('background');
      }
    };
    const push = (text) => {
      const alert = front();
      if (alert && isOpen) {
        rule.pressed(alert, text);
        from = alert;
        press(alert, text);
      }
    };
    const steps = {
      arrives: () => {
        left = rule.owes() ? left : !isOpen;
        rule.lands();
        warnAway();
      },
      close: () => push(CLOSE),
      call: () => push(CALL),
      dialFails: () => {
        if (failDial) {
          const failing = failDial;
          failDial = null;
          left = rule.owes() ? left : !isOpen;
          rule.callFails(failing.from);
          failing.again();
          heard = true;
        }
      },
      takenDown: () => {
        if (os === 'android' && showing().length) {
          takeDown(showing()[0]);
        }
      },
      paused: () => {
        told = isOpen ? false : told;
        isOpen = false;
        left = true;
        pausePhone();
      },
      told: () => {
        told = true;
        isOpen = false;
        left = true;
        turn('background');
      },
      falseActive: () => {
        const canCome = rule.owes() ? !isOpen || !left : looksOnLoad === 0;
        if (os === 'android' ? canCome : isOpen) {
          tellAway();
          rule.appIs('active');
          tellApp('active');
        }
      },
      opened: () => {
        if (!isOpen) {
          tellAway();
          isOpen = true;
          turn('active');
        }
      },
      tenSeconds: () => {
        pass(WAIT);
        rule.timePasses(isOpen);
      },
    };
    const names = Object.keys(steps);
    const take = async (name, path) => {
      steps[name]();
      if (heard) {
        heard = false;
        await promises();
      }
      const wrong = rule.look(isOpen);
      if (wrong) {
        assert.fail(`${path.join(', ')}: ${wrong}, the app ${isOpen ? 'open' : 'away'}`);
      }
    };
    const LENGTH = 5;
    let runs = 0;
    for (let code = 0; code < names.length ** LENGTH; code += 1) {
      rule.forget();
      const path = [];
      for (const name of [...orderOf(names, LENGTH, code), 'opened', 'tenSeconds', 'close', 'tenSeconds', 'close']) {
        path.push(name);
        await take(name, path);
      }
      while (os === 'ios' && showing().length > 0 && path.length < 30) {
        path.push('close');
        await take('close', path);
      }
      if (rule.owes() || showing().length || watching()) {
        assert.fail(`${path.join(', ')}: every alert has been read and closed, and something is left`);
      }
      await take('tenSeconds', path);
      path.push('arrives');
      await take('arrives', path);
      assert.equal(showing().length, 1, `${path.join(', ')}: the later warning shows`);
      await take('tenSeconds', path);
      await take('close', path);
      await take('tenSeconds', path);
      failDial = null;
      runs += 1;
    }
    assert.equal(runs, 100000, 'every order of 5 steps from 10');
    assert.equal(watching(), 0);
  });
}

for (const os of ['ios', 'android']) {
  test(`${os}, a warning comes while someone types: it is up at once, and Close counts only when the newest warning on it has been up for ${SECONDS}, so a finger that types on cannot close one unread`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    assertAlert(1, 'at once');
    let asks = 1;
    const came = clock.now;
    for (const ms of [0, 700, HOLD - 701]) {
      pass(ms);
      tap(CLOSE);
      asks += 1;
      held(asks, `Close after ${clock.now - came} ms`);
      warnAway();
      held(asks, 'and it is still owed: a second warning waits for the next alert');
    }
    pass(1);
    tap(CLOSE);
    asks += 1;
    held(asks, `${SECONDS} after the first warning came, but the last one has only just come up`);
    pass(HOLD - 1);
    tap(CLOSE);
    asks += 1;
    held(asks, `${HOLD - 1} ms after the last one came up`);
    pass(1);
    tap(CLOSE);
    gone(`exactly ${SECONDS} after it came up, and one Close answers them all`);
    assert.equal(alerts.length, asks);
    warnAway();
    assertAlert(asks + 1, 'a later warning still comes');
    tap(CLOSE);
    held(asks + 2, `with ${SECONDS} of its own`);
  });

  for (const ms of [0, 700, HOLD - 1, HOLD]) {
    test(`${os}, someone types and the first Close comes after ${ms} ms: ${ms < HOLD ? 'the alert comes again' : 'it closes for good'}`, async (t) => {
      const warnAway = await phone(t, os);
      warnAway();
      pass(ms);
      tap(CLOSE);
      if (ms < HOLD) {
        held(2, 'again');
      } else {
        gone('answered');
      }
    });
  }

  test(`${os}, someone types on Close, five times a second: one alert at a time, and the first press after ${SECONDS} closes it`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    for (let ms = 0; ms < HOLD; ms += 200) {
      tap(CLOSE);
      held(ms / 200 + 2, `${ms} ms`);
      pass(200);
    }
    tap(CLOSE);
    gone('an early press does not start the time again');
  });

  for (const [name, between] of [['', []], [', with Close pressed in between', [CLOSE, CLOSE]]]) {
    test(`${os}, Call 911 is held at most once: the second press calls at once${name}`, async (t) => {
      const warnAway = await phone(t, os);
      for (const round of [1, 2]) {
        alerts.length = 0;
        opened.length = 0;
        warnAway();
        if (round === 2) {
          assert.equal(alerts.length, 0, 'a later warning does not come up in front of the call');
          leaveAndReturn();
        }
        tap(CALL);
        held(2, `warning ${round}, the first press`);
        for (const text of between) {
          tap(text);
        }
        held(2 + between.length, `warning ${round}`);
        tap(CALL);
        assert.deepEqual(opened, ['tel:911'], `warning ${round}, the second press, still at 0 ms`);
        assert.equal(showing().length, 0, `warning ${round}`);
      }
      called('both');
    });
  }

  test(`${os}, someone types and Call 911 is first pressed after ${SECONDS}: it calls at once`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    pass(HOLD);
    tap(CALL);
    assert.deepEqual(opened, ['tel:911']);
    called('called');
  });

  for (const [name, state] of [
    ['nobody is typing', {}],
    ['the phone cannot say whether a keyboard is open', { cursor: true, broken: 'visible' }],
    ['the phone cannot say where the cursor is', { broken: 'cursor' }],
  ]) {
    test(`${os}, ${name}: both buttons count at once, as ever`, async (t) => {
      const warnAway = await phone(t, os, state);
      assert.doesNotThrow(() => warnAway());
      assertAlert(1, 'at once');
      tap(CLOSE);
      gone('Close');
      pass(HOLD);
      warnAway();
      tap(CALL);
      assert.deepEqual([opened, alerts.length], [['tel:911'], 2]);
      called('Call 911');
    });

    test(`${os}, ${name}, and a new warning comes right after a press: Call 911 on it calls at once, and the warning comes again after the call, because it was new`, async (t) => {
      const warnAway = await phone(t, os, state);
      warnAway();
      tap(CLOSE);
      warnAway();
      tap(CALL);
      assert.deepEqual([opened, alerts.length, showing().length], [['tel:911'], 2, 0]);
      leaveAndReturn();
      assertAlert(3, 'back from the call');
      pass(HOLD);
      tap(CLOSE);
      gone('read and closed');
    });
  }

  test(`${os}, nobody is typing: Call 911 waits for no clock, not on the first alert and not on the ones that come back after a failed call; Close waits ${SECONDS}, and only on those`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    dialWith(noCall);
    await pressAlert(CALL);
    assertAlert(2, 'back after the failed call');
    await pressAlert(CALL);
    assertAlert(3, 'and again');
    assert.deepEqual(opened, ['tel:911', 'tel:911'], 'not a moment has passed');
    await pressAlert(CLOSE);
    assertAlert(4, 'the second tap of a double tap');
    pass(HOLD);
    await pressAlert(CLOSE);
    gone('closed');
    pass(HOLD);
    warnAway();
    tap(CLOSE);
    gone('on a first alert Close counts at once');
  });

  for (const [name, state] of [['only a cursor: the keyboard is just coming up, or it is a hardware one', { cursor: true }], ['only a keyboard', { visible: true }]]) {
    test(`${os}, ${name}: that is typing too`, async (t) => {
      const warnAway = await phone(t, os, state);
      warnAway();
      tap(CLOSE);
      held(2, 'held');
    });
  }

  test(`${os}, the phone is asked once, when the warning comes: a keyboard that closes behind the alert or opens later changes nothing`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    setKeyboard();
    pass(500);
    tap(CLOSE);
    held(2, 'the keyboard closed, still held');
    tap(CLOSE);
    held(3, 'and again');
    assert.equal(keyboard.asked, 0, 'not asked again');
    pass(HOLD - 500);
    tap(CLOSE);
    gone('answered');
    pass(HOLD);
    warnAway();
    setKeyboard(TYPING);
    tap(CLOSE);
    gone('nobody was typing when it came');
    setKeyboard();
    warnAway();
    setKeyboard(TYPING);
    tap(CLOSE);
    held(6, 'right after a press Close is held, typing or not');
    tap(CALL);
    assert.deepEqual(opened, ['tel:911'], 'but nobody was typing when it came, so Call 911 is not');
    called('called');
  });

  for (const state of AWAY[os]) {
    for (const [name, field] of [['the cursor still in a field', { cursor: true }], ['the keyboard up again', TYPING]]) {
      test(`${os}, the app is ${state} when the warning comes, with ${name} on return: Close and the first Call 911 are held, because no key may start a call`, async (t) => {
        const warnAway = await phone(t, os, field);
        turnApp(state);
        warnAway();
        assert.equal(alerts.length, 0);
        pass(60000);
        turnApp('active');
        assertAlert(1, 'on return');
        tap(CALL);
        held(2, 'the first Call 911');
        pass(HOLD - 1);
        tap(CLOSE);
        held(3, `Close after ${HOLD - 1} ms`);
        pass(1);
        tap(CLOSE);
        gone(`exactly ${SECONDS} after it came up`);
      });
    }

    for (const button of [CLOSE, CALL]) {
      test(`${os}, the app is ${state} when the warning comes, with no cursor and no keyboard on return: ${button} counts at once`, async (t) => {
        const warnAway = await phone(t, os);
        turnApp(state);
        warnAway();
        setKeyboard();
        turnApp('active');
        assertAlert(1, 'on return');
        tap(button);
        assert.deepEqual(opened, button === CALL ? ['tel:911'] : []);
        called('at once');
      });
    }

    for (const button of [CLOSE, CALL]) {
      test(`${os}, ${button} is pressed early and the app turns ${state} before it hears of the press: the alert is up on return, once`, async (t) => {
        const warnAway = await phone(t, os);
        warnAway();
        const press = finger(button);
        turnApp(state);
        press();
        assert.deepEqual([showing().length, opened.length], [0, 0], 'nothing while away');
        assert.equal(watching(), 1, 'the app is watched again');
        warnAway();
        turnApp('active');
        held(2, 'on return');
        pass(HOLD);
        tap(CLOSE);
        gone('answered');
      });

      test(`${os}, ${button} is pressed early and the app turns ${state} right after the alert was asked for again: it is up on return, once, and a later warning still comes`, async (t) => {
        const warnAway = await phone(t, os);
        warnAway();
        if (state === 'background') {
          pausePhone();
        }
        tap(button);
        assert.equal(alerts.length, 2);
        turnApp(state);
        turnApp('active');
        held(state === 'inactive' ? 2 : 3, 'an iPhone that is only inactive gives it its place; asked for in the background it is lost, and asked for again');
        pass(HOLD);
        tap(CLOSE);
        gone('answered');
        warnAway();
        assert.equal(showing().length, 1);
      });
    }

    test(`${os}, the app turns ${state} and comes back: the time neither starts again nor ends sooner`, async (t) => {
      const warnAway = await phone(t, os);
      const again = state === 'background' ? 1 : 0;
      const kept = os === 'ios' ? again : 0;
      const glance = () => {
        turnApp(state);
        turnApp('active');
      };
      const count = (asked, up, why) => assert.deepEqual([alerts.length, showing().length], [asked, up], why);
      warnAway();
      pass(900);
      glance();
      count(1 + again, 1 + kept, 'back after 900 ms');
      pass(HOLD - 901);
      tap(CLOSE);
      count(2 + again, 1 + kept, `${HOLD - 1} ms: asked for again`);
      glance();
      pass(1);
      tap(CLOSE);
      count(2 + 2 * again, 2 * kept, `${HOLD} ms: answered`);
      closeTheRest();
      gone(`${HOLD} ms`);
      warnAway();
      pass(5000);
      glance();
      tap(CLOSE);
      closeTheRest();
      gone('a return after the time does not hold again');
      assert.deepEqual(opened, []);
    });
  }

  for (const [name, reject] of [
    ['an error', () => Promise.reject(new Error('Unable to open URL: tel:911'))],
    ['a text', () => Promise.reject('no telephone')],
    ['nothing', () => Promise.reject()],
  ]) {
    test(`${os}, the call fails with ${name} while a field has the cursor: the alert comes back once, Call 911 on it calls at once, and Close waits ${SECONDS}`, async (t) => {
      const warnAway = await phone(t, os);
      warnAway();
      pass(HOLD);
      dialWith(reject);
      await pressAlert(CALL);
      assert.deepEqual(opened, ['tel:911']);
      assertAlert(2, 'back');
      await pressAlert(CALL);
      assert.deepEqual(opened, ['tel:911', 'tel:911'], 'Call 911 calls at 0 ms');
      assertAlert(3, 'back again');
      dialWith(async () => true);
      pass(HOLD - 1);
      await pressAlert(CLOSE);
      assertAlert(4, `Close after ${HOLD - 1} ms`);
      pass(1);
      await pressAlert(CLOSE);
      gone(`Close closes after ${SECONDS}`);
      assert.equal(alerts.length, 4);
    });
  }

  for (const [name, jump] of [['forward', 3600000], ['back', -3600000]]) {
    test(`${os}, the phone's clock jumps an hour ${name} while the alert is up: Close is held as long as ever`, async (t) => {
      const wall = Date.now;
      const start = wall() - clock.now;
      let moved = 0;
      Date.now = () => start + clock.now + moved;
      t.after(() => {
        Date.now = wall;
      });
      const warnAway = await phone(t, os);
      warnAway();
      moved = jump;
      pass(HOLD - 1);
      tap(CLOSE);
      held(2, `${HOLD - 1} ms`);
      pass(1);
      tap(CLOSE);
      gone(`${HOLD} ms`);
    });
  }
}

test('Android tells of a press and of nothing else; if it also said that the old alert was taken down, there is still one alert', async (t) => {
  const warnAway = await phone(t, 'android');
  warnAway();
  const [first] = alerts;
  tap(CLOSE);
  held(2, 'pressed early');
  first.options.onDismiss();
  held(2, 'and taken down');
});

for (const button of [CLOSE, CALL]) {
  test(`Android, an early ${button} on the old alert lands just as the app returns and has asked for a new one: still one alert, and the held call counts`, async (t) => {
    const warnAway = await phone(t, 'android');
    warnAway();
    const [old] = alerts;
    turnApp('background');
    turnApp('active');
    assertAlert(2, 'the return has asked again');
    old.buttons.find(({ text }) => text === button).onPress();
    held(2, 'the press on the old one asks for no third');
    assert.equal(watching(), 1);
    tap(CALL);
    if (button === CLOSE) {
      held(3, 'the first early call');
      tap(CALL);
    }
    assert.deepEqual(opened, ['tel:911']);
    called('called');
  });
}

test('Android, two alerts are up, Call 911 counts on one and Close comes early on the other: nothing is owed any more, so no third alert comes (#360)', async (t) => {
  const warnAway = await phone(t, 'android');
  warnAway();
  tap(CALL);
  held(2, 'the first early call');
  tellApp('background');
  tellApp('active');
  const [older, newer] = showing();
  assert.deepEqual([alerts.length, showing().length], [3, 2], 'a return before the second alert is drawn: two are up');
  press(older, CALL);
  assert.deepEqual([opened, showing().length], [['tel:911'], 1], 'the second early call counts, and the other alert is still up');
  press(newer, CLOSE);
  assert.deepEqual([alerts.length, showing().length], [3, 0], 'no third alert');
  warnAway();
  assert.equal(alerts.length, 3, 'a later warning does not come up in front of the call');
  leaveAndReturn();
  assertAlert(4, 'it comes when the person is back');
  tap(CLOSE);
  assertAlert(5, 'and is held as ever');
});

test('Android, the call cannot start, so the warning is owed again: if another alert of the app takes it down, it comes back (#360)', async (t) => {
  const warnAway = await phone(t, 'android', NOBODY);
  warnAway();
  dialWith(noCall);
  await pressAlert(CALL);
  assertAlert(2, 'back after the failed call');
  takeDown(alerts[1]);
  assertAlert(3, 'taken down, not answered');
});

test(`Android, someone types: if another alert of the app takes the alert down in the first ${SECONDS}, it comes back, also after a held Call 911 (#360)`, async (t) => {
  const warnAway = await phone(t, 'android');
  warnAway();
  takeDown(alerts[0]);
  held(2, 'taken down at 0 ms');
  tap(CALL);
  held(3, 'the first early call');
  takeDown(alerts[2]);
  held(4, 'taken down after the held call');
  pass(HOLD);
  tap(CLOSE);
  gone('answered');
});

test('Android, an alert is left over from an earlier warning, and Close on it comes after a newer warning: if another alert of the app takes the alert of the newer one down, it comes back (#379)', async (t) => {
  const warnAway = await phone(t, 'android', NOBODY);
  warnAway();
  tellApp('background');
  tellApp('active');
  const [older, newer] = showing();
  assert.deepEqual([alerts.length, showing().length], [2, 2], 'a return before the first alert is drawn: two are up');
  press(newer, CLOSE);
  warnAway();
  assert.equal(alerts.length, 3, 'the newer warning has its own alert');
  press(older, CLOSE);
  takeDown(alerts[2]);
  assertAlert(4, 'nobody has answered the newer one');
});

test(`a late emergency over the Report screen while the note is being typed: Close is held for ${SECONDS}, and the note stays as it was`, async (t) => {
  const screen = await writing(t);
  screen.tap(BACK);
  const report = await liveApp('app/(tabs)/index.tsx', 'default');
  t.after(() => report.unmount());
  report.press('Take photo');
  await screen.pass(2000);
  type('Note, optional', 'Deep hole by the g');
  setKeyboard(TYPING);
  const before = report.html();
  await screen.answer(0, DANGER);
  assertAlert(1, 'at once');
  await pressAlert(CLOSE);
  assertAlert(2, 'a finger that typed on');
  pass(HOLD);
  await pressAlert(CLOSE);
  gone('read and closed');
  assert.equal(report.html(), before);
  assert.deepEqual(opened, []);
});

for (const os of ['ios', 'android']) {
  const ORDERS = [
    ["someone types, whatever happens then, in any order: never two alerts without a trip out of the app in between, never none while a warning is open and no call is on its way, a press on Close counts once the time is over, and 911 is called for the second early press at the latest and never without one", TYPING, ['arrives'], 5],
    ['nobody types, whatever happens then, in any order: 911 is called for every press and never without one, and the rest as if somebody typed (#379)', NOBODY, ['arrives'], 5],
    ['a second call is on its way ten seconds after a first one that has not said yet whether it could start, whatever happens then, in any order (#379)', NOBODY, ['arrives', 'call', 'lands', 'tenSeconds', 'arrives', 'call', 'lands'], 4],
    ['a second call is on its way after a short trip out of the app, and the first one has not said yet whether it could start, whatever happens then, in any order (#379)', NOBODY, ['arrives', 'call', 'lands', 'told', 'opened', 'arrives', 'call', 'lands'], 4],
    ['a call starts from a page, whatever happens then, in any order, more such calls included: each goes out at once, nothing comes up in front of it, and the rest is as without it (#383)', NOBODY, ['page'], 4, true],
    ['a call starts from a page while somebody types, whatever happens then, in any order, more such calls included: each goes out at once, nothing comes up in front of it, and the rest is as without it (#383)', TYPING, ['page'], 4, true],
    ["a call starts from a page while the late alert's own call is on its way and a second warning waits, whatever happens then, in any order (#383)", NOBODY, ['arrives', 'call', 'lands', 'arrives', 'page'], 4, true],
  ];
  for (const [title, keys, START, LENGTH, PAGE = false] of ORDERS) {
    test(`${os}, ${title}`, async (t) => {
      const { warnAway, call911 } = await freshModule('lateWarning.ts');
      await phone(t, os, keys);
      let dialling = [];
      let from = null;
      let waits = false;
      dialWith(() => {
        const call = { from, again: null };
        dialling.push(call);
        waits = true;
        return { then: (_, again) => {
          call.again = again;
        } };
      });
      const fails = (call) => {
        if (call) {
          dialling = dialling.filter((other) => other !== call);
          if (call.from) {
            rule.callFails(call.from);
          } else {
            rule.pageCallFails();
          }
          call.again();
          waits = true;
        }
      };
      const rule = ruleKeeper(os, keys === TYPING);
      let isOpen = true;
      let told = true;
      let flying = null;
      const turn = (state) => {
        rule.appIs(state);
        turnApp(state);
      };
      const lands = () => {
        if (flying) {
          const { alert, text, heard } = flying;
          flying = null;
          from = alert;
          rule.pressed(alert, text);
          heard();
        }
      };
      const push = (text) => {
        if (isOpen && showing().length && !flying) {
          flying = { alert: front(), text, heard: finger(text) };
          if (os === 'android') {
            lands();
          }
        }
      };
      const steps = {
        arrives: () => {
          rule.lands();
          warnAway();
        },
        close: () => push(CLOSE),
        call: () => push(CALL),
        lands,
        time: () => {
          pass(HOLD / 2);
          rule.timePasses(isOpen);
        },
        dialFails: () => fails(dialling.at(-1)),
        ...(START.length > 1 && { firstDialFails: () => fails(dialling[0]) }),
        ...(PAGE && {
          page: () => {
            if (isOpen && !flying && showing().length === 0) {
              from = null;
              rule.pageCalls();
              call911();
            }
          },
        }),
        paused: () => {
          if (isOpen) {
            isOpen = false;
            told = false;
            pausePhone();
          }
        },
        told: () => {
          isOpen = false;
          told = true;
          turn('background');
        },
        ...(os === 'ios' && {
          inactive: () => {
            if (isOpen) {
              isOpen = false;
              turn('inactive');
            }
          },
        }),
        opened: () => {
          if (!isOpen) {
            if (!told) {
              told = true;
              turn('background');
            }
            isOpen = true;
            turn('active');
          }
        },
        tenSeconds: () => {
          pass(WAIT);
          rule.timePasses(isOpen);
        },
      };
      const names = Object.keys(steps);
      const take = async (name, path) => {
        steps[name]();
        if (waits) {
          waits = false;
          await promises();
        }
        const wrong = rule.look(isOpen, flying !== null);
        if (wrong) {
          assert.fail(`${path.join(', ')}: ${wrong}, the app ${isOpen ? 'open' : 'away'}`);
        }
      };
      const END = ['opened', 'lands', 'tenSeconds', 'time', 'time', 'close', 'lands', 'time', 'time', 'close', 'lands', 'arrives', 'close', 'lands', 'time', 'time', 'close', 'lands', ...(PAGE ? ['told', 'opened'] : [])];
      let runs = 0;
      for (let code = 0; code < names.length ** LENGTH; code += 1) {
        rule.forget();
        const path = [];
        for (const name of [...START, ...orderOf(names, LENGTH, code), ...END]) {
          path.push(name);
          await take(name, path);
        }
        while (os === 'ios' && showing().length > 0 && path.length < 60) {
          path.push('close', 'lands');
          await take('close', path);
          await take('lands', path);
        }
        if (rule.owes() || showing().length || watching()) {
          assert.fail(`${path.join(', ')}: every alert has been up for the whole time and was closed, and something is left`);
        }
        await take('tenSeconds', path);
        dialling = [];
        runs += 1;
      }
      const all = PAGE && START.length > 1 ? { ios: 28561, android: 20736 } : { 5: { ios: 161051, android: 100000 }, 4: { ios: 20736, android: 14641 } }[LENGTH];
      assert.equal(runs, all[os], 'every order of the steps');
    });
  }
}

for (const os of ['ios', 'android']) {
  test(`${os}, Close is pressed, and a second emergency lands before the app hears of the press: it gets an alert of its own (#379, point 3)`, async (t) => {
    const screen = await twoAfterBack(t, os);
    await screen.answer(0, DANGER);
    const heard = finger(CLOSE);
    await screen.answer(1, DANGER);
    assert.equal(alerts.length, 1);
    heard();
    await screen.settle();
    assertAlert(2, 'nobody has answered the second one');
    await screen.pass(HOLD);
    await pressAlert(CLOSE);
    gone('both are answered');
    assert.equal(alerts.length, 2);
  });

  test(`${os}, three warnings are still open after an answer: they share one alert, and one answer ends them all (#379, point 4)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    for (let i = 0; i < 4; i += 1) {
      warnAway();
    }
    assertAlert(1, 'the first one');
    tap(CLOSE);
    assertAlert(2, 'one alert for the other three');
    pass(HOLD);
    tap(CLOSE);
    gone('no alert for each of them');
    assert.equal(alerts.length, 2);
  });
}

test('Android, an older alert is up that stands for the first warning only: Close on it leaves the second one open, so its alert comes back when the screen is rebuilt (#379, point 5)', async (t) => {
  const warnAway = await phone(t, 'android', NOBODY);
  warnAway();
  tellApp('background');
  warnAway();
  tellApp('active');
  const [older, newer] = showing();
  assert.equal(showing().length, 2, 'the first alert was still on its way when the app was asked for the next one');
  press(older, CLOSE);
  assert.deepEqual([alerts.length, showing()], [2, [newer]], 'the one for both is still up');
  drawAlerts();
  rebuildScreen();
  assertAlert(3, 'the second warning is still open');
  tap(CLOSE);
  gone('answered');
});

for (const [name, lands] of [
  ['the screen is rebuilt', (warnAway, close) => {
    warnAway();
    drawAlerts();
    close();
    rebuildScreen();
  }],
  ['its alert is dropped because the app is just being paused', (warnAway, close) => {
    pausePhone();
    warnAway();
    assert.equal(alerts.at(-1).up, false, 'asked and dropped');
    close();
    leaveAndReturn();
  }],
]) {
  test(`Android, Close on a left-over alert whose warning is answered already changes nothing about a newer warning: ${name}, and it comes back (#379, points 5 and 6)`, async (t) => {
    const warnAway = await phone(t, 'android', NOBODY);
    warnAway();
    tellApp('background');
    tellApp('active');
    const [older, newer] = showing();
    press(newer, CLOSE);
    lands(warnAway, () => press(older, CLOSE));
    assertAlert(4, 'nobody has answered the newer warning');
    pass(HOLD);
    tap(CLOSE);
    gone('answered');
  });
}

test('Android, a left-over alert whose warning is answered already does not make a newer warning wait (#379, points 5 and 13)', async (t) => {
  const warnAway = await phone(t, 'android', NOBODY);
  warnAway();
  tellApp('background');
  tellApp('active');
  const [older, newer] = showing();
  press(older, CLOSE);
  warnAway();
  assert.equal(alerts.length, 3, 'its own alert, at once');
  assert.ok(alerts[2].up && newer.up);
  press(newer, CLOSE);
  assert.deepEqual([alerts.length, showing().length], [3, 1], 'and the left-over one asks for nothing');
});

for (const [name, vanish] of [
  ['another alert of the app takes it down', () => takeDown(alerts[0])],
  ['the screen is rebuilt', () => rebuildScreen()],
  ['the person leaves the app and comes back', () => leaveAndReturn()],
]) {
  test(`Android, an alert goes away without an answer while a second warning waits behind it: ${name}, and one alert comes back for both (#379, points 4 and 6)`, async (t) => {
    const warnAway = await phone(t, 'android', NOBODY);
    warnAway();
    warnAway();
    drawAlerts();
    vanish();
    assertAlert(2, 'one for both');
    pass(HOLD);
    tap(CLOSE);
    gone('one answer for both');
    assert.equal(alerts.length, 2);
  });
}

test('Android, an alert that has been up for minutes comes back on each return, and Close on it counts at once: no call has been made, so nothing follows one (#379, points 9 and 13)', async (t) => {
  const warnAway = await phone(t, 'android', NOBODY);
  warnAway();
  for (const asks of [2, 3]) {
    pass(120000);
    leaveAndReturn();
    assertAlert(asks, 'it is asked for again');
  }
  tap(CLOSE);
  gone('answered');
});

test('an iPhone keeps the alert that is up while the app is only inactive, so a warning that lands meanwhile comes after the answer to it (#379, point 6)', async (t) => {
  const warnAway = await phone(t, 'ios', NOBODY);
  warnAway();
  turnApp('inactive');
  warnAway();
  turnApp('active');
  assertAlert(1, 'never two on top of each other');
  const heard = finger(CLOSE);
  turnApp('inactive');
  heard();
  assert.equal(alerts.length, 1, 'the app hears of the press while it is not in front');
  turnApp('active');
  assertAlert(2, 'the second one');
});

const failed = async (warnAway) => {
  warnAway();
  dialWith(noCall);
  await pressAlert(CALL);
  dialWith(async () => true);
};
const CALLING = {
  'the first alert': (warnAway) => warnAway(),
  'an alert that follows an answer': (warnAway) => {
    warnAway();
    warnAway();
    tap(CLOSE);
  },
  'a warning that lands right after a press': (warnAway) => {
    warnAway();
    tap(CLOSE);
    warnAway();
  },
  'an alert that comes back because Close came too early': (warnAway) => {
    warnAway();
    tap(CLOSE);
    warnAway();
    tap(CLOSE);
  },
  'the alert after a call that could not start': failed,
  'the alert after a call that could not start, with a new warning on it': async (warnAway) => {
    warnAway();
    await failed(warnAway);
  },
  'the alert after a second call that could not start': async (warnAway) => {
    await failed(warnAway);
    dialWith(noCall);
    await pressAlert(CALL);
    dialWith(async () => true);
  },
  'the alert that waited until the person was back from the call': (warnAway) => {
    warnAway();
    warnAway();
    tap(CALL);
    leaveAndReturn();
  },
  'the alert that waited ten seconds after the call': (warnAway) => {
    warnAway();
    warnAway();
    tap(CALL);
    pass(WAIT);
  },
  'the alert for a warning that was new when Call 911 was pressed': (warnAway) => {
    warnAway();
    tap(CLOSE);
    warnAway();
    tap(CALL);
    leaveAndReturn();
  },
  'a warning that landed while the app was away': (warnAway) => {
    turnApp('background');
    warnAway();
    turnApp('active');
  },
  'an alert that is still up on return': (warnAway) => {
    warnAway();
    warnAway();
    leaveAndReturn();
  },
  'an alert whose holding time for typing is over': (warnAway) => {
    setKeyboard(TYPING);
    warnAway();
    setKeyboard();
    pass(HOLD);
  },
  'an alert that comes back while somebody has started to type': (warnAway) => {
    warnAway();
    tap(CLOSE);
    warnAway();
    setKeyboard(TYPING);
    tap(CLOSE);
  },
};
const CALLING_ON_ANDROID = {
  'an alert that comes back after another one took it down': (warnAway) => {
    warnAway();
    warnAway();
    takeDown(alerts[0]);
  },
  'an alert on a rebuilt screen': (warnAway) => {
    warnAway();
    warnAway();
    drawAlerts();
    rebuildScreen();
  },
  'the older one of two alerts for the same warning': (warnAway) => {
    warnAway();
    tellApp('background');
    tellApp('active');
  },
  'a left-over alert whose warning is answered already': (warnAway) => {
    warnAway();
    tellApp('background');
    tellApp('active');
    press(showing()[1], CLOSE);
  },
};

for (const os of ['ios', 'android']) {
  test(`${os}, somebody who wants to call is never held back, except once, in the first ${SECONDS} after an alert has shown them a warning for the first time while a keyboard was up: otherwise Call 911 calls at the first press, in the first moment of every alert (#379, points 2, 7 and 9)`, async (t) => {
    for (const [name, arrange] of Object.entries({ ...CALLING, ...(os === 'android' ? CALLING_ON_ANDROID : {}) })) {
      await t.test(name, async (one) => {
        const warnAway = await phone(one, os, NOBODY);
        await arrange(warnAway);
        const calls = opened.length;
        tap(CALL);
        assert.deepEqual(opened.slice(calls), ['tel:911']);
      });
    }
  });

  for (const ms of [0, 700, HOLD - 1, HOLD]) {
    test(`${os}, a keyboard was up when the alert came, and it goes away behind the alert: the first Call 911 after ${ms} ms ${ms < HOLD ? 'is held all the same, and the second one calls' : 'calls'} (#379, sentence 2)`, async (t) => {
      const warnAway = await phone(t, os);
      warnAway();
      setKeyboard();
      pass(ms);
      if (ms < HOLD) {
        tap(CALL);
        held(2, 'the time was set when the alert came up');
      }
      tap(CALL);
      assert.deepEqual(opened, ['tel:911']);
      called('called');
    });
  }

  for (const [button, promise] of [
    [CLOSE, `Close is held on it for ${SECONDS}`],
    [CALL, 'Call 911 is not held on it again'],
  ]) {
    test(`${os}, somebody types, an early Call 911 is held, and they leave; a second warning lands, and they come back later with the cursor in the field: ${promise} (#379, points 8 and 12)`, async (t) => {
      const warnAway = await phone(t, os);
      warnAway();
      const heard = finger(CALL);
      if (os === 'android') {
        heard();
      }
      AWAY[os].forEach(turnApp);
      if (os === 'ios') {
        heard();
      }
      warnAway();
      pass(60000);
      setKeyboard({ cursor: true });
      turnApp('active');
      const { length } = alerts;
      held(length, 'both warnings are on it, and the second one is new');
      if (button === CALL) {
        tap(CALL);
        assert.deepEqual(opened, ['tel:911'], 'once is enough');
        return;
      }
      tap(CLOSE);
      held(length + 1, 'a key could have closed the second one unread');
      pass(HOLD - 1);
      tap(CLOSE);
      held(length + 2, `${HOLD - 1} ms after it came up`);
      pass(1);
      tap(CLOSE);
      gone(`${SECONDS} after it came up`);
    });
  }

  for (const [behind, waiting] of [['', 0], [', with a second warning waiting behind the alert', 1]]) {
    test(`${os}, watching the app fails while Call 911 is pressed${behind}: tel:911 is asked for all the same, exactly once, because the call goes out first, and no error leaves the press (#379, sentence 2; #383)`, async (t) => {
      const warnAway = await phone(t, os, NOBODY);
      for (let i = 0; i <= waiting; i += 1) {
        warnAway();
      }
      breakAppState();
      assert.doesNotThrow(() => tap(CALL));
      assert.deepEqual(opened, ['tel:911']);
      breakAppState(false);
      leaveAndReturn();
      assert.deepEqual([alerts.length, showing().length], [1 + waiting, waiting], 'and a warning that waited is not lost');
      assert.deepEqual(opened, ['tel:911'], 'still once');
    });

    test(`${os}, the app can't start listening, not when the warning lands and not when Call 911 is pressed${behind}: the call goes out, no error leaves the press, ${waiting ? 'and the waiting warning comes up after ten seconds' : 'and nothing comes up after ten seconds'} (#383)`, async (t) => {
      const { warnAway } = await freshModule('lateWarning.ts');
      await phone(t, os, NOBODY);
      breakAppState('listening');
      for (let i = 0; i <= waiting; i += 1) {
        assert.throws(() => warnAway(), /AppState is broken/);
      }
      assert.doesNotThrow(() => tap(CALL));
      assert.deepEqual(opened, ['tel:911']);
      pass(WAIT - 1);
      assert.deepEqual([alerts.length, showing().length], [1, 0], 'the call is on its way');
      pass(1);
      assert.deepEqual([alerts.length, showing().length], [1 + waiting, waiting], 'ten seconds after the press');
    });
  }

  test(`${os}, a second warning waits behind the first, and somebody is typing when its alert comes up: Close and the first Call 911 are held on it, the second one calls (#379, point 8)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    warnAway();
    setKeyboard(TYPING);
    tap(CLOSE);
    assertAlert(2, 'nobody was typing when the first one came up, so Close counts on it');
    tap(CLOSE);
    held(3, 'Close');
    tap(CALL);
    held(4, 'the first Call 911');
    tap(CALL);
    assert.deepEqual(opened, ['tel:911']);
    called('called');
  });

  test(`${os}, somebody has gone back to typing when the alert comes up ten seconds after the call: Close and the first Call 911 are held on it (#379, points 8 and 13)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    tap(CALL);
    warnAway();
    setKeyboard(TYPING);
    pass(WAIT);
    assertAlert(2, 'ten seconds later');
    tap(CALL);
    assertAlert(3, 'the first Call 911');
    assert.deepEqual(opened, ['tel:911'], 'only the call from before');
    tap(CALL);
    assert.deepEqual(opened, ['tel:911', 'tel:911']);
  });

  test(`${os}, an alert that only comes back is not held for somebody who has started to type meanwhile (#379, point 8)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    setKeyboard(TYPING);
    drawAlerts();
    leaveAndReturn();
    assert.equal(showing().length, os === 'ios' ? 2 : 1);
    tap(CLOSE);
    assert.equal(alerts.length, 2, 'Close counts at once');
    closeTheRest();
    gone('nothing is asked for again');
  });

  for (const ms of [0, 700, HOLD - 1, HOLD]) {
    test(`${os}, nobody is typing, and Close comes ${ms} ms after a second warning has followed the first: ${ms < HOLD ? 'the alert comes again, so a double tap cannot close it unread' : 'it closes for good'} (#379, point 9)`, async (t) => {
      const warnAway = await phone(t, os, NOBODY);
      warnAway();
      warnAway();
      tap(CLOSE);
      assertAlert(2, 'the second warning');
      pass(ms);
      tap(CLOSE);
      if (ms < HOLD) {
        assertAlert(3, 'held');
      } else {
        gone('answered');
      }
    });

    test(`${os}, a warning lands ${ms} ms after a press, with no alert up: Close on it ${ms < HOLD ? `is held for ${SECONDS}, counted from when it came up` : 'counts at once'} (#379, point 9)`, async (t) => {
      const warnAway = await phone(t, os, NOBODY);
      warnAway();
      tap(CLOSE);
      pass(ms);
      warnAway();
      if (ms < HOLD) {
        pass(HOLD - 1);
        tap(CLOSE);
        assertAlert(3, `held at ${HOLD - 1} ms`);
        pass(1);
      }
      tap(CLOSE);
      gone('answered');
    });
  }

  test(`${os}, a press that was held counts as a press: a new warning on the alert that follows it holds Close for ${SECONDS} of its own, also when nobody types any more (#379, points 9 and 10)`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    setKeyboard();
    pass(2000);
    warnAway();
    tap(CLOSE);
    assertAlert(2, 'both, and the second one for the first time');
    pass(HOLD - 1);
    tap(CLOSE);
    assertAlert(3, `${HOLD - 1} ms after it came up`);
    pass(1);
    tap(CLOSE);
    gone(`${SECONDS} after it came up`);
  });

  for (const [name, over] of [['the person is back from the call', leaveAndReturn], ['ten seconds have passed', () => pass(WAIT - 5000)]]) {
    test(`${os}, an alert follows a call because ${name}: Close is held on it for ${SECONDS} (#379, point 9)`, async (t) => {
      const warnAway = await phone(t, os, NOBODY);
      warnAway();
      warnAway();
      tap(CALL);
      pass(5000);
      over();
      assertAlert(2, 'the second warning');
      pass(HOLD - 1);
      tap(CLOSE);
      assertAlert(3, `${HOLD - 1} ms`);
      pass(1);
      tap(CLOSE);
      gone(`${HOLD} ms`);
    });
  }

  test(`${os}, somebody presses Close five times a second on the alert for a second warning: the first press after ${SECONDS} closes it (#379, point 10)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    warnAway();
    tap(CLOSE);
    for (let ms = 0; ms < HOLD; ms += 200) {
      tap(CLOSE);
      assertAlert(ms / 200 + 3, `${ms} ms`);
      pass(200);
    }
    tap(CLOSE);
    gone('Close never starts the time again');
  });

  test(`${os}, calls that fail again and again: each may start the time once, and ${SECONDS} after the last one Close counts (#379, point 10)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    dialWith(noCall);
    for (let i = 0; i < 4; i += 1) {
      await pressAlert(CALL);
      assert.equal(opened.length, i + 1);
      assertAlert(i + 2, 'back after the failed call');
      pass(1500);
    }
    pass(HOLD - 1501);
    await pressAlert(CLOSE);
    assertAlert(6, `${HOLD - 1} ms after the last one`);
    pass(1);
    await pressAlert(CLOSE);
    gone(`${SECONDS} after the last one`);
  });

  for (const ms of [0, HOLD - 1, HOLD]) {
    test(`${os}, Call 911 comes ${ms} ms after a second warning has followed the first: it calls, and the second warning ${ms < HOLD ? 'comes again after the call' : 'is answered'} (#379, point 11)`, async (t) => {
      const warnAway = await phone(t, os, NOBODY);
      warnAway();
      warnAway();
      tap(CLOSE);
      pass(ms);
      tap(CALL);
      assert.deepEqual([opened, alerts.length, showing().length], [['tel:911'], 2, 0], 'it calls, and nothing gets in the way');
      leaveAndReturn();
      if (ms < HOLD) {
        assertAlert(3, 'it was new, so nobody can have read it');
        pass(HOLD);
        tap(CLOSE);
      }
      gone('answered');
    });
  }

  test(`${os}, a warning that was on an alert before is answered by an early Call 911, also when that alert was pressed too early (#379, point 11)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    warnAway();
    tap(CLOSE);
    tap(CLOSE);
    assertAlert(3, 'the second warning, for the second time');
    tap(CALL);
    assert.deepEqual(opened, ['tel:911']);
    called('nothing comes after the call');
    assert.equal(alerts.length, 3);
  });

  test(`${os}, an early Call 911 on the alert after a failed call answers the warning from before and not the one that is new on it (#379, points 11 and 14)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    warnAway();
    dialWith(noCall);
    await pressAlert(CALL);
    assertAlert(2, 'one alert for both');
    dialWith(async () => true);
    await pressAlert(CALL);
    assert.deepEqual([opened.length, showing().length], [2, 0]);
    leaveAndReturn();
    assertAlert(3, 'the new one comes again');
    await pressAlert(CALL);
    called('and now it is answered too');
    assert.equal(alerts.length, 3);
  });

  test(`${os}, Call 911 is held once from one answer to the next, however many new warnings come up while somebody types: the second press calls (#379, point 12)`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    tap(CALL);
    held(2, 'the first press');
    for (const asks of [3, 4]) {
      warnAway();
      pass(500);
      tap(CLOSE);
      held(asks, 'a new warning is on it, and the keyboard is still up');
    }
    tap(CALL);
    assert.deepEqual(opened, ['tel:911']);
  });

  for (const button of [CLOSE, CALL]) {
    test(`${os}, somebody types, and ${button} has answered the first warning: on the alert for the next one Call 911 is held once again (#379, point 12)`, async (t) => {
      const warnAway = await phone(t, os);
      warnAway();
      tap(CALL);
      held(2, 'the first press');
      pass(HOLD);
      warnAway();
      tap(button);
      if (button === CALL) {
        leaveAndReturn();
      }
      const calls = opened.length;
      assertAlert(3, 'the second warning');
      tap(CALL);
      assertAlert(4, 'held once');
      assert.equal(opened.length, calls);
      tap(CALL);
      assert.equal(opened.length, calls + 1);
    });
  }

  test(`${os}, somebody types and presses Call 911 twice, the second time with a new warning on the alert: when that warning comes again after the call, the first press calls (#379, points 8 and 12)`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    warnAway();
    tap(CALL);
    held(2, 'the first press');
    tap(CALL);
    assert.deepEqual(opened, ['tel:911']);
    leaveAndReturn();
    assertAlert(3, 'the second warning, which was new');
    tap(CALL);
    assert.deepEqual(opened, ['tel:911', 'tel:911'], 'the alert only comes back, so nothing is held for typing');
  });

  test(`${os}, a warning lands just after Call 911: nothing comes up while the call is on its way, and its alert comes when the app has been in the background and is active again (#379, point 13)`, async (t) => {
    const screen = await twoAfterBack(t, os);
    await screen.answer(0, DANGER);
    await pressAlert(CALL);
    await screen.answer(1, DANGER);
    await screen.pass(3000);
    assert.equal(alerts.length, 1, 'three seconds later the phone may still be opening the call');
    turnApp('background');
    await screen.pass(300000);
    assert.equal(alerts.length, 1, 'nor behind the call');
    turnApp('active');
    assertAlert(2, 'at once on return');
    await screen.pass(60000);
    assertAlert(2, 'once');
    await pressAlert(CLOSE);
    gone('answered');
  });

  test(`${os}, a second warning waits behind the alert when Call 911 is pressed on it: it waits for the call too (#379, point 13)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    warnAway();
    tap(CALL);
    pass(WAIT - 1);
    assert.deepEqual([alerts.length, opened], [1, ['tel:911']]);
    leaveAndReturn();
    assertAlert(2, 'back from the call');
  });

  test(`${os}, the app stays in front after Call 911: the next alert comes after ten seconds and not a moment sooner, once (#379, point 13)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    tap(CALL);
    pass(4000);
    warnAway();
    pass(WAIT - 4001);
    assert.equal(alerts.length, 1, `${WAIT - 1} ms`);
    pass(1);
    assertAlert(2, `${WAIT} ms`);
    pass(60000);
    assertAlert(2, 'and nothing more');
    tap(CLOSE);
    gone('answered');
  });

  for (const [name, over] of [['the person has been back from the call for minutes', leaveAndReturn], ['the app has stayed in front for minutes after it', () => pass(WAIT)]]) {
    for (const waiting of [false, true]) {
      test(`${os}, a warning lands when ${name}${waiting ? ', and another one had waited for that call' : ''}: its alert comes at once, and both buttons count on it (#379, point 13)`, async (t) => {
        const warnAway = await phone(t, os, NOBODY);
        warnAway();
        if (waiting) {
          warnAway();
        }
        tap(CALL);
        over();
        if (waiting) {
          pass(HOLD);
          tap(CLOSE);
        }
        assert.deepEqual([showing().length, watching()], [0, 0], 'the wait is over, and nobody watches the app any more');
        const asks = alerts.length;
        pass(180000);
        warnAway();
        assertAlert(asks + 1, 'at once');
        tap(CLOSE);
        gone('Close counts at once');
        pass(HOLD);
        warnAway();
        const calls = opened.length;
        tap(CALL);
        assert.equal(opened.length, calls + 1);
        called('and so does Call 911');
        assert.equal(alerts.length, asks + 2);
      });
    }
  }

  test(`${os}, after Call 911 at most one watches the app, also after a second call, and nobody does after the return (#379, point 13)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    assert.ok(watching() <= 1);
    tap(CALL);
    assert.equal(showing().length, 0);
    assert.equal(watching(), 1, 'somebody has to see whether the app was away');
    warnAway();
    assert.equal(watching(), 1);
    pass(WAIT);
    tap(CALL);
    assert.equal(watching(), 1);
    pass(3000);
    leaveAndReturn();
    tap(CALL);
    called('back from the last call');
    pass(60000);
    gone('and later');
  });
}

for (const [name, states] of [
  ['the iPhone asks "Call 911?" and the person says yes: the app is active for a moment before the call comes up', ['inactive', 'active', 'inactive', 'background']],
  ['the call comes up at once', ['inactive', 'background']],
]) {
  test(`${name}, and the second warning still waits until the call is over (#379, point 13)`, async (t) => {
    const warnAway = await phone(t, 'ios', NOBODY);
    warnAway();
    warnAway();
    tap(CALL);
    for (const state of states) {
      pass(3000);
      turnApp(state);
      assert.equal(alerts.length, 1, `${state}: nothing gets in the way`);
    }
    pass(60000);
    turnApp('active');
    assertAlert(2, 'back from the call');
  });
}

for (const ms of [3000, 30000]) {
  test(`the iPhone asks "Call 911?" and the person says no after ${ms / 1000} seconds: the second warning comes when the app has stayed active for ten seconds after that (#379, point 13)`, async (t) => {
    const warnAway = await phone(t, 'ios', NOBODY);
    warnAway();
    warnAway();
    tap(CALL);
    pass(100);
    turnApp('inactive');
    pass(ms);
    assert.equal(alerts.length, 1, 'not under the question');
    turnApp('active');
    pass(WAIT - 1);
    assert.equal(alerts.length, 1, 'an interruption starts the ten seconds anew');
    pass(1);
    assertAlert(2, 'ten seconds after the no');
  });
}

for (const states of [['inactive'], ['inactive', 'background']]) {
  test(`an iPhone tells the app of Call 911 only after the app has turned ${states.at(-1)}, and the app is back before the call opens: that was no trip to the call, so the second warning goes on waiting (#379, point 13)`, async (t) => {
    const warnAway = await phone(t, 'ios', NOBODY);
    warnAway();
    warnAway();
    const heard = finger(CALL);
    states.forEach(turnApp);
    heard();
    pass(WAIT);
    turnApp('active');
    assert.deepEqual([alerts.length, opened], [1, ['tel:911']], 'the phone may only now open the call');
    leaveAndReturn();
    assertAlert(2, 'back from the call');
  });
}

test('Android, Call 911 on a left-over alert when nothing is open any more: the call is made, and a warning that lands then waits for the return like any other (#379, points 7 and 13)', async (t) => {
  const warnAway = await phone(t, 'android', NOBODY);
  warnAway();
  tellApp('background');
  tellApp('active');
  const [older, newer] = showing();
  press(newer, CLOSE);
  press(older, CALL);
  assert.deepEqual(opened, ['tel:911']);
  warnAway();
  pass(3000);
  assert.equal(alerts.length, 2, 'not in front of the call');
  leaveAndReturn();
  assertAlert(3, 'at once on return');
  pass(60000);
  assertAlert(3, 'once');
});

test('Android, Call 911 on a left-over alert when nothing is open any more, and a warning lands when the person is back from that call: its alert comes at once (#379, point 13)', async (t) => {
  const warnAway = await phone(t, 'android', NOBODY);
  warnAway();
  tellApp('background');
  tellApp('active');
  const [older, newer] = showing();
  press(newer, CLOSE);
  press(older, CALL);
  leaveAndReturn();
  warnAway();
  assertAlert(3, 'the app has been away, so the wait for the call is over');
});

test('Android, Close on a left-over alert that answers nothing any more does not give Call 911 a second hold (#379, point 12)', async (t) => {
  const warnAway = await phone(t, 'android', NOBODY);
  warnAway();
  for (let i = 0; i < 2; i += 1) {
    tellApp('background');
    tellApp('active');
  }
  const [oldest, middle, front] = showing();
  press(front, CLOSE);
  press(middle, CALL);
  setKeyboard(TYPING);
  warnAway();
  pass(WAIT);
  assert.equal(alerts.length, 4, 'the second warning, ten seconds after the call');
  press(alerts[3], CALL);
  assert.deepEqual([alerts.length, opened], [5, ['tel:911']], 'held, because somebody types');
  pass(HOLD);
  press(oldest, CLOSE);
  assert.equal(alerts.length, 5, 'it has nothing left to answer');
  warnAway();
  leaveAndReturn();
  assertAlert(6, 'the second warning and a third one, new on it');
  tap(CALL);
  assert.deepEqual(opened, ['tel:911', 'tel:911'], 'nobody has to press a third time');
});

for (const os of ['ios', 'android']) {
  test(`${os}, the call cannot start: one alert comes at once and stands for everything that is still open (#379, point 14)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    warnAway();
    dialWith(noCall);
    const answered = pressAlert(CALL);
    warnAway();
    assert.deepEqual([alerts.length, showing().length], [1, 0], 'the third one lands before the phone says no');
    await answered;
    assertAlert(2, 'one for all three');
    pass(HOLD);
    await pressAlert(CLOSE);
    gone('one answer for all three');
    assert.equal(alerts.length, 2);
  });

  test(`${os}, the phone says only after the ten seconds that the call could not start, and the next alert is up already: never two at once, and the first warning comes after the answer to it (#379, point 14)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    let sayNo = null;
    dialWith(() => new Promise((resolve, reject) => {
      sayNo = reject;
    }));
    tap(CALL);
    warnAway();
    pass(WAIT);
    assertAlert(2, 'the second warning');
    await settle();
    sayNo(new Error('Unable to open URL: tel:911'));
    await settle();
    assertAlert(2, 'still that one alert');
    pass(HOLD);
    await pressAlert(CLOSE);
    assertAlert(3, 'the first warning, which nobody has answered after all');
    pass(HOLD);
    await pressAlert(CLOSE);
    gone('answered');
  });

  for (const [name, ms] of [['right after the press', 0], ['long after the press, when nobody watches the app any more', 60000]]) {
    test(`${os}, the phone says ${name} that the call could not start, and the app is not in front: the alert comes on return, and Close is held on it (#379, points 9 and 14)`, async (t) => {
      const warnAway = await phone(t, os, NOBODY);
      warnAway();
      let sayNo = null;
      dialWith(() => new Promise((resolve, reject) => {
        sayNo = reject;
      }));
      tap(CALL);
      pass(ms);
      turnApp(os === 'ios' ? 'inactive' : 'background');
      sayNo(new Error('Unable to open URL: tel:911'));
      await settle();
      assert.equal(alerts.length, 1);
      pass(60000);
      turnApp('active');
      assertAlert(2, 'on return');
      pass(HOLD - 1);
      tap(CLOSE);
      assertAlert(3, `${HOLD - 1} ms after it came up`);
      pass(1);
      tap(CLOSE);
      gone('answered');
    });
  }

  test(`${os}, a call that cannot start asks once for each press and never by itself: no timer brings the alert (#379, point 15)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    warnAway();
    dialWith(noCall);
    for (let i = 0; i < 5; i += 1) {
      await pressAlert(CALL);
      assertAlert(i + 2, 'the press that failed brings it back');
      pass(300000);
      await settle();
      assertAlert(i + 2, 'and nothing else does');
    }
    assert.equal(opened.length, 5);
  });
}

for (const os of ['ios', 'android']) {
  test(`${os}, a warning lands while the person is still on the phone: on return its alert follows the call, so Close is held on it (#379, point 9)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    tap(CALL);
    turnApp('background');
    pass(120000);
    warnAway();
    pass(120000);
    assert.equal(alerts.length, 1);
    turnApp('active');
    assertAlert(2, 'on return');
    pass(HOLD - 1);
    tap(CLOSE);
    assertAlert(3, `${HOLD - 1} ms after it came up`);
    pass(1);
    tap(CLOSE);
    gone('answered');
  });

  test(`${os}, a call fails at once, and more happens in the ten seconds after the press: the wait for that call is over and holds nothing any more (#379, points 10 and 14)`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    warnAway();
    dialWith(noCall);
    await pressAlert(CALL);
    pass(9000);
    warnAway();
    tap(CLOSE);
    assertAlert(3, 'a second warning, up for the first time after nine seconds');
    pass(HOLD - 1);
    tap(CLOSE);
    assertAlert(4, `${HOLD - 1} ms after it came up`);
    pass(1);
    tap(CLOSE);
    gone('ten seconds after the press nothing has started the time again');
  });
}

test('Android, Call 911 on a left-over alert that answers nothing any more is an answer all the same: for a new warning Call 911 is held once again while somebody types (#379, point 12)', async (t) => {
  const warnAway = await phone(t, 'android', NOBODY);
  warnAway();
  tellApp('background');
  tellApp('active');
  const [older, newer] = showing();
  press(newer, CLOSE);
  setKeyboard(TYPING);
  warnAway();
  press(alerts[2], CALL);
  assert.deepEqual([alerts.length, opened], [4, []], 'held once');
  press(older, CALL);
  assert.deepEqual(opened, ['tel:911']);
  warnAway();
  leaveAndReturn();
  assertAlert(5, 'back from the call, with a third warning that is new');
  tap(CALL);
  assertAlert(6, 'held once for it');
  assert.deepEqual(opened, ['tel:911']);
  tap(CALL);
  assert.deepEqual(opened, ['tel:911', 'tel:911']);
});

for (const os of ['ios', 'android']) {
  for (const state of ['active', ...(os === 'ios' ? ['inactive'] : []), 'background']) {
    test(`${os}, a first call says late that it could not start, while a second one is under way and the app is ${state}: ${state === 'active' ? 'one alert for the first warning' : 'no alert until the app is active again, then one'}, and the second call is asked for once (#379, point 14)`, async (t) => {
      const warnAway = await phone(t, os, NOBODY);
      warnAway();
      let sayNo = null;
      dialWith(() => new Promise((resolve, reject) => {
        sayNo = reject;
      }));
      tap(CALL);
      dialWith(async () => true);
      warnAway();
      pass(WAIT + HOLD);
      assertAlert(2, 'the second warning');
      await pressAlert(CALL);
      assert.deepEqual([opened, showing().length], [['tel:911', 'tel:911'], 0], 'the second call is under way');
      if (state !== 'active') {
        turnApp(state);
      }
      sayNo(new Error('Unable to open URL: tel:911'));
      await settle();
      if (state !== 'active') {
        pass(60000);
        assert.equal(alerts.length, 2, 'nothing is asked for while the phone asks or calls');
        turnApp('active');
      }
      assertAlert(3, 'the first warning, which nobody has answered after all');
      pass(HOLD);
      await settle();
      assertAlert(3, 'once');
      assert.deepEqual(opened, ['tel:911', 'tel:911'], 'and nothing calls again or takes the call back');
      tap(CLOSE);
      gone('answered');
    });
  }

  test(`${os}, a warning comes while the phone has no name for the app's state: the alert is asked for, because waiting could lose it`, async (t) => {
    const warnAway = await phone(t, os, NOBODY);
    tellApp('unknown');
    warnAway();
    assertAlert(1, 'at once');
    tap(CLOSE);
    gone('answered');
  });
}

const FIRST = 'today';
const LATER = 'later';
const shownWords = () => alerts.map(({ title, text }) => (title === LATER_TITLE && text === LATER_TEXT ? LATER : title === TITLE && text === TEXT ? FIRST : `${title}: ${text}`));

async function justStarted(t, os) {
  await phone(t, os, NOBODY);
  const { warnAway } = await freshModule('lateWarning.ts');
  return warnAway;
}

for (const os of ['ios', 'android']) {
  test(`${os}, the app has just been started, and somebody types when its first late warning comes: the first Call 911 is held and the second one calls (#379, points 8 and 12)`, async (t) => {
    const warnAway = await justStarted(t, os);
    setKeyboard(TYPING);
    warnAway();
    tap(CALL);
    held(2, 'nobody has answered anything yet, and that counts like the time after an answer');
    tap(CALL);
    assert.deepEqual(opened, ['tel:911']);
  });
}

test('the words for a later warning are one value, and it holds the words that Dhruv has approved (#379, point 16)', async () => {
  const { LATER_WORDS } = await freshModule('lateWarning.ts');
  assert.deepEqual(LATER_WORDS, { title: LATER_TITLE, text: LATER_TEXT });
});

for (const os of ['ios', 'android']) {
  test(`${os}, an alert that stands only for warnings that came after an answered one has the words for a later warning, for as long as the app runs (#379, point 16)`, async (t) => {
    const warnAway = await justStarted(t, os);
    warnAway();
    warnAway();
    tap(CLOSE);
    pass(HOLD);
    tap(CLOSE);
    pass(86400000);
    warnAway();
    tap(CALL);
    warnAway();
    warnAway();
    leaveAndReturn();
    assert.deepEqual(shownWords(), [FIRST, LATER, LATER, LATER]);
  });

  test(`${os}, today's words stay on the first alert, on one for the first warning and a later one together, and when it comes back or is asked again (#379, point 17)`, async (t) => {
    const warnAway = await justStarted(t, os);
    turnApp('background');
    warnAway();
    warnAway();
    turnApp('active');
    leaveAndReturn();
    setKeyboard(TYPING);
    warnAway();
    const { length } = alerts;
    pass(HOLD);
    tap(CLOSE);
    tap(CLOSE);
    tap(CLOSE);
    assert.equal(alerts.length, length + 3);
    assert.deepEqual(shownWords(), [...Array(length).fill(FIRST), LATER, LATER, LATER], 'the later one, held twice, keeps its own words');
  });

  test(`${os}, today's words are on the alert after a call that could not start, also if that call came from an alert for a later warning, and they stay when it comes back (#379, point 17)`, async (t) => {
    const warnAway = await justStarted(t, os);
    warnAway();
    warnAway();
    dialWith(noCall);
    await pressAlert(CALL);
    pass(HOLD);
    await pressAlert(CLOSE);
    warnAway();
    warnAway();
    assert.deepEqual(shownWords(), [FIRST, FIRST, LATER]);
    await pressAlert(CALL);
    tap(CLOSE);
    assert.deepEqual(shownWords(), [FIRST, FIRST, LATER, FIRST, FIRST]);
    pass(HOLD);
    tap(CLOSE);
    pass(HOLD);
    warnAway();
    assert.deepEqual(shownWords(), [FIRST, FIRST, LATER, FIRST, FIRST, LATER], 'and a warning after that is a later one again');
  });

  test(`${os}, an alert keeps its words when it comes up again on return, whichever they are, and both have the same buttons in the same places (#359, #379, points 16 and 17)`, async (t) => {
    const warnAway = await justStarted(t, os);
    warnAway();
    leaveAndReturn();
    assert.deepEqual(shownWords(), [FIRST, FIRST], 'the first warning');
    tap(CLOSE);
    pass(HOLD);
    warnAway();
    leaveAndReturn();
    assert.deepEqual(shownWords(), [FIRST, FIRST, LATER, LATER], 'a later one');
    for (const { buttons, options } of alerts) {
      assert.deepEqual(buttons.map(({ text, style, isPreferred }) => [text, style, isPreferred]), [[CLOSE, 'cancel', undefined], [CALL, undefined, true]]);
      assert.equal(options.cancelable, false);
    }
  });

  test(`${os}, the first warning is answered while a later one waits, and the person leaves before its alert is up: on return it has the words for a later warning (#359, #379, point 16)`, async (t) => {
    const warnAway = await justStarted(t, os);
    warnAway();
    warnAway();
    const heard = finger(CLOSE);
    turnApp('background');
    heard();
    turnApp('active');
    assert.deepEqual(shownWords(), [FIRST, LATER]);
  });
}
