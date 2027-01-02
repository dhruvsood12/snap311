import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { appModule, stubModule } from './appModules.mjs';
import { LINK, assertLinkInBar } from './linkInBar.mjs';
import { liveApp, screen as phone, shownText } from './renderApp.mjs';
import { CHECKED, alerts, checkWith, dialFails, dialWith, example, json, open, opened, phoneIs, reports } from './resultScreen.mjs';

const fix = { lat: 37.7614, lng: -122.4313, address: '200 Main St', accuracy: 12, source: 'gps' };
let found = async () => fix;
stubModule('../../location', { ...(await appModule('location.ts')), photoLocation: async () => null, locateHere: () => found() });
stubModule('../../photo', { discardPhoto() {}, photoFinished: () => false, recordPicked() {}, releasePhoto() {}, sweepPhotoCache() {} });
stubModule('expo-image-picker', {
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  launchCameraAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///one.jpg', exif: null }] }),
  launchImageLibraryAsync: async () => ({ canceled: true }),
});

const CITIES = [
  ['San Francisco', { where: { lat: 37.7614, lng: -122.4313 } }],
  ['Los Angeles', { where: { lat: 34.0537, lng: -118.2428 }, check: { ...example('context.response.la.json'), report_writer_on: false } }],
  ['San Diego', { where: { lat: 32.7157, lng: -117.1611 }, check: { ...example('context.response.la.json'), jurisdiction: { id: 'sd', kind: 'adapter_city', name: 'San Diego', county: 'San Diego', near_boundary: false }, report_writer_on: false } }],
];
const settle = async () => {
  for (let i = 0; i < 12; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

const pressables = (html) => [...html.matchAll(/<div(?: data-label="([^"]*)")?(?: data-role="([^"]*)")?[^>]*data-minh="(\d+)"[^>]*>/g)].map((match) => ({ label: match[1], role: match[2], height: Number(match[3]), at: match.index }));

for (const [scale, header] of [[1, 'the usual header'], [2, 'the compact header']]) {
  test(`Report: the 911 link comes straight after the heading, with and without a photo, with no location and while an address is typed, in ${header} (#305)`, async (t) => {
    const saved = phone.fontScale;
    phone.fontScale = scale;
    t.after(() => {
      phone.fontScale = saved;
      found = async () => fix;
    });
    for (const [state, take, where, then] of [
      ['no photo', false],
      ['a photo', true, async () => fix],
      ['an address being typed', true, async () => fix, 'Change the location'],
      ['a photo and no location', true, async () => 'denied'],
    ]) {
      found = where ?? found;
      const live = await liveApp('app/(tabs)/index.tsx', 'default');
      if (take) {
        live.press('Take photo');
        await settle();
        assert.ok(live.idOf('Retake'), state);
      }
      if (then) {
        live.press(then);
        await settle();
        assert.ok(!live.idOf(then), state);
      }
      const html = live.html();
      const heading = html.indexOf('data-role="header">Report');
      assert.ok(heading > 0, `${state}: the heading`);
      const after = shownText(html.slice(html.lastIndexOf('<', heading)));
      assert.ok(after.startsWith(`Report ${LINK} `), `${state}: ${after.slice(0, 80)}`);
      assert.equal(shownText(html).split(LINK).length - 1, 1, state);
      const next = pressables(html).find((one) => one.at > heading);
      assert.deepEqual([next.role, next.label, next.height >= 48], ['link', undefined, true], state);
      opened.length = 0;
      live.press(LINK);
      assert.deepEqual(opened, ['tel:911'], `${state}: one tap, one call sheet`);
      live.unmount();
    }
  });
}

for (const [os, order] of [['android', ['Cancel', 'Choose photo', 'Take photo']], ['ios', ['Take photo', 'Choose photo', 'Cancel']]]) {
  test(`Replace the photo, ${os}: ${order.join(', ')}, so Cancel is never the main button`, async (t) => {
    phoneIs(os);
    alerts.length = 0;
    const live = await liveApp('app/(tabs)/index.tsx', 'default');
    t.after(() => {
      live.unmount();
      phoneIs('ios');
      alerts.length = 0;
    });
    live.press('Take photo');
    await settle();
    live.press('Retake');
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].title, 'Replace the photo');
    assert.deepEqual(alerts[0].buttons.map((button) => button.text), order);
    assert.deepEqual(alerts[0].buttons.filter((button) => button.style === 'cancel').map((button) => button.text), ['Cancel']);
    assert.deepEqual(alerts[0].buttons.filter((button) => button.onPress).map((button) => button.text).sort(), ['Choose photo', 'Take photo'], 'and Cancel does nothing');
  });
}

for (const [name, more] of CITIES) {
  test(`Result in ${name}: the 911 link is in the bar at the top before a report, whatever the check says, and in the category list too (#305, #384)`, async (t) => {
    const screen = await open(t, more);
    assertLinkInBar(screen.html(), 'settled');
    opened.length = 0;
    screen.tap(LINK);
    assert.deepEqual(opened, ['tel:911']);
    await screen.press('Change category');
    assert.ok(screen.text().includes('What is this?'));
    assertLinkInBar(screen.html(), 'the category list');
  });

  test(`Result in ${name}: the 911 link is in the bar while the check runs and after it fails`, async (t) => {
    for (const check of [() => new Promise(() => {}), () => json({}, 500)]) {
      await t.test(String(check), async (one) => {
        const screen = await open(one, more);
        checkWith(check);
        await screen.press('Change category');
        await screen.press('Damaged sidewalk, Image model, 0.11');
        await screen.press('Use this category');
        assertLinkInBar(screen.html(), String(check));
      });
    }
  });
}

const FOUND = example('context.response.ca_generic.json');
const ELSEWHERE = { ...FOUND, nearby_checked: false, report_writer_on: false };
const at = (kind, name, county) => ({ ...ELSEWHERE, jurisdiction: { ...FOUND.jurisdiction, kind, name, county, ...(kind === 'outside_ca' ? { id: 'outside_ca' } : null) }, filing: { name: kind === 'ca_unincorporated' ? `${county} County` : name, url: null, phone: null, app: null, verified_on: null } });
for (const [name, where, check] of [
  ['Oakland', { lat: 37.8044, lng: -122.2712 }, at('ca_city', 'Oakland', 'Alameda')],
  ['Daly City, in the old San Francisco box', { lat: 37.708, lng: -122.45 }, at('ca_city', 'Daly City', 'San Mateo')],
  ['unincorporated East Los Angeles', { lat: 34.0239, lng: -118.172 }, at('ca_unincorporated', 'Los Angeles', 'Los Angeles')],
  ['a point just past the state line', { lat: 38.96, lng: -119.943 }, at('outside_ca', 'Outside California', null)],
]) {
  test(`Result in ${name}: the 911 link is in the bar while the place is looked up, after that fails, on another try and once the place is found`, async (t) => {
    const answers = [() => json({}, 500), () => new Promise((resolve) => late.push(resolve)), () => json(check)];
    const late = [];
    const screen = await open(t, { where, check: () => new Promise((resolve) => late.push(resolve)) });
    const look = (state, text) => {
      assert.ok(screen.text().includes(text), `${state}: ${screen.text()}`);
      assertLinkInBar(screen.html(), state);
      opened.length = 0;
      screen.tap(LINK);
      assert.deepEqual(opened, ['tel:911'], state);
    };
    look('finding', 'Routed to Finding the city or county…');
    late[0](json({}, 500));
    await screen.pass(1000);
    look('failed', "Couldn't find the city or county");
    checkWith(() => answers.shift()());
    await screen.press('Try again');
    look('failed again', "Couldn't find the city or county");
    await screen.press('Try again');
    look('finding again', 'Routed to Finding the city or county…');
    late[1](json({}, 500));
    await screen.pass(1000);
    await screen.press('Try again');
    look('found', `Routed to ${check.filing.name} `);
    assert.equal(answers.length, 0);
  });
}

test('Result: the 911 link stays in the bar while a report is written, after an error, once it is written, and beside the red card when the report is an emergency (#305, #384)', async (t) => {
  const report = { ...example('report.response.json'), language: 'en' };
  const screen = await open(t, { check: CHECKED });
  await screen.press('Write my report');
  assertLinkInBar(screen.html(), 'writing');
  await screen.answer(0, { error: 'x' }, 500);
  await screen.pass(1000);
  assertLinkInBar(screen.html(), 'after an error');
  await screen.press('Try again');
  await screen.answer(1, report);
  await screen.pass(1000);
  assert.ok(screen.has('Copy report'));
  assertLinkInBar(screen.html(), 'written');
  await screen.press('Change category');
  await screen.press('Damaged sidewalk, Image model, 0.11');
  await screen.press('Use this category');
  await screen.press('Write my report');
  await screen.answer(2, { ...report, emergency: true });
  await screen.pass(1000);
  assert.ok(screen.has('Call 911'));
  assertLinkInBar(screen.html(), 'the red card');
  assert.equal(reports.length, 3);
});

for (const [name, fail, reason] of [
  ['a timeout', null, "The server didn't answer within 45 s."],
  ['a server error', (one) => one.answer({ detail: 'x' }, 500), 'The server returned 500'],
  ['no connection', (one) => one.fail(), 'Network request failed'],
]) {
  test(`San Francisco, a report that fails with ${name}: 911 is one tap away, before Try again, while it runs, and after it fails again`, async (t) => {
    const screen = await open(t);
    await screen.press('Write my report');
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (fail) {
        await screen.pass(1000);
        fail(reports[attempt]);
      }
      await screen.pass(fail ? 1000 : 46000);
      assert.ok(screen.text().includes(`Couldn't write the report ${reason}`), `${name}, attempt ${attempt + 1}`);
      assertLinkInBar(screen.html(), `${name}, failed`);
      opened.length = 0;
      screen.tap(LINK);
      assert.deepEqual(opened, ['tel:911']);
      await screen.press('Try again');
      assert.equal(reports.length, attempt + 2, 'the next request is running');
      assert.ok(!screen.text().includes("Couldn't write the report"));
      assertLinkInBar(screen.html(), `${name}, trying again`);
    }
  });
}

test('Result in Los Angeles: when the server turns a report down with a late "not yet", the 911 link is still in the bar (#305)', async (t) => {
  const screen = await open(t, { where: { lat: 34.0537, lng: -118.2428 }, check: { ...example('context.response.la.json'), report_writer_on: true } });
  await screen.press('Write my report');
  await screen.answer(0, { error: 'report_unavailable', detail: 'the report writer is not yet available for this city' }, 503);
  await screen.pass(1000);
  assert.ok(screen.text().includes("Fixline can't write reports for Los Angeles yet."));
  assert.ok(!screen.has('Try again'));
  assertLinkInBar(screen.html(), 'not yet');
});

test('Result: the 911 link is still in the bar once the failed check is ticked past, and on a report that is not a city issue (#305)', async (t) => {
  await t.test('ticked past', async (one) => {
    const screen = await open(one);
    checkWith(() => json({}, 500));
    await screen.press('Change category');
    await screen.press('Damaged sidewalk, Image model, 0.11');
    await screen.press('Use this category');
    await screen.press('File without the check. I accept this may duplicate an open report.');
    assertLinkInBar(screen.html(), 'ticked past');
  });
  await t.test('not a city issue', async (one) => {
    const screen = await open(one);
    await screen.press('Write my report');
    await screen.answer(0, { ...example('report.response.json'), language: 'en', category: 'not_a_311_issue' });
    await screen.pass(1000);
    assert.ok(screen.text().includes("doesn't look like a city issue"));
    assertLinkInBar(screen.html(), 'not a city issue');
  });
});

test('on a phone that cannot place a call, the 911 link does nothing more on Result or Report: no error, no alert, and the number stays readable', async (t) => {
  t.after(() => dialWith(async () => true));
  const screen = await open(t);
  const report = await liveApp('app/(tabs)/index.tsx', 'default');
  t.after(() => report.unmount());
  for (const [name, one] of [['Result', { tap: screen.tap, text: screen.text }], ['Report', { tap: report.press, text: () => shownText(report.html()) }]]) {
    const calls = dialFails();
    one.tap(LINK);
    await settle();
    assert.deepEqual(calls, { made: 1, caught: 1 }, name);
    assert.ok(one.text().includes(LINK), name);
  }
  assert.deepEqual(alerts, []);
});

test('Result: the 911 link is in the bar while the photo is identified, after that fails, when the list comes by itself and when the photo is gone (#380)', async (t) => {
  for (const [name, more, shows] of [
    ['identifying', { classify: () => new Promise(() => {}) }, 'Identifying…'],
    ['failed', { classify: () => json({}, 500) }, "Couldn't identify this photo"],
    ['the model is not sure', { classify: () => json(example('classify.response.abstain.json')) }, 'What is this?'],
    ['no photo', { gone: true }, 'Photo no longer loaded'],
  ]) {
    await t.test(name, async (one) => {
      const screen = await open(one, more);
      assert.ok(screen.text().includes(shows), screen.text());
      assertLinkInBar(screen.html(), name);
      opened.length = 0;
      screen.tap(LINK);
      assert.deepEqual(opened, ['tel:911']);
    });
  }
});

test('a location that the server refuses costs neither the photo nor the 911 link: Retry sends it again, and the way back leads to an address without a map point (#370)', async (t) => {
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    if (new URL(url).pathname === '/classify') {
      sent.push(['lat', 'lng'].filter((key) => init.body.has(key)));
    }
    return real(url, init);
  };
  t.after(() => {
    globalThis.fetch = real;
  });
  const refuse = () => json({ error: 'bad_request', detail: 'lat and lng must be a point on the map' }, 400);
  let answer = refuse;
  const refused = (screen) => {
    assert.ok(screen.text().includes("Couldn't identify this photo"), screen.text());
    assert.ok(screen.text().includes('Your photo, location and note are still here.'));
    assertLinkInBar(screen.html(), 'refused');
    opened.length = 0;
    screen.tap(LINK);
    assert.deepEqual(opened, ['tel:911']);
  };
  const identified = (screen) => {
    assert.ok(screen.has('Write my report') || screen.has('Change category'), screen.text());
    assertLinkInBar(screen.html(), 'identified');
  };
  await t.test('Retry', async (one) => {
    const screen = await open(one, { classify: () => answer() });
    refused(screen);
    answer = () => json(example('classify.response.json'));
    await screen.press('Retry');
    identified(screen);
    answer = refuse;
  });
  await t.test('Back to the photo', async (one) => {
    const screen = await open(one, { classify: () => answer() });
    refused(screen);
    await screen.press('Back to the photo');
    assert.equal(screen.up(), false);
  });
  await t.test('an address without a map point', async (one) => {
    sent.length = 0;
    const screen = await open(one, { where: {}, classify: () => json(example('classify.response.json')) });
    identified(screen);
    assert.deepEqual(sent, [[]], 'no lat and no lng go out, so there is nothing to refuse');
  });
});

test('one place writes the 911 line and one the emergency button, both opening tel:911, and Result no longer carries the old sentence', () => {
  const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
  assert.doesNotMatch(read('app/result.tsx'), /If someone is in danger, call 911/);
  assert.match(read('app/result.tsx'), /const NO_REPORT_HINT = 'We never file for you\.';/);
  assert.equal(read('components/DangerLink.tsx').split("Linking.openURL('tel:911')").length - 1, 1);
  assert.equal(read('app/result.tsx').split("Linking.openURL('tel:911')").length - 1, 1);
});
