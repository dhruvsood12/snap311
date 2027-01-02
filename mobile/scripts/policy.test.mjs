import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { cloneElement, createElement } from 'react';
import { appModule, stubModule } from './appModules.mjs';
import { labels, presses, renderApp, screen, shownText } from './renderApp.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');
const DOCS = join(HERE, '..', '..', 'docs');
const POLICY_FILES = ['policyText.ts', 'app/privacy.tsx', 'app/terms.tsx', 'components/PolicyScreen.tsx'];
const DOC_FILES = ['PRIVACY.md', 'TERMS.md', 'DATA_SOURCES.md', 'TRADEMARKS.md'];
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONES = [
  /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}\b/g,
  /\b\d{3}[\s.-]\d{4}\b/g,
  /\+\d[\d\s().-]{6,}\d/g,
  /\b\d{10,15}\b/g,
];
const DEPLOY_WORDS = [/\bround(?:ed|s|ing)?\b/i, /expir/i, /\b90 days?\b/i, /\bby hand\b/i, /\bmap service stores\b/i, /\bnot rounded\b/i];
const CLAIMS = [/complian/i, /\bcertif/i, /\bsecure\b/i, /\bguarantee/i, /\bCCPA\b/, /\bGDPR\b/];

const opened = [];
const nav = { canGoBack: false, calls: [] };
const focusEffects = [];
const basePressable = globalThis.__appStubs['react-native'].Pressable;
stubModule('react-native', {
  ...globalThis.__appStubs['react-native'],
  Pressable: (props) => {
    const element = basePressable(props);
    return props.accessibilityHint ? cloneElement(element, { 'data-hint': props.accessibilityHint }) : element;
  },
  Linking: { openURL: async (url) => opened.push(url) },
});
stubModule('react-native-safe-area-context', {
  ...globalThis.__appStubs['react-native-safe-area-context'],
  SafeAreaView: (props) => createElement('div', {}, props.children),
});
const APP_JSON = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'));
stubModule('expo-constants', { default: { expoConfig: APP_JSON.expo } });
stubModule('expo-file-system', {
  Paths: { document: { uri: 'file:///render-test/' } },
  File: class File {
    get exists() {
      return false;
    }
    create() {}
  },
});
stubModule('expo-router', {
  ...globalThis.__appStubs['expo-router'],
  useFocusEffect: (effect) => focusEffects.push(effect),
  useLocalSearchParams: () => ({}),
  router: {
    navigate: (path) => nav.calls.push(['navigate', path]),
    back: () => nav.calls.push(['back']),
    push: (path) => nav.calls.push(['push', path]),
    replace: (path) => nav.calls.push(['replace', path]),
    canGoBack: () => nav.canGoBack,
  },
});

const policy = await appModule('policyText.ts');
const { PRIVACY, TERMS, OPERATOR, CONTACT, CONTACT_LINK, PRIVACY_UPDATED, TERMS_UPDATED, DEPLOY_DEPENDENT_MAP_SECTION, MAP_BACKEND_DESCRIBED } = policy;
const { PLACE_CITIES } = await appModule('place.ts');
const COMPANY_LINKS = ['Anthropic privacy policy', 'Convex privacy policy', 'Apple privacy policy', 'Google privacy policy', 'Expo privacy policy', 'Cloudflare privacy policy'];
const HINT = 'Opens in your browser.';
const MAP_REMOVAL = 'To ask us to remove an entry, use the contact details below. Tell us the neighborhood or a rough area, the day and the kind of problem. Requests are public, so never give a street address.';
const APP_ROUNDS =
  "Our server, when you tap Add to map: the kind of problem and its agency, the location rounded to about 100 meters and how it was found, the report's language, how the category was chosen, and how many open city reports were nearby, if that was checked. Our server passes this on to Convex, with the name of the area near that location, if one was found. The app doesn't send your photo, your note, the street address or the report text for this.";

const source = (path) => readFileSync(join(SRC, path), 'utf8');
const doc = (name) => readFileSync(join(DOCS, name), 'utf8');

function blockText(block) {
  if (typeof block === 'string') {
    return [block];
  }
  if ('bullets' in block) {
    return [...block.bullets];
  }
  return block.links.map((link) => `${link.label}: ${link.url}`);
}

function allText(document) {
  return [document.title, document.short, document.updated, OPERATOR, ...document.intro, ...document.sections.flatMap(sectionText)];
}

function sectionText(section) {
  return [section.heading, ...section.body.flatMap(blockText)];
}

function markdown(document) {
  const parts = [`# ${document.title}`, OPERATOR, document.updated, ...document.intro];
  for (const section of document.sections) {
    parts.push(`## ${section.heading}`);
    for (const block of section.body) {
      if (typeof block === 'string') {
        parts.push(block);
      } else if ('bullets' in block) {
        parts.push(block.bullets.map((item) => `- ${item}`).join('\n'));
      } else {
        parts.push(block.links.map((link) => `- ${link.label}: ${link.url}`).join('\n'));
      }
    }
  }
  return `${parts.join('\n\n')}\n`;
}

function phoneLike(text) {
  const found = new Set();
  for (const pattern of PHONES) {
    for (const [hit] of text.matchAll(pattern)) {
      if (![...found].some((seen) => seen.includes(hit))) {
        found.add(hit);
      }
    }
  }
  return [...found];
}

function section(document, id) {
  const found = document.sections.filter((item) => item.id === id);
  assert.equal(found.length, 1, `${document.title}: one "${id}" section`);
  return sectionText(found[0]).join(' ');
}

function linkHosts(html) {
  return [...html.matchAll(/<div data-label="([^"]*)" data-role="link"[^>]*?(?: data-hint="([^"]*)")?>(.*?)<\/div>/g)].map(([, label, hint, inner]) => ({
    label: label.replace(/&#x27;/g, "'"),
    hint: hint ?? null,
    shown: shownText(inner),
  }));
}

async function render(path, scheme = 'light') {
  const before = screen.scheme;
  screen.scheme = scheme;
  try {
    return await renderApp(path, 'default');
  } finally {
    screen.scheme = before;
  }
}

test('the operator line, the contact paragraph and its GitHub Issues link are exact, and close the contact section of both documents', () => {
  assert.equal(OPERATOR, 'Fixline, an independent project by Dhruv Sood');
  assert.equal(
    CONTACT,
    "To contact us, open an issue in the snap311 project on GitHub, where Fixline's code lives. You need a GitHub account to open one. Issues are public, so don't include personal information.",
  );
  assert.deepEqual(CONTACT_LINK, { label: 'snap311 issues on GitHub', url: 'https://github.com/dhruvsood12/snap311/issues' });
  for (const document of [PRIVACY, TERMS]) {
    const contact = document.sections.find((item) => item.id === 'contact');
    assert.ok(contact, `${document.title}: a contact section`);
    assert.deepEqual(contact.body, [OPERATOR, CONTACT, { links: [CONTACT_LINK] }], `${document.title}: the operator line, the paragraph, then the one link`);
    assert.equal(contact.body[2].links[0], CONTACT_LINK, `${document.title}: the link is the shared constant`);
  }
  assert.equal(PRIVACY_UPDATED, 'Last updated: January 2, 2027', 'the privacy date moves whenever the policy text changes');
  assert.equal(TERMS_UPDATED, 'Last updated: December 28, 2026', 'and so does the date of the terms');
  assert.equal(PRIVACY.updated, PRIVACY_UPDATED);
  assert.equal(TERMS.updated, TERMS_UPDATED);
});

test('docs/TRADEMARKS.md closes with the same contact paragraph and link, in the docs\' link-list style', () => {
  const text = doc('TRADEMARKS.md');
  assert.ok(text.includes(`## Contact\n\n${OPERATOR}\n\n${CONTACT}\n\n- ${CONTACT_LINK.label}: ${CONTACT_LINK.url}\n\n---\n`), 'TRADEMARKS.md: operator, paragraph, link line, then the rule');
  for (const name of DOC_FILES) {
    assert.doesNotMatch(doc(name), /to be added before release/, `${name}: no contact placeholder`);
  }
  for (const [path, code] of POLICY_FILES.map((item) => [item, source(item)])) {
    assert.doesNotMatch(code, /to be added before release/, `${path}: no contact placeholder`);
  }
});

test('no email address and no phone number anywhere in the policy text, the screens or the four docs', () => {
  const texts = [
    ...[PRIVACY, TERMS].map((document) => [document.title, allText(document).join('\n')]),
    ...POLICY_FILES.map((path) => [path, source(path)]),
    ...DOC_FILES.map((name) => [name, doc(name)]),
  ];
  assert.ok(EMAIL.test('someone@example.org'), 'the email pattern catches an address');
  for (const number of ['415-555-0100', '(213) 555 0199', '+1 619 555 0123', '555-0100', '+44 20 7946 0958', '4155550100']) {
    assert.ok(phoneLike(`call ${number} today`).length > 0, `the phone patterns catch ${number}`);
  }
  assert.deepEqual(
    phoneLike('call 911, +1 this report, 1280 pixels, up to 500 characters, under 13, December 19, 2026, 2026-12-17, app.py:1054-1065, 9500df9'),
    [],
    'short numbers, dates and line ranges are not phone numbers',
  );
  for (const [name, text] of texts) {
    assert.doesNotMatch(text, EMAIL, `${name}: no email address`);
    assert.deepEqual(phoneLike(text), [], `${name}: no phone number`);
  }
});

test('the privacy policy has every required section, in order, with the facts each must state', () => {
  assert.deepEqual(
    PRIVACY.sections.map((item) => item.id),
    ['summary', 'collect', 'recipients', 'live-map', 'photo', 'retention', 'not-do', 'choices', 'california', 'children', 'safety', 'changes', 'contact', 'other-policies'],
  );
  const recipients = section(PRIVACY, 'recipients');
  for (const who of ['Our server', 'Anthropic', 'DataSF', 'Los Angeles', 'San Diego', 'Convex', 'Apple', 'Google', 'Expo', 'tunnel']) {
    assert.ok(recipients.includes(who), `who receives what names ${who}`);
  }
  assert.match(recipients, /only when you tap Write my report/);
  assert.equal(
    PRIVACY.sections.find((item) => item.id === 'recipients').body.at(-1),
    "Nothing goes to your city's 311 service unless you file the report yourself. Fixline can open the city's or county's page for reporting problems for you. Some of these pages are run by another company. Once you file, the policy of the page you use applies.",
    'whose page Fixline opens, and whose policy applies there',
  );
  assert.equal(
    PRIVACY.intro.at(-1),
    "This policy covers the Fixline app and its server. It doesn't cover the websites and apps where you file a report, which have their own policies.",
    'the policy leaves out every page and app where a report is filed, not only a city\'s own',
  );
  for (const [name, text] of [['the policy', allText(PRIVACY).join('\n')], ['docs/PRIVACY.md', doc('PRIVACY.md').split('\n---\n')[0]]]) {
    assert.doesNotMatch(text, /city's website|city's own policy/, `${name}: some pages are a county's or a company's`);
  }
  const anthropic = PRIVACY.sections.find((item) => item.id === 'recipients').body[1].bullets.filter((item) => item.startsWith('Anthropic,'));
  assert.equal(anthropic.length, 1, 'who receives what has one Anthropic bullet');
  assert.ok(anthropic[0].endsWith('so it does not get your IP address. For how long Anthropic keeps what we send, see How long we keep it.'), 'the Anthropic bullet ends by pointing to the retention section');
  const photo = section(PRIVACY, 'photo');
  assert.match(photo, /never changed or deleted/, 'the original in the photo library is never touched');
  assert.match(photo, /when you leave the result screen, or at its next cleanup if a delete doesn't finish/, 'deletion is stated with its fallback, not as a certainty');
  assert.doesNotMatch(photo, /Expo Go|test setups|may not be able to delete/, 'the Expo Go hedge was dropped after the v2.0 RC pass (docs/evidence/v2/rc-pass/README.md, item 1)');
  assert.match(photo, /keeps one copy so you can try again\. It deletes that copy when you pick your next photo or the next time the app starts\./, 'the back-out copy and when it goes, as RC items 1b and 1c showed');
  assert.equal(PRIVACY.sections.find((s) => s.id === 'photo').body[0].bullets.length, 5, 'nothing replaces the dropped hedge');
  assert.doesNotMatch(photo, /simulator|verified|unverified/i, 'the policy states behaviour, not verification status');
  const summary = PRIVACY.sections[0].body[0].bullets;
  assert.equal(summary[1], "Your photo and location go to our server so it can identify the problem, and your note goes too if you tap Write my report. The server doesn't keep them afterward.");
  assert.equal(summary[3], "Nothing goes on the live map unless you tap Add to map, and anyone can see what's on it.");
  assert.match(section(PRIVACY, 'retention'), /own policies/);
  const kept = PRIVACY.sections.find((item) => item.id === 'retention').body[0].bullets;
  assert.equal(
    kept[kept.findIndex((item) => /own policies/.test(item)) + 1],
    "Anthropic usually keeps what we send it for a report, and the report Claude writes, for about 30 days. Then it deletes them. If its automated safety checks flag something, it can keep that for up to 2 years, and approved Anthropic staff may read it. It can also keep data longer if the law requires. By default, Anthropic doesn't use any of this to train its AI.",
    'how long Anthropic keeps report data, directly after the own policies bullet',
  );
  assert.doesNotMatch(allText(PRIVACY).join('\n'), /Opus|within 30 days/, 'no model name, and "about" because some models delete after at least 30 days');
  assert.ok(kept.find((item) => /own policies/.test(item)).endsWith("Links are at the end of this policy. We can't delete what they hold."), 'residents are told we cannot delete what other companies hold');
  assert.equal(PRIVACY.sections.find((item) => item.id === 'retention').heading, 'How long we keep it', 'two bullets point to this section by name');
  assert.match(section(PRIVACY, 'children'), /not directed at children under 13/);
  const california = section(PRIVACY, 'california');
  for (const right of ['know', 'delete', 'correct']) {
    assert.match(california, new RegExp(`\\b${right}\\b`), `the California section names the right to ${right}`);
  }
  assert.match(california, /don't sell your personal information/);
  assert.match(california, /contact details below/);
  assert.ok(
    california.includes('If you ask about a map entry, tell us the neighborhood or a rough area, the day and the kind of problem. Requests are public, so never give a street address.'),
    'a California request about a map entry asks for a rough area, never a street address, since issues are public',
  );
  assert.ok(section(PRIVACY, 'live-map').includes(MAP_REMOVAL), 'the live map removal route asks for a rough area, never a street address');
  for (const document of [PRIVACY, TERMS]) {
    assert.doesNotMatch(allText(document).join('\n'), /tell us the place,/, `${document.title}: no request asks for the exact place`);
  }
  const links = PRIVACY.sections.find((item) => item.id === 'other-policies').body.flatMap((block) => (typeof block === 'object' && 'links' in block ? block.links : []));
  assert.deepEqual(links.map((link) => link.label), COMPANY_LINKS, 'each label is the whole visible text, so the screen adds nothing to it');
  for (const link of links) {
    assert.match(link.url, /^https:\/\/[a-z0-9.-]+\//, `${link.label}: an https link`);
  }
});

test('the terms have every required section, in order, with the facts each must state', () => {
  assert.deepEqual(
    TERMS.sections.map((item) => item.id),
    ['what', 'eligibility', 'affiliation', 'emergencies', 'you-file', 'ai', 'use', 'content', 'data', 'names', 'warranty', 'liability', 'changes', 'law', 'severability', 'contact'],
  );
  assert.match(section(TERMS, 'affiliation'), /not made, run or endorsed by/);
  assert.match(section(TERMS, 'affiliation'), /311/);
  assert.match(section(TERMS, 'emergencies'), /call 911/);
  const ai = section(TERMS, 'ai');
  assert.match(ai, /Claude/);
  assert.match(ai, /wrong/);
  assert.match(ai, /responsible for what you file/);
  assert.match(section(TERMS, 'you-file'), /never files/);
  const use = section(TERMS, 'use');
  assert.match(use, /false/);
  assert.match(use, /personal information about other people/);
  assert.match(section(TERMS, 'warranty'), /"as is"/);
  assert.match(section(TERMS, 'liability'), /not liable/);
  assert.match(section(TERMS, 'law'), /^Governing law California law governs these terms/);
  assert.match(section(TERMS, 'data'), /DataSF/);
  assert.match(section(TERMS, 'names'), /trademarks of Anthropic/);
  assert.match(section(TERMS, 'eligibility'), /13 or older/, 'eligibility matches the children section');
  assert.match(section(TERMS, 'severability'), /the rest of these terms stays in effect/);
});

test('promises match a mechanism: changes are posted on the page, and limits are per IP address, not per device', () => {
  assert.match(section(PRIVACY, 'changes'), /we update this page and the date at the top/);
  assert.match(section(TERMS, 'changes'), /we update this page and the date at the top/);
  for (const document of [PRIVACY, TERMS]) {
    const text = allText(document).join('\n');
    assert.doesNotMatch(text, /tell you in the app|before the change takes effect/, `${document.title}: no notice promise the app has no way to keep`);
    assert.doesNotMatch(text, /one device/, `${document.title}: the server counts by IP address, not by device`);
  }
  assert.match(section(PRIVACY, 'retention'), /limit how many requests it answers from each address\./);
  assert.match(section(PRIVACY, 'safety'), /how many requests it answers from each IP address\./);
});

test('everything that depends on the map backend deploy sits in the one live map section', () => {
  assert.match(MAP_BACKEND_DESCRIBED, /^[0-9a-f]{7,40}$/, 'the section names the deployed commit it describes');
  assert.equal(DEPLOY_DEPENDENT_MAP_SECTION.id, 'live-map');
  assert.equal(PRIVACY.sections.filter((item) => item === DEPLOY_DEPENDENT_MAP_SECTION).length, 1, 'the privacy policy uses the constant itself, once');
  const live = sectionText(DEPLOY_DEPENDENT_MAP_SECTION).join(' ');
  assert.match(live, /the location the app used, rounded to about 100 meters/, 'the map service stores the point rounded to 3 decimals (roundCoord)');
  assert.match(live, /the name of the area near that location, such as a neighborhood, if one was found/, 'saveReport stores a cleaned area only when the server sends one');
  assert.match(
    live,
    /The map service gives out only the kind of problem, the kind of city work it belongs to, the rounded location, the day it was added, the \+1 count and, if one was found, the name of the area near it\./,
    'listRecent and clusters return publicReport, not whole documents, with area only when one is stored',
  );
  assert.match(
    live,
    /the name of the area near it\. Entries we made up to show how the map works are marked as demo\./,
    'publicReport marks a SEED_MODEL_VERSION entry demo: true and gives out nothing else about model_version (#333)',
  );
  assert.match(live, /and the map service refuses them\./, 'save throws encampment_not_mapped');
  assert.match(live, /Map entries are hidden from the map after 90 days and deleted within about a day after that\. The demo reports, which we made up, stay\. To ask us to remove an entry,/, 'the 90-day query window and the daily expireOld with RETENTION_ENABLED true, and the demo reports neither touches (#343)');
  for (const gone of [/not rounded/, /no automatic expiry/, /by hand/, /earlier versions/i, /every stored detail/, /exact location/]) {
    assert.doesNotMatch(live, gone, `the post-#160 section drops the v1 wording ${gone}`);
  }
  assert.ok(live.includes(MAP_REMOVAL), 'the post-#160 replacement keeps this sentence unchanged (docs/V2-MUST-LAND.md row 22)');
  for (const document of [PRIVACY, TERMS]) {
    for (const other of document.sections.filter((item) => item !== DEPLOY_DEPENDENT_MAP_SECTION)) {
      const text = sectionText(other).filter((line) => line !== APP_ROUNDS).join(' ');
      for (const word of DEPLOY_WORDS) {
        assert.doesNotMatch(text, word, `${document.title} / ${other.id}: deploy-dependent wording belongs in the live map section`);
      }
    }
  }
  const code = source('policyText.ts');
  assert.equal(code.split('rounded to about 100 meters').length - 1, 2, 'policyText.ts says it in two places: what the map stores, and what the app sends');
  assert.equal(sectionText(PRIVACY.sections.find((item) => item.id === 'recipients')).filter((line) => line === APP_ROUNDS).length, 1, 'the one rounding sentence outside the live map section is the Add to map bullet');
  const privacy = doc('PRIVACY.md');
  assert.equal(privacy.split(`## ${DEPLOY_DEPENDENT_MAP_SECTION.heading}\n`).length - 1, 1, 'PRIVACY.md has the section once');
  assert.ok(
    privacy.includes(`\`MAP_BACKEND_DESCRIBED\` names the deployed commit it describes (\`${MAP_BACKEND_DESCRIBED}\`)`),
    'the PRIVACY.md maintainer note names the same deployed commit as MAP_BACKEND_DESCRIBED',
  );
  assert.notEqual(MAP_BACKEND_DESCRIBED, '9500df9', 'the v1 map functions were replaced on the deployment on 2026-12-21');
});

test("the Add to map bullet's rounding is the app's own, not the deploy's: the body the app sends is already rounded and has no address or report text (#251)", async () => {
  const { roundCoord, saveBody } = await appModule('mapWrite.ts');
  assert.equal(roundCoord(37.7651234), 37.765);
  assert.equal(roundCoord(-122.4194567), -122.419);
  const body = saveBody(
    { category: 'graffiti', display_name: 'Graffiti', agency: 'PW', lat: 37.7651234, lng: -122.4194567, address: null, location_source: 'gps', language: 'en', title_en: '', model_label: 'graffiti', confidence: 0.5, chosen_by: 'model', agrees_with_classifier: true, model_version: 'm' },
    '0'.repeat(32),
  );
  assert.deepEqual([body.lat, body.lng], [37.765, -122.419]);
  for (const field of ['address', 'title_en', 'image_b64', 'user_note', 'description', 'title']) {
    assert.ok(!(field in body), `the app doesn't send ${field} for this`);
  }
  const http = source('api/http.ts');
  assert.match(http, /`\$\{base\}\/map\/save`/, 'Add to map goes to our server');
  assert.match(http, /`\$\{base\}\/map\/confirm`/, '+1 goes to our server');
});

test('docs/PRIVACY.md and docs/TERMS.md mirror the in-app text exactly, above their maintainer notes', () => {
  for (const [name, document] of [['PRIVACY.md', PRIVACY], ['TERMS.md', TERMS]]) {
    const text = doc(name);
    assert.ok(text.startsWith(`${markdown(document)}\n---\n`), `${name} starts with the in-app text, then a rule: regenerate it from mobile/src/policyText.ts`);
  }
});

test('no em dashes, no certification or guarantee claims, and no draft placeholders in the policy text, screens or docs', () => {
  const texts = [
    ...[PRIVACY, TERMS].map((document) => [document.title, allText(document).join('\n')]),
    ...POLICY_FILES.map((path) => [path, source(path)]),
    ...DOC_FILES.map((name) => [name, doc(name)]),
  ];
  for (const [name, text] of texts) {
    assert.doesNotMatch(text, /—/, `${name}: no em dash`);
    assert.doesNotMatch(text, /\[(?:NAME|OPERATOR NAME|CONTACT EMAIL|EFFECTIVE DATE|EDGE PROVIDER|counsel|gate \d+)\]/, `${name}: no draft placeholder`);
  }
  for (const document of [PRIVACY, TERMS]) {
    const text = allText(document).join('\n');
    assert.doesNotMatch(text, /–/, `${document.title}: no en dash`);
    for (const claim of CLAIMS) {
      assert.doesNotMatch(text, claim, `${document.title}: no claim like ${claim}`);
    }
  }
});

test('render: both screens show the title as a heading, every section heading as a heading, the operator line and the placeholder, in light and dark', async () => {
  for (const [path, document] of [['app/privacy.tsx', PRIVACY], ['app/terms.tsx', TERMS]]) {
    for (const scheme of ['light', 'dark']) {
      const html = await render(path, scheme);
      const text = shownText(html);
      const headers = [...html.matchAll(/<span[^>]*data-role="header"[^>]*>([^<]*)<\/span>/g)].map(([, heading]) => heading.replace(/&#x27;/g, "'"));
      assert.deepEqual(headers, [document.title, ...document.sections.map((item) => item.heading)], `${path} ${scheme}: headings`);
      assert.ok(text.includes(OPERATOR), `${path} ${scheme}: operator line shown`);
      assert.ok(text.includes(CONTACT), `${path} ${scheme}: contact paragraph shown`);
      for (const item of document.sections.flatMap((entry) => entry.body.flatMap((block) => (typeof block === 'object' && 'links' in block ? [] : blockText(block))))) {
        assert.ok(text.includes(item), `${path} ${scheme}: shows "${item.slice(0, 40)}"`);
      }
      assert.ok(labels(html).includes(`Back. ${document.short}`), `${path}: the title bar is a back button`);
      const esc = (value) => value.replace(/'/g, '&#x27;').replace(/"/g, '&quot;');
      assert.ok(
        html.includes(`<span data-role="header">${esc(document.title)}</span><span>${esc(OPERATOR)}</span><span>${esc(document.updated)}</span>`),
        `${path} ${scheme}: the byline is the line right after the title, then the date`,
      );
    }
  }
});

test('render: the privacy links open each company policy, and the two screens link to each other', async () => {
  const html = await render('app/privacy.tsx');
  const links = [...html.matchAll(/data-label="([^"]*)" data-role="link"/g)].map(([, label]) => label);
  assert.deepEqual(links, [CONTACT_LINK.label, ...COMPANY_LINKS]);
  const hints = [...html.matchAll(/data-role="link"[^>]*data-hint="([^"]*)"/g)].map(([, hint]) => hint);
  assert.deepEqual(hints, Array(7).fill(HINT), 'every external link says it opens the browser');
  assert.match(shownText(html), /Read the Terms of Use/);
  assert.match(shownText(await render('app/terms.tsx')), /Read the Privacy Policy/);
});

test('render: the six company links look and sound exactly as before the suffix moved into the data', async () => {
  const hosts = linkHosts(await render('app/privacy.tsx')).filter((host) => host.label !== 'snap311 issues on GitHub');
  assert.deepEqual(
    hosts,
    COMPANY_LINKS.map((label) => ({ label, hint: HINT, shown: label })),
    'the same visible text, the same spoken label and the same hint, in the same order',
  );
});

test('render: the contact link on both screens is a link whose label is its visible text, with the browser hint, and it opens the GitHub Issues page', async () => {
  for (const path of ['app/privacy.tsx', 'app/terms.tsx']) {
    const hosts = linkHosts(await render(path)).filter((host) => host.label === CONTACT_LINK.label);
    assert.deepEqual(hosts, [{ label: 'snap311 issues on GitHub', hint: HINT, shown: 'snap311 issues on GitHub' }], `${path}: one contact link`);
    opened.length = 0;
    presses.get(CONTACT_LINK.label)();
    assert.deepEqual(opened, ['https://github.com/dhruvsood12/snap311/issues'], `${path}: it opens the Issues page`);
  }
  assert.deepEqual(linkHosts(await render('app/terms.tsx')).map((host) => host.label), [CONTACT_LINK.label], 'the terms have no other external link');
});

test('render: PolicyScreen shows a link label as written, with no suffix, so any link reads exactly as its data', async () => {
  const document = {
    title: 'Sample',
    short: 'Sample',
    updated: PRIVACY_UPDATED,
    intro: [],
    sections: [{ id: 'links', heading: 'Links', body: [{ links: [{ label: 'Example label', url: 'https://example.org/' }] }] }],
  };
  const html = await renderApp('components/PolicyScreen.tsx', 'PolicyScreen', { document });
  assert.deepEqual(linkHosts(html), [{ label: 'Example label', hint: HINT, shown: 'Example label' }]);
});

test('render: VoiceOver gets "Opens in your browser." on the host element of a link, so TextLink must pass the hint to Pressable (S06)', async () => {
  const html = await render('app/privacy.tsx');
  const host = html.match(/<div data-label="Anthropic privacy policy" data-role="link"[^>]*>/)?.[0];
  assert.ok(host, 'the Anthropic link renders as one host element with the link role');
  assert.match(host, / data-hint="Opens in your browser\."/, 'the hint sits on the rendered host element, the one VoiceOver reads');
});

test('goBack returns to the previous screen, or to About when there is none; the cross-links replace instead of stacking', async () => {
  const { goBack } = await appModule('components/PolicyScreen.tsx');
  nav.calls.length = 0;
  nav.canGoBack = false;
  goBack();
  nav.canGoBack = true;
  goBack();
  nav.canGoBack = false;
  assert.deepEqual(nav.calls, [['navigate', '/about'], ['back']]);
  const screen = source('components/PolicyScreen.tsx');
  assert.match(screen, /onPress=\{\(\) => router\.replace\(other\.path\)\}/, 'Privacy and Terms swap with router.replace');
  assert.doesNotMatch(screen, /router\.push/, 'the cross-links never push');
});

test('the layout gives privacy and terms the same Reduce Motion fade as result, so the first push already fades (device item 7)', () => {
  const layout = source('app/_layout.tsx').replace(/\s+/g, ' ');
  const options = (name) => layout.match(new RegExp(`<Stack\\.Screen name="${name}" options=\\{(\\{[^}]*\\})\\} />`))?.[1];
  const result = options('result');
  assert.equal(result, "{ animation: reduceMotion ? 'fade' : 'default' }", 'result fades under Reduce Motion');
  assert.equal(options('privacy'), result, 'privacy is configured exactly as result');
  assert.equal(options('terms'), result, 'terms is configured exactly as result');
  const screen = source('components/PolicyScreen.tsx');
  assert.doesNotMatch(screen, /Stack\.Screen|useReduceMotion|animation:/, 'the screen sets no animation itself: on its first render Reduce Motion still reads as off');
});

const OWN_ANIMATION = [/<(?:Stack|Tabs)\.Screen\b[^>]*\banimation\s*:/, /\bsetOptions\(\s*\{[^}]*\banimation\s*:/];

function setsOwnAnimation(code) {
  const flat = code.replace(/\s+/g, ' ');
  return OWN_ANIMATION.some((pattern) => pattern.test(flat));
}

test('source guard: no screen or component sets its own push animation; only _layout.tsx files do, after Reduce Motion has settled', () => {
  assert.ok(setsOwnAnimation("<Stack.Screen options={{ animation: reduceMotion ? 'fade' : 'default' }} />"), 'catches an in-screen Stack.Screen animation');
  assert.ok(setsOwnAnimation("navigation.setOptions({ animation: 'fade' });"), 'catches setOptions with an animation');
  assert.ok(!setsOwnAnimation('<Stack.Screen options={{ title: "Privacy" }} />'), 'other options are fine');
  const files = readdirSync(SRC, { recursive: true }).filter((path) => /\.tsx?$/.test(path) && basename(path) !== '_layout.tsx');
  assert.ok(files.some((path) => path.startsWith(join('app', ''))) && files.some((path) => path.startsWith(join('components', ''))), 'the walk covers app/ and components/');
  assert.deepEqual(files.filter((path) => setsOwnAnimation(source(path))), [], 'move the animation into the Stack.Screen options in _layout.tsx, as result does');
});

test('source guard: the policy screens follow the system text size and wrap instead of clipping', () => {
  const screen = source('components/PolicyScreen.tsx');
  assert.match(screen, /import \{ Text \} from '\.\/Text';/, 'text goes through the shared Text, which scales with Dynamic Type');
  const native = screen.match(/import \{([^}]*)\} from 'react-native';/)?.[1] ?? '';
  assert.doesNotMatch(native, /\bText\b/, 'no raw React Native Text');
  assert.doesNotMatch(screen, /numberOfLines|maxFontSizeMultiplier|allowFontScaling|adjustsFontSizeToFit|minimumFontScale/, 'nothing caps or shrinks the text');
  assert.doesNotMatch(screen, /\b(?:height|minHeight|maxHeight):\s*\d/, 'no fixed height that could clip wrapped text');
  assert.match(screen, /<ScrollView/, 'long text scrolls');
  assert.match(screen, /accessibilityRole="header"/, 'the title is a heading');
  assert.match(screen, /<SectionHead left=\{section\.heading\} \/>/, 'section headings use SectionHead, which is a heading');
  for (const path of ['app/privacy.tsx', 'app/terms.tsx']) {
    assert.match(source(path), /<PolicyScreen document=\{(PRIVACY|TERMS)\}/, `${path} renders its document through PolicyScreen`);
  }
});

test('the policy text and docs describe California, with the three cities whose open data the app checks, not San Francisco alone', () => {
  const names = PLACE_CITIES.map((city) => city.name);
  assert.deepEqual(names, ['San Francisco', 'Los Angeles', 'San Diego'], 'the cities place.ts opens');
  const everywhere = [
    ...[PRIVACY, TERMS].map((document) => [document.title, allText(document).join('\n')]),
    ...DOC_FILES.map((name) => [name, doc(name)]),
  ];
  for (const [name, text] of everywhere) {
    assert.doesNotMatch(text, /San Francisco only|accepts San Francisco locations only|accepts only San Francisco|`sf` only|never sends one|would send|would receive/, `${name}: no San Francisco-only claim`);
  }
  const what = section(TERMS, 'what');
  assert.match(what, /This version works in California\. It checks for open city reports in San Francisco, Los Angeles and San Diego\. Elsewhere it only names the city or county and, for some, links to its page for reporting problems\./);
  assert.match(what, /Fixline doesn't tell state highways and freeways apart from local streets\. Caltrans usually looks after those, not the city or county\.$/);
  assert.match(what, /Where Fixline can't draft a report yet, it says so\./, 'true with Los Angeles and San Diego off, and once they are on');
  assert.doesNotMatch(what, /drafts reports only in San Francisco/);
  assert.match(section(PRIVACY, 'choices'), /If you say no, you can type an address in California instead\./);
  assert.match(section(TERMS, 'you-file'), /It gives you text to copy and, for some places, a link to the city's or county's page for reporting problems\./);
  for (const document of [PRIVACY, TERMS]) {
    assert.ok(allText(document).some((line) => line.includes('Fixline suggests what kind of problem it is and where to report it')), document.title);
  }
  const recipients = section(PRIVACY, 'recipients');
  assert.match(recipients, /If you didn't name the city, it may also send it once for each city Fixline covers, with that city's name added\./, 'the address search tries each city');
  assert.ok(recipients.includes("To find or check the address, the app may also send what you typed again with the full name of the city you named, a city's or county's name by itself, or a point the service found."), 'the policy lists every kind of address lookup the app makes (#226)');
  assert.doesNotMatch(recipients, /adds San Francisco, CA/);
  assert.match(recipients, /for a point in Los Angeles, our server sends a small area around it/);
  assert.match(recipients, /For a point in San Diego, our server searches its own daily copy of the city's public Get It Done file, so nothing about you is sent\. For a point anywhere else in California, nothing is sent to a city\. Our server finds the city or county from its own copy of a public boundary map\./);
  const data = section(TERMS, 'data');
  for (const source of ['DataSF', 'MyLA311', 'Get It Done']) {
    assert.ok(data.includes(source), `City data names ${source}`);
  }
  const affiliation = section(TERMS, 'affiliation');
  for (const owner of ['City and County of San Francisco', 'City of Los Angeles', 'City of San Diego', 'SF311', 'MyLA311', 'Get It Done']) {
    assert.ok(affiliation.includes(owner), `the affiliation line names ${owner}`);
  }
});

test('docs/PRIVACY.md notes that the city lines assume the boundary file is loaded (issue #222)', () => {
  const notes = doc('PRIVACY.md').split('\n---\n')[1];
  assert.match(notes, /assume the boundary file is loaded/);
  assert.match(notes, /no "no boundary file:" line at startup/);
  assert.match(notes, /#222/);
});

test('docs/DATA_SOURCES.md marks all three city datasets and filing links as used by this version', () => {
  const text = doc('DATA_SOURCES.md');
  assert.match(text, /\| San Francisco \| 311 Cases \(DataSF\) \| [^|]+ \| Yes \|/);
  assert.match(text, /\| Los Angeles \| MyLA311 Cases 2026 \| [^|]+ \| Yes \|/);
  assert.match(text, /\| San Diego \| Get It Done reports \| [^|]+ \| Yes \|/);
  assert.match(text, /\| Los Angeles \| MyLA311, https:\/\/myla311\.lacity\.gov \| Yes /);
  assert.match(text, /\| San Diego \| Get It Done, https:\/\/www\.sandiego\.gov\/get-it-done \| Yes /);
  assert.match(text, /The About screen says "Data: DataSF 311 Cases, MyLA311 Cases and San Diego's Get It Done requests\."/);
});

async function renderAbout() {
  focusEffects.length = 0;
  return renderApp('app/(tabs)/about.tsx', 'default');
}

test('About: the headline says Fixline works out where to report it, which is true everywhere in California (#241)', async () => {
  const text = shownText(await renderAbout());
  assert.ok(text.includes('Photograph a street problem. Fixline works out where to report it. How Fixline works'), text.slice(0, 200));
  assert.doesNotMatch(text, /works out who usually handles it/);
});

test('About: Privacy Policy, then Terms of Use, sit after the accuracy group and before the footer, as stacked buttons with their visible text as the label', async () => {
  const html = await renderAbout();
  const text = shownText(html);
  const accuracy = text.indexOf('How accurate is it?');
  const privacy = text.indexOf(PRIVACY.title);
  const terms = text.indexOf(TERMS.title);
  const footer = text.indexOf('Data: DataSF 311 Cases');
  assert.ok(accuracy >= 0 && privacy >= 0 && terms >= 0 && footer >= 0, 'all four are shown');
  assert.ok(accuracy < privacy && privacy < terms && terms < footer, 'the accuracy group, Privacy Policy, Terms of Use, then the footer');
  const hosts = [...html.matchAll(/<div data-label="([^"]*)" data-role="([^"]*)"([^>]*)>(.*?)<\/div>/g)]
    .filter(([, label]) => label === PRIVACY.title || label === TERMS.title)
    .map(([, label, role, rest, inner]) => ({ label, role, minh: rest.match(/data-minh="(\d+)"/)?.[1], hint: /data-hint/.test(rest), shown: shownText(inner) }));
  assert.deepEqual(hosts, [
    { label: 'Privacy Policy', role: 'button', minh: '48', hint: false, shown: 'Privacy Policy' },
    { label: 'Terms of Use', role: 'button', minh: '48', hint: false, shown: 'Terms of Use' },
  ]);
  const code = source('app/(tabs)/about.tsx').replace(/\s+/g, ' ');
  assert.match(code, /import \{ PRIVACY, TERMS \} from '\.\.\/\.\.\/policyText';/, 'the text comes from the policy titles, so it cannot drift');
  assert.match(code, /<View style=\{styles\.policies\}> <TextLink label=\{PRIVACY\.title\} accessibilityLabel=\{PRIVACY\.title\} onPress=\{\(\) => openPolicy\('\/privacy'\)\} \/> <TextLink label=\{TERMS\.title\} accessibilityLabel=\{TERMS\.title\} onPress=\{\(\) => openPolicy\('\/terms'\)\} \/> <\/View>/);
  assert.match(code, /policies: \{ paddingHorizontal: 4 \}/, 'inset like the intro and the footer, and a column, so the two always stack');
});

test('About: each policy press pushes its own screen, a double press pushes once, and coming back to About allows the next open', async () => {
  await renderAbout();
  nav.calls.length = 0;
  presses.get(PRIVACY.title)();
  presses.get(PRIVACY.title)();
  presses.get(TERMS.title)();
  assert.deepEqual(nav.calls, [['push', '/privacy']], 'one screen per tap burst, shared with How Fixline works');
  assert.equal(focusEffects.length, 1, 'About resets the guard on focus');
  focusEffects[0]();
  presses.get(TERMS.title)();
  presses.get(TERMS.title)();
  assert.deepEqual(nav.calls, [['push', '/privacy'], ['push', '/terms']]);
  const code = source('app/(tabs)/about.tsx');
  assert.match(code.replace(/\s+/g, ' '), /function openPolicy\(path: '\/privacy' \| '\/terms'\) \{ if \(opening\.current\) \{ return; \} opening\.current = true; router\.push\(path\); \}/, 'the same opening guard as openWelcome');
});

test('release polish S5: v2.0.2 is version 2.0.2, and About prints the version from app.json, never a typed one', async () => {
  assert.equal(APP_JSON.expo.version, '2.0.2');
  const text = shownText(await renderAbout());
  assert.ok(text.endsWith(`Not affiliated with any city or 311 service. v${APP_JSON.expo.version}`), text.slice(-120));
  assert.ok(text.endsWith(' v2.0.2'));
  const code = source('app/(tabs)/about.tsx');
  assert.match(code.replace(/\s+/g, ' '), /\{Constants\.expoConfig\?\.version \? ` v\$\{Constants\.expoConfig\.version\}` : ''\}/);
  assert.doesNotMatch(code, /\b\d+\.\d+\.\d+\b/, 'no version number is typed into About');
});

test('round 2 MH: no "Fixline SF" is shown or spoken on About or Welcome, however the name is composed', async () => {
  const SF_LOCKUP = /Fixline(?:\s| )*SF\b/;
  const about = await renderAbout();
  const aboutText = shownText(about);
  assert.ok(aboutText.includes('How Fixline works'), 'About renders its name');
  assert.doesNotMatch(aboutText, SF_LOCKUP, 'About, as shown');
  for (const label of labels(about)) {
    assert.doesNotMatch(label, SF_LOCKUP, `About, as spoken: ${label}`);
  }
  const welcome = await renderApp('app/welcome.tsx', 'default');
  const welcomeText = shownText(welcome);
  assert.ok(welcomeText.includes('Snap a street problem'), 'Welcome renders its first card');
  assert.doesNotMatch(welcomeText, SF_LOCKUP, 'Welcome, as shown');
  for (const label of labels(welcome)) {
    assert.doesNotMatch(label, SF_LOCKUP, `Welcome, as spoken: ${label}`);
  }
  const { WELCOME_CARDS, welcomeHeadingLabel } = await import('../src/welcome.ts');
  WELCOME_CARDS.forEach((card, index) => {
    for (const text of [card.title, card.body, welcomeHeadingLabel(index)]) {
      assert.doesNotMatch(text, SF_LOCKUP, text.slice(0, 40));
    }
  });
});

test('source guard: About sets no animation; the policy screens fade from the layout', () => {
  const code = source('app/(tabs)/about.tsx');
  assert.ok(!setsOwnAnimation(code));
  assert.doesNotMatch(code, /animation|useReduceMotion|Animated|LayoutAnimation/);
});
