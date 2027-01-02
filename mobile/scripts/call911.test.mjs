import assert from 'node:assert/strict';
import test from 'node:test';
import { freshModule } from './appModules.mjs';
import { passTime as pass } from './phoneClock.mjs';
import { alerts, breakAppState, dialWith, front, keyboard, looks, opened, phoneIs, rest, setKeyboard, settle, showing, startApp, turnApp, watching } from './resultScreen.mjs';

const CLOSE = 'Close';
const CALL = 'Call 911';
const FIRST = 'Possible emergency';
const LATER = 'Another possible emergency';
const HOLD = 2100;
const WAIT = 10000;
const TYPING = { visible: true, cursor: true };
const NUMBER = 'tel:911';
const cannotCall = () => Promise.reject(new Error('Unable to open URL: tel:911'));

/** The app has just been started on this phone. `call911` is what a 911 button on a page does. */
async function phone(t, os, keys = {}) {
  phoneIs(os);
  startApp();
  const app = await freshModule('lateWarning.ts');
  alerts.length = 0;
  opened.length = 0;
  setKeyboard(keys);
  t.after(async () => {
    await rest();
    phoneIs('ios');
  });
  return app;
}

function press(alert, text) {
  assert.ok(alert?.up, `an alert is up to press ${text} on`);
  alert.up = false;
  alert.buttons.find((button) => button.text === text).onPress();
}

function trip(ms = 60000) {
  turnApp('background');
  pass(ms);
  turnApp('active');
}

/** The phone takes the call and says later that it couldn't start. */
function callsThatFail() {
  const calls = [];
  dialWith(() => new Promise((_, reject) => {
    calls.push(() => reject(new Error('Unable to open URL: tel:911')));
  }));
  return calls;
}

/** The errors that a promise ends in and nobody hears. The test runner would end the test with them, so its listeners wait outside. */
function unheard(t) {
  const listeners = process.listeners('unhandledRejection');
  const errors = [];
  const keep = (error) => errors.push(error.message);
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', keep);
  t.after(() => {
    process.off('unhandledRejection', keep);
    for (const listener of listeners) {
      process.on('unhandledRejection', listener);
    }
  });
  return errors;
}

const count = (asked, up, why) => assert.deepEqual({ asked: alerts.length, up: showing().length }, { asked, up }, why);
const nothingInFront = (asked, why) => assert.equal(alerts.length, asked, `an alert came up in front of the call: ${why}`);

/** The first alert after a call: Close is held for 2.1 seconds, and then one Close ends it. */
function closeIsHeld(asked, why) {
  count(asked, 1, why);
  press(front(), CLOSE);
  count(asked + 1, 1, `${why}: a Close at once only asks again`);
  pass(HOLD);
  press(front(), CLOSE);
  count(asked + 1, 0, `${why}: 2.1 seconds later it counts`);
}

for (const os of ['ios', 'android']) {
  test(`${os}, a call from a page goes out once for each press, also while another call is opening, somebody types, a warning waits or its alert is up (#383, point 7)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    let calls = 0;
    const called = (why) => {
      call911();
      calls += 1;
      assert.deepEqual(opened, Array(calls).fill(NUMBER), why);
    };
    called('nobody types');
    called('another call is opening');
    setKeyboard(TYPING);
    called('somebody types');
    warnAway();
    called('a warning waits');
    trip();
    assert.equal(showing().length, 1);
    called('its alert is up, and Close and the first Call 911 on it are held');
  });

  test(`${os}, call911 can be handed to a button as it is: it takes nothing, gives nothing back, and what the button passes along changes nothing (#383)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    dialWith(cannotCall);
    assert.equal(call911([{ shown: true, plain: true }]), undefined);
    await settle();
    count(0, 0, 'the call has failed, and what was passed along is no warning');
    call911({ nativeEvent: {} });
    await settle();
    warnAway();
    count(1, 1, 'the only warning');
    assert.equal(front().title, FIRST);
  });

  test(`${os}, a call from a page is no answer, so Call 911 on the alert, held once already, isn't held a second time for a new warning (#383, points 3 and 12)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os, TYPING);
    warnAway();
    press(front(), CALL);
    count(2, 1, 'the first Call 911 was held');
    call911();
    assert.deepEqual(opened, [NUMBER], 'the press on the page was on its way already');
    turnApp('background');
    warnAway();
    turnApp('active');
    press(front(), CALL);
    assert.deepEqual(opened, [NUMBER, NUMBER], 'back from that call, with a new warning on the alert');
  });

  test(`${os}, a warning lands while a call from a page is starting: it waits, comes up once when the person is back, and Close on it is held for 2.1 seconds (#383, points 9 and 13)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    call911();
    warnAway();
    nothingInFront(0, 'the warning landed while the call was starting');
    trip();
    closeIsHeld(1, 'back from the call');
    assert.deepEqual([opened, watching()], [[NUMBER], 0]);
  });

  test(`${os}, a call from a page doesn't come: a warning that landed comes up after ten seconds in front, not before (#383, point 13)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    call911();
    warnAway();
    if (os === 'ios') {
      turnApp('inactive');
      pass(4000);
      turnApp('active');
    }
    pass(WAIT - 1);
    nothingInFront(0, os === 'ios' ? 'the person said no to the phone 9,999 ms ago' : '9,999 ms after the press');
    pass(1);
    closeIsHeld(1, 'ten seconds in front');
  });

  for (const [when, answered, title] of [['the first warning', false, FIRST], ['a later warning', true, LATER]]) {
    test(`${os}, a call from a page can't start while ${when} waits: its alert comes up at once with its own words, Close held and Call 911 free (#383, points 9, 14 and 17)`, async (t) => {
      const { warnAway, call911 } = await phone(t, os);
      if (answered) {
        warnAway();
        press(front(), CLOSE);
        pass(HOLD);
      }
      const before = alerts.length;
      const calls = callsThatFail();
      call911();
      warnAway();
      nothingInFront(before, 'nobody knows yet whether the call can start');
      calls[0]();
      await settle();
      count(before + 1, 1, 'the call has failed');
      assert.equal(front().title, title);
      press(front(), CLOSE);
      count(before + 2, 1, 'Close is held');
      dialWith(async () => true);
      press(front(), CALL);
      assert.deepEqual([opened, showing().length], [[NUMBER, NUMBER], 0], 'Call 911 calls at once');
    });
  }

  test(`${os}, asking the phone for a call from a page throws at once: that is a call that couldn't start, no error reaches the page, and a warning that waits comes up at once (#383, point 14)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    call911();
    warnAway();
    nothingInFront(0, 'the first call is starting');
    dialWith(() => {
      throw new Error('No phone module');
    });
    assert.doesNotThrow(() => call911());
    await settle();
    count(1, 1, 'the second call could not start');
    assert.deepEqual(opened, [NUMBER, NUMBER]);
  });

  test(`${os}, a call from a page can't start and no warning is open: no alert, no error, and what is left of it holds nothing and ends when the app is next left (#383, point 14)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    dialWith(cannotCall);
    call911();
    await settle();
    pass(WAIT + HOLD);
    count(0, 0, 'nothing to say');
    warnAway();
    count(1, 1, 'the next warning comes up at once');
    press(front(), CLOSE);
    count(1, 0, 'and Close on it counts at once');
    call911();
    await settle();
    trip();
    count(1, 0, 'no return brings an alert');
    assert.equal(watching(), 0, 'and nobody watches the app any more');
  });

  test(`${os}, a call from a page fails at once, and a warning lands within 2.1 seconds after the press: Close on it is held, because the second tap of a double tap could hit it (#383, point 9)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    dialWith(cannotCall);
    call911();
    await settle();
    pass(HOLD - 1);
    warnAway();
    closeIsHeld(1, 'just after the press');
  });

  test(`${os}, a call from a page answers no warning: two that land around it share one alert on return and need an answer (#383, points 3 and 4)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    call911();
    warnAway();
    call911();
    warnAway();
    nothingInFront(0, 'both calls are starting');
    trip();
    closeIsHeld(1, 'one alert for both');
  });

  test(`${os}, a call from a page starts while an alert is up, Close answers that alert, and then the call fails: the answered warning doesn't come back (#383, points 3 and 14)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    const calls = callsThatFail();
    warnAway();
    call911();
    press(front(), CLOSE);
    count(1, 0, 'Close has answered the warning');
    calls[0]();
    await settle();
    count(1, 0, 'the page call has failed');
    trip();
    pass(WAIT);
    count(1, 0, 'back in the app');
  });

  for (const button of [CLOSE, CALL]) {
    test(`${os}, known limit: a call from a page is starting under an alert, and an early ${button} on it is held: the alert is back only after ten seconds if no call comes, and the page still calls (#383, point 13)`, async (t) => {
      const { warnAway, call911 } = await phone(t, os, TYPING);
      warnAway();
      call911();
      press(front(), button);
      assert.deepEqual(opened, [NUMBER], 'the press was held');
      pass(WAIT - 1);
      count(1, 0, '9,999 ms after the page press');
      pass(1);
      count(2, 1, 'the warning is still open');
      call911();
      assert.deepEqual(opened, [NUMBER, NUMBER]);
    });
  }

  test(`${os}, the ten seconds of the late alert's call end while a call from a page is starting: nothing comes in front of it, and the time starts anew (#383, point 13)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    warnAway();
    press(front(), CALL);
    warnAway();
    pass(9000);
    call911();
    pass(WAIT - 1);
    nothingInFront(1, "9,999 ms after the page's call, 18,999 after the alert's");
    pass(1);
    closeIsHeld(2, "ten seconds after the page's call");
    assert.deepEqual(opened, [NUMBER, NUMBER]);
  });

  test(`${os}, a call starts from a page while an older late warning is open: the call goes out, and the warning stays open and comes up when the person is back (#383, Civic)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    warnAway();
    warnAway();
    press(front(), CALL);
    pass(9000);
    call911();
    assert.deepEqual(opened, [NUMBER, NUMBER]);
    pass(5000);
    nothingInFront(1, "five seconds after the page's call");
    trip();
    assert.equal(front().title, LATER);
    closeIsHeld(2, 'back from the call');
  });

  test(`${os}, listening for the app fails when a call starts from a page: no error reaches the page, and a warning that waits comes up after ten seconds, although nobody leaves the app (#383, Civic)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    breakAppState('listening');
    assert.doesNotThrow(() => call911());
    breakAppState(false);
    assert.deepEqual(opened, [NUMBER]);
    warnAway();
    pass(WAIT - 1);
    nothingInFront(0, '9,999 ms after the press');
    pass(1);
    count(1, 1, 'ten seconds after the press');
  });

  test(`${os}, a call from a page throws at once and listening fails too: the alert of the warning that waits comes up all the same, and no error reaches the page (#383, point 14, Civic)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    breakAppState('listening');
    call911();
    assert.throws(() => warnAway(), /AppState is broken/, 'the warning waits, and nobody listens');
    nothingInFront(0, 'the first call is starting');
    dialWith(() => {
      throw new Error('No phone module');
    });
    const errors = unheard(t);
    assert.doesNotThrow(() => call911());
    await settle();
    assert.deepEqual(errors, ['AppState is broken'], 'only the promise hears that listening failed');
    breakAppState(false);
    count(1, 1, 'the second call could not start');
    assert.deepEqual(opened, [NUMBER, NUMBER]);
  });

  test(`${os}, a call from a page goes out before the app looks at anything, and nothing that breaks then reaches the page (#383)`, async (t) => {
    const { call911 } = await phone(t, os, TYPING);
    const looked = () => [looks(), keyboard.asked];
    let atTheCall = null;
    dialWith(async () => {
      atTheCall = looked();
      return true;
    });
    const before = looked();
    breakAppState();
    assert.doesNotThrow(() => call911());
    breakAppState(false);
    assert.deepEqual([opened, atTheCall], [[NUMBER], before]);
  });

  test(`${os}, known limit: an alert was asked for just before the press on the page, so it stays up; the call goes out, and the warning still needs an answer (#383)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    warnAway();
    call911();
    assert.deepEqual([opened, showing().length], [[NUMBER], 1]);
    pass(WAIT);
    count(1, 1, 'ten seconds later it is still the only one');
    trip();
    assert.ok(showing().length > 0, 'nobody has answered it');
    press(front(), CLOSE);
    pass(HOLD);
    showing().reverse().forEach((alert) => press(alert, CLOSE));
    const { length } = alerts;
    trip();
    count(length, 0, 'answered');
  });

  test(`${os}, known limit: the late alert's call reports only now that it couldn't start, while a call from a page is starting: its alert comes up at once, with Call 911 free, so nobody is held back (#383, point 14)`, async (t) => {
    const { warnAway, call911 } = await phone(t, os);
    const calls = callsThatFail();
    warnAway();
    press(front(), CALL);
    call911();
    calls[0]();
    await settle();
    count(2, 1, 'the first call has failed');
    press(front(), CALL);
    assert.equal(opened.length, 3, 'and Call 911 on it calls at once');
  });
}
