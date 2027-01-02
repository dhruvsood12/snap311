import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as texts from '../src/a11yText.ts';
import { validRegion } from '../src/mapLayout.ts';
import { appModule } from './appModules.mjs';

const { answerFor, checkFails, checkStarts, contextFits, elsewhereNews, lastYearLine, noCheckLine, noLiveCheck, noReportText, offersReport, withRoute } = await appModule('cityService.ts');

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

function parse(path) {
  return ts.createSourceFile(path, source(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function find(node, match) {
  return match(node) ? node : ts.forEachChild(node, (child) => find(child, match));
}

function compile(code, scope, name) {
  const js = ts.transpile(code, { target: ts.ScriptTarget.ES2022 });
  return new Function(...Object.keys(scope), `${js}\nreturn ${name};`)(...Object.values(scope));
}

function resultFunction(name, scope) {
  const file = parse('app/result.tsx');
  const declaration = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(declaration, `no function ${name} in result.tsx`);
  return compile(declaration.getText(file), scope, name);
}

function resultEffect(deps, scope) {
  const file = parse('app/result.tsx');
  const call = find(
    file,
    (node) => ts.isCallExpression(node) && node.expression.getText(file) === 'useEffect' && node.arguments[1]?.getText(file) === deps,
  );
  assert.ok(call, `no result.tsx effect with ${deps}`);
  return compile(`const effect = ${call.arguments[0].getText(file)};`, scope, 'effect');
}

const RADIUS = 50;
const MAX = 20;

test('the duplicate choice line is its own text and still ends the count announcement', () => {
  assert.equal(texts.duplicateChoiceText(), 'Choose Same issue or Different.');
  assert.equal(texts.duplicateCheckText(2, false, RADIUS), `2 open reports within ${RADIUS} m. Choose Same issue or Different.`);
  assert.equal(texts.duplicateCheckText(0, false, RADIUS), `No open reports of this kind within ${RADIUS} m.`);
});

test('without a retry, the duplicate check only speaks, as before', () => {
  assert.deepEqual(texts.checkNews({ state: 'loading' }, RADIUS, false), {
    focus: null,
    speech: [texts.duplicateCheckStartText(RADIUS)],
  });
  assert.deepEqual(texts.checkNews({ state: 'ready', count: 3, capped: false }, RADIUS, false), {
    focus: null,
    speech: [texts.duplicateCheckText(3, false, RADIUS)],
  });
  assert.deepEqual(texts.checkNews({ state: 'ready', count: MAX, capped: true }, RADIUS, false), {
    focus: null,
    speech: [texts.duplicateCheckText(MAX, true, RADIUS)],
  });
  assert.deepEqual(texts.checkNews({ state: 'error' }, RADIUS, false), {
    focus: null,
    speech: [texts.duplicateCheckFailedText()],
  });
});

test('after Retry check, focus goes to the checking row, which says itself', () => {
  assert.deepEqual(texts.checkNews({ state: 'loading' }, RADIUS, true), { focus: 'checking', speech: [] });
});

test('a retried check that finds reports focuses the result row and asks for the choice once', () => {
  assert.deepEqual(texts.checkNews({ state: 'ready', count: 3, capped: false }, RADIUS, true), {
    focus: 'duplicate',
    speech: [texts.duplicateChoiceText()],
  });
});

test('a retried check that finds nothing focuses the result row and adds nothing', () => {
  assert.deepEqual(texts.checkNews({ state: 'ready', count: 0, capped: false }, RADIUS, true), { focus: 'duplicate', speech: [] });
});

test('round 2 S-1 (a): a check with no live check speaks its line on a first load, and after Retry focuses the line and says nothing more', () => {
  const line = "Fixline can't check open city reports for this kind of problem in Los Angeles.";
  assert.deepEqual(texts.checkNews({ state: 'none', line }, RADIUS, false), { focus: null, speech: [line] });
  assert.deepEqual(texts.checkNews({ state: 'none', line }, RADIUS, true), { focus: 'noCheck', speech: [] });
});

test('a retried check that fails again puts focus back on Retry check and says why', () => {
  assert.deepEqual(texts.checkNews({ state: 'error' }, RADIUS, true), {
    focus: 'retry',
    speech: [texts.duplicateCheckFailedText()],
  });
});

test('TextLink passes linkRef to its Pressable', () => {
  const code = flat(source('components/ui.tsx'));
  const start = code.indexOf('export function TextLink(');
  const body = code.slice(start, code.indexOf('export function Square(', start));
  assert.match(body, /linkRef\?: Ref<HostInstance>;/);
  assert.match(body, /<Pressable ref=\{linkRef\}/);
});

test('DuplicateRow puts rowRef on the element that is read, and FaultCard puts actionRef on its action', () => {
  const code = flat(source('components/ResultParts.tsx'));
  assert.match(code, /rowRef\?: ComponentProps<typeof View>\['ref'\];/);
  assert.match(code, /<View ref=\{rowRef\} style=\{styles\.dupRow\} accessible accessibilityLabel=\{duplicateRowLabel\(/);
  assert.match(code, /actionRef\?: ComponentProps<typeof TextLink>\['linkRef'\];/);
  assert.match(code, /<TextLink linkRef=\{actionRef\} label=\{action\.label\} onPress=\{action\.onPress\} \/>/);
});

test('round 10 (design L-c focus): after a 503 not yet the unmounted Write button hands focus to the error line, read once, and Copy details is next', () => {
  const code = flat(source('app/result.tsx'));
  const effect = code.match(/useEffect\(\(\) => \{ if \(reportState !== 'error' \|\| warned\.current\) \{ return; \}(.*?)\}, \[reportState\]\);/)?.[1];
  assert.ok(effect, 'no report-failed effect');
  const notYet = effect.match(/else if \(notYetLine\) \{(.*?)\}/)?.[1];
  assert.equal(notYet?.trim(), "focusSoon('fault');", 'the not yet branch moves focus to the card line and passes no speech, so the line is read once');
  assert.doesNotMatch(notYet, /say\(|announce/, 'and never speaks it as well');
  assert.match(effect, /if \(pickerOpen\.current\) \{ reportFailed\.current = line; \}/, 'with the picker open the line waits for it to close, as before');
  assert.match(effect, /else \{ say\(line\); \} ?$/, 'other failures keep the button and its focus, and only speak');
  assert.match(code, /const faultLine = useRef<ComponentRef<typeof Text>>\(null\);/);
  assert.match(code, /<FaultCard kicker="Couldn't write the report" bodyRef=\{faultLine\} body=\{/, 'the report error card puts the ref on its line');
  const card = code.indexOf('<FaultCard kicker="Couldn\'t write the report"');
  const footer = code.indexOf(') : !report && !canReport ? (', card);
  assert.ok(card > 0 && footer > card, 'the error card comes before the footer');
  assert.match(
    code.slice(footer),
    /^\) : !report && !canReport \? \( <> \{reportState === 'error' \? null : <Text style=\{type\.bodyMuted\}>\{noReportLine\}<\/Text>\} <CopyButton text=\{details\} label=\{copyLabel\} primary \/>/,
    'with no report yet, the next control after the hidden Write button is "Copy details for the city", not the report branch\'s "Copy report"',
  );
  assert.match(code, /const COPY_DETAILS = 'Copy details for the city';/);
  assert.match(code, /const copyLabel = !placed \|\| plan\?\.outside \? COPY_DETAILS_NO_PLACE : elsewhere === 'county' \? COPY_DETAILS_COUNTY : COPY_DETAILS;/, 'a report is offered only in a city Fixline covers, so its label is the city one');
  const parts = flat(source('components/ResultParts.tsx'));
  assert.match(parts, /bodyRef\?: ComponentProps<typeof LangText>\['ref'\];/);
  assert.match(parts, /<LangText ref=\{bodyRef\} lang=\{bodyLanguage\}/);
});

test('result.tsx wires the focus targets to the checking row, the result row, Retry check and the no-check line', () => {
  const code = flat(source('app/result.tsx'));
  assert.match(code, /type FocusTarget = 'heading' \| 'more' \| 'report' \| 'checking' \| 'duplicate' \| 'retry' \| 'noCheck' \| 'fault' \| 'route';/);
  assert.match(
    code,
    /\{ heading, more: firstMore, report: reportTitle, checking: checkingText, duplicate: duplicateRow, retry: retryLink, noCheck: noCheckMessage, fault: faultLine, route: routeName \}\[target\]/,
  );
  assert.match(code, /const noCheckMessage = useRef<ComponentRef<typeof Text>>\(null\);/);
  assert.match(code, /<View style=\{styles\.noCheck\}> <Text ref=\{noCheckMessage\} style=\{type\.bodyMuted\}>\{noCheckLine\(context, location\)\}<\/Text> <\/View>/, 'a plain Text: no accessible, role or live region');
  assert.match(code, /settle\(checkNews\(\{ state: 'none', line: noCheckLine\(result, location\) \}, NEARBY_RADIUS_M, retry, unavailable\(false\)\)\);/);
  assert.match(code, /<Text ref=\{checkingText\} style=\{type\.bodyMuted\}>Checking open city reports within/);
  assert.match(code, /<DuplicateRow rowRef=\{duplicateRow\}/);
  assert.match(code, /kicker=\{missing \? 'Duplicate check incomplete' : 'Duplicate check failed'\}[^>]*actionRef=\{retryLink\}/);
  assert.match(code, /bodyRef=\{missing \? noCheckMessage : undefined\} action=\{missing \? undefined : \{ label: 'Retry check', onPress: retryCheck \}\}/);
});

test('Retry check marks the next check as a retry and starts it', () => {
  const retrying = { current: false };
  const justWarned = { current: true };
  let attempt = 0;
  let dropped = 0;
  const retryCheck = resultFunction('retryCheck', {
    retrying,
    justWarned,
    dropReport: () => {
      dropped += 1;
    },
    setContextAttempt: (update) => {
      attempt = update(attempt);
    },
  });
  retryCheck();
  assert.deepEqual([retrying.current, attempt, dropped], [false, 0, 0], 'a tap that lands just after a 911 warning does nothing (#304)');
  justWarned.current = false;
  retryCheck();
  assert.deepEqual([retrying.current, attempt, dropped], [true, 1, 1]);
});

test('tell moves focus with the speech queued behind it, or just speaks', () => {
  const calls = [];
  const warned = { current: false };
  const tell = resultFunction('tell', {
    warned,
    focusSoon: (target, speech) => calls.push(['focus', target, speech]),
    say: (line) => calls.push(['say', line]),
  });
  tell({ focus: 'duplicate', speech: ['a'] });
  tell({ focus: null, speech: ['b', 'c'] });
  assert.deepEqual(calls, [['focus', 'duplicate', ['a']], ['say', 'b'], ['say', 'c']]);
  warned.current = true;
  tell({ focus: 'duplicate', speech: ['d'] });
  tell({ focus: null, speech: ['e'] });
  assert.equal(calls.length, 3, 'while a 911 card is up, the check moves no focus and says nothing over it (#304)');
});

function checkRun({ retry, outcome, location = { lat: 37.77, lng: -122.42 }, saved = [], body, told = [], refused = null }) {
  const calls = [];
  const retrying = { current: retry };
  const states = [];
  const focusSoon = (target, speech = []) => calls.push(['focus', target, speech]);
  const say = (line) => calls.push(['say', line]);
  const scope = {
    reportRequest: { current: 0 },
    setContext: (value) => saved.push(value),
    setContextError: () => {},
    setDuplicate: () => {},
    setReport: () => {},
    emergencyTop: { current: null },
    reveal: { current: null },
    setReportState: () => {},
    setReportError: () => {},
    selected: 'potholes',
    location,
    answerFor,
    checkFails,
    checkStarts,
    classification: {},
    contextFits,
    describeCategory: () => ({ agency: 'DPW' }),
    elsewhereNews,
    withRoute,
    lastYearLine,
    noLiveCheck,
    noCheckLine,
    noReportText,
    offersReport,
    setContextState: (state) => states.push(state),
    retrying,
    refused,
    placeNews: texts.placeNews,
    NEARBY_RADIUS_M: RADIUS,
    NEARBY_MAX: MAX,
    api: {
      context: () =>
        body
          ? Promise.resolve(body)
          : outcome === 'fail'
          ? Promise.reject(new Error('offline'))
          : Promise.resolve(
              outcome === 'unchecked'
                ? { nearby_checked: false, nearby_open: [] }
                : { nearby_open: Array.from({ length: outcome }, (_, i) => ({ id: i })) },
            ),
    },
    checkNews: texts.checkNews,
    say,
    tell: undefined,
  };
  const tell = resultFunction('tell', { warned: { current: false }, focusSoon, say });
  scope.tell = (news) => {
    told.push(news);
    tell(news);
  };
  const effect = resultEffect('[selected, contextAttempt]', scope);
  effect();
  return { calls, retrying, states, settle: () => new Promise((resolve) => setTimeout(resolve, 0)) };
}

test('a first check speaks its start and its result, and moves no focus', async () => {
  const run = checkRun({ retry: false, outcome: 2 });
  assert.deepEqual(run.calls, [['say', texts.duplicateCheckStartText(RADIUS)]]);
  await run.settle();
  assert.deepEqual(run.calls.slice(1), [['say', texts.duplicateCheckText(2, false, RADIUS)]]);
  assert.deepEqual(run.states, ['loading', 'ready']);
});

test('a retried check focuses the checking row, then the result row, and clears the retry mark at once', async () => {
  const run = checkRun({ retry: true, outcome: 2 });
  assert.equal(run.retrying.current, false);
  assert.deepEqual(run.calls, [['focus', 'checking', []]]);
  await run.settle();
  assert.deepEqual(run.calls.slice(1), [['focus', 'duplicate', [texts.duplicateChoiceText()]]]);
});

test('a retried check that fails again focuses Retry check, both ways it can fail', async () => {
  for (const outcome of ['fail', 'unchecked']) {
    const run = checkRun({ retry: true, outcome });
    await run.settle();
    assert.deepEqual(run.calls, [
      ['focus', 'checking', []],
      ['focus', 'retry', [texts.duplicateCheckFailedText()]],
    ], outcome);
    assert.deepEqual(run.states, ['loading', 'error'], outcome);
  }
});

test('a first check that fails only speaks, both ways it can fail', async () => {
  for (const outcome of ['fail', 'unchecked']) {
    const run = checkRun({ retry: false, outcome });
    await run.settle();
    assert.deepEqual(run.calls, [
      ['say', texts.duplicateCheckStartText(RADIUS)],
      ['say', texts.duplicateCheckFailedText()],
    ], outcome);
  }
});

test('a check that fails after the server said "not yet" speaks of no tick box and no retry for a report, both ways it can fail (#242)', async () => {
  for (const [location, line] of [
    [{ lat: 37.77, lng: -122.42 }, "Fixline can't write reports for San Francisco yet. Copy the details and file them with SF311."],
    [{ lat: 34.05, lng: -118.25 }, "Fixline can't write reports for Los Angeles yet. Copy the details and file them with MyLA311."],
  ]) {
    for (const outcome of ['fail', 'unchecked']) {
      const run = checkRun({ retry: false, outcome, location, refused: 'city' });
      await run.settle();
      assert.deepEqual(run.calls, [
        ['say', texts.duplicateCheckStartText(RADIUS)],
        ['say', `Duplicate check failed. ${line}`],
      ], outcome);
    }
  }
});

test('round 9 L-f: an LA or SD point given a /context body with no jurisdiction keeps no SF data and reads as an unchecked check', async () => {
  for (const [location, copy] of [
    [{ lat: 34.1867, lng: -118.4487 }, 'file them with MyLA311'],
    [{ lat: 32.8328, lng: -117.2713 }, 'file them with Get It Done'],
  ]) {
    const saved = [];
    const run = checkRun({ retry: false, outcome: 2, location, saved });
    await run.settle();
    assert.deepEqual(saved, [null, null], 'cleared at the start, and the SF body is never kept');
    assert.deepEqual(run.states, ['loading', 'error']);
    assert.deepEqual(run.calls, [
      ['say', texts.duplicateCheckStartText(RADIUS)],
      ['say', `Duplicate check failed. Retry the check above, or copy the details and ${copy}.`],
    ], 'never "2 open reports nearby" from SF data, and no tick box to speak of');
  }
  const saved = [];
  const sf = checkRun({ retry: false, outcome: 2, saved });
  await sf.settle();
  assert.equal(saved.length, 2);
  assert.equal(saved[1].nearby_open.length, 2, 'an SF point keeps its v1 body');
  assert.deepEqual(sf.states, ['loading', 'ready']);
});

function focusRun(target) {
  const refs = {
    heading: { current: 'heading node' },
    firstMore: { current: 'more node' },
    reportTitle: { current: 'report node' },
    checkingText: { current: 'checking node' },
    duplicateRow: { current: 'duplicate node' },
    retryLink: { current: 'retry node' },
    faultLine: { current: 'fault node' },
    noCheckMessage: { current: 'no-check line node' },
    routeName: { current: 'route name node' },
  };
  const moved = [];
  const timers = [];
  const scope = {
    ...refs,
    focusRequest: { target },
    focusTimer: { current: undefined },
    pendingSpeech: { current: null },
    setTimeout: (fn) => timers.push(fn),
    clearTimeout: () => {},
    moveFocus: (node) => moved.push(node),
    announce: () => {},
    SPEECH_AFTER_FOCUS_MS: 500,
    FOCUS_DELAY_MS: 100,
  };
  resultEffect('[focusRequest]', scope)();
  timers.shift()();
  return moved;
}

test('round 2 S-1 (b): first check throws, Retry, then request_type null: focus goes to the checking row, then lands on the no-check line, and only the no-report line follows', async () => {
  const LA_POINT = { lat: 34.0537, lng: -118.2428 };
  const LA_PLACE = { id: 'la', kind: 'adapter_city', name: 'Los Angeles', county: 'Los Angeles', near_boundary: false };
  const body = {
    label: 'abandoned_vehicle',
    address: null,
    nearby_open: [],
    nearby_checked: false,
    fix_time: null,
    data_as_of: '2026-12-21T00:00:00',
    jurisdiction: LA_PLACE,
    request_type: null,
    filing: { name: 'MyLA311', url: 'https://myla311.lacity.gov', phone: '311', phone_label: 'Inside Los Angeles', app: null, verified_on: '2026-12-17' },
    pack_version: '1.2.0',
  };
  const first = checkRun({ retry: false, outcome: 'fail', location: LA_POINT });
  await first.settle();
  assert.deepEqual(first.states, ['loading', 'error'], 'no body: the first check failed, so Retry check shows');
  const told = [];
  const again = checkRun({ retry: true, outcome: 'unused', location: LA_POINT, body, told });
  await again.settle();
  assert.deepEqual(again.states, ['loading', 'none']);
  const noReport = noReportText(body, LA_POINT, false);
  assert.match(noReport, /^Fixline can't write reports for Los Angeles yet\. Copy the details and /);
  assert.deepEqual(told, [texts.checkNews({ state: 'loading' }, RADIUS, true), { focus: 'noCheck', speech: [noReport] }]);
  assert.deepEqual(told[0], { focus: 'checking', speech: [] });
  assert.deepEqual(again.calls, [['focus', 'checking', []], ['focus', 'noCheck', [noReport]]], 'the no-check line is read when focus lands on it, once, and the no-report line comes after it');
  assert.deepEqual(focusRun('noCheck'), ['no-check line node'], 'noCheck resolves to the mounted line, never to nothing');
  assert.deepEqual(focusRun('checking'), ['checking node']);
  assert.deepEqual(focusRun('route'), ['route name node']);
  const fresh = checkRun({ retry: false, outcome: 'unused', location: LA_POINT, body, told: [] });
  await fresh.settle();
  assert.deepEqual(fresh.calls, [['say', texts.duplicateCheckStartText(RADIUS)], ['say', `Fixline can't check open city reports for this kind of problem in Los Angeles. ${noReport}`]], 'a first load only speaks, both lines at once');
});

test('a check started by a new category after a retry is not treated as a retry', async () => {
  const run = checkRun({ retry: true, outcome: 0 });
  await run.settle();
  const again = checkRun({ retry: run.retrying.current, outcome: 0 });
  await again.settle();
  assert.deepEqual(again.calls, [
    ['say', texts.duplicateCheckStartText(RADIUS)],
    ['say', texts.duplicateCheckText(0, false, RADIUS)],
  ]);
});

function fakeClock() {
  let now = 0;
  let timers = [];
  let next = 1;
  return {
    pending: () => timers.length,
    setTimeout: (fn, ms) => {
      const id = next++;
      timers.push({ id, at: now + ms, fn });
      return id;
    },
    clearTimeout: (id) => {
      timers = timers.filter((timer) => timer.id !== id);
    },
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

function namedFunction(path, name, scope) {
  const file = parse(path);
  const declaration = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(declaration, `no function ${name} in ${path}`);
  return compile(declaration.getText(file), scope, name);
}

test('an arrival is taken once, and only by the screen it was meant for', async () => {
  const { arriveAt, takeArrival } = await import('../src/arrival.ts');
  takeArrival('report');
  assert.equal(takeArrival('report'), false, 'nothing pending');
  arriveAt('report');
  assert.equal(takeArrival('elsewhere'), false, 'another screen cannot take it');
  assert.equal(takeArrival('report'), true);
  assert.equal(takeArrival('report'), false, 'taken once');
});

test('Report it too asks the Report screen to take focus, then switches tab', () => {
  const calls = [];
  const reportItToo = namedFunction('components/ClusterCard.tsx', 'reportItToo', {
    arriveAt: (screen) => calls.push(['arrive', screen]),
    router: { navigate: (path) => calls.push(['navigate', path]) },
  });
  reportItToo();
  assert.deepEqual(calls, [['arrive', 'report'], ['navigate', '/']]);
  assert.match(flat(source('components/ClusterCard.tsx')), /<SecondaryButton label="Report it too" onPress=\{reportItToo\}/);
});

function brandArrival(arrived) {
  const file = parse('components/ui.tsx');
  const brandBar = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'BrandBar');
  assert.ok(brandBar, 'no BrandBar');
  const call = find(
    brandBar,
    (node) => ts.isCallExpression(node) && node.expression.getText(file) === 'useFocusEffect',
  );
  assert.ok(call, 'BrandBar has no useFocusEffect');
  const inner = call.arguments[0];
  assert.ok(ts.isCallExpression(inner) && inner.expression.getText(file) === 'useCallback', 'the focus effect is not a useCallback');
  assert.equal(inner.arguments[1]?.getText(file), '[]');
  const clock = fakeClock();
  const focused = [];
  const taken = [];
  const backs = [];
  const navigated = [];
  const effect = compile(`const effect = ${inner.arguments[0].getText(file)};`, {
    takeArrival: (screen) => {
      taken.push(screen);
      return arrived;
    },
    brand: { current: 'brand' },
    moveFocus: (target) => {
      if (target) {
        focused.push(target);
      }
    },
    FOCUS_DELAY_MS: 250,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    BackHandler: {
      addEventListener: (event, handler) => {
        const entry = { event, handler, removed: false };
        backs.push(entry);
        return { remove: () => { entry.removed = true; } };
      },
    },
    router: { navigate: (path) => navigated.push(path) },
  }, 'effect');
  return { clock, focused, taken, effect, backs, navigated };
}

test('arriving from Report it too puts focus on the Fixline heading after 250 ms', () => {
  const run = brandArrival(true);
  run.effect();
  assert.deepEqual(run.taken, ['report']);
  run.clock.advance(249);
  assert.deepEqual(run.focused, []);
  run.clock.advance(1);
  assert.deepEqual(run.focused, ['brand']);
});

test('leaving the Report screen before the focus move cancels it', () => {
  const run = brandArrival(true);
  const cleanup = run.effect();
  run.clock.advance(100);
  cleanup();
  run.clock.advance(1000);
  assert.deepEqual(run.focused, []);
  assert.equal(run.clock.pending(), 0);
});

test('coming to the Report screen any other way moves no focus', () => {
  const run = brandArrival(false);
  const cleanup = run.effect();
  run.clock.advance(1000);
  assert.deepEqual(run.focused, []);
  assert.equal(run.clock.pending(), 0);
  cleanup?.();
});

test('the Fixline heading is the element that takes the focus, with the same 250 ms delay as the other screens', () => {
  const code = flat(source('components/ui.tsx'));
  assert.match(code, /const FOCUS_DELAY_MS = 250;/);
  assert.match(code, /<View ref=\{brand\} style=\{styles\.brand\} accessible accessibilityRole="header"/);
});

test('a ring zoom says how many places the ring held, not how many the screen shows', () => {
  assert.equal(texts.zoomedText(4), 'Zoomed in on 4 places.');
  assert.equal(texts.zoomedText(1), 'Zoomed in on 1 place.');
});

test('tapping a ring zooms in, moves focus to San Francisco and then says what is shown', () => {
  const calls = [];
  const zoomInto = namedFunction('app/(tabs)/map.tsx', 'zoomInto', {
    reduceMotion: false,
    validRegion,
    SAN_FRANCISCO: { latitude: 37.7599, longitude: -122.4348, latitudeDelta: 0.13, longitudeDelta: 0.1 },
    map: { current: { animateToRegion: (region, ms) => calls.push(['zoom', region, ms]) } },
    region: { latitude: 37.7, longitude: -122.4, latitudeDelta: 0.09, longitudeDelta: 0.06 },
    focusBack: (row, speech) => calls.push(['focus', row, speech]),
    zoomedText: texts.zoomedText,
  });
  zoomInto({ id: 'area-1', lat: 37.76, lng: -122.42, reports: 9, places: 4 });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0][0], 'zoom');
  assert.equal(calls[0][1].latitude, 37.76);
  assert.ok(Math.abs(calls[0][1].latitudeDelta - 0.03) < 1e-9);
  assert.ok(Math.abs(calls[0][1].longitudeDelta - 0.02) < 1e-9);
  assert.deepEqual(calls[1], ['focus', null, 'Zoomed in on 4 places.']);
});

function tsxFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? tsxFiles(join(dir, entry.name)) : entry.name.endsWith('.tsx') ? [join(dir, entry.name)] : [],
  );
}

test('only the Report screen renders BrandBar, so only it can take the Report it too arrival', () => {
  const users = tsxFiles(SRC).filter((path) => /<BrandBar\b/.test(readFileSync(path, 'utf8')));
  assert.deepEqual(users, [join(SRC, 'app', '(tabs)', 'index.tsx')]);
});

test('the tabs keep the default back behaviour, so Report stays the fixed start destination', () => {
  const layout = flat(source('app/(tabs)/_layout.tsx'));
  assert.match(layout, /<Tabs tabBar=/);
  assert.doesNotMatch(layout, /backBehavior/);
});

test('right after Report it too, Android Back returns to the Map once', () => {
  const run = brandArrival(true);
  const cleanup = run.effect();
  const backs = run.backs.filter((entry) => entry.event === 'hardwareBackPress');
  assert.equal(backs.length, 1);
  assert.equal(backs[0].handler(), true, 'Back is handled, so the app stays open');
  assert.deepEqual(run.navigated, ['/map']);
  cleanup();
  assert.equal(backs[0].removed, true, 'leaving the Report screen disarms it');
});

test('coming to the Report screen any other way leaves Back alone', () => {
  const run = brandArrival(false);
  run.effect();
  assert.deepEqual(run.backs, []);
});

test('+1 goes on the report the user opened, which the place on the card always holds', () => {
  const file = parse('components/ClusterCard.tsx');
  const plusOne = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'PlusOne');
  assert.ok(plusOne, 'no PlusOne');
  const add = find(plusOne, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'add');
  assert.ok(add, 'no add in PlusOne');
  const confirmed = [];
  const run = compile(add.getText(file), {
    setState: () => {},
    plusOnePending: () => null,
    sendPlusOne: async (id) => confirmed.push({ id }),
    plusOneAnswered: () => false,
    trackPlusOne: (id, request) => request,
    follow: async (request) => {
      await request;
    },
    reportId: 'K',
    cluster: { id: 'N1', latest: { _id: 'N1' } },
  }, 'add');
  return run().then(() => {
    assert.deepEqual(confirmed, [{ id: 'K' }]);
    const code = flat(source('components/ClusterCard.tsx'));
    assert.match(code, /<PlusOne key=\{reportId\} reportId=\{reportId\} cluster=\{cluster\} onNote=\{setPlusOneNote\} \/>/);
  });
});

test('opening a card cancels a pending focus move or speech, so a late "place gone" never lands on it', () => {
  const cleared = [];
  const opened = [];
  const focusTimer = { current: 42 };
  const open = namedFunction('app/(tabs)/map.tsx', 'open', {
    focusTimer,
    clearTimeout: (id) => cleared.push(id),
    setOpened: (update) => opened.push(update(null)),
  });
  open({ id: 'B', latest: { _id: 'b1' } });
  assert.deepEqual(cleared, [42]);
  assert.equal(focusTimer.current, null);
  assert.equal(opened.length, 1);
  assert.equal(opened[0].id, 'B');
  const idle = { current: null };
  const again = namedFunction('app/(tabs)/map.tsx', 'open', {
    focusTimer: idle,
    clearTimeout: (id) => cleared.push(id),
    setOpened: () => {},
  });
  again({ id: 'C', latest: { _id: 'c1' } });
  assert.deepEqual(cleared, [42], 'nothing to clear when no move is pending');
});
