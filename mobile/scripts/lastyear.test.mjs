import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { appModule } from './appModules.mjs';
import { labels, shownText } from './renderApp.mjs';
import { checkWith, example, json, log, open } from './resultScreen.mjs';

const { filedText, lastYearChecked, lastYearLine, missingYear } = await appModule('cityService.ts');
const { monthDay } = await appModule('elapsed.ts');
const texts = await import('../src/a11yText.ts');

const LA = { lat: 34.0537, lng: -118.2428 };
const LINE = "Only the city's 2026 records were checked. Newer reports may be missing, and one listed as open may already be closed.";
const OFF = "Fixline can't write reports for Los Angeles yet. Copy the details and file them with MyLA311.";
const LAST_RECORD = '2026-12-31T12:59:54';
const JAN = '2027-01-05T09:00:00';
const DECEMBER = ['2026-12-28T10:00:00', 11.2];
const FIVE = [['2026-12-30T10:00:00', 40], ['2026-12-29T10:00:00', 60], ['2026-12-20T10:00:00', 11.2], ['2026-12-18T10:00:00', 30], ['2026-12-12T10:00:00', 50]];
const NEVER = /records were checked|may already be closed|filed December|check incomplete/;

const naive = (stamp) => Date.parse(`${stamp}Z`);
const place = (id, name, kind = 'adapter_city') => ({ jurisdiction: { id, kind, name, county: name, near_boundary: false } });
const FILING = { url: null, phone: null, app: null, verified_on: null };
const elsewhere = (name, kind = 'ca_city') => ({
  ...place('ca_generic', name, kind),
  request_type: null,
  filing: { name: kind === 'ca_unincorporated' ? `${name} County` : name, ...FILING },
  report_writer_on: false,
});

function answer(now, cases, more = {}) {
  return {
    ...example('context.response.la.json'),
    label: 'pavement_defect',
    fix_time: null,
    nearby_open: cases.map(([requested_at, distance_m]) => ({
      service_request_id: `case ${requested_at}`,
      distance_m,
      requested_at,
      days_open: Math.round(((naive(now) - naive(requested_at)) / 86_400_000) * 100) / 100,
      status: 'New',
      address: null,
    })),
    nearby_checked: true,
    data_as_of: LAST_RECORD,
    ...more,
  };
}

const CARD = "Duplicate check incomplete Fixline doesn't have the city's 2027 records yet, so it can't tell if there are open reports nearby. Neighbors may already have reported this.";
const RETRY = 'Retry the check above, or copy the details and file them with MyLA311.';
const TODAYS_CARD = "Duplicate check failed Retry check Couldn't check for open reports nearby. Neighbors may already have reported this.";
const NONE = /\bNone\b|No open reports|open reports? within|Retry|failed/;
const unchecked = (more = {}) => answer(JAN, [], { nearby_checked: false, ...more });

function phoneClock(t, instant) {
  const Real = globalThis.Date;
  const at = Real.parse(instant);
  globalThis.Date = class Date extends Real {
    constructor(...args) {
      super(...(args.length ? args : [at]));
    }
    static now() {
      return at;
    }
  };
  t.after(() => {
    globalThis.Date = Real;
  });
}

const said = () => log.filter(([kind]) => kind === 'say').map(([, line]) => line);
const row = (html) => labels(html).find((label) => /open reports? within 75 m\./.test(label));

test('the state: a Los Angeles answer whose newest record is from an earlier year than the check, by the clock in the answer', () => {
  for (const [why, body, year] of [
    ['January 5', answer(JAN, [DECEMBER]), 2026],
    ['a minute after midnight', answer('2027-01-01T00:01:00', [['2026-12-31T12:00:00', 9]]), 2026],
    ['the last second of the window', answer('2027-01-30T23:59:59', [['2026-12-31T23:59:59', 9]]), 2026],
    ['noon on December 31', answer('2026-12-31T12:00:00', [DECEMBER]), null],
    ['half an hour before midnight on December 31', answer('2026-12-31T23:30:00', [DECEMBER]), null],
    ['the 2027 records are in, with a match from December', answer(JAN, [DECEMBER], { data_as_of: '2027-01-05T08:00:00' }), null],
    ['nothing found', answer(JAN, []), null],
    ['a year later', answer('2028-01-05T09:00:00', [['2027-12-28T10:00:00', 9]], { data_as_of: '2027-12-31T12:00:00' }), 2027],
    ['no place in the answer', answer(JAN, [DECEMBER], { jurisdiction: undefined }), null],
    ['a null place', answer(JAN, [DECEMBER], { jurisdiction: null }), null],
    ['a newest record that is no date', answer(JAN, [DECEMBER], { data_as_of: 'yesterday' }), null],
  ]) {
    assert.equal(lastYearChecked(body), year, why);
    assert.equal(lastYearLine(body), year && LINE.replace('2026', year), why);
  }
  for (const id of ['sf', 'sd', 'ca_generic', 'outside_ca']) {
    assert.equal(lastYearChecked(answer(JAN, [DECEMBER], place(id, 'Elsewhere'))), null, id);
  }
  assert.equal(lastYearChecked(answer(JAN, [DECEMBER], elsewhere('Los Angeles', 'ca_unincorporated'))), null, 'Los Angeles County, by its id and not its name');
});

test('the rounding of days_open never hides the state after midnight, and shows it at most 15 minutes early', () => {
  for (let minute = 0; minute < 30 * 24 * 60; minute += 7) {
    const requested = new Date(naive('2026-12-31T23:43:57') - minute * 60_000).toISOString().slice(0, 19);
    assert.equal(lastYearChecked(answer('2027-01-01T00:00:01', [[requested, 9]])), 2026, requested);
    assert.equal(lastYearChecked(answer('2026-12-31T23:45:00', [[requested, 9]])), null, requested);
  }
});

test('the state and the date follow Los Angeles, whatever time zone the phone is in', () => {
  const bodies = [answer('2026-12-31T23:30:00', [['2026-12-31T08:00:00', 9]]), answer('2027-01-01T00:01:00', [['2026-12-31T08:00:00', 9]])];
  const script = `import { appModule } from ${JSON.stringify(new URL('./appModules.mjs', import.meta.url).href)};
    const { lastYearChecked } = await appModule('cityService.ts');
    const { monthDay } = await appModule('elapsed.ts');
    console.log(JSON.stringify([...${JSON.stringify(bodies)}.map(lastYearChecked), monthDay('2026-12-31T23:59:59'), monthDay('2026-12-01T00:00:00')]));`;
  for (const zone of ['UTC', 'Asia/Tokyo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { TZ: zone } });
    assert.deepEqual(JSON.parse(String(out)), [null, 2026, 'December 31', 'December 1'], zone);
  }
});

test('the date is the day in requested_at, in full words', () => {
  assert.deepEqual(['2026-12-28T10:00:00', '2026-12-02T00:00:00', '2027-01-01T00:00:01'].map(monthDay), ['December 28', 'December 2', 'January 1']);
  const months = Array.from({ length: 12 }, (_, month) => monthDay(`2026-${String(month + 1).padStart(2, '0')}-09T00:00:00`).replace(' 9', ''));
  assert.equal(months.join(' '), 'January February March April May June July August September October November December');
});

test('the words of the row and of the announcement, with and without a report to write', () => {
  assert.equal(texts.lastYearText(2026), LINE);
  assert.equal(texts.duplicateRowLabel(1, false, 75, 'Nearest 11 m, newest filed December 28', LINE), `1 open report within 75 m. Nearest 11 m, newest filed December 28. ${LINE}`);
  assert.equal(texts.duplicateRowLabel(1, false, 75, 'Nearest 40 m', null), '1 open report within 75 m. Nearest 40 m');
  assert.deepEqual(texts.checkNews({ state: 'ready', count: 1, capped: false, note: LINE }, 75, false, OFF), { focus: null, speech: [`1 open report within 75 m. ${LINE} ${OFF}`] });
  assert.deepEqual(texts.checkNews({ state: 'ready', count: 5, capped: true, note: LINE }, 75, false), { focus: null, speech: [`5+ open reports within 75 m. ${LINE} Choose Same issue or Different.`] });
  assert.deepEqual(texts.checkNews({ state: 'ready', count: 1, capped: false, note: LINE }, 75, true, OFF), { focus: 'duplicate', speech: [OFF] }, 'after Retry the row is read by focus, and the line is in the row');
});

test('Los Angeles in January, one open report: the date in place of the age, the line under the count, and both spoken', async (t) => {
  const screen = await open(t, { where: LA, check: answer(JAN, [DECEMBER]) });
  assert.ok(screen.text().includes(`Open report within 75 m Nearest 11 m, newest filed December 28 1 ${LINE}`), screen.text());
  assert.equal(screen.text().split(LINE).length - 1, 1, 'shown once');
  assert.equal(row(screen.html()), `1 open report within 75 m. Nearest 11 m, newest filed December 28. ${LINE}`);
  assert.equal(said().at(-1), `1 open report within 75 m. ${LINE} ${OFF}`);
  assert.doesNotMatch(`${screen.text()} ${said().join(' ')}`, /days ago|last 30 days|At least|\bNone\b|No open reports/);
});

test('Los Angeles in January, five open reports', async (t) => {
  const screen = await open(t, { where: LA, check: answer(JAN, FIVE) });
  assert.ok(screen.text().includes(`Open reports within 75 m Closest of the 5 newest 11 m, newest filed December 30 5+ ${LINE}`), screen.text());
  assert.equal(said().at(-1), `5+ open reports within 75 m. ${LINE} ${OFF}`);
});

test('a report filed late on December 31 says December 31, a minute into January', async (t) => {
  const screen = await open(t, { where: LA, check: answer('2027-01-01T00:01:00', [['2026-12-31T23:59:59', 11.2]]) });
  assert.ok(screen.text().includes(`Nearest 11 m, newest filed December 31 1 ${LINE}`), screen.text());
});

test('Los Angeles in January after Retry check: focus lands on the row, whose label holds the line, so the line is not said again', async (t) => {
  const screen = await open(t, { where: LA, check: answer(JAN, [], { nearby_checked: false, data_as_of: '2099-01-05T09:00:00' }) });
  checkWith(() => json(answer(JAN, [DECEMBER])));
  log.length = 0;
  await screen.press('Retry check');
  assert.equal(row(screen.html()), `1 open report within 75 m. Nearest 11 m, newest filed December 28. ${LINE}`);
  assert.deepEqual(said(), [OFF]);
});

for (const [now, requested, said] of [
  ['2026-12-29T10:00:00', '2026-12-29T09:00:00', 'today'],
  ['2026-12-29T10:00:00', '2026-12-29T00:00:30', 'today'],
  ['2026-12-29T10:00:00', '2026-12-28T23:59:00', 'yesterday'],
  ['2026-12-29T23:45:00', '2026-12-28T00:15:00', 'yesterday'],
  ['2026-12-29T00:10:00', '2026-12-28T23:50:00', 'yesterday'],
  ['2026-12-29T08:00:00', '2026-12-27T22:00:00', '2 days ago'],
  ['2026-12-29T22:00:00', '2026-11-29T23:00:00', '30 days ago'],
]) {
  test(`checked at ${now}, a case filed at ${requested} reads "${said}", by the city's own calendar and the clock in the answer (#366)`, async (t) => {
    const screen = await open(t, { where: LA, check: answer(now, [[requested, 11.2]], { data_as_of: now }) });
    const detail = `Nearest 11 m, newest filed ${said}, last 30 days`;
    assert.ok(screen.text().includes(`${detail} 1`), screen.text());
    assert.equal(row(screen.html()), `1 open report within 75 m. ${detail}`, 'a screen reader hears the same words');
  });
}

test('the distance is the nearest case\'s and the day is the newest one\'s, also when those are two cases (#366)', async (t) => {
  const screen = await open(t, { where: LA, check: answer('2026-12-29T10:00:00', [['2026-12-29T09:00:00', 60.4], ['2026-12-27T09:00:00', 11.2]], { data_as_of: '2026-12-29T10:00:00' }) });
  assert.ok(screen.text().includes('Nearest 11 m, newest filed today, last 30 days 2'), screen.text());
});

test('a case with no readable date still gets its age in days', () => {
  assert.equal(filedText({ requested_at: 'soon', days_open: 0.2 }), 'today');
  assert.equal(filedText({ requested_at: 'soon', days_open: 2.4 }), '2 days ago');
});

for (const [why, body, detail] of [
  ['in December', answer('2026-12-29T10:00:00', [['2026-12-27T10:00:00', 11.2]], { data_as_of: '2026-12-29T09:00:00' }), 'Nearest 11 m, newest filed 2 days ago, last 30 days'],
  ['once the 2027 records are in, with a match from December', answer(JAN, [DECEMBER], { data_as_of: '2027-01-05T08:00:00' }), 'Nearest 11 m, newest filed 8 days ago, last 30 days'],
  ['once the 2027 records are in, with nothing found', answer(JAN, [], { data_as_of: '2027-01-05T08:00:00' }), 'Same kind, last 30 days'],
]) {
  test(`Los Angeles ${why}: the row as it always was`, async (t) => {
    const screen = await open(t, { where: LA, check: body });
    const count = body.nearby_open.length;
    const reports = count === 1 ? 'report' : 'reports';
    assert.ok(screen.text().includes(`Open ${reports} within 75 m ${detail} ${count || 'None'}`), screen.text());
    assert.equal(row(screen.html()), `${count} open ${reports} within 75 m. ${detail}`);
    assert.doesNotMatch(`${screen.html()} ${said().join(' ')}`, NEVER);
  });
}

for (const [id, name, where] of [
  ['sf', 'San Francisco', { lat: 37.7614, lng: -122.4313 }],
  ['sd', 'San Diego', { lat: 32.7157, lng: -117.1611 }],
  ['ca_generic', 'Oakland', { lat: 37.8044, lng: -122.2712 }],
]) {
  for (const [what, cases, more] of [['one open report', [DECEMBER], {}], ['five', FIVE, {}], ['none', [], {}], ['a failed check', [], { nearby_checked: false }]]) {
    test(`${name}, ${what}: an answer dated last year draws and says exactly what one dated this year does`, async (t) => {
      phoneClock(t, '2027-01-05T17:00:00Z');
      const frames = [];
      for (const data_as_of of [LAST_RECORD, '2099-01-05T08:00:00']) {
        const screen = await open(t, { where, check: answer(JAN, cases, { data_as_of, ...more, ...(id === 'ca_generic' ? elsewhere(name) : place(id, name)) }) });
        frames.push([screen.html(), said()]);
        screen.gone();
        t.mock.timers.reset();
      }
      assert.doesNotMatch(JSON.stringify(frames), NEVER);
      const expected = id === 'ca_generic' ? "Fixline can't check for open reports in Oakland." : more.nearby_checked === false ? 'Duplicate check failed' : 'last 30 days';
      assert.ok(shownText(frames[0][0]).includes(expected), expected);
      assert.deepEqual(frames[0], frames[1]);
    });
  }
}

test('no report in the answer: the missing year is the phone\'s, by the date in Los Angeles, and only for an unchecked Los Angeles answer', () => {
  for (const [why, body, today, year] of [
    ['January 1', unchecked(), '2027-01-01', 2027],
    ['December 31', unchecked(), '2026-12-31', null],
    ['July', unchecked(), '2027-07-01', 2027],
    ['the newest record is not known, so data_as_of is the clock of the server', unchecked({ data_as_of: JAN }), '2027-01-05', null],
    ['the 2027 records are in, and the check failed', unchecked({ data_as_of: '2027-01-05T08:00:00' }), '2027-01-05', null],
    ['a phone set back to 2026', unchecked(), '2026-06-01', null],
    ['a finished check', answer(JAN, [DECEMBER]), '2027-01-05', null],
    ['no place in the answer', unchecked({ jurisdiction: undefined }), '2027-01-05', null],
    ['San Francisco', unchecked(place('sf', 'San Francisco')), '2027-01-05', null],
    ['San Diego', unchecked(place('sd', 'San Diego')), '2027-01-05', null],
    ['another California city', unchecked(place('ca_generic', 'Oakland')), '2027-01-05', null],
    ['Los Angeles County, by its id and not its name', unchecked(elsewhere('Los Angeles', 'ca_unincorporated')), '2027-01-05', null],
  ]) {
    assert.equal(missingYear(body, today), year, why);
  }
});

test('the words of the card without a report', () => {
  assert.equal(`Duplicate check incomplete ${texts.missingRecordsText(2027)}`, CARD);
  assert.deepEqual(texts.checkNews({ state: 'error', incomplete: true }, 75, false, OFF), { focus: null, speech: [`Duplicate check incomplete. ${OFF}`] });
  assert.deepEqual(texts.checkNews({ state: 'error', incomplete: true }, 75, true, OFF), { focus: 'noCheck', speech: [`Duplicate check incomplete. ${OFF}`] }, 'there is no Retry button to land on, so focus goes to the words');
  assert.deepEqual(texts.checkNews({ state: 'error', incomplete: true }, 75, false), { focus: null, speech: ['Duplicate check incomplete. Tick the box to file without it.'] });
  assert.deepEqual(texts.checkNews({ state: 'error', incomplete: false }, 75, true), texts.checkNews({ state: 'error' }, 75, true));
});

for (const [why, instant, incomplete] of [
  ['December 31, 23:59 in Los Angeles, when it is 2027 in UTC', '2027-01-01T07:59:00Z', false],
  ['January 1, 00:01 in Los Angeles', '2027-01-01T08:01:00Z', true],
  ['January 31, when nothing is asked any more', '2027-01-31T20:00:00Z', true],
]) {
  test(`Los Angeles, nothing found or no answer from the city, ${why}: ${incomplete ? 'the check is incomplete, with no button and never a word that nothing was found' : "today's card"}`, async (t) => {
    phoneClock(t, instant);
    const screen = await open(t, { where: LA, check: unchecked() });
    assert.ok(screen.text().includes(incomplete ? CARD : TODAYS_CARD), screen.text());
    assert.ok(screen.text().includes(incomplete ? OFF : RETRY), screen.text());
    assert.equal(said().at(-1), incomplete ? `Duplicate check incomplete. ${OFF}` : `Duplicate check failed. ${RETRY}`);
    assert.equal(screen.has('Retry check'), !incomplete);
    if (incomplete) {
      assert.doesNotMatch(`${screen.text()} ${said().join(' ')}`, NONE);
      assert.doesNotMatch(screen.text(), /2026/, 'not even that nothing was found in 2026');
    }
  });
}

for (const [why, check] of [
  ['the newest record is not known', () => json(unchecked({ data_as_of: JAN }))],
  ['the 2027 records are in, and the city did not answer', () => json(unchecked({ data_as_of: '2027-01-05T08:00:00' }))],
  ['our server answers 500', () => json({ detail: 'x' }, 500)],
  ['our server is out of reach', () => Promise.reject(new TypeError('Network request failed'))],
]) {
  test(`Los Angeles in January, a real failure: ${why}: today's card with Retry check`, async (t) => {
    phoneClock(t, '2027-01-05T17:00:00Z');
    const screen = await open(t, { where: LA, check });
    assert.match(screen.text(), /Duplicate check failed Retry check Couldn't check for open reports nearby/);
    assert.ok(screen.has('Retry check') && screen.text().includes(RETRY));
    assert.equal(said().at(-1), `Duplicate check failed. ${RETRY}`);
    assert.doesNotMatch(`${screen.text()} ${said().join(' ')}`, NEVER);
  });
}

test('Los Angeles in January: Retry after a lost connection lands on the words of the incomplete card, which has no button', async (t) => {
  phoneClock(t, '2027-01-05T17:00:00Z');
  const screen = await open(t, { where: LA, check: unchecked({ data_as_of: JAN }) });
  checkWith(() => json(unchecked()));
  log.length = 0;
  await screen.press('Retry check');
  assert.ok(screen.text().includes(CARD) && !screen.has('Retry check'), screen.text());
  assert.deepEqual(log.filter(([kind, name]) => kind === 'focus' && name).map(([, name]) => name).at(-1), CARD.replace('Duplicate check incomplete ', ''));
  assert.deepEqual(said(), [`Duplicate check incomplete. ${OFF}`]);
});

test('Los Angeles in January, once a report can be written there: the tick box is on the incomplete card, and the words point to it', async (t) => {
  phoneClock(t, '2027-01-05T17:00:00Z');
  const screen = await open(t, { where: LA, check: unchecked({ report_writer_on: true }) });
  assert.ok(screen.text().includes(CARD), screen.text());
  assert.equal(said().at(-1), 'Duplicate check incomplete. Tick the box to file without it.');
  await screen.press('File without the check. I accept this may duplicate an open report.');
  assert.ok(screen.text().includes(CARD), 'ticking it changes no words');
});

for (const [clock, instant, now] of [['January 5', '2027-01-05T17:00:00Z', JAN], ['February 10, when nothing is asked in Los Angeles', '2027-02-10T17:00:00Z', '2027-02-10T09:00:00']]) {
  test(`the rest of California and the three cities together, on ${clock}: only Los Angeles speaks of missing records, and only the other places say that Fixline can't check`, async (t) => {
    const february = clock.startsWith('February');
    const CANNOT = /can't check for open reports/;
    for (const [why, where, body, expected, spoken] of [
      ...(february ? [] : [['Los Angeles, a match', LA, answer(now, [DECEMBER]), `newest filed December 28 1 ${LINE}`, `1 open report within 75 m. ${LINE} ${OFF}`]]),
      ['Los Angeles, no match', LA, answer(now, [], { nearby_checked: false }), CARD, `Duplicate check incomplete. ${OFF}`],
      ['San Diego, a match', { lat: 32.7157, lng: -117.1611 }, answer(now, [[`${now.slice(0, 8)}03T09:00:00`, 11.2]], place('sd', 'San Diego')), `newest filed ${february ? 7 : 2} days ago, last 30 days 1`, null],
      ['San Diego, no answer', { lat: 32.7157, lng: -117.1611 }, answer(now, [], { nearby_checked: false, ...place('sd', 'San Diego') }), 'Duplicate check failed Retry check', null],
      ['San Francisco, nothing found', { lat: 37.7614, lng: -122.4313 }, answer(now, [], place('sf', 'San Francisco')), 'Same kind, last 30 days None', null],
      ['Oakland', { lat: 37.8044, lng: -122.2712 }, answer(now, [], { nearby_checked: false, ...elsewhere('Oakland') }), "Fixline can't check for open reports in Oakland.", "Routed to Oakland. Fixline can't check for open reports in Oakland."],
      ['Long Beach, inside the outline of Los Angeles on the phone', LA, answer(now, [], { nearby_checked: false, ...elsewhere('Long Beach') }), "Fixline can't check for open reports in Long Beach.", "Routed to Long Beach. Fixline can't check for open reports in Long Beach."],
      ['Los Angeles County, which the server also names Los Angeles', { lat: 34.0239, lng: -118.172 }, answer(now, [], { nearby_checked: false, ...elsewhere('Los Angeles', 'ca_unincorporated') }), "Fixline can't check for open reports in Los Angeles County.", "Routed to Los Angeles County. Fixline can't check for open reports in Los Angeles County."],
    ]) {
      await t.test(why, async (one) => {
        phoneClock(one, instant);
        const screen = await open(one, { where, check: body });
        const all = `${screen.text()} ${labels(screen.html()).join(' ')} ${said().join(' ')}`;
        assert.ok(screen.text().includes(expected), screen.text());
        if (spoken) {
          assert.equal(said().at(-1), spoken);
        }
        assert.equal(NEVER.test(all), body.jurisdiction.id === 'la', all);
        assert.equal(CANNOT.test(all), body.jurisdiction.id === 'ca_generic', all);
      });
    }
  });
}

test('a point the phone cannot place, which the server puts in Los Angeles in January: the route is spoken first, then the line or the incomplete check', async (t) => {
  const border = { lat: 36.7378, lng: -119.7871 };
  for (const [body, spoken] of [
    [answer(JAN, [DECEMBER]), `Routed to Los Angeles. 1 open report within 75 m. ${LINE} ${OFF}`],
    [unchecked(), `Routed to Los Angeles. Duplicate check incomplete. ${OFF}`],
  ]) {
    await t.test(spoken, async (one) => {
      phoneClock(one, '2027-01-05T17:00:00Z');
      const screen = await open(one, { where: border, check: body });
      assert.equal(said().at(-1), spoken);
      assert.ok(!screen.has('Retry check') && !screen.has('Try again'), screen.text());
    });
  }
});

test('the line has the whole width to itself, in the size and color of the detail line', () => {
  const code = readFileSync(new URL('../src/components/ResultParts.tsx', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.match(code, /\{action \?\? null\} \{note \? <Text style=\{styles\.statNote\}>\{note\}<\/Text> : null\} <\/View>/, 'last in the row');
  assert.match(code, /statDetail: \{ \.\.\.type\.footnote \}, statNote: \{ \.\.\.type\.footnote, width: '100%' \},/);
  assert.match(code, /dupRow: \{ flexDirection: 'row', flexWrap: 'wrap',/, 'the row wraps, so a full width starts a line of its own');
});
