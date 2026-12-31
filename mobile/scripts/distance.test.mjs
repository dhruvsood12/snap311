import assert from 'node:assert/strict';
import test from 'node:test';
import { appModule, fixture, stubModule } from './appModules.mjs';
import { labels, liveApp, renderApp, screen as phone } from './renderApp.mjs';
import { CHECKED, copied, example, json, log, open, reports } from './resultScreen.mjs';

stubModule('../../location', { ...(await appModule('location.ts')), photoLocation: async () => null, locateHere: async () => ({ lat: 37.7614, lng: -122.4313, address: '200 Main St', accuracy: 12, source: 'gps' }) });
stubModule('../../photo', { discardPhoto() {}, photoFinished: () => false, recordPicked() {}, releasePhoto() {}, sweepPhotoCache() {} });
stubModule('react-native-safe-area-context', { ...globalThis.__appStubs['react-native-safe-area-context'], useSafeAreaInsets: () => phone.insets });
stubModule('expo-constants', { default: { expoConfig: { version: '2.0.2' } } });
stubModule('expo-image-picker', {
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  launchCameraAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///one.jpg', exif: null }] }),
  launchImageLibraryAsync: async () => ({ canceled: true }),
});

const NBSP = '\u00A0';
const WHERE = { lat: 37.7614, lng: -122.4313, accuracy: 12 };
const LA = { lat: 34.0537, lng: -118.2428, accuracy: 12 };
const NEARBY = example('context.response.json');
const drawn = (html) => html.replace(/<[^>]*>/g, '|');
const spoken = (html) => [...labels(html), ...log.filter(([kind]) => kind === 'say').map(([, line]) => line)];
const distances = (text) => text.match(/\d+\s?m\b(?!\w)/g) ?? [];

function assertHeld(html, expected, why) {
  const seen = distances(drawn(html));
  assert.deepEqual(seen, expected.map((value) => `${value}${NBSP}m`), `${why}: every distance on the screen holds its unit`);
  for (const line of spoken(html)) {
    assert.ok(!/\d\u00A0m/.test(line), `${why}: a spoken line has the ordinary space: ${line}`);
  }
}

test('a distance and its unit stay on one line: "Identifying…", the failed screen and the finished result (#380)', async (t) => {
  await t.test('Identifying…', async (one) => {
    const screen = await open(one, { where: WHERE, classify: () => new Promise(() => {}) });
    assertHeld(screen.html(), [12, 12, 75], 'the place, the location step and the check that is still to come');
    assert.ok(screen.names().includes('Open city reports within 75 m, waiting'));
    assert.ok(screen.names().includes('Location: your location, ±12 m, done'));
  });
  await t.test('failed', async (one) => {
    const screen = await open(one, { where: WHERE, classify: () => json({}, 500) });
    assertHeld(screen.html(), [12, 75], 'the location step and the check that was skipped');
  });
  await t.test('the check runs', async (one) => {
    const screen = await open(one, { where: WHERE, check: () => new Promise(() => {}) });
    assertHeld(screen.html(), [75], 'checking');
  });
  await t.test('reports nearby, and the reasons opened', async (one) => {
    const screen = await open(one, { where: WHERE, check: NEARBY });
    screen.tap('Why this route');
    const nearest = Math.round(Math.min(...NEARBY.nearby_open.map((item) => item.distance_m)));
    assertHeld(screen.html(), [75, nearest, 12], 'the count, the nearest report and the location in the table');
    assert.ok(screen.names().some((name) => name.includes(`within 75 m. Nearest ${nearest} m, newest filed`)), screen.names().join(' | '));
    assert.ok(screen.names().includes('Location: Phone location, ±12 m'), screen.names().join(' | '));
  });
});

test('a distance and its unit stay on one line: Report, About, the map key and the card on the map (#380)', async (t) => {
  await t.test('Report', async () => {
    const live = await liveApp('app/(tabs)/index.tsx', 'default');
    live.press('Take photo');
    for (let i = 0; i < 12; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    log.length = 0;
    assertHeld(live.html(), [12], 'the location card');
    live.unmount();
  });
  await t.test('About', async () => {
    log.length = 0;
    const html = await renderApp('app/(tabs)/about.tsx', 'default');
    assertHeld(html, [75], 'what Fixline does');
    assert.ok(labels(html).some((label) => label.includes('of the same kind within 75 m, and how long')));
  });
  await t.test('the map key and the card', async () => {
    const { readPlaces } = await appModule('mapPlace.ts');
    const { clusters } = fixture('mapClusters.v1.json');
    phone.clusters = clusters;
    try {
      assertHeld(await renderApp('app/(tabs)/map.tsx', 'default'), [75], 'the key');
    } finally {
      phone.clusters = undefined;
    }
    const [place] = readPlaces(clusters);
    const card = await renderApp('components/ClusterCard.tsx', 'ClusterCard', { cluster: place, reportId: place.id, focusKey: 1, onClose() {} });
    assertHeld(card, [75], 'the count');
    assert.ok(labels(card)[0].startsWith('3 reports within 75 meters'));
  });
});

test('what is copied, sent or said keeps the ordinary space, and the copied details name no distance (#380)', async (t) => {
  for (const [name, more] of [
    ['San Francisco', { where: WHERE, check: NEARBY }],
    ['Los Angeles', { where: LA, check: { ...example('context.response.la.json'), report_writer_on: false } }],
  ]) {
    await t.test(`the details, ${name}`, async (one) => {
      const screen = await open(one, more);
      await screen.press('Copy details for the city');
      assert.equal(copied.length, 1);
      assert.match(copied[0], /Location: 200 Main St/);
      assert.ok(!copied[0].includes(NBSP), JSON.stringify(copied[0]));
      assert.deepEqual(distances(copied[0]), []);
    });
  }
  await t.test('the report: what goes to the server and what is copied', async (one) => {
    const screen = await open(one, { where: WHERE, check: CHECKED });
    await screen.press('Write my report');
    assert.equal(reports.length, 1);
    assert.ok(!reports[0].sent.includes(NBSP) && !/\\u00a0/i.test(reports[0].sent));
    await screen.answer(0, { ...example('report.response.json'), language: 'en' });
    await screen.pass(1000);
    await screen.press('Copy report');
    assert.equal(copied.length, 1);
    assert.ok(!copied[0].includes(NBSP));
    assert.deepEqual(distances(copied[0]), []);
  });
});

test('the words for the screen and the words that are said differ in nothing but the space', async () => {
  const { cardCountText, duplicateRowLabel, pipelineStepLabel, shownMeters } = await appModule('a11yText.ts');
  assert.equal(shownMeters(75), `75${NBSP}m`);
  assert.equal(cardCountText(3, 160, 'm', false), `3 reports within 160${NBSP}m`);
  assert.equal(cardCountText(3, 160, 'meters', false), '3 reports within 160 meters');
  assert.equal(pipelineStepLabel({ label: `Open city reports within ${shownMeters(75)}`, state: 'waiting', note: `±${shownMeters(12)}` }), 'Open city reports within 75 m, waiting, ±12 m');
  assert.equal(duplicateRowLabel(2, false, 75, `Nearest ${shownMeters(11)}`, `Up to ${shownMeters(9)}.`), '2 open reports within 75 m. Nearest 11 m. Up to 9 m.');
});
