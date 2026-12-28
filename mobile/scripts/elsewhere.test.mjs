import assert from 'node:assert/strict';
import test from 'node:test';
import { appModule } from './appModules.mjs';
import { LABEL, PLACES, UNSURE, contract, copied, drawn, everything, focusedOn, heightOf, json, open, opened, placeBody, placeName, requests, said } from './elsewhereScreen.mjs';
import { assertLinkInBar } from './linkInBar.mjs';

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
const HINT = 'We never file for you.';

function footerOf(screen) {
  assertLinkInBar(screen.html(), 'the 911 link');
  return screen.footer();
}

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
    assert.equal(footerOf(screen), `${FINDING} ${COPY} ${HINT}`, 'and the 911 link is in the bar');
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
      assert.equal(footerOf(screen), `Try again above, or copy the details and report the problem to your city or county. ${COPY} ${HINT}`, 'and the 911 link is in the bar');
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

const SF_NOTE = 'The category decides who gets the report. Choose the closest one.';
const NOTE = 'The category names the problem in the text you copy. Choose the closest one.';
const LA_ANSWER = { ...contract('examples/context.response.la.json'), label: LABEL };
const inCity = (id, name) => ({ ...LA_ANSWER, jurisdiction: { ...LA_ANSWER.jurisdiction, id, name, county: name } });

for (const [name, point, context, note] of [
  ['San Francisco', { lat: 37.7614, lng: -122.4313 }, () => json(contract('examples/context.response.json')), SF_NOTE],
  ['San Francisco, before the answer', { lat: 37.7614, lng: -122.4313 }, () => new Promise(() => {}), SF_NOTE],
  ['an address the resident confirmed is in San Francisco', null, () => assert.fail('nothing to look up'), SF_NOTE],
  ['a point only the server puts in San Francisco', { lat: 37.7081109, lng: -122.4861036 }, () => json(inCity('sf', 'San Francisco')), SF_NOTE],
  ['Los Angeles', { lat: 34.0537, lng: -118.2428 }, () => json(LA_ANSWER), NOTE],
  ['Los Angeles, before the answer', { lat: 34.0537, lng: -118.2428 }, () => new Promise(() => {}), NOTE],
  ['San Diego', { lat: 32.7157, lng: -117.1611 }, () => json(inCity('sd', 'San Diego')), NOTE],
  ['Oakland', PLACES.Oakland.point, () => json(placeBody(PLACES.Oakland)), NOTE],
  ['Oakland, before the answer', PLACES.Oakland.point, () => new Promise(() => {}), NOTE],
  ['Oakland, after the lookup failed', PLACES.Oakland.point, () => json({ detail: 'x' }, 500), NOTE],
  ['unincorporated East Los Angeles', PLACES['unincorporated East Los Angeles'].point, () => json(placeBody(PLACES['unincorporated East Los Angeles'])), NOTE],
  ['a point just past the state line', PLACES['just past the Nevada line'].point, () => json(placeBody(PLACES['just past the Nevada line'])), NOTE],
]) {
  test(`the category list in ${name}: the note says what the category decides there, once, after the heading, and isn't announced`, async (t) => {
    const screen = await open(t, point, context);
    said.length = 0;
    await screen.press('Change category');
    assert.ok(screen.text().includes(`What is this? ${note} `), screen.text());
    assert.equal(screen.text().split('Choose the closest one.').length - 1, 1);
    assert.equal(screen.text().includes('decides who gets'), note === SF_NOTE);
    assert.equal(focusedOn.at(-1), 'What is this?', 'focus goes to the heading, as before');
    assert.deepEqual(said, []);
  });
}

test("San Francisco's defaults stay where they belong: a San Francisco point, one at the city line, and a typed address the resident confirmed", async (t) => {
  for (const [name, point] of [['the Castro', { lat: 37.7614, lng: -122.4313 }], ['a point 60 m inside the line at Daly City', { lat: 37.709, lng: -122.45 }], ['typed and confirmed', null]]) {
    await t.test(name, async (one) => {
      const screen = await open(one, point, () => new Promise(() => {}));
      assert.ok(screen.text().includes('Routed to DPW SF Public Works Street and Sewer Repair'), screen.text());
      assert.ok(screen.has('Open sf311.org') && screen.has('Write my report'));
      assert.ok(said.includes('Pothole or street pavement damage, 81 percent confident. Routed to SF Public Works.'), JSON.stringify(said));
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

for (const [name, place, extra] of [
  ['Fresno', PLACES.Fresno],
  ['Long Beach', PLACES['Long Beach']],
  ['unincorporated East Los Angeles', PLACES['unincorporated East Los Angeles'], 'county'],
  ['unincorporated Alameda County', PLACES['unincorporated Alameda County'], 'county'],
]) {
  test(`${name}, found: the place, the reason and the details to copy, with no link, phone number or app from the pack, and nothing asked of a city`, async (t) => {
    const where = placeName(place);
    const copy = extra === 'county' ? 'Copy details for the county' : 'Copy details for the city';
    const why = `${extra === 'county' ? "This spot isn't inside a city, so it goes to the county. " : ''}Fixline doesn't have a reporting link for ${where}. Look for 311 or public works on its website.`;
    const screen = await open(t, place.point, () => json(placeBody(place)));
    assert.equal(screen.card(), `Routed to ${where} Streets and sidewalks ${why} Fixline can't check for open reports in ${where}.`);
    assert.equal(footerOf(screen), `Fixline can't write reports for ${where} yet. Copy the details and report the problem to ${where} directly. ${copy} ${HINT}`);
    assert.equal(heightOf(screen.html(), copy), '52', 'Copy details is the primary button');
    assert.deepEqual(said, ['Pothole or street pavement damage, 81 percent confident.', `Routed to ${where}. Fixline can't check for open reports in ${where}.`]);
    const { url, phone, app } = placeBody(place).filing;
    for (const secret of [url, phone, app].filter(Boolean)) {
      assert.ok(!everything(screen).some((line) => line.includes(secret)), `"${secret}" is in the pack and not on the screen`);
    }
    assert.ok(!screen.names().some((label) => /^(Open|Call) /.test(label)), JSON.stringify(screen.names()));
    for (const line of everything(screen)) {
      assert.doesNotMatch(line, /Write my report|Same issue|Different, file|File without the check|Checking open city reports|Open city reports within|Usually fixed|Retry/, line);
    }
    await screen.press(copy);
    assert.equal(copied[0], `Category: Pothole or street pavement damage\nLocation: 200 Main St (${place.point.lat.toFixed(5)}, ${place.point.lng.toFixed(5)})\nNote: By the gate`);
    assert.deepEqual(requests.map((request) => request.path), ['/classify', '/context']);
    assert.deepEqual(opened, []);
  });
}

const onPage = (where) => `Fixline can't write reports for ${where} yet. Copy the details, then report the problem on ${where}'s page.`;
const askPage = (where) => `Fixline can't write reports for ${where} yet. Copy the details, then check that ${where}'s page takes this kind of problem.`;

for (const [name, place, sentence, extra] of [
  ['Oakland', PLACES.Oakland, onPage],
  ['Modesto, whose page did not name potholes', PLACES.Modesto, askPage],
  ['unincorporated Sacramento County', PLACES['unincorporated Sacramento County'], onPage, 'county'],
]) {
  test(`${name}, found, with a page someone read: the link opens that page and says what it is, and no phone number or app is shown`, async (t) => {
    const where = placeName(place);
    const copy = extra === 'county' ? 'Copy details for the county' : 'Copy details for the city';
    const link = `Open ${where}'s report page`;
    const { filing } = placeBody(place);
    assert.ok(filing.url.startsWith('https://') && filing.takes.length >= 2, 'the pack has the page and the record of what it takes');
    const screen = await open(t, place.point, () => json(placeBody(place)));
    const why = `${extra === 'county' ? "This spot isn't inside a city, so it goes to the county. " : ''}Fixline doesn't know ${where}'s own category names. Pick the closest one when you file.`;
    assert.equal(screen.card(), `Routed to ${where} Streets and sidewalks ${why} Fixline can't check for open reports in ${where}.`);
    assert.equal(footerOf(screen), `${sentence(where)} ${copy} ${link} ${HINT}`);
    assert.equal(heightOf(screen.html(), copy), '52', 'Copy details stays the primary button');
    assert.equal(said.at(-1), `Routed to ${where}. Fixline can't check for open reports in ${where}.`);
    assert.doesNotMatch(screen.text(), /doesn't have a reporting link|Call (?!911)\d/);
    if (filing.app) {
      assert.ok(!everything(screen).some((line) => line.includes(filing.app)), filing.app);
    }
    await screen.press(link);
    assert.deepEqual(opened, [filing.url]);
    assert.deepEqual(requests.map((request) => request.path), ['/classify', '/context'], 'nothing goes to the place itself');
  });
}

const SAN_JOSE = { point: { lat: 37.3382, lng: -121.8863 }, kind: 'ca_city', name: 'San Jose', county: 'Santa Clara' };
const pick = async (screen, name) => {
  await screen.press('Change category');
  if (screen.has('Something else, See all 17 categories')) {
    await screen.press('Something else, See all 17 categories');
  }
  await screen.press(screen.names().find((label) => label.startsWith(name)));
  await screen.press('Use this category');
};

test("the page sentence follows the resident's own pick: Modesto with a pothole, then graffiti, then a pothole again", async (t) => {
  const screen = await open(t, PLACES.Modesto.point, () => json(placeBody(PLACES.Modesto)));
  const rest = `Copy details for the city Open Modesto's report page ${HINT}`;
  assert.equal(footerOf(screen), `${askPage('Modesto')} ${rest}`);
  for (const [name, sentence] of [['Graffiti', onPage], ['Pothole', askPage], ['Dumped garbage', onPage], ['Streetlight', askPage]]) {
    said.length = 0;
    await pick(screen, name);
    assert.equal(footerOf(screen), `${sentence('Modesto')} ${rest}`, name);
    assert.deepEqual(said, ["Routed to Modesto. Fixline can't check for open reports in Modesto."], `${name}: what is spoken stays as it was`);
  }
});

test('a kind of problem nobody looked for: San Jose, whose page named all four, with a tree problem', async (t) => {
  const screen = await open(t, SAN_JOSE.point, () => json(placeBody(SAN_JOSE)));
  assert.ok(footerOf(screen).startsWith(`${onPage('San Jose')} `), footerOf(screen));
  await pick(screen, 'Tree problem');
  assert.equal(footerOf(screen), `${askPage('San Jose')} Copy details for the city Open San Jose's report page ${HINT}`);
});

test('all 12 places and all 17 categories: the app sends the resident to the page only for a kind that page named', async () => {
  const { noReportText } = await appModule('cityService.ts');
  const kinds = { pavement_defect: 'pothole', streetlight: 'streetlight', graffiti: 'graffiti', garbage_debris: 'dumping' };
  const places = contract('jurisdictions/ca_generic.json').places.filter((one) => one.takes);
  const labels = contract('categories.json').classes.map((entry) => entry.label);
  assert.deepEqual([places.length, labels.length], [12, 17]);
  assert.ok(Object.keys(kinds).every((label) => labels.includes(label)));
  let sure = 0;
  for (const one of places) {
    const place = { point: PLACES.Oakland.point, kind: one.kind === 'city' ? 'ca_city' : 'ca_unincorporated', name: one.name, county: one.name };
    const body = placeBody(place);
    assert.deepEqual(body.filing.takes, one.takes, one.name);
    for (const label of labels) {
      const named = one.takes.includes(kinds[label]);
      sure += named ? 1 : 0;
      assert.equal(noReportText(body, place.point, false, label), (named ? onPage : askPage)(placeName(place)), `${one.name}, ${label}`);
    }
    assert.equal(noReportText(body, place.point, false, null), askPage(placeName(place)), `${one.name}: with no category, it only asks`);
  }
  assert.equal(sure, places.reduce((sum, one) => sum + one.takes.length, 0));
});

test('a link without the record of what its page takes is never opened, from an older server or a thin record', async (t) => {
  const { filing } = placeBody(PLACES.Oakland);
  for (const [name, takes] of [['no record', undefined], ['one kind of problem', ['graffiti']], ['no kind of problem', []], ['a record that is not a list', 'pothole, graffiti']]) {
    await t.test(name, async (one) => {
      const screen = await open(one, PLACES.Oakland.point, () => json(placeBody(PLACES.Oakland, { filing: { ...filing, takes } })));
      assert.ok(screen.text().includes("Fixline doesn't have a reporting link for Oakland."), screen.text());
      assert.ok(!screen.names().some((label) => /^Open /.test(label)), JSON.stringify(screen.names()));
    });
  }
  await t.test('an http page', async (one) => {
    const screen = await open(one, PLACES.Oakland.point, () => json(placeBody(PLACES.Oakland, { filing: { ...filing, url: 'http://crmweb.riversideca.gov/' } })));
    assert.ok(!screen.names().some((label) => /^Open /.test(label)));
  });
});

test('Copy details is one button from the first frame to the last, and Copied survives the answer', async (t) => {
  for (const place of [PLACES.Oakland, PLACES['unincorporated Alameda County']]) {
    await t.test(placeName(place), async (one) => {
      const waiting = [];
      const screen = await open(one, place.point, () => new Promise((resolve) => waiting.push(resolve)));
      const button = screen.idOf(COPY);
      await screen.tap(COPY);
      waiting[0](json(placeBody(place)));
      await screen.settle();
      assert.ok(/ (?:directly|page)\. Copied /.test(footerOf(screen)), footerOf(screen));
      await screen.hear();
      await screen.hear();
      const settled = place.kind === 'ca_unincorporated' ? 'Copy details for the county' : 'Copy details for the city';
      assert.equal(screen.idOf(settled), button, 'the same button');
    });
  }
});

test('near a city line the card asks the resident to check the place, and away from one it does not', async (t) => {
  for (const [name, near] of [['Daly City', true], ['Oakland', false]]) {
    await t.test(name, async (one) => {
      const screen = await open(one, PLACES[name].point, () => json(placeBody(PLACES[name])));
      assert.equal(screen.text().includes(`This spot is close to a boundary. Check that ${name} is right before you file.`), near);
      assert.ok(!said.some((line) => line.includes('boundary')));
    });
  }
  await t.test('the three cities keep their screens, even at a line', async (one) => {
    const body = { ...contract('examples/context.response.la.json'), label: LABEL };
    const screen = await open(one, { lat: 34.0537, lng: -118.2428 }, () => json({ ...body, jurisdiction: { ...body.jurisdiction, near_boundary: true } }));
    assert.ok(!screen.text().includes('close to a boundary'));
  });
});

test('just past the state line, where the coarse outline still lets a point through: Outside California, one line, and no link', async (t) => {
  const screen = await open(t, { lat: 38.96, lng: -119.943 }, () => json(placeBody(PLACES['just past the Nevada line'])));
  assert.equal(screen.card(), "Routed to Outside California Streets and sidewalks Fixline can't check for open reports here.");
  assert.equal(footerOf(screen), `Fixline only knows where to report problems in California. Copy details ${HINT}`);
  assert.equal(heightOf(screen.html(), COPY), '52', 'Copy details is the primary button');
  assert.deepEqual(said, ['Pothole or street pavement damage, 81 percent confident.', "Fixline can't check for open reports here. Fixline only knows where to report problems in California."]);
  assert.ok(!screen.names().some((label) => /^(Open|Call) /.test(label)));
});

for (const [name, place, context, copy, routed] of [
  ['a city', PLACES.Fresno, () => json(placeBody(PLACES.Fresno)), 'Copy details for the city', 'Fresno'],
  ["a city whose own report page is in the server's pack", PLACES.Oakland, () => json(placeBody(PLACES.Oakland)), 'Copy details for the city', 'Oakland'],
  ['a county', PLACES['unincorporated Alameda County'], () => json(placeBody(PLACES['unincorporated Alameda County'])), 'Copy details for the county', 'Alameda County'],
  ['outside California', PLACES['just past the Nevada line'], () => json(placeBody(PLACES['just past the Nevada line'])), COPY, 'Outside California'],
  ['a failed lookup', PLACES.Oakland, () => json({ detail: 'x' }, 500), COPY, 'City or county not found'],
]) {
  test(`${name}: Why this route opens with its five rows, and Copy details puts the category, the location and the note on the clipboard, and no agency or link`, async (t) => {
    const screen = await open(t, place.point, context);
    assert.ok(screen.text().includes(`Routed to ${routed} `), screen.text());
    const rows = () => screen.names().filter((label) => /^(Category|Confidence|Cross-check|Override|Location): /.test(label));
    assert.deepEqual(rows(), [], 'closed at first');
    await screen.press('Why this route');
    const evidence = [
      'Category: Pothole or street pavement damage, image model',
      'Confidence: 0.81, ≥ 0.55 floor',
      'Cross-check: Not run, Claude checks only when it writes a report',
      'Override: None, you kept the model pick',
      'Location: Phone location, 200 Main St',
    ];
    assert.deepEqual(rows(), evidence);
    assert.ok(screen.text().includes('Location Phone location 200 Main St'), screen.text());

    const at = `Location: 200 Main St (${place.point.lat.toFixed(5)}, ${place.point.lng.toFixed(5)})\nNote: By the gate`;
    await screen.press(copy);
    assert.deepEqual(copied, [`Category: Pothole or street pavement damage\n${at}`]);

    await screen.press('Change category');
    await screen.press('Something else, See all 17 categories');
    await screen.press(screen.names().find((label) => label.startsWith('Graffiti')));
    await screen.press('Use this category');
    await screen.press('Why this route');
    assert.deepEqual(rows(), ['Category: Graffiti, your pick', "Confidence: n/a, not in the model's top 3", evidence[2], "Override: Yes, model's top guess: pothole or street pavement damage", evidence[4]]);
    await screen.press(copy);
    assert.deepEqual(copied.slice(1), [`Category: Graffiti\n${at}`], 'the category the resident chose, as the picker says');
    assert.deepEqual(opened, []);
  });
}

test('the server cannot turn a written report, a city count or a fix time on for a place outside the three cities', async (t) => {
  const { answerFor, offersReport } = await appModule('cityService.ts');
  const la = contract('examples/context.response.la.json');
  const body = placeBody(PLACES.Oakland, { report_writer_on: true, nearby_checked: true, nearby_open: contract('examples/context.response.json').nearby_open, fix_time: la.fix_time, request_type: la.request_type });
  assert.equal(offersReport(body, PLACES.Oakland.point), false);
  assert.deepEqual([answerFor(body).nearby_open, answerFor(body).fix_time, answerFor(body).nearby_checked, answerFor(body).request_type, answerFor(body).report_writer_on], [[], null, false, null, false]);
  assert.equal(answerFor(la), la, 'an answer for one of the three cities is used as it came');
  const screen = await open(t, PLACES.Oakland.point, () => json(body));
  assert.equal(screen.card(), "Routed to Oakland Streets and sidewalks Fixline doesn't know Oakland's own category names. Pick the closest one when you file. Fixline can't check for open reports in Oakland.");
  assert.ok(!screen.has('Write my report'));
  assert.equal(requests.filter((request) => request.path === '/report').length, 0);
});
