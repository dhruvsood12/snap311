import assert from 'node:assert/strict';
import test from 'node:test';
import { appModule } from './appModules.mjs';
import { LABEL, PLACES, UNSURE, contract, copied, drawn, everything, focusedOn, json, open, opened, placeBody, requests, said } from './elsewhereScreen.mjs';

const { AUTHORITIES, agencyTitle, agencyUnit } = await appModule('categories.ts');
const { cityAt } = await appModule('place.ts');

const AGENCIES = contract('categories.json').classes.map((entry) => entry.primary_agency);
const SF_WORDS = [
  ...new Set([
    'San Francisco',
    'sf311',
    'SF311',
    'SFMTA',
    'DPW',
    'Public Works',
    'Public Utilities',
    '415',
    ...AUTHORITIES.filter((authority) => authority.key !== 'OTHER').flatMap((authority) => [authority.name, authority.code]),
    ...AGENCIES,
    ...AGENCIES.map(agencyTitle),
    ...AGENCIES.map(agencyUnit),
  ]),
].filter(Boolean);

const FINDING = 'Finding the city or county…';
const COPY = 'Copy details';

export function assertNoSanFrancisco(screen, why) {
  for (const line of everything(screen)) {
    for (const word of SF_WORDS) {
      assert.ok(!line.includes(word), `${why}: "${word}" in "${line}"`);
    }
  }
}

async function lookEverywhere(screen, why) {
  assertNoSanFrancisco(screen, why);
  await screen.press('Why this route');
  await screen.press(screen.names().find((name) => name.startsWith(COPY)));
  assert.equal(copied.length, 1, why);
  assertNoSanFrancisco(screen, `${why}, the copied details and the evidence`);
  await screen.press('Change category');
  await screen.press('Something else, See all 17 categories');
  assertNoSanFrancisco(screen, `${why}, every category`);
  const other = screen.names().find((name) => name.startsWith('Graffiti'));
  assert.ok(other, `${why}: Graffiti is in the list`);
  await screen.press(other);
  assertNoSanFrancisco(screen, `${why}, a pick`);
  await screen.press('Use this category');
  assertNoSanFrancisco(screen, `${why}, after a new category`);
  assert.deepEqual([...new Set(requests.map((request) => request.path))].sort(), ['/classify', '/context'], `${why}: nothing else is asked`);
}

const NEIGHBOURS = ['Daly City', 'Brisbane', 'Oakland, in the old San Francisco box'];

test('#319: the app no longer counts these points as San Francisco, though its old box holds all three', async () => {
  const { inV1SanFranciscoBox } = await appModule('place.ts');
  for (const name of NEIGHBOURS) {
    const { lat, lng } = PLACES[name].point;
    assert.equal(inV1SanFranciscoBox(lat, lng), true, `${name} is in the old box, which is why #319 was filed`);
    assert.equal(cityAt(lat, lng), null, name);
  }
});

test('a live map entry that carries no city, rounded over the San Francisco line, still reads as San Francisco: only San Francisco reports could reach the map', async () => {
  const { placeCity, placeInSF } = await appModule('mapPlace.ts');
  const row = { lat: 37.708, lng: -122.45 };
  assert.equal(cityAt(row.lat, row.lng), null, 'the app itself puts the point in no city');
  assert.equal(placeCity(row), 'sf');
  assert.equal(placeInSF(row), true);
  assert.equal(placeCity({ ...row, jurisdiction: 'ca_generic' }), null, 'a row that names its place is believed');
  assert.equal(placeCity({ lat: 37.8044, lng: -122.2712 }), null, 'Oakland is not San Francisco');
});

for (const [name, place] of Object.entries(PLACES)) {
  test(`${name}, before /context answers: no San Francisco agency, link or phone number anywhere, and the screen says it is finding the place (#319)`, async (t) => {
    const screen = await open(t, place.point, () => new Promise(() => {}));
    assert.ok(screen.text().includes(`Routed to ${FINDING} `), screen.text());
    assert.ok(screen.footer().startsWith(`${FINDING} ${COPY} We never file for you.`), screen.footer());
    assert.deepEqual(said, ['Pothole or street pavement damage, 81 percent confident.'], 'the arrival says the category and nothing about a route or a check');
    assert.ok(!drawn.some((line) => /Checking open city reports|Open city reports within/.test(line)), 'no check is promised');
    assert.ok(!screen.has('Write my report'));
    await lookEverywhere(screen, `${name}, loading`);
    assert.deepEqual(opened, []);
  });

  test(`${name}, once /context answers: no San Francisco agency, link or phone number anywhere (#319)`, async (t) => {
    const screen = await open(t, place.point, () => json(placeBody(place)));
    assert.ok(!screen.has('Write my report'));
    await lookEverywhere(screen, `${name}, found`);
  });

  for (const [how, fail, reason] of [
    ['no connection', () => Promise.reject(new TypeError('Network request failed')), ' (Network request failed)'],
    ['a 500', () => json({ detail: 'x' }, 500), ' (The server returned 500)'],
    ['a body with no place in it, from a server with no boundary file', () => json({ ...contract('examples/context.response.json'), jurisdiction: undefined, request_type: undefined, filing: undefined }), ''],
  ]) {
    test(`${name}, /context fails with ${how}: no San Francisco agency, link or phone number anywhere, and Try again (#319)`, async (t) => {
      const screen = await open(t, place.point, fail);
      assert.ok(screen.text().includes('Routed to City or county not found '), screen.text());
      assert.ok(screen.text().includes(`Couldn't find the city or county Try again Fixline couldn't work out where to report this${reason}.`), screen.text());
      assert.ok(screen.footer().startsWith(`Try again above, or copy the details and report the problem to your city or county. ${COPY} We never file for you.`), screen.footer());
      assert.equal(said.at(-1), "Couldn't find the city or county. Try again.");
      assert.doesNotMatch(everything(screen).join('\n'), /Duplicate check|Retry check|Neighbors may|File without the check|DataSF/);
      assert.ok(!screen.has('Write my report'));
      await lookEverywhere(screen, `${name}, failed with ${how}`);
      assert.deepEqual(opened, []);
    });
  }
}

test('Try again keeps the screen reader on the place: the name while it looks, then the button again if it fails, and the answer is spoken once', async (t) => {
  const answers = [() => Promise.reject(new TypeError('Network request failed')), () => new Promise((resolve) => waiting.push(resolve)), () => json(placeBody(PLACES.Oakland))];
  const waiting = [];
  const screen = await open(t, PLACES.Oakland.point, () => answers.shift()());
  said.length = 0;
  focusedOn.length = 0;
  await screen.press('Try again');
  assert.deepEqual(focusedOn, [FINDING], 'the button is gone, so focus goes to the line that says what is happening');
  assert.deepEqual(said, []);
  waiting[0](json({ detail: 'x' }, 500));
  await screen.hear();
  assert.equal(focusedOn.length, 2, 'focus goes back to Try again');
  assert.deepEqual(said, ["Couldn't find the city or county. Try again."]);
  await screen.press('Try again');
  assert.ok(!screen.has('Try again'));
  assert.ok(screen.text().includes('Routed to Oakland'));
});

test('an unsure photo outside the three cities: nothing names San Francisco while the resident picks, and none after', async (t) => {
  const screen = await open(t, PLACES.Fresno.point, () => new Promise(() => {}), { classified: UNSURE });
  assertNoSanFrancisco(screen, 'the picker');
  await screen.press('Something else, See all 17 categories');
  assertNoSanFrancisco(screen, 'the whole list');
  await screen.press(screen.names().find((name) => name.startsWith('Graffiti')));
  assertNoSanFrancisco(screen, 'a pick');
  await screen.press('Use this category');
  assert.ok(screen.text().includes(`Routed to ${FINDING} `));
  assertNoSanFrancisco(screen, 'after the pick');
});

test("San Francisco's defaults stay where they belong: a San Francisco point, one at the city line, and a typed address the resident confirmed", async (t) => {
  for (const [name, point] of [['the Castro', { lat: 37.7614, lng: -122.4313 }], ['a point 60 m inside the line at Daly City', { lat: 37.709, lng: -122.45 }], ['typed and confirmed', null]]) {
    await t.test(name, async (one) => {
      const screen = await open(one, point, () => new Promise(() => {}));
      assert.ok(screen.text().includes('Routed to DPW SF Public Works Street and Sewer Repair'), screen.text());
      assert.ok(screen.has('Open sf311.org') && screen.has('Write my report'));
      assert.equal(said[0], 'Pothole or street pavement damage, 81 percent confident. Routed to SF Public Works.');
      await screen.press('Copy details for the city');
      assert.match(copied[0], /^Category: Pothole or street pavement damage\nUsually handled by: PW - Street and Sewer Repair\n/);
    });
  }
});

test('a point the app cannot place but the server puts in San Francisco or Los Angeles gets that city once the server answers, and its name is spoken then', async (t) => {
  for (const [id, city, open_, first] of [
    ['sf', 'San Francisco', 'Open sf311.org', 'Routed to SF Public Works.'],
    ['la', 'Los Angeles', 'Open MyLA311', 'Routed to Los Angeles.'],
  ]) {
    await t.test(id, async (one) => {
      const body = { ...contract(id === 'sf' ? 'examples/context.response.json' : 'examples/context.response.la.json'), label: LABEL, jurisdiction: { id, kind: 'adapter_city', name: city, county: city, near_boundary: true }, report_writer_on: id === 'sf' };
      const screen = await open(one, PLACES.Fresno.point, () => json(body));
      assert.ok(screen.has(open_), screen.text());
      assert.equal(said[0], 'Pothole or street pavement damage, 81 percent confident.');
      assert.ok(said[1].startsWith(`${first} `), said[1]);
    });
  }
});
