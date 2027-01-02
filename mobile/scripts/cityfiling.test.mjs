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
  callFilingName,
  fileHintText,
  filingPlan,
  openFilingLabel,
  openReportPageLabel,
  reportFailedHintText,
  routeWhyText,
} from '../src/filing.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const RESULT = readFileSync(join(ROOT, 'mobile', 'src', 'app', 'result.tsx'), 'utf8');
const pack = (id) => JSON.parse(readFileSync(join(ROOT, 'contracts', 'jurisdictions', `${id}.json`), 'utf8'));
const LABELS = JSON.parse(readFileSync(join(ROOT, 'contracts', 'categories.json'), 'utf8')).classes.map((entry) => entry.label);
const UI = readFileSync(join(ROOT, 'mobile', 'src', 'components', 'ui.tsx'), 'utf8');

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
  const body = `${parts}\nfunction links(plan, sf = plan === null, elsewhere = null) {\n${expressions}\nreturn { filingLink, callLink };\n}\nreturn links;`;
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
    'Text',
    'openFilingLabel',
    'openReportPageLabel',
    'callFilingLabel',
    'callFilingName',
    js,
  );
  const links = make(
    React,
    SecondaryButton,
    TextLink,
    'View',
    { openURL: (url) => opened.push(url) },
    () => ({}),
    'Text',
    openFilingLabel,
    openReportPageLabel,
    callFilingLabel,
    callFilingName,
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

function marked(line, label) {
  return line.reports_for === 'all' || (Array.isArray(line.reports_for) && line.reports_for.includes(label));
}

function withLine(filing, line) {
  const phone = line ? { phone: line.number, phone_label: line.label } : { phone: null };
  return { name: filing.name, url: filing.url, ...phone, app: filing.app, verified_on: filing.verified_on };
}

function filingFor(id, redirect, label = 'graffiti') {
  const data = pack(id);
  const { web, app_ios, app_android, phone } = data.channels;
  if (redirect) {
    const line = redirect.phone ? (phone.find((one) => one.number === redirect.phone && marked(one, label)) ?? null) : null;
    return withLine({ name: redirect.name, url: redirect.url, app: null, verified_on: redirect.url ? data.last_verified : null }, line);
  }
  const line = phone.find((one) => marked(one, label)) ?? null;
  return withLine({ name: web.name, url: web.url, app: (app_ios ?? app_android)?.name ?? null, verified_on: data.last_verified }, line);
}

function plansFor(city) {
  const data = pack(city.id);
  const where = { id: city.id, kind: data.kind, name: data.name, county: null, near_boundary: false };
  const redirects = Object.values(data.not_handled).map((entry) => filingFor(city.id, entry.redirect));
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
      const call = parts(expand(links(filingPlan(where, general, requestType)).callLink)).map(expand).find((part) => part.type === 'TextLink');
      assert.ok(call, 'a phone the pack marks for the label gives a call action');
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
          plan.phone ? callFilingName(plan) : '',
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
  const departments = /\b(?:BSS|LASAN|OCB|LADOT|RAP|DPW|BSL|LSD|SMD|IED|UFD)\b|[Dd]epartment/;
  for (const city of CITIES) {
    const { where, data, general } = plansFor(city);
    for (const [label, type] of Object.entries(data.types)) {
      const fromServer = { name: type.request_type[0], department: type.department[0] ?? null, authority_group: 'streets', live_check: type.live_check };
      const route = routeTexts(filingPlan(where, general, fromServer), where, fromServer, label);
      assert.equal(route.detail, null, `${city.id} ${label}: no department line`);
      const each = type.request_type
        .map((one) => one.replace(/ \(all details\)$| \*$/, ''))
        .map((one) => {
          const halves = one.split('/');
          return `“${halves.length === 2 && halves[0].trim() === halves[1].trim() ? halves[0].trim() : one}”`;
        });
      const shown = each.length > 1 ? `${each.slice(0, -1).join(', ')} or ${each.at(-1)}` : each[0];
      assert.equal(route.why, `${city.service} lists this as ${shown}.`, `${city.id} ${label}: every pack type, in pack order, verbatim but for the match notes and an exact "X / X", one quoted option per filing-app choice (round 9)`);
      assert.doesNotMatch(route.why, departments, `${city.id} ${label}`);
    }
    for (const label of Object.keys(data.not_handled)) {
      const route = routeTexts(filingPlan(where, general, null), where, null, label);
      assert.deepEqual(route, { detail: null, why: `${city.service} has no matching category for this. Pick the closest one if you file.` }, `${city.id} ${label}: the service only, never a guess`);
    }
  }
  const sd = plansFor(CITIES[1]);
  assert.equal(routeTexts(filingPlan(sd.where, sd.general, requestType), sd.where, requestType, 'curb_ramp_defect').why, 'Get It Done lists this as “Pavement Maintenance / DAMAGED CURB”, “Pavement Maintenance / CONCRETE CURB RAMPS REPAIR ISSUE” or “Sidewalk Repair Issue / Curb Maintenance”.');
  assert.equal(routeTexts(filingPlan(sd.where, sd.general, requestType), sd.where, requestType, 'garbage_debris').why, 'Get It Done lists this as “Illegal Dumping”.', 'an exact "Illegal Dumping / Illegal Dumping" shows once');
  assert.equal(routeTexts(filingPlan(sd.where, sd.general, requestType), sd.where, requestType, 'litter_receptacle').why, 'Get It Done lists this as “Trash/Recycling Collection / Street Litter Container”.', 'halves that differ stay verbatim');
  const fontana = { id: 'ca_generic', kind: 'ca_city', name: 'Fontana', county: 'San Bernardino', near_boundary: false };
  const generic = { name: 'Request', department: 'Public Works', authority_group: 'streets', live_check: false };
  const plan = filingPlan(fontana, { name: 'City of Fontana', url: null, phone: null, app: null, verified_on: null }, generic);
  assert.deepEqual(routeTexts(plan, fontana, generic, 'graffiti'), { detail: null, why: "Fixline doesn't have a reporting link for City of Fontana. Look for 311 or public works on its website." }, 'another California place gets the line that says there is no link, whatever request type a server sends');
  const result = RESULT.replace(/\s+/g, ' ');
  assert.match(result, /const route = plan \? routeTexts\(plan, city\?\.jurisdiction \?\? \(cityId \? \{ id: cityId \} : null\), city\?\.request_type, routeLabel\) : null;/);
  assert.match(result, /\{plan \? \( <RoutedCard nameRef=\{routeName\} name=\{plan\.place\} detail=\{route\?\.detail\} group=\{group\} why=\{route\?\.why\} \/>/);
  assert.match(result, /line: service \? serviceCategoryText\(service, selected\) : plan \? departmentLine\(city\?\.request_type\?\.department \?\? null\) : sf \? departmentLine\(chosen\.agency\) : null,/, 'the copied details name the city category for LA and SD, never a department, and the San Francisco one only in San Francisco (#319)');
  assert.match(result, /text=\{reportText\( report, reportName \?\? \(notCityIssue \? 'Not a city issue' : chosen\.name\), input\.address, location, service \? serviceCategoryText\(service, report\.category\) : departmentLine\(report\.agency\), \)\}/, 'nor does the copied report');
  assert.doesNotMatch(result, /routeDetailText\(city/, 'Result reads the route through routeTexts');
});

test('round 7 B1: an LA or SD Result routes from bundled pack data at once, with no SF routing in text, speech or copy while /context is pending or has failed', async () => {
  const { appModule } = await import('./appModules.mjs');
  const S = await appModule('cityService.ts');
  const T = await import('../src/a11yText.ts');
  const { agencyTitle } = await appModule('categories.ts');
  const SF_WORDS = /San Francisco|sf311|SF311|DPW|\bMTA\b|\bPUC\b|Public Works|Street and Environmental Services|Usually handled by/;
  const SF_POINT = { lat: 37.7614, lng: -122.4313 };
  for (const [point, id, place, channel, url, label, types] of [
    [{ lat: 34.1867, lng: -118.4487 }, 'la', 'Los Angeles', 'MyLA311', 'https://myla311.lacity.gov', 'garbage_debris', '“Illegal Dumping Item Pickup”'],
    [{ lat: 32.8328, lng: -117.2713 }, 'sd', 'San Diego', 'Get It Done', 'https://www.sandiego.gov/get-it-done', 'graffiti', '“Graffiti - Public” or “Graffiti - Private”'],
  ]) {
    for (const [state, city] of [['pending', null], ['failed', undefined], ['a body with no jurisdiction', { jurisdiction: null }]]) {
      const where = `${id} ${state}`;
      const plan = S.resultPlan(city, point);
      assert.deepEqual(plan, { place, name: channel, url, phone: null, phoneLabel: null, tel: null, app: null, general: false, outside: false }, where);
      const cityId = S.routeCityId(city, point);
      assert.equal(cityId, id, where);
      const service = S.cityServiceOf(cityId);
      const route = S.routeTexts(plan, { id: cityId }, undefined, label);
      assert.deepEqual(route, { detail: null, why: `${channel} lists this as ${types}.` }, where);
      assert.equal(openFilingLabel(plan), `Open ${channel}`);
      assert.equal(reportFailedHintText(plan), `Try again, or copy the details and file them with ${channel} yourself.`);
      assert.equal(S.serviceCategoryText(service, label), `${channel} category: ${types}`);
      assert.equal(S.pickerSourceText(service, label), `${channel}: ${types}`);
      const spoken = T.classificationText('Graffiti', 0.38, S.routedName(point, 'PW - Street and Environmental Services'));
      assert.equal(spoken, `Graffiti, 38 percent confident. Routed to ${place}.`, where);
      assert.equal(T.writerOffText(place, channel), `Fixline can't write reports for ${place} yet. Copy the details and file them with ${channel}.`);
      for (const text of [openFilingLabel(plan), fileHintText(plan), reportFailedHintText(plan), route.why, S.serviceCategoryText(service, label), S.pickerSourceText(service, label), spoken, plan.place, plan.name]) {
        assert.doesNotMatch(text, SF_WORDS, `${where}: ${text}`);
      }
    }
  }
  assert.equal(S.resultPlan(null, SF_POINT), null, 'an SF point keeps the v1 SF path');
  assert.equal(S.resultPlan(null, null), null, 'no point keeps the v1 SF path');
  assert.equal(S.routedName(SF_POINT, 'PW - Street and Environmental Services'), agencyTitle('PW - Street and Environmental Services'));
  const sfJurisdiction = { id: 'sf', kind: 'adapter_city', name: 'San Francisco', county: 'San Francisco', near_boundary: false };
  assert.equal(S.resultPlan({ jurisdiction: sfJurisdiction, filing: null, request_type: null }, { lat: 34.1867, lng: -118.4487 }), null, 'once the server answers, its jurisdiction decides');
  assert.equal(S.routeCityId({ jurisdiction: sfJurisdiction }, { lat: 34.1867, lng: -118.4487 }), 'sf');
  const fontana = { id: 'ca_generic', kind: 'ca_city', name: 'Fontana', county: 'San Bernardino', near_boundary: false };
  assert.equal(S.resultPlan({ jurisdiction: fontana, filing: null, request_type: null }, { lat: 34.1867, lng: -118.4487 }).place, 'Fontana');
  const la = S.cityServiceOf('la');
  assert.equal(S.serviceCategoryText(la, 'abandoned_vehicle'), null, 'no type in the pack: the copied line is omitted');
  assert.equal(S.pickerSourceText(la, 'abandoned_vehicle'), 'Not listed in MyLA311');
  assert.equal(S.serviceWhyText(la, 'tree_issue'), 'MyLA311 lists this as “Tree Emergency”, “Tree Obstruction” or “Street Tree Inspection”.');
  assert.equal(S.cityServiceOf('sf'), null);
  const result = RESULT.replace(/\s+/g, ' ');
  assert.match(result, /const plan = resultPlan\(city, location\);/, 'the plan falls back to the bundled pack for an LA or SD point');
  assert.match(result, /const cityId = routeCityId\(city, location\); const service = cityServiceOf\(cityId\);/);
  assert.match(result, /focusSoon\('heading', \[classificationText\(name, top\.prob, routedName\(location, agency\)\)\]\);/, 'the city name is spoken, never an SF agency');
  assert.match(result, /const failedHint = plan \? reportFailedHintText\(plan\) : sf \? SF_FAILED_HINT : '';/);
  assert.match(result, /const fileHint = plan \? fileHintText\(plan\) : sf \? SF_FILE_HINT : NO_REPORT_HINT;/);
  assert.match(result, /source: service \? pickerSourceText\(service, category\.label\) : sf \? `Usually \$\{agencyTitle\(category\.primary_agency\)\}` : groupName\(groupOf\(category\.label\)\),/, 'the picker names the city category for LA and SD; SF keeps Usually, and any other place reads the kind of work (#319)');
  assert.match(result, /body=\{ notYetLine \?\? `\$\{reportError \?\? ''\} Your photo, category and choices are kept\. \$\{failedHint\}`\.trim\(\) \}/, 'a 503 not yet for LA or SD reads design line as the whole error body');
  assert.match(result, /const notYet = e instanceof ApiError && e\.code === 'not_yet'; const unsure = !!location && !plan && !city\?\.jurisdiction; setReportError\(reportFailure\(e\)\); setNotYetLine\(notYet \? \(unsure \? writerOffHereText\(\) : noReportText\(city, location, false, selected\)\) : null\); if \(notYet\) \{ setRefused\(unsure \? 'place' : 'city'\); \}/);
});

test('round 8: the picker shows the city "Routes to" card for an LA or SD pick, and the SF card only when there is no city plan', async () => {
  const { appModule } = await import('./appModules.mjs');
  const S = await appModule('cityService.ts');
  const { groupOf, agencyTitle, agencyUnit } = await appModule('categories.ts');
  const { renderApp, shownText } = await import('./renderApp.mjs');
  const start = RESULT.indexOf('{pending && service && plan ? (');
  assert.ok(start >= 0, 'the picker card first checks for a city plan');
  const end = RESULT.indexOf('<View style={styles.footer}>', start);
  const expression = RESULT.slice(start + 1, RESULT.lastIndexOf('}', end));
  const js = ts.transpile(`return (${expression});`, { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }, 'card.tsx');
  const RoutedCard = 'RoutedCard';
  const React = { createElement: (type, props) => ({ type, props: props ?? {} }) };
  const card = (scope) =>
    new Function('React', 'RoutedCard', 'pending', 'service', 'plan', 'sf', 'pendingInfo', 'top', 'groupOf', 'serviceWhyText', 'agencyTitle', 'agencyUnit', 'routeWhy', js)(
      React,
      RoutedCard,
      scope.pending,
      scope.service,
      scope.plan,
      scope.sf ?? scope.plan === null,
      scope.pendingInfo,
      { label: 'pavement_defect' },
      groupOf,
      S.serviceWhyText,
      agencyTitle,
      agencyUnit,
      (agency) => `SF why for ${agency}`,
    );
  const van = { lat: 34.1867, lng: -118.4487 };
  const la = { service: S.cityServiceOf('la'), plan: S.resultPlan(null, van), pendingInfo: { agency: 'PW - Street and Sewer Repair' } };
  const shown = card({ ...la, pending: 'pavement_defect' });
  assert.equal(shown.type, RoutedCard);
  assert.deepEqual(shown.props, { label: 'Routes to', right: 'Model pick', name: 'Los Angeles', detail: null, group: 'streets', why: 'MyLA311 lists this as “Street Pavement Issues”.' });
  assert.equal(card({ ...la, pending: 'graffiti' }).props.right, 'Your pick');
  assert.equal(card({ ...la, pending: 'graffiti', pendingInfo: { agency: null } }).props.name, 'Los Angeles', 'whenever a pick is pending, even with no SF agency');
  assert.equal(card({ ...la, pending: null }), null);
  const html = await renderApp('components/ResultParts.tsx', 'RoutedCard', shown.props);
  const text = shownText(html);
  assert.match(text, /Routes to/);
  assert.match(text, /Los Angeles/);
  assert.match(text, /MyLA311 lists this as “Street Pavement Issues”\./);
  assert.doesNotMatch(text, /San Francisco|Public Works|Street and Sewer Repair|DPW|SF why/, 'no SF agency on an LA pick');
  const sf = card({ pending: 'pavement_defect', service: null, plan: null, pendingInfo: { agency: 'PW - Street and Sewer Repair' } });
  assert.equal(sf.props.name, agencyTitle('PW - Street and Sewer Repair'), 'SF keeps its card');
  assert.equal(sf.props.why, 'SF why for PW - Street and Sewer Repair');
  const fontana = { id: 'ca_generic', kind: 'ca_city', name: 'Fontana', county: 'San Bernardino', near_boundary: false };
  const generic = S.resultPlan({ jurisdiction: fontana, filing: null, request_type: null }, van);
  assert.equal(card({ pending: 'pavement_defect', service: null, plan: generic, pendingInfo: { agency: 'PW - Street and Sewer Repair' } }), null, '`!plan` is pinned: a non-SF plan with no city service never shows the SF card');
});

test('round 9: a 503 not yet speaks the writer-off line and offers no Try again (L-c)', () => {
  const result = RESULT.replace(/\s+/g, ' ');
  assert.match(result, /const line = notYetLine \?\? reportFailedText\(reportError\); if \(pickerOpen\.current\) \{ reportFailed\.current = line; \} else if \(notYetLine\) \{ focusSoon\('fault'\); \} else \{ say\(line\); \}/, 'the spoken failure is the writer-off line for not yet');
  assert.match(result, /const notYet = e instanceof ApiError && e\.code === 'not_yet'; const unsure = !!location && !plan && !city\?\.jurisdiction; setReportError\(reportFailure\(e\)\); setNotYetLine\(notYet \? \(unsure \? writerOffHereText\(\) : noReportText\(city, location, false, selected\)\) : null\); if \(notYet\) \{ setRefused\(unsure \? 'place' : 'city'\); \}/, 'the line is the one the error card shows');
  assert.match(result, /const canReport = !refused && offersReport\(context, location\);/, 'after a not yet no report is offered again, since it can only fail again (#242)');
  assert.match(result, /\) : !report && !canReport \? \( <> \{reportState === 'error' \? null : <Text style=\{type\.bodyMuted\}>\{noReportLine\}<\/Text>\} <CopyButton text=\{details\} label=\{copyLabel\} primary \/>/, 'the error card has the line already, so it stands there once, and Copy details comes next');
  assert.match(result, /const details = detailsText\([^]*<CopyButton text=\{details\} label=\{copyLabel\} \/>/, 'Copy details stays, the way to file it yourself');
});

test("round 9 L-d: design's separator rule, one quoted option per filing-app choice, in the why line, the picker and Copy details", async () => {
  const { appModule } = await import('./appModules.mjs');
  const S = await appModule('cityService.ts');
  const la = S.cityServiceOf('la');
  const sd = S.cityServiceOf('sd');
  for (const [service, label, line] of [
    [sd, 'curb_ramp_defect', 'Get It Done lists this as “Pavement Maintenance / DAMAGED CURB”, “Pavement Maintenance / CONCRETE CURB RAMPS REPAIR ISSUE” or “Sidewalk Repair Issue / Curb Maintenance”.'],
    [sd, 'traffic_sign', 'Get It Done lists this as “Traffic Sign Maintenance” or “ROW Maintenance / SIGN - MAINT”.'],
    [sd, 'sidewalk_defect', 'Get It Done lists this as “Sidewalk Repair Issue”.'],
    [sd, 'streetlight', 'Get It Done lists this as “Street Light Maintenance”.'],
    [sd, 'tree_issue', 'Get It Done lists this as “Tree Maintenance”.'],
    [sd, 'garbage_debris', 'Get It Done lists this as “Illegal Dumping”.'],
    [sd, 'litter_receptacle', 'Get It Done lists this as “Trash/Recycling Collection / Street Litter Container”.'],
    [sd, 'graffiti', 'Get It Done lists this as “Graffiti - Public” or “Graffiti - Private”.'],
    [la, 'illegal_posting', 'MyLA311 lists this as “Illegal Sign Removal, News Rack Issues”.'],
    [la, 'tree_issue', 'MyLA311 lists this as “Tree Emergency”, “Tree Obstruction” or “Street Tree Inspection”.'],
  ]) {
    assert.equal(S.serviceWhyText(service, label), line, label);
  }
  assert.equal(S.pickerSourceText(sd, 'curb_ramp_defect'), 'Get It Done: “Pavement Maintenance / DAMAGED CURB”, “Pavement Maintenance / CONCRETE CURB RAMPS REPAIR ISSUE” or “Sidewalk Repair Issue / Curb Maintenance”');
  assert.equal(S.serviceCategoryText(sd, 'traffic_sign'), 'Get It Done category: “Traffic Sign Maintenance” or “ROW Maintenance / SIGN - MAINT”');
  assert.equal(S.serviceWhyText(la, 'abandoned_vehicle'), 'MyLA311 has no matching category for this. Pick the closest one if you file.', 'the empty cases are unchanged');
  assert.equal(S.pickerSourceText(la, 'abandoned_vehicle'), 'Not listed in MyLA311');
  assert.equal(S.serviceCategoryText(la, 'abandoned_vehicle'), null);
  const options = (text) => (text.match(/“[^”]*”/g) ?? []).length;
  const pack = JSON.parse(readFileSync(join(ROOT, 'contracts', 'jurisdictions', 'sd.json'), 'utf8'));
  for (const [label, type] of Object.entries(pack.types)) {
    if (type.request_type.length > 0) {
      assert.equal(options(S.serviceWhyText(sd, label)), type.match.length, `sd ${label}: one option per match entry`);
      assert.equal(options(S.pickerSourceText(sd, label)), type.match.length, `sd ${label}: the picker too`);
      assert.equal(options(S.serviceCategoryText(sd, label)), type.match.length, `sd ${label}: and Copy details`);
    }
  }
  assert.equal(options(S.serviceWhyText(la, 'illegal_posting')), 1, 'a comma inside one LA name never splits it');
  assert.equal(S.serviceWhyText({ ...sd, requestTypes: { x: ['A / B, C'] } }, 'x'), 'Get It Done lists this as “A / B, C”.', 'a comma never splits a pack string');
  assert.equal(S.serviceWhyText({ ...sd, requestTypes: { x: ['A (all details) *'] } }, 'x'), 'Get It Done lists this as “A (all details)”.', 'one trailing note is dropped, nothing more');
  const code = readFileSync(join(ROOT, 'mobile', 'src', 'cityService.ts'), 'utf8');
  assert.equal((code.match(/\bformatType\b/g) ?? []).length, 2, 'one formatter, used once, for all three lines');
  assert.match(code, /const shown = requestTypes\.map\(formatType\);/);
});

test("row 21: San Diego's pack names each Get It Done curb detail on its own, so the app shows each pack string as is and reads the bytes its display split produced", async () => {
  const { appModule } = await import('./appModules.mjs');
  const S = await appModule('cityService.ts');
  const sd = S.cityServiceOf('sd');
  assert.deepEqual(sd.requestTypes.curb_ramp_defect, ['Pavement Maintenance / DAMAGED CURB', 'Pavement Maintenance / CONCRETE CURB RAMPS REPAIR ISSUE', 'Sidewalk Repair Issue / Curb Maintenance']);
  assert.equal(S.serviceWhyText(sd, 'curb_ramp_defect'), 'Get It Done lists this as “Pavement Maintenance / DAMAGED CURB”, “Pavement Maintenance / CONCRETE CURB RAMPS REPAIR ISSUE” or “Sidewalk Repair Issue / Curb Maintenance”.', 'the Why row, byte for byte what the display split produced');
  assert.equal(S.pickerSourceText(sd, 'curb_ramp_defect'), 'Get It Done: “Pavement Maintenance / DAMAGED CURB”, “Pavement Maintenance / CONCRETE CURB RAMPS REPAIR ISSUE” or “Sidewalk Repair Issue / Curb Maintenance”', 'the picker, unchanged');
  assert.equal(S.serviceCategoryText(sd, 'curb_ramp_defect'), 'Get It Done category: “Pavement Maintenance / DAMAGED CURB”, “Pavement Maintenance / CONCRETE CURB RAMPS REPAIR ISSUE” or “Sidewalk Repair Issue / Curb Maintenance”', 'Copy details, unchanged');
  const combined = { ...sd, requestTypes: { curb_ramp_defect: ['Pavement Maintenance / DAMAGED CURB, CONCRETE CURB RAMPS REPAIR ISSUE', 'Sidewalk Repair Issue / Curb Maintenance'] } };
  assert.equal(S.serviceWhyText(combined, 'curb_ramp_defect'), 'Get It Done lists this as “Pavement Maintenance / DAMAGED CURB, CONCRETE CURB RAMPS REPAIR ISSUE” or “Sidewalk Repair Issue / Curb Maintenance”.', 'the old combined string would now show whole: the split lives in the pack, not the app');
  assert.ok(!Object.hasOwn(sd, 'matches'), 'the app bundles no match entries');
  const code = readFileSync(join(ROOT, 'mobile', 'src', 'cityService.ts'), 'utf8');
  assert.doesNotMatch(code, /\bmatches\b|typeOptions|\bMatch\b/, 'no display split is left');
});

test('round 7 L5: every request type a label lists stays short enough to join, so the list never reads ambiguously', async () => {
  for (const city of CITIES) {
    const data = pack(city.id);
    for (const [label, type] of Object.entries(data.types)) {
      assert.ok(type.request_type.length <= 4, `${city.id} ${label}: ${type.request_type.length} types; the join is "A, B or C" with no "or N more"`);
      if (type.request_type.length >= 3) {
        for (const one of type.request_type) {
          assert.doesNotMatch(one, /,/, `${city.id} ${label}: "${one}" has a comma, so a 3+ type list would read ambiguously`);
        }
      }
    }
  }
});

const LA_WHERE = { id: 'la', kind: 'adapter_city', name: 'Los Angeles', county: 'Los Angeles', near_boundary: false };
const SD_WHERE = { id: 'sd', kind: 'adapter_city', name: 'San Diego', county: 'San Diego', near_boundary: false };
const LA_JOLLA = { lat: 32.8328, lng: -117.2713 };

function parts(node) {
  return (node.children ?? []).flat().filter((child) => child !== null && child !== undefined && child !== false);
}

test('S1: no San Diego filing offers a call for any label, and the urgent dispatch line never reaches the Result', async () => {
  const data = pack('sd');
  const dispatch = data.channels.phone.find((line) => /urgent/i.test(line.label));
  assert.ok(dispatch, 'the pack still lists the dispatch line, for the record');
  assert.equal(dispatch.reports_for, undefined, 'the dispatch line is marked for no label');
  const { links } = build();
  const { mockApi } = await import('./appModules.mjs').then(({ appModule }) => appModule('api/mock.ts'));
  assert.equal(LABELS.length, 17);
  for (const label of LABELS) {
    const filing = filingFor('sd', data.not_handled[label]?.redirect, label);
    assert.equal(filing.phone, null, label);
    for (const type of [requestType, null]) {
      const plan = filingPlan(SD_WHERE, filing, type);
      assert.equal(plan.phone, null, label);
      assert.equal(plan.tel, null, label);
      assert.equal(links(plan).callLink, null, `${label}: no call action`);
      assert.ok(!fileHintText(plan).includes(dispatch.number), label);
    }
    const mocked = await mockApi.context(label, LA_JOLLA);
    assert.equal(mocked.jurisdiction.id, 'sd');
    assert.equal(mocked.filing.phone, null, `mock ${label}`);
    assert.ok(!('phone_label' in mocked.filing), `mock ${label}`);
    assert.equal(links(filingPlan(mocked.jurisdiction, mocked.filing, mocked.request_type)).callLink, null, `mock ${label}`);
  }
  const before = { name: 'Get It Done', url: 'https://www.sandiego.gov/get-it-done', phone: dispatch.number, app: 'Get It Done San Diego', verified_on: data.last_verified };
  assert.equal(links(filingPlan(SD_WHERE, before, requestType)).callLink, null, 'a server that still sends the number without its label gets no call action');
});

test('S1: a phone with no label is never offered, so an older server or a generic place shows no call and no number', () => {
  const { links } = build();
  const fontana = { id: 'ca_generic', kind: 'ca_city', name: 'Fontana', county: 'San Bernardino', near_boundary: false };
  const generic = { name: 'Fontana', url: 'https://www.fontana311.org/s/', phone: '909-350-7600', app: 'Fontana 311', verified_on: '2026-12-17' };
  const plan = filingPlan(fontana, generic, null);
  assert.equal(plan.phone, null);
  assert.equal(plan.phoneLabel, null);
  assert.equal(plan.tel, null);
  assert.equal(links(plan).callLink, null);
  assert.deepEqual([plan.url, plan.app], [null, null], 'nor the link or the app of a place outside the three cities');
  assert.equal(links(plan).filingLink, null);
  assert.equal(fileHintText(plan), 'We never file for you. Report it to Fontana directly.', 'never "Call 909-350-7600 to report it."');
  for (const phone_label of [undefined, null, '', '   ', 5, 'a\0b']) {
    const one = filingPlan(LA_WHERE, { ...filingFor('la'), phone_label }, requestType);
    assert.equal(one.phone, null, String(phone_label));
    assert.equal(links(one).callLink, null, String(phone_label));
  }
});

test('S1: the LA call link reads "Call 311", its label sits on its own line under it, hidden from screen readers, and the link is named "Call 311, Inside Los Angeles"', () => {
  const filing = filingFor('la');
  assert.deepEqual([filing.phone, filing.phone_label], ['311', 'Inside Los Angeles']);
  assert.deepEqual(filing, contractExampleFiling(), 'the same filing as the LA contract example');
  const plan = filingPlan(LA_WHERE, filing, requestType);
  assert.equal(plan.phoneLabel, 'Inside Los Angeles');
  const { links, opened } = build();
  const call = expand(links(plan).callLink);
  assert.equal(call.type, 'View');
  assert.ok(!JSON.stringify(call.props.style ?? {}).includes('row'), 'a column: the label is never in the same row as the link');
  const [link, caption, ...rest] = parts(call).map(expand);
  assert.equal(rest.length, 0);
  assert.equal(link.type, 'TextLink');
  assert.equal(link.props.label, 'Call 311');
  assert.equal(link.props.accessibilityRole, 'link');
  assert.equal(link.props.accessibilityLabel, 'Call 311, Inside Los Angeles');
  assert.ok(link.props.accessibilityLabel.startsWith(link.props.label), 'the name starts with the visible text (WCAG 2.5.3)');
  assert.equal(link.props.style, undefined, 'the link keeps the TextLink target');
  link.props.onPress();
  assert.deepEqual(opened, ['tel:311']);
  assert.equal(caption.type, 'Text');
  assert.deepEqual(parts(caption), ['Inside Los Angeles']);
  assert.equal(caption.props.accessibilityElementsHidden, true, 'VoiceOver does not read the label twice');
  assert.equal(caption.props.importantForAccessibility, 'no-hide-descendants', 'nor does TalkBack');
  assert.equal(caption.props.numberOfLines, undefined, 'the label wraps freely');
  assert.match(UI.replace(/\s+/g, ' '), / textLink: \{ minHeight: 48, minWidth: 48, /, 'the TextLink target stays 48 pt');
  assert.equal(callFilingLabel(plan), 'Call 311');
  assert.equal(callFilingName(plan), 'Call 311, Inside Los Angeles');
  const redirect = filingFor('la', pack('la').not_handled.abandoned_vehicle.redirect, 'abandoned_vehicle');
  assert.deepEqual([redirect.phone, redirect.phone_label], ['311', 'Inside Los Angeles']);
  assert.equal(expand(links(filingPlan(LA_WHERE, redirect, null)).callLink).children.flat().length, 2);
});

function contractExampleFiling() {
  return JSON.parse(readFileSync(join(ROOT, 'contracts', 'examples', 'context.response.la.json'), 'utf8')).filing;
}

test('the Result screen offers the SF button only in San Francisco, never just because there is no city plan (#319)', () => {
  const { links } = build();
  const sf = expand(links(null).filingLink);
  assert.equal(sf.props.label, 'Open sf311.org');
  assert.equal(links(null, false).filingLink, null, 'no plan and not San Francisco: no link at all');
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

test('with only a phone line, the hint says which line it is, as the link under it does (#261)', () => {
  const only = { ...filingFor('la'), url: null, app: null, phone: '311', phone_label: 'Inside Los Angeles' };
  const plan = filingPlan(LA_WHERE, only, null);
  assert.deepEqual([plan.url, plan.app, plan.phone, plan.phoneLabel], [null, null, '311', 'Inside Los Angeles']);
  assert.ok(fileHintText(plan).endsWith('We never file for you. Call 311 (Inside Los Angeles) to report it.'), fileHintText(plan));
});

test('filing links and phone text are capped, and NUL is refused', async () => {
  const { safeUrl, telUrl } = await import('../src/filing.ts');
  const host = 'https://myla311.lacity.gov/';
  assert.equal(safeUrl(`${host}${'a'.repeat(2048 - host.length)}`)?.length, 2048);
  assert.equal(safeUrl(`${host}${'a'.repeat(2049 - host.length)}`), null);
  assert.equal(safeUrl('https://myla311.lacity.gov/\0x'), null);
  assert.equal(telUrl('311\0'), null);
  const where = { id: 'la', kind: 'adapter_city', name: 'Los Angeles', county: null, near_boundary: false };
  const filing = (patch) => ({ name: 'MyLA311', url: 'https://myla311.lacity.gov', phone: '311', phone_label: 'Inside Los Angeles', app: null, verified_on: null, ...patch });
  assert.equal(filingPlan(where, filing({}), null).phone, '311');
  const long = `(213) 473-3231 ${' '.repeat(10)}${'ext 1'.repeat(10)}`;
  assert.ok(long.length > 64);
  assert.equal(filingPlan(where, filing({ phone: long }), null).phone, null);
  assert.equal(filingPlan(where, filing({ phone: long }), null).tel, null);
  assert.equal(filingPlan(where, filing({ phone: '3\0' }), null).phone, null);
  assert.equal(filingPlan(where, filing({ phone_label: 'Inside\0' }), null).phone, null);
  assert.equal(filingPlan(where, filing({ phone_label: 'x'.repeat(200) }), null).phoneLabel, 'x'.repeat(200), 'a label wraps under the link, it is never cut');
  assert.equal(filingPlan(where, filing({ name: 'My\0LA' }), null).name, 'Los Angeles');
});

async function groupTile(group) {
  const { GROUP_MARKS } = await import('../src/groupMarks.ts');
  const js = ts.transpile(
    `${declaration(PARTS.replace(/^export function/gm, 'function'), 'GroupTile')}\nreturn GroupTile;`,
    { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
    'GroupTile.tsx',
  );
  const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) };
  const colors = { groupStreets: '#s', groupTraffic: '#t', groupWater: '#w', groupCleanliness: '#c', groupOther: '#o', onGroup: '#f' };
  const tile = new Function('React', 'useStyles', 'useTheme', 'View', 'Icon', 'GROUP_MARKS', js)(
    React,
    () => ({ groupTile: {} }),
    () => ({ colors }),
    'View',
    'Icon',
    GROUP_MARKS,
  );
  return tile({ group });
}

test('the group tile falls back to the neutral tile for a group it does not know', async () => {
  const known = await groupTile('streets');
  assert.equal(known.props.style[1].backgroundColor, '#s');
  for (const group of ['future_group', '', undefined, null]) {
    const tile = await groupTile(group);
    assert.equal(tile.props.style[1].backgroundColor, '#o', String(group));
    assert.equal(tile.children[0].props.name, 'groupOther');
  }
});

const S4_SCREEN = { sf: { lat: 37.7614, lng: -122.4313 }, la: { lat: 34.0537, lng: -118.2428 }, sd: { lat: 32.7157, lng: -117.1611 }, fontana: { lat: 34.0922, lng: -117.435 } };
const SF_JURISDICTION = { id: 'sf', kind: 'adapter_city', name: 'San Francisco', county: 'San Francisco', near_boundary: false };
const FONTANA = { id: 'ca_generic', kind: 'ca_city', name: 'Fontana', county: 'San Bernardino', near_boundary: false };
const OUTSIDE = { id: 'outside_ca', kind: 'outside_ca', name: 'Outside California', county: null, near_boundary: false };
const V1_BODY = JSON.parse(readFileSync(join(ROOT, 'contracts', 'examples', 'context.response.json'), 'utf8'));

function serverBody(where, label, nearbyChecked) {
  const data = pack(where.id);
  const entry = data.types?.[label];
  const request_type = entry ? { name: entry.request_type[0], department: entry.department[0] ?? null, authority_group: 'streets', live_check: entry.live_check } : null;
  return { ...V1_BODY, data_as_of: new Date().toISOString().slice(0, 19), label, report_writer_on: where.id === 'sf', nearby_open: [], nearby_checked: nearbyChecked, fix_time: null, jurisdiction: where, request_type, filing: filingFor(where.id, data.not_handled?.[label]?.redirect, label), pack_version: data.pack_version };
}

function contextEffect() {
  const file = ts.createSourceFile('result.tsx', RESULT, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let effect = null;
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'useEffect' && node.arguments[1]?.getText(file) === '[selected, contextAttempt]') {
      effect = node.arguments[0].getText(file);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(effect, 'the duplicate check runs in the effect on [selected, contextAttempt]');
  return effect;
}

async function runCheck(body, location, label = body.label) {
  const S = await import('./appModules.mjs').then(({ appModule }) => appModule('cityService.ts'));
  const A = await import('../src/a11yText.ts');
  const states = [];
  const told = [];
  const contexts = [];
  const scope = {
    reportRequest: { current: 0 },
    setContext: (value) => contexts.push(value),
    setContextError: () => {},
    setDuplicate: () => {},
    setReport: () => {},
    emergencyTop: { current: null },
    reveal: { current: {} },
    setReportState: () => {},
    setReportError: () => {},
    selected: label,
    location,
    setContextState: (state) => states.push(state),
    retrying: { current: false },
    refused: null,
    placeNews: A.placeNews,
    tell: (news) => told.push(news),
    checkNews: A.checkNews,
    NEARBY_RADIUS_M: 75,
    NEARBY_MAX: 5,
    api: { context: async () => body },
    ...S,
  };
  const js = ts.transpile(`return (${contextEffect()});`, { target: ts.ScriptTarget.ES2022 });
  const effect = new Function(...Object.keys(scope), js)(...Object.values(scope));
  effect();
  await new Promise((resolve) => setImmediate(resolve));
  return { states, told, context: contexts.at(-1), S };
}

function checkCard(state, context, location, extra = {}) {
  const start = RESULT.indexOf("{location && placed && checking && contextState === 'loading' ? (");
  const end = RESULT.indexOf('<View style={styles.section}>', RESULT.indexOf("{location && contextState === 'skipped' && (checked || reportState === 'loading') ? ("));
  assert.ok(start > 0 && end > start, 'the check card and its fault card sit between the route card and the evidence table');
  const js = ts.transpile(`return (<>${RESULT.slice(start, end)}</>);`, { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }, 'card.tsx');
  return import('./appModules.mjs').then(async ({ appModule }) => {
    const S = await appModule('cityService.ts');
    const React = {
      createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat().filter((child) => child !== null && child !== undefined && child !== false) }),
      Fragment: 'Fragment',
    };
    const scope = {
      React,
      location,
      contextState: state,
      styles: {},
      type: { bodyMuted: 'bodyMuted' },
      ActivityIndicator: 'ActivityIndicator',
      checkingText: {},
      NEARBY_RADIUS_M: 75,
      NEARBY_MAX: 5,
      GroupedList: 'GroupedList',
      View: 'View',
      Text: 'Text',
      context,
      DuplicateRow: 'DuplicateRow',
      duplicateRow: {},
      nearby: context?.nearby_open ?? [],
      nearest: null,
      newest: undefined,
      lastYear: null,
      missing: null,
      missingRecordsText: null,
      days: (n) => `${n} days`,
      sentence: (text) => text,
      hasDuplicate: (context?.nearby_open ?? []).length > 0,
      SecondaryButton: 'SecondaryButton',
      duplicate: null,
      setDuplicate: () => {},
      FaultCard: 'FaultCard',
      contextError: null,
      retryCheck: () => {},
      retryLink: {},
      AckBox: 'AckBox',
      setContextState: () => {},
      report: null,
      checked: null,
      reportState: 'idle',
      noCheckMessage: NO_CHECK_REF,
      canReport: S.offersReport(context, location),
      placed: S.placeKnown(context, location),
      checking: !context && state === 'loading',
      placeLostTitle: () => 'lost',
      placeLostBody: () => 'lost',
      ...extra,
      ...S,
    };
    return new Function(...Object.keys(scope), js)(...Object.values(scope));
  });
}

const NO_CHECK_REF = { current: null };

function nodes(tree, out = []) {
  if (Array.isArray(tree)) {
    tree.forEach((one) => nodes(one, out));
  } else if (tree && typeof tree === 'object') {
    out.push(tree);
    nodes(tree.children, out);
  }
  return out;
}

const shown = (tree) => nodes(tree).flatMap((node) => node.children.filter((child) => typeof child === 'string'));

async function assertNoCheck(body, location, line) {
  const { states, told, context, S } = await runCheck(body, location);
  assert.deepEqual(states, ['loading', 'none'], `${line}: the check ends as "no check", never as an error`);
  const elsewhere = S.elsewhereOf(body) !== null;
  const spoken = elsewhere ? `Routed to ${body.filing.name}. ${line}` : `${line} ${S.noReportText(body, location, false)}`;
  const start = S.placeKnown(null, location) ? ['Checking open city reports within 75 m.'] : [];
  assert.deepEqual(told, [{ focus: null, speech: start }, { focus: null, speech: [spoken] }], 'announced once, with the line that says no report is written here (S11), through the polite tell, with no focus move');
  assert.deepEqual(context, S.answerFor(body));
  const card = await checkCard('none', body, location);
  const all = nodes(card);
  assert.deepEqual(shown(card), [line], 'the card shows only the line');
  const row = all.find((node) => node.children.includes(line));
  assert.equal(row.type, 'Text');
  assert.equal(row.props.style, 'bodyMuted');
  assert.equal(row.props.accessibilityLiveRegion, undefined, 'plain text in reading order, not a live region');
  assert.equal(row.props.ref, NO_CHECK_REF, 'round 2 S-1: the focus target after a retry is this Text');
  assert.deepEqual(Object.keys(row.props).sort(), ['ref', 'style'], 'a plain Text: no accessible, role or live region');
  assert.equal(all.find((node) => node.type === 'GroupedList')?.children[0]?.children[0], row, 'the line sits in the check card, in the open-reports slot');
  for (const type of ['FaultCard', 'AckBox', 'DuplicateRow', 'SecondaryButton', 'ActivityIndicator']) {
    assert.ok(!all.some((node) => node.type === type), `${line}: no ${type}`);
  }
  assert.ok(!JSON.stringify(all.map((node) => node.props)).includes('Retry'), 'no Retry');
  const written = await checkCard('none', body, location, { report: {}, checked: {}, reportState: 'idle' });
  assert.ok(!shown(written).includes('Written without the duplicate check.'));
}

async function assertCheckFailed(body, location, why) {
  const { states, told, context, S } = await runCheck(body, location);
  const A = await import('../src/a11yText.ts');
  assert.deepEqual(states, ['loading', 'error'], why);
  const inSf = location === S4_SCREEN.sf;
  assert.deepEqual(told, [A.checkNews({ state: 'loading' }, 75, false), A.checkNews({ state: 'error' }, 75, false, inSf ? null : S.noReportText(context, location, true))], why);
  const card = await checkCard('error', context, location);
  const fault = nodes(card).find((node) => node.type === 'FaultCard');
  assert.ok(fault, `${why}: today's fault card stays`);
  assert.equal(fault.props.kicker, 'Duplicate check failed', why);
  assert.equal(fault.props.action.label, 'Retry check', `${why}: Retry stays`);
  assert.equal(nodes(card).some((node) => node.type === 'AckBox'), inSf, `${why}: the tick box only feeds the report, so it goes where no report can be written (#241)`);
  assert.ok(!shown(card).some((text) => text.startsWith("Fixline can't check")), why);
}

test('S4 case 1: a v1 body (no request_type key, the server has no boundary file) that failed keeps "Duplicate check failed" and Retry', async () => {
  const body = { ...V1_BODY, label: 'graffiti', nearby_checked: false, nearby_open: [] };
  assert.ok(!('request_type' in body));
  await assertCheckFailed(body, S4_SCREEN.sf, 'v1 body');
});

test('S4 case 2: a San Francisco failure keeps "Duplicate check failed" and Retry (all 17 SF types have a live check)', async () => {
  const sf = pack('sf');
  assert.equal(Object.values(sf.types).filter((entry) => entry.live_check).length, 17);
  await assertCheckFailed(serverBody(SF_JURISDICTION, 'graffiti', false), S4_SCREEN.sf, 'SF failure');
});

test('S4 case 3: a failure in a checked LA or SD category keeps "Duplicate check failed" and Retry', async () => {
  for (const [where, point] of [[LA_WHERE, S4_SCREEN.la], [SD_WHERE, S4_SCREEN.sd]]) {
    for (const [label, entry] of Object.entries(pack(where.id).types)) {
      if (entry.live_check) {
        await assertCheckFailed(serverBody(where, label, false), point, `${where.id} ${label}`);
      }
    }
  }
});

test('S4 case 4: an LA category with no live check shows one neutral line, no "failed" and no Retry', async () => {
  const off = Object.entries(pack('la').types).filter(([, entry]) => !entry.live_check).map(([label]) => label);
  assert.deepEqual(off.sort(), ['curb_ramp_defect', 'encampment', 'sidewalk_defect']);
  for (const label of off) {
    await assertNoCheck(serverBody(LA_WHERE, label, false), S4_SCREEN.la, "Fixline can't check open city reports for this kind of problem in Los Angeles.");
  }
});

test('S4 case 5: a label the city does not handle (request_type null) shows the neutral line in LA and SD', async () => {
  for (const [where, point, place] of [[LA_WHERE, S4_SCREEN.la, 'Los Angeles'], [SD_WHERE, S4_SCREEN.sd, 'San Diego']]) {
    const labels = Object.keys(pack(where.id).not_handled);
    assert.equal(labels.length, 4);
    for (const label of labels) {
      const body = serverBody(where, label, false);
      assert.equal(body.request_type, null);
      await assertNoCheck(body, point, `Fixline can't check open city reports for this kind of problem in ${place}.`);
    }
  }
});

test('S4 case 6: a generic place (no pack types) and a point outside California get the generic line', async () => {
  const fontana = { ...serverBody(LA_WHERE, 'graffiti', false), jurisdiction: FONTANA, request_type: null, filing: { name: 'Fontana', url: 'https://www.fontana311.org/s/', phone: '909-350-7600', app: 'Fontana 311', verified_on: '2026-12-17' }, pack_version: '1.0.0' };
  await assertNoCheck(fontana, S4_SCREEN.fontana, "Fixline can't check for open reports in Fontana.");
  const outside = { ...fontana, jurisdiction: OUTSIDE, filing: { name: 'Outside California', url: null, phone: null, app: null, verified_on: null } };
  await assertNoCheck(outside, { lat: 36.1699, lng: -115.1398 }, "Fixline can't check for open reports here.");
});

test('S4: the line variants, and the strict rule (nearby_checked false, the request_type key present, null or live_check false)', async () => {
  const S = await import('./appModules.mjs').then(({ appModule }) => appModule('cityService.ts'));
  const la = filingPlan(LA_WHERE, filingFor('la'), null);
  assert.equal(S.noCheckText(la, 'la'), "Fixline can't check open city reports for this kind of problem in Los Angeles.");
  assert.equal(S.noCheckText(null, 'sf'), "Fixline can't check open city reports for this kind of problem here.");
  assert.equal(S.noCheckText(null, undefined), "Fixline can't check open city reports for this kind of problem here.");
  assert.equal(S.noCheckText(filingPlan(FONTANA, null, null), 'ca_generic'), "Fixline can't check for open reports in Fontana.");
  assert.equal(S.noCheckText(null, 'ca_generic'), "Fixline can't check for open reports here.");
  assert.equal(S.noCheckText(filingPlan(OUTSIDE, null, null), 'outside_ca'), "Fixline can't check for open reports here.");
  const county = { id: 'ca_generic', kind: 'ca_unincorporated', name: 'Alameda', county: 'Alameda', near_boundary: false };
  assert.equal(S.noCheckText(filingPlan(county, null, null), 'ca_generic'), "Fixline can't check for open reports in Alameda County.", 'a county reads as a county (#263)');
  for (const blank of ['', '  ', null, undefined]) {
    assert.equal(S.noCheckText(filingPlan({ ...FONTANA, name: blank }, { name: blank }, null), 'ca_generic'), "Fixline can't check for open reports in this city.", 'an empty name never leaves "in ." (#263)');
  }
  const off = { live_check: false, name: 'x', department: null, authority_group: 'streets' };
  const on = { ...off, live_check: true };
  assert.equal(S.noLiveCheck({ nearby_checked: false, request_type: null }), true);
  assert.equal(S.noLiveCheck({ nearby_checked: false, request_type: off }), true);
  assert.equal(S.noLiveCheck({ nearby_checked: false, request_type: on }), false, 'a checked type that failed is a failure');
  assert.equal(S.noLiveCheck({ nearby_checked: false }), false, 'no key: a v1 body, never "no check"');
  assert.equal(S.noLiveCheck({ nearby_checked: false, request_type: undefined }), false, 'never !request_type');
  assert.equal(S.noLiveCheck({ nearby_checked: true, request_type: off }), false, 'a body that was checked shows its result');
  assert.equal(S.noLiveCheck({ nearby_checked: true, request_type: null }), false);
});

test('S4: a body that does not fit the point stays an error, even with request_type null', async () => {
  const body = { ...V1_BODY, label: 'curb_ramp_defect', nearby_checked: false, nearby_open: [], request_type: null };
  await assertCheckFailed(body, S4_SCREEN.la, 'an LA point with no jurisdiction in the body');
});

test('S4: a checked category that answers shows its count as before, and a no-check category the server did check shows its count too', async () => {
  for (const body of [serverBody(LA_WHERE, 'graffiti', true), serverBody(LA_WHERE, 'curb_ramp_defect', true)]) {
    const { states, told } = await runCheck(body, S4_SCREEN.la);
    assert.deepEqual(states, ['loading', 'ready'], body.label);
    assert.deepEqual(told.at(-1), { focus: null, speech: ["No open reports of this kind within 75 m. Fixline can't write reports for Los Angeles yet. Copy the details and file them with MyLA311."] }, body.label);
  }
});

test('S4: "no check" settles the check, so Write my report is enabled and the hint falls through to the normal hint', () => {
  const code = RESULT.replace(/\s+/g, ' ');
  const settled = code.match(/const contextSettled = ([^;]+);/)[1];
  const hint = code.slice(code.indexOf('const hint = ') + 'const hint = '.length, code.indexOf('; return shell(', code.indexOf('const hint = ')));
  const run = (expr, scope) => new Function(...Object.keys(scope), `return (${expr});`)(...Object.values(scope));
  assert.equal(run(settled, { location: S4_SCREEN.la, contextState: 'none' }), true);
  assert.equal(run(settled, { location: S4_SCREEN.la, contextState: 'error' }), false);
  const laPlan = filingPlan(LA_WHERE, filingFor('la'), null);
  const scope = { reportState: 'idle', languageName: () => 'English', input: { language: 'en' }, location: S4_SCREEN.la, contextState: 'none', checking: false, hasDuplicate: false, duplicate: null, plan: laPlan };
  for (const contextState of ['none', 'ready']) {
    for (const plan of [laPlan, null]) {
      assert.equal(run(hint, { ...scope, contextState, plan }), 'Claude writes it in English, with an English copy for the city.', 'the hint shows only beside the button, so it promises the report in every city (#241)');
    }
  }
  assert.equal(run(hint, { ...scope, contextState: 'error' }), 'Tick the box above to file without the check.');
});

test('round 2: the pipeline step promises the report only where Fixline can write one, with the short note kept', () => {
  const code = RESULT.replace(/\s+/g, ' ');
  assert.ok(code.includes("{ label: 'Claude writes the report, where Fixline can', state: after, note: error ? undefined : 'when you ask' }, ];"), 'design\'s step object, exactly, as the last step');
  assert.ok(!code.includes("{ label: 'Claude writes the report', state"), 'the old label is gone');
});

function mockFiling() {
  const code = readFileSync(join(ROOT, 'mobile', 'src', 'api', 'mock.ts'), 'utf8');
  const file = ts.createSourceFile('mock.ts', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found = new Map();
  ts.forEachChild(file, (node) => {
    if (ts.isFunctionDeclaration(node) && node.name) {
      found.set(node.name.text, node.getText(file));
    }
  });
  const names = ['markedFor', 'filingWith', 'filing'];
  for (const name of names) {
    assert.ok(found.has(name), `mock.ts has ${name}`);
  }
  const js = ts.transpile(`${names.map((name) => found.get(name)).join('\n')}\nreturn filing;`, { target: ts.ScriptTarget.ES2022 });
  return new Function(js)();
}

test('round 2 S-2: a not-handled redirect offers its phone only when that line is marked for the label, in the mock as in serve/packs.py', () => {
  const filing = mockFiling();
  const redirect = (phone) => ({ reason: "Not handled by this city's 311", detail: null, redirect: { name: 'Get It Done', url: 'https://www.sandiego.gov/get-it-done', phone } });
  const sd = pack('sd');
  const synthetic = {
    ...sd,
    channels: {
      ...sd.channels,
      phone: [
        { label: 'Urgent', number: '619-000-0001' },
        { label: 'Trees only', number: '619-000-0002', reports_for: ['tree_issue'] },
        { label: 'Vent covers', number: '619-000-0005', reports_for: ['sewer_vent_cover'] },
        { label: 'Everything', number: '619-000-0003', reports_for: 'all' },
      ],
    },
    not_handled: {
      sewer_flooding: redirect('619-000-0001'),
      illegal_posting: redirect('619-000-0009'),
      blocked_sidewalk: redirect('619-000-0002'),
      sewer_vent_cover: redirect('619-000-0005'),
    },
  };
  for (const label of ['sewer_flooding', 'illegal_posting', 'blocked_sidewalk']) {
    const out = filing(synthetic, label);
    assert.equal(out.phone, null, label);
    assert.ok(!('phone_label' in out), label);
    assert.equal(out.url, 'https://www.sandiego.gov/get-it-done', `${label}: the link stays`);
  }
  assert.deepEqual([filing(synthetic, 'sewer_vent_cover').phone, filing(synthetic, 'sewer_vent_cover').phone_label], ['619-000-0005', 'Vent covers']);
  assert.deepEqual([filing(synthetic, 'tree_issue').phone, filing(synthetic, 'tree_issue').phone_label], ['619-000-0002', 'Trees only']);
  assert.deepEqual([filing(synthetic, 'graffiti').phone, filing(synthetic, 'graffiti').phone_label], ['619-000-0003', 'Everything']);
  const urgent = { ...synthetic, not_handled: Object.fromEntries(Object.keys(sd.not_handled).map((label) => [label, redirect('619-527-7500')])) };
  for (const label of Object.keys(sd.not_handled)) {
    assert.equal(filing(urgent, label).phone, null, `${label}: a redirect to the SD urgent line is never offered`);
  }
  const la = pack('la');
  for (const label of Object.keys(la.not_handled)) {
    assert.deepEqual([filing(la, label).phone, filing(la, label).phone_label], ['311', 'Inside Los Angeles'], `${label}: LA's redirects keep 311, which is marked "all"`);
    assert.deepEqual(filing(la, label), filingFor('la', la.not_handled[label].redirect, label), `${label}: the mock equals the test's copy of the server rule`);
  }
});
