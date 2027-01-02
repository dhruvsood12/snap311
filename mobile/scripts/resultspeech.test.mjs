import assert from 'node:assert/strict';
import test from 'node:test';
import { appModule, stubModule } from './appModules.mjs';
import { liveApp } from './renderApp.mjs';
import { BACK } from './linkInBar.mjs';
import { CLASSIFIED, example, json, log, open, reports, type } from './resultScreen.mjs';

const lookups = [];
stubModule('../location', { ...(await appModule('location.ts')), geocodeAddress: (query) => new Promise((resolve) => lookups.push({ query, resolve })) });

const CHANGE = 'Change category';
const WRITE = 'Write my report';
const PICKER = 'What is this?';
const SIDEWALK_OPTION = 'Damaged sidewalk, Image model, 0.11';
const SAFE = { ...example('report.response.json'), title: 'Pothole', language: 'en' };
const KEPT = "Couldn't write the report. Your photo, category and choices are kept.";
const isPothole = (screen) => screen.text().includes('Pothole or street pavement damage 0.81');

test('Result opens on "Identifying…": it takes focus, so the first thing heard is what is happening (S7)', async (t) => {
  const screen = await open(t, { classify: () => new Promise(() => {}) });
  assert.deepEqual(log, [['focus', 'Identifying…']]);
  assert.ok(screen.has(BACK), 'and the title says which screen this is');
  await screen.pass(9000);
  assert.deepEqual(log, [['focus', 'Identifying…']], 'once');
});

test('a quick answer replaces the opening focus move, so focus lands once, on the category', async (t) => {
  await open(t);
  assert.deepEqual(log.filter(([kind]) => kind === 'focus'), [['focus', 'Pothole or street pavement damage']]);
});

test('a spot the app takes for San Francisco and the server does not: after "not yet" there is no Try again and no sf311.org, and the line sends people to their city or county (#242)', async (t) => {
  const NOT_HERE = "Fixline can't write reports for this spot yet. Copy the details and report the problem to your city or county.";
  const screen = await open(t, { check: () => json({}, 500) });
  screen.parts().find((part) => part.host && part.props.accessibilityRole === 'checkbox').props.onPress();
  await screen.pass(2000);
  await screen.press(WRITE);
  log.length = 0;
  await screen.answer(0, { error: 'report_unavailable', detail: 'the report writer is not yet available for this city' }, 503);
  await screen.pass(2000);
  assert.ok(screen.text().includes(NOT_HERE), screen.text());
  assert.deepEqual([screen.has('Try again'), screen.has(WRITE), screen.has('Open sf311.org')], [false, false, false]);
  assert.ok(screen.has('Copy details for the city') && screen.has('Retry check'));
  assert.doesNotMatch(screen.text(), /sf311|Try again/);
  assert.deepEqual(log, [['focus', NOT_HERE]], 'the line is read once, by focus');
  await screen.press('Change category');
  await screen.press(SIDEWALK_OPTION);
  await screen.press('Use this category');
  assert.ok(screen.has('Open sf311.org'), 'the refusal belongs to that one request');
});

for (const [name, fail, reason] of [
  ['a 429', (one) => one.answer({ error: 'rate_limited' }, 429), 'Too many reports right now. Try again later, or copy the details below.'],
  ['a 503', (one) => one.answer({ error: 'report_unavailable', detail: 'x' }, 503), "The report writer isn't available right now."],
  ['a dropped connection', (one) => one.fail(), 'Network request failed.'],
]) {
  test(`a report that fails with ${name} says why first (S8)`, async (t) => {
    const screen = await open(t);
    await screen.press(WRITE);
    log.length = 0;
    fail(reports[0]);
    await screen.pass(3000);
    assert.deepEqual(log, [['say', `${reason} ${KEPT}`]]);
    assert.ok(screen.has('Try again'));
  });
}

test('a report that fails while the category list is open says why once the list closes', async (t) => {
  const screen = await open(t);
  await screen.press(WRITE);
  await screen.press(CHANGE);
  log.length = 0;
  reports[0].answer({ error: 'rate_limited' }, 429);
  await screen.pass(3000);
  assert.deepEqual(log, []);
  await screen.press('Cancel');
  assert.deepEqual(log, [['focus', 'Pothole or street pavement damage'], ['say', `Too many reports right now. Try again later, or copy the details below. ${KEPT}`]]);
});

test('Back with the category list open closes the list and keeps the written report; Back again leaves (M7)', async (t) => {
  const screen = await open(t);
  await screen.press(WRITE);
  await screen.answer(0, SAFE);
  await screen.pass(3000);
  await screen.press(CHANGE);
  await screen.press(SIDEWALK_OPTION);
  log.length = 0;
  await screen.press(BACK);
  assert.ok(screen.up(), 'Result is still open');
  assert.ok(!screen.text().includes(PICKER) && screen.has('Copy report'), 'the report is still there');
  assert.ok(isPothole(screen), 'and the highlighted category was not taken');
  assert.deepEqual(log, [['focus', 'Pothole or street pavement damage']], 'as with Cancel');
  screen.tap(BACK);
  assert.equal(screen.up(), false);
});

test('Back while the list is open and a report has arrived behind it lands on the report and says it is ready, as Cancel does', async (t) => {
  const screen = await open(t);
  await screen.press(WRITE);
  await screen.press(CHANGE);
  await screen.answer(0, SAFE);
  log.length = 0;
  await screen.press(BACK);
  assert.deepEqual(log, [['focus', 'Pothole'], ['say', 'Your report is ready.']]);
});

test('when the model is not sure, the list is the screen: Back leaves until a category has been chosen, then closes the list', async (t) => {
  await t.test('nothing chosen', async (one) => {
    const screen = await open(one, { classify: () => json({ ...CLASSIFIED, abstain: true }) });
    assert.ok(screen.text().includes(PICKER) && !screen.has('Cancel'));
    screen.tap(BACK);
    assert.equal(screen.up(), false);
  });
  await t.test('one highlighted, none chosen: never a blank Result that cannot be left', async (one) => {
    const screen = await open(one, { classify: () => json({ ...CLASSIFIED, abstain: true }) });
    await screen.press(SIDEWALK_OPTION);
    screen.tap(BACK);
    assert.equal(screen.up(), false);
  });
  await t.test('one chosen', async (one) => {
    const screen = await open(one, { classify: () => json({ ...CLASSIFIED, abstain: true }) });
    await screen.press(SIDEWALK_OPTION);
    await screen.press('Use this category');
    await screen.press(CHANGE);
    await screen.press(BACK);
    assert.ok(screen.up() && screen.text().includes('Damaged sidewalk 0.11'));
  });
});

test('Back leaves at once while the photo is identified and after it fails', async (t) => {
  for (const classify of [() => new Promise(() => {}), () => json({}, 500)]) {
    await t.test(String(classify), async (one) => {
      const screen = await open(one, { classify });
      screen.tap(BACK);
      assert.equal(screen.up(), false);
    });
  }
});

test('an address lookup is said once, after two seconds, and a quick one is not (S10)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  log.length = 0;
  lookups.length = 0;
  const live = await liveApp('components/AddressEntry.tsx', 'AddressEntry', { initial: '', onResolved() {}, onUseText() {}, locationLinks: [] });
  t.after(() => live.unmount());
  const settle = async () => {
    for (let i = 0; i < 6; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  type('Street address', '3601 Lyon St');
  t.mock.timers.tick(700);
  assert.deepEqual(lookups.map((one) => one.query), ['3601 Lyon St']);
  t.mock.timers.tick(1999);
  assert.deepEqual(log, []);
  t.mock.timers.tick(1);
  assert.deepEqual(log, [['say', 'Looking up 3601 Lyon St.']]);
  t.mock.timers.tick(20000);
  assert.equal(log.length, 1, 'once');
  lookups[0].resolve([]);
  await settle();
  assert.equal(log.length, 2, 'then the result, as today');
  type('Street address', '3601 Lyon Stre');
  t.mock.timers.tick(700);
  log.length = 0;
  lookups[1].resolve([]);
  await settle();
  t.mock.timers.tick(20000);
  assert.ok(!log.some(([, line]) => line.startsWith('Looking up')), 'a quick answer stays quiet');
  type('Street address', '3601 Lyon Street');
  t.mock.timers.tick(1500);
  log.length = 0;
  type('Street address', '');
  t.mock.timers.tick(20000);
  assert.deepEqual(log, [], 'and a lookup dropped by more typing is never said');
});
