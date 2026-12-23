import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { appModule, stubModule } from './appModules.mjs';
import { liveApp, shownText } from './renderApp.mjs';
import { alerts, asked, dialWith, example, log, open, opened, reports, turnApp, type, watching } from './resultScreen.mjs';

const HERE = { lat: 37.7614, lng: -122.4313, address: '200 Main St', accuracy: 12, source: 'gps' };
stubModule('../../location', { ...(await appModule('location.ts')), photoLocation: async () => null, locateHere: async () => HERE });
stubModule('../../photo', { discardPhoto() {}, photoFinished: () => false, recordPicked() {}, releasePhoto() {}, sweepPhotoCache() {} });
stubModule('expo-image-picker', {
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  launchCameraAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///two.jpg', exif: null }] }),
  launchImageLibraryAsync: async () => ({ canceled: true }),
});

const SAFE = { ...example('report.response.json'), title: 'Pothole', language: 'en' };
const DANGER = { ...SAFE, title: 'Power line down', description: 'A power line is down across the sidewalk.', emergency: true };
const CARD = 'This looks dangerous. Call 911.';
const TITLE = 'Possible emergency';
const TEXT = 'What you sent a moment ago looks dangerous. If anyone is in danger, call 911.';
const BACK = 'Back. Step 2\u00A0of\u00A02';
const WRITE = 'Write my report';
const CLOSE = 'Close';
const CALL = 'Call 911';

async function press(alert, text) {
  alert.closed = true;
  alert.buttons.find((button) => button.text === text).onPress();
  for (let i = 0; i < 6; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

async function closeAll() {
  for (let i = 0; i < alerts.length; i += 1) {
    assert.ok(i < 10, 'Close brings the alert back for ever');
    if (!alerts[i].closed) {
      await press(alerts[i], CLOSE);
    }
  }
}

async function writing(t) {
  const screen = await open(t);
  t.after(async () => {
    dialWith(async () => true);
    turnApp('active');
    await closeAll();
  });
  await screen.press(WRITE);
  assert.equal(reports.length, 1);
  log.length = 0;
  return screen;
}

function assertAlert(count, why) {
  assert.equal(alerts.length, count, why);
  const last = alerts.at(-1);
  assert.deepEqual([last.title, last.text, last.buttons.map((button) => button.text)], [TITLE, TEXT, [CALL, CLOSE]], why);
  assert.equal(last.options.cancelable, false, `${why}: a tap outside or Android Back does not close it`);
}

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
    await press(alerts[0], CLOSE);
    await screen.pass(5000);
    assert.equal(alerts.length, 1, 'Close closes it for good');
    assert.deepEqual(opened, [], 'and does nothing else');
  });
}

test('a normal answer or a failure that arrives after Back stays silent, as before', async (t) => {
  for (const [name, land] of [['a normal answer', (one) => one.answer(SAFE)], ['a failure', (one) => one.fail()]]) {
    await t.test(name, async (one) => {
      const screen = await writing(one);
      screen.tap(BACK);
      land(reports[0]);
      await screen.pass(5000);
      assert.deepEqual([alerts, log], [[], []]);
    });
  }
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
  await press(alerts[0], CLOSE);
  assert.equal(screen.html(), before);
  assert.ok(screen.up() && screen.has(WRITE));
  assert.deepEqual(log, []);
  await screen.press(WRITE);
  await screen.answer(1, DANGER);
  await screen.pass(3000);
  assert.ok(screen.text().includes(CARD), 'an emergency about the new photo is its own card');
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
  await press(alerts[0], CLOSE);
  await screen.pass(2000);
  assert.equal(report.html(), before);
  assert.deepEqual([log, opened], [[], []]);
});

test('while Result is open under another screen, such as the map, the alert shows and the hidden Result stays silent', async (t) => {
  const screen = await writing(t);
  screen.cover();
  log.length = 0;
  await screen.answer(0, DANGER);
  await screen.pass(3000);
  assertAlert(1, 'covered');
  assert.deepEqual(log, []);
  screen.uncover();
  await screen.pass(3000);
  assert.ok(!screen.text().includes(CARD), 'the answer was given once, by the alert');
});

test('leaving in the first second of the card, as a swipe can, brings the alert once; after a second the card counts as seen', async (t) => {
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
      assert.ok(screen.text().includes(CARD));
      await screen.pass(ms);
      assert.equal(alerts.length, 0, 'never while the card is up');
      screen[leave]();
      await screen.pass(3000);
      assert.equal(alerts.length, count);
      if (count) {
        assertAlert(1, 'left early');
      }
      if (leave === 'cover') {
        await closeAll();
        screen.uncover();
        await screen.pass(500);
        screen.cover();
        assert.equal(alerts.length, count, 'and never twice for one answer');
      }
      assert.equal(watching(), 0, 'nothing is left watching the app');
    });
  }
});

test('a card that came up while the app was in the background is seen only after a second back in the app', async (t) => {
  for (const [ms, count] of [[950, 1], [1000, 0]]) {
    await t.test(`swipe back ${ms} ms after opening the app`, async (one) => {
      const screen = await writing(one);
      turnApp('background');
      await screen.answer(0, DANGER);
      await screen.pass(60000);
      turnApp('active');
      await screen.pass(ms);
      screen.swipeBack();
      assert.equal(alerts.length, count);
    });
  }
});

test('an app that goes to the background in the first second starts the second again', async (t) => {
  const screen = await writing(t);
  await screen.answer(0, DANGER);
  await screen.pass(500);
  turnApp('inactive');
  await screen.pass(5000);
  turnApp('active');
  await screen.pass(950);
  screen.swipeBack();
  assertAlert(1, 'not a full second on screen');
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
      assert.equal(watching(), 0);
      turnApp('background');
      turnApp('active');
      assert.equal(alerts.length, 1, 'once');
    });
  }
});

test('two emergencies after Back: one alert for each, never two at the same time', async (t) => {
  const screen = await writing(t);
  await screen.press('Change category');
  await screen.press('Damaged sidewalk, Image model, 0.11');
  await screen.press('Use this category');
  await screen.press(WRITE);
  assert.equal(reports.length, 2);
  screen.tap(BACK);
  await screen.answer(0, DANGER);
  await screen.answer(1, DANGER);
  assertAlert(1, 'the second waits');
  await press(alerts[0], CLOSE);
  assertAlert(2, 'the second follows');
  await press(alerts[1], CLOSE);
  assert.equal(alerts.length, 2);
});

test('an emergency after an earlier alert was closed gets its own', async (t) => {
  const screen = await writing(t);
  await screen.replacePhoto('two');
  await screen.press(WRITE);
  screen.tap(BACK);
  await screen.answer(0, DANGER);
  await press(alerts[0], CLOSE);
  await screen.answer(1, DANGER);
  assertAlert(2, 'a new alert');
});

test('Call 911 on the alert opens the dialler once and closes the alert', async (t) => {
  const screen = await writing(t);
  screen.tap(BACK);
  await screen.answer(0, DANGER);
  await press(alerts[0], CALL);
  assert.deepEqual(opened, ['tel:911']);
  assert.equal(alerts.length, 1);
});

test('if the dialler cannot open, the alert comes back, so 911 stays on screen to dial by hand', async (t) => {
  const screen = await writing(t);
  screen.tap(BACK);
  await screen.answer(0, DANGER);
  dialWith(async () => {
    throw new Error('Unable to open URL: tel:911');
  });
  await press(alerts[0], CALL);
  assertAlert(2, 'the same words, with the number in them');
  await press(alerts[1], CLOSE);
  assert.equal(alerts.length, 2);
});

test('if Android takes the alert down to show another one, it comes back', async (t) => {
  const screen = await writing(t);
  screen.tap(BACK);
  await screen.answer(0, DANGER);
  assert.equal(typeof alerts[0].options.onDismiss, 'function', 'React Native tells the app only through onDismiss');
  alerts[0].closed = true;
  alerts[0].options.onDismiss();
  assertAlert(2, 'taken down, not closed');
});

test('source guard: the alert is written in one place, with the final words, and only Result raises it', () => {
  const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
  assert.equal(read('lateWarning.ts').split('Alert.alert(').length - 1, 1);
  assert.ok(read('lateWarning.ts').includes(`'${TITLE}'`) && read('lateWarning.ts').includes(`'${TEXT}'`));
  assert.equal(read('app/result.tsx').split('warnAway();').length - 1, 2, 'an answer with no screen, and a card left before it was seen');
});
