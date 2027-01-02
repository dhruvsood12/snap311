import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as texts from '../src/a11yText.ts';
import {
  abstainText,
  classificationText,
  classifyFailedText,
  emergencyText,
  locationFailedText,
  locationFoundText,
  typeAddressText,
  mapRejectedText,
  mapSaveFailedText,
  mapSavedText,
  mapWaitingText,
  matchesText,
  optionLabel,
  photoAddedText,
  plusOneDoneText,
  plusOneErrorLabel,
  plusOneFailedText,
  plusOneRetryLabel,
  reportFailedText,
  reportWrittenText,
} from '../src/a11yText.ts';

test('classification names the category, whole percent and agency', () => {
  assert.equal(
    classificationText('Damaged sidewalk', 0.81, 'SF Public Works'),
    'Damaged sidewalk, 81 percent confident. Routed to SF Public Works.',
  );
});

test('classification rounds confidence to a whole percent', () => {
  assert.match(classificationText('Pothole', 0.805, 'SF Public Works'), /, 81 percent confident/);
  assert.match(classificationText('Pothole', 0.8049, 'SF Public Works'), /, 80 percent confident/);
  assert.match(classificationText('Pothole', 1, 'SF Public Works'), /, 100 percent confident/);
});

test('classification omits routing when there is no agency', () => {
  assert.equal(classificationText('Graffiti', 0.5, null), 'Graffiti, 50 percent confident.');
});

test('abstain asks the resident to choose', () => {
  assert.equal(abstainText(), "The model isn't sure. Choose the closest category.");
});

test('classification failure distinguishes a timeout', () => {
  assert.equal(classifyFailedText(false), "Couldn't identify this photo. Your photo, location and note are still here.");
  assert.equal(classifyFailedText(true), 'Classification timed out. Your photo, location and note are still here.');
});

test('report written names a non-English language only', () => {
  assert.equal(reportWrittenText('English'), 'Your report is ready.');
  assert.equal(reportWrittenText('Spanish'), 'Your report is ready, in Spanish.');
});

test('report failure says why first, then keeps the resident reassured (S8)', () => {
  const kept = "Couldn't write the report. Your photo, category and choices are kept.";
  assert.equal(reportFailedText(), kept);
  assert.equal(reportFailedText(''), kept);
  assert.equal(reportFailedText('Too many reports right now. Try again later, or copy the details below.'), `Too many reports right now. Try again later, or copy the details below. ${kept}`);
  assert.equal(reportFailedText('Network request failed'), `Network request failed. ${kept}`, 'a reason with no full stop still gets a pause');
});

test('emergency text leads with the action', () => {
  assert.equal(emergencyText(), 'Possible emergency. This looks dangerous. Call 911.');
});

test('map messages', () => {
  assert.equal(mapSavedText(), 'Added to the live map.');
  assert.equal(mapRejectedText(), "The live map can't take this report. You can still copy it and file it on sf311.org.");
  assert.equal(mapSaveFailedText(), "Couldn't add this to the live map. Try again, or copy it and file it on sf311.org.");
  assert.equal(mapWaitingText(), 'Still adding this to the live map. Keep Fixline open.', 'the save goes to our server and is never resent on its own, so the note promises no reconnect (#251)');
  assert.equal(texts.mapBusyText('2 hours'), 'The map is busy. Try again in 2 hours.');
  assert.equal(
    texts.mapSaveLimitedText('5 minutes'),
    'Too many reports were added to the map from your network. Try again in 5 minutes, or copy this report and file it on sf311.org.',
    'the cap is per network, so it never says "you"',
  );
  assert.equal(texts.mapSaveLimitedText('a minute', 'MyLA311'), 'Too many reports were added to the map from your network. Try again in a minute, or copy this report and file it with MyLA311.');
  assert.equal(texts.plusOneLimitedText('5 minutes'), 'Too many +1 taps came from your network. Try again in 5 minutes.');
  assert.equal(texts.mapNeedsServerText(), "This copy of Fixline isn't connected to its server, so it can't add to the live map.");
  assert.equal(texts.plusOneNeedsServerText(), "This copy of Fixline isn't connected to its server, so it can't add a +1.");
});

test('plus one messages', () => {
  assert.equal(plusOneDoneText(), 'Plus one added.');
  assert.equal(plusOneFailedText(), 'Plus one failed. Retry plus one.');
});

test('a +1 on a removed report says why, in the copy Civic approved', async () => {
  const texts = await import('../src/a11yText.ts');
  assert.equal(texts.plusOneGoneText(), 'This report is no longer on the map.');
  assert.equal(texts.plusOneGoneLabel(), 'Report removed. This report is no longer on the map.');
});

test('photo and location messages', () => {
  assert.equal(photoAddedText(), 'Photo added.');
  assert.equal(typeAddressText(), 'Type the street address instead.');
  assert.ok(locationFailedText(true).endsWith(` ${typeAddressText()}`));
  assert.ok(locationFailedText(false).endsWith(` ${typeAddressText()}`));
  assert.equal(locationFoundText(), 'Location found.');
  assert.equal(locationFoundText('3601 Lyon St'), 'Location found: 3601 Lyon St.');
  assert.equal(locationFailedText(false), "Couldn't find your location. Type the street address instead.");
  assert.equal(locationFailedText(true), 'Location access is off. Type the street address instead.');
});

test('address matches are counted', () => {
  assert.equal(matchesText(0), 'No match found. In San Francisco, you can use the address as typed.');
  assert.equal(matchesText(1), '1 match found.');
  assert.equal(matchesText(3), '3 matches found.');
});

test('plus one labels start with the visible text', () => {
  assert.equal(plusOneErrorLabel(), 'Retry +1. Plus one failed.');
  assert.ok(plusOneErrorLabel().startsWith('Retry +1'));
  const busy = plusOneRetryLabel('The map is busy. Try again in a minute.');
  assert.equal(busy, 'Retry +1. The map is busy. Try again in a minute.', 'a busy map and the caller cap read like any Retry, with the reason');
  assert.ok(busy.startsWith('Retry +1'));
});

test('no announcement text uses an em dash or the old product name', () => {
  const sample = {
    classificationText: ['A', 0.5, 'B'],
    classifyFailedText: [true],
    reportWrittenText: ['Spanish'],
    writingReportText: ['Spanish'],
    duplicateCheckStartText: [75],
    locationFoundText: ['3601 Lyon St'],
    locationFailedText: [true],
    matchesText: [0],
    legendLabel: ['Water and sewer', 2],
    pinLabel: ['Pothole', 1, 'Main St', 'Other', false],
    areaLabel: [3, 2],
    listCountText: [3, true],
    cardCountText: [3, 160, 'meters', true],
    totalsNoun: [{ reports: 9, partial: false, demos: 9, demoPartial: false }],
    demoShareText: [{ reports: 9, partial: true, demos: 7, demoPartial: true }],
    zoomedText: [3],
    modeText: [true],
    plusOneRetryLabel: ['The map is busy.'],
    optionLabel: [{ label: 'A', source: 'B', confidence: 'C' }],
    duplicateRowLabel: [1, false, 75, 'Nearest 40 m'],
    lastYearText: [2026],
    missingRecordsText: [2027],
    pipelineStepLabel: [{ label: 'Photo prepared', state: 'done', ms: 1200 }],
    noteLimitText: [500],
    noteFullText: [500],
    addressLimitText: [200],
    addressFullText: [200],
    aboutStepLabel: [1, 'Reads your photo.'],
    saidText: ['Within 75\u00A0m'],
    shownMeters: [75],
    inScreenOrder: ['Among its top 3.', 'Detail', '91%'],
    mapLoadedText: [[{ count: 2 }]],
    placeLostBody: ['The server returned 500'],
    noLinkText: ['Oakland'],
    nearBoundaryText: ['Oakland'],
    writerOffText: ['Oakland', 'Oakland'],
    retryOrCopyText: ['Los Angeles', 'MyLA311'],
  };
  const skip = new Set(['sortPlaces', 'checkNews', 'placeNews', 'reportTally']);
  const fns = Object.entries(texts).filter(([name, value]) => typeof value === 'function' && !skip.has(name));
  assert.ok(fns.length >= 16);
  for (const [name, fn] of fns) {
    const out = fn(...(sample[name] ?? []));
    assert.doesNotMatch(out, /\u2014|Snap311/, name);
  }
});

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sources(join(dir, entry.name))
      : /\.tsx?$/.test(entry.name)
        ? [join(dir, entry.name)]
        : [],
  );
}

test('the 911 warning is only ever the name of the title that takes focus, so nothing announces it as well (#305)', () => {
  const users = sources(SRC).filter((file) => readFileSync(file, 'utf8').includes('emergencyText('));
  assert.deepEqual(users.sort(), [join(SRC, 'a11yText.ts'), join(SRC, 'app', 'result.tsx')].sort());
  const result = readFileSync(join(SRC, 'app', 'result.tsx'), 'utf8');
  assert.equal(result.split('emergencyText(').length - 1, 1);
  assert.match(result, /titleLabel=\{emergencyText\(\)\}/);
  assert.deepEqual(sources(SRC).filter((file) => readFileSync(file, 'utf8').includes('announceUrgent')), []);
});

test('address matches are announced only on iOS', () => {
  const source = readFileSync(join(SRC, 'components', 'AddressEntry.tsx'), 'utf8');
  assert.match(source, /Platform\.OS === 'ios'/);
  assert.match(source, /accessibilityLiveRegion=/);
});

test('classification failure is said after focus moves to the error heading, whatever the error message', () => {
  const source = readFileSync(join(SRC, 'app', 'result.tsx'), 'utf8');
  assert.match(source, /focusSoon\('heading', \[classifyFailedText\(e instanceof TimeoutError\)\]\);/);
});

test('classify failure never stores an empty error message', () => {
  const source = readFileSync(join(SRC, 'app', 'result.tsx'), 'utf8');
  assert.match(
    source,
    /setError\(\(e instanceof Error \? e\.message : String\(e\)\) \|\| "Couldn't identify this photo\."\)/,
  );
});

const PLUS_ONE_VISIBLE = {
  single: 'Same issue? +1',
  several: '+1 this report',
  done: '+1 added',
  error: 'Retry +1',
  busy: 'Retry +1',
};

test('every +1 accessible name starts with its visible text', () => {
  assert.ok(texts.plusOneLabel, 'plusOneLabel exists');
  assert.ok(texts.plusOneDoneLabel, 'plusOneDoneLabel exists');
  const names = {
    single: texts.plusOneLabel(PLUS_ONE_VISIBLE.single),
    several: texts.plusOneLabel(PLUS_ONE_VISIBLE.several),
    done: texts.plusOneDoneLabel(),
    error: plusOneErrorLabel(),
    busy: plusOneRetryLabel('The map is busy.'),
  };
  for (const [state, name] of Object.entries(names)) {
    assert.ok(name.startsWith(PLUS_ONE_VISIBLE[state]), `${state}: "${name}"`);
  }
});

test('the +1 default and done names keep the spoken explanation', () => {
  assert.equal(
    texts.plusOneLabel('+1 this report'),
    '+1 this report. Plus one: I see the same issue here',
  );
  assert.equal(texts.plusOneDoneLabel(), '+1 added. Plus one added');
});

test('ClusterCard builds every +1 name from a11yText with the visible label', () => {
  const source = readFileSync(join(SRC, 'components', 'ClusterCard.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(source, /plusOneDoneLabel\(\)/);
  assert.match(source, /plusOneLabel\(label\)/);
  assert.doesNotMatch(source, /'Plus one added'|'Plus one: I see the same issue here'/);
});

test('pin label names the category, report count and place', () => {
  assert.equal(
    texts.pinLabel('Damaged sidewalk', 3, 'Mission District', 'Public Works', false),
    'Damaged sidewalk, 3 reports, near Mission District, Public Works',
  );
});

test('pin label says 1 report for a single report', () => {
  assert.equal(texts.pinLabel('Pothole', 1, '1 Main St', 'SFMTA', false), 'Pothole, 1 report, near 1 Main St, SFMTA');
});

test('pin label ends with selected for the selected pin', () => {
  assert.equal(texts.pinLabel('Pothole', 2, 'Main St', 'SFPUC', true), 'Pothole, 2 reports, near Main St, SFPUC, selected');
  assert.doesNotMatch(texts.pinLabel('Pothole', 2, 'Main St', 'SFPUC', false), /selected/);
});

test('pin label works without an agency, as for a place outside San Francisco', () => {
  assert.equal(texts.pinLabel('Pothole', 3, null, 'Los Angeles', false), 'Pothole, 3 reports, Los Angeles');
  assert.equal(texts.pinLabel('Pothole', 1, null, null, false), 'Pothole, 1 report');
  assert.equal(texts.pinLabel('Pothole', 1, null, null, true), 'Pothole, 1 report, selected');
});

test('pin label works without a place', () => {
  assert.equal(texts.pinLabel('Graffiti', 1, null, 'Public Works', false), 'Graffiti, 1 report, Public Works');
});

test('area label counts reports and places and says what a tap does', () => {
  assert.equal(texts.areaLabel(12, 3), '12 reports in 3 places nearby. Zoom in');
  assert.equal(texts.areaLabel(2, 2), '2 reports in 2 places nearby. Zoom in');
});

test('map marker labels have no em dash and no Snap311', () => {
  for (const out of [
    texts.pinLabel('Pothole', 1, 'SF Public Works', 'Other', true),
    texts.pinLabel('Pothole', 4, null, 'Other', false),
    texts.areaLabel(9, 3),
  ]) {
    assert.doesNotMatch(out, /—|Snap311/);
  }
});

test('legendLabel is singular for one report and plural otherwise', async () => {
  const { legendLabel } = await import('../src/a11yText.ts');
  assert.equal(legendLabel('Water and sewer', 1), 'Water and sewer, 1 report');
  assert.equal(legendLabel('Streets and sidewalks', 4), 'Streets and sidewalks, 4 reports');
  assert.equal(legendLabel('Water and sewer', 0), 'Water and sewer, 0 reports');
});

test('sortPlaces orders by count, then most recent, without mutating', async () => {
  const { sortPlaces } = await import('../src/a11yText.ts');
  const input = [
    { id: 'a', count: 1, last_reported_at: 300 },
    { id: 'b', count: 3, last_reported_at: 100 },
    { id: 'c', count: 3, last_reported_at: 200 },
    { id: 'd', count: 1, last_reported_at: 400 },
  ];
  const copy = input.map((x) => x.id);
  assert.deepEqual(sortPlaces(input).map((x) => x.id), ['c', 'b', 'd', 'a']);
  assert.deepEqual(input.map((x) => x.id), copy);
  assert.deepEqual(sortPlaces([]), []);
});

test('sortPlaces orders #160 places, dated by day, by count, then newest day, keeping the server order within a day', async () => {
  const { sortPlaces } = await import('../src/a11yText.ts');
  const input = [
    { id: 'a', count: 1, last_day: '2026-12-18' },
    { id: 'b', count: 3, last_day: '2026-11-30' },
    { id: 'c', count: 3, last_day: '2026-12-02' },
    { id: 'd', count: 1, last_day: '2026-12-18' },
    { id: 'e', count: 1, last_day: '2026-12-17' },
    { id: 'f', count: 1 },
    { id: 'g', count: 1, last_day: 'not a day' },
  ];
  assert.deepEqual(sortPlaces(input).map((x) => x.id), ['c', 'b', 'a', 'd', 'e', 'f', 'g']);
  assert.deepEqual(input.map((x) => x.id), ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
});

test('modeText says which view is showing', async () => {
  const { modeText } = await import('../src/a11yText.ts');
  assert.equal(modeText(true), 'Showing places as a list.');
  assert.equal(modeText(false), 'Showing the map.');
});

test('optionLabel joins label, source and confidence', () => {
  assert.equal(optionLabel({ label: 'Pothole', source: 'Model pick', confidence: '82%' }), 'Pothole, Model pick, 82%');
});

test('optionLabel skips an empty confidence', () => {
  assert.equal(optionLabel({ label: 'Something else', source: 'See all 17 categories', confidence: '' }), 'Something else, See all 17 categories');
});

test('optionLabel skips an empty source', () => {
  assert.equal(optionLabel({ label: 'Pothole', source: '', confidence: '82%' }), 'Pothole, 82%');
});

test('address result names start with the visible text and say what a tap does (gate copy d)', () => {
  assert.equal(texts.addressFoundLabel?.('2121 Mission St', 'San Francisco'), '2121 Mission St, San Francisco. Use this address');
  assert.equal(texts.addressFoundLabel?.('200 N Spring St', 'Los Angeles'), '200 N Spring St, Los Angeles. Use this address');
  assert.equal(texts.addressFoundLabel?.('Lake Merritt, Oakland', ''), 'Lake Merritt, Oakland. Use this address', 'no city to add, so no comma for one');
  assert.equal(texts.addressNotFoundLabel?.('123 Fake Lane'), '123 Fake Lane, not found, use as typed');
});

test('source guard: each address result row is named by its a11yText builder and shows the same words', () => {
  const code = readFileSync(join(SRC, 'components', 'AddressEntry.tsx'), 'utf8').replace(/\s+/g, ' ');
  const rows = [
    { builder: 'addressFoundLabel', args: 'fix.address, city', value: 'fix.address', suffix: ', \\{city\\}', only: 'city', sample: ['2121 Mission St', 'San Diego'], shown: '2121 Mission St, San Diego' },
    { builder: 'addressNotFoundLabel', args: 'current.query', value: 'current.query', suffix: '([^<{]*)', sample: ['123 Fake Lane'], shown: null },
  ];
  for (const { builder, args, value, suffix, only, sample, shown } of rows) {
    const v = value.replace(/\./g, '\\.');
    const a = args.replace(/\./g, '\\.');
    const [open, close] = only ? [`\\{${only} \\? `, ' : null\\}'] : ['', ''];
    const row = code.match(
      new RegExp(
        `accessibilityLabel=\\{${builder}\\(${a}\\)\\}[^<]*<Text style=\\{type\\.body\\}> <Text style=\\{styles\\.strong\\}>\\{${v}\\}</Text> ${open}<Text style=\\{styles\\.muted\\}>${suffix}</Text>${close} </Text>`,
      ),
    );
    assert.ok(row, `${builder}: the row must be named by ${builder}(${args}) and show ${value}, then its suffix`);
    const name = texts[builder](...sample);
    const visible = shown ?? sample[0] + row[1];
    assert.ok(name.startsWith(visible), `${builder}: "${name}" must start with the visible "${visible}"`);
  }
  assert.match(code, /current\.fixes\.map\(\(fix\) => \{ const found = cityAt\(fix\.lat, fix\.lng\)\?\.name \?\? fix\.city \?\? ''; const city = lastPartIs\(fix\.address \?\? '', found\) \? '' : found; return \( <Pressable key=\{`\$\{fix\.lat\},\$\{fix\.lng\}`\}/, 'each found row names the city that contains its match, from PLACE_CITIES, unless the part after the last comma of the typed text is that city');
  assert.match(code, /announce\(matchesText\(search\.fixes\.length\)\);/, 'iOS hears how many matches there are');
});

test('the duplicate check result is announced with the count and the buttons it needs', () => {
  assert.equal(texts.duplicateCheckText(0, false, 75), 'No open reports of this kind within 75 m.');
  assert.equal(texts.duplicateCheckText(1, false, 75), '1 open report within 75 m. Choose Same issue or Different.');
  assert.equal(texts.duplicateCheckText(3, false, 75), '3 open reports within 75 m. Choose Same issue or Different.');
  assert.equal(texts.duplicateCheckText(5, true, 75), '5+ open reports within 75 m. Choose Same issue or Different.');
});

test('the duplicate row is named with the count it shows, singular for one', () => {
  assert.equal(texts.duplicateRowLabel?.(1, false, 75, 'Nearest 40 m'), '1 open report within 75 m. Nearest 40 m');
  assert.equal(texts.duplicateRowLabel?.(3, false, 75, null), '3 open reports within 75 m.');
  assert.equal(texts.duplicateRowLabel?.(5, true, 75, 'Closest of the 5 newest 12 m'), '5+ open reports within 75 m. Closest of the 5 newest 12 m');
  assert.equal(
    texts.duplicateRowLabel?.(0, false, 75, 'None open of this kind in the last 30 days'),
    '0 open reports within 75 m. None open of this kind in the last 30 days',
  );
});

test('source guard: the duplicate row is named by duplicateRowLabel', () => {
  const code = readFileSync(join(SRC, 'components', 'ResultParts.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(code, /<View ref=\{rowRef\} style=\{styles\.dupRow\} accessible accessibilityLabel=\{duplicateRowLabel\(count, capped, radius, detail, note\)\}>/);
});

test('a pipeline step is named with its state, then its note or its final time', () => {
  const label = texts.pipelineStepLabel;
  assert.equal(label?.({ label: 'Photo prepared', state: 'done', ms: 1234 }), 'Photo prepared, done, 1.2 seconds');
  assert.equal(label?.({ label: 'Image model: error', state: 'failed', ms: 30000 }), 'Image model: error, failed, 30.0 seconds');
  assert.equal(label?.({ label: 'Image model: classifying', state: 'running', ms: 2400 }), 'Image model: classifying, running');
  assert.equal(label?.({ label: 'Open city reports within 75 m', state: 'skipped', note: 'no map point' }), 'Open city reports within 75 m, skipped, no map point');
  assert.equal(label?.({ label: 'Claude writes the report', state: 'waiting', note: 'when you ask' }), 'Claude writes the report, waiting, when you ask');
  assert.equal(label?.({ label: 'Image model', state: 'skipped', ms: null }), 'Image model, skipped');
  assert.equal(label?.({ label: 'Location: typed address, no map point', state: 'done' }), 'Location: typed address, no map point, done');
  assert.equal(label?.({ label: 'Photo prepared', state: 'done', ms: 1200, note: '' }), 'Photo prepared, done');
});

test('source guard: each pipeline step is named by pipelineStepLabel', () => {
  const code = readFileSync(join(SRC, 'components', 'ResultParts.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(code, /<View key=\{step\.label\} style=\{styles\.step\} accessible accessibilityLabel=\{pipelineStepLabel\(step\)\}>/);
});

test('writing the report and starting the duplicate check are announced', () => {
  assert.equal(texts.writingReportText('English'), 'Writing your report.');
  assert.equal(texts.writingReportText('Spanish'), 'Writing your report, in Spanish.');
  assert.equal(texts.duplicateCheckStartText(75), 'Checking open city reports within 75 m.');
});

test('reaching the note limit is announced with the limit', () => {
  assert.equal(texts.noteLimitText?.(500), 'Note is at the 500 character limit.');
});

test('a key the full note refuses is announced with the limit and the way out', () => {
  assert.equal(texts.noteFullText?.(500), 'Note is full at 500 characters. Delete some text to type more.');
});

test('a failed duplicate check is announced with its two ways forward', () => {
  assert.equal(
    texts.duplicateCheckFailedText(),
    'Duplicate check failed. Retry the check, or tick the box to file without it.',
  );
});

test('source guard: the duplicate check announces its result where it arrives, never on the tick box', () => {
  const code = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app', 'result.tsx'), 'utf8').replace(/\s+/g, ' ');
  const start = code.indexOf('.context(selected, location)');
  assert.ok(start >= 0, 'the duplicate check fetch moved');
  const effect = code.slice(start, code.indexOf('}, [selected, contextAttempt]);', start));
  assert.match(
    effect,
    /setContextState\('ready'\); settle\( checkNews\( \{ state: 'ready', count: result\.nearby_open\.length, capped: result\.nearby_open\.length >= NEARBY_MAX, note: lastYearLine\(result\) \}, NEARBY_RADIUS_M, retry, unavailable\(false\), \), \);/,
    'a ready check must announce its count right after the state changes',
  );
  const errors = effect.split("setContextState('error');").length - 1;
  assert.equal(errors, 2, 'the check fails in two places: nearby_checked false and a rejected request');
  assert.equal(
    [...effect.matchAll(/setContextState\('error'\); (?:settle\(lost && !known\?\.jurisdiction \? placeNews\('lost', retry\) : checkFails\(known|tell\(lost \? placeNews\('lost', retry\) : checkFails\(null), location, NEARBY_RADIUS_M, retry, !!refused\)\);/g)].length,
    errors,
    'each failure must be announced right after the state changes, and say whether the tick box is there',
  );
  assert.ok(effect.includes('const known = fits ? answerFor(result) : null; setContext(known); const unavailable = (failed: boolean) => (!refused && offersReport(known, location) ? null : noReportText(known, location, failed));'), 'what is said and what is shown come from the same answer');
  assert.ok(code.includes("const noReportLine = lost ? writerOffHereText() : checking && placed ? CHECKING_HINT : noReportText(city, location, contextState === 'error' && !missing && !refused, selected);"), 'and from the same words');
  assert.equal(code.split('checkFails(').length - 1, 2, 'unticking the box must not announce the failure again');
  const service = readFileSync(join(SRC, 'cityService.ts'), 'utf8').replace(/\s+/g, ' ');
  assert.match(service, /const incomplete = !!city && missingYear\(city\) !== null; return checkNews\(\{ state: 'error', incomplete \}, radius, retry, !refused && offersReport\(city, location\) \? null : noReportText\(city, location, !incomplete && !refused\)\);/, 'and the failure says whether the tick box is there');
  assert.equal(code.split("checkNews( { state: 'ready'").length - 1, 1, 'announce the count once, when the check arrives');
  assert.doesNotMatch(code, /duplicateCheck(Start|Failed)?Text\(/, 'the duplicate check speaks only through checkNews');
});

test('the loaded map says how many reports and places it shows', () => {
  assert.equal(texts.mapLoadedText([{ count: 3 }, { count: 1 }]), 'Live map loaded. 4 reports at 2 places.');
  assert.equal(texts.mapLoadedText([{ count: 1 }]), 'Live map loaded. 1 report at 1 place.');
  assert.equal(texts.mapLoadedText([]), 'Live map loaded. No reports yet.');
});

test('the offline map says what is wrong and that it will load by itself, starting with its visible title', () => {
  assert.equal(texts.mapOfflineTitle(), "Can't reach the live map");
  assert.equal(texts.mapOfflineMessage(), "The map loads by itself once it can connect. If you're offline, check your internet connection.");
  assert.equal(texts.mapOfflineText(), `${texts.mapOfflineTitle()}. ${texts.mapOfflineMessage()}`);
});

test('a map that failed to load says so and points to Try again, starting with its visible title', () => {
  assert.equal(texts.mapFailedTitle(), "The live map couldn't load");
  assert.equal(texts.mapFailedMessage(), 'Something went wrong while loading it. Try again in a moment.');
  assert.equal(texts.mapFailedText(), `${texts.mapFailedTitle()}. ${texts.mapFailedMessage()}`);
});

test('About reads each numbered row as one stop that says the number as a number', () => {
  assert.equal(texts.aboutStepLabel?.(1, 'Reads your photo.'), '1. Reads your photo.');
  assert.equal(texts.aboutStepLabel?.(5, 'Adds it to the live map.'), '5. Adds it to the live map.');
});

test('About reads each accuracy figure as one stop, in the order it is shown, with one trailing period dropped from each part', () => {
  assert.equal(texts.aboutStatLabel, undefined, 'the figure-first label is gone');
  assert.equal(texts.statLabel, undefined, 'one join, inScreenOrder');
  assert.equal(texts.inScreenOrder?.('The filed category is among its top 3 guesses.', '91.8%'), 'The filed category is among its top 3 guesses, 91.8%');
  assert.equal(
    texts.inScreenOrder?.('78.0%', 'Its top guess matches the category the 311 report was filed under.', '95% interval 76.3% to 79.3%'),
    '78.0%, Its top guess matches the category the 311 report was filed under, 95% interval 76.3% to 79.3%',
  );
  assert.equal(texts.inScreenOrder?.('Photos it answers on its own.', '68.6%'), 'Photos it answers on its own, 68.6%');
  assert.equal(texts.inScreenOrder?.('Coverage', '68.6%'), 'Coverage, 68.6%', 'a part with no period is kept whole');
  assert.equal(texts.inScreenOrder?.('Top 3.', '', '91.8%'), 'Top 3, 91.8%', 'an empty part adds no comma');
  assert.equal(texts.inScreenOrder?.('Top 3.', undefined, '91.8%'), 'Top 3, 91.8%', 'a missing part adds no comma');
  assert.equal(texts.inScreenOrder?.('One.', 'Two.', 'Three.'), 'One, Two, Three', 'every part drops its period');
  assert.equal(texts.inScreenOrder?.('Wait..', '1%'), 'Wait., 1%', 'only one trailing period goes');
  assert.doesNotMatch(texts.inScreenOrder?.('guesses.', '91.8%'), /\., /, 'never "guesses., 91.8%"');
});

test('the address field says when it reaches its limit and when a key is refused there (3.3.1)', () => {
  assert.equal(texts.addressLimitText?.(200), 'Address is at the 200 character limit.');
  assert.equal(texts.addressFullText?.(200), 'Address is full at 200 characters. Delete some text to type more.');
});

test('the map save messages name the city\'s own 311 when given one, and keep sf311.org otherwise', () => {
  assert.equal(mapRejectedText('MyLA311'), "The live map can't take this report. You can still copy it and file it with MyLA311.");
  assert.equal(mapSaveFailedText('Get It Done'), "Couldn't add this to the live map. Try again, or copy it and file it with Get It Done.");
  assert.equal(mapRejectedText(), "The live map can't take this report. You can still copy it and file it on sf311.org.");
  assert.equal(mapSaveFailedText(undefined), "Couldn't add this to the live map. Try again, or copy it and file it on sf311.org.");
  assert.equal(texts.offMapText(), 'Encampment reports stay off the live map.');
});
