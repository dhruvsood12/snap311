import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { STACK_SCALE, textScale } from '../src/textScale.ts';
import { mapRejectedText, mapSaveFailedText } from '../src/a11yText.ts';
import {
  callFilingLabel,
  fileHintText,
  filingPlan,
  openFilingLabel,
  reportFailedHintText,
  routeWhyText,
} from '../src/filing.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const RESULT = readFileSync(join(ROOT, 'mobile', 'src', 'app', 'result.tsx'), 'utf8');
const pack = (id) => JSON.parse(readFileSync(join(ROOT, 'contracts', 'jurisdictions', `${id}.json`), 'utf8'));

const SF_STRINGS = /San Francisco|sf311|SF311|DPW|MTA|PUC/;

const CITIES = [
  { id: 'la', place: 'Los Angeles', service: 'MyLA311' },
  { id: 'sd', place: 'San Diego', service: 'Get It Done' },
];

function declaration(code, name) {
  const from = code.search(new RegExp(`^function ${name}\\b`, 'm'));
  assert.notEqual(from, -1, name);
  return code.slice(from, code.indexOf('\n}\n', from) + 3);
}

function between(code, start, end) {
  const from = code.indexOf(start);
  const to = code.indexOf(end, from);
  assert.notEqual(from, -1, start);
  assert.notEqual(to, -1, end);
  return code.slice(from, to);
}

function build() {
  const parts = ['OpenSf311', 'OpenFiling', 'CallFiling'].map((name) => declaration(RESULT, name)).join('\n');
  const expressions = between(RESULT, 'const filingLink = plan ?', 'const evidence');
  const body = `${parts}\nfunction links(plan) {\n${expressions}\nreturn { filingLink, callLink };\n}\nreturn links;`;
  const js = ts.transpile(body, { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }, 'links.tsx');
  const opened = [];
  const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) };
  const make = new Function(
    'React',
    'SecondaryButton',
    'TextLink',
    'View',
    'Linking',
    'useStyles',
    'openFilingLabel',
    'callFilingLabel',
    js,
  );
  const links = make(
    React,
    SecondaryButton,
    TextLink,
    'View',
    { openURL: (url) => opened.push(url) },
    () => ({}),
    openFilingLabel,
    callFilingLabel,
  );
  return { links, opened };
}

function SecondaryButton(props) {
  return { type: 'SecondaryButton', props };
}
function TextLink(props) {
  return { type: 'TextLink', props };
}

function expand(node) {
  if (!node || typeof node !== 'object') {
    return node;
  }
  if (typeof node.type === 'function') {
    return expand(node.type(node.props));
  }
  return node;
}

const nameOf = (element) => element.props.accessibilityLabel ?? element.props.label;

function strings(value, out = []) {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    value.forEach((item) => strings(item, out));
  } else if (value && typeof value === 'object') {
    Object.entries(value).forEach(([key, item]) => key !== 'onPress' && strings(item, out));
  }
  return out;
}

function filingFor(id, redirect) {
  const data = pack(id);
  const { web, app_ios, app_android, phone } = data.channels;
  if (redirect) {
    return { name: redirect.name, url: redirect.url, phone: redirect.phone, app: null, verified_on: data.last_verified };
  }
  return {
    name: web.name,
    url: web.url,
    phone: phone[0]?.number ?? null,
    app: (app_ios ?? app_android)?.name ?? null,
    verified_on: data.last_verified,
  };
}

function plansFor(city) {
  const data = pack(city.id);
  const where = { id: city.id, kind: data.kind, name: data.name, county: null, near_boundary: false };
  const redirects = Object.values(data.not_handled).map((entry) => entry.redirect);
  const withPhone = redirects.find((redirect) => redirect.phone);
  const withoutPhone = redirects.find((redirect) => !redirect.phone && redirect.url);
  return { where, data, general: filingFor(city.id), withPhone, withoutPhone };
}

const requestType = { name: 'Request', department: null, authority_group: 'streets', live_check: false };

for (const city of CITIES) {
  test(`${city.place} Result: the filing is the pack's own name, with a link role and a name that says ${city.service}`, () => {
    const { where, data, general } = plansFor(city);
    assert.equal(data.id, city.id);
    assert.equal(general.name, city.service);
    const plan = filingPlan(where, general, requestType);
    assert.equal(plan.name, city.service);
    const { links } = build();
    const open = expand(links(plan).filingLink);
    assert.ok(open, 'the Open button renders');
    assert.equal(open.props.accessibilityRole, 'link');
    assert.equal(nameOf(open), `Open ${city.service}`);
    assert.match(nameOf(open), new RegExp(city.service));
    assert.equal(open.props.label, `Open ${city.service}`);
  });

  test(`${city.place} Result: the Open link opens the pack's own address`, () => {
    const { where, general } = plansFor(city);
    const plan = filingPlan(where, general, requestType);
    const { links, opened } = build();
    expand(links(plan).filingLink).props.onPress();
    assert.deepEqual(opened, [pack(city.id).channels.web.url]);
  });

  test(`${city.place} Result: the tel: action shows when the filing has a phone and not when it has none`, () => {
    const { where, general, withPhone, withoutPhone } = plansFor(city);
    const { links, opened } = build();

    if (general.phone) {
      const call = expand(links(filingPlan(where, general, requestType)).callLink);
      assert.ok(call, 'a phone in the pack gives a call action');
      assert.equal(call.props.accessibilityRole, 'link');
      call.props.onPress();
      assert.match(opened.at(-1), /^tel:\+?[0-9]+$/);
      assert.equal(opened.at(-1), `tel:${general.phone.replace(/[^0-9]/g, '')}`);
    }
    if (withPhone) {
      const call = expand(links(filingPlan(where, { ...general, ...withPhone, app: null }, requestType)).callLink);
      assert.ok(call, 'a redirect with a phone gives a call action');
    }

    const noPhone = withoutPhone ? { ...general, ...withoutPhone, app: null } : { ...general, phone: null };
    assert.equal(noPhone.phone, null);
    assert.equal(links(filingPlan(where, noPhone, requestType)).callLink, null, 'no phone, no call action');
    assert.equal(links(filingPlan(where, { ...general, phone: null }, requestType)).callLink, null);
  });

  test(`${city.place} Result: no San Francisco string reaches the resident`, () => {
    const { where, general, withPhone, withoutPhone } = plansFor(city);
    const { links } = build();
    const filings = [general, withPhone && { ...general, ...withPhone }, withoutPhone && { ...general, ...withoutPhone }].filter(Boolean);
    for (const filing of filings) {
      for (const type of [requestType, null]) {
        const plan = filingPlan(where, filing, type);
        const shown = links(plan);
        const seen = [
          ...strings(expand(shown.filingLink)),
          ...strings(expand(shown.callLink)),
          fileHintText(plan),
          reportFailedHintText(plan),
          routeWhyText(plan, type) ?? '',
          mapRejectedText(plan.name),
          mapSaveFailedText(plan.name),
          openFilingLabel(plan),
          plan.phone ? callFilingLabel(plan) : '',
          plan.place,
          plan.name,
        ];
        assert.ok(seen.length > 8);
        for (const text of seen) {
          assert.doesNotMatch(text, SF_STRINGS, text);
          assert.doesNotMatch(text, /sf311/i, text);
        }
      }
    }
    const open = expand(links(filingPlan(where, general, requestType)).filingLink);
    assert.notEqual(open.props.label, 'Open sf311.org');
  });
}

test("Result's route card names the same 311 service and request type as the place card for LA and SD, with no department code; SF and other places are unchanged (round 2)", async () => {
  const { appModule } = await import('./appModules.mjs');
  const { routeTexts } = await appModule('cityService.ts');
  const { routeDetailText, routeWhyText } = await import('../src/filing.ts');
  const departments = /\b(?:BSS|LASAN|OCB|LADOT|RAP|DPW|BSL|LSD|SMD|IED|UFD)\b|[Dd]epartment/;
  for (const city of CITIES) {
    const { where, data, general } = plansFor(city);
    for (const [label, type] of Object.entries(data.types)) {
      const fromServer = { name: type.request_type[0], department: type.department[0] ?? null, authority_group: 'streets', live_check: type.live_check };
      const route = routeTexts(filingPlan(where, general, fromServer), where, fromServer, label);
      assert.equal(route.detail, null, `${city.id} ${label}: no department line`);
      const halves = type.request_type[0].split('/');
      const shown = halves.length === 2 && halves[0].trim() === halves[1].trim() ? halves[0].trim() : type.request_type[0];
      assert.equal(route.why, `${city.service} lists this as ${shown}.`, `${city.id} ${label}: verbatim, except an exact "X / X" shows once`);
      assert.doesNotMatch(route.why, departments, `${city.id} ${label}`);
    }
    for (const label of Object.keys(data.not_handled)) {
      const route = routeTexts(filingPlan(where, general, null), where, null, label);
      assert.deepEqual(route, { detail: null, why: `${city.service} has no matching category for this. Pick the closest one if you file.` }, `${city.id} ${label}: the service only, never a guess`);
    }
  }
  const sd = plansFor(CITIES[1]);
  assert.equal(routeTexts(filingPlan(sd.where, sd.general, requestType), sd.where, requestType, 'curb_ramp_defect').why, 'Get It Done lists this as Pavement Maintenance / DAMAGED CURB, CONCRETE CURB RAMPS REPAIR ISSUE.');
  assert.equal(routeTexts(filingPlan(sd.where, sd.general, requestType), sd.where, requestType, 'garbage_debris').why, 'Get It Done lists this as Illegal Dumping.', 'an exact "Illegal Dumping / Illegal Dumping" shows once');
  assert.equal(routeTexts(filingPlan(sd.where, sd.general, requestType), sd.where, requestType, 'litter_receptacle').why, 'Get It Done lists this as Trash/Recycling Collection / Street Litter Container.', 'halves that differ stay verbatim');
  const fontana = { id: 'ca_generic', kind: 'ca_city', name: 'Fontana', county: 'San Bernardino', near_boundary: false };
  const generic = { name: 'Request', department: 'Public Works', authority_group: 'streets', live_check: false };
  const plan = filingPlan(fontana, { name: 'City of Fontana', url: null, phone: null, app: null, verified_on: null }, generic);
  assert.deepEqual(routeTexts(plan, fontana, generic, 'graffiti'), { detail: routeDetailText(generic), why: routeWhyText(plan, generic) }, 'other California places keep the server request type');
  const result = RESULT.replace(/\s+/g, ' ');
  assert.match(result, /const route = plan \? routeTexts\(plan, city\?\.jurisdiction, city\?\.request_type, city === report && report \? report\.category : selected\) : null;/);
  assert.match(result, /\{plan \? \( <RoutedCard name=\{plan\.place\} detail=\{route\?\.detail\} group=\{group\} why=\{route\?\.why\} \/>/);
  assert.match(result, /agency: service \? null : plan \? \(city\?\.request_type\?\.department \?\? null\) : chosen\.agency/, 'the copied details name no LA or SD department either');
  assert.match(result, /text=\{reportText\(report, reportName \?\? \(notCityIssue \? 'Not a city issue' : chosen\.name\), input\.address, location, service \? null : report\.agency\)\}/, 'nor does the copied report');
  assert.doesNotMatch(result, /routeDetailText\(city/, 'Result reads the route through routeTexts');
});

test('the Result screen falls back to the SF button only when there is no city plan', () => {
  const { links } = build();
  const sf = expand(links(null).filingLink);
  assert.equal(sf.props.label, 'Open sf311.org');
  assert.equal(links(null).callLink, null);
});

const PARTS = readFileSync(join(ROOT, 'mobile', 'src', 'components', 'ResultParts.tsx'), 'utf8');

function routedCard(fontScale) {
  const js = ts.transpile(
    `${declaration(PARTS.replace(/^export function/gm, 'function'), 'RoutedCard')}\nreturn RoutedCard;`,
    { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
    'RoutedCard.tsx',
  );
  const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) };
  const names = ['React', 'useStyles', 'useTheme', 'useWindowDimensions', 'textScale', 'STACK_SCALE', 'authorityOf', 'View', 'Text', 'Label', 'Badge', 'GroupTile', 'groupName'];
  const values = [
    React,
    () => ({ who: { flexDirection: 'row', alignItems: 'center' } }),
    () => ({ colors: {}, type: {} }),
    () => ({ fontScale }),
    textScale,
    STACK_SCALE,
    () => null,
    'View',
    'Text',
    'Label',
    'Badge',
    'GroupTile',
    () => 'Streets',
  ];
  const card = new Function(...names, js)(...values);
  return card({ name: 'Street and Environmental Services', group: 'streets' });
}

function findWho(node) {
  if (!node || typeof node !== 'object') {
    return null;
  }
  if (Array.isArray(node.props?.style) && node.props.style[0]?.flexDirection === 'row') {
    return node;
  }
  return [...(node.children ?? [])].map(findWho).find(Boolean) ?? null;
}

test('the RoutedCard group tile centres at default size and leads from the top once the text stacks', () => {
  const align = (fontScale) => findWho(routedCard(fontScale)).props.style[1].alignItems;
  assert.equal(align(1), 'center');
  assert.equal(align(STACK_SCALE - 0.01), 'center');
  assert.equal(align(STACK_SCALE), 'flex-start');
  assert.equal(align(3), 'flex-start');
});

test('filing links and phone text are capped, and NUL is refused', async () => {
  const { safeUrl, telUrl } = await import('../src/filing.ts');
  const host = 'https://myla311.lacity.gov/';
  assert.equal(safeUrl(`${host}${'a'.repeat(2048 - host.length)}`)?.length, 2048);
  assert.equal(safeUrl(`${host}${'a'.repeat(2049 - host.length)}`), null);
  assert.equal(safeUrl('https://myla311.lacity.gov/\0x'), null);
  assert.equal(telUrl('311\0'), null);
  const where = { id: 'la', kind: 'adapter_city', name: 'Los Angeles', county: null, near_boundary: false };
  const filing = (patch) => ({ name: 'MyLA311', url: 'https://myla311.lacity.gov', phone: '311', app: null, verified_on: null, ...patch });
  assert.equal(filingPlan(where, filing({}), null).phone, '311');
  const long = `(213) 473-3231 ${' '.repeat(10)}${'ext 1'.repeat(10)}`;
  assert.ok(long.length > 64);
  assert.equal(filingPlan(where, filing({ phone: long }), null).phone, null);
  assert.equal(filingPlan(where, filing({ phone: long }), null).tel, null);
  assert.equal(filingPlan(where, filing({ phone: '3\0' }), null).phone, null);
  assert.equal(filingPlan(where, filing({ name: 'My\0LA' }), null).name, 'Los Angeles');
});

function groupTile(group) {
  const marks = between(PARTS, 'const GROUP_MARKS', '\n};\n') + '\n};\n';
  const js = ts.transpile(
    `${marks}\n${declaration(PARTS.replace(/^export function/gm, 'function'), 'GroupTile')}\nreturn GroupTile;`,
    { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
    'GroupTile.tsx',
  );
  const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) };
  const colors = { groupStreets: '#s', groupTraffic: '#t', groupWater: '#w', groupCleanliness: '#c', groupOther: '#o', onGroup: '#f' };
  const tile = new Function('React', 'useStyles', 'useTheme', 'View', 'Icon', js)(
    React,
    () => ({ groupTile: {} }),
    () => ({ colors }),
    'View',
    'Icon',
  );
  return tile({ group });
}

test('the group tile falls back to the neutral tile for a group it does not know', () => {
  const known = groupTile('streets');
  assert.equal(known.props.style[1].backgroundColor, '#s');
  for (const group of ['future_group', '', undefined, null]) {
    const tile = groupTile(group);
    assert.equal(tile.props.style[1].backgroundColor, '#o', String(group));
    assert.equal(tile.children[0].props.name, 'groupOther');
  }
});
