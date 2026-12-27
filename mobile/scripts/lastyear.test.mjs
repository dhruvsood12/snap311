import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { appModule } from './appModules.mjs';
import { labels } from './renderApp.mjs';
import { checkWith, example, json, log, open } from './resultScreen.mjs';

const { lastYearChecked, lastYearLine } = await appModule('cityService.ts');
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
const place = (id, name) => ({ jurisdiction: { id, kind: 'adapter_city', name, county: name, near_boundary: false } });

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
      const frames = [];
      for (const data_as_of of [LAST_RECORD, '2099-01-05T08:00:00']) {
        const screen = await open(t, { where, check: answer(JAN, cases, { data_as_of, ...more, ...place(id, name) }) });
        frames.push([screen.html(), said()]);
        screen.gone();
        t.mock.timers.reset();
      }
      assert.doesNotMatch(JSON.stringify(frames), NEVER);
      assert.ok(frames[0][0].includes(more.nearby_checked === false ? 'Duplicate check failed' : 'last 30 days'));
      assert.deepEqual(frames[0], frames[1]);
    });
  }
}

test('the line has the whole width to itself, in the size and color of the detail line', () => {
  const code = readFileSync(new URL('../src/components/ResultParts.tsx', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.match(code, /\{action \?\? null\} \{note \? <Text style=\{styles\.statNote\}>\{note\}<\/Text> : null\} <\/View>/, 'last in the row');
  assert.match(code, /statDetail: \{ \.\.\.type\.footnote \}, statNote: \{ \.\.\.type\.footnote, width: '100%' \},/);
  assert.match(code, /dupRow: \{ flexDirection: 'row', flexWrap: 'wrap',/, 'the row wraps, so a full width starts a line of its own');
});
