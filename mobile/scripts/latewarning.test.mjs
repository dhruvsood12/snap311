import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { appModule, stubModule } from './appModules.mjs';
import { liveApp, shownText } from './renderApp.mjs';
import { alerts, asked, closeAlerts, dialWith, example, falseActiveWhen, keyboard, log, looks, open, opened, pausePhone, phoneIs, pressAlert, reports, setKeyboard, showing, takeDown, tellApp, turnApp, type, watching } from './resultScreen.mjs';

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
const BACK = 'Back. Result, step\u00A02\u00A0of\u00A02';
const CHANGE = 'Change category';
const WRITE = 'Write my report';
const CLOSE = 'Close';
const CALL = 'Call 911';

async function writing(t, os = 'ios') {
  const screen = await open(t);
  phoneIs(os);
  t.after(async () => {
    dialWith(async () => true);
    turnApp('active');
    await closeAlerts();
    phoneIs('ios');
  });
  await screen.press(WRITE);
  assert.equal(reports.length, 1);
  log.length = 0;
  return screen;
}

const card = (screen) => screen.up() && screen.text().includes(CARD);

function assertAlert(asks, why) {
  assert.equal(alerts.length, asks, `${why}: the phone was asked ${alerts.length} times`);
  const up = showing();
  assert.equal(up.length, 1, `${why}: ${up.length} alerts are up`);
  assert.deepEqual([up[0].title, up[0].text], [TITLE, TEXT], why);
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

test('an emergency that arrives while the app is in the background waits, and shows once when the app is opened', async (t) => {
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
      assertAlert(1, 'an iPhone keeps the alert it was given, so it is not asked twice');
      await pressAlert(CLOSE);
      assert.equal(watching(), 0);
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
  assert.match(readFileSync(app('src/app/result.tsx'), 'utf8'), /^import \{ warnAway \} from '\.\.\/lateWarning';$/m, 'result.tsx imports it at the top');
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

async function twoAfterBack(t) {
  const screen = await writing(t);
  await screen.replacePhoto('two');
  await screen.press(WRITE);
  assert.equal(reports.length, 2);
  screen.tap(BACK);
  return screen;
}

test('a second emergency while the alert is up adds nothing: the same words are true for both', async (t) => {
  const screen = await twoAfterBack(t);
  await screen.answer(0, DANGER);
  await screen.answer(1, DANGER);
  assertAlert(1, 'one alert');
  await pressAlert(CLOSE);
  await screen.pass(5000);
  assert.equal(showing().length, 0, 'and Close really closes it, with no second one behind it');
});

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
  assert.equal(showing().length, 0);
});

for (const [name, opens] of [['opens', true], ['fails', false]]) {
  test(`an emergency that arrives after Call 911 is pressed, before the dialler ${name}, shows once: not lost, and not twice`, async (t) => {
    const screen = await twoAfterBack(t);
    await screen.answer(0, DANGER);
    let dial = null;
    dialWith(() => new Promise((resolve, reject) => {
      dial = () => (opens ? resolve(true) : reject(new Error('Unable to open URL: tel:911')));
    }));
    await pressAlert(CALL);
    assert.equal(showing().length, 0, 'the alert is down while the phone dials');
    await screen.answer(1, DANGER);
    assertAlert(2, 'the new one shows');
    dial();
    await screen.settle();
    assertAlert(2, 'and the dialler adds no second one');
  });
}

for (const os of ['ios', 'android']) {
  test(`${os}, whatever happens, in any order: never two alerts, a warning not answered is up whenever the app is open, and a later one always shows`, async (t) => {
    const { warnAway } = await appModule('lateWarning.ts');
    phoneIs(os);
    t.after(() => {
      dialWith(async () => true);
      turnApp('active');
      phoneIs('ios');
    });
    let failDial = null;
    dialWith(() => ({
      catch: (again) => {
        failDial = again;
      },
    }));
    let owed = false;
    let isOpen = true;
    let told = true;
    let left = false;
    const tellAway = () => {
      if (!told) {
        told = true;
        turnApp('background');
      }
    };
    const press = (text) => {
      const [alert] = showing();
      if (alert && isOpen) {
        alert.up = false;
        owed = false;
        alert.buttons.find((button) => button.text === text).onPress();
      }
    };
    const steps = {
      arrives: () => {
        left = owed ? left : !isOpen;
        owed = true;
        warnAway();
      },
      close: () => press(CLOSE),
      call: () => press(CALL),
      dialFails: () => {
        if (failDial) {
          const again = failDial;
          failDial = null;
          left = owed ? left : !isOpen;
          owed = true;
          again();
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
        turnApp('background');
      },
      falseActive: () => {
        const canCome = owed ? !isOpen || !left : looksOnLoad === 0;
        if (os === 'android' ? canCome : isOpen) {
          tellAway();
          tellApp('active');
        }
      },
      opened: () => {
        if (!isOpen) {
          tellAway();
          isOpen = true;
          turnApp('active');
        }
      },
    };
    const names = Object.keys(steps);
    const take = (name, path) => {
      steps[name]();
      const up = showing().length;
      if (up > 1 || (isOpen && up !== (owed ? 1 : 0))) {
        assert.fail(`${path.join(', ')}: ${up} up, ${owed ? 'one' : 'none'} owed, the app ${isOpen ? 'open' : 'away'}`);
      }
    };
    const LENGTH = 5;
    let runs = 0;
    for (let code = 0; code < names.length ** LENGTH; code += 1) {
      alerts.length = 0;
      const path = [];
      for (let at = 0, rest = code; at < LENGTH; at += 1, rest = Math.floor(rest / names.length)) {
        path.push(names[rest % names.length]);
        take(path[at], path);
      }
      for (const name of ['opened', 'close', 'arrives']) {
        path.push(name);
        take(name, path);
      }
      assert.equal(showing().length, 1, `${path.join(', ')}: the later warning shows`);
      take('close', path);
      failDial = null;
      runs += 1;
    }
    assert.equal(runs, 59049, 'every order of 5 steps from 9');
    assert.equal(watching(), 0);
  });
}

const HOLD = 2100;
const SECONDS = `${HOLD / 1000} seconds`;
let steady = 5000;
let clockReads = 0;
Object.defineProperty(performance, 'now', {
  configurable: true,
  value: () => {
    clockReads += 1;
    return steady;
  },
});
const pass = (ms) => {
  steady += ms;
};

const TYPING = { visible: true, cursor: true };

async function phone(t, os, state = TYPING) {
  const { warnAway } = await appModule('lateWarning.ts');
  alerts.length = 0;
  opened.length = 0;
  phoneIs(os);
  dialWith(async () => true);
  setKeyboard(state);
  t.after(async () => {
    pass(5000);
    turnApp('background');
    turnApp('active');
    await closeAlerts();
    setKeyboard();
    phoneIs('ios');
  });
  return warnAway;
}

function finger(text) {
  const [alert] = showing();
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
const held = (asks, why) => {
  assertAlert(asks, why);
  assert.deepEqual(opened, [], `${why}: nothing is dialled`);
};

for (const os of ['ios', 'android']) {
  const AWAY = os === 'ios' ? ['inactive', 'background'] : ['background'];

  test(`${os}, a warning comes while someone types: it is up at once, and Close counts only after ${SECONDS}, so a finger that types on cannot close it unread`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    assertAlert(1, 'at once');
    let asks = 1;
    const came = steady;
    for (const ms of [0, 700, HOLD - 701]) {
      pass(ms);
      tap(CLOSE);
      asks += 1;
      held(asks, `Close after ${steady - came} ms`);
      warnAway();
      held(asks, 'and it is still owed: a second warning adds nothing');
    }
    pass(1);
    tap(CLOSE);
    gone(`exactly ${SECONDS} after it came`);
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
        tap(CALL);
        held(2, `warning ${round}, the first press`);
        for (const text of between) {
          tap(text);
        }
        held(2 + between.length, `warning ${round}`);
        tap(CALL);
        assert.deepEqual(opened, ['tel:911'], `warning ${round}, the second press, still at 0 ms`);
        gone(`warning ${round}`);
      }
    });
  }

  test(`${os}, someone types and Call 911 is first pressed after ${SECONDS}: it calls at once`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    pass(HOLD);
    tap(CALL);
    assert.deepEqual(opened, ['tel:911']);
    gone('called');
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
      warnAway();
      tap(CALL);
      assert.deepEqual([opened, alerts.length], [['tel:911'], 2]);
      gone('Call 911');
    });
  }

  test(`${os}, nobody is typing: no press waits for the clock, not on the first alert and not on the one that comes back after a failed call`, async (t) => {
    const warnAway = await phone(t, os, {});
    clockReads = 0;
    warnAway();
    dialWith(() => Promise.reject(new Error('Unable to open URL: tel:911')));
    await pressAlert(CALL);
    assertAlert(2, 'back after the failed call');
    await pressAlert(CLOSE);
    gone('closed');
    assert.deepEqual([opened, clockReads], [['tel:911'], 0], 'the clock is left alone');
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
    warnAway();
    setKeyboard(TYPING);
    tap(CLOSE);
    gone('nobody was typing when it came');
  });

  for (const state of AWAY) {
    test(`${os}, the app is ${state} when the warning comes, with the cursor still in a field on return: nothing is held`, async (t) => {
      const warnAway = await phone(t, os);
      turnApp(state);
      warnAway();
      assert.equal(alerts.length, 0);
      turnApp('active');
      assertAlert(1, 'on return');
      tap(CLOSE);
      gone('at once');
    });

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
        pausePhone();
        tap(button);
        assert.equal(alerts.length, 2);
        turnApp(state);
        turnApp('active');
        held(os === 'ios' ? 2 : 3, 'an iPhone keeps it; Android dropped it and is asked again');
        pass(HOLD);
        tap(CLOSE);
        gone('answered');
        warnAway();
        assert.equal(showing().length, 1);
      });
    }

    test(`${os}, the app turns ${state} and comes back: the time neither starts again nor ends sooner`, async (t) => {
      const warnAway = await phone(t, os);
      const asks = (count) => (os === 'ios' ? 1 : count);
      warnAway();
      pass(900);
      turnApp(state);
      turnApp('active');
      assertAlert(asks(2), 'back after 900 ms');
      pass(HOLD - 901);
      tap(CLOSE);
      held(asks(2) + 1, `${HOLD - 1} ms`);
      turnApp(state);
      turnApp('active');
      pass(1);
      tap(CLOSE);
      gone(`${HOLD} ms`);
      warnAway();
      pass(5000);
      turnApp(state);
      turnApp('active');
      tap(CLOSE);
      gone('a return after the time does not hold again');
    });
  }

  for (const [name, reject] of [
    ['an error', () => Promise.reject(new Error('Unable to open URL: tel:911'))],
    ['a text', () => Promise.reject('no telephone')],
    ['nothing', () => Promise.reject()],
  ]) {
    test(`${os}, the call fails with ${name} while a field has the cursor: the alert comes back once and holds nothing, since Call 911 has just been pressed`, async (t) => {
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
      await pressAlert(CLOSE);
      gone('Close closes at 0 ms');
      assert.equal(alerts.length, 3);
    });
  }

  for (const [name, jump] of [['forward', 3600000], ['back', -3600000]]) {
    test(`${os}, the phone's clock jumps an hour ${name} while the alert is up: Close is held as long as ever`, async (t) => {
      const wall = Date.now;
      const start = wall() - steady;
      let moved = 0;
      Date.now = () => start + steady + moved;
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
    gone('called');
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
  assert.equal(alerts.length, 3, 'no third alert');
  gone('and nothing is left');
  warnAway();
  assertAlert(4, 'a later warning still comes');
  tap(CLOSE);
  assertAlert(5, 'and is held as ever');
});

test('Android, the call cannot start, so the warning is owed again: if another alert of the app takes it down, it comes back (#360)', async (t) => {
  const warnAway = await phone(t, 'android', {});
  warnAway();
  dialWith(() => Promise.reject(new Error('Unable to open URL: tel:911')));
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
  const warnAway = await phone(t, 'android', {});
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
  test(`${os}, someone types, whatever happens then, in any order: never two alerts, never none while one is owed, a press after ${SECONDS} counts, and 911 is called for the second early press at the latest and never without one`, async (t) => {
    const warnAway = await phone(t, os);
    let failDial = null;
    dialWith(() => ({
      catch: (again) => {
        failDial = again;
      },
    }));
    t.after(() => dialWith(async () => true));
    let owed = false;
    let until = 0;
    let once = false;
    let calls = 0;
    let isOpen = true;
    let told = true;
    let says = 'active';
    let flying = null;
    const land = (afterCall, warn) => {
      if (!owed) {
        owed = true;
        once = false;
        until = !afterCall && says === 'active' ? steady + HOLD : 0;
      }
      warn();
    };
    const lands = () => {
      if (!flying) {
        return;
      }
      const { text, press } = flying;
      flying = null;
      if (steady < until && (text === CLOSE || !once)) {
        once ||= text === CALL;
      } else {
        owed = false;
        calls += text === CALL ? 1 : 0;
      }
      press();
    };
    const press = (text) => {
      if (isOpen && showing().length && !flying) {
        flying = { text, press: finger(text) };
        if (os === 'android') {
          lands();
        }
      }
    };
    const steps = {
      arrives: () => land(false, warnAway),
      close: () => press(CLOSE),
      call: () => press(CALL),
      lands,
      time: () => pass(HOLD / 2),
      dialFails: () => {
        if (failDial) {
          const again = failDial;
          failDial = null;
          land(true, again);
        }
      },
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
        says = 'background';
        turnApp('background');
      },
      opened: () => {
        if (!isOpen) {
          if (!told) {
            told = true;
            turnApp('background');
          }
          isOpen = true;
          says = 'active';
          turnApp('active');
        }
      },
    };
    const names = Object.keys(steps);
    const take = (name, path) => {
      steps[name]();
      const up = showing().length;
      if (up > 1 || (isOpen && !flying && up !== (owed ? 1 : 0)) || opened.length !== calls) {
        assert.fail(`${path.join(', ')}: ${up} up, ${owed ? 'one' : 'none'} owed, ${opened.length} calls for ${calls}, the app ${isOpen ? 'open' : 'away'}`);
      }
    };
    const LENGTH = 5;
    const END = ['opened', 'lands', 'time', 'time', 'close', 'lands', 'arrives', 'close', 'lands', 'time', 'time', 'close', 'lands'];
    let runs = 0;
    for (let code = 0; code < names.length ** LENGTH; code += 1) {
      alerts.length = 0;
      opened.length = 0;
      calls = 0;
      const path = ['arrives'];
      take('arrives', path);
      for (let at = 0, rest = code; at < LENGTH; at += 1, rest = Math.floor(rest / names.length)) {
        path.push(names[rest % names.length]);
        take(path.at(-1), path);
      }
      for (const name of END) {
        path.push(name);
        take(name, path);
      }
      if (owed || showing().length || watching()) {
        assert.fail(`${path.join(', ')}: two presses after the time, and it is still there`);
      }
      failDial = null;
      runs += 1;
    }
    assert.equal(runs, 59049, 'every order of 5 steps from 9 after the first warning');
  });
}
