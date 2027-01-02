import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React, { cloneElement, createElement } from 'react';
import ts from 'typescript';
import { appModule, stubModule } from './appModules.mjs';
import { LINK, assertLinkInBar } from './linkInBar.mjs';
import { labels, liveApp, renderApp, shownText } from './renderApp.mjs';

const example = (name) => JSON.parse(readFileSync(new URL(`../../contracts/examples/${name}`, import.meta.url), 'utf8'));
const pack = (id) => JSON.parse(readFileSync(new URL(`../../contracts/jurisdictions/${id}.json`, import.meta.url), 'utf8'));
const flat = (style) => (Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : style || {});

const said = [];
const opened = [];
const copied = [];
const photoReads = [];
const drawn = [];
let go = null;
let first = null;
const base = globalThis.__appStubs['react-native'];
stubModule('react-native', {
  ...base,
  Text: (props) => {
    drawn.push([props.children].flat().join(''));
    return cloneElement(base.Text(props), { 'data-text-align': flat(props.style).textAlign, 'data-ink': flat(props.style).color });
  },
  Pressable: (props) => cloneElement(base.Pressable(props), { 'data-disabled': props.disabled ? 'true' : undefined }),
  Linking: { openURL: (url) => opened.push(url) },
  AccessibilityInfo: {
    ...base.AccessibilityInfo,
    announceForAccessibility: (line) => said.push(line),
    announceForAccessibilityWithOptions: (line) => said.push(line),
  },
});
stubModule('react-native-safe-area-context', { SafeAreaView: (props) => createElement('div', {}, props.children) });
stubModule('expo-clipboard', { setStringAsync: async (text) => copied.push(text) });
stubModule('expo-file-system', {
  File: class extends Blob {
    constructor(uri) {
      super([uri]);
    }
  },
});
stubModule('expo-router', {
  ...globalThis.__appStubs['expo-router'],
  router: { navigate() {}, back() {}, canGoBack: () => false },
  useLocalSearchParams: () => {
    const [handoff, setHandoff] = React.useState(first);
    go = setHandoff;
    return { handoff };
  },
});
stubModule('../photo', {
  holdPhoto() {},
  endFlow() {},
  finishPhoto() {},
  discardPhoto() {},
  preparePhoto: async (uri, key) => ({
    uri: `${uri}.resized`,
    key,
    get base64() {
      photoReads.push(uri);
      return 'QUJD';
    },
  }),
});
const { httpApi } = await appModule('api/http.ts');
stubModule('../api', { ...(await appModule('api/types.ts')), api: httpApi('https://api.test.invalid'), usingMock: false });

const { handOff } = await appModule('handoff.ts');
const { offersReport } = await appModule('cityService.ts');
const { cityAt } = await appModule('place.ts');
const texts = await import('../src/a11yText.ts');

const CLASSIFIED = example('classify.response.json');
const LABEL = CLASSIFIED.top_k[0].label;
const POINTS = { sf: { lat: 37.7614, lng: -122.4313 }, la: { lat: 34.0537, lng: -118.2428 }, sd: { lat: 32.7157, lng: -117.1611 }, daly: { lat: 37.73, lng: -122.47 }, border: { lat: 32.5424, lng: -117.03 } };
const NAMES = { sf: 'San Francisco', la: 'Los Angeles', sd: 'San Diego' };
const NEARBY = example('context.response.json').nearby_open;
const HINT = 'We never file for you.';
const CHECKING = 'Checking open city reports nearby…';
const COPY = 'Copy details for the city';
const PLAIN = 'Copy details';
const WRITES = 'Claude writes it in English, with an English copy for the city.';
const CITIES = [
  { id: 'la', place: 'Los Angeles', channel: 'MyLA311', url: 'https://myla311.lacity.gov', call: 'Call 311, Inside Los Angeles', called: 'Call 311 Inside Los Angeles' },
  { id: 'sd', place: 'San Diego', channel: 'Get It Done', url: 'https://www.sandiego.gov/get-it-done', call: null, called: '' },
];

function cityBody(id, { on, found = 1, checked = true, label = LABEL } = {}) {
  const data = pack(id);
  const entry = data.types[label];
  const line = data.channels.phone.find((one) => one.reports_for === 'all');
  return {
    label,
    address: null,
    nearby_open: checked ? NEARBY.slice(0, found) : [],
    nearby_checked: checked,
    fix_time: null,
    data_as_of: new Date().toISOString().slice(0, 19),
    jurisdiction: { id, kind: 'adapter_city', name: NAMES[id], county: NAMES[id], near_boundary: false },
    request_type: entry ? { name: entry.request_type[0], department: entry.department[0] ?? null, authority_group: 'streets', live_check: entry.live_check } : null,
    filing: { name: data.channels.web.name, url: data.channels.web.url, phone: line?.number ?? null, ...(line ? { phone_label: line.label } : {}), app: null, verified_on: data.last_verified },
    pack_version: data.pack_version,
    ...(on === undefined ? {} : { report_writer_on: on }),
  };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const requests = [];
let answer = {};
globalThis.fetch = async (url, init = {}) => {
  const path = new URL(url).pathname;
  requests.push({ path, body: init.body });
  assert.ok(answer[path], `unexpected request to ${path}`);
  return answer[path]();
};

const settle = async () => {
  for (let i = 0; i < 12; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

const token = (where) => handOff({ uri: 'file:///photo.jpg', key: where, language: 'en', note: 'By the gate', ...(POINTS[where] ?? {}), address: '200 Main St', source: POINTS[where] ? 'gps' : 'typed' });

async function open(t, where, context, more = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  for (const list of [said, opened, copied, photoReads, requests, drawn]) {
    list.length = 0;
  }
  answer = { '/classify': () => json(CLASSIFIED), '/context': context, ...more };
  first = token(where);
  const live = await liveApp('app/result.tsx', 'default');
  t.after(() => live.unmount());
  const hear = async () => {
    await settle();
    for (let step = 0; step < 8; step += 1) {
      t.mock.timers.tick(250);
    }
    await settle();
  };
  await hear();
  return {
    hear,
    soon: settle,
    idOf: (label) => live.idOf(label),
    async tap(label) {
      live.press(label);
      await settle();
    },
    html: () => live.html(),
    text: () => shownText(live.html()),
    has: (label) => live.idOf(label) !== null,
    footer: () => {
      const html = live.html();
      const at = html.lastIndexOf('data-label="Change category"');
      assert.ok(at > 0, 'the evidence table ends with Change');
      return shownText(html.slice(html.indexOf('</span>', at)));
    },
    async press(label) {
      const html = live.html();
      const at = html.indexOf(`data-label="${label}"`);
      if (at >= 0) {
        assert.doesNotMatch(html.slice(at, html.indexOf('>', at)), /data-disabled/, `${label} is disabled`);
      }
      live.press(label);
      await hear();
    },
    async goTo(place) {
      go(token(place));
      await hear();
    },
  };
}

const heights = (html, label) => html.match(new RegExp(`data-label="${label}"[^>]*data-minh="(\\d+)"`))?.[1];
const reports = () => requests.filter((request) => request.path === '/report').length;
const RADIOS = ['Same issue, add mine', 'Different, file anyway'];
const TICK = 'File without the check. I accept this may duplicate an open report.';

function footerOf(screen) {
  assertLinkInBar(screen.html(), 'the 911 link');
  return screen.footer();
}

function assertNoReport(screen, city, line, why) {
  assert.equal(footerOf(screen), [line, 'Copy details for the city', `Open ${city.channel}`, city.called, HINT].filter(Boolean).join(' '), why);
  for (const label of ['Write my report', ...RADIOS, TICK]) {
    assert.ok(!screen.has(label), `${why}: no "${label}"`);
  }
  assert.doesNotMatch(screen.text(), /Claude writes it in|Tick the box|Say whether yours/, why);
  const html = screen.html();
  assert.equal(heights(html, 'Copy details for the city'), '52', `${why}: Copy details is the primary button`);
  assert.equal(heights(html, `Open ${city.channel}`), '48', `${why}: Open stays secondary`);
  const tag = (text) => {
    const at = html.indexOf(text.replace(/'/g, '&#x27;'));
    return html.slice(html.lastIndexOf('<span', at), at);
  };
  assert.doesNotMatch(tag(line), /data-text-align/, `${why}: the line is left aligned`);
  assert.match(tag(line), /data-ink="#[0-9A-Fa-f]+"/, `${why}: the line has its own ink`);
  assert.match(tag(HINT), /data-text-align="center"/, `${why}: the hint is centered`);
}

async function assertNothingSent(screen, city, why) {
  await screen.press('Copy details for the city');
  assert.equal(copied.length, 1, why);
  assert.match(copied[0], new RegExp(`^Category: Pothole or street pavement damage\\n${city.channel} category: `));
  assert.match(copied[0], /Note: By the gate$/);
  await screen.press(`Open ${city.channel}`);
  if (city.called) {
    await screen.press(city.call);
  }
  assert.equal(opened[0], city.url);
  assert.equal(reports(), 0, `${why}: nothing goes to /report`);
  assert.deepEqual(photoReads, [], `${why}: the photo is never read for a report`);
  assert.deepEqual([...new Set(requests.map((request) => request.path))].sort(), ['/classify', '/context'], why);
}

const off = (city) => `Fixline can't write reports for ${city.place} yet. Copy the details and file them with ${city.channel}.`;
const retry = (city) => `Retry the check above, or copy the details and file them with ${city.channel}.`;

for (const city of CITIES) {
  for (const [name, on] of [['no', false], ['no answer (an older server)', undefined], ['an answer that is not a boolean', 'yes']]) {
    test(`${city.place}, ${name}: the line, Copy details as the primary button, Open, Call and 911, and no request to /report`, async (t) => {
      const screen = await open(t, city.id, () => json(cityBody(city.id, { on })));
      assertNoReport(screen, city, off(city), name);
      assert.match(screen.text(), /Open report within 75 m Nearest 38 m, newest filed 2 days ago, last 30 days 1/, 'the count row stays');
      assert.equal(said.at(-1), `1 open report within 75 m. ${off(city)}`, 'the count is spoken without the choice, then the line that says no report is written here (S11)');
      assert.equal(said.filter((line) => /can't write/.test(line)).length, 1, 'once');
      assert.ok(!said.some((line) => /Choose|tick the box/.test(line)), JSON.stringify(said));
      await screen.press('Why this route');
      assert.ok(labels(screen.html()).includes('Cross-check: Not run, Claude checks only when it writes a report'));
      assert.match(screen.text(), /Cross-check Not run Claude checks only when it writes a report –/);
      await assertNothingSent(screen, city, name);
    });
  }

  test(`${city.place}, yes: the San Francisco layout, with the choice first and one report sent when asked`, async (t) => {
    const where = cityBody(city.id);
    const report = { ...example('report.response.la.json'), jurisdiction: where.jurisdiction, filing: where.filing };
    const screen = await open(t, city.id, () => json(cityBody(city.id, { on: true })), { '/report': () => json(report) });
    assert.equal(footerOf(screen), ['Write my report', 'Say whether yours is the same issue first.', 'Copy details for the city', `Open ${city.channel}`, city.called].filter(Boolean).join(' '));
    assert.equal(heights(screen.html(), 'Copy details for the city'), '48', 'Copy details is secondary again');
    assert.equal(said.at(-1), '1 open report within 75 m. Choose Same issue or Different.');
    await screen.press('Why this route');
    assert.ok(labels(screen.html()).includes('Cross-check: Pending, Claude checks it when writing'));
    await screen.press('Different, file anyway');
    assert.ok(footerOf(screen).includes(` Write my report ${WRITES} ${COPY} `), 'the hint promises the report, as in San Francisco');
    await screen.press('Write my report');
    assert.equal(reports(), 1);
    assert.equal(photoReads.length, 1, 'the photo is read once, for the report the resident asked for');
    assert.equal(JSON.parse(requests.at(-1).body).image_b64, 'QUJD');
    assert.ok(screen.has('Copy report'));
    for (const label of RADIOS) {
      assert.ok(screen.has(label), `"${label}" stays once the report is written`);
    }
  });

  test(`${city.place}, the check is loading: the no-report layout from the start, with the checking line first`, async (t) => {
    const screen = await open(t, city.id, () => new Promise(() => {}));
    assertNoReport(screen, { ...city, called: '' }, CHECKING, 'loading');
    assert.doesNotMatch(screen.text(), /can't write reports|Retry the check above/);
    assert.deepEqual([...said].sort(), ['Checking open city reports within 75 m.', `Pothole or street pavement damage, 81 percent confident. Routed to ${city.place}.`], 'today\'s two lines and nothing more');
    await screen.press('Why this route');
    assert.ok(labels(screen.html()).includes('Cross-check: Not run, Claude checks only when it writes a report'));
    await screen.press('Copy details for the city');
    assert.equal(reports(), 0);
    assert.deepEqual(photoReads, []);
  });

  test(`${city.place}: no frame on the way to a no draws the report button, its hint or the choice, and none before the answer says it can't`, async (t) => {
    let before = null;
    const screen = await open(t, city.id, () => {
      before = [...drawn];
      return json(cityBody(city.id, { on: false }));
    });
    await screen.hear();
    assert.ok(before.length > 0 && drawn.length > before.length);
    assert.ok(drawn.includes(CHECKING) && drawn.includes(off(city)));
    assert.deepEqual(drawn.filter((line) => /^Write my report$|Claude writes it in|Say whether yours|^Same issue|^Different/.test(line)), []);
    assert.deepEqual(before.filter((line) => /can't write reports|Retry the check above/.test(line)), []);
    assert.ok(before.includes(HINT) && before.includes(LINK), 'the hint and the 911 link are there while it loads');
  });

  for (const [name, body, line, spoken] of [
    ['a no', { on: false }, off(city), `1 open report within 75 m. ${off(city)}`],
    ['a failed check', { on: false, checked: false }, retry(city), `Duplicate check failed. ${retry(city)}`],
  ]) {
    test(`${city.place}: Copy details is one and the same button from loading to ${name}, so Copied stays and nothing extra is spoken`, async (t) => {
      const waiting = [];
      const screen = await open(t, city.id, late(waiting));
      const button = screen.idOf(COPY);
      assert.ok(button);
      await screen.tap(COPY);
      assert.equal(copied.length, 1);
      assert.equal(screen.idOf(`Copied. ${COPY}`), button);
      const before = said.length;
      waiting[0](cityBody(city.id, body));
      await screen.soon();
      assert.equal(footerOf(screen), [line, 'Copied', `Open ${city.channel}`, city.called, HINT].filter(Boolean).join(' '), 'Copied is still showing');
      assert.equal(screen.idOf(`Copied. ${COPY}`), button, 'the same button, now settled');
      await screen.hear();
      await screen.hear();
      assert.equal(screen.idOf(COPY), button, 'and still the same once Copied has gone');
      assert.deepEqual(said.slice(before), [spoken]);
      if (screen.has('Retry check')) {
        await screen.tap('Retry check');
        assert.ok(footerOf(screen).startsWith(`${CHECKING} ${COPY} `));
        assert.equal(screen.idOf(COPY), button, 'and while it checks again');
      }
    });
  }

  for (const [name, fail, note] of [
    ['a dropped connection', () => Promise.reject(new TypeError('Network request failed')), 'Network request failed'],
    ['a 500', () => json({ detail: 'x' }, 500), 'The server returned 500'],
    ['a 429', () => json({ error: 'rate_limited', detail: 'x' }, 429), 'The server returned 429'],
    ['an unchecked answer that says no', () => json(cityBody(city.id, { on: false, checked: false })), null],
    ['an unchecked answer with no field', () => json(cityBody(city.id, { checked: false })), null],
    ['a body that does not fit the point, even one that says yes', () => json({ ...example('context.response.json'), report_writer_on: true }), ''],
  ]) {
    test(`${city.place}, the check failed with ${name}: Retry stays, and the line says to retry or copy`, async (t) => {
      const answers = [fail, () => json(cityBody(city.id, { on: true, found: 0 }))];
      const screen = await open(t, city.id, () => answers.shift()());
      const known = { ...city, called: note === null ? city.called : '' };
      assertNoReport(screen, known, retry(city), name);
      assert.ok(screen.has('Retry check'));
      assert.match(screen.text(), /Duplicate check failed Retry check Couldn't check for open reports nearby.*Neighbors may already have reported this\./);
      if (note) {
        assert.ok(screen.text().includes(`(${note}`), 'the reason stays');
      }
      assert.equal(said.at(-1), `Duplicate check failed. ${retry(city)}`);
      await assertNothingSent(screen, known, name);
      await screen.press('Retry check');
      assert.ok(screen.has('Write my report'), 'a retry that brings a yes brings the San Francisco layout, with no new build');
      assert.doesNotMatch(screen.text(), /Retry the check above|We never file for you/);
      assert.equal(reports(), 0);
    });
  }

  test(`${city.place}, yes but the city data failed: the server's answer wins, so the tick box and Write my report are there`, async (t) => {
    const screen = await open(t, city.id, () => json(cityBody(city.id, { on: true, checked: false })), { '/report': () => json({ error: 'report_unavailable', detail: 'x' }, 503) });
    assert.ok(screen.has(TICK) && screen.has('Retry check') && screen.has('Write my report'));
    assert.match(footerOf(screen), /^Write my report Tick the box above to file without the check\./);
    assert.equal(said.at(-1), 'Duplicate check failed. Retry the check, or tick the box to file without it.');
    await screen.press(TICK);
    await screen.press('Write my report');
    assert.equal(reports(), 1);
  });

  test(`${city.place}, yes, but /report answers not yet: the line that says so is final, whatever the category`, async (t) => {
    const screen = await open(t, city.id, () => json(cityBody(city.id, { on: true, found: 0 })), {
      '/report': () => json({ error: 'report_unavailable', detail: 'the report writer is not yet available for this city' }, 503),
    });
    await screen.press('Write my report');
    assert.ok(screen.text().includes(`Couldn't write the report ${off(city)}`));
    assert.ok(!screen.has('Write my report') && !screen.has('Try again'));
    assert.equal(footerOf(screen), [`Couldn't write the report ${off(city)}`, COPY, `Open ${city.channel}`, city.called, HINT].filter(Boolean).join(' '), 'and the 911 link is in the bar');
    assert.equal(said.filter((line) => /danger|911/.test(line)).length, 0, 'and it is not spoken by itself');
    assert.equal(reports(), 1);
    await pickSidewalk(screen);
    assert.equal(footerOf(screen), [off(city), COPY, `Open ${city.channel}`, city.called, HINT].filter(Boolean).join(' '), 'the answer is about the city, so another category changes nothing, and the 911 link stays in the bar (#242)');
    assert.equal(reports(), 1);
  });

  test(`${city.place}, yes, but the writer is down: Try again stays`, async (t) => {
    const screen = await open(t, city.id, () => json(cityBody(city.id, { on: true, found: 0 })), {
      '/report': () => json({ error: 'report_unavailable', detail: 'the report writer is unavailable' }, 503),
    });
    await screen.press('Write my report');
    assert.ok(footerOf(screen).includes(` yourself. Try again ${WRITES} ${COPY} `));
    assert.ok(!screen.text().includes(HINT) && footerOf(screen));
  });

  test(`${city.place}, a kind of problem with no live check: the neutral line stays, then the writer line`, async (t) => {
    const unchecked = { ...cityBody(city.id, { on: false, checked: false }), request_type: { name: 'x', department: null, authority_group: 'streets', live_check: false } };
    const screen = await open(t, city.id, () => json(unchecked));
    assertNoReport(screen, city, off(city), 'no live check');
    assert.ok(screen.text().includes(`Fixline can't check open city reports for this kind of problem in ${city.place}.`));
    assert.ok(!screen.has('Retry check'));
    assert.equal(said.at(-1), `Fixline can't check open city reports for this kind of problem in ${city.place}. ${off(city)}`, 'both lines are spoken once, together');
  });
}

test("San Francisco: yes and no answer both keep the same screen, word for word, with the 911 link in the bar", async (t) => {
  const v1 = Object.fromEntries(Object.entries(example('context.response.json')).filter(([key]) => key !== 'report_writer_on'));
  for (const body of [v1, { ...v1, report_writer_on: true }, cityBody('sf', {}), cityBody('sf', { on: true })]) {
    await t.test(JSON.stringify([body.jurisdiction?.id ?? 'v1', body.report_writer_on ?? null]), async (one) => {
      const screen = await open(one, 'sf', () => json(body), { '/report': () => json(example('report.response.json')) });
      assert.equal(footerOf(screen), `Write my report Say whether yours is the same issue first. Copy details for the city Open sf311.org`);
      assert.equal(heights(screen.html(), 'Copy details for the city'), '48');
      assert.equal(said.at(-1), '1 open report within 75 m. Choose Same issue or Different.');
      assert.doesNotMatch(screen.text(), /If someone is in danger/);
      await screen.press('Same issue, add mine');
      assert.match(footerOf(screen), /^Write my report Claude writes it in English, with an English copy for the city\./);
      await screen.press('Write my report');
      assert.equal(reports(), 1);
      assert.match(JSON.parse(requests.at(-1).body).user_note, /Same problem as open case/);
    });
  }
});

test('San Francisco, no: no report is offered there either, and nothing is sent', async (t) => {
  const screen = await open(t, 'sf', () => json(cityBody('sf', { on: false })));
  assert.equal(
    footerOf(screen),
    `Fixline can't write reports for San Francisco yet. Copy the details and file them with SF311. Copy details for the city Open sf311.org ${HINT}`,
  );
  assert.ok(![...RADIOS, TICK, 'Write my report'].some((label) => screen.has(label)));
  assert.equal(said.at(-1), "1 open report within 75 m. Fixline can't write reports for San Francisco yet. Copy the details and file them with SF311.");
  await screen.press('Copy details for the city');
  assert.equal(reports(), 0);
  assert.deepEqual(photoReads, []);
});

test('San Francisco, yes, but /report answers not yet: the same line as no, and no Try again, which could only fail again (#242)', async (t) => {
  const screen = await open(t, 'sf', () => json(cityBody('sf', { on: true, found: 0 })), {
    '/report': () => json({ error: 'report_unavailable', detail: 'the report writer is not yet available for this city' }, 503),
  });
  await screen.press('Write my report');
  assert.equal(
    footerOf(screen),
    `Couldn't write the report Fixline can't write reports for San Francisco yet. Copy the details and file them with SF311. Copy details for the city Open sf311.org ${HINT}`,
  );
});

test("San Francisco, yes, but /report is down: today's screen, with the 911 link in the bar", async (t) => {
  const screen = await open(t, 'sf', () => json(cityBody('sf', { on: true, found: 0 })), { '/report': () => json({ error: 'report_unavailable', detail: 'the report writer is unavailable' }, 503) });
  await screen.press('Write my report');
  assert.equal(
    footerOf(screen),
    `Couldn't write the report The report writer isn't available right now. Your photo, category and choices are kept. Try again, or copy the details and file them on sf311.org yourself. Try again ${WRITES} ${COPY} Open sf311.org`,
  );
});

test("San Francisco, loading and failed: today's button, tick box and words stay", async (t) => {
  await t.test('loading', async (one) => {
    const screen = await open(one, 'sf', () => new Promise(() => {}));
    assert.equal(footerOf(screen), `Write my report ${CHECKING} Copy details for the city Open sf311.org`);
    assert.match(screen.html(), /data-label="Write my report"[^>]*data-disabled="true"/);
  });
  await t.test('failed', async (one) => {
    const screen = await open(one, 'sf', () => Promise.reject(new TypeError('Network request failed')), { '/report': () => json(example('report.response.json')) });
    assert.equal(footerOf(screen), `Write my report Tick the box above to file without the check. Copy details for the city Open sf311.org`);
    assert.equal(said.at(-1), 'Duplicate check failed. Retry the check, or tick the box to file without it.');
    await screen.press(TICK);
    await screen.press('Write my report');
    assert.equal(reports(), 1);
    assert.match(JSON.parse(requests.at(-1).body).user_note, /Not checked against open city reports\./);
  });
});

test('a typed San Francisco address with no map point asks for no check and still offers the report', async (t) => {
  const screen = await open(t, 'typed', () => assert.fail('no point, no check'), { '/report': () => json(example('report.response.json')) });
  assert.equal(footerOf(screen), `Write my report No map point, so open city reports were not checked. Copy details for the city Open sf311.org`);
  await screen.press('Write my report');
  assert.equal(reports(), 1);
});

function otherPlace(place, name, more = {}) {
  return {
    ...example('context.response.ca_generic.json'),
    report_writer_on: false,
    label: LABEL,
    jurisdiction: { id: 'ca_generic', kind: 'ca_city', name: place, county: 'San Mateo', near_boundary: true },
    filing: { name, url: 'https://city.test.invalid/', phone: null, app: null, verified_on: null },
    ...more,
  };
}

const LIVE_TYPE = { request_type: { name: 'x', department: null, authority_group: 'streets', live_check: true } };

test("a point the app counts as one of its cities but the server places in another: the server decides, nothing is checked there, so nothing fails, and no link or report is offered", async (t) => {
  for (const [where, place] of [['daly', 'Daly City'], ['la', 'Fontana']]) {
    for (const [state, more] of [['no', {}], ['a type marked as checked', LIVE_TYPE], ['a yes', { report_writer_on: true }], ['city data that is not its own', { nearby_checked: true, nearby_open: NEARBY, fix_time: example('context.response.la.json').fix_time }]]) {
      await t.test(`${place}, ${state}`, async (one) => {
        const screen = await open(one, where, () => json(otherPlace(place, place, more)));
        assert.equal(footerOf(screen), `Fixline can't write reports for ${place} yet. Copy the details and report the problem to ${place} directly. ${COPY} ${HINT}`);
        for (const label of ['Retry check', 'Write my report', TICK, ...RADIOS, `Open ${place}`]) {
          assert.ok(!screen.has(label), label);
        }
        assert.doesNotMatch(screen.text(), /Usually fixed in about|within 75 m/);
        assert.equal(said.at(-1), `Routed to ${place}. Fixline can't check for open reports in ${place}.`);
        assert.equal(reports(), 0);
      });
    }
  }
});

test('a point at the border that the app takes for San Diego and the server places outside California: one plain line, Copy details, and no link', async (t) => {
  assert.equal(cityAt(POINTS.border.lat, POINTS.border.lng)?.id, 'sd', 'the app alone says San Diego');
  const outside = {
    ...otherPlace('Outside California', 'Outside California'),
    jurisdiction: { id: 'outside_ca', kind: 'outside_ca', name: 'Outside California', county: null, near_boundary: false },
    filing: { name: 'Outside California', url: null, phone: null, app: null, verified_on: null },
  };
  const waiting = [];
  const screen = await open(t, 'border', late(waiting));
  const button = screen.idOf(COPY);
  waiting[0](outside);
  await screen.hear();
  assert.equal(footerOf(screen), `Fixline only knows where to report problems in California. ${PLAIN} ${HINT}`, 'no city was found, so the button promises none');
  assert.equal(heights(screen.html(), PLAIN), '52');
  assert.ok(button, 'the button was there from the first frame');
  assert.equal(screen.idOf(PLAIN), button, 'one and the same button, before and after');
  assert.doesNotMatch(screen.text().replace(LINK, ''), /can't write reports|Open |Call \d/);
  assert.equal(said.at(-1), "Fixline can't check for open reports here. Fixline only knows where to report problems in California.");
  await screen.press(PLAIN);
  assert.equal(copied[0], 'Category: Pothole or street pavement damage\nLocation: 200 Main St (32.54240, -117.03000)\nNote: By the gate');
  assert.equal(reports(), 0);
  assert.deepEqual(photoReads, []);
});

test('outside California the plain line wins even if the check counts as failed', async (t) => {
  const outside = { id: 'outside_ca', kind: 'outside_ca', name: 'Outside California', county: null, near_boundary: false };
  const screen = await open(t, 'border', () => json(otherPlace('Outside California', 'Outside California', { ...LIVE_TYPE, jurisdiction: outside })));
  assert.equal(footerOf(screen), `Fixline only knows where to report problems in California. ${PLAIN} ${HINT}`);
});

test('outside California, a tap on Copy details just before the answer still reads Copied after it, on the same button', async (t) => {
  const outside = { id: 'outside_ca', kind: 'outside_ca', name: 'Outside California', county: null, near_boundary: false };
  const waiting = [];
  const screen = await open(t, 'border', late(waiting));
  const button = screen.idOf(COPY);
  await screen.tap(COPY);
  waiting[0](otherPlace('Outside California', 'Outside California', { jurisdiction: outside }));
  await screen.soon();
  assert.equal(footerOf(screen), `Fixline only knows where to report problems in California. Copied ${HINT}`);
  await screen.hear();
  await screen.hear();
  assert.equal(screen.idOf(PLAIN), button);
});

function late(waiting) {
  return () => new Promise((resolve) => waiting.push((body) => resolve(json(body))));
}

test('stale answers: San Francisco to Los Angeles and back, with the first answers arriving late, and an old point never decides the new one', async (t) => {
  const waiting = [];
  const screen = await open(t, 'sf', late(waiting));
  assert.equal(waiting.length, 1);
  assert.ok(screen.has('Write my report'), 'San Francisco offers it while it checks');
  await screen.goTo('la');
  assert.equal(waiting.length, 2);
  assert.ok(!screen.has('Write my report'), 'Los Angeles waits for its own answer');
  const spoken = said.length;
  waiting[0](cityBody('sf', { on: true }));
  await screen.hear();
  assert.equal(footerOf(screen), `${CHECKING} Copy details for the city Open MyLA311 ${HINT}`, 'the late San Francisco yes opens nothing in Los Angeles');
  assert.equal(said.length, spoken, 'and says nothing');
  waiting[1](cityBody('la', { on: false }));
  await screen.hear();
  assertNoReport(screen, CITIES[0], off(CITIES[0]), 'Los Angeles, its own no');
  await screen.goTo('sf');
  assert.equal(waiting.length, 3);
  assert.equal(footerOf(screen), `Write my report ${CHECKING} Copy details for the city Open sf311.org`, 'the Los Angeles no does not follow the resident back');
  await screen.goTo('la');
  await screen.goTo('sf');
  waiting[3](cityBody('la', { on: false }));
  await screen.hear();
  assert.ok(screen.has('Write my report'), 'a Los Angeles no that lands once the resident is back in San Francisco changes nothing');
  waiting[4](cityBody('sf', { on: true }));
  await screen.hear();
  assert.equal(footerOf(screen), `Write my report Say whether yours is the same issue first. Copy details for the city Open sf311.org`);
  assert.equal(reports(), 0);
});

async function pickSidewalk(screen) {
  await screen.press('Change category');
  await screen.press('Damaged sidewalk, Image model, 0.11');
  await screen.press('Use this category');
}

test('stale answers: after a new category the older check cannot decide the button', async (t) => {
  const waiting = [];
  const screen = await open(t, 'la', late(waiting));
  await pickSidewalk(screen);
  assert.equal(waiting.length, 2);
  waiting[1](cityBody('la', { on: false }));
  await screen.hear();
  waiting[0](cityBody('la', { on: true }));
  await screen.hear();
  assert.ok(!screen.has('Write my report'));
  assert.ok(footerOf(screen).startsWith(off(CITIES[0])));
});

test('a new category in a city that is on takes the button away while it checks again, and brings it back', async (t) => {
  const waiting = [];
  const screen = await open(t, 'la', late(waiting));
  waiting[0](cityBody('la', { on: true, found: 0 }));
  await screen.hear();
  assert.ok(screen.has('Write my report'));
  await pickSidewalk(screen);
  assert.ok(footerOf(screen).startsWith(CHECKING));
  waiting[1](cityBody('la', { on: true, found: 0 }));
  await screen.hear();
  assert.ok(screen.has('Write my report'));
});

test('a field the app does not know, from a newer server, changes nothing on the screen or in what is said', async (t) => {
  for (const [id, on] of [['la', false], ['la', true], ['sd', false], ['sf', true], ['sf', undefined]]) {
    const seen = [];
    for (const extra of [{}, { a_field_from_a_newer_server: { deep: [true] } }]) {
      await t.test(`${id} ${on} ${Object.keys(extra)}`, async (one) => {
        const screen = await open(one, id, () => json({ ...cityBody(id, { on }), ...extra }));
        seen.push([screen.text(), labels(screen.html()), [...said]]);
      });
    }
    assert.deepEqual(seen[0], seen[1], `${id} ${on}`);
  }
});

test('offersReport: outside San Francisco only a yes counts, in San Francisco only a no does, and no point is San Francisco', () => {
  const at = (id, on) => cityBody(id, { on });
  assert.equal(offersReport(at('la', true), POINTS.la), true);
  for (const on of [false, undefined, null, 'true', 1]) {
    assert.equal(offersReport(at('la', on), POINTS.la), false, String(on));
    assert.equal(offersReport(at('sf', on), POINTS.sf), on !== false, String(on));
  }
  for (const id of ['la', 'sd']) {
    assert.equal(offersReport(null, POINTS[id]), false, `${id}, no answer yet or a failed check`);
  }
  assert.equal(offersReport(null, POINTS.sf), true);
  assert.equal(offersReport(null, null), true);
  assert.equal(offersReport(null, { lat: 36.7378, lng: -119.7871 }), false, 'a point in no city the app knows waits for a yes');
  assert.equal(offersReport(at('la', false), POINTS.sf), false, "the server's city decides once it answers");
  assert.equal(offersReport(at('sf', undefined), POINTS.la), true);
});

test('the check speaks of the choice and the tick box only where a report can be written', () => {
  assert.equal(texts.duplicateCheckText(1, false, 75, false), '1 open report within 75 m.');
  assert.equal(texts.duplicateCheckText(5, true, 75, false), '5+ open reports within 75 m.');
  assert.equal(texts.duplicateCheckText(0, false, 75, false), 'No open reports of this kind within 75 m.');
  const no = off(CITIES[0]);
  const again = retry(CITIES[0]);
  assert.equal(texts.duplicateCheckFailedText(again), `Duplicate check failed. ${again}`, 'the line already says to retry, so "Retry the check." is not said as well');
  assert.deepEqual(texts.checkNews({ state: 'ready', count: 2, capped: false }, 75, false, no), { focus: null, speech: [`2 open reports within 75 m. ${no}`] });
  assert.deepEqual(texts.checkNews({ state: 'ready', count: 2, capped: false }, 75, true, no), { focus: 'duplicate', speech: [no] }, 'after Retry the row is read by focus, so only the line is spoken');
  assert.deepEqual(texts.checkNews({ state: 'none', line: 'No check.' }, 75, false, no), { focus: null, speech: [`No check. ${no}`] });
  assert.deepEqual(texts.checkNews({ state: 'none', line: 'No check.' }, 75, true, no), { focus: 'noCheck', speech: [no] });
  assert.deepEqual(texts.checkNews({ state: 'error' }, 75, false, again), { focus: null, speech: [`Duplicate check failed. ${again}`] });
  assert.deepEqual(texts.checkNews({ state: 'error' }, 75, true, again), { focus: 'retry', speech: [`Duplicate check failed. ${again}`] });
  assert.deepEqual(texts.checkNews({ state: 'loading' }, 75, false, no), { focus: null, speech: ['Checking open city reports within 75 m.'] }, 'nothing is said about reports before the check settles');
  assert.equal(texts.retryOrCopyText('Los Angeles', 'MyLA311'), retry(CITIES[0]));
});

test('report_writer_on stays optional in the app type, since an older server sends no answer', () => {
  const path = new URL('../src/api/types.ts', import.meta.url);
  const file = ts.createSourceFile('types.ts', readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
  const found = [];
  const visit = (node) => {
    if (ts.isPropertySignature(node) && node.name.getText(file) === 'report_writer_on') {
      let owner = node.parent;
      while (!ts.isTypeAliasDeclaration(owner)) {
        owner = owner.parent;
      }
      found.push([owner.name.text, !!node.questionToken, node.type.getText(file)]);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.deepEqual(found, [['CityContext', true, 'boolean']]);
});

test('the mock answers as v2.0 ships: yes in San Francisco, no in Los Angeles and San Diego', async () => {
  const { mockApi } = await appModule('api/mock.ts');
  for (const [id, on] of [['sf', true], ['la', false], ['sd', false]]) {
    assert.equal((await mockApi.context(LABEL, POINTS[id])).report_writer_on, on, id);
  }
});

test('render: Add to map at the caller cap looks like a busy map, with Retry and the wait; a refusal gets no Retry (#251)', async () => {
  const draft = {
    category: 'graffiti', display_name: 'Graffiti', agency: 'PW', lat: 37.7651234, lng: -122.4194567, address: null, location_source: 'gps',
    language: 'en', title_en: '', model_label: 'graffiti', confidence: 0.8, chosen_by: 'model', agrees_with_classifier: true, model_version: 'm',
  };
  const run = { started: 0, settled: true, noted: false, key: '', requestId: '0'.repeat(32), wait: '2 hours' };
  const shown = async (state) => {
    const html = await renderApp('components/AddToMap.tsx', 'AddToMap', { draft, state, heard: true, run, onState() {}, onHeard() {}, say() {} });
    return { labels: labels(html), text: shownText(html) };
  };
  const busy = await shown('busy');
  assert.deepEqual(busy.labels, ['Retry add to map']);
  assert.equal(busy.text, `Retry add to map ${texts.mapBusyText('2 hours')}`, 'the wait comes from Retry-After, not an assumed minute');
  const limited = await shown('limited');
  assert.deepEqual(limited.labels, ['Retry add to map'], 'the caller cap keeps Retry, like busy');
  assert.equal(limited.text, `Retry add to map ${texts.mapSaveLimitedText('2 hours')}`);
  assert.deepEqual((await shown('failed')).labels, ['Retry add to map']);
  assert.deepEqual((await shown('rejected')).labels, [], 'a refusal has no Retry');
  assert.deepEqual((await shown('idle')).labels, ['Add to map']);
});

test('render: a busy map and the caller cap show "Retry +1" with the reason in its name and in red under the buttons, and the usual line comes back (#251)', async () => {
  const { readPlaces } = await appModule('mapPlace.ts');
  const realFetch = globalThis.fetch;
  const replies = [];
  globalThis.fetch = async () => replies.shift()();
  const reply = (status, body, headers = {}) => () => ({
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  });
  const settle = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  try {
    const places = readPlaces(JSON.parse(readFileSync(new URL('./fixtures/mapClusters.public.json', import.meta.url), 'utf8')).clusters);
    const cases = [
      [places[0], reply(429, { error: 'rate_limited', detail: 'x' }, { 'retry-after': '7200' }), texts.mapBusyText('2 hours')],
      [places[1], reply(429, { error: 'caller_limited', detail: 'x' }, { 'retry-after': '300' }), texts.plusOneLimitedText('5 minutes')],
    ];
    for (const [place, first, reason] of cases) {
      const id = place.id;
      const live = await liveApp('components/ClusterCard.tsx', 'ClusterCard', { cluster: place, reportId: id, focusKey: 1, onClose() {} });
      const normal = shownText(live.html()).match(/\+1 counts on this map only[^]*$/)?.[0];
      assert.ok(normal, `${id}: the usual line is there first`);
      const plus = labels(live.html()).find((label) => label.endsWith('Plus one: I see the same issue here'));
      replies.push(first, reply(200, { confirmations: 2 }));
      live.press(plus);
      await settle();
      const shown = shownText(live.html());
      assert.ok(labels(live.html()).includes(`Retry +1. ${reason}`), `${id}: the button's name carries the reason`);
      assert.ok(shown.endsWith(`Retry +1 Report it too ${reason}`), `${id}: "Retry +1", and the reason in the line under the buttons: ${shown}`);
      assert.doesNotMatch(shown, /Map busy, retry/);
      live.press(`Retry +1. ${reason}`);
      await settle();
      assert.ok(shownText(live.html()).endsWith(normal), `${id}: once the +1 goes through, the usual line comes back`);
      live.unmount();
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('render: a demo card says demo reports at the top and that Fixline made them up, and has no +1, no +1 count, no Report it too and no line about filing; a real card reads as today (#333)', async () => {
  const { readPlaces } = await appModule('mapPlace.ts');
  const PUBLIC = JSON.parse(readFileSync(new URL('./fixtures/mapClusters.public.json', import.meta.url), 'utf8'));
  const [pothole] = readPlaces(PUBLIC.clusters);
  assert.equal(pothole.confirmations, 1, 'the fixture place has a +1, so both cards could show the count');
  const realNow = Date.now;
  Date.now = () => PUBLIC.now;
  const card = async (place) => {
    const html = await renderApp('components/ClusterCard.tsx', 'ClusterCard', { cluster: place, reportId: `${place.id}-333`, focusKey: 1, onClose() {}, room: null });
    return { html, shown: shownText(html), labels: labels(html) };
  };
  try {
    for (const [count, top, spoken, when, line] of [
      [3, '3 demo reports within 160 m', '3 demo reports within 160 meters', ', first 3 days ago', texts.demoCardText(true)],
      [1, '1 demo report', '1 demo report', ', today', texts.demoCardText(false)],
      [null, 'demo reports', 'demo reports', ', today', texts.demoCardText(true)],
    ]) {
      const where = JSON.stringify(count);
      const demo = await card({ ...pothole, count, latest: { ...pothole.latest, demo: true } });
      assert.ok(demo.shown.startsWith(`${top} `), `${where}: ${demo.shown}`);
      assert.ok(demo.labels.includes(spoken), `${where}: ${demo.labels.join(' | ')}`);
      assert.doesNotMatch([demo.shown, ...demo.labels].join(' | '), /today|yesterday|\bago\b/i, `${where}: a demo report stays for good, so its card has no age (#343)`);
      assert.ok(demo.shown.includes(`Streets and sidewalks ${line} `), `${where}: the line comes right after the title and the kind of work: ${demo.shown}`);
      assert.doesNotMatch(demo.shown, /Same issue\? \+1|\+1 this report|\+1 added|Retry \+1|Saving|Report it too|sf311|To tell the city|counts on this map only|\bfile\b/i, `${where}: ${demo.shown}`);
      assert.ok(!demo.labels.some((label) => /Plus one|\+1|Report it too/.test(label)), `${where}: ${demo.labels.join(' | ')}`);
      assert.doesNotMatch(demo.html, /https?:/, `${where}: no link`);
      const real = await card({ ...pothole, count });
      assert.doesNotMatch(real.shown, /demo|made (?:it|them) up/i, `${where}: ${real.shown}`);
      assert.ok(real.labels.includes(`${spoken}${when}`.replace('demo reports, ', '').replace(' demo ', ' ')), `${where}: ${real.labels.join(' | ')}`);
      assert.ok(real.shown.includes('Report it too'), where);
      assert.ok(real.shown.includes('+1 added once on this map'), `${where}: ${real.shown}`);
      assert.ok(real.shown.endsWith('+1 counts on this map only. To tell the city, file on sf311.org.'), `${where}: ${real.shown}`);
      assert.ok(real.labels.some((label) => label.endsWith('Plus one: I see the same issue here')), where);
    }
    assert.deepEqual([texts.demoCardText(false), texts.demoCardText(true)], [
      'This is a demo. Fixline made it up to show how the map works.',
      'These are demos. Fixline made them up to show how the map works.',
    ]);
    const code = readFileSync(new URL('../src/components/ClusterCard.tsx', import.meta.url), 'utf8');
    assert.match(code, /demo: \{ \.\.\.type\.footnote, color: colors\.text \},/, 'the line is footnote text in the text colour, not red');
  } finally {
    Date.now = realNow;
  }
});
