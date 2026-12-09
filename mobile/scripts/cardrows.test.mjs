import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { ago, agoSpoken } from '../src/elapsed.ts';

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

test('ClusterCard takes both times from elapsed.ts and keeps no copy of its own', () => {
  const code = card();
  assert.match(code, /import \{ ago, agoSpoken \} from '\.\.\/elapsed';/);
  assert.doesNotMatch(code, /function ago\(/);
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
  const body = [sourceWhy, ...statements.slice(start, end)].map((s) => s.getText(file)).join('\n');
  const out = rows.map((row) => `{ label: ${JSON.stringify(row.label)}, spoken: (${row.spoken}), visible: flat(${row.visible}) }`).join(',\n');
  const js = ts.transpile(`${body}\nreturn [${out}];`, { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React });
  const React = { Fragment: 'Fragment', createElement: (type, props, ...kids) => kids.flat().join('') };
  const flat = (value) => (typeof value === 'string' ? value : String(value));
  return new Function(
    'cluster', 'React', 'flat', 'styles', 'Text', 'authorityOf', 'agencyUnit', 'categoryInfo', 'languageName', 'ago', 'agoSpoken',
    js,
  )(
    cluster,
    React,
    flat,
    {},
    'Text',
    () => ({ short: 'DPW' }),
    (agency) => (agency === 'DPW' ? 'Street and Environmental Services' : null),
    (key) => ({ pothole: { display_name: 'Pothole' }, graffiti: { display_name: 'Graffiti' } })[key],
    (code) => ({ en: 'English', es: 'Spanish' })[code],
    ago,
    agoSpoken,
  );
}

test("each row's spoken value says what the row shows, with its separators read as pauses", () => {
  const canon = (s) => s.replace(/\bconfidence /g, '').replace(/ · |, /g, ' ').replace(/\s+/g, ' ').trim();
  const report = {
    agency: 'DPW',
    confidence: 0.812,
    model_label: 'pothole',
    submitted_label: 'pothole',
    display_name: 'Pothole',
    chosen_by: 'model',
    agrees_with_classifier: true,
    model_version: 'ens2-siglip2-dinov2-s13',
    location_source: 'photo',
    address: '3601 Lyon St',
    language: 'es',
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
    assert.ok(rows.length >= 4, `only ${rows.length} rows`);
    for (const row of rows) {
      if (row.label === 'Unit' && !latest.agency.startsWith('DPW')) {
        assert.equal(row.spoken, null, 'only shown when the agency has a unit');
        continue;
      }
      assert.ok(row.spoken.length > 0, `${row.label} speaks nothing`);
      assert.equal(canon(row.spoken), canon(row.visible), `${row.label}: "${row.spoken}" vs "${row.visible}"`);
    }
  }
});

test('the count and time at the top are one stop with meters and the time spelled out', () => {
  const code = card();
  assert.match(code, /<View style=\{styles\.topLabels\} accessible accessibilityLabel=\{countSpoken\}>/);
  assert.match(
    code,
    /const countSpoken = cluster\.count > 1 \? `\$\{cluster\.count\} reports within 75 meters, first \$\{agoSpoken\(cluster\.first_reported_at\)\}` : `1 report, \$\{agoSpoken\(cluster\.last_reported_at\)\}`;/,
  );
});
