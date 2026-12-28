import assert from 'node:assert/strict';
import test from 'node:test';
import React, { createElement } from 'react';
import { appModule, stubModule } from './appModules.mjs';
import { labels, liveApp, shownText } from './renderApp.mjs';

const said = [];
const sent = [];
const asked = [];
const fields = new Map();
let exif = null;
let here = null;
let table = {};
let names = {};
const base = globalThis.__appStubs['react-native'];
stubModule('react-native', {
  ...base,
  TextInput: (props) => {
    fields.set(props.accessibilityLabel, props);
    return base.Text({ ...props, children: props.value });
  },
  Linking: { openURL: async () => {}, openSettings() {} },
  AccessibilityInfo: {
    ...base.AccessibilityInfo,
    announceForAccessibility: (line) => said.push(line),
    announceForAccessibilityWithOptions: (line) => said.push(line),
  },
});
stubModule('react-native-safe-area-context', { SafeAreaView: (props) => createElement('div', {}, props.children) });
stubModule('expo-router', { ...globalThis.__appStubs['expo-router'], router: { navigate: (to) => sent.push(to) } });
stubModule('../../photo', { discardPhoto() {}, photoFinished: () => false, recordPicked() {}, releasePhoto() {}, sweepPhotoCache() {} });
stubModule('expo-image-picker', {
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  launchCameraAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///one.jpg', exif: null }] }),
  launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///two.jpg', exif }] }),
});
stubModule('expo-location', {
  Accuracy: { Balanced: 3, High: 4 },
  geocodeAsync: async (query) => (asked.push(query), (table[query] ?? []).map(([latitude, longitude]) => ({ latitude, longitude }))),
  reverseGeocodeAsync: async ({ latitude, longitude }) => [{ streetNumber: '1', street: 'Main St', ...names[`${latitude},${longitude}`] }],
  getForegroundPermissionsAsync: async () => ({ status: 'undetermined' }),
  getLastKnownPositionAsync: async () => null,
  requestForegroundPermissionsAsync: async () => ({ status: here ? 'granted' : 'denied' }),
  getCurrentPositionAsync: async () => ({ coords: { latitude: here[0], longitude: here[1], accuracy: 12 } }),
});
globalThis.fetch = async (url) => assert.fail(`nothing is sent before Identify: ${url}`);
const { handedOff } = await appModule('handoff.ts');
const { cityAt } = await appModule('place.ts');

const OAKLAND = [37.8044, -122.2712];
const FRESNO = [36.7378, -119.7871];
const EAST_LA = [34.0239, -118.172];
const RENO = [39.5296, -119.8138];
const SF = [37.7614, -122.4313];
const LA = [34.0537, -118.2428];
const NOTE = "Outside San Francisco, Los Angeles and San Diego, Fixline names the problem and the city or county to report it to. It can't check for open reports or write one.";
const PHONE_NOTE = "This photo's location couldn't be read, so Fixline used your phone's. If you took the photo somewhere else, change the location.";
const ONLY = 'Fixline works in California only, so enter an address in California.';
const NEEDS = 'Needs a location in California. Enter an address above.';
const PLACE_ONLY = 'Enter a street address or a landmark, not just the city or county.';

const settle = async () => {
  for (let i = 0; i < 12; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

async function report(t, { at = null, take = 'Take photo', photo = null } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  for (const list of [said, sent, asked]) {
    list.length = 0;
  }
  here = at;
  exif = photo;
  const live = await liveApp('app/(tabs)/index.tsx', 'default');
  t.after(() => live.unmount());
  const hear = async () => {
    await settle();
    for (let step = 0; step < 12; step += 1) {
      t.mock.timers.tick(250);
      await settle();
    }
  };
  live.press(take);
  await hear();
  return {
    hear,
    text: () => shownText(live.html()),
    names: () => labels(live.html()),
    has: (label) => live.idOf(label) !== null,
    row(label) {
      const html = live.html();
      const at = html.indexOf(`data-label="${label}"`);
      assert.ok(at > 0, `no row called ${label}`);
      return shownText(html.slice(html.indexOf('>', at) + 1, html.indexOf('</div>', at))).replace(' ,', ',');
    },
    async press(label) {
      live.press(label);
      await hear();
    },
    async type(text) {
      live.change(() => fields.get('Street address').onChangeText(text));
      await hear();
    },
    identify() {
      live.press('Identify');
      return sent.length > 0 ? handedOff(sent.at(-1).params.handoff) : null;
    },
  };
}

for (const [where, at] of [['Oakland', OAKLAND], ['Fresno', FRESNO], ['unincorporated East Los Angeles', EAST_LA], ['Daly City, in the old San Francisco box', [37.708, -122.45]]]) {
  test(`Report in ${where}: ready, and it says what Fixline cannot do there before Identify, on screen and aloud`, async (t) => {
    const screen = await report(t, { at });
    const text = screen.text();
    assert.ok(text.includes(`Change ${NOTE} `), text);
    assert.ok(text.indexOf(NOTE) < text.indexOf('Photo and location ready'));
    assert.equal(said.at(-1), NOTE);
    const request = screen.identify();
    assert.deepEqual([request.lat, request.lng, request.source], [...at, 'gps']);
  });
}

test('Report in the three cities: no note, as before', async (t) => {
  for (const at of [SF, LA, [32.7157, -117.1611]]) {
    await t.test(String(at), async (one) => {
      const screen = await report(one, { at });
      assert.ok(!screen.text().includes('Outside'), screen.text());
      assert.ok(screen.text().endsWith('Identify Photo and location ready'));
    });
  }
});

test('Report with a chosen photo that has no location, in Oakland: the phone note first, then the note for the rest of California, once each', async (t) => {
  const screen = await report(t, { at: OAKLAND, take: 'Choose photo' });
  assert.ok(screen.text().includes(`${PHONE_NOTE} ${NOTE}`), screen.text());
  assert.equal(said.at(-1), `${PHONE_NOTE} ${NOTE}`);
  await screen.press('Change the location');
  assert.ok(!screen.text().includes(NOTE), 'the note goes while the address is edited');
});

for (const [name, setup, first] of [
  ["the phone's location", { at: RENO }, 'Your phone is outside California.'],
  ["a photo's own location", { take: 'Choose photo', photo: { GPSLatitude: RENO[0], GPSLongitude: RENO[1] } }, 'The photo was taken outside California.'],
  ["the phone's location for a photo with none", { at: RENO, take: 'Choose photo' }, "This photo's location couldn't be read, and your phone is outside California."],
]) {
  test(`Report outside California, by ${name}: closed, with the label, the note and the reason`, async (t) => {
    const screen = await report(t, setup);
    assert.ok(screen.text().includes(`Outside California ${first} ${ONLY}`), screen.text());
    assert.ok(screen.text().endsWith(`Identify ${NEEDS}`), screen.text());
    assert.equal(said.at(-1), `${first} ${ONLY}`);
    assert.equal(screen.identify(), null, 'Identify does nothing');
    assert.doesNotMatch(screen.text(), /Fixline's cities|San Francisco, Los Angeles/);
  });
}

test('Report, typed addresses: each match shows its city, an Oakland one is used with its own point, and the note follows', async (t) => {
  table = { '300 Lakeside Dr': [OAKLAND], '300 Lakeside Dr, Los Angeles, CA': [LA] };
  names = { [OAKLAND]: { city: 'Oakland', subregion: 'Alameda County' } };
  const screen = await report(t, {});
  await screen.type('300 Lakeside Dr');
  assert.deepEqual(screen.names().filter((name) => name.endsWith('Use this address')), ['300 Lakeside Dr, Los Angeles. Use this address', '300 Lakeside Dr, Oakland. Use this address']);
  assert.ok(screen.text().includes('300 Lakeside Dr , Oakland'), screen.text());
  assert.deepEqual(asked.slice(0, 4).filter((query) => query !== 'Los Angeles, CA'), ['300 Lakeside Dr', '300 Lakeside Dr, San Francisco, CA', '300 Lakeside Dr, Los Angeles, CA']);
  await screen.press('300 Lakeside Dr, Oakland. Use this address');
  assert.ok(screen.text().includes(NOTE));
  const request = screen.identify();
  assert.deepEqual([request.lat, request.lng, request.address, request.source], [...OAKLAND, '300 Lakeside Dr', 'typed']);
});

for (const [typed, at, place, shown, why] of [
  ['Lake Merritt, Oakland', OAKLAND, { city: 'Oakland', subregion: 'Alameda County' }, 'Lake Merritt, Oakland', 'the part after the last comma is the city'],
  ['1 Main St, Oakland, CA 94612', OAKLAND, { city: 'Oakland', subregion: 'Alameda County' }, '1 Main St, Oakland, CA 94612', 'a state and a ZIP code after it change nothing'],
  ['673 Grove Way, Alameda County', [37.6786, -122.0964], { city: null, subregion: 'Alameda' }, '673 Grove Way, Alameda County', 'the same for a county'],
  ['200 N Spring St, Los Angeles', LA, {}, '200 N Spring St, Los Angeles', 'the same in the three cities'],
  ['1 Main St, Oakland CA 94612', OAKLAND, { city: 'Oakland', subregion: 'Alameda County' }, '1 Main St, Oakland CA 94612', 'nor does a missing comma before the state'],
  ['1 Main St, Oakland, Apt 4', OAKLAND, { city: 'Oakland', subregion: 'Alameda County' }, '1 Main St, Oakland, Apt 4', 'nor does a unit'],
  ['200 Grand Ave, South San Francisco', [37.6547, -122.4077], { city: 'South San Francisco', subregion: 'San Mateo County' }, '200 Grand Ave, South San Francisco', 'the longer name is the city itself'],
  ['200 Grand Ave, South San Francisco', SF, {}, '200 Grand Ave, South San Francisco, San Francisco', 'San Francisco is not the city that was typed, though the names end alike'],
  ['4801 E 3rd St, East Los Angeles', LA, {}, '4801 E 3rd St, East Los Angeles, Los Angeles', 'nor is Los Angeles'],
  ['100 Citrus Ave, West Covina', [34.09, -117.8903], { city: 'Covina', subregion: 'Los Angeles County' }, '100 Citrus Ave, West Covina, Covina', 'nor is Covina'],
  ['1700 7th St, West Oakland', OAKLAND, { city: 'Oakland', subregion: 'Alameda County' }, '1700 7th St, West Oakland, Oakland', 'a part of town is not the city'],
  ['1500 Camino Del Mar', [32.9595, -117.2653], { city: 'Del Mar', subregion: 'San Diego County' }, '1500 Camino Del Mar, Del Mar', 'a street named after the city, with nothing after it, is not the city'],
  ['2000 Sacramento', [38.5816, -121.4944], { city: 'Sacramento', subregion: 'Sacramento County' }, '2000 Sacramento, Sacramento', 'the same, in one word'],
  ['1 Main St Oakland', OAKLAND, { city: 'Oakland', subregion: 'Alameda County' }, '1 Main St Oakland, Oakland', 'without a comma it could be a street, so the row says more, not less'],
  ['Lake Merritt', OAKLAND, { city: 'Oakland', subregion: 'Alameda County' }, 'Lake Merritt, Oakland', 'no city typed, so the row adds it'],
  ['200 Oakland Ave', OAKLAND, { city: 'Oakland', subregion: 'Alameda County' }, '200 Oakland Ave, Oakland', 'a street named after the city is not the city'],
  ['2121 Mission St, SF', SF, {}, '2121 Mission St, SF, San Francisco', 'a short name is spelled out'],
  ['12 Main St, Oakland', [37.7652, -122.2416], { city: 'Alameda', subregion: 'Alameda County' }, '12 Main St, Oakland, Alameda', 'the map found another city, and the row says which'],
]) {
  test(`Report, "${typed}", with a match in ${cityAt(...at)?.name ?? place.city ?? 'the county'}: it reads "${shown}", on screen and for a screen reader, and the address goes on as typed`, async (t) => {
    table = { [typed]: [at] };
    names = { [at]: place };
    const screen = await report(t, {});
    await screen.type(typed);
    const label = `${shown}. Use this address`;
    assert.deepEqual(screen.names().filter((name) => name.endsWith('Use this address')), [label], why);
    assert.equal(screen.row(label), shown, why);
    await screen.press(label);
    const request = screen.identify();
    assert.deepEqual([request.lat, request.lng, request.address, request.source], [...at, typed, 'typed']);
  });
}

test('Report, typed text that is no address: a city or county name alone, a place outside California, and text nothing matches', async (t) => {
  table = { Oakland: [OAKLAND], 'Alameda County': [OAKLAND], '123 Virginia St Reno': [RENO], 'Qqqq Zzzz 9999': [RENO] };
  names = { [OAKLAND]: { city: 'Oakland', subregion: 'Alameda County' }, [RENO]: { city: 'Reno' } };
  const screen = await report(t, {});
  for (const [text, line] of [
    ['Oakland', PLACE_ONLY],
    ['Alameda County', PLACE_ONLY],
    ['San Francisco County', PLACE_ONLY],
    ['123 Virginia St Reno', `123 Virginia St Reno is outside California. ${ONLY}`],
    ['Qqqq Zzzz 9999', "Fixline couldn't find Qqqq Zzzz 9999 in California. Check the spelling, or add the city."],
  ]) {
    await screen.type(text);
    assert.ok(screen.text().includes(line), `${text}: ${screen.text()}`);
    assert.equal(said.at(-1), line, `${text}: said as shown`);
    assert.ok(!screen.names().some((name) => /Use this address|use as typed/.test(name)), `${text}: nothing to tap`);
    assert.equal(screen.identify(), null);
  }
});

test('Report, text with no map point stays San Francisco only', async (t) => {
  table = {};
  const screen = await report(t, {});
  await screen.type('9999 Nowhere St');
  await screen.press('9999 Nowhere St, not found, use as typed');
  assert.ok(screen.text().includes('It can still use it as typed, but only in San Francisco. Is this address in San Francisco?'));
  await screen.press('No, change the address');
  assert.ok(screen.text().includes('Outside San Francisco, Fixline needs an address it can find.'));
  assert.equal(screen.identify(), null);
});
