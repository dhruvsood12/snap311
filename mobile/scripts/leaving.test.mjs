import assert from 'node:assert/strict';
import test from 'node:test';
import { freshModule } from './appModules.mjs';
import { passTime as pass } from './phoneClock.mjs';
import { alerts, breakAlert, breakAppState, dialWith, front, opened, pausePhone, phoneIs, rest, setKeyboard, settle, showing, startApp, tellApp, turnApp, watching } from './resultScreen.mjs';

const CLOSE = 'Close';
const CALL = 'Call 911';
const FIRST = 'Possible emergency';
const LATER = 'Another possible emergency';
const HOLD = 2100;
const WAIT = 10000;
const TYPING = { visible: true, cursor: true };
const CURSOR = { cursor: true };
const NUMBER = 'tel:911';
const cannotCall = () => Promise.reject(new Error('Unable to open URL: tel:911'));

/** The app has just been started on this phone, so the next warning is its first one. */
async function phone(t, os, keys = {}) {
  phoneIs(os);
  startApp();
  const { warnAway } = await freshModule('lateWarning.ts');
  alerts.length = 0;
  opened.length = 0;
  setKeyboard(keys);
  t.after(async () => {
    await rest();
    phoneIs('ios');
  });
  return warnAway;
}

/** The finger lifts on an alert's button. What it gives back is the moment in which the app hears of it. */
function lift(alert, text) {
  assert.ok(alert.up, `an alert is up to press ${text} on`);
  alert.up = false;
  return alert.buttons.find((button) => button.text === text).onPress;
}

const press = (alert, text) => lift(alert, text)();

function trip(meanwhile = () => {}) {
  turnApp('background');
  pass(60000);
  meanwhile();
  turnApp('active');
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

function over(asked, why) {
  count(asked, 0, why);
  assert.equal(watching(), 0, `${why}: nobody watches the app any more`);
}

for (const os of ['ios', 'android']) {
  const kept = os === 'ios' ? 1 : 0;

  test(`${os}, a warning lands just as the app is being left, and its alert is lost without a word: it comes up on return, and a later warning isn't silent either (#359, point 19)`, async (t) => {
    const warnAway = await phone(t, os);
    pausePhone();
    warnAway();
    count(1, 0, 'asked for, and not on the screen');
    trip();
    count(2, 1, 'back in the app');
    assert.equal(front().title, FIRST);
    press(front(), CLOSE);
    over(2, 'nobody typed or pressed before, so Close counts at once');
    warnAway();
    count(3, 1, 'a later warning');
  });

  test(`${os}, two warnings land just as the app is being left: one alert for both comes up on return, and one answer ends them (#359, points 4 and 19)`, async (t) => {
    const warnAway = await phone(t, os);
    pausePhone();
    warnAway();
    warnAway();
    count(1, 0, 'the second one waits behind the first');
    trip();
    count(2, 1, 'back in the app');
    press(front(), CLOSE);
    over(2, 'one answer');
  });

  test(`${os}, the alert is lost, and the one on return is lost too, because the app is left again just then: it comes up on the next return (#359, point 19)`, async (t) => {
    const warnAway = await phone(t, os);
    pausePhone();
    warnAway();
    turnApp('background');
    pass(60000);
    tellApp('active');
    count(2, 0, 'the app was told that it is back, and the phone has it in the background again');
    trip();
    count(3, 1, 'the next return');
    press(front(), CLOSE);
    over(3, 'one answer');
  });

  for (const trips of [1, 3]) {
    test(`${os}, the app is left ${trips === 1 ? 'once' : 'three times'} with an alert that nobody answers: ${os === 'ios' ? `${trips + 1} alerts are up, one more for each return, and each has to be closed` : 'one alert is up, because Android takes the old one down'} (#359, points 6, 14 and 19)`, async (t) => {
      const warnAway = await phone(t, os);
      warnAway();
      for (let i = 1; i <= trips; i += 1) {
        trip();
        count(1 + i, 1 + i * kept, `return ${i}`);
      }
      while (showing().length > 0) {
        const { length } = showing();
        press(front(), CLOSE);
        count(1 + trips, length - 1, 'each Close takes one away, and nothing is asked for again');
      }
      over(1 + trips, 'all closed');
      trip();
      over(1 + trips, 'and the next return brings nothing');
    });
  }

  test(`${os}, a warning lands while the person is away: on return one alert stands for it and for the one from before (#359, points 4 and 6)`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    trip(warnAway);
    count(2, 1 + kept, 'back in the app');
    press(front(), CLOSE);
    count(2, kept, 'one answer ends both');
    showing().forEach((alert) => press(alert, CLOSE));
    over(2, 'and the older alert has nothing left to say');
  });

  test(`${os}, nothing is open: no return brings an alert (#359, point 19)`, async (t) => {
    const warnAway = await phone(t, os);
    trip();
    over(0, 'no warning yet');
    warnAway();
    press(front(), CLOSE);
    trip();
    over(1, 'the only one is answered');
  });

  test(`${os}, Call 911 on an older alert isn't held by the time of a newer one, and it answers what the older one stood for (#359, points 5 and 8)`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    const [older] = showing();
    turnApp('background');
    warnAway();
    setKeyboard(CURSOR);
    const heard = lift(older, CALL);
    turnApp('active');
    count(2, 1, 'the newer one shows the second warning for the first time over a keyboard');
    heard();
    assert.deepEqual(opened, [NUMBER], 'the press on the older one calls at once');
    setKeyboard();
    trip();
    assert.equal(front().title, LATER, 'after the call only the second warning is still open');
  });

  test(`${os}, a late Close on the older alert leaves the newer one up, and that one ends both warnings once its time is over (#359, point 8)`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    const [older] = showing();
    turnApp('background');
    warnAway();
    setKeyboard(CURSOR);
    const heard = lift(older, CLOSE);
    turnApp('active');
    heard();
    count(2, 1, 'nothing is asked for again');
    press(front(), CLOSE);
    count(3, 1, 'Close is held on the newer one');
    assert.equal(front().title, FIRST, 'and the late Close was no answer: both warnings are still open');
    pass(HOLD);
    press(front(), CLOSE);
    over(3, 'one Close ends both');
    assert.deepEqual(opened, []);
  });

  test(`${os}, an alert that is asked for again after a held Close takes the running time over: Call 911 on it is held once, and Close counts when the first time is over (#359, point 8)`, async (t) => {
    const warnAway = await phone(t, os, TYPING);
    warnAway();
    pass(1000);
    press(front(), CLOSE);
    count(2, 1, 'Close was held');
    press(front(), CALL);
    count(3, 1, 'so is the first Call 911');
    assert.deepEqual(opened, []);
    pass(HOLD - 1001);
    press(front(), CLOSE);
    count(4, 1, '2,099 ms after the first alert was asked for');
    pass(1);
    press(front(), CLOSE);
    over(4, '2,100 ms after it');
  });

  test(`${os}, an alert that comes back on return takes the running time over and doesn't start it anew (#359, points 8 and 10)`, async (t) => {
    const warnAway = await phone(t, os, TYPING);
    warnAway();
    pass(500);
    turnApp('background');
    turnApp('active');
    pass(HOLD - 501);
    press(front(), CLOSE);
    count(3, 1 + kept, '2,099 ms after the first alert was asked for');
    pass(1);
    press(front(), CLOSE);
    count(3, kept, '2,100 ms after it');
  });

  test(`${os}, a warning lands just as the app is being left, and Call 911 comes 2.1 seconds after its alert was first asked for, though only a second after anybody could see it: the time counts from the asking, so that warning is answered, and the next alert has the words for a later one (#359, points 8, 11 and 16)`, async (t) => {
    const warnAway = await phone(t, os, TYPING);
    pausePhone();
    warnAway();
    turnApp('background');
    pass(1000);
    turnApp('active');
    warnAway();
    pass(HOLD - 1000);
    press(front(), CALL);
    assert.deepEqual(opened, [NUMBER]);
    setKeyboard();
    trip();
    count(3, 1, 'back from the call');
    assert.equal(front().title, LATER);
  });

  for (const button of [CLOSE, CALL]) {
    test(`${os}, accepted: an alert that nobody has seen isn't held for typing when it comes up on return more than 2.1 seconds later, so a key can press ${button} (#359, point 8)`, async (t) => {
      const warnAway = await phone(t, os, TYPING);
      pausePhone();
      warnAway();
      trip(() => setKeyboard(CURSOR));
      count(2, 1, 'back in the app, with the cursor still in the field');
      press(front(), button);
      count(2, 0, 'it counts at once');
      assert.deepEqual(opened, button === CALL ? [NUMBER] : []);
    });
  }

  test(`${os}, accepted: two alerts are up while somebody types: Close on the front one is held, and Call 911 on the older one calls at once (#359, point 8)`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    const [older] = showing();
    tellApp('background');
    warnAway();
    setKeyboard(TYPING);
    tellApp('active');
    count(2, 2, 'back in the app');
    press(front(), CLOSE);
    count(3, 2, 'Close was held, and the front one comes again');
    press(older, CALL);
    assert.deepEqual(opened, [NUMBER], 'held here, somebody who comes back to press Call 911 on an alert they know would be held back');
  });

  test(`${os}, accepted: two alerts are up, and a double tap on Call 911 asks for the call twice (#359)`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    tellApp('background');
    tellApp('active');
    count(2, 2, 'two alerts for one warning');
    press(front(), CALL);
    press(front(), CALL);
    assert.deepEqual(opened, [NUMBER, NUMBER], 'holding the second one could stop somebody who wants to call');
    trip();
    over(2, 'and nothing comes after it');
  });

  for (const button of [CLOSE, CALL]) {
    test(`${os}, two alerts are up and the front one has been answered: ${button} on the older one changes nothing about the warnings${button === CALL ? ' and still calls' : ''} (#359, points 5 and 7)`, async (t) => {
      const warnAway = await phone(t, os);
      warnAway();
      tellApp('background');
      tellApp('active');
      const [older, newer] = showing();
      press(newer, CLOSE);
      warnAway();
      count(3, 2, 'a later warning gets its own alert');
      press(older, button);
      assert.deepEqual(opened, button === CALL ? [NUMBER] : []);
      trip();
      assert.equal(front().title, LATER, 'the later warning is still open');
      pass(HOLD);
      press(front(), CLOSE);
      trip();
      assert.deepEqual([alerts.length, watching()], [4, 0], 'and one answer ends it');
    });

    for (const [when, before] of [['before', true], ['after', false]]) {
      test(`${os}, ${button} is pressed while the app is being left, and the app hears of the press ${when} it hears "background": the press counts, and nothing comes up on return (#359)`, async (t) => {
        const warnAway = await phone(t, os);
        warnAway();
        const heard = lift(front(), button);
        if (before) {
          heard();
        }
        turnApp('background');
        if (!before) {
          heard();
        }
        pass(60000);
        turnApp('active');
        pass(WAIT);
        over(1, 'back in the app');
        assert.deepEqual(opened, button === CALL ? [NUMBER] : []);
      });
    }
  }

  for (const [behind, waiting] of [['', 0], [', with a second warning waiting behind the alert', 1]]) {
    test(`${os}, asking for the call throws at once${behind}: that is a call that couldn't start, not an error, so one alert for everything open comes at once, Close held (#359, point 14)`, async (t) => {
      const warnAway = await phone(t, os);
      for (let i = 0; i <= waiting; i += 1) {
        warnAway();
      }
      dialWith(() => {
        throw new Error('No phone module');
      });
      assert.doesNotThrow(() => press(front(), CALL));
      await settle();
      count(2, 1, 'the call has failed');
      assert.equal(front().title, FIRST);
      press(front(), CLOSE);
      count(3, 1, 'Close is held');
      pass(HOLD);
      press(front(), CLOSE);
      over(3, 'one answer for everything that was open');
      warnAway();
      count(4, 1, "and a later warning isn't silent");
      assert.deepEqual(opened, [NUMBER]);
    });
  }

  test(`${os}, asking for the call throws at once: Call 911 on the alert that follows calls at once (#359, point 14)`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    dialWith(() => {
      throw new Error('No phone module');
    });
    press(front(), CALL);
    await settle();
    dialWith(async () => true);
    press(front(), CALL);
    assert.deepEqual([opened, showing().length], [[NUMBER, NUMBER], 0]);
  });

  test(`${os}, a call fails while another alert for its warning is up, and Close has answered that one: the alert that follows stands for the later warning alone and has the words for it (#359, #379, points 16 and 17)`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    let fails = null;
    dialWith(() => new Promise((_, reject) => {
      fails = () => reject(new Error('Unable to open URL: tel:911'));
    }));
    const called = lift(front(), CALL);
    turnApp('background');
    turnApp('active');
    warnAway();
    const closed = lift(front(), CLOSE);
    called();
    fails();
    await settle();
    count(2, 0, 'the finger has closed the alert that was up, and the app has not heard of it yet');
    closed();
    count(3, 1, 'the later warning');
    assert.deepEqual(alerts.map(({ title }) => title), [FIRST, FIRST, LATER]);
  });

  test(`${os}, a call fails while a later warning waits: the alert after it stands for both, brings the first one back and keeps the words from before (#359, #379, points 14 and 17)`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    press(front(), CLOSE);
    warnAway();
    assert.equal(front().title, LATER);
    pass(HOLD);
    dialWith(cannotCall);
    const called = lift(front(), CALL);
    warnAway();
    called();
    await settle();
    assert.deepEqual(alerts.map(({ title }) => title), [FIRST, LATER, FIRST], 'also if both are later ones');
    pass(HOLD);
    press(front(), CLOSE);
    over(3, 'one answer for both');
  });

  for (const [name, before, held] of [
    ['the alert for a later warning is up again after a trip: the first warning waits behind it and comes after its answer', true, true],
    ['an alert is still up whose warning a late Close has answered: the first warning does not wait for it', false, false],
  ]) {
    test(`${os}, a call says after more than ten seconds that it couldn't start, and ${name} (#359, points 5 and 14)`, async (t) => {
      const warnAway = await phone(t, os);
      warnAway();
      let fails = null;
      dialWith(() => new Promise((_, reject) => {
        fails = () => reject(new Error('Unable to open URL: tel:911'));
      }));
      press(front(), CALL);
      pass(WAIT - 1);
      if (before) {
        warnAway();
      }
      pass(1);
      if (!before) {
        warnAway();
      }
      count(2, 1, 'the later warning, ten seconds after the call');
      pass(500);
      const heard = lift(front(), CLOSE);
      turnApp('background');
      pass(1000);
      turnApp('active');
      await settle();
      heard();
      count(3, 1, held ? 'a second and a half after it came up, Close is held' : 'Close counted, and the app had asked again before it heard of it');
      fails();
      await settle();
      if (held) {
        count(3, 1, 'the first warning waits');
        pass(HOLD);
        press(front(), CLOSE);
        count(4, 1, 'and comes after the answer');
      } else {
        count(4, 1 + kept, 'the first warning comes at once');
      }
      assert.equal(front().title, FIRST);
      pass(HOLD);
      press(front(), CLOSE);
      showing().forEach((alert) => press(alert, CLOSE));
      over(4, 'nothing is left');
    });
  }

  test(`${os}, somebody types, and Call 911 has been held once: a late Close on an older alert is no answer, so Call 911 on the alert that is up on return isn't held a second time, although it shows a new warning (#359, points 8 and 12)`, async (t) => {
    const warnAway = await phone(t, os, TYPING);
    warnAway();
    pass(500);
    press(front(), CALL);
    count(2, 1, 'the first Call 911 was held');
    warnAway();
    pass(1500);
    const heard = lift(front(), CLOSE);
    turnApp('background');
    pass(1000);
    turnApp('active');
    count(3, 1, 'one alert for both, the second one new on it');
    heard();
    count(3, 1, 'the late Close leaves the newer alert up');
    pass(500);
    press(front(), CALL);
    assert.deepEqual(opened, [NUMBER]);
  });

  test(`${os}, a call says late that it couldn't start, when nobody watches the app any more: its alert is asked for before the app starts to listen again (#359)`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    let fails = null;
    dialWith(() => new Promise((_, reject) => {
      fails = () => reject(new Error('Unable to open URL: tel:911'));
    }));
    press(front(), CALL);
    pass(WAIT);
    over(1, 'ten seconds later nothing is open');
    fails();
    await settle();
    count(2, 1, 'the call has failed');
    assert.deepEqual([alerts[1].watched, watching()], [0, 1], 'first the alert, then the listening');
    trip();
    assert.ok(showing().length > 0, 'and it does listen');
  });

  test(`${os}, a call says late that it couldn't start, when nobody watches the app any more, and asking for its alert fails: the app listens all the same, so the alert comes up on return (#359)`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    let fails = null;
    dialWith(() => new Promise((_, reject) => {
      fails = () => reject(new Error('Unable to open URL: tel:911'));
    }));
    press(front(), CALL);
    pass(WAIT);
    over(1, 'ten seconds later nothing is open');
    breakAlert();
    const errors = unheard(t);
    fails();
    await settle();
    assert.deepEqual(errors, ['Alert is broken'], 'the error is heard outside');
    breakAlert(false);
    count(1, 0, 'the call has failed, and there is no alert');
    assert.equal(watching(), 1, 'the app listens');
    trip();
    count(2, 1, 'back in the app');
    assert.equal(front().title, FIRST);
    press(front(), CALL);
    assert.deepEqual(opened, [NUMBER, NUMBER], 'and Call 911 on it calls');
  });

  test(`${os}, a warning lands: its alert is asked for before the app starts to listen, so it comes up although listening fails (#359)`, async (t) => {
    const warnAway = await phone(t, os);
    breakAppState('listening');
    assert.throws(() => warnAway(), /AppState is broken/);
    breakAppState(false);
    count(1, 1, 'the alert is up');
    assert.equal(alerts[0].watched, 0);
    warnAway();
    assert.equal(watching(), 1, 'the next warning starts the listening');
    press(front(), CLOSE);
    count(2, 1, 'and gets its alert after the answer');
  });

  test(`${os}, a warning lands and asking for its alert fails: the app listens all the same, so the alert comes up on return (#359)`, async (t) => {
    const warnAway = await phone(t, os);
    breakAlert();
    assert.throws(() => warnAway(), /Alert is broken/);
    breakAlert(false);
    count(0, 0, 'no alert');
    assert.equal(watching(), 1, 'the app listens');
    trip();
    count(1, 1, 'back in the app');
    press(front(), CLOSE);
    over(1, 'one answer');
  });

  test(`${os}, the alert after a failed call is up when the person leaves: it comes up again on return, with the time for Close running on (#359, points 9, 10 and 19)`, async (t) => {
    const warnAway = await phone(t, os);
    warnAway();
    dialWith(cannotCall);
    press(front(), CALL);
    await settle();
    count(2, 1, 'the call has failed');
    turnApp('background');
    pass(1000);
    turnApp('active');
    count(3, 1 + kept, 'back in the app');
    press(front(), CLOSE);
    count(4, 1 + kept, 'a second after it was asked for, Close is held');
    pass(HOLD - 1000);
    press(front(), CLOSE);
    count(4, kept, 'and 2.1 seconds after it, it counts');
  });
}

test('iPhone, the front alert has been answered and nobody watches the app any more: Call 911 on the older one calls, although listening fails right after it, and no error leaves the press (#359, point 7; #383)', async (t) => {
  const warnAway = await phone(t, 'ios');
  warnAway();
  trip();
  count(2, 2, 'one more after the return');
  press(front(), CLOSE);
  count(2, 1, 'the older one is still up');
  assert.equal(watching(), 0, 'nothing is open, so nobody watches');
  breakAppState('listening');
  assert.doesNotThrow(() => press(front(), CALL));
  breakAppState(false);
  assert.deepEqual(opened, [NUMBER], 'the call had gone out before that');
});

test('iPhone, "inactive" alone is no return: the alert that is up stays the only one, before the first trip and after it (#359, points 14 and 19)', async (t) => {
  const warnAway = await phone(t, 'ios');
  const glance = () => {
    turnApp('inactive');
    pass(3000);
    turnApp('active');
  };
  warnAway();
  glance();
  count(1, 1, 'before the first trip');
  trip();
  count(2, 2, 'one more after the trip');
  glance();
  glance();
  count(2, 2, 'after the trip');
});

test('iPhone, a warning lands while the app is only inactive, after a trip with another alert up: it waits for the answer and brings no second alert by itself (#359, points 3 and 19)', async (t) => {
  const warnAway = await phone(t, 'ios');
  warnAway();
  trip();
  turnApp('inactive');
  warnAway();
  turnApp('active');
  count(2, 2, 'the new one waits');
  press(front(), CLOSE);
  count(3, 2, 'and comes after the answer');
  assert.equal(front().title, LATER);
});

test('iPhone, accepted: a warning lands in the moment somebody pulls down Notification Center: its alert lies behind it unseen, is there once it is gone, and Close on it counts at once (#359)', async (t) => {
  const warnAway = await phone(t, 'ios');
  warnAway();
  turnApp('inactive');
  pass(60000);
  turnApp('active');
  count(1, 1, 'Notification Center is gone');
  press(front(), CLOSE);
  over(1, 'closed');
});

test('iPhone, known: it never told the app that it went to the background, so a warning whose alert got no place stays lost, and later ones stay silent, until the next trip that it does tell the app about (#359)', async (t) => {
  const warnAway = await phone(t, 'ios');
  pausePhone();
  warnAway();
  turnApp('inactive');
  turnApp('active');
  count(1, 0, 'the app only heard "inactive" and "active"');
  warnAway();
  count(1, 0, 'a later warning stays silent');
  trip();
  count(2, 1, 'a trip that the app hears of brings one alert for both');
  press(front(), CLOSE);
  over(2, 'one answer');
});
