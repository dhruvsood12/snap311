import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { locationFailedText, locationFoundText, noteFullText, noteLimitText, photoAddedText } from '../src/a11yText.ts';
import { inSanFrancisco, noLocationNote, outsideNote, phoneForPhotoNote, placedNote, placeFix, sanFranciscoDate } from '../src/place.ts';
import { LIMIT_SETTLE_MS, keyRefused } from '../src/typingLimit.ts';

const CAPTURE = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app', '(tabs)', 'index.tsx');

const fix = (lat, lng, source = 'gps') => ({ lat, lng, accuracy: 5, address: null, source });

const between = (source, start, end) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.notEqual(from, -1, start);
  assert.notEqual(to, -1, end);
  return source.slice(from, to);
};

test('points inside San Francisco are in the city', () => {
  for (const [lat, lng] of [
    [37.7614, -122.4313],
    [37.8024, -122.4058],
    [37.7128, -122.4041],
    [37.7599, -122.5107],
    [37.8235, -122.3707],
    [37.8106, -122.4771],
    [37.8267, -122.423],
  ]) {
    assert.equal(inSanFrancisco(lat, lng), true, `${lat}, ${lng}`);
  }
});

test('points outside San Francisco are not', () => {
  for (const [lat, lng] of [
    [39.2373, -123.15],
    [37.8044, -122.2712],
    [37.6879, -122.4702],
    [37.6808, -122.3999],
    [37.8591, -122.4853],
    [37.8324, -122.481],
    [37.8157, -122.5296],
    [37.8355, -122.4775],
    [Number.NaN, -122.43],
  ]) {
    assert.equal(inSanFrancisco(lat, lng), false, `${lat}, ${lng}`);
  }
});

test('a GPS or photo fix outside the city is flagged, not ready', () => {
  const mendocino = fix(39.2373, -123.15);
  assert.deepEqual(placeFix(mendocino), { kind: 'outside', fix: mendocino, phoneForPhoto: false });
  const castro = fix(37.7614, -122.4313);
  assert.deepEqual(placeFix(castro), { kind: 'ready', fix: castro, phoneForPhoto: false });
});

test('the note says where the fix came from and what to do', () => {
  assert.match(outsideNote('gps'), /^Your phone is outside San Francisco\./);
  assert.match(outsideNote('photo'), /^The photo was taken outside San Francisco\./);
  for (const source of ['gps', 'photo']) {
    assert.match(outsideNote(source), /enter a San Francisco address\.$/);
  }
});

test('the capture screen checks every GPS and photo fix against the city', () => {
  const source = readFileSync(CAPTURE, 'utf8');
  const locate = source.slice(source.indexOf('async function locate('), source.indexOf('async function takePhoto('));
  assert.ok(locate.length > 0);
  assert.match(locate, /placeFix\(/);
  assert.doesNotMatch(locate, /kind: 'ready'/);
});

test('an outside location never counts as located', () => {
  const source = readFileSync(CAPTURE, 'utf8');
  const located = source.match(/const located = ([^;]*);/);
  assert.ok(located);
  assert.doesNotMatch(located[1], /outside/);
});

test('a chosen photo without a location is marked as placed by the phone', () => {
  const phone = fix(37.7614, -122.4313);
  assert.deepEqual(placeFix(phone, true), { kind: 'ready', fix: phone, phoneForPhoto: true });
  const exif = fix(37.7596, -122.4269, 'photo');
  assert.deepEqual(placeFix(exif, true), { kind: 'ready', fix: exif, phoneForPhoto: false });
  assert.equal(placeFix(phone, false).phoneForPhoto, false);
  const away = fix(39.2373, -123.15);
  assert.deepEqual(placeFix(away, true), { kind: 'outside', fix: away, phoneForPhoto: true });
});

test('the notes say when the phone stood in for the photo', () => {
  assert.equal(
    phoneForPhotoNote(),
    "This photo's location couldn't be read, so Fixline used your phone's. If you took the photo somewhere else, change the location.",
  );
  assert.match(outsideNote('gps', true), /^This photo's location couldn't be read, and your phone is outside San Francisco\./);
  assert.match(outsideNote('gps', true), /enter a San Francisco address\.$/);
  assert.match(outsideNote('photo', true), /^The photo was taken outside San Francisco\./);
  assert.equal(placedNote(placeFix(fix(37.7614, -122.4313))), null);
  assert.equal(placedNote(placeFix(fix(37.7614, -122.4313), true)), phoneForPhotoNote());
  assert.equal(placedNote(placeFix(fix(39.2373, -123.15), true)), outsideNote('gps', true));
  assert.equal(placedNote(placeFix(fix(39.2373, -123.15))), outsideNote('gps'));
});

test('the capture screen tells the user when a chosen photo had no location', () => {
  const source = readFileSync(CAPTURE, 'utf8');
  const locate = between(source, 'async function locate(', 'async function takePhoto(');
  assert.match(locate, /placeFix\(fix, asset !== null\)/);
  assert.match(locate, /const note = placedNote\(placed\);/);
  assert.match(locate, /note \?\? locationFoundText\(\)/);
  assert.equal(source.split('phoneForPhotoNote()').length - 1, 1);
  assert.match(
    source,
    /location\.kind === 'ready' && location\.phoneForPhoto && !editing \?\s*\(\s*<Text[^>]*>\s*\{phoneForPhotoNote\(\)\}/,
  );
  assert.match(source, /outsideNote\(location\.fix\.source, location\.phoneForPhoto\)/);
});

test('a typed or resolved address never carries the photo note', () => {
  const source = readFileSync(CAPTURE, 'utf8');
  const entry = between(source, 'onResolved={', 'onCancel={');
  assert.doesNotMatch(entry, /phoneForPhoto/);
});

test('the no-location note blames the photo only when a chosen photo was tried', () => {
  assert.equal(noLocationNote(true, true), "This photo's location couldn't be read, and location access is off.");
  assert.equal(
    noLocationNote(false, true),
    "This photo's location couldn't be read, and your phone couldn't find its location.",
  );
  assert.equal(noLocationNote(true, false), 'Location access is off.');
  assert.equal(noLocationNote(false, false), "Your phone couldn't find its location.");
  for (const denied of [true, false]) {
    for (const chosen of [true, false]) {
      assert.doesNotMatch(noLocationNote(denied, chosen), /GPS data/);
    }
  }
});

test('the capture screen says why there is no location without claiming the photo has none', () => {
  const source = readFileSync(CAPTURE, 'utf8');
  assert.doesNotMatch(source, /has no GPS data/);
  const locate = between(source, 'async function locate(', 'async function takePhoto(');
  assert.match(locate, /\{ kind: 'denied', chosenPhoto: asset !== null \}/);
  assert.match(locate, /\{ kind: 'failed', chosenPhoto: asset !== null \}/);
  assert.match(source, /noLocationNote\(location\.kind === 'denied', location\.chosenPhoto\)/);
  assert.match(between(source, 'async function takePhoto(', 'async function choosePhoto('), /locate\(null, true, photoAddedText\(\)\)/);
  assert.match(between(source, 'locationLinks={', 'onCancel={'), /locate\(null, true\)/);
  assert.match(between(source, 'async function choosePhoto(', 'function retake('), /locate\(result\.assets\[0\], true, photoAddedText\(\)\)/);
});

test('a location found for an older photo never replaces a newer one', () => {
  const source = readFileSync(CAPTURE, 'utf8');
  const file = ts.createSourceFile('index.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const text = (node) => node?.getText(file).replace(/\s+/g, ' ');
  const hasAwait = (node) => Boolean(find(node, ts.isAwaitExpression));
  const isApply = (node) => ts.isCallExpression(node) && ['setLocation', 'announce', 'tell', 'setFocusAfter', 'focusNext'].includes(node.expression.getText(file));
  const applies = (node) => Boolean(find(node, isApply));
  const GUARD = 'if (id !== locateRequest.current) { return; }';

  assert.ok(source.includes('const locateRequest = useRef(0);'), 'locateRequest ref');
  assert.equal(
    source.match(/locateRequest\.current\s*(?:[-+*]?=(?!=)|\+\+|--)|(?:\+\+|--)\s*locateRequest\.current/g)?.length,
    1,
    'locateRequest.current is written only by the ++ at the start of locate()',
  );
  const locate = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'locate');
  assert.ok(locate, 'no locate()');
  const body = locate.body.statements;
  assert.equal(text(body[0]), 'const id = ++locateRequest.current;', 'locate() takes its id first');
  const attempt = body.find(ts.isTryStatement);
  assert.ok(attempt?.catchClause && !attempt.finallyBlock, 'locate() is one try/catch');
  assert.ok(!body.filter((statement) => statement !== attempt).some(hasAwait), 'every await is inside the try');

  const steps = attempt.tryBlock.statements;
  const lastAwait = steps.findLastIndex(hasAwait);
  assert.ok(lastAwait >= 0, 'no await in the try');
  assert.ok(!steps.slice(0, lastAwait + 1).some(applies), 'nothing is applied before the last await');
  assert.equal(text(steps[lastAwait + 1]), GUARD, 'the stale check is the next statement after the last await');
  assert.ok(steps.slice(lastAwait + 2).some(applies), 'a result is applied after the check');
  assert.equal(text(attempt.catchClause.block.statements[0]), GUARD, 'the stale check is the first statement in catch');

  const deferred = [];
  const visit = (node, nested) => {
    if (isApply(node) && nested) {
      deferred.push(text(node));
    }
    ts.forEachChild(node, (child) => visit(child, nested || ts.isFunctionLike(child)));
  };
  visit(locate.body, false);
  assert.deepEqual(deferred, [], 'results are applied directly, never from a callback');
});

test('a photo button shows it is busy from the tap until its picker returns, and neither can be tapped meanwhile', () => {
  const source = readFileSync(CAPTURE, 'utf8');
  const file = ts.createSourceFile('index.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const findAll = (node, match, found = []) => {
    if (match(node)) {
      found.push(node);
    }
    ts.forEachChild(node, (child) => {
      findAll(child, match, found);
    });
    return found;
  };
  const text = (node) => node?.getText(file).replace(/\s+/g, ' ');
  const hasAwait = (node) => Boolean(find(node, ts.isAwaitExpression));

  assert.match(source, /const \[opening, setOpening\] = useState<'camera' \| 'library' \| null>\(null\);/, 'opening state');
  const writes = findAll(file, (node) => ts.isCallExpression(node) && node.expression.getText(file) === 'setOpening');
  assert.deepEqual(
    writes.map(text).sort(),
    ["setOpening('camera')", "setOpening('library')", 'setOpening(null)', 'setOpening(null)'],
    'only takePhoto and choosePhoto set opening',
  );

  for (const [name, kind, label, other] of [
    ['takePhoto', 'camera', 'Take photo', 'library'],
    ['choosePhoto', 'library', 'Choose photo', 'camera'],
  ]) {
    const handler = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === name);
    assert.ok(handler, `no ${name}()`);
    const body = handler.body.statements;
    const attempt = body.find(ts.isTryStatement);
    assert.ok(attempt?.finallyBlock, `${name}() ends in finally`);
    const shown = body.findIndex((statement) => text(statement) === `setOpening('${kind}');`);
    assert.ok(shown >= 0 && shown === body.indexOf(attempt) - 1, `${name}() shows it is busy right before its try`);
    assert.ok(!body.slice(0, shown).some(hasAwait), `${name}() shows it is busy before any await`);
    assert.ok(
      attempt.finallyBlock.statements.some((statement) => text(statement) === 'setOpening(null);'),
      `${name}() clears busy on every exit`,
    );

    const buttons = findAll(
      file,
      (node) =>
        (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) &&
        node.tagName.getText(file) === 'SecondaryButton' &&
        node.attributes.properties.some((prop) => prop.name?.getText(file) === 'onPress' && text(prop.initializer) === `{${name}}`),
    );
    assert.equal(buttons.length, 1, `one button runs ${name}`);
    const props = buttons[0].attributes.properties;
    assert.ok(!props.some(ts.isJsxSpreadAttribute), `the ${label} button takes no spread props`);
    const prop = (key) => text(props.find((item) => item.name?.getText(file) === key)?.initializer);
    assert.equal(prop('label'), `"${label}"`);
    assert.equal(prop('loading'), `{opening === '${kind}'}`, `${label} shows a spinner while its picker opens`);
    assert.equal(prop('disabled'), `{opening === '${other}'}`, `${label} can't be tapped while the other picker opens`);
  }
});

test('Retake shows it is busy while a picker it opened is opening', () => {
  const source = readFileSync(CAPTURE, 'utf8');
  const file = ts.createSourceFile('index.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const findAll = (node, match, found = []) => {
    if (match(node)) {
      found.push(node);
    }
    ts.forEachChild(node, (child) => {
      findAll(child, match, found);
    });
    return found;
  };
  const text = (node) => node?.getText(file).replace(/\s+/g, ' ');
  const buttons = findAll(
    file,
    (node) =>
      (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) &&
      node.tagName.getText(file) === 'SecondaryButton' &&
      node.attributes.properties.some((prop) => prop.name?.getText(file) === 'onPress' && text(prop.initializer) === '{retake}'),
  );
  assert.equal(buttons.length, 1, 'one button runs retake');
  const props = buttons[0].attributes.properties;
  assert.ok(!props.some(ts.isJsxSpreadAttribute), 'the Retake button takes no spread props');
  const prop = (key) => text(props.find((item) => item.name?.getText(file) === key)?.initializer);
  assert.equal(prop('label'), '"Retake"');
  assert.equal(prop('loading'), '{opening !== null}', 'Retake shows a spinner while either picker opens');
  assert.equal(prop('disabled'), undefined, 'Retake is blocked by loading, so its spinner is not dimmed');
});

test('the map card says a gps fix is the phone location at report time, never the photo', () => {
  const card = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'components', 'ClusterCard.tsx'), 'utf8');
  const start = card.indexOf('const SOURCE_WHY = {');
  assert.ok(start >= 0, 'SOURCE_WHY moved');
  const why = card.slice(start, card.indexOf('};', start));
  const gps = why.match(/\bgps: (["'])(.*?)\1,/);
  assert.ok(gps, 'SOURCE_WHY has no gps entry');
  assert.equal(gps[2], "Phone's location when the report was made");
  assert.doesNotMatch(gps[2], /photo/i, 'a gps fix comes from the phone, also for a chosen photo whose GPS could not be read');
});

const capture = () => readFileSync(CAPTURE, 'utf8').replace(/\s+/g, ' ');

test('choosing a report language moves screen reader focus to the new "Report in" summary', () => {
  const code = capture();
  assert.match(code, /onPress=\{\(\) => \{ userMoved\.current \+= 1; setLanguage\(option\.tag\); setLanguageOpen\(false\); focusNext\('language'\); \}\}/);
  assert.match(code, /<Text ref=\{languageSummary\} style=\{\[type\.body, styles\.grow\]\}> <Text style=\{styles\.muted\}>Report in <\/Text>/);
});

test('leaving the address entry moves screen reader focus to the location row, and Change focuses the address field', () => {
  const code = capture();
  const entry = code.slice(code.indexOf('<AddressEntry'), code.indexOf('/>', code.indexOf('onCancel=', code.indexOf('<AddressEntry'))));
  assert.match(entry, /\bautoFocus=\{editing\}/);
  assert.match(entry, /onResolved=\{\(resolved\) => \{ setLocation\(\{ kind: 'ready', fix: resolved \}\); setEditing\(false\); focusNext\('location'\); \}\}/);
  assert.match(entry, /onUseText=\{\(address\) => \{ setLocation\(\{ kind: 'address', address \}\); setEditing\(false\); focusNext\('location'\); \}\}/);
  assert.match(entry, /onCancel=\{ ?editing && located \? \(\) => \{ setEditing\(false\); focusNext\('location'\); \} : undefined ?\}/);
  assert.match(code, /<Icon name="pin" size=\{18\} \/> <Text ref=\{locationSummary\} style=\{\[type\.body, styles\.grow\]\}>/);
  const entryFile = readFileSync(join(dirname(CAPTURE), '..', '..', 'components', 'AddressEntry.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(entryFile, /autoFocus\?: boolean;/);
  assert.match(entryFile, /<TextInput [^>]*\bautoFocus=\{autoFocus\}/);
});

function realMoveFocus(onEvent) {
  const ui = readFileSync(join(dirname(CAPTURE), '..', '..', 'components', 'ui.tsx'), 'utf8');
  const file = ts.createSourceFile('ui.tsx', ui, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const declaration = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'moveFocus');
  assert.ok(declaration, 'no moveFocus in ui.tsx');
  const js = ts.transpile(declaration.getText(file).replace(/^export /, ''), { target: ts.ScriptTarget.ES2022 });
  return new Function('AccessibilityInfo', `${js}\nreturn moveFocus;`)({ sendAccessibilityEvent: onEvent });
}

function focusEffectHarness() {
  const source = readFileSync(CAPTURE, 'utf8');
  const file = ts.createSourceFile('index.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const call = find(
    file,
    (node) => ts.isCallExpression(node) && node.expression.getText(file) === 'useEffect' && node.arguments[1]?.getText(file) === '[focusAfter]',
  );
  assert.ok(call, 'no focusAfter effect');
  const js = ts.transpile(`const effect = ${call.arguments[0].getText(file)};`, { target: ts.ScriptTarget.ES2022 });

  const clock = () => {
    let now = 0;
    let timers = [];
    let next = 1;
    return {
      now: () => now,
      setTimeout: (fn, ms) => { const id = next++; timers.push({ id, at: now + ms, fn }); return id; },
      clearTimeout: (id) => { timers = timers.filter((timer) => timer.id !== id); },
      advance(ms) {
        const until = now + ms;
        for (;;) {
          const due = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
          if (!due) { break; }
          timers = timers.filter((timer) => timer !== due);
          now = due.at;
          due.fn();
        }
        now = until;
      },
    };
  };
  const run = (focusAfter, unsaid, shared = clock(), log = [], focusTimer = { current: undefined }) => {
    const refs = { language: { current: 'L' }, location: { current: 'P' }, locating: { current: 'F' }, warning: { current: 'W' } };
    const effect = new Function(
      'focusAfter', 'languageSummary', 'locationSummary', 'locatingSummary', 'warningHead', 'unsaid',
      'setTimeout', 'clearTimeout', 'moveFocus', 'announce', 'setFocusAfter',
      'FOCUS_DELAY_MS', 'SPEECH_AFTER_FOCUS_MS', 'focusTimer', `${js}; return effect;`,
    )(
      focusAfter, refs.language, refs.location, refs.locating, refs.warning, unsaid,
      shared.setTimeout, shared.clearTimeout,
      realMoveFocus((target) => log.push(['focus', shared.now(), `node:${target}`])),
      (text) => log.push(['say', shared.now(), text]),
      (update) => log.push(['clear', shared.now(), update(focusAfter), update({ target: 'location' }).target]),
      250, 500, focusTimer,
    );
    const cleanup = effect();
    return { log, advance: (ms) => shared.advance(ms), cleanup, unsaid };
  };
  return { clock, run };
}

test('the focus move waits for the new view, speaks what is queued only after the focus call, is cleared unless a newer move replaced it, and its timers stop on unmount', () => {
  const code = capture();
  assert.match(code, /type FocusTarget = 'language' \| 'location' \| 'locating' \| 'warning';/);
  assert.match(code, /const \[focusAfter, setFocusAfter\] = useState<\{ target: FocusTarget; move: number \} \| null>\(null\);/);
  assert.match(code, /const unsaid = useRef<\{ text: string; move: number \}\[\]>\(\[\]\);/);
  assert.match(code, /function focusNext\(target: FocusTarget\) \{ clearTimeout\(focusTimer\.current\); moves\.current \+= 1; setFocusAfter\(\{ target, move: moves\.current \}\); return moves\.current; \}/);
  assert.match(code, /const focusTimer = useRef<ReturnType<typeof setTimeout> \| undefined>\(undefined\);/);
  assert.match(code, /import \{[^}]*\bFOCUS_DELAY_MS\b[^}]*\bmoveFocus\b[^}]*\} from '\.\.\/\.\.\/components\/ui';/);
  assert.doesNotMatch(code, /const FOCUS_DELAY_MS =/);
  assert.equal(code.match(/\bmoveFocus\b/g)?.length, 2, 'moveFocus is the shared helper only: its import and its one call');
  assert.match(code, /const SPEECH_AFTER_FOCUS_MS = 500;/);

  const { clock, run } = focusEffectHarness();

  const queued = (move, ...texts) => ({ current: texts.map((text) => ({ text, move })) });
  const spoken = run({ target: 'warning', move: 1 }, queued(1, 'Location access is off. Type the street address instead.'));
  spoken.advance(249);
  assert.deepEqual(spoken.log, [], 'nothing before the view has had time to mount');
  spoken.advance(1);
  assert.deepEqual(spoken.log, [['focus', 250, 'node:W']]);
  spoken.advance(499);
  assert.equal(spoken.log.length, 1, 'the speech waits after the focus call');
  spoken.advance(1);
  assert.deepEqual(spoken.log.slice(1), [['say', 750, 'Location access is off. Type the street address instead.'], ['clear', 750, null, 'location']]);
  assert.deepEqual(spoken.unsaid.current, [], 'what is said leaves the queue');

  const quiet = run({ target: 'location', move: 1 }, queued(1));
  quiet.advance(250);
  assert.deepEqual(quiet.log, [['focus', 250, 'node:P'], ['clear', 250, null, 'location']], 'a move with nothing to say is cleared at once');

  const left = run({ target: 'warning', move: 1 }, queued(1, 'Photo added.'));
  left.advance(250);
  left.cleanup();
  left.advance(1000);
  assert.deepEqual(left.log, [['focus', 250, 'node:W']], 'a newer move or leaving between the focus and the speech stops this timer');
  assert.deepEqual(left.unsaid.current, [{ text: 'Photo added.', move: 1 }], 'but keeps the speech for the newer move');
  const carried = run({ target: 'location', move: 2 }, left.unsaid);
  carried.advance(750);
  assert.deepEqual(
    carried.log.filter(([kind]) => kind === 'say').map(([, , text]) => text),
    ['Photo added.'],
    'the newer move says what the replaced move had queued',
  );

  const shared = clock();
  const log = [];
  const queue = queued(1, 'Photo added.');
  run({ target: 'locating', move: 1 }, queue, shared, log);
  run({ target: 'location', move: 2 }, queue, shared, log);
  shared.advance(2000);
  assert.equal(log.filter(([kind]) => kind === 'say').length, 1, 'two moves racing over one queue say it once');

  const race = clock();
  const heard = [];
  const lines = queued(1, 'Photo added.');
  run({ target: 'locating', move: 1 }, lines, race, heard);
  race.advance(260);
  lines.current = [...lines.current, { text: 'Your phone is outside San Francisco.', move: 2 }];
  race.advance(490);
  assert.deepEqual(
    heard.filter(([kind]) => kind === 'say').map(([, , text]) => text),
    ['Photo added.'],
    'the older move\'s timer, firing before React has cleaned it up, says only what was queued for it, never the newer warning (#118 follow-up)',
  );
  assert.deepEqual(lines.current, [{ text: 'Your phone is outside San Francisco.', move: 2 }]);
  run({ target: 'warning', move: 2 }, lines, race, heard);
  race.advance(1000);
  assert.deepEqual(
    heard.map(([kind, at, value]) => `${kind} ${at} ${value}`).filter((line) => !line.startsWith('clear')),
    ['focus 250 node:F', 'say 750 Photo added.', 'focus 1000 node:W', 'say 1500 Your phone is outside San Francisco.'],
    'the warning is said only after focus reaches its heading',
  );

  const early = run({ target: 'language' }, { current: [] });
  early.advance(100);
  early.cleanup();
  early.advance(1000);
  assert.deepEqual(early.log, [], 'leaving before the focus stops it');

  assert.equal(run(null, { current: [] }).cleanup, undefined, 'no move, no timer');
});

test('a new focus move stops the older move\'s timers at once, so the older target never takes focus or speaks between the new move and the render that replaces it (F-A3)', () => {
  const { clock, run } = focusEffectHarness();
  const source = readFileSync(CAPTURE, 'utf8');
  const file = ts.createSourceFile('index.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const declaration = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'focusNext');
  assert.ok(declaration, 'no focusNext()');
  const js = ts.transpile(declaration.getText(file), { target: ts.ScriptTarget.ES2022 });
  const screen = (shared) => {
    const focusTimer = { current: undefined };
    const asked = [];
    const focusNext = new Function('clearTimeout', 'focusTimer', 'moves', 'setFocusAfter', `${js}; return focusNext;`)(
      shared.clearTimeout,
      focusTimer,
      { current: 0 },
      (next) => asked.push(next),
    );
    return { focusTimer, focusNext, asked };
  };
  const lines = (log) => log.filter(([kind]) => kind !== 'clear').map(([kind, at, value]) => `${kind} ${at} ${value}`);

  const early = clock();
  const log = [];
  const app = screen(early);
  const queue = { current: [{ text: 'Photo added.', move: 1 }] };
  assert.equal(app.focusNext('locating'), 1);
  const first = run(app.asked[0], queue, early, log, app.focusTimer);
  early.advance(100);
  assert.equal(app.focusNext('location'), 2);
  early.advance(300);
  assert.deepEqual(log, [], 'the older move neither focuses nor speaks once a newer move is asked for, even before React commits it');
  first.cleanup();
  run(app.asked[1], queue, early, log, app.focusTimer);
  early.advance(1000);
  assert.deepEqual(lines(log), ['focus 650 node:P', 'say 1150 Photo added.'], 'the newer move focuses its own target and says what the older one had queued');

  const late = clock();
  const heard = [];
  const again = screen(late);
  const said = { current: [{ text: 'Photo added.', move: 1 }] };
  again.focusNext('locating');
  const older = run(again.asked[0], said, late, heard, again.focusTimer);
  late.advance(300);
  const move = again.focusNext('warning');
  said.current = [...said.current, { text: 'Location access is off. Type the street address instead.', move }];
  late.advance(500);
  assert.deepEqual(lines(heard), ['focus 250 node:F'], 'a newer move between the focus call and the speech holds the speech for the newer move');
  older.cleanup();
  run(again.asked[1], said, late, heard, again.focusTimer);
  late.advance(1000);
  assert.deepEqual(lines(heard), [
    'focus 250 node:F',
    'focus 1050 node:W',
    'say 1550 Photo added.',
    'say 1550 Location access is off. Type the street address instead.',
  ]);
  assert.deepEqual(said.current, []);
});

test('"Use my location instead" moves focus to "Finding the location…", then to the result, and speaks after the focus lands', () => {
  const code = capture();
  const entry = code.slice(code.indexOf('<AddressEntry'), code.indexOf('/>', code.indexOf('onCancel=', code.indexOf('<AddressEntry'))));
  assert.match(entry, /\{ label: 'Use my location instead', onPress: \(\) => locate\(null, true\) \}/);
  assert.match(code, /<ActivityIndicator size="small" color=\{colors\.muted\} \/> <Text ref=\{locatingSummary\} style=\{\[type\.bodyMuted, styles\.grow\]\}>Finding the location…<\/Text>/);
  assert.match(code, /<View ref=\{warningHead\} style=\{styles\.kicker\} accessible accessibilityRole="header">/);
  const locate = code.slice(code.indexOf('async function locate('), code.indexOf('async function takePhoto('));
  assert.match(locate, /^async function locate\(asset: ImagePicker\.ImagePickerAsset \| null, takeFocus = false, said\?: string\) \{/);
  assert.match(locate, /const moved = userMoved\.current; const follows = \(\) => takeFocus && userMoved\.current === moved;/);
  assert.match(locate, /setLocation\(\{ kind: 'locating' \}\); if \(takeFocus\) \{ const move = focusNext\('locating'\); unsaid\.current = said \? \[\{ text: said, move \}\] : \[\]; \}/);
  assert.match(locate, /setLocation\(\{ kind: 'denied', chosenPhoto: asset !== null \}\); tell\(follows\(\), locationFailedText\(true\), 'warning', true\); return;/);
  assert.match(
    locate,
    /const note = placedNote\(placed\); if \(placed\.kind === 'ready'\) \{ tell\(follows\(\), note \?\? locationFoundText\(\), 'location', note !== null\); \} else \{ tell\(follows\(\), note \?\? locationFoundText\(\), 'warning', true\); \}/,
  );
  assert.match(locate, /setLocation\(\{ kind: 'failed', chosenPhoto: asset !== null \}\); tell\(follows\(\), locationFailedText\(false\), 'warning', true\);/);
  assert.doesNotMatch(locate, /\bannounce\(/);
});

function tellHarness(queued = []) {
  const source = readFileSync(CAPTURE, 'utf8');
  const file = ts.createSourceFile('index.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const declaration = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'tell');
  assert.ok(declaration, 'no tell()');
  const js = ts.transpile(declaration.getText(file), { target: ts.ScriptTarget.ES2022 });
  const calls = [];
  let move = 1;
  const unsaid = { current: queued.map((text) => ({ text, move: 1 })) };
  const tell = new Function('focusNext', 'announce', 'unsaid', `${js}; return tell;`)(
    (target) => {
      calls.push(['focus', { target }]);
      move += 1;
      return move;
    },
    (text) => calls.push(['say', text]),
    unsaid,
  );
  return { tell, calls, unsaid, texts: () => unsaid.current.map((line) => line.text), moves: () => unsaid.current.map((line) => line.move) };
}

test('after "Use my location instead", a warning is spoken in full after the focus move, since TalkBack can put focus back on the link', () => {
  const run = tellHarness();
  run.tell(true, 'Location access is off. Type the street address instead.', 'warning', true);
  assert.deepStrictEqual(run.calls, [['focus', { target: 'warning' }]]);
  assert.deepStrictEqual(run.texts(), ['Location access is off. Type the street address instead.'], 'queued for after the focus lands');
  const found = tellHarness();
  found.tell(true, 'Location found.', 'location', false);
  assert.deepStrictEqual([found.calls, found.texts()], [[['focus', { target: 'location' }]], []], 'a plain fix is read by the focus alone');
  const quiet = tellHarness(['Photo added.']);
  quiet.tell(false, 'Location access is off. Type the street address instead.', 'warning', true);
  assert.deepStrictEqual(
    [quiet.calls, quiet.texts()],
    [[['say', 'Photo added.'], ['say', 'Location access is off. Type the street address instead.']], []],
    'without a focus move, anything still queued is said first, then the news, and nothing is left to say twice',
  );
});

test('the note says its limit in its hint and announces when the limit is reached', () => {
  const code = capture();
  const input = code.slice(code.indexOf('<TextInput style={[styles.note'), code.indexOf('/>', code.indexOf('<TextInput style={[styles.note')));
  assert.match(input, /onChangeText=\{changeNote\}/);
  assert.match(input, /accessibilityHint=\{`Up to \$\{NOTE_LIMIT\} characters\.`\}/);
  assert.match(
    code,
    /function changeNote\(text: string\) \{ if \(text\.length >= NOTE_LIMIT && note\.length < NOTE_LIMIT\) \{ announce\(noteLimitText\(NOTE_LIMIT\)\); \} if \(text\.length < NOTE_LIMIT\) \{ clearTimeout\(noteFullTimer\.current\); \} noteLength\.current = text\.length; setNote\(text\); \}/,
  );
});

test('a refused key is any key but Backspace at the limit with nothing selected', () => {
  const caret = { start: 500, end: 500 };
  assert.equal(LIMIT_SETTLE_MS, 1500);
  assert.equal(keyRefused('a', 500, 500, caret), true);
  assert.equal(keyRefused('Enter', 500, 500, caret), true, 'a new line is refused too');
  assert.equal(keyRefused(' ', 500, 500, { start: 0, end: 0 }), true, 'the rule ignores where the caret is');
  assert.equal(keyRefused('Backspace', 500, 500, caret), false);
  assert.equal(keyRefused('a', 499, 500, caret), false, 'below the limit the key goes in');
  assert.equal(keyRefused('a', 500, 500, { start: 10, end: 20 }), false, 'typing over a selection replaces it');
  assert.equal(keyRefused('a', 500, 500, { start: 20, end: 10 }), false, 'a selection made backwards too');
});

test('refused keys are said once the typing stops, 1.5 s after the last one, so the echo of a next key cannot cut the line off; a pause says it again', () => {
  const text = readFileSync(CAPTURE, 'utf8');
  const file = ts.createSourceFile('index.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, name) =>
    ts.isFunctionDeclaration(node) && node.name?.text === name ? node : ts.forEachChild(node, (child) => find(child, name));
  const js = ['changeNote', 'keyOnNote']
    .map((name) => {
      const node = find(file, name);
      assert.ok(node, `no ${name} in index.tsx`);
      return ts.transpile(node.getText(file), { target: ts.ScriptTarget.ES2022 });
    })
    .join('\n');
  let now = 50_000;
  let timers = [];
  let nextId = 1;
  const setTimer = (fn, ms) => {
    const id = nextId++;
    timers.push({ id, at: now + ms, fn });
    return id;
  };
  const clearTimer = (id) => {
    timers = timers.filter((timer) => timer.id !== id);
  };
  const advance = (ms) => {
    const until = now + ms;
    for (;;) {
      const due = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers = timers.filter((timer) => timer !== due);
      now = due.at;
      due.fn();
    }
    now = until;
  };
  let note = '';
  const said = [];
  const noteLength = { current: 0 };
  const noteSelection = { current: { start: 0, end: 0 } };
  const noteFullTimer = { current: undefined };
  const render = () =>
    new Function(
      'NOTE_LIMIT', 'note', 'setNote', 'announce', 'noteLimitText', 'noteFullText', 'keyRefused', 'LIMIT_SETTLE_MS',
      'noteLength', 'noteSelection', 'noteFullTimer', 'setTimeout', 'clearTimeout',
      `${js}; return { changeNote, keyOnNote };`,
    )(
      500, note, (value) => { note = value; }, (line) => said.push([now, line]), noteLimitText, noteFullText, keyRefused, LIMIT_SETTLE_MS,
      noteLength, noteSelection, noteFullTimer, setTimer, clearTimer,
    );
  const LIMIT = 'Note is at the 500 character limit.';
  const FULL = 'Note is full at 500 characters. Delete some text to type more.';

  render().changeNote('a'.repeat(499));
  advance(100);
  render().changeNote('a'.repeat(500));
  assert.deepEqual(said, [[50_100, LIMIT]], 'reaching the limit is said at once');
  noteSelection.current = { start: 500, end: 500 };
  advance(50);
  render().keyOnNote('b');
  advance(1_000);
  render().keyOnNote('c');
  advance(1_200);
  render().keyOnNote('d');
  advance(1_499);
  assert.deepEqual(said, [[50_100, LIMIT]], 'nothing while keys keep coming, a second or more apart, as touch typing with a screen reader does');
  advance(1);
  assert.deepEqual(said, [[50_100, LIMIT], [53_850, FULL]], 'said once, 1.5 s after the last refused key');

  advance(500);
  render().keyOnNote('e');
  advance(1_500);
  assert.deepEqual(said.at(-1), [55_850, FULL], 'a key after the line, which may have cut it off, gets the line again after its own pause');

  render().keyOnNote('x');
  render().changeNote('b'.repeat(500));
  advance(1_500);
  assert.deepEqual(said.at(-1), [57_350, FULL], 'a change that keeps the note at 500, like typing over a selection, keeps the pending line, since the note is still full');

  render().keyOnNote('f');
  advance(1_000);
  noteSelection.current = { start: 499, end: 499 };
  render().changeNote('a'.repeat(499));
  advance(5_000);
  assert.equal(said.length, 4, 'deleting text before the line is due drops it, since the note is no longer full');

  render().keyOnNote('Backspace');
  noteSelection.current = { start: 0, end: 10 };
  render().keyOnNote('g');
  noteSelection.current = { start: 499, end: 499 };
  render().keyOnNote('h');
  assert.equal(timers.length, 0, 'Backspace, typing over a selection and a key under the limit start nothing');
  assert.equal(note.length, 499);
});

test('the note field says a refused key and keeps the native limit, so the field refuses a key instead of trimming the end of the text', () => {
  const code = capture();
  const start = code.indexOf('<TextInput style={[styles.note');
  const input = code.slice(start, code.indexOf('/>', start));
  assert.match(input, /maxLength=\{NOTE_LIMIT\}/);
  assert.match(input, /onKeyPress=\{\(event\) => keyOnNote\(event\.nativeEvent\.key\)\}/);
  assert.match(input, /onSelectionChange=\{\(event\) => \{ noteSelection\.current = event\.nativeEvent\.selection; \}\}/);
  assert.match(
    code,
    /function keyOnNote\(key: string\) \{ if \(!keyRefused\(key, noteLength\.current, NOTE_LIMIT, noteSelection\.current\)\) \{ return; \} clearTimeout\(noteFullTimer\.current\); noteFullTimer\.current = setTimeout\(\(\) => announce\(noteFullText\(NOTE_LIMIT\)\), LIMIT_SETTLE_MS\); \}/,
  );
  assert.match(code, /const noteFullTimer = useRef<ReturnType<typeof setTimeout> \| undefined>\(undefined\);/);
  assert.match(code, /useEffect\(\(\) => \(\) => clearTimeout\(noteFullTimer\.current\), \[\]\);/, 'a pending refusal line is dropped when the Report tab goes away');
  assert.match(code, /const noteLength = useRef\(0\);/);
  assert.match(code, /const noteSelection = useRef<TextSelection>\(\{ start: 0, end: 0 \}\);/);
  assert.doesNotMatch(code, /noteFullSaidAt/);
});

test('a phone fix is labelled as the phone location, not GPS', () => {
  assert.match(capture(), /const SOURCE_TAG = \{ photo: 'EXIF', gps: 'Phone', typed: 'Address' \};/);
  const result = readFileSync(join(dirname(CAPTURE), '..', 'result.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(result, /gps: 'Phone location',/);
  assert.doesNotMatch(result, /Phone GPS/);
});

test('the language chips widen at a font scale of 1.3 on Android too, where it arrives as a float just under 1.3', () => {
  const code = capture();
  const scale = code.match(/const scale = [^;]*;/)?.[0];
  const width = code.match(/const chipWidth = [^;]*;/)?.[0];
  assert.ok(scale && width, 'no scale or chipWidth');
  const styles = { languageChipFull: 'full', languageChipWide: 'wide' };
  const chip = (fontScale) => new Function('fontScale', 'styles', `${scale} ${width} return chipWidth;`)(fontScale, styles);
  assert.equal(chip(1), null);
  assert.equal(chip(Math.fround(1.15)), null);
  assert.equal(chip(Math.fround(1.3)), 'wide');
  assert.equal(chip(Math.fround(1.5)), 'wide');
  assert.equal(chip(Math.fround(1.75)), 'full');
  assert.equal(chip(Math.fround(2)), 'full');
});

test('the date sent to the city is the San Francisco date, not the UTC one, across midnight and both clock changes', () => {
  const cases = [
    ['2026-12-10T02:30:00Z', '2026-12-09'],
    ['2026-12-10T07:59:00Z', '2026-12-09'],
    ['2026-12-10T08:00:00Z', '2026-12-10'],
    ['2026-07-05T06:59:00Z', '2026-07-04'],
    ['2026-07-05T07:00:00Z', '2026-07-05'],
    ['2026-03-08T07:59:00Z', '2026-03-07'],
    ['2026-03-08T08:00:00Z', '2026-03-08'],
    ['2026-03-08T10:30:00Z', '2026-03-08'],
    ['2026-11-01T06:59:00Z', '2026-10-31'],
    ['2026-11-01T07:00:00Z', '2026-11-01'],
    ['2026-11-02T07:59:00Z', '2026-11-01'],
    ['2026-11-02T08:00:00Z', '2026-11-02'],
    ['2027-01-01T07:59:00Z', '2026-12-31'],
  ];
  for (const [instant, date] of cases) {
    assert.equal(sanFranciscoDate(new Date(instant)), date, instant);
  }
});

test('the San Francisco date does not depend on the time zone the phone is set to', () => {
  const place = new URL('../src/place.ts', import.meta.url).href;
  const script = `import { sanFranciscoDate } from ${JSON.stringify(place)}; for (const at of ['2026-12-10T02:30:00Z', '2026-03-08T07:59:00Z']) console.log(sanFranciscoDate(new Date(at)));`;
  for (const zone of ['UTC', 'Asia/Tokyo', 'Pacific/Kiritimati', 'America/New_York']) {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { TZ: zone } });
    assert.deepEqual(String(out).trim().split('\n'), ['2026-12-09', '2026-03-07'], zone);
  }
});

test('without usable time zone support the date falls back to the phone date, never the UTC one, and reads the formatted date when only its parts are missing', () => {
  const place = new URL('../src/place.ts', import.meta.url).href;
  const dateIn = (zone, stub) => {
    const script = `import { sanFranciscoDate } from ${JSON.stringify(place)}; Intl.DateTimeFormat = ${stub}; console.log(sanFranciscoDate(new Date('2026-12-10T02:30:00Z')));`;
    return String(execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { TZ: zone } })).trim();
  };
  const phone = [
    ['the formatter throws', "function () { throw new RangeError('no time zones'); }"],
    ['the formatter has no parts and an unreadable date', "function () { return { formatToParts: () => [{ type: 'literal', value: '' }], format: () => '' }; }"],
    ['the formatter has neither method', 'function () { return {}; }'],
    ['the formatted date is in another order', "function () { return { formatToParts: () => [], format: () => '2026/12/09', resolvedOptions: () => ({ locale: 'en-US' }) }; }"],
    ['the engine ignored en-US and wrote the day first', "function () { return { formatToParts: () => [], format: () => '09/12/2026', resolvedOptions: () => ({ locale: 'en-GB' }) }; }"],
    ['the engine does not say its locale', "function () { return { formatToParts: () => [], format: () => '12/09/2026' }; }"],
  ];
  for (const [why, stub] of phone) {
    assert.equal(dateIn('America/New_York', stub), '2026-12-09', `${why}: the phone date in New York, not the UTC 2026-12-10`);
    assert.equal(dateIn('Asia/Tokyo', stub), '2026-12-10', `${why}: the phone date in Tokyo`);
  }
  const formatted = [
    ['the parts are a single literal', "function () { return { formatToParts: () => [{ type: 'literal', value: '12/09/2026' }], format: () => '12/09/2026', resolvedOptions: () => ({ locale: 'en-US' }) }; }"],
    ['there is no formatToParts', "function () { return { format: () => '12/09/2026', resolvedOptions: () => ({ locale: 'en-US' }) }; }"],
    ['formatToParts throws', "function () { return { formatToParts: () => { throw new TypeError('stub'); }, format: () => '12/09/2026', resolvedOptions: () => ({ locale: 'en-US' }) }; }"],
    ['the formatted date carries direction marks', "function () { return { formatToParts: () => [], format: () => '\\u200e12/09/2026\\u200e', resolvedOptions: () => ({ locale: 'en-US' }) }; }"],
    ['the locale is plain en', "function () { return { formatToParts: () => [], format: () => '12/09/2026', resolvedOptions: () => ({ locale: 'en' }) }; }"],
  ];
  for (const [why, stub] of formatted) {
    assert.equal(dateIn('Asia/Tokyo', stub), '2026-12-09', `${why}: the San Francisco date read from format(), not the phone date`);
  }
});

test('"Also seen on" in the report uses the San Francisco date', () => {
  const result = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app', 'result.tsx'), 'utf8');
  assert.match(result, /extras\.push\(`Also seen on \$\{sanFranciscoDate\(\)\}\. Same problem as open case \$\{nearest\.service_request_id\}\.`\);/);
  assert.doesNotMatch(result, /toISOString\(\)/, 'a UTC date runs a day ahead every evening in San Francisco');
  assert.match(result, /import \{[^}]*\bsanFranciscoDate\b[^}]*\} from '\.\.\/place';/);
});

test('after the camera or the library returns a photo, focus moves to "Finding the location…" and then to the result, and "Photo added." is spoken after the focus, never dropped (a11y 3)', () => {
  const source = readFileSync(CAPTURE, 'utf8');
  for (const [from, to, asset] of [
    ['async function takePhoto(', 'async function choosePhoto(', 'null'],
    ['async function choosePhoto(', 'function retake(', 'result\\.assets\\[0\\]'],
  ]) {
    const picker = between(source, from, to).replace(/\s+/g, ' ');
    assert.match(picker, new RegExp(`if \\(!result\\.canceled\\) \\{ setPhoto\\(result\\.assets\\[0\\]\\); locate\\(${asset}, true, photoAddedText\\(\\)\\); \\}`), from);
    assert.doesNotMatch(picker, /announce\(/, `${from} speaks only after the focus move`);
  }
  assert.equal(photoAddedText(), 'Photo added.');
  const newer = tellHarness(['Photo added.']);
  newer.tell(true, locationFoundText(), 'location', false);
  assert.deepStrictEqual(newer.texts(), ['Photo added.'], 'a fix found before "Photo added." was said keeps it queued for the location line');
  const outside = tellHarness(['Photo added.']);
  outside.tell(true, outsideNote('gps'), 'warning', true);
  assert.deepStrictEqual(outside.texts(), ['Photo added.', outsideNote('gps')], 'and says it before the warning');
  assert.deepStrictEqual(outside.moves(), [1, 2], 'the warning belongs to the newer move, so only that move says it');
});

test('a photo whose location could not be read still says so after the focus move, so the report is not filed at the wrong place unnoticed (review)', () => {
  const noted = tellHarness(['Photo added.']);
  noted.tell(true, phoneForPhotoNote(), 'location', true);
  assert.deepStrictEqual(noted.calls, [['focus', { target: 'location' }]]);
  assert.deepStrictEqual(noted.texts(), ['Photo added.', phoneForPhotoNote()]);
  const locate = between(readFileSync(CAPTURE, 'utf8'), 'async function locate(', 'async function takePhoto(').replace(/\s+/g, ' ');
  assert.match(locate, /tell\(follows\(\), note \?\? locationFoundText\(\), 'location', note !== null\)/);
});

test('once the user has moved on to the note or the language, a late location is spoken instead of taking focus (review)', () => {
  const code = capture();
  assert.match(code, /const userMoved = useRef\(0\);/);
  assert.match(code, /onFocus=\{\(\) => \{ userMoved\.current \+= 1; setNoteFocused\(true\); \}\}/);
  assert.match(code, /onPress=\{\(\) => \{ userMoved\.current \+= 1; setLanguageOpen\(\(open\) => !open\); \}\}/);
  assert.match(code, /onPress=\{\(\) => \{ userMoved\.current \+= 1; setLanguage\(option\.tag\);/);
  const locate = code.slice(code.indexOf('async function locate('), code.indexOf('async function takePhoto('));
  assert.match(locate, /const moved = userMoved\.current; const follows = \(\) => takeFocus && userMoved\.current === moved;/);
  assert.equal((locate.match(/tell\(follows\(\),/g) ?? []).length, 4, 'every outcome checks whether the user moved on');
  const follows = new Function('takeFocus', 'userMoved', 'moved', 'return () => takeFocus && userMoved.current === moved;');
  const counter = { current: 3 };
  const check = follows(true, counter, 3);
  assert.equal(check(), true);
  counter.current += 1;
  assert.equal(check(), false, 'a move by the user after the photo stops the focus jump');
  assert.equal(follows(false, { current: 0 }, 0)(), false);
});

test('the location warning takes focus on its kicker heading and speaks its note, so the note is never read and then spoken again (gate 7)', () => {
  const source = readFileSync(CAPTURE, 'utf8');
  const code = source.replace(/\s+/g, ' ');
  assert.match(code, /warning: warningHead,/);
  assert.match(code, /const warningHead = useRef<ComponentRef<typeof View>>\(null\);/);
  const kicker = code.match(/<View ref=\{warningHead\} style=\{styles\.kicker\} accessible accessibilityRole="header"> <Icon name="pin" size=\{16\} color=\{colors\.accentText\} \/> <Label color=\{colors\.accentText\}>\{location\.kind === 'outside' \? '([^']+)' : '([^']+)'\}<\/Label> <\/View> <Text style=\{type\.note\}>/);
  assert.ok(kicker, 'the warning kicker is the focus target and the note has no ref');
  assert.doesNotMatch(code, /warningSummary/);
  const [, outsideHead, noneHead] = kicker;
  const sentences = (text) => text.split(/(?<=\.)\s+/).map((part) => part.trim().replace(/\.$/, '').toLowerCase());
  const cases = [
    [outsideHead, outsideNote('gps')],
    [outsideHead, outsideNote('photo')],
    [outsideHead, outsideNote('gps', true)],
    [noneHead, locationFailedText(true)],
    [noneHead, locationFailedText(false)],
  ];
  for (const [focused, spoken] of cases) {
    const heard = sentences(focused);
    for (const sentence of sentences(spoken)) {
      assert.ok(!heard.includes(sentence), `focus reads "${focused}", so "${sentence}" is said once, by the speech`);
    }
    assert.ok(spoken.length > focused.length, 'the speech still carries the reason, in case TalkBack restores focus to the link');
  }
});

test('every function and constant that location.ts exports is used by the app, so no dead code ships (STATUS Next 12)', () => {
  const src = join(dirname(CAPTURE), '..', '..');
  const location = readFileSync(join(src, 'location.ts'), 'utf8');
  const others = readdirSync(src, { recursive: true })
    .filter((path) => /\.tsx?$/.test(path) && path !== 'location.ts')
    .map((path) => readFileSync(join(src, path), 'utf8'))
    .join('\n');
  const names = [...location.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map((match) => match[1]);
  assert.ok(names.length > 0);
  const unused = names.filter((name) => {
    const word = new RegExp(`\\b${name}\\b`, 'g');
    return (location.match(word) ?? []).length < 2 && !word.test(others);
  });
  assert.deepEqual(unused, []);
});
