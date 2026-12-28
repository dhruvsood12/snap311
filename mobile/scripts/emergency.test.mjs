import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { appModule } from './appModules.mjs';
import { CARD_TOP, CHECKED, CLASSIFIED, alerts, asked, checkWith, dialFails, dialWith, example, hardware, json, log, open, opened, phoneIs, pressAlert, reports, turnApp } from './resultScreen.mjs';

const POTHOLE = CLASSIFIED.top_k[0];
const SIDEWALK = CLASSIFIED.top_k[1];
const WARNING = 'Possible emergency. This looks dangerous. Call 911.';
const TITLE = 'This looks dangerous. Call 911.';
const WIRE = 'A power line is down across the sidewalk.';
const SAFE = { ...example('report.response.json'), title: 'Pothole', language: 'en' };
const DANGER = { ...SAFE, title: 'Power line down', description: WIRE, emergency: true };
const POTHOLE_OPTION = 'Pothole or street pavement damage, Image model, 0.81';
const SIDEWALK_OPTION = 'Damaged sidewalk, Image model, 0.11';
const USE = 'Use this category';
const BACK = 'Back. Result, step\u00A02\u00A0of\u00A02';
const DANGER_LINK = 'In danger? Call 911';
const CHANGE = 'Change category';
const WRITE = 'Write my report';
const NO_REPORTS = 'No open reports of this kind within 75 m.';
const PICKER = 'What is this?';

const heard = () => log.filter(([kind]) => kind !== 'scroll');
const count = (kind, value) => log.filter(([a, b]) => a === kind && b === value).length;
const calls = (path) => asked.filter((one) => one === path).length;

function forget() {
  log.length = 0;
  opened.length = 0;
}

async function assertWarned(screen, why) {
  assert.ok(screen.up(), `${why}: Result is still open`);
  assert.ok(screen.text().includes(`Possible emergency ${TITLE} Call 911 ${WIRE}`), `${why}: the button comes straight after the title, before what Claude saw (#305)`);
  assert.ok(!screen.has(DANGER_LINK), `${why}: the card has its own button, so the quick line is not repeated`);
  assert.ok(!screen.text().includes(PICKER), `${why}: the category list is closed`);
  await screen.pass(3000);
  assert.deepEqual(heard(), [['focus', WARNING]], `${why}: the warning is the name of the title that takes focus, so it is said once, whole, with nothing before or after (#305)`);
  assert.ok(count('scroll', CARD_TOP) > 0, `${why}: the card is scrolled into view`);
  assert.ok(![WRITE, 'Try again', 'Copy report', 'Copy details for the city'].some((label) => screen.has(label)), `${why}: nothing to file under the card, as today`);
  await screen.press('Call 911');
  assert.deepEqual(opened, ['tel:911']);
  assert.deepEqual(alerts, [], `${why}: the card is the warning, so there is no alert as well (#317)`);
}

async function writing(t, more) {
  const screen = await open(t, more);
  await screen.press(WRITE);
  assert.deepEqual(reports.map((one) => one.label), [POTHOLE.label]);
  return screen;
}

async function choose(screen, option) {
  await screen.press(CHANGE);
  await screen.press(option);
  await screen.press(USE);
  assert.ok(!screen.text().includes(PICKER));
}

const isSidewalk = (screen) => screen.text().includes('Damaged sidewalk 0.11');
const isPothole = (screen) => screen.text().includes('Pothole or street pavement damage 0.81');

test('an emergency with the list closed and nothing changed shows, scrolls, speaks and takes focus', async (t) => {
  const screen = await writing(t);
  forget();
  await screen.answer(0, DANGER);
  await assertWarned(screen, 'list closed');
});

test('an emergency that arrives while the category list is open closes the list and shows the card (#304)', async (t) => {
  const screen = await writing(t);
  await screen.press(CHANGE);
  assert.ok(screen.text().includes(PICKER));
  forget();
  await screen.answer(0, DANGER);
  await assertWarned(screen, 'list open');
});

test('an emergency that arrives with another category only highlighted drops the highlight and keeps the category', async (t) => {
  const screen = await writing(t);
  await screen.press(CHANGE);
  await screen.press(SIDEWALK_OPTION);
  const checks = calls('/context');
  forget();
  await screen.answer(0, DANGER);
  await assertWarned(screen, 'another category highlighted');
  assert.ok(isPothole(screen), 'the category is still the pothole');
  assert.equal(calls('/context'), checks, 'and no new check was started for the highlight');
  await screen.press(CHANGE);
  await screen.press(USE);
  assert.ok(isPothole(screen), 'opening the list again starts from the pothole, not from the old highlight');
});

test('an emergency about the photo shows even after the category was changed, and the rest of the screen keeps the new category (#304)', async (t) => {
  const screen = await writing(t);
  await choose(screen, SIDEWALK_OPTION);
  assert.ok(isSidewalk(screen));
  forget();
  await screen.answer(0, DANGER);
  await assertWarned(screen, 'category changed');
  assert.ok(isSidewalk(screen), "the heading keeps the resident's category");
  await screen.press('Why this route');
  assert.ok(screen.names().includes('Cross-check: Not run, Claude checks only when it writes a report'), 'Claude never saw the new category and is not writing about it, so the table claims neither "Agree", "Changed" nor "Pending"');
});

test('in another city the route and its 311 category follow the category on screen, not the one the emergency was asked for', async (t) => {
  const la = { ...example('context.response.la.json'), request_type: null, report_writer_on: true };
  const screen = await writing(t, { where: { lat: 34.0537, lng: -118.2428 }, check: la });
  await choose(screen, SIDEWALK_OPTION);
  forget();
  await screen.answer(0, { ...DANGER, jurisdiction: la.jurisdiction, request_type: null, filing: la.filing });
  await assertWarned(screen, 'Los Angeles, category changed');
  assert.ok(screen.text().includes('MyLA311 lists this as \u201cReport a Sidewalk Problem\u201d.'));
  assert.ok(!screen.text().includes('Street Pavement Issues'));
});

const AT_LINE = {
  where: { lat: 37.7081109, lng: -122.4861036 },
  check: { ...CHECKED, jurisdiction: { id: 'sf', kind: 'adapter_city', name: 'San Francisco', county: 'San Francisco', near_boundary: true }, report_writer_on: true },
};
const LOST = "Couldn't find the city or county";
const AGAIN = 'Try again';

for (const [when, meanwhile, before] of [
  ['the second lookup had failed', async () => {}, true],
  ['the second lookup is still running and fails afterwards', async () => {}, false],
  ['Try again was tapped, and that lookup fails too', (screen) => screen.press(AGAIN), true],
]) {
  test(`at a point only the server puts in San Francisco, an emergency about the first category arrives after ${when}: the card stays, with no Try again beside it`, async (t) => {
    const { cityAt } = await appModule('place.ts');
    assert.equal(cityAt(AT_LINE.where.lat, AT_LINE.where.lng), null, 'the app itself cannot place the point');
    const screen = await writing(t, AT_LINE);
    const late = [];
    checkWith(() => (before && late.length === 0 ? (late.push(null), json({}, 500)) : new Promise((resolve) => late.push(resolve))));
    await choose(screen, SIDEWALK_OPTION);
    assert.equal(screen.has(AGAIN), before, 'with no report on screen, a failed lookup offers another try');
    await meanwhile(screen);
    forget();
    await screen.answer(0, DANGER);
    late.at(-1)?.(json({}, 500));
    await assertWarned(screen, when);
    assert.ok(isSidewalk(screen), "the heading keeps the resident's category");
    assert.ok(screen.text().includes('Routed to City or county not found '), 'the card says the place is not known');
    assert.ok(!screen.text().includes(LOST), 'and nothing asks for another try while the warning is up');
  });
}

test('at a point only the server puts in San Francisco, a tap on Try again that lands just behind the emergency does nothing', async (t) => {
  const screen = await writing(t, AT_LINE);
  checkWith(() => json({}, 500));
  await choose(screen, SIDEWALK_OPTION);
  const tap = screen.grab(AGAIN);
  const sent = asked.length;
  forget();
  await screen.answer(0, DANGER);
  tap();
  await screen.settle();
  await assertWarned(screen, AGAIN);
  assert.equal(asked.length, sent, 'and nothing new is sent');
});

const LA_ON = { ...example('context.response.la.json'), report_writer_on: true };
for (const [name, more] of [
  ['San Francisco', {}],
  ['a point only the server puts in San Francisco', AT_LINE],
  ['Los Angeles, with reports on', { where: { lat: 34.0537, lng: -118.2428 }, check: LA_ON }],
  ['a point only the server puts in Los Angeles, with reports on', { where: { lat: 34.0195, lng: -118.4912 }, check: LA_ON }],
]) {
  test(`${name}: with the 911 card up, no button takes it away but Change category and Back, whatever the lookup did`, async (t) => {
    for (const [lookup, answer] of [['answered', () => json(more.check ?? CHECKED)], ['failed', () => json({}, 500)], ['is still running', () => new Promise(() => {})]]) {
      await t.test(`the lookup ${lookup}`, async (one) => {
        const screen = await writing(one, more);
        checkWith(answer);
        await choose(screen, SIDEWALK_OPTION);
        await screen.answer(0, DANGER);
        await screen.pass(3000);
        const buttons = screen.buttons();
        assert.deepEqual([...buttons].sort(), [BACK, 'Call 911', CHANGE, 'Why this route'], 'every button on the page, so none is left out below');
        for (const button of buttons.filter((label) => label !== CHANGE && label !== BACK)) {
          await screen.press(button);
          assert.ok(screen.text().includes(TITLE), `${button} took the 911 card away`);
        }
        assert.ok(!screen.buttons().some((label) => /again|Retry|Write|Use this/i.test(label)), String(screen.buttons()));
      });
    }
  });
}

test('source guard: both failed-lookup cards wait while a report is there or being written, and no other button looks again', () => {
  const code = readFileSync(new URL('../src/app/result.tsx', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.ok(code.includes("{!placed && contextState === 'error' && !report && reportState !== 'loading' ? ("), 'the card for a place that was not found');
  assert.ok(code.includes("{location && placed && (contextState === 'error' || contextState === 'skipped') && !report && reportState !== 'loading' ? ("), 'the card for a check that failed');
  assert.equal(code.split('onPress: retryCheck').length - 1, 2, 'one button on each card');
  assert.equal(code.split('retryCheck').length - 1, 3, 'the function and those two buttons, nothing else');
});

test('an emergency for the category on screen still says what Claude made of it', async (t) => {
  const screen = await writing(t);
  await screen.answer(0, DANGER);
  await screen.pass(3000);
  await screen.press('Why this route');
  assert.ok(screen.names().includes('Cross-check: Agree, Claude: pothole or street pavement damage'));
});

test('an emergency shows even after the check was retried, and the check landing behind it takes no focus and says nothing', async (t) => {
  const screen = await writing(t);
  checkWith(() => json({}, 500));
  await choose(screen, SIDEWALK_OPTION);
  const late = [];
  checkWith(() => new Promise((resolve) => late.push(resolve)));
  await screen.press('Retry check');
  assert.equal(late.length, 1);
  forget();
  await screen.answer(0, DANGER);
  late[0](json(CHECKED));
  await assertWarned(screen, 'check retried');
});

test('a first check that settles while the 911 card is up changes the row but is not spoken over the warning', async (t) => {
  const screen = await writing(t);
  const late = [];
  checkWith(() => new Promise((resolve) => late.push(resolve)));
  await choose(screen, SIDEWALK_OPTION);
  forget();
  await screen.answer(0, DANGER);
  await screen.pass(500);
  late[0](json(CHECKED));
  await assertWarned(screen, 'first check of a new category');
  assert.ok(screen.names().some((name) => name.startsWith('0 open reports within 75 m.')), 'the row itself is up to date');
});

test('a normal answer for an old category is still dropped: nothing shown, nothing said', async (t) => {
  const screen = await writing(t);
  await choose(screen, SIDEWALK_OPTION);
  forget();
  await screen.answer(0, SAFE);
  await screen.pass(3000);
  assert.deepEqual(log, []);
  assert.ok(screen.has(WRITE) && !screen.has('Copy report'));
});

test('a normal answer that arrives while the list is open still waits for the list to close', async (t) => {
  const screen = await writing(t);
  await screen.press(CHANGE);
  forget();
  await screen.answer(0, SAFE);
  await screen.pass(3000);
  assert.deepEqual(log, []);
  assert.ok(screen.text().includes(PICKER));
  await screen.press('Cancel');
  assert.deepEqual(log, [['focus', 'Pothole'], ['say', 'Your report is ready.']]);
});

for (const [name, land] of [
  ['a normal answer', (one) => one.answer({ ...SAFE, category: SIDEWALK.label })],
  ['a failure', (one) => one.fail()],
]) {
  test(`two answers, the emergency first: ${name} for the newer request cannot take the card away or speak over it`, async (t) => {
    const screen = await writing(t);
    await choose(screen, SIDEWALK_OPTION);
    await screen.press(WRITE);
    assert.deepEqual(reports.map((one) => one.label), [POTHOLE.label, SIDEWALK.label]);
    forget();
    await screen.answer(0, DANGER);
    land(reports[1]);
    await screen.settle();
    await assertWarned(screen, name);
    assert.ok(!screen.text().includes("Couldn't write the report"));
  });

  test(`two answers, ${name} first: the late emergency takes its place`, async (t) => {
    const screen = await writing(t);
    await choose(screen, SIDEWALK_OPTION);
    await screen.press(WRITE);
    land(reports[1]);
    await screen.pass(3000);
    assert.ok(screen.has(name === 'a failure' ? 'Try again' : 'Copy report'));
    forget();
    await screen.answer(0, DANGER);
    await assertWarned(screen, name);
    assert.ok(!screen.text().includes("Couldn't write the report"));
  });
}

const NOT_YET = { error: 'report_unavailable', detail: 'the report writer is not yet available for this city' };
const LA = { where: { lat: 34.0537, lng: -118.2428 }, check: { ...example('context.response.la.json'), request_type: null, report_writer_on: true } };

for (const [name, more, fail] of [
  ['a failure', undefined, (one) => one.fail()],
  ['a "not yet"', LA, (one) => one.answer(NOT_YET, 503)],
]) {
  test(`${name} that is on screen, with React still to run its effects, says nothing and takes no focus once the emergency lands in that gap`, async (t) => {
    const screen = await writing(t, more);
    await choose(screen, SIDEWALK_OPTION);
    await screen.press(WRITE);
    forget();
    screen.holdEffects();
    fail(reports[1]);
    await screen.settle();
    assert.ok(screen.text().includes("Couldn't write the report"), 'the failure is drawn');
    assert.deepEqual(log, [], 'and has not spoken yet');
    screen.holdFrames();
    await screen.answer(0, DANGER);
    screen.release();
    await assertWarned(screen, name);
  });

  test(`${name} in the same gap, with no emergency, is still announced`, async (t) => {
    const screen = await writing(t, more);
    forget();
    screen.holdEffects();
    fail(reports[0]);
    await screen.settle();
    screen.holdFrames();
    screen.release();
    await screen.pass(3000);
    assert.equal(heard().length, 1, JSON.stringify(heard()));
  });
}

test('a warning that arrived while the app was away is given again when the app is opened, once, and never again for switching apps', async (t) => {
  for (const state of ['background', 'inactive']) {
    await t.test(state, async (one) => {
      const screen = await writing(one);
      turnApp(state);
      await screen.answer(0, DANGER);
      await screen.pass(60000);
      forget();
      turnApp('active');
      await screen.pass(3000);
      assert.deepEqual(heard(), [['focus', WARNING]], 'heard when the app is opened');
      forget();
      for (const next of ['inactive', 'active', 'background', 'active']) {
        turnApp(next);
        await screen.pass(3000);
      }
      assert.deepEqual(heard(), [], 'and not each time after that');
    });
  }
});

test('a warning that arrived while the app was away is not spoken if its card is gone when the app is opened', async (t) => {
  await t.test('Result closed meanwhile: the phone reads its own alert, and the app adds no speech', async (one) => {
    const screen = await writing(one);
    turnApp('background');
    await screen.answer(0, DANGER);
    screen.swipeBack();
    forget();
    turnApp('active');
    await screen.pass(3000);
    assert.deepEqual(heard(), []);
    assert.equal(alerts.length, 1);
    await pressAlert('Close');
  });
  await t.test('heard, then cleared by another category', async (one) => {
    const screen = await writing(one);
    turnApp('background');
    await screen.answer(0, DANGER);
    turnApp('active');
    await screen.pass(3000);
    await choose(screen, SIDEWALK_OPTION);
    turnApp('background');
    forget();
    turnApp('active');
    await screen.pass(3000);
    assert.deepEqual([heard(), alerts], [[], []]);
  });
});

test('a warning that arrived in the open app is not repeated by switching apps, even within the first second', async (t) => {
  const screen = await writing(t);
  forget();
  await screen.answer(0, DANGER);
  await screen.pass(300);
  assert.deepEqual(heard(), [['focus', WARNING]]);
  forget();
  for (const next of ['background', 'active', 'inactive', 'active']) {
    turnApp(next);
    await screen.pass(3000);
  }
  assert.deepEqual(heard(), []);
});

async function switchApps(screen) {
  forget();
  for (const next of ['inactive', 'active', 'background', 'active']) {
    turnApp(next);
    await screen.pass(3000);
  }
  assert.deepEqual(heard(), [], 'and never again for switching apps');
}

for (const [os, state] of [['ios', 'inactive'], ['ios', 'background'], ['android', 'background']]) {
  for (const ms of [0, 100, 200]) {
    test(`${os}, ${state} ${ms} ms after the card, before its focus move: the warning is given when the app is back, once (#305)`, async (t) => {
      t.after(() => turnApp('active'));
      const screen = await writing(t);
      phoneIs(os);
      forget();
      await screen.answer(0, DANGER);
      await screen.pass(ms);
      assert.deepEqual(heard(), [], 'not given yet');
      turnApp(state);
      await screen.pass(5000);
      forget();
      turnApp('active');
      await screen.pass(3000);
      assert.deepEqual(heard(), [['focus', WARNING]]);
      assert.ok(screen.text().includes(TITLE));
      await switchApps(screen);
      assert.deepEqual(alerts, []);
    });
  }

  for (const ms of [250, 300, 950]) {
    test(`${os}, ${state} ${ms} ms after the card, once its focus move is made: the warning is said once and not repeated (#305)`, async (t) => {
      t.after(() => turnApp('active'));
      const screen = await writing(t);
      phoneIs(os);
      forget();
      await screen.answer(0, DANGER);
      await screen.pass(ms);
      assert.deepEqual(heard(), [['focus', WARNING]], 'given in the open app');
      forget();
      turnApp(state);
      await screen.pass(5000);
      turnApp('active');
      await screen.pass(3000);
      assert.deepEqual(heard(), []);
      await switchApps(screen);
      assert.deepEqual(alerts, []);
    });
  }
}

test('an iPhone goes inactive, then to the background; a focus move made in between does not count as given (#305)', async (t) => {
  t.after(() => turnApp('active'));
  const screen = await writing(t);
  await screen.answer(0, DANGER);
  await screen.pass(100);
  turnApp('inactive');
  await screen.pass(300);
  turnApp('background');
  await screen.pass(5000);
  forget();
  turnApp('active');
  await screen.pass(3000);
  assert.deepEqual(heard(), [['focus', WARNING]]);
  await switchApps(screen);
});

test('an app put away twice before the focus move, once after the card and once after coming back, still gives the warning once (#305)', async (t) => {
  t.after(() => turnApp('active'));
  const screen = await writing(t);
  await screen.answer(0, DANGER);
  await screen.pass(100);
  turnApp('inactive');
  await screen.pass(5000);
  forget();
  turnApp('active');
  await screen.pass(200);
  assert.deepEqual(heard(), [], 'the second focus move is not made yet either');
  turnApp('background');
  await screen.pass(5000);
  forget();
  turnApp('active');
  await screen.pass(3000);
  assert.deepEqual(heard(), [['focus', WARNING]]);
  await switchApps(screen);
});

test('a normal report that took focus earlier does not count for the warning that follows it (#305)', async (t) => {
  t.after(() => turnApp('active'));
  const screen = await writing(t);
  await screen.answer(0, SAFE);
  await screen.pass(3000);
  assert.ok(count('focus', 'Pothole') > 0, 'the report took focus');
  await choose(screen, SIDEWALK_OPTION);
  await screen.press(WRITE);
  await screen.answer(1, DANGER);
  await screen.pass(100);
  turnApp('inactive');
  await screen.pass(5000);
  forget();
  turnApp('active');
  await screen.pass(3000);
  assert.deepEqual(heard(), [['focus', WARNING]]);
});

test('on a phone that cannot place a call, Call 911 on the card does nothing more: no error, no alert, and the card stays', async (t) => {
  t.after(() => dialWith(async () => true));
  const screen = await writing(t);
  await screen.answer(0, DANGER);
  await screen.pass(3000);
  const calls = dialFails();
  await screen.press('Call 911');
  assert.deepEqual(calls, { made: 1, caught: 1 });
  assert.ok(screen.text().includes(TITLE) && screen.has('Call 911'));
  assert.deepEqual(alerts, []);
});

test('a warning card as tall as the report it replaces, drawn in one update as React does, is still scrolled into view', async (t) => {
  const screen = await writing(t);
  await choose(screen, SIDEWALK_OPTION);
  await screen.press(WRITE);
  await screen.answer(1, { ...SAFE, category: SIDEWALK.label });
  await screen.pass(3000);
  assert.ok(screen.has('Copy report'));
  forget();
  screen.holdFrames();
  await screen.answer(0, DANGER);
  screen.release();
  await assertWarned(screen, 'one update');
});

test('two emergencies: the second says nothing while the first card is up, and is shown if the list was opened over the first', async (t) => {
  await t.test('card up', async (one) => {
    const screen = await writing(one);
    await choose(screen, SIDEWALK_OPTION);
    await screen.press(WRITE);
    await screen.answer(0, DANGER);
    await screen.pass(3000);
    forget();
    await screen.answer(1, { ...DANGER, description: 'A wire is sparking.' });
    await screen.pass(3000);
    assert.deepEqual(log, [], 'one warning, said once');
    assert.ok(screen.text().includes(WIRE));
  });
  await t.test('list open', async (one) => {
    const screen = await writing(one);
    await choose(screen, SIDEWALK_OPTION);
    await screen.press(WRITE);
    await screen.answer(0, DANGER);
    await screen.pass(3000);
    await screen.press(CHANGE);
    forget();
    await screen.answer(1, DANGER);
    await assertWarned(screen, 'second emergency, list open');
  });
});

test("an emergency about a photo that was replaced or left is never drawn or said on the next screen; the phone's own alert carries it (#317)", async (t) => {
  await t.test('replaced', async (one) => {
    const screen = await writing(one);
    await screen.replacePhoto('two');
    forget();
    await screen.answer(0, DANGER);
    await screen.pass(3000);
    assert.deepEqual(log, []);
    assert.ok(!screen.text().includes(TITLE), "the new photo does not wear the old one's warning");
    assert.ok(screen.has(WRITE));
    assert.equal(alerts.length, 1);
    await pressAlert('Close');
  });
  await t.test('left with Back', async (one) => {
    const screen = await writing(one);
    screen.tap(BACK);
    assert.equal(screen.up(), false);
    forget();
    await screen.answer(0, DANGER);
    await screen.pass(3000);
    assert.deepEqual(log, [], 'nothing is said over the Report screen');
    assert.equal(alerts.length, 1);
    await pressAlert('Close');
  });
});

for (const [name, prepare, label] of [
  ['Use this category, another one highlighted', async (screen) => {
    await screen.press(CHANGE);
    await screen.press(SIDEWALK_OPTION);
  }, USE],
  ['Use this category, nothing new highlighted', (screen) => screen.press(CHANGE), USE],
  ['Cancel', (screen) => screen.press(CHANGE), 'Cancel'],
  ['Something else', (screen) => screen.press(CHANGE), 'Something else, See all 17 categories'],
  ['Change', async () => {}, CHANGE],
  ['Back, list open', (screen) => screen.press(CHANGE), BACK],
  ['Back, list closed', async () => {}, BACK],
  ['Retry check', async (screen) => {
    checkWith(() => json({}, 500));
    await choose(screen, SIDEWALK_OPTION);
    checkWith(() => json(CHECKED));
  }, 'Retry check'],
  ['Write my report', (screen) => choose(screen, SIDEWALK_OPTION), WRITE],
]) {
  test(`the same moment, just behind the emergency: a tap on ${name} does nothing, so the card stays and is heard`, async (t) => {
    const screen = await writing(t);
    await prepare(screen);
    const tap = screen.grab(label);
    const sent = asked.length;
    forget();
    await screen.answer(0, DANGER);
    tap();
    await screen.settle();
    await assertWarned(screen, name);
    assert.equal(asked.length, sent, 'and nothing new is sent');
  });
}

test('the 911 card is two stops before the description: the whole warning as a heading, then the button', async (t) => {
  const screen = await writing(t);
  await screen.answer(0, DANGER);
  await screen.pass(3000);
  const html = screen.html();
  const kicker = html.slice(html.lastIndexOf('<div', html.indexOf('Possible emergency</span>')), html.indexOf('Possible emergency</span>'));
  assert.match(kicker, /data-hidden="true"/, 'the kicker is part of the title\'s name, so it is not a stop of its own');
  assert.match(html, new RegExp(`<span data-label="${WARNING}" data-role="header">${TITLE}</span>`));
  const order = [`data-label="${WARNING}"`, 'data-label="Call 911"', WIRE].map((part) => html.indexOf(part));
  assert.ok(order.every((at) => at > 0) && order[0] < order[1] && order[1] < order[2], String(order));
});

test('the same moment, just ahead of the emergency: Use this category keeps the new category and the card still shows', async (t) => {
  const screen = await writing(t);
  await screen.press(CHANGE);
  await screen.press(SIDEWALK_OPTION);
  forget();
  screen.tap(USE);
  reports[0].answer(DANGER);
  await screen.settle();
  assert.ok(isSidewalk(screen));
  await assertWarned(screen, 'use, then the emergency');
});

test('the card holds Back and Change for one second only, then both work', async (t) => {
  const screen = await writing(t);
  await screen.answer(0, DANGER);
  await screen.pass(900);
  screen.tap(CHANGE);
  screen.tap(BACK);
  assert.ok(screen.up() && !screen.text().includes(PICKER), 'held at 900 ms');
  assert.equal(hardware.length, 1);
  assert.equal(hardware[0](), true, 'Android Back is held too');
  await screen.pass(100);
  assert.equal(hardware[0](), false, 'Android Back leaves again after a second');
  screen.tap(CHANGE);
  assert.ok(screen.text().includes(PICKER));
  await screen.press('Cancel');
  screen.tap(BACK);
  assert.equal(screen.up(), false);
  assert.equal(hardware.length, 0, 'the Back listener goes with the screen');
});

test('Call 911 works from the first moment of the card, and nothing looks or is announced as disabled while other taps are held', async (t) => {
  const screen = await writing(t);
  forget();
  await screen.answer(0, DANGER);
  const now = screen.html();
  assert.doesNotMatch(now, /data-disabled/);
  screen.tap('Call 911');
  assert.deepEqual(opened, ['tel:911'], 'at once, with no time passed');
  await screen.pass(500);
  screen.tap('Call 911');
  assert.deepEqual(opened, ['tel:911', 'tel:911']);
  await screen.pass(3000);
  assert.equal(screen.html(), now, 'the screen is the same during the hold and after it');
});

test('Android Back is left alone for a normal report', async (t) => {
  const screen = await writing(t);
  await screen.answer(0, SAFE);
  await screen.pass(100);
  assert.equal(hardware.length, 0);
  screen.tap(BACK);
  assert.equal(screen.up(), false, 'and the Back button works at once');
});

test('speech still waiting behind a focus move when the emergency lands is dropped: nothing is said over the warning, and later speech is not stuck', async (t) => {
  const screen = await writing(t);
  await screen.press(CHANGE);
  await screen.press(SIDEWALK_OPTION);
  forget();
  screen.tap(USE);
  await screen.pass(300);
  assert.deepEqual(heard(), [['focus', 'Damaged sidewalk']], 'the check lines wait for the heading move');
  forget();
  await screen.answer(0, DANGER);
  await assertWarned(screen, 'speech waiting');
  forget();
  await choose(screen, POTHOLE_OPTION);
  assert.equal(count('say', NO_REPORTS), 1);
});

test('once the warning has been given: Cancel and the same category bring the card back and say it again, only another category clears it, and Claude can flag it again', async (t) => {
  const screen = await writing(t);
  await screen.answer(0, DANGER);
  await screen.pass(3000);
  for (const way of ['Cancel', USE]) {
    await screen.press(CHANGE);
    forget();
    screen.tap(way);
    await screen.settle();
    await assertWarned(screen, way);
  }
  await choose(screen, SIDEWALK_OPTION);
  assert.ok(!screen.text().includes(TITLE), 'a deliberate new category starts over');
  await screen.press(WRITE);
  assert.equal(calls('/report'), 2, 'and a report is asked for only when Write my report is pressed');
  forget();
  await screen.answer(1, DANGER);
  await assertWarned(screen, 'flagged again');
});

const RED_CARD_ON = `
  import { readFileSync } from 'node:fs';
  import { mock } from 'node:test';
  const os = process.argv[1];
  const { appModule, stubModule } = await import('./scripts/appModules.mjs');
  await import('./scripts/renderApp.mjs');
  const base = globalThis.__appStubs['react-native'];
  base.Platform.OS = os;
  base.Platform.select = (choices) => (os in choices ? choices[os] : choices.default);
  let texts = [];
  const words = (children) => [children].flat(4).filter((part) => typeof part === 'string' || typeof part === 'number').join('');
  stubModule('react-native', {
    ...base,
    Text: (props) => {
      const limits = Object.entries(props).filter(([name, value]) => value !== undefined && /numberOfLines|ellipsizeMode|adjustsFontSizeToFit|minimumFontScale|allowFontScaling|maxFontSizeMultiplier/.test(name));
      texts.push({ words: words(props.children), limits: Object.fromEntries(limits) });
      return base.Text(props);
    },
  });
  const { open } = await import('./scripts/resultScreen.mjs');
  const report = JSON.parse(readFileSync('../contracts/examples/report.response.json', 'utf8'));
  const screen = await open({ after() {}, mock }, { os });
  await screen.press('Write my report');
  texts = [];
  await screen.answer(0, { ...report, language: 'en', emergency: true });
  await screen.pass(1000);
  const { fonts } = await appModule('theme.ts');
  console.log(JSON.stringify({ loadedAs: fonts.mono, hasButton: screen.has('Call 911'), texts }));
  process.exit(0);
`;

for (const [os, font] of [['ios', 'Menlo'], ['android', 'monospace']]) {
  test(`the red 911 card, ${os}: neither line of its heading is cut off after a number of lines or made smaller, however large the text (#380)`, () => {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', RED_CARD_ON, os], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
    const card = JSON.parse(out.trim().split('\n').at(-1));
    assert.equal(card.loadedAs, font, 'the app was loaded on this phone');
    assert.ok(card.hasButton, 'the red card is up');
    for (const line of ['Possible emergency', TITLE]) {
      const drawn = card.texts.filter((one) => one.words === line);
      assert.ok(drawn.length > 0, `${line} is on the card`);
      for (const { limits } of drawn) {
        assert.deepEqual(limits, { maxFontSizeMultiplier: 2 }, line);
      }
    }
  });
}
