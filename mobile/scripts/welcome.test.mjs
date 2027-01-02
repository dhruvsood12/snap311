import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

function welcomeFile() {
  return ts.createSourceFile('welcome.tsx', source('app/welcome.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function find(node, match) {
  return match(node) ? node : ts.forEachChild(node, (child) => find(child, match));
}

function welcomeEffect(deps) {
  const file = welcomeFile();
  const call = find(
    file,
    (node) => ts.isCallExpression(node) && node.expression.getText(file) === 'useEffect' && node.arguments[1]?.getText(file) === deps,
  );
  assert.ok(call, `no welcome effect with ${deps}`);
  return ts.transpile(`const effect = ${call.arguments[0].getText(file)};`, { target: ts.ScriptTarget.ES2022 });
}

function welcomeClose() {
  const file = welcomeFile();
  const declaration = find(file, (node) => ts.isVariableDeclaration(node) && node.name.getText(file) === 'close');
  assert.ok(declaration, 'no close in welcome.tsx');
  const call = declaration.initializer;
  assert.ok(ts.isCallExpression(call) && call.expression.getText(file) === 'useCallback', 'close is not a useCallback');
  assert.equal(call.arguments[1]?.getText(file), '[]');
  return ts.transpile(`const close = ${call.arguments[0].getText(file)};`, { target: ts.ScriptTarget.ES2022 });
}

function fakeClock() {
  let now = 0;
  let timers = [];
  let next = 1;
  return {
    setTimeout: (fn, ms) => {
      const id = next++;
      timers.push({ id, at: now + ms, fn });
      return id;
    },
    clearTimeout: (id) => {
      timers = timers.filter((timer) => timer.id !== id);
    },
    pending: () => timers.length,
    advance(ms) {
      const until = now + ms;
      for (;;) {
        const due = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!due) {
          break;
        }
        timers = timers.filter((timer) => timer !== due);
        now = due.at;
        due.fn();
      }
      now = until;
    },
  };
}

const APPROVED = [
  {
    title: 'Snap a street problem',
    body: 'Take or choose a photo of something broken on the street. Fixline suggests what kind of problem it is and where to report it. Where it can, it also writes a report in your language.',
  },
  {
    title: 'You decide what gets sent',
    body: "Fixline never files a report for you. Read the report or the details, then copy them into your city's 311 service, such as SF311, MyLA311 or Get It Done, if you want the city to see it. Fixline is not for emergencies. Call 911 if someone is in danger.",
  },
  {
    title: 'Your photo and location',
    body: "To suggest the problem and write the report, Fixline sends your photo, location, address and any note you add to its server and to Claude, Anthropic's AI. Fixline doesn't save the photo. The location comes from the photo, your phone or an address you type. Your phone's map service, Apple or Google, turns the location into an address, or a typed address into a location. Fixline's server checks the city's open data for similar reports nearby: DataSF in San Francisco and MyLA311 in Los Angeles. In San Diego it searches its own daily copy of Get It Done data, so no location goes to the city. Elsewhere in California, no city is asked.\n\nIf you add a report to the live map, the map keeps the problem type, department and place, rounded to about a hundred meters, and how the place was found: the photo, your phone or an address you typed. It also keeps the report's language, how the decision was made, how many open city reports were nearby, when you added it, how many times people said they saw it too and, if one was found, the name of the area near the place. It never keeps the photo. Fixline doesn't send the address or the report's text to the live map. Reports on the map are hidden after ninety days and deleted within about a day after that. The demo reports, which Fixline made up, stay.",
  },
];

function store({ seen = () => false, markSeen = () => {} } = {}) {
  const calls = { seen: 0, markSeen: 0 };
  return {
    calls,
    seen: () => {
      calls.seen += 1;
      return seen();
    },
    markSeen: () => {
      calls.markSeen += 1;
      markSeen();
    },
  };
}

test('the welcome copy is exactly the approved text', async () => {
  const { WELCOME_CARDS } = await import('../src/welcome.ts');
  assert.deepEqual(WELCOME_CARDS, APPROVED);
});

test('the welcome copy follows the copy rules', async () => {
  const { WELCOME_CARDS } = await import('../src/welcome.ts');
  for (const card of WELCOME_CARDS) {
    const text = `${card.title} ${card.body}`;
    assert.doesNotMatch(text, /[—–]/, card.title);
    assert.doesNotMatch(text.replace(/911|SF311|MyLA311|311 service/g, ''), /\d/, card.title);
    assert.match(card.body, /Fixline/, card.title);
    assert.doesNotMatch(text, /\bwe\b|\bsubmit|never stores your photo|files? (it|the report|your report) (to|with)/i, card.title);
  }
  assert.match(WELCOME_CARDS[1].body, /never files a report for you/);
  assert.match(WELCOME_CARDS[2].body, /doesn't save the photo/);
  assert.match(WELCOME_CARDS[2].body, /sends your photo, location, address and any note you add to its server and to Claude/, 'the location, the address and the note go with the photo (api/http.ts, serve/claude_report.py)');
  assert.match(WELCOME_CARDS[2].body, /Apple or Google/, 'the phone geocodes the location (location.ts)');
  assert.match(WELCOME_CARDS[2].body, /DataSF/, 'the server looks up nearby reports in DataSF (serve/citydata.py)');
  assert.match(WELCOME_CARDS[2].body, /DataSF in San Francisco and MyLA311 in Los Angeles\. In San Diego it searches its own daily copy of Get It Done data, so no location goes to the city\. Elsewhere in California, no city is asked\./, 'each enabled city names its own open-data source (serve/cities/la.py, serve/cities/sd.py)');
  assert.match(WELCOME_CARDS[1].body, /your city's 311 service, such as SF311, MyLA311 or Get It Done, if you want/, 'each enabled city names its own 311 service, as its pack does');
  assert.match(WELCOME_CARDS[2].body, /the report's language/, 'the live map keeps the report language (convex schema)');
  assert.match(WELCOME_CARDS[2].body, /how the place was found: the photo, your phone or an address you typed\./, 'the live map keeps where the location came from (location_source)');
  assert.match(WELCOME_CARDS[2].body, /how many open city reports were nearby, when you added it, how many times people said they saw it too and, if one was found, the name of the area near the place\. It never keeps the photo\./, 'the live map keeps the nearby open count, when it was added, its +1 count and any area name');
  assert.match(WELCOME_CARDS[2].body, /The location comes from the photo, your phone or an address you type\./, 'a typed address is a location source too (index.tsx, location.ts)');
  assert.match(WELCOME_CARDS[2].body, /turns the location into an address, or a typed address into a location\./, 'the phone geocodes both ways (location.ts)');
});

test('card position is in the heading name', async () => {
  const { welcomeHeadingLabel, welcomePosition } = await import('../src/welcome.ts');
  assert.equal(welcomePosition(0), '1 of 3');
  assert.equal(welcomePosition(2), '3 of 3');
  assert.equal(welcomeHeadingLabel(0), 'Snap a street problem, 1 of 3');
  assert.equal(welcomeHeadingLabel(1), 'You decide what gets sent, 2 of 3');
});

test('the gate shows the welcome once per session when the flag is missing', async () => {
  const { welcomeGate } = await import('../src/welcome.ts');
  const gate = welcomeGate(store());
  assert.equal(gate.shouldShow(), true);
  assert.equal(gate.shouldShow(), false, 'a remounted tabs layout must not push it again');
  assert.equal(gate.shouldShow(), false);
});

test('the gate stays closed when the flag is there', async () => {
  const { welcomeGate } = await import('../src/welcome.ts');
  assert.equal(welcomeGate(store({ seen: () => true })).shouldShow(), false);
});

test("the gate fails open, once, when the flag can't be read", async () => {
  const { welcomeGate } = await import('../src/welcome.ts');
  const gate = welcomeGate(
    store({
      seen: () => {
        throw new Error('no document directory');
      },
    }),
  );
  assert.equal(gate.shouldShow(), true);
  assert.equal(gate.shouldShow(), false);
});

test('markSeen writes the flag and swallows a failed write', async () => {
  const { welcomeGate } = await import('../src/welcome.ts');
  const writes = store();
  welcomeGate(writes).markSeen();
  assert.equal(writes.calls.markSeen, 1);
  const broken = welcomeGate(
    store({
      markSeen: () => {
        throw new Error('read-only');
      },
    }),
  );
  assert.doesNotThrow(() => broken.markSeen());
});

test('photo.ts touches Paths.document only for its journal file', () => {
  const code = source('photo.ts');
  const uses = code.match(/Paths\.document/g) ?? [];
  const journal = code.match(/new File\(Paths\.document, (?:JOURNAL_NAME|`\$\{JOURNAL_NAME\}\.tmp`)\)/g) ?? [];
  assert.ok(uses.length >= 3);
  assert.equal(journal.length, uses.length, 'photo.ts uses Paths.document for something other than the journal file');
  assert.match(code, /const JOURNAL_NAME = 'picked-photos\.json';/);
});

test('only welcomeStore.ts reads the flag file', () => {
  const files = readdirSync(SRC, { recursive: true }).filter((path) => /\.tsx?$/.test(path));
  assert.ok(files.length > 20, 'the source walk found too few files');
  const importers = files.filter((path) => /from 'expo-file-system'/.test(source(path))).sort();
  assert.deepEqual(importers, [join('api', 'http.ts'), 'photo.ts', 'welcomeStore.ts']);
  const code = source('welcomeStore.ts');
  assert.match(code, /new File\(Paths\.document, 'welcome-seen'\)/);
  assert.match(flat(code), /seen: \(\) => flag\(\)\.exists,/, 'an inverted check would also contain .exists');
  assert.match(code, /\.create\(\{ overwrite: true \}\)/);
  assert.match(code, /export const welcome = welcomeGate\(/);
});

test('the welcome is a full-screen modal over the tabs from About, and a plain screen on first open, where nothing is under it', () => {
  const layout = source('app/_layout.tsx');
  const file = ts.createSourceFile('_layout.tsx', layout, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const screen = find(
    file,
    (node) =>
      ts.isJsxSelfClosingElement(node) &&
      node.tagName.getText(file) === 'Stack.Screen' &&
      node.attributes.properties.some((attr) => ts.isJsxAttribute(attr) && attr.name.getText(file) === 'name' && attr.initializer?.getText(file) === '"welcome"'),
  );
  assert.ok(screen, 'no welcome Stack.Screen');
  const options = screen.attributes.properties.find((attr) => ts.isJsxAttribute(attr) && attr.name.getText(file) === 'options');
  const optionsOf = new Function(`return ${ts.transpile(`(${options.initializer.expression.getText(file)})`, { target: ts.ScriptTarget.ES2022 }).replace(/^"use strict";\s*/, '')}`)();
  assert.equal(typeof optionsOf, 'function', 'presentation depends on where the welcome was opened from');
  assert.deepEqual(optionsOf({ route: { params: { from: 'about' } } }), { presentation: 'fullScreenModal', animation: 'fade' });
  assert.deepEqual(
    optionsOf({ route: { params: {} } }),
    { presentation: 'card', animation: 'fade' },
    'as the first screen in the stack a modal is drawn as a card anyway, and expo-router warns about it',
  );
  assert.deepEqual(optionsOf({ route: {} }), { presentation: 'card', animation: 'fade' });
  assert.doesNotMatch(flat(layout), /unstable_settings/, 'an anchor would mount the tabs, and the Report tab, under the first-open welcome');
});

test('the tabs fade in when the first-open welcome closes into them, instead of sliding in like a push', () => {
  assert.match(flat(source('app/_layout.tsx')), /<Stack\.Screen name="\(tabs\)" options=\{\{ animation: 'fade' \}\} \/>/);
});

test('focus moves to the card heading 250 ms after open and after every card change', () => {
  const code = welcomeEffect('[index]');
  const run = (clock, focused) =>
    new Function(
      'setTimeout',
      'clearTimeout',
      'moveFocus',
      'heading',
      'FOCUS_DELAY_MS',
      `${code} return effect();`,
    )(clock.setTimeout, clock.clearTimeout, (target) => target && focused.push(target.name), { current: { name: 'heading' } }, 250);
  const clock = fakeClock();
  const focused = [];
  run(clock, focused);
  clock.advance(249);
  assert.deepEqual(focused, []);
  clock.advance(1);
  assert.deepEqual(focused, ['heading']);
  const early = fakeClock();
  const none = [];
  const cleanup = run(early, none);
  early.advance(100);
  cleanup();
  early.advance(1000);
  assert.deepEqual(none, [], 'a card change before 250 ms cancels the old focus move');
  assert.match(source('components/ui.tsx'), /export const FOCUS_DELAY_MS = 250;/);
});

test('closing twice goes back once, and with nothing to go back to it lands on the app', () => {
  const code = welcomeClose();
  const make = (canGoBack) => {
    const calls = [];
    const router = { canGoBack: () => canGoBack, back: () => calls.push('back'), replace: (to) => calls.push(`replace ${to}`) };
    const close = new Function('router', 'closed', 'setTimeout', 'CLOSE_RETRY_MS', `${code} return close;`)(router, { current: false }, () => 0, 1000);
    return { calls, close };
  };
  const stacked = make(true);
  stacked.close();
  stacked.close();
  assert.deepEqual(stacked.calls, ['back'], 'VoiceOver escape plus the native dismiss must not pop the tabs too');
  const cold = make(false);
  cold.close();
  assert.deepEqual(cold.calls, ['replace /']);
});

test('a second close does nothing while the welcome is still up, however long the first one takes', async () => {
  const code = welcomeClose();
  const clock = fakeClock();
  const calls = [];
  let canGoBack = true;
  const router = {
    canGoBack: () => canGoBack,
    back: () => {
      calls.push('back');
      canGoBack = false;
    },
    replace: (to) => calls.push(`replace ${to}`),
  };
  const close = new Function('router', 'closed', 'setTimeout', 'queueMicrotask', `${code} return close;`)(
    router,
    { current: false },
    clock.setTimeout,
    queueMicrotask,
  );
  close();
  clock.advance(5000);
  await new Promise((resolve) => setImmediate(resolve));
  close();
  assert.deepEqual(
    calls,
    ['back'],
    'under load the first back can take seconds; a second Skip then found nothing to go back to and replaced About with the Report tab',
  );
  assert.equal(clock.pending(), 0, 'close leaves no timer behind to outlive the screen');
  assert.doesNotMatch(source('app/welcome.tsx'), /CLOSE_RETRY_MS|setTimeout\(\(\) => \{ ?closed\.current = false/);
});

test('the heading is a header named with its position and the visible position is hidden from screen readers', () => {
  const code = flat(source('app/welcome.tsx'));
  assert.match(
    code,
    /<Text ref=\{heading\} style=\{type\.title\} accessibilityRole="header" accessibilityLabel=\{welcomeHeadingLabel\(index\)\}> \{card\.title\} <\/Text>/,
  );
  assert.match(
    code,
    /<View style=\{styles\.progress\} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"> <View style=\{styles\.segments\}> \{WELCOME_CARDS\.map\(\(shown, step\) => \( <View key=\{shown\.title\} style=\{\[styles\.segment, step <= index && styles\.segmentDone\]\} \/> \)\)\} <\/View> <Label color=\{colors\.muted\}>\{welcomePosition\(index\)\}<\/Label> <\/View>/,
  );
  assert.match(code, /<ScrollView key=\{index\} contentContainerStyle=\{styles\.content\}>/);
});

test('back, escape, Skip and the last button all close the welcome', () => {
  const code = flat(source('app/welcome.tsx'));
  assert.match(
    code,
    /useFocusEffect\( useCallback\(\(\) => \{ const subscription = BackHandler\.addEventListener\('hardwareBackPress', \(\) => \{ close\(\); return true; \}\); return \(\) => subscription\.remove\(\); \}, \[close\]\), \);/,
  );
  assert.match(
    code,
    /<View \{\.\.\.\(fromAbout && inOwnWindow\)\} style=\{\[styles\.screen, \{ paddingTop: insets\.top, paddingBottom: insets\.bottom \}\]\} collapsable=\{false\} onAccessibilityEscape=\{close\} > <View style=\{styles\.body\}>/,
  );
  assert.equal((code.match(/onAccessibilityEscape=/g) ?? []).length, 1, 'escape lives on the outer View, which Fabric cannot flatten');
  assert.match(code, /screen: \{ flex: 1, backgroundColor: colors\.background \}/);
  assert.match(code, /<TextLink label=\{fromAbout \? 'Close' : 'Skip'\} onPress=\{close\} \/>/);
  assert.match(
    code,
    /<PrimaryButton label=\{last \? \(fromAbout \? 'Done' : 'Get started'\) : 'Next'\} onPress=\{last \? close : \(\) => setIndex\(index \+ 1\)\} \/>/,
  );
  assert.match(code, /\{index > 0 \? <SecondaryButton label="Back" onPress=\{\(\) => setIndex\(index - 1\)\} style=\{styles\.action\} \/> : null\}/);
  assert.match(code, /const fromAbout = from === 'about';/);
  assert.match(code, /const last = index === WELCOME_CARDS\.length - 1;/);
});

test('the welcome pads for the notch and home indicator with the window insets, since SafeAreaView reads zero inside a full-screen modal', () => {
  const code = flat(source('app/welcome.tsx'));
  assert.match(code, /const insets = useSafeAreaInsets\(\);/);
  assert.match(code, /import \{ useSafeAreaInsets \} from 'react-native-safe-area-context';/);
  assert.doesNotMatch(code, /SafeAreaView/);
});

test('the flag is written when the welcome closes by any path', () => {
  assert.match(flat(source('app/welcome.tsx')), /useEffect\(\(\) => \(\) => welcome\.markSeen\(\), \[\]\);/);
});

test('on first open the tabs layout shows only the welcome, so the Report tab is not mounted or spoken under it', () => {
  const code = flat(source('app/(tabs)/_layout.tsx'));
  assert.match(code, /import \{ Redirect, Tabs \} from 'expo-router';/);
  assert.match(code, /const \[first\] = useState\(\(\) => welcome\.shouldShow\(\)\);/);
  const redirect = code.indexOf('if (first) { return <Redirect href="/welcome" />; }');
  assert.ok(redirect >= 0, 'first open must redirect to the welcome');
  assert.ok(redirect < code.indexOf('<Tabs'), 'before any tab renders');
  assert.doesNotMatch(code, /router\.push\('\/welcome'\)/);
  assert.match(code, /import \{ welcome \} from '\.\.\/\.\.\/welcomeStore';/);
  assert.equal((code.match(/welcome\.shouldShow\(\)/g) ?? []).length, 1);
});

test('About reopens the welcome, past the show-once gate, once per tap burst, under the app name', () => {
  const about = source('app/(tabs)/about.tsx');
  const code = flat(about);
  assert.match(code, /<TextLink label=\{`How \$\{NAME\} works`\} onPress=\{openWelcome\} \/>/, 'the name comes from BRAND, like the rest of About');
  assert.doesNotMatch(code, /shouldShow|welcomeStore/);
  const intro = code.slice(code.indexOf('<View style={styles.intro}>'), code.indexOf('<SectionHead left="What it does" />'));
  assert.match(intro, /accessibilityRole="header"[\s\S]*How \$\{NAME\} works/, 'the entry sits under the About heading');
  assert.match(code, /const opening = useRef\(false\);/);
  assert.match(code, /useFocusEffect\( useCallback\(\(\) => \{ opening\.current = false; \}, \[\]\), \);/, 'coming back to About allows the next open');
  const file = ts.createSourceFile('about.tsx', about, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declaration = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'openWelcome');
  assert.ok(declaration, 'About has openWelcome()');
  const pushes = [];
  const opening = { current: false };
  const openWelcome = new Function('opening', 'router', `${ts.transpile(declaration.getText(file), { target: ts.ScriptTarget.ES2022 })} return openWelcome;`)(
    opening,
    { push: (to) => pushes.push(to) },
  );
  openWelcome();
  openWelcome();
  assert.deepEqual(pushes, [{ pathname: '/welcome', params: { from: 'about' } }], 'a quick double tap opens one welcome, not two stacked');
  opening.current = false;
  openWelcome();
  assert.equal(pushes.length, 2, 'after About is shown again, the link opens the welcome again');
});

test("About's photo line matches the welcome and never claims the photo is never stored", () => {
  const code = source('app/(tabs)/about.tsx');
  assert.doesNotMatch(code, /never stores? your photo/i, 'Fixline sends the photo to its server and to Claude');
  assert.match(
    code,
    /"It doesn't save your photo\. To suggest the problem and write the report, Fixline sends your photo, location, address and any note to its server and to Claude, Anthropic's AI\. Your phone's map service, Apple or Google, finds the address\. Fixline's server then checks the city's open data for similar reports nearby: DataSF in San Francisco and MyLA311 in Los Angeles\. In San Diego it searches its own daily copy of the city's Get It Done data, so no location goes to the city for that check\. Elsewhere in California, no city is asked\. The live map never stores the photo\. It keeps the category, agency and location, rounded to about 100 meters, and how the location was found: the photo, your phone or an address you typed\. It also keeps the report's language, how the decision was made, how many open city reports were nearby, when it was added, how many times people said they saw it too and, if one was found, the name of the area near the location\. Fixline doesn't send the address or the report's text to the live map\. Reports on the map are hidden after 90 days and deleted within about a day after that\. The demo reports, which Fixline made up, stay\.",/,
  );
});

test('once the welcome screen has opened, the gate stays closed without reading the flag', async () => {
  const { welcomeGate } = await import('../src/welcome.ts');
  const s = store();
  const gate = welcomeGate(s);
  gate.opened();
  assert.equal(gate.shouldShow(), false);
  assert.equal(s.calls.seen, 0);
});

test('the welcome screen tells the gate it has opened as soon as it mounts', () => {
  const code = flat(source('app/welcome.tsx'));
  assert.match(code, /useEffect\(\(\) => \{ welcome\.opened\(\); \}, \[\]\);/);
});

function tabsLayout(gate) {
  const file = ts.createSourceFile('_layout.tsx', source('app/(tabs)/_layout.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const layout = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'TabsLayout');
  assert.ok(layout, 'no TabsLayout');
  const js = ts.transpile(layout.getText(file).replace(/^export default /, ''), { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React });
  const React = { createElement: (type, props) => ({ type, props }) };
  const Tabs = { Screen: 'Tabs.Screen' };
  return () =>
    new Function('React', 'useState', 'Redirect', 'Tabs', 'TabBar', 'useTheme', 'welcome', `${js}\nreturn TabsLayout;`)(
      React,
      (init) => [typeof init === 'function' ? init() : init],
      'Redirect',
      Tabs,
      'TabBar',
      () => ({ colors: { background: '#000' } }),
      gate,
    )();
}

function welcomeScreen(gate) {
  const file = welcomeFile();
  const effects = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'useEffect' && /\bwelcome\./.test(node.arguments[0].getText(file))) {
      effects.push(node.arguments[0].getText(file));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(effects.length > 0, 'no welcome effects in welcome.tsx');
  return () => {
    const cleanups = effects
      .map((effect) => ts.transpile(`const effect = ${effect};`, { target: ts.ScriptTarget.ES2022 }))
      .map((js) => new Function('welcome', `${js}\nreturn effect;`)(gate)())
      .filter((cleanup) => typeof cleanup === 'function');
    return () => cleanups.forEach((cleanup) => cleanup());
  };
}

test('the welcome shows exactly once whichever screen mounts first, with the real welcome screen effects', async () => {
  const { welcomeGate } = await import('../src/welcome.ts');
  const run = (start) => {
    let written = false;
    const gate = welcomeGate(store({ seen: () => written, markSeen: () => { written = true; } }));
    const tabs = tabsLayout(gate);
    const mountWelcome = welcomeScreen(gate);
    let shown = 0;
    if (start === 'tabs') {
      const first = tabs();
      assert.equal(first.type, 'Redirect');
      assert.equal(first.props.href, '/welcome');
    }
    shown += 1;
    const unmountWelcome = mountWelcome();
    const afterClose = tabs();
    unmountWelcome();
    if (afterClose.type === 'Redirect') {
      shown += 1;
    }
    if (tabs().type === 'Redirect') {
      shown += 1;
    }
    assert.equal(written, true, 'closing writes the flag');
    return shown;
  };
  assert.equal(run('tabs'), 1, 'first open');
  assert.equal(run('welcome'), 1, 'a cold deep link to the welcome');
});

test('once the flag is set, the tabs render straight away', async () => {
  const { welcomeGate } = await import('../src/welcome.ts');
  assert.notEqual(tabsLayout(welcomeGate(store({ seen: () => true })))().type, 'Redirect');
});

test('coverage rows for the enabled cities say what Fixline does in each, with no written-report claim for LA or SD, and only San Francisco is measured', async () => {
  const { coverageRows } = await import('../src/coverage.ts');
  const { PLACE_CITIES } = await import('../src/place.ts');
  assert.deepEqual(coverageRows(PLACE_CITIES.map((city) => city.id)), [
    'San Francisco: Fixline suggests the problem, checks for open city reports nearby, writes the report and links to SF311. Photo accuracy is measured in this city.',
    "Los Angeles: Fixline suggests the problem, checks for open city reports nearby for most problems and links to MyLA311. From January 1 each year, the check is limited or off until Fixline has the city's new records. Photo accuracy is not measured in this city.",
    'San Diego: Fixline suggests the problem, checks for open city reports nearby for most problems and links to Get It Done. Photo accuracy is not measured in this city.',
    "The rest of California: Fixline suggests the problem and names the city or county to report it to. It doesn't check for open reports or write a report there. Photo accuracy is not measured there.",
  ], 'design round 7 L4: no written-report claim for a city whose writer the server controls');
  const { appModule } = await import('./appModules.mjs');
  const { CITY_SERVICES } = await appModule('cityService.ts');
  const rows = coverageRows(['la', 'sd']);
  assert.match(rows[1], new RegExp(`links to ${CITY_SERVICES.la.channel}\\.`), 'the LA row names the pack channel');
  assert.match(rows[2], new RegExp(`links to ${CITY_SERVICES.sd.channel}\\.`), 'the SD row names the pack channel');
  assert.deepEqual(coverageRows([])[1], 'Los Angeles: not available in this version. Photo accuracy is not measured in this city.');
  assert.doesNotMatch(coverageRows(PLACE_CITIES.map((city) => city.id)).join(' '), /coming|soon/i);
});

test('coverage rows follow the place gate: a city reads available exactly when placeFix accepts a point in it', async () => {
  const { coverageRows } = await import('../src/coverage.ts');
  const { PLACE_CITIES, placeFix } = await import('../src/place.ts');
  const rows = coverageRows(PLACE_CITIES.map((city) => city.id));
  const points = [
    ['San Francisco', { lat: 37.7614, lng: -122.4313, source: 'gps' }],
    ['Los Angeles', { lat: 34.0537, lng: -118.2428, source: 'gps' }],
    ['San Diego', { lat: 32.7157, lng: -117.1611, source: 'gps' }],
  ];
  assert.equal(rows.length, points.length + 1, 'one row a city, and one for the rest of California');
  assert.equal(placeFix({ lat: 37.8044, lng: -122.2712, source: 'gps' }).kind, 'ready', 'which the gate opens too');
  for (const [name, point] of points) {
    const row = rows.find((text) => text.startsWith(`${name}: `));
    assert.ok(row, name);
    assert.equal(!/not available in this version/.test(row), placeFix(point).kind === 'ready', name);
  }
  assert.match(coverageRows(['sf'])[1], /not available in this version/, 'a city left out of the list is not available');
});

test('place.ts decides readiness from the same list About reads, and About and the welcome name only cities the gate has opened', async () => {
  const { PLACE_CITIES } = await import('../src/place.ts');
  assert.match(flat(source('place.ts')), /kind: cityAt\(fix\.lat, fix\.lng\) \|\| inCalifornia\(fix\.lat, fix\.lng\) \? 'ready' : 'outside'/);
  const open = PLACE_CITIES.map((city) => city.name);
  for (const path of ['app/(tabs)/about.tsx', 'app/welcome.tsx', 'welcome.ts']) {
    const text = source(path);
    for (const name of ['San Francisco', 'Los Angeles', 'San Diego', 'Oakland', 'San Jose', 'Sacramento', 'Fresno', 'Long Beach']) {
      if (text.includes(name)) assert.ok(open.includes(name), `${path} names ${name}, which the gate has not opened`);
    }
  }
  const about = flat(source('app/(tabs)/about.tsx'));
  assert.match(about, /const rows = coverageRows\(PLACE_CITIES\.map\(\(city\) => city\.id\)\);/);
  assert.match(about, /\{rows\.map\(\(text, index\) => \( <Note key=\{text\} first=\{index === 0\} text=\{text\} \/>/);
});

test("About names each enabled city's 311 service and open-data source, as design wrote it (gate copy a)", () => {
  const code = source('app/(tabs)/about.tsx');
  assert.match(code, /"Names the agency that usually handles that kind of problem in San Francisco, from the city's own 311 history\. In Los Angeles and San Diego, it names the category to pick in the city's own 311 service\. Elsewhere in California, it names the city or county\.",/);
  assert.match(code, /"It never files for you\. Copy the report or the details into your city's 311 service, such as SF311, MyLA311 or Get It Done\.",/);
  assert.match(code, /'Routing can be wrong\. Every result lists the signals behind it\.',\n  "It doesn't tell state highways and freeways apart from local streets\. Caltrans usually looks after those\.",/);
  assert.match(code, /311 photos kept out of training and tuning, \$\{perClass\} of each category\. [^`]*\(\$\{accuracy\.model_version\}, \$\{accuracy\.run_on\}\)\. Accuracy hasn't been measured outside San Francisco\.`\}/);
  assert.doesNotMatch(code, /been measured in Los Angeles/);
  assert.match(flat(code), /Data: DataSF 311 Cases, MyLA311 Cases and San Diego's Get It Done requests\. Grew out of Cal Hacks 13\.0, Oct 2026\. Not affiliated with any city or 311 service\./);
  assert.doesNotMatch(code, /sf311\.org or the SF311 app|Data: DataSF 311 Cases\. /);
});

test('no About row style is the absolute hairline, which would pull the row out of the flow', () => {
  const code = flat(source('app/(tabs)/about.tsx'));
  assert.match(code, /separator: \{ position: 'absolute'/);
  assert.doesNotMatch(code, /styles\.rule/);
  const uses = code.match(/styles\.separator/g) ?? [];
  const asOwnView = code.match(/<View style=\{styles\.separator\} \/>/g) ?? [];
  assert.equal(uses.length, asOwnView.length, 'the separator only ever draws as its own empty View');
});

test('About keeps the non-affiliation line and the Claude (AI) note, and links only the policies the app has', () => {
  const code = flat(source('app/(tabs)/about.tsx'));
  assert.match(code, /Not affiliated with any city or 311 service\./);
  assert.match(code, /Claude writes the report in your language/);
  assert.doesNotMatch(code, /lorem|TODO|placeholder/i);
  const pushed = [...code.matchAll(/openPolicy\('([^']*)'\)/g)].map(([, path]) => path);
  assert.deepEqual(pushed, ['/privacy', '/terms']);
  for (const path of pushed) {
    assert.ok(existsSync(join(SRC, 'app', `${path.slice(1)}.tsx`)), `${path} is a screen in the app`);
  }
  const typed = code.replace(/import \{ PRIVACY, TERMS \} from '\.\.\/\.\.\/policyText';|PRIVACY\.title|TERMS\.title|'\/privacy'|'\/terms'/g, '');
  assert.doesNotMatch(typed, /privacy|terms of/i, 'the link text comes from the policy titles, never typed into About');
});

test('About states the pin colours as the map draws them: by kind of work, with the group names exactly as the legend shows them, and no agency letters', async () => {
  const groups = JSON.parse(readFileSync(join(SRC, '..', '..', 'contracts', 'work_groups.json'), 'utf8')).groups.map((group) => group.display_name);
  assert.deepEqual(groups, ['Streets and sidewalks', 'Traffic and parking', 'Water and sewer', 'Cleanliness', 'Other']);
  assert.match(flat(source('mapPlace.ts')), /export const PIN_MARKS: readonly PinMark\[\] = \(Object\.keys\(GROUP_MARKS\) as WorkGroup\[\]\)\.map\(/);
  const about = flat(source('app/(tabs)/about.tsx'));
  assert.match(about, /import \{ PIN_MARKS \} from '\.\.\/\.\.\/mapPlace';/);
  assert.match(about, /const PIN_GROUPS = `\$\{PIN_MARKS\.slice\(0, -1\)\.map\(\(mark\) => mark\.name\)\.join\(', '\)\}, and \$\{PIN_MARKS\[PIN_MARKS\.length - 1\]\.name\}`;/, 'the legend names, in order, with a serial "and"');
  assert.doesNotMatch(about, /toLowerCase|toUpperCase/, 'the names read exactly as the legend shows them');
  assert.match(about, /Pins are colored by kind of work, \$\{PIN_MARKS\.length\} groups, each with its own symbol: \$\{PIN_GROUPS\}\./);
  assert.doesNotMatch(about, /AUTHORITIES|AUTHORITY_COUNT|PIN_LETTERS|\.letter\b|colored by agency/, 'About no longer describes the retired agency letters');
  assert.doesNotMatch(source('categories.ts'), /\bletter\b|AUTHORITY_COUNT/, 'the agency letters and their count went with the letter pins');
});

test('the welcome step line stays whole at large text: the row wraps and the progress group does not shrink', () => {
  const code = flat(source('app/welcome.tsx'));
  assert.match(code, /top: \{ flexDirection: 'row', flexWrap: 'wrap',/);
  assert.match(code, /progress: \{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 0 \}/);
});

test('the welcome and About screens use no em dash and no inline comment', () => {
  for (const path of ['app/(tabs)/about.tsx', 'app/welcome.tsx', 'coverage.ts']) {
    const code = source(path);
    assert.doesNotMatch(code, new RegExp(String.fromCharCode(0x2014)), `${path} has an em dash`);
    assert.doesNotMatch(code, /^\s*\/\/|\s\/\/ /m, `${path} has a comment`);
  }
});

test('the About accuracy headline stacks its sentence under the figure from 1.3x, the StatRow rule, and never wraps a flex block', () => {
  const code = flat(source('app/(tabs)/about.tsx'));
  const measured = code.slice(code.indexOf('function Measured'), code.indexOf('export default function AboutScreen'));
  assert.match(measured, /const \{ fontScale \} = useWindowDimensions\(\); const stacked = stackedButton\(fontScale\);/);
  assert.match(measured, /<View style=\{\[styles\.headline, stacked && styles\.headlineStacked\]\} accessible /);
  assert.match(measured, /<View style=\{stacked \? styles\.headlineTextStacked : styles\.headlineText\}>/);
  const headline = code.match(/\bheadline: \{[^}]*\}/)?.[0];
  assert.ok(headline, 'no headline style');
  assert.doesNotMatch(headline, /flexWrap/, 'a wrapped row measures the flex: 1 text on a zero basis, so the interval draws over the next row at AX5');
});

test('About renders every coverage row from the coverage function, so no city note can vanish', () => {
  const code = flat(source('app/(tabs)/about.tsx'));
  assert.match(code, /<SectionHead left="Where it works" \/> <GroupedList> \{rows\.map\(\(text, index\) => \( <Note key=\{text\} first=\{index === 0\} text=\{text\} \/> \)\)\} <\/GroupedList>/);
  assert.match(code, /const rows = coverageRows\(PLACE_CITIES\.map\(\(city\) => city\.id\)\);/);
});

test('About and the welcome say the live map gets no address or report text, rounds the location and hides then deletes reports after 90 days, with no older-address warning', () => {
  const retention = [
    [source('app/(tabs)/about.tsx'), /agency and location, rounded to about 100 meters, and how the location was found:/, /to the live map\. Reports on the map are hidden after 90 days and deleted within about a day after that\. The demo reports, which Fixline made up, stay\./],
    [source('welcome.ts'), /department and place, rounded to about a hundred meters, and how the place was found:/, /to the live map\. Reports on the map are hidden after ninety days and deleted within about a day after that\. The demo reports, which Fixline made up, stay\./],
  ];
  for (const [text, rounded, hidden] of retention) {
    assert.match(text, rounded, 'row 10: the map location is rounded');
    assert.match(text, hidden, 'row 9: hidden after 90 days, then deleted by the daily job; only the demo reports stay (#343)');
  }
  for (const text of [source('app/(tabs)/about.tsx'), source('welcome.ts')]) {
    assert.doesNotMatch(text, /English title|sends no title and no address|still hold them|this change|department, place, the report's language|agency, location, the report's language|was made, never the photo|photo or your phone\.|turns it into an address|nearby and when (?:it was added|you added it)\.|For the rest it shows its best guesses/);
    assert.match(text, /Fixline doesn't send the address or the report's text to the live map\./);
    assert.doesNotMatch(text, /Older reports on the map|may still show an address/);
    assert.match(text, /Fixline sends your photo, location, address and any note/);
  }
});

test('About rows at the 2x text cap: the figure fits a 360 dp row and the sentence stacks under it, never mid-word, and just below 1.3x the sentence still fits beside the figure', async () => {
  const { STACK_SCALE, stackedButton } = await import('../src/textScale.ts');
  const GLYPH_EM = (char) => ('ijlI.,\'()'.includes(char) ? 0.3 : 'frt'.includes(char) ? 0.4 : 'mwMW'.includes(char) ? 0.9 : 0.6);
  const theme = flat(source('theme.ts'));
  const fontSize = (name) => Number(theme.match(new RegExp(`\\b${name}: \\{ fontSize: (\\d+)`))?.[1]);
  const count = fontSize('count');
  const subhead = fontSize('subhead');
  assert.ok(count > 0 && subhead > 0);
  const code = flat(source('app/(tabs)/about.tsx'));
  const space = Object.fromEntries([...(theme.match(/export const space = \{([^}]*)\}/)?.[1] ?? '').matchAll(/(\w+): (\d+)/g)].map(([, name, value]) => [name, Number(value)]));
  const inset = (style) => space[code.match(new RegExp(`\\b${style}: \\{[^}]*paddingHorizontal: space\\.(\\w+)`))?.[1]];
  const screen = inset('content');
  const row = inset('headline');
  assert.ok(screen > 0 && row > 0, 'the screen margin and the row inset are read from the space tokens');
  const card = 360 - 2 * screen - 2 * row;
  const em = (text) => [...text].reduce((sum, char) => sum + GLYPH_EM(char), 0);
  const figure = em('100.0%') * count * 2;
  assert.ok(figure <= card, `the figure needs ${figure.toFixed(0)} pt, over the ${card} pt of the card row`);
  assert.equal(stackedButton(2), true, 'at 2x the headline stacks, so the sentence gets the whole row under the figure');
  const below = Math.round((STACK_SCALE - 0.01) * 100) / 100;
  assert.equal(stackedButton(below), false);
  const gap = Number(code.match(/\bheadline: \{[^}]*\bgap: (\d+)/)?.[1]);
  assert.ok(gap > 0);
  const beside = card - em('100.0%') * count * below - gap;
  const headlineWords = `${code.match(/const HEADLINE = '([^']*)';/)?.[1]} 95% interval 100.0% to 100.0%`.split(/\s+/);
  const widestBeside = Math.max(...headlineWords.map((word) => em(word) * subhead * below));
  assert.ok(widestBeside <= beside, `at ${below}x the widest headline word needs ${widestBeside.toFixed(0)} pt, over the ${beside.toFixed(0)} pt beside the figure`);
  const sentences = [...source('app/(tabs)/about.tsx').matchAll(/(?:HEADLINE = |label=)'([^']*)'|label="([^"]*)"/g)].map((match) => match[1] ?? match[2]);
  const words = sentences.flatMap((text) => text.split(/\s+/));
  const widest = Math.max(...words.map((word) => [...word].reduce((sum, char) => sum + GLYPH_EM(char), 0) * subhead * 2));
  assert.ok(sentences.length >= 4, 'the sentences were found');
  assert.ok(widest <= card, `the widest word needs ${widest.toFixed(0)} pt, over ${card} pt`);
});

test('About render: the only absolutely positioned style is the separator, and it is drawn as its own View', () => {
  const code = source('app/(tabs)/about.tsx');
  const at = code.indexOf('StyleSheet.create');
  const absolute = [...code.slice(at).matchAll(/^\s{4}(\w+): \{[^\n]*position: 'absolute'/gm)].map((match) => match[1]);
  assert.deepEqual(absolute, ['separator']);
  const used = (code.slice(0, at).match(/styles\.separator/g) ?? []).length;
  assert.equal(used, (code.match(/<View style=\{styles\.separator\} \/>/g) ?? []).length);
});

test('every city the gate has not opened has a not available row, and every city but San Francisco says not measured in this city', async () => {
  const { coverageRows } = await import('../src/coverage.ts');
  for (const live of [['sf'], ['sf', 'la'], ['sf', 'la', 'sd']]) {
    const rows = coverageRows(live);
    assert.equal(rows.length, 4);
    assert.match(rows[3], /^The rest of California: .* Photo accuracy is not measured there\.$/);
    assert.equal(rows.filter((row) => /not available in this version/.test(row)).length, 3 - live.length);
    assert.equal(rows.filter((row) => /not measured in this city/.test(row)).length, 2);
    assert.doesNotMatch(rows[0], /not measured/);
  }
});

test('StatRow stays one accessible stop with its label, value and detail, since About figures rely on it', () => {
  const code = flat(source('components/ui.tsx'));
  const row = code.slice(code.indexOf('export function StatRow'), code.indexOf('export function Label'));
  assert.match(row, /<View style=\{\[styles\.stat, stacked && styles\.statStacked\]\} accessible accessibilityLabel=\{inScreenOrder\(label, detail, value\)\}>/);
});

test('About card text and separators start at the same inset StatRow uses', () => {
  const about = flat(source('app/(tabs)/about.tsx'));
  const ui = flat(source('components/ui.tsx'));
  assert.match(ui, /statRule: \{ position: 'absolute', top: 0, left: space\.roomy,/);
  assert.match(about, /row: \{[^}]*paddingHorizontal: space\.roomy/);
  assert.match(about, /headline: \{[^}]*paddingHorizontal: space\.roomy/);
  assert.match(about, /separator: \{ position: 'absolute', top: 0, left: space\.roomy,/);
});

test('the map save payload carries no address and no title, so the privacy copy about the live map stays true (a jurisdiction on it needs the copy and handoff.test.mjs updated together, must-land row 17)', () => {
  const code = source('app/result.tsx');
  const start = code.indexOf('function mapDraft(');
  const draft = flat(code.slice(start, code.indexOf('\n}\n', start)));
  assert.match(draft, /\baddress: null,/);
  assert.match(draft, /\btitle_en: '',/);
  assert.doesNotMatch(draft, /address: (?!null,)/);
  assert.doesNotMatch(draft, /title_en: (?!'',)/);
  assert.doesNotMatch(draft, /jurisdiction/);
});

test('the About dash sits on the middle of the first line at every text size and grows with the text', async () => {
  const { MAX_TEXT_SCALE, STACK_SCALE, dashMark } = await import('../src/textScale.ts');
  const lineHeight = Number(flat(source('theme.ts')).match(/\bsubhead: \{ fontSize: \d+, lineHeight: (\d+),/)?.[1]);
  assert.equal(MAX_TEXT_SCALE, 2);
  assert.equal(lineHeight, 20);
  const about = flat(source('app/(tabs)/about.tsx'));
  const edge = Number(about.match(/const MARKER = (\d+);/)?.[1]);
  assert.equal(edge, 32, 'the row text starts 32 pt in, after the number or the dash');
  assert.match(about, /number: \{ \.\.\.type\.subhead, minWidth: MARKER,/, 'the numbered rows use the same edge');
  for (const [fontScale, top, width, gap, height] of [
    [0.823, 7.73, 10, 22, 1],
    [1, 9.5, 10, 22, 1],
    [STACK_SCALE, 12.5, 13, 19, 1],
    [1.49, 14.4, 15, 17, 1],
    [1.5, 14, 15, 17, 2],
    [2, 19, 20, 12, 2],
    [3.1, 19, 20, 12, 2],
  ]) {
    const dash = dashMark(lineHeight, fontScale, edge);
    assert.ok(Math.abs(dash.marginTop - top) < 1e-9, `at ${fontScale}x the dash top is ${dash.marginTop}, not ${top}`);
    assert.ok(Math.abs(dash.marginTop + dash.height / 2 - (lineHeight * Math.min(fontScale, MAX_TEXT_SCALE)) / 2) < 1e-9, `at ${fontScale}x the dash is centred on the first line`);
    assert.equal(dash.width, width, `at ${fontScale}x the dash is ${width} wide`);
    assert.equal(dash.height, height, `at ${fontScale}x the dash is ${height} pt thick`);
    assert.equal(dash.marginRight, gap, `at ${fontScale}x the gap after the dash is ${gap}`);
    assert.equal(dash.width + dash.marginRight, edge, `at ${fontScale}x the text starts at the same edge as the numbered rows`);
  }
  assert.match(about, /\{marker \? <Text style=\{styles\.number\}>\{marker\}<\/Text> : <View style=\{\[styles\.dash, dashMark\(type\.subhead\.lineHeight, fontScale, MARKER\)\]\} \/>\}/);
  assert.match(about, /rowText: \{ \.\.\.type\.subhead, flex: 1 \}/, 'the dash is placed by the line height of the row text');
  assert.match(about, /dash: \{ backgroundColor: colors\.textFaint \}/, 'no fixed top, width or gap is left in the dash style');
});

function accuracyFormat() {
  const file = ts.createSourceFile('accuracy.ts', source('accuracy.ts'), ts.ScriptTarget.Latest, true);
  const code = ['percent', 'count'].map((name) => {
    const node = find(file, (child) => ts.isFunctionDeclaration(child) && child.name?.text === name);
    assert.ok(node, `no ${name} in accuracy.ts`);
    return node.getText(file).replace(/^export /, '');
  });
  return new Function(`${ts.transpile(code.join('\n'), { target: ts.ScriptTarget.ES2022 })}\nreturn { percent, count };`)();
}

function renderStatRow(fontScale, deps) {
  const file = ts.createSourceFile('ui.tsx', source('components/ui.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const node = find(file, (child) => ts.isFunctionDeclaration(child) && child.name?.text === 'StatRow');
  assert.ok(node, 'no StatRow in ui.tsx');
  const js = ts.transpile(node.getText(file).replace(/^export /, ''), { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React });
  const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) };
  const styles = new Proxy({}, { get: (_, name) => name });
  return new Function('React', 'View', 'Text', 'useStyles', 'useWindowDimensions', 'stackedButton', 'inScreenOrder', `${js}\nreturn StatRow;`)(
    React,
    'View',
    'Text',
    () => styles,
    () => ({ fontScale }),
    deps.stackedButton,
    deps.inScreenOrder,
  );
}

test('StatRow keeps the figure beside its sentence below 1.3x and stacks the sentence above the figure from 1.3x, the threshold labelWidth uses, and never wraps a flex block', async () => {
  const { STACK_SCALE, labelWidth, stackedButton } = await import('../src/textScale.ts');
  const { inScreenOrder } = await import('../src/a11yText.ts');
  const ui = flat(source('components/ui.tsx'));
  const style = (name) => ui.match(new RegExp(`\\b${name}: \\{ ([^}]*?),? \\}`))?.[1];
  assert.match(style('stat'), /^flexDirection: 'row', alignItems: 'center',/);
  assert.equal(style('statStacked'), "flexDirection: 'column', alignItems: 'flex-start'");
  assert.equal(style('statText'), 'flex: 1, gap: 2');
  const resolved = (names) => [names].flat().filter(Boolean).map(style).join(', ');
  const direction = (text) => [...text.matchAll(/flexDirection: '(\w+)'/g)].at(-1)?.[1];
  assert.equal(style('statTextStacked'), "alignSelf: 'stretch', gap: 2");
  const label = 'Matches the filed category when it answers on its own.';
  for (const fontScale of [0.823, 1, 1.29, STACK_SCALE, 2, 3.1]) {
    const stacked = fontScale >= STACK_SCALE;
    assert.equal(labelWidth(fontScale, 72) === '100%', stacked, `labelWidth and StatRow agree at ${fontScale}x`);
    const row = renderStatRow(fontScale, { stackedButton, inScreenOrder })({ label, value: '89.5%' });
    assert.deepEqual(row.props.style, ['stat', stacked && 'statStacked'], `row style at ${fontScale}x`);
    assert.equal(row.props.accessibilityLabel, inScreenOrder(label, '89.5%'));
    const [rule, text, value] = row.children;
    assert.equal(rule.props.style, 'statRule');
    assert.equal(text.props.style, stacked ? 'statTextStacked' : 'statText', `sentence style at ${fontScale}x`);
    const box = resolved(row.props.style);
    const words = resolved(text.props.style);
    assert.equal(direction(box), stacked ? 'column' : 'row', `at ${fontScale}x the StatRow is a ${stacked ? 'column' : 'row'}`);
    assert.doesNotMatch(`${box}, ${words}`, /flexWrap/, `at ${fontScale}x a wrapped row would measure the flex: 1 sentence on a zero basis, as the headline did`);
    assert.doesNotMatch(words, /minWidth/, `at ${fontScale}x the sentence has no minimum width`);
    assert.match(words, stacked ? /alignSelf: 'stretch'/ : /^flex: 1,/, `at ${fontScale}x the sentence ${stacked ? 'takes the full row' : 'fills the row beside the figure'}`);
    if (stacked) {
      assert.doesNotMatch(words, /\bflex: /, `at ${fontScale}x the stacked sentence has no flex basis`);
    }
    assert.deepEqual(text.children[0].children, [label], 'the sentence comes first');
    assert.deepEqual(value.children, ['89.5%'], 'the figure comes after it, below it when stacked');
  }
});

test('the About headline and every StatRow speak through one join, in the order they are shown', async () => {
  const { inScreenOrder } = await import('../src/a11yText.ts');
  const about = flat(source('app/(tabs)/about.tsx'));
  const ui = flat(source('components/ui.tsx'));
  const row = ui.slice(ui.indexOf('export function StatRow'), ui.indexOf('export function Label'));
  assert.match(row, /accessibilityLabel=\{inScreenOrder\(label, detail, value\)\}/, 'a StatRow shows its sentence, then any detail, then the figure');
  assert.match(about, /import \{ aboutStepLabel, inScreenOrder \} from '\.\.\/\.\.\/a11yText';/);
  assert.match(about, /const interval = `95% interval \$\{percent\(low\)\} to \$\{percent\(high\)\}`;/);
  assert.match(about, /<View style=\{\[styles\.headline, stacked && styles\.headlineStacked\]\} accessible accessibilityLabel=\{inScreenOrder\(percent\(accuracy\.top1\), HEADLINE, interval\)\}>/, 'the headline shows the figure first');
  assert.match(about, /<Text style=\{\[styles\.rowText, styles\.mutedText\]\}>\{interval\}<\/Text>/, 'the visible interval and the spoken one share one string');
  const measured = about.slice(about.indexOf('function Measured'), about.indexOf('export default function AboutScreen'));
  assert.doesNotMatch(`${measured} ${row}`, /\.join\(|aboutStatLabel|statLabel\(/, 'no second join for a figure');
  assert.doesNotMatch(about, /aboutStatLabel/);
  const { percent } = accuracyFormat();
  const accuracy = JSON.parse(source('accuracy.json'));
  const [low, high] = accuracy.top1_ci95;
  const headline = about.match(/const HEADLINE = '([^']*)';/)?.[1];
  const spoken = inScreenOrder(percent(accuracy.top1), headline, `95% interval ${percent(low)} to ${percent(high)}`);
  assert.equal(spoken, `${percent(accuracy.top1)}, Its top guess matches the category the 311 report was filed under, 95% interval ${percent(low)} to ${percent(high)}`);
  assert.match(spoken, /^\d+\.\d%, Its top guess matches the category the 311 report was filed under, 95% interval \d+\.\d% to \d+\.\d%$/);
  const stat = renderStatRow(1, { stackedButton: () => false, inScreenOrder })({ label: 'The filed category is among its top 3 guesses.', value: '91.8%' });
  assert.equal(stat.props.accessibilityLabel, 'The filed category is among its top 3 guesses, 91.8%');
  const coverage = renderStatRow(1, { stackedButton: () => false, inScreenOrder })({ label: about.match(/<StatRow value=\{percent\(accuracy\.coverage\)\} label="([^"]*)" \/>/)?.[1], value: percent(accuracy.coverage) });
  assert.equal(coverage.props.accessibilityLabel, `Photos it answers on its own, ${percent(accuracy.coverage)}`);
});

function renderMeasured(accuracy, { inScreenOrder, stackedButton }, fontScale = 1) {
  const code = source('app/(tabs)/about.tsx');
  const file = ts.createSourceFile('about.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const node = find(file, (child) => ts.isFunctionDeclaration(child) && child.name?.text === 'Measured');
  assert.ok(node, 'no Measured in about.tsx');
  const headline = flat(code).match(/const HEADLINE = '([^']*)';/)?.[1];
  const js = ts.transpile(node.getText(file), { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React });
  const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }) };
  const named = new Proxy({}, { get: (_, name) => name });
  const { percent, count } = accuracyFormat();
  const deps = { React, View: 'View', Text: 'Text', GroupedList: 'GroupedList', StatRow: 'StatRow', Note: 'Note', useStyles: () => named, useTheme: () => ({ type: named }), useWindowDimensions: () => ({ fontScale }), stackedButton, percent, count, inScreenOrder, HEADLINE: headline };
  return new Function(...Object.keys(deps), `${js}\nreturn Measured;`)(...Object.values(deps))({ accuracy });
}

function shownTexts(element) {
  if (element === null || element === undefined || typeof element !== 'object') {
    return [];
  }
  if (element.type === 'Text') {
    return [element.children.join('')];
  }
  return element.children.flatMap(shownTexts);
}

const headlineOf = (tree) => tree.children.find((child) => [child?.props?.style].flat().includes('headline'));

test('the About headline is spoken in the order it is shown, beside or stacked', async () => {
  const { inScreenOrder } = await import('../src/a11yText.ts');
  const { STACK_SCALE, stackedButton } = await import('../src/textScale.ts');
  for (const fontScale of [1, STACK_SCALE, 3.1]) {
    const headline = headlineOf(renderMeasured(JSON.parse(source('accuracy.json')), { inScreenOrder, stackedButton }, fontScale));
    assert.ok(headline, 'no headline row in Measured');
    const spoken = headline.props.accessibilityLabel;
    const shown = shownTexts(headline);
    assert.equal(shown.length, 3, 'the figure, the sentence and the interval');
    const at = shown.map((text) => spoken.indexOf(text.replace(/\.$/, '')));
    assert.ok(at.every((index) => index >= 0), `every shown text is spoken: ${JSON.stringify(shown)} in "${spoken}"`);
    assert.deepEqual(
      at,
      [...at].sort((a, b) => a - b),
      `at ${fontScale}x shown as ${JSON.stringify(shown)} but spoken as "${spoken}"`,
    );
  }
});

test('the About headline is a row below 1.3x and a column from 1.3x, with no wrap and no flex: 1 once stacked', async () => {
  const { inScreenOrder } = await import('../src/a11yText.ts');
  const { STACK_SCALE, stackedButton } = await import('../src/textScale.ts');
  const about = flat(source('app/(tabs)/about.tsx'));
  const style = (name) => about.match(new RegExp(`\\b${name}: \\{ ([^}]*?),? \\}`))?.[1];
  assert.equal(style('headline'), "flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: space.margin, paddingHorizontal: space.roomy");
  assert.equal(style('headlineStacked'), "flexDirection: 'column', alignItems: 'flex-start', gap: 4");
  assert.equal(style('headlineText'), 'flex: 1, gap: 2');
  assert.equal(style('headlineTextStacked'), "alignSelf: 'stretch', gap: 2");
  const resolved = (names) => [names].flat().filter(Boolean).map(style).join(', ');
  const direction = (text) => [...text.matchAll(/flexDirection: '(\w+)'/g)].at(-1)?.[1];
  for (const fontScale of [1, STACK_SCALE, 3.1]) {
    const stacked = fontScale >= STACK_SCALE;
    const headline = headlineOf(renderMeasured(JSON.parse(source('accuracy.json')), { inScreenOrder, stackedButton }, fontScale));
    const [figure, text] = headline.children;
    assert.equal(figure.type, 'Text', 'the figure comes first');
    const box = resolved(headline.props.style);
    const words = resolved(text.props.style);
    assert.equal(direction(box), stacked ? 'column' : 'row', `at ${fontScale}x the headline is a ${stacked ? 'column' : 'row'}`);
    assert.doesNotMatch(box, /flexWrap/, `at ${fontScale}x the headline never wraps`);
    assert.doesNotMatch(words, /minWidth/, `at ${fontScale}x the text block has no minimum width`);
    if (stacked) {
      assert.doesNotMatch(words, /\bflex: /, `at ${fontScale}x the stacked text block has no flex basis`);
      assert.match(words, /alignSelf: 'stretch'/, `at ${fontScale}x the stacked text block takes the full row`);
    } else {
      assert.match(words, /^flex: 1,/, `at ${fontScale}x the text block fills the row beside the figure`);
    }
  }
});

const ROOT = join(SRC, '..', '..');

const LIVE_MAP_FIELDS = {
  category: { about: 'It keeps the category', welcome: 'the map keeps the problem type' },
  display_name: { folded: 'category', why: "the category's readable name" },
  agency: { about: 'agency and location', welcome: 'department and place' },
  authority_group: { folded: 'category', why: "the category's kind of work, which colours its map pin" },
  lat: { about: 'and location', welcome: 'and place' },
  lng: { about: 'and location', welcome: 'and place' },
  jurisdiction: { folded: 'lat', why: 'the city the location is in' },
  place: { folded: 'lat', why: "the city's name, derived from the location" },
  area: { about: 'the name of the area near the location', welcome: 'the name of the area near the place' },
  location_source: {
    about: 'how the location was found: the photo, your phone or an address you typed',
    welcome: 'how the place was found: the photo, your phone or an address you typed',
  },
  address: { notSent: 'null', about: "doesn't send the address", welcome: "doesn't send the address" },
  title_en: { notSent: "''", about: "the report's text to the live map", welcome: "the report's text to the live map" },
  language: { about: "the report's language", welcome: "the report's language" },
  chosen_by: { about: 'how the decision was made', welcome: 'how the decision was made' },
  agrees_with_classifier: { folded: 'chosen_by', why: 'whether the filed category matches the pick' },
  model_label: { folded: 'chosen_by', why: "the model's top pick" },
  submitted_label: { folded: 'chosen_by', why: 'the category the resident picked' },
  confidence: { folded: 'chosen_by', why: "the model's confidence in its top pick" },
  model_version: { folded: 'chosen_by', why: 'which model made the pick' },
  city_open_nearby: { about: 'how many open city reports were nearby', welcome: 'how many open city reports were nearby' },
  confirmations: { about: 'how many times people said they saw it too', welcome: 'how many times people said they saw it too' },
  _creationTime: { about: 'when it was added', welcome: 'when you added it' },
  _id: { omitted: "Convex's random row id, which says nothing about the report or the resident" },
};

function newReportFields() {
  const file = ts.createSourceFile('live.ts', source('live.ts'), ts.ScriptTarget.Latest, true);
  const alias = find(file, (node) => ts.isTypeAliasDeclaration(node) && node.name.text === 'NewReport');
  assert.ok(alias && ts.isTypeLiteralNode(alias.type), 'NewReport is a type literal in live.ts');
  return new Map(alias.type.members.map((member) => [member.name.getText(file), member.type.getText(file)]));
}

function storedFields() {
  const file = ts.createSourceFile('schema.ts', readFileSync(join(ROOT, 'convex', 'functions', 'schema.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
  const objectOf = (name) => {
    const declaration = find(file, (node) => ts.isVariableDeclaration(node) && node.name.getText(file) === name);
    assert.ok(declaration && ts.isObjectLiteralExpression(declaration.initializer), `no ${name} object in convex/functions/schema.ts`);
    return declaration.initializer;
  };
  const reports = find(file, (node) => ts.isPropertyAssignment(node) && node.name.getText(file) === 'reports');
  const table = reports && find(reports, (node) => ts.isCallExpression(node) && node.expression.getText(file) === 'defineTable');
  assert.ok(table && ts.isObjectLiteralExpression(table.arguments[0]), 'no reports defineTable in convex/functions/schema.ts');
  const fields = (object) =>
    object.properties.flatMap((property) => (ts.isSpreadAssignment(property) ? fields(objectOf(property.expression.getText(file))) : [property.name.getText(file)]));
  return ['_id', '_creationTime', ...fields(table.arguments[0])];
}

test('every field the app sends or the live map stores has an entry in the About and welcome copy table, and every entry is a real field', () => {
  const sent = newReportFields();
  const fields = [...new Set([...sent.keys(), ...storedFields()])];
  const missing = fields.filter((field) => !(field in LIVE_MAP_FIELDS));
  const stale = Object.keys(LIVE_MAP_FIELDS).filter((field) => !fields.includes(field));
  assert.deepEqual(missing, [], 'a field with no copy entry: name it in About and welcome card 3, or fold or omit it here with a reason');
  assert.deepEqual(stale, [], 'a copy entry for a field the app no longer sends or stores');
  for (const [field, entry] of Object.entries(LIVE_MAP_FIELDS)) {
    const kinds = ['about', 'folded', 'omitted', 'pending'].filter((kind) => kind in entry);
    assert.equal(kinds.length, 1, `${field} is named, folded, omitted or pending, exactly one`);
    if ('folded' in entry) {
      assert.ok('about' in (LIVE_MAP_FIELDS[entry.folded] ?? {}), `${field} folds into ${entry.folded}, which the copy names`);
      assert.ok(entry.why, `${field} says why it folds`);
    }
    if ('omitted' in entry) {
      assert.ok(entry.omitted.length > 0, `${field} says why it is omitted`);
    }
    if ('notSent' in entry) {
      assert.equal(sent.get(field), entry.notSent, `${field} is typed ${entry.notSent}, so the copy can say Fixline does not send it`);
    }
  }
});

test('About and welcome card 3 name every live-map field the table names', async () => {
  const { WELCOME_CARDS } = await import('../src/welcome.ts');
  const code = source('app/(tabs)/about.tsx');
  const start = code.indexOf('The live map never stores the photo.');
  assert.ok(start >= 0);
  const about = code.slice(start, code.indexOf('",', start));
  const welcome = WELCOME_CARDS[2].body.split('\n\n')[1];
  assert.match(welcome, /^If you add a report to the live map,/);
  const pending = Object.entries(LIVE_MAP_FIELDS).filter(([, entry]) => 'pending' in entry).map(([field, entry]) => `${field}: ${entry.pending}`);
  assert.deepEqual(pending, [], 'a stored field the copy does not name yet');
  for (const [field, entry] of Object.entries(LIVE_MAP_FIELDS).filter(([, entry]) => 'about' in entry)) {
    assert.ok(about.includes(entry.about), `About's live-map list names ${field} ("${entry.about}")`);
    assert.ok(welcome.includes(entry.welcome), `welcome card 3 names ${field} ("${entry.welcome}")`);
  }
});

test('release polish S2: Welcome and About promise a written report only where Fixline can write one, in design\'s words, byte for byte', async () => {
  const { WELCOME_CARDS } = await import('../src/welcome.ts');
  assert.equal(
    WELCOME_CARDS[0].body,
    'Take or choose a photo of something broken on the street. Fixline suggests what kind of problem it is and where to report it. Where it can, it also writes a report in your language.',
  );
  assert.equal(
    WELCOME_CARDS[1].body,
    "Fixline never files a report for you. Read the report or the details, then copy them into your city's 311 service, such as SF311, MyLA311 or Get It Done, if you want the city to see it. Fixline is not for emergencies. Call 911 if someone is in danger.",
  );
  const about = source('app/(tabs)/about.tsx');
  const does = about.slice(about.indexOf('const DOES = ['), about.indexOf('];', about.indexOf('const DOES = [')));
  const doesNot = about.slice(about.indexOf('const DOES_NOT = ['), about.indexOf('];', about.indexOf('const DOES_NOT = [')));
  assert.ok(does.includes(`\n  "Where the city's data allows, checks for open city reports of the same kind within 75\\u00A0m, and how long similar problems usually take to fix.",\n`));
  assert.ok(does.includes(`\n  "Where Fixline can, Claude writes the report in your language, with an English copy for the city, and flags anything dangerous. Where it can't yet, it says so.",\n`));
  assert.ok(doesNot.includes(`\n  "It never files for you. Copy the report or the details into your city's 311 service, such as SF311, MyLA311 or Get It Done.",\n`));
  const { coverageRows } = await import('./appModules.mjs').then(({ appModule }) => appModule('coverage.ts'));
  const [sf, la, sd] = coverageRows(['sf', 'la', 'sd']);
  assert.equal(sf, 'San Francisco: Fixline suggests the problem, checks for open city reports nearby, writes the report and links to SF311. Photo accuracy is measured in this city.', 'the SF row is unchanged');
  assert.equal(la, "Los Angeles: Fixline suggests the problem, checks for open city reports nearby for most problems and links to MyLA311. From January 1 each year, the check is limited or off until Fixline has the city's new records. Photo accuracy is not measured in this city.");
  assert.equal(sd, 'San Diego: Fixline suggests the problem, checks for open city reports nearby for most problems and links to Get It Done. Photo accuracy is not measured in this city.');
  for (const text of [WELCOME_CARDS[0].body, WELCOME_CARDS[1].body, does, doesNot, la, sd]) {
    assert.doesNotMatch(text, /then writes a report in your language|which city department usually handles it|\bRead it, then copy it\b|'Claude writes the report in your language|'Checks for open city reports/, text.slice(0, 60));
    assert.doesNotMatch(text, /\u2014/);
  }
});
