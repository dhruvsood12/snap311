import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { ago, agoSpoken } from '../src/elapsed.ts';
import { appModule, fixture } from './appModules.mjs';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const card = () => readFileSync(join(SRC, 'components', 'ClusterCard.tsx'), 'utf8').replace(/\s+/g, ' ');

const NOW = 1_800_000_000_000;
const MIN = 60_000;

test('the short time on the card is unchanged', () => {
  assert.equal(ago(NOW - 20_000, NOW), 'just now');
  assert.equal(ago(NOW - 5 * MIN, NOW), '5 min ago');
  assert.equal(ago(NOW - 3 * 60 * MIN, NOW), '3 h ago');
  assert.equal(ago(NOW - 41 * 24 * 60 * MIN, NOW), '41 d ago');
  assert.equal(ago(NOW - 36 * 60 * MIN, NOW), '2 d ago', 'a day and a half rounds to two, as before');
  assert.equal(ago(NOW - 90 * MIN, NOW), '2 h ago');
});

test('the spoken time spells out its unit, singular and plural', () => {
  assert.equal(agoSpoken(NOW - 20_000, NOW), 'just now');
  assert.equal(agoSpoken(NOW - MIN, NOW), '1 minute ago');
  assert.equal(agoSpoken(NOW - 5 * MIN, NOW), '5 minutes ago');
  assert.equal(agoSpoken(NOW - 60 * MIN, NOW), '1 hour ago');
  assert.equal(agoSpoken(NOW - 3 * 60 * MIN, NOW), '3 hours ago');
  assert.equal(agoSpoken(NOW - 24 * 60 * MIN, NOW), '1 day ago');
  assert.equal(agoSpoken(NOW - 41 * 24 * 60 * MIN, NOW), '41 days ago');
});

test('the spoken and short times round the same way', () => {
  for (const minutes of [0, 1, 29, 30, 59, 60, 89, 90, 1439, 1440, 2159, 2160, 59_040]) {
    const short = ago(NOW - minutes * MIN, NOW);
    const spoken = agoSpoken(NOW - minutes * MIN, NOW);
    const shortNumber = short.match(/\d+/)?.[0] ?? null;
    const spokenNumber = spoken.match(/\d+/)?.[0] ?? null;
    assert.equal(spokenNumber, shortNumber, `${minutes} min: ${short} vs ${spoken}`);
  }
});

test('ClusterCard takes its times from elapsed.ts, through placeCount, and keeps no copy of its own', () => {
  const code = card();
  assert.match(code, /import \{ categoryName, pinMarkOf, placeAddress, placeAgency, placeCity, placeCount, placeDemo, placeInSF, placeName, placeNear, shapeOf \} from '\.\.\/mapPlace';/);
  assert.doesNotMatch(code, /function (?:ago|dayAgo)\w*\(|from '\.\.\/elapsed'/);
  const place = readFileSync(join(SRC, 'mapPlace.ts'), 'utf8');
  assert.match(place, /import \{ dayAgo, dayAgoSpoken, pacificDay \} from '\.\/elapsed';/, 'the map shows days, never clock times');
  assert.doesNotMatch(place, /function (?:ago|dayAgo)\w*\(/);
});

test('each card row is one screen reader stop, named "label: value"', () => {
  const code = card();
  assert.match(code, /function Row\(\{ label, spoken, children \}: \{ label: string; spoken: string; children: ReactNode \}\)/);
  assert.match(code, /<View style=\{styles\.row\} accessible accessibilityLabel=\{`\$\{label\}: \$\{spoken\}`\}>/);
});

test('every row passes a spoken value, and none uses the middle dot', () => {
  const code = card();
  const rows = code.match(/<Row label="[^"]+"/g) ?? [];
  const spoken = code.match(/<Row label="[^"]+" spoken=\{[^}]+\}/g) ?? [];
  assert.equal(rows.length, 5);
  assert.equal(spoken.length, rows.length);
  for (const row of spoken) {
    assert.doesNotMatch(row, /·/, row);
  }
  for (const name of ['issueSpoken', 'locationSpoken', 'modelSpoken']) {
    const value = code.match(new RegExp(`const ${name} = ([^;]+);`))?.[1];
    assert.ok(value, `no ${name}`);
    assert.doesNotMatch(value, /·/, name);
  }
});

function cardRows(cluster) {
  const text = readFileSync(join(SRC, 'components', 'ClusterCard.tsx'), 'utf8');
  const file = ts.createSourceFile('ClusterCard.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const sourceWhy = find(file, (node) => ts.isVariableStatement(node) && /^const SOURCE_WHY =/.test(node.getText(file)));
  const fn = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'ClusterCard');
  assert.ok(sourceWhy && fn, 'no SOURCE_WHY or ClusterCard');
  const statements = fn.body.statements;
  const start = statements.findIndex((s) => s.getText(file).startsWith('const report = cluster.latest;'));
  const end = statements.findIndex((s) => ts.isReturnStatement(s));
  assert.ok(start >= 0 && end > start, 'ClusterCard values not found');
  const rows = [];
  const visit = (node) => {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(file) === 'Row') {
      const attr = (name) => node.openingElement.attributes.properties.find((p) => p.name?.getText(file) === name);
      rows.push({
        label: attr('label').initializer.text,
        spoken: attr('spoken').initializer.expression.getText(file),
        visible: `<>${text.slice(node.openingElement.end, node.closingElement.pos)}</>`,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(fn);
  const values = statements.slice(start, end).filter((s) => !/^const (?:labels|heading) = \(\s*<View/.test(s.getText(file)));
  const body = [sourceWhy, ...values].map((s) => s.getText(file)).join('\n');
  const out = rows.map((row) => `{ label: ${JSON.stringify(row.label)}, spoken: (${row.spoken}), visible: flat(${row.visible}) }`).join(',\n');
  const js = ts.transpile(`${body}\nreturn [${out}];`, { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React });
  const React = { Fragment: 'Fragment', createElement: (type, props, ...kids) => kids.flat().join('') };
  const flat = (value) => (typeof value === 'string' ? value : String(value));
  const names = ['categoryName', 'pinMarkOf', 'placeAddress', 'placeAgency', 'placeCity', 'placeCount', 'placeDemo', 'placeInSF', 'placeName', 'placeNear', 'shapeOf', 'agencyTitle', 'agencyUnit', 'cityServiceOf', 'serviceWhyText', 'pinGeometry', 'MAX_TEXT_SCALE'];
  return new Function('cluster', 'React', 'flat', 'styles', 'Text', 'fontScale', 'type', 'languageName', ...names, js)(
    cluster,
    React,
    flat,
    {},
    'Text',
    1,
    { title: { lineHeight: 28 } },
    (code) => ({ en: 'English', es: 'Spanish', zh: 'Chinese' })[code],
    ...names.map((name) => helpers[name]),
  );
}

let helpers;

async function loadHelpers() {
  helpers ??= { ...(await appModule('mapPlace.ts')), ...(await appModule('categories.ts')), ...(await appModule('cityService.ts')), ...(await appModule('textScale.ts')) };
}

const canon = (s) => s.replace(/\bconfidence /g, '').replace(/ · |, /g, ' ').replace(/\s+/g, ' ').trim();

function checkRows(rows, where, hideable = ['Unit', 'Model']) {
  assert.ok(rows.length >= 4, `${where}: only ${rows.length} rows`);
  const shown = [];
  for (const row of rows) {
    if (row.spoken === null) {
      assert.ok(hideable.includes(row.label), `${where}: ${row.label} must always show`);
      continue;
    }
    shown.push(row.label);
    assert.ok(row.spoken.length > 0, `${where}: ${row.label} speaks nothing`);
    assert.doesNotMatch(`${row.spoken} ${row.visible}`, /undefined|NaN|null/, `${where}: ${row.label}`);
    assert.equal(canon(row.spoken), canon(row.visible), `${where}: ${row.label}: "${row.spoken}" vs "${row.visible}"`);
  }
  return shown;
}

test("each row's spoken value says what the row shows, with its separators read as pauses", async () => {
  await loadHelpers();
  const report = {
    category: 'pavement_defect',
    agency: 'PW - Street and Sewer Repair',
    confidence: 0.812,
    model_label: 'pavement_defect',
    submitted_label: 'pavement_defect',
    display_name: 'Pothole',
    chosen_by: 'model',
    agrees_with_classifier: true,
    model_version: 'ens2-siglip2-dinov2-s13',
    location_source: 'photo',
    address: '3601 Lyon St',
    language: 'es',
    lat: 37.801,
    lng: -122.448,
  };
  const variants = [
    report,
    { ...report, chosen_by: 'resident' },
    { ...report, agrees_with_classifier: false, submitted_label: 'graffiti' },
    { ...report, address: undefined, location_source: 'typed', model_version: 'mock', language: 'en' },
    { ...report, agency: 'MUNI', location_source: 'gps', model_version: 'demo-seed' },
  ];
  for (const latest of variants) {
    const rows = cardRows({ latest, count: 2, confirmations: 0, first_reported_at: NOW, last_reported_at: NOW });
    const shown = checkRows(rows, latest.agency);
    assert.deepEqual(shown, latest.agency === 'MUNI' ? ['Issue', 'Why', 'Location', 'Model'] : ['Issue', 'Unit', 'Why', 'Location', 'Model'], 'Unit shows only when the agency has one');
  }
});

test('the card reads every place in both fixtures: v1 rows as main showed them, #160 rows from the category with no Model row', async () => {
  await loadHelpers();
  const { readPlaces } = helpers;
  const v1 = fixture('mapClusters.v1.json');
  const pub = fixture('mapClusters.public.json');
  const values = (rows) => Object.fromEntries(rows.filter((row) => row.spoken !== null).map((row) => [row.label, row.visible]));
  const v1Rows = Object.fromEntries(readPlaces(v1.clusters).map((place) => [place.id, cardRows(place)]));
  for (const [id, rows] of Object.entries(v1Rows)) {
    assert.deepEqual(checkRows(rows, id), ['Issue', 'Unit', 'Why', 'Location', 'Model'], id);
  }
  assert.deepEqual(values(v1Rows.j57v1pothole), {
    Issue: 'Pothole or street pavement damage 0.97',
    Unit: 'Street and Sewer Repair',
    Why: "The usual agency for this category in SF's own 311 history. The model's top pick. Claude agreed with the category",
    Location: "Phone's location when the report was made, 400 Van Ness Ave",
    Model: 'ens2-siglip2-dinov2-s13, report in Spanish',
  });
  assert.deepEqual(values(v1Rows.j57v1vehicle).Why, "The usual agency for this category in SF's own 311 history. Picked by the resident. The model's top guess was Car blocking a driveway, 0.41. Claude agreed with the category");
  assert.deepEqual(values(v1Rows.j57v1vehicle).Issue, "Abandoned vehicle resident's pick");
  assert.deepEqual(values(v1Rows.j57v1graffiti).Why, "The usual agency for this category in SF's own 311 history. The model's top pick. Claude changed it from Illegal posting or flyer to Graffiti");
  assert.deepEqual(values(v1Rows.j57v1light).Model, 'Mock data: no model or Claude call was made, report in English');
  const pubRows = Object.fromEntries(readPlaces(pub.clusters).map((place) => [place.id, cardRows(place)]));
  for (const [id, rows] of Object.entries(pubRows)) {
    assert.deepEqual(checkRows(rows, id), ['Issue', 'Unit', 'Why', 'Location'], id);
  }
  assert.deepEqual(values(pubRows.k97pubpothole), {
    Issue: 'Pothole or street pavement damage',
    Unit: 'Street and Sewer Repair',
    Why: "The usual agency for this category in SF's own 311 history",
    Location: 'San Francisco, pin rounded to about 100 meters',
  });
  assert.equal(values(pubRows.k97pubvehicle).Location, 'Pin rounded to about 100 meters', 'a report with no place still says where the pin is');
  assert.equal(values(pubRows.k97pubvehicle).Unit, 'Abandoned Vehicles Work');
});

test('the card hides a row only when it has nothing to say, and guards the confidence the projection drops', () => {
  const code = card();
  assert.match(code, /\{unit \? <Row label="Unit" spoken=\{unit\}>\{unit\}<\/Row> : null\}/);
  assert.match(code, /\{modelSpoken \? <Row label="Model" spoken=\{modelSpoken\}>\{modelSpoken\}<\/Row> : null\}/);
  assert.match(code, /const confidence = typeof report\.confidence === 'number' && report\.confidence >= 0 && report\.confidence <= 1 \? report\.confidence\.toFixed\(2\) : null;/, 'main threw here on #160 data, and NaN, Infinity or a negative is never shown');
  assert.doesNotMatch(code, /report\.(?:display_name|agency|address)\b/, 'the card reads those through mapPlace');
  assert.equal((code.match(/\.toFixed\(/g) ?? []).length, 1);
});

test('the count and time at the top are one stop with meters and the time spelled out', async () => {
  await loadHelpers();
  const code = card();
  assert.match(code, /<View style=\{headerScrolls \? styles\.labels : styles\.topLabels\} accessible=\{count\.spoken !== null\} accessibilityLabel=\{count\.spoken \?\? undefined\}>/);
  const { placeCount } = helpers;
  assert.deepEqual(placeCount({ count: 3, first_reported_at: NOW - 46 * 24 * 60 * MIN, last_reported_at: NOW }, NOW), {
    count: '3 reports within 75\u00A0m',
    time: 'first 46 d ago',
    spoken: '3 reports within 75 meters, first 46 days ago',
  });
  const day = Date.parse('2026-12-18T20:00:00Z');
  assert.deepEqual(placeCount({ count: 1, first_reported_at: day - 5 * MIN, last_reported_at: day - 5 * MIN }, day), {
    count: '1 report',
    time: 'today',
    spoken: '1 report, today',
  }, 'a v1 time is shown as its Pacific day, by the coordinator\'s ruling, not as minutes');
  assert.deepEqual(placeCount({ count: 1, first_reported_at: NOW - 5 * MIN, last_reported_at: NOW - 5 * MIN }, NOW).time, 'yesterday', 'five minutes before midnight in San Francisco is the day before');
  assert.deepEqual(placeCount({ count: 3, first_day: '2026-11-02', last_day: '2026-12-18' }, day), {
    count: '3 reports within 160\u00A0m',
    time: 'first 46 d ago',
    spoken: '3 reports within 160 meters, first 46 days ago',
  });
});
