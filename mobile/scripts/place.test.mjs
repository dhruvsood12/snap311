import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { locationFailedText, locationFoundText, noteFullText, noteLimitText, photoAddedText } from '../src/a11yText.ts';
import { OUTSIDE_LABEL, inCalifornia, inSanFrancisco, noLocationNote, outsideNote, pacificDate, phoneForPhotoNote, placedNote, placeFix, sanFranciscoDate } from '../src/place.ts';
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
  assert.match(outsideNote('gps'), /^Your phone is outside the cities Fixline covers\./);
  assert.match(outsideNote('photo'), /^The photo was taken outside the cities Fixline covers\./);
  for (const source of ['gps', 'photo']) {
    assert.match(outsideNote(source), /enter an address in one of them\.$/);
  }
});

test('outside every city, the notes, the label and the blocked reason name the enabled cities from the one list (design copy d)', async () => {
  const { OUTSIDE_LABEL, cityList } = await import('../src/place.ts');
  const { identifyBlockedReason } = await appModule('blockedReason.ts');
  const then = ' Fixline works in San Francisco, Los Angeles and San Diego, so enter an address in one of them.';
  assert.equal(outsideNote('photo'), `The photo was taken outside the cities Fixline covers.${then}`);
  assert.equal(outsideNote('gps', true), `This photo's location couldn't be read, and your phone is outside the cities Fixline covers.${then}`);
  assert.equal(outsideNote('gps'), `Your phone is outside the cities Fixline covers.${then}`);
  assert.equal(OUTSIDE_LABEL, "Outside Fixline's cities");
  assert.equal(cityList('and'), 'San Francisco, Los Angeles and San Diego');
  assert.equal(cityList('or'), 'San Francisco, Los Angeles or San Diego');
  assert.equal(identifyBlockedReason({ hasPhoto: true, editing: false, locationKind: 'outside' }), 'Needs a location in San Francisco, Los Angeles or San Diego. Enter an address above.');
  const place = readFileSync(join(SRC, 'place.ts'), 'utf8');
  assert.match(place, /\$\{cityList\('and'\)\}/, 'the note builds its list from PLACE_CITIES');
  assert.match(readFileSync(join(SRC, 'blockedReason.ts'), 'utf8'), /\$\{cityList\('or'\)\}/, 'the blocked reason builds its list from PLACE_CITIES');
  assert.match(readFileSync(CAPTURE, 'utf8'), /\{location\.kind === 'outside' \? OUTSIDE_LABEL : 'No location yet'\}/, 'the warning label reads the shared constant');
  assert.doesNotMatch(readFileSync(CAPTURE, 'utf8'), /Outside San Francisco/);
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
  assert.match(outsideNote('gps', true), /^This photo's location couldn't be read, and your phone is outside the cities Fixline covers\./);
  assert.match(outsideNote('gps', true), /enter an address in one of them\.$/);
  assert.match(outsideNote('photo', true), /^The photo was taken outside the cities Fixline covers\./);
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
    2,
    'locateRequest.current is written only by the ++ at the start of locate() and the bump in resetCapture()',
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
  assert.match(code, /<Text ref=\{languageSummary\} style=\{\[type\.body, styles\.grow, \{ paddingTop: rowFit\.textInset \}\]\}> <Text style=\{styles\.muted\}>Report in <\/Text>/);
});

test('leaving the address entry moves screen reader focus to the location row, and Change focuses the address field', () => {
  const code = capture();
  const entry = code.slice(code.indexOf('<AddressEntry'), code.indexOf('/>', code.indexOf('onCancel=', code.indexOf('<AddressEntry'))));
  assert.match(entry, /\bautoFocus=\{editing\}/);
  assert.match(entry, /onResolved=\{\(resolved\) => \{ setLocation\(\{ kind: 'ready', fix: resolved \}\); setEditing\(false\); focusNext\('location'\); \}\}/);
  assert.match(entry, /onUseText=\{\(address\) => \{ setLocation\(\{ kind: 'address', address \}\); setEditing\(false\); focusNext\('location'\); \}\}/);
  assert.match(entry, /onCancel=\{ ?editing && located \? \(\) => \{ setEditing\(false\); focusNext\('location'\); \} : undefined ?\}/);
  assert.match(code, /<Icon name="pin" size=\{18\} \/>(?: <\/View>)? <Text ref=\{locationSummary\} style=\{\[type\.body, styles\.grow, \{ paddingTop: rowFit\.textInset \}\]\}>/);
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
    assert.match(picker, new RegExp(`if \\(!result\\.canceled\\) \\{ recordPicked\\(result\\.assets\\[0\\]\\.uri\\); discardPhoto\\(photo\\?\\.uri\\); sweepPhotoCache\\(\\[result\\.assets\\[0\\]\\.uri\\]\\); setPhoto\\(result\\.assets\\[0\\]\\); locate\\(${asset}, true, photoAddedText\\(\\)\\); \\}`), from);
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
  const kicker = code.match(/<View ref=\{warningHead\} style=\{styles\.kicker\} accessible accessibilityRole="header"> <Icon name="pin" size=\{16\} color=\{colors\.accentText\} \/> <Label color=\{colors\.accentText\}>\{location\.kind === 'outside' \? OUTSIDE_LABEL : '([^']+)'\}<\/Label> <\/View> <Text style=\{type\.note\}>/);
  assert.ok(kicker, 'the warning kicker is the focus target and the note has no ref');
  assert.doesNotMatch(code, /warningSummary/);
  const [, noneHead] = kicker;
  const outsideHead = OUTSIDE_LABEL;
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

const SRC = join(dirname(CAPTURE), '..', '..');
const ROOT = join(SRC, '..', '..');
const RENO = [39.5296, -119.8138];

const sources = (filter) =>
  readdirSync(SRC, { recursive: true })
    .filter(filter)
    .map((path) => readFileSync(join(SRC, path), 'utf8'))
    .join('\n');

test('the readiness gate is the enabled cities: a fix elsewhere in California is still outside, and no screen uses the California outline or /jurisdiction yet', () => {
  for (const [lat, lng, where] of [
    [37.8044, -122.2712, 'Oakland'],
    [36.7378, -119.7871, 'Fresno'],
    [34.0195, -118.4912, 'Santa Monica'],
    [32.6859, -117.1831, 'Coronado'],
  ]) {
    assert.equal(inCalifornia(lat, lng), true, where);
    assert.equal(placeFix(fix(lat, lng)).kind, 'outside', where);
  }
  const place = readFileSync(join(SRC, 'place.ts'), 'utf8');
  assert.match(place, /export const PLACE_CITIES: readonly PlaceCity\[\] = Object\.freeze\(\[\n {2}\{ id: 'sf', name: 'San Francisco', named: [^\n]+, contains: inSanFrancisco \},\n {2}\{ id: 'la', name: 'Los Angeles', named: [^\n]+, contains: inLosAngeles \},\n {2}\{ id: 'sd', name: 'San Diego', named: [^\n]+, contains: inSanDiego \},\n\]\);/);
  assert.match(place, /return \{ kind: PLACE_CITIES\.some\(\(city\) => city\.contains\(fix\.lat, fix\.lng\)\) \? 'ready' : 'outside', fix, phoneForPhoto \};/);
  const app = sources((path) => /\.tsx?$/.test(path) && !['place.ts', join('api', 'mock.ts')].includes(path));
  assert.doesNotMatch(app, /\binCalifornia\b/, 'only place.ts and the mock use the California outline');
  assert.doesNotMatch(sources((path) => path.endsWith('.tsx')), /\bgetJurisdiction\b/, 'no screen calls /jurisdiction yet');
});

test('one frozen list opens San Francisco, Los Angeles and San Diego, in that order, and names the city a point is in', async () => {
  const { PLACE_CITIES, cityAt, placeFix: place } = await import('../src/place.ts');
  assert.deepEqual(PLACE_CITIES.map((city) => [city.id, city.name]), [
    ['sf', 'San Francisco'],
    ['la', 'Los Angeles'],
    ['sd', 'San Diego'],
  ]);
  assert.ok(Object.isFrozen(PLACE_CITIES), 'nothing can add a city at run time');
  for (const [lat, lng, id] of [
    [37.7614, -122.4313, 'sf'],
    [34.0537, -118.2428, 'la'],
    [34.1867, -118.4487, 'la'],
    [32.7157, -117.1611, 'sd'],
    [32.8328, -117.2713, 'sd'],
  ]) {
    assert.equal(cityAt(lat, lng)?.id, id, `${lat}, ${lng}`);
    assert.equal(place(fix(lat, lng)).kind, 'ready', `${lat}, ${lng}`);
    assert.equal(place(fix(lat, lng, 'photo')).kind, 'ready', `${lat}, ${lng}`);
  }
  for (const [lat, lng] of [[37.8044, -122.2712], [34.0239, -118.172], [32.6401, -117.0842], [...RENO], [Number.NaN, -118.25]]) {
    assert.equal(cityAt(lat, lng), null, `${lat}, ${lng}`);
  }
  const place_ = readFileSync(join(SRC, 'place.ts'), 'utf8');
  assert.match(place_, /^export type CityId = 'sf' \| 'la' \| 'sd';$/m);
  assert.match(place_, /^export type PlaceCity = \{ id: CityId; name: string; named: RegExp; contains: \(lat: number, lng: number\) => boolean \};$/m);
  const coverage = readFileSync(join(SRC, 'coverage.ts'), 'utf8');
  assert.match(coverage, /^import type \{ CityId \} from '\.\/place';$/m, 'coverage.ts and place.ts share one city id type');
  assert.match(coverage, /^const FIRST_CLASS: readonly \{ id: CityId; name: string \}\[\] = \[$/m);
});

test('the Los Angeles and San Diego outlines keep the enclaves and the neighbours out', async () => {
  const { inLosAngeles, inSanDiego } = await import('../src/place.ts');
  for (const [lat, lng, where] of [
    [34.0537, -118.2428, 'Los Angeles City Hall'],
    [34.1867, -118.4487, 'Van Nuys'],
    [33.7361, -118.2923, 'San Pedro'],
  ]) {
    assert.equal(inLosAngeles(lat, lng), true, where);
    assert.equal(inSanDiego(lat, lng), false, where);
  }
  for (const [lat, lng, where] of [
    [34.0195, -118.4912, 'Santa Monica'],
    [34.0736, -118.4004, 'Beverly Hills'],
    [34.0835, -118.385, 'West Hollywood'],
    [34.0128, -118.4, 'Culver City'],
    [34.0239, -118.172, 'East Los Angeles, unincorporated'],
    [Number.NaN, -118.25, 'no latitude'],
  ]) {
    assert.equal(inLosAngeles(lat, lng), false, where);
  }
  for (const [lat, lng, where] of [
    [32.7157, -117.1611, 'San Diego City Hall'],
    [32.8328, -117.2713, 'La Jolla'],
  ]) {
    assert.equal(inSanDiego(lat, lng), true, where);
    assert.equal(inLosAngeles(lat, lng), false, where);
  }
  for (const [lat, lng, where] of [
    [32.6859, -117.1831, 'Coronado'],
    [32.6401, -117.0842, 'Chula Vista'],
    [32.7157, Number.POSITIVE_INFINITY, 'an infinite longitude'],
  ]) {
    assert.equal(inSanDiego(lat, lng), false, where);
  }
});

const CITY_OUTLINES = { LOS_ANGELES: { geoid: '0644000', contains: 'inLosAngeles' }, SAN_DIEGO: { geoid: '0666000', contains: 'inSanDiego' } };
const OUTLINE_TOLERANCE_M = 100;

const outlineBlock = (text, name) => {
  const start = text.indexOf(`const ${name}: [number, number][][] = [\n`);
  assert.ok(start >= 0, `no ${name} in place.ts`);
  return text.slice(start, text.indexOf('\n];', start) + 3);
};

test('the city outlines are what scripts/build_city_outlines.py builds: its vertex counts, its rounding, and every vertex near its city', () => {
  const place = readFileSync(join(SRC, 'place.ts'), 'utf8');
  const script = readFileSync(join(ROOT, 'scripts', 'build_city_outlines.py'), 'utf8');
  const expected = Object.fromEntries([...script.match(/^VERTICES = \{([^}]*)\}$/m)[1].matchAll(/"(\w+)": (\d+)/g)].map(([, name, count]) => [name, Number(count)]));
  assert.match(script, /^SOURCE_SHA256 = "944c67588b1feba2e4540afb2d568a828ea3efaf1b8ef766f909091a8bea63a5"$/m);
  assert.match(script, /^TOLERANCE_M = 50\.0$/m);
  assert.match(script, /^OUTLINES = \{"LOS_ANGELES": "0644000", "SAN_DIEGO": "0666000"\}$/m);
  const boxes = { LOS_ANGELES: [33.6, 34.4, -118.7, -118.1], SAN_DIEGO: [32.5, 33.2, -117.3, -116.5] };
  for (const name of Object.keys(CITY_OUTLINES)) {
    const block = outlineBlock(place, name);
    const vertices = [...block.matchAll(/\[(-?\d+(?:\.\d+)?), (-?\d+(?:\.\d+)?)\]/g)].map(([, lng, lat]) => [Number(lng), Number(lat)]);
    assert.equal(vertices.length, expected[name], `${name} vertex count`);
    const [south, north, west, east] = boxes[name];
    for (const [lng, lat] of vertices) {
      assert.ok(lat > south && lat < north && lng > west && lng < east, `${name} ${lng}, ${lat} stays near the city`);
      assert.ok(/^-?\d+(\.\d{1,4})?$/.test(String(lng)) && /^-?\d+(\.\d{1,4})?$/.test(String(lat)), `${name} rounds to 4 places`);
    }
  }
});

const metres = (lat) => ({ x: 111320 * Math.cos((lat * Math.PI) / 180), y: 110540 });

function ringsOf(feature) {
  const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  return polygons.flat();
}

function evenOdd(rings, lat, lng) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

function lineDistance(rings, lat, lng) {
  const k = metres(lat);
  let best = Infinity;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const ax = (ring[j][0] - lng) * k.x;
      const ay = (ring[j][1] - lat) * k.y;
      const dx = (ring[i][0] - lng) * k.x - ax;
      const dy = (ring[i][1] - lat) * k.y - ay;
      const den = dx * dx + dy * dy;
      const t = den === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / den));
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
  }
  return best;
}

test('the Los Angeles and San Diego outlines agree with the cached CA boundary file everywhere but within 100 m of the city line (skips when the file is not cached)', async (t) => {
  const file = join(ROOT, 'serve', 'cache', 'ca_boundaries.v1.geojson');
  if (!existsSync(file)) {
    t.skip('serve/cache/ca_boundaries.v1.geojson is not cached; scripts/fetch_boundaries.sh fetches it');
    return;
  }
  const place = await import('../src/place.ts');
  const { features } = JSON.parse(readFileSync(file, 'utf8'));
  for (const [name, { geoid, contains }] of Object.entries(CITY_OUTLINES)) {
    const [feature] = features.filter((f) => f.properties.kind === 'place' && String(f.properties.geoid) === geoid);
    assert.ok(feature, `no place ${geoid} in the boundary file`);
    const rings = ringsOf(feature);
    const lats = rings.flat().map(([, lat]) => lat);
    const lngs = rings.flat().map(([lng]) => lng);
    const [south, north, west, east] = [Math.min(...lats) - 0.01, Math.max(...lats) + 0.01, Math.min(...lngs) - 0.01, Math.max(...lngs) + 0.01];
    const step = 0.006;
    let inside = 0;
    let checked = 0;
    const wrong = [];
    for (let lat = south; lat <= north; lat += step) {
      for (let lng = west; lng <= east; lng += step) {
        checked += 1;
        const truth = evenOdd(rings, lat, lng);
        inside += truth ? 1 : 0;
        if (truth !== place[contains](lat, lng)) {
          const off = lineDistance(rings, lat, lng);
          if (off > OUTLINE_TOLERANCE_M) wrong.push(`${lat.toFixed(4)}, ${lng.toFixed(4)} is ${Math.round(off)} m from the line`);
        }
      }
    }
    assert.ok(checked > 5000 && inside > 1000, `${name}: ${inside} of ${checked} grid points inside`);
    assert.deepEqual(wrong, [], name);
  }
});

test('the California outline holds points across the state: SF, other cities, islands, piers, the Big Sur coast and towns at every state line', () => {
  for (const [lat, lng, where] of [
    [37.7614, -122.4313, 'Castro, SF'],
    [37.8235, -122.3707, 'Treasure Island, SF'],
    [37.8267, -122.423, 'Alcatraz, SF'],
    [37.81, -122.364, 'Yerba Buena Island'],
    [37.8087, -122.4098, 'Pier 39'],
    [37.6989, -123.0017, 'Farallon Islands'],
    [37.7081, -122.47, 'Daly City, at the SF line'],
    [37.8044, -122.2712, 'Oakland'],
    [39.2373, -123.15, 'Mendocino County'],
    [36.0207946, -121.550496, 'Lucia, on the Big Sur coast'],
    [35.8763016, -121.446095, 'Gorda, on the Big Sur coast'],
    [34.0537, -118.2428, 'Los Angeles City Hall'],
    [34.0239, -118.172, 'East Los Angeles, unincorporated'],
    [34.0083, -118.4988, 'Santa Monica Pier'],
    [33.3428, -118.3278, 'Avalon, Catalina Island'],
    [32.7157, -117.1611, 'San Diego City Hall'],
    [36.7378, -119.7871, 'Fresno'],
    [41.7558, -124.2026, 'Crescent City, near Oregon'],
    [41.7354, -122.6345, 'Yreka, near Oregon'],
    [38.9399, -119.9772, 'South Lake Tahoe, near Nevada'],
    [34.8481, -114.6141, 'Needles, near Arizona'],
    [33.6134767, -114.5937537, 'Blythe, on the Colorado River'],
    [32.6789, -115.4989, 'Calexico, near Mexico'],
    [32.5520013, -117.0430813, 'San Ysidro, at the Mexican border'],
  ]) {
    assert.equal(inCalifornia(lat, lng), true, `${where}: ${lat}, ${lng}`);
  }
});

test('the California outline leaves out the towns just past each state line, and anything without numbers', () => {
  for (const [lat, lng, where] of [
    [38.9667745, -119.9442746, 'Stateline, Nevada, 0.5 km past the line'],
    [32.5364775, -117.0371232, 'Tijuana, 0.6 km past the line'],
    [32.6245, -115.4683, 'Mexicali'],
    [32.6927, -114.6277, 'Yuma'],
    [42.0526, -124.284, 'Brookings'],
    [...RENO, 'Reno'],
    [39.1638, -119.7674, 'Carson City'],
    [36.1699, -115.1398, 'Las Vegas'],
    [34.4839, -114.3225, 'Lake Havasu City'],
    [33.4484, -112.074, 'Phoenix'],
    [42.3265, -122.8756, 'Medford'],
    [45.5152, -122.6784, 'Portland'],
    [31.8667, -116.5964, 'Ensenada'],
    [36, -125.5, 'the open Pacific'],
    [21.3069, -157.8583, 'Honolulu'],
    [35.68, 139.69, 'Tokyo'],
    [0, 0, 'null island'],
    [Number.NaN, -122.43, 'no latitude'],
    [37.7614, Number.NaN, 'no longitude'],
    [Number.POSITIVE_INFINITY, -122.43, 'an infinite latitude'],
  ]) {
    assert.equal(inCalifornia(lat, lng), false, `${where}: ${lat}, ${lng}`);
  }
});

test('the outline is the mainland plus seven island groups, and every vertex stays near California', () => {
  const place = outlineBlock(readFileSync(join(SRC, 'place.ts'), 'utf8'), 'CALIFORNIA');
  const rings = [...place.matchAll(/^ {2}\[$/gm)].length;
  const vertices = [...place.matchAll(/\[(-1\d\d(?:\.\d+)?), (\d\d(?:\.\d+)?)\]/g)].map(([, lng, lat]) => [Number(lng), Number(lat)]);
  assert.equal(rings, 8);
  assert.ok(vertices.length > 400 && vertices.length < 600, `${vertices.length} vertices`);
  for (const [lng, lat] of vertices) {
    assert.ok(lng > -124.6 && lng < -114 && lat > 32.4 && lat < 42.1, `${lng}, ${lat} stays near California`);
  }
});

test('every county vertex of the cached CA boundary file is inside the California outline (skips when the file is not cached)', (t) => {
  const file = join(ROOT, 'serve', 'cache', 'ca_boundaries.v1.geojson');
  if (!existsSync(file)) {
    t.skip('serve/cache/ca_boundaries.v1.geojson is not cached; scripts/fetch_boundaries.sh fetches it');
    return;
  }
  const { features } = JSON.parse(readFileSync(file, 'utf8'));
  const counties = features.filter((feature) => feature.properties.kind === 'county');
  assert.equal(counties.length, 58);
  const outside = [];
  for (const county of counties) {
    const polygons = county.geometry.type === 'Polygon' ? [county.geometry.coordinates] : county.geometry.coordinates;
    for (const [ring] of polygons) {
      for (const [lng, lat] of ring) {
        if (!inCalifornia(lat, lng)) outside.push(`${county.properties.name} ${lat}, ${lng}`);
      }
    }
  }
  assert.deepEqual(outside, []);
});

test('sanFranciscoDate is only an alias of pacificDate, kept while a screen still imports the old name (P3b drops it)', () => {
  assert.equal(sanFranciscoDate, pacificDate);
  assert.match(sources((path) => path.endsWith('.tsx')), /\bsanFranciscoDate\b/, 'no screen uses sanFranciscoDate any more, so remove the alias from place.ts');
  assert.match(readFileSync(join(SRC, 'place.ts'), 'utf8'), /^export const sanFranciscoDate = pacificDate;$/m);
});

const STUBS = {
  'expo-file-system': 'export class File { constructor(uri) { this.uri = uri; } }',
  'expo-location': 'export const Accuracy = { Balanced: 3, High: 4 }; export const geocodeAsync = (query) => globalThis.appStubs.geocodeAsync(query); export const reverseGeocodeAsync = (point) => globalThis.appStubs.reverseGeocodeAsync(point);',
  'react-native': "export const Platform = { OS: 'ios' };",
};

let hooked = false;

async function appModule(path) {
  if (!hooked) {
    hooked = true;
    registerHooks({
      resolve(specifier, context, next) {
        if (Object.hasOwn(STUBS, specifier)) {
          return { url: `data:text/javascript,${encodeURIComponent(STUBS[specifier])}`, shortCircuit: true };
        }
        if (specifier.startsWith('.') && context.parentURL?.endsWith('.ts') && !/\.\w+$/.test(specifier)) {
          for (const suffix of ['.ts', '/index.ts']) {
            const url = new URL(specifier + suffix, context.parentURL);
            if (existsSync(fileURLToPath(url))) {
              return { url: url.href, shortCircuit: true };
            }
          }
        }
        return next(specifier, context);
      },
      load(url, context, next) {
        if (url.startsWith('file:') && url.endsWith('.json')) {
          return { format: 'module', source: `export default ${readFileSync(fileURLToPath(url), 'utf8')};`, shortCircuit: true };
        }
        return next(url, context);
      },
    });
  }
  return import(new URL(`../src/${path}`, import.meta.url).href);
}

const geocoded = (lat, lng) => ({ latitude: lat, longitude: lng, altitude: null, accuracy: null });

test('a typed address is offered in every enabled city that places it, and is outside only when the resident named the outside place (review round 3)', async () => {
  const { geocodeAddress } = await appModule('location.ts');
  const queries = [];
  const reversed = [];
  const MOUNTAIN_VIEW = geocoded(37.3893889, -122.0832101);
  const OAKLAND = geocoded(37.8044, -122.2712);
  const DALY_CITY = geocoded(37.6879, -122.4702);
  const SANTA_MONICA = geocoded(34.0195, -118.4912);
  const CASTRO = geocoded(37.7614, -122.4313);
  const NORTH_BEACH = geocoded(37.8024, -122.4058);
  const LA_CITY_HALL = geocoded(34.0537, -118.2428);
  const SD_CITY_HALL = geocoded(32.7157, -117.1611);
  const CITY_OF = new Map([[MOUNTAIN_VIEW, 'Mountain View'], [OAKLAND, 'Oakland'], [DALY_CITY, 'Daly City'], [SANTA_MONICA, 'Santa Monica']]);
  for (const place of [MOUNTAIN_VIEW, OAKLAND, DALY_CITY, SANTA_MONICA]) {
    assert.equal(inSanFrancisco(place.latitude, place.longitude), false);
    assert.equal(inCalifornia(place.latitude, place.longitude), true);
  }
  const reverse = async ({ latitude, longitude }) => {
    reversed.push([latitude, longitude]);
    const hit = [...CITY_OF].find(([place]) => place.latitude === latitude && place.longitude === longitude);
    return hit ? [{ city: hit[1], region: 'CA' }] : [];
  };
  const answer = (results) => {
    globalThis.appStubs = { geocodeAsync: async (query) => (queries.push(query), results), reverseGeocodeAsync: reverse };
  };
  const byQuery = (table) => {
    globalThis.appStubs = { geocodeAsync: async (query) => (queries.push(query), table[query] ?? []), reverseGeocodeAsync: reverse };
  };
  const reset = () => {
    queries.length = 0;
    reversed.length = 0;
  };
  const fixAt = (place, address) => ({ lat: place.latitude, lng: place.longitude, accuracy: null, address, source: 'typed' });

  answer([MOUNTAIN_VIEW, CASTRO]);
  reset();
  assert.deepEqual(await geocodeAddress('  2 Castro St  '), [fixAt(CASTRO, '2 Castro St')], 'Mountain View comes first, but the San Francisco match is kept');
  assert.deepEqual(queries, ['2 Castro St'], 'sent as typed, with no city added');
  assert.deepEqual(reversed, [], 'a match in an enabled city needs no reverse lookup');

  answer([OAKLAND, MOUNTAIN_VIEW, NORTH_BEACH, CASTRO]);
  assert.deepEqual(await geocodeAddress('1 Grant Ave'), [fixAt(NORTH_BEACH, '1 Grant Ave')], 'one match per city: the first in San Francisco, not a later one');

  answer([SANTA_MONICA, LA_CITY_HALL]);
  reset();
  assert.deepEqual(await geocodeAddress('200 N Spring St'), [fixAt(LA_CITY_HALL, '200 N Spring St')], 'Santa Monica comes first, but the Los Angeles match is kept');
  assert.deepEqual(queries, ['200 N Spring St'], 'a Los Angeles address gets no San Francisco suffix');

  answer([SD_CITY_HALL, CASTRO]);
  assert.deepEqual(await geocodeAddress('1200 Third Ave'), [fixAt(SD_CITY_HALL, '1200 Third Ave'), fixAt(CASTRO, '1200 Third Ave')], 'matches in two cities are both offered, in the order the geocoder answers');

  byQuery({ '2 Castro St': [MOUNTAIN_VIEW], '2 Castro St, San Francisco, CA': [CASTRO] });
  reset();
  assert.deepEqual(await geocodeAddress('2 Castro St', new Map()), [fixAt(CASTRO, '2 Castro St')], 'an SF resident whose geocoder answers Mountain View still gets the San Francisco match (review round 3, medium 1)');
  assert.deepEqual(queries, ['2 Castro St', '2 Castro St, San Francisco, CA', 'San Francisco, CA', '2 Castro St, Los Angeles, CA', '2 Castro St, San Diego, CA'], 'the resident did not name Mountain View, so every enabled city is tried, and the city that placed it is looked up once for its fallback point');
  assert.deepEqual(reversed, [[MOUNTAIN_VIEW.latitude, MOUNTAIN_VIEW.longitude]], 'one reverse lookup of the outside match');

  answer([OAKLAND]);
  reset();
  assert.equal(await geocodeAddress('123 Broadway Oakland'), 'outside', 'the resident named Oakland, so it is outside and never lands on Broadway in San Francisco');
  assert.deepEqual(queries, ['123 Broadway Oakland'], 'one geocoder query');
  assert.equal(reversed.length, 1);

  answer([]);
  reset();
  assert.deepEqual(await geocodeAddress('123 Main St'), [], 'found nowhere');
  assert.deepEqual(queries, ['123 Main St', '123 Main St, San Francisco, CA', '123 Main St, Los Angeles, CA', '123 Main St, San Diego, CA'], 'with no match as typed, every enabled city is tried, in list order');
  assert.deepEqual(reversed, []);

  answer([MOUNTAIN_VIEW, OAKLAND, DALY_CITY, SANTA_MONICA]);
  reset();
  assert.equal(await geocodeAddress('1 Main St'), 'unplaced', 'matches only outside every city that the resident did not name, and none in a city when tried, are unplaced, not outside');
  assert.equal(queries.length, 4);

  byQuery({ '2 Castro St, San Francisco, CA': [CASTRO], '2 Castro St, Los Angeles, CA': [LA_CITY_HALL] });
  reset();
  assert.deepEqual(await geocodeAddress('2 Castro St'), [fixAt(CASTRO, '2 Castro St'), fixAt(LA_CITY_HALL, '2 Castro St')], 'each city that places it is offered, and each row names its city');
  byQuery({ '9 Elm St, San Francisco, CA': [OAKLAND], '9 Elm St, Los Angeles, CA': [LA_CITY_HALL] });
  assert.deepEqual(await geocodeAddress('9 Elm St'), [fixAt(LA_CITY_HALL, '9 Elm St')], 'a tried match outside every city is skipped');

  answer([]);
  reset();
  assert.deepEqual(await geocodeAddress('123 Broadway, Oakland'), []);
  assert.deepEqual(queries, ['123 Broadway, Oakland'], 'an address with a comma already names its place, so no city is added');
  answer([OAKLAND]);
  assert.equal(await geocodeAddress('123 Broadway, Oakland'), 'outside');
  answer([]);
  reset();
  await geocodeAddress('600 W Broadway San Diego');
  assert.deepEqual(queries, ['600 W Broadway San Diego'], 'an address that names an enabled city is sent as typed');
  reset();
  await geocodeAddress('6300 La Jolla Blvd');
  assert.equal(queries.length, 4, '"La" in a street name is not Los Angeles');

  answer([NORTH_BEACH]);
  reset();
  await geocodeAddress('1 Grant Ave, SF');
  assert.equal(queries.at(-1), '1 Grant Ave, SF', 'an address that names the city is sent as typed');
  await geocodeAddress('1 Grant Ave, San Francisco');
  assert.equal(queries.at(-1), '1 Grant Ave, San Francisco');

  globalThis.appStubs = {
    geocodeAsync: async () => {
      throw new Error('geocoder offline');
    },
    reverseGeocodeAsync: reverse,
  };
  assert.deepEqual(await geocodeAddress('2 Castro St'), [], 'a geocoder failure reads as not found');
  globalThis.appStubs = {
    geocodeAsync: async (query) => (query === '2 Castro St' ? [MOUNTAIN_VIEW] : query === '2 Castro St, San Francisco, CA' ? [CASTRO] : []),
    reverseGeocodeAsync: async () => {
      throw new Error('reverse offline');
    },
  };
  assert.deepEqual(await geocodeAddress('2 Castro St'), [fixAt(CASTRO, '2 Castro St')], 'a failed reverse lookup counts as not named, so the cities are tried');
});

test("a suffixed try that lands on its city's own fallback point is dropped, so junk text reads as not found instead of filing at City Hall (iOS device evidence)", async () => {
  const { geocodeAddress } = await appModule('location.ts');
  const SF_DEFAULT = geocoded(37.7749, -122.4194);
  const LA_DEFAULT = geocoded(34.0522, -118.2437);
  const SD_DEFAULT = geocoded(32.7157, -117.1611);
  const DEFAULTS = { 'San Francisco, CA': [SF_DEFAULT], 'Los Angeles, CA': [LA_DEFAULT], 'San Diego, CA': [SD_DEFAULT] };
  const fix = (place, address) => ({ lat: place.latitude, lng: place.longitude, accuracy: null, address, source: 'typed' });
  let queries = [];
  const stub = (table) => {
    globalThis.appStubs = {
      geocodeAsync: async (query) => {
        queries.push(query);
        const answer = table[query] ?? [];
        if (answer instanceof Error) throw answer;
        return answer;
      },
      reverseGeocodeAsync: async () => [],
    };
  };
  const lookups = () => queries.filter((query) => Object.hasOwn(DEFAULTS, query));

  const junk = 'Qqqq Zzzz 9999';
  stub({ ...DEFAULTS, [`${junk}, San Francisco, CA`]: [SF_DEFAULT], [`${junk}, Los Angeles, CA`]: [LA_DEFAULT], [`${junk}, San Diego, CA`]: [SD_DEFAULT] });
  const session = new Map();
  assert.deepEqual(await geocodeAddress(junk, session), [], 'each city answers its own fallback point, so nothing is offered and not found shows');
  assert.deepEqual(lookups(), ['San Francisco, CA', 'Los Angeles, CA', 'San Diego, CA'], 'one lookup per city');
  assert.deepEqual(queries.filter((query) => !query.startsWith(`${junk}, `) && query !== junk), ['San Francisco, CA', 'Los Angeles, CA', 'San Diego, CA'], 'the city lookups send only the city name, never what the resident typed');
  queries = [];
  assert.deepEqual(await geocodeAddress(junk, session), []);
  assert.deepEqual(lookups(), [], 'the fallback points are cached for the session');
  assert.equal(queries.length, 4);

  const NEAR = geocoded(LA_DEFAULT.latitude + 25 / 110540, LA_DEFAULT.longitude);
  const CITY_HALL = geocoded(34.0537, -118.2428);
  queries = [];
  stub({ ...DEFAULTS, 'Spring St, Los Angeles, CA': [NEAR], '200 N Spring St, Los Angeles, CA': [CITY_HALL] });
  assert.deepEqual(await geocodeAddress('Spring St', new Map()), [], 'a point 25 m from the fallback is the fallback');
  assert.deepEqual(await geocodeAddress('200 N Spring St', new Map()), [fix(CITY_HALL, '200 N Spring St')], 'City Hall, about 185 m from the fallback, is a real address and is kept');

  stub({ ...DEFAULTS, 'Los Angeles City Hall': [LA_DEFAULT] });
  assert.deepEqual(await geocodeAddress('Los Angeles City Hall', new Map()), [fix(LA_DEFAULT, 'Los Angeles City Hall')], 'an address found as typed is never dropped, even at the fallback point');

  stub({ [`${junk}, Los Angeles, CA`]: [LA_DEFAULT], 'Los Angeles, CA': new Error('geocoder offline') });
  assert.deepEqual(await geocodeAddress(junk, new Map()), [fix(LA_DEFAULT, junk)], 'a failed city lookup keeps the result, as before');
  stub({ [`${junk}, Los Angeles, CA`]: [LA_DEFAULT] });
  assert.deepEqual(await geocodeAddress(junk, new Map()), [fix(LA_DEFAULT, junk)], 'a city lookup with no answer keeps the result, as before');
  stub({ [`${junk}, Los Angeles, CA`]: [LA_DEFAULT], 'Los Angeles, CA': [SF_DEFAULT] });
  assert.deepEqual(await geocodeAddress(junk, new Map()), [fix(LA_DEFAULT, junk)], 'a city lookup that lands outside its own city is not a fallback point');

  const entry = readFileSync(join(SRC, 'components', 'AddressEntry.tsx'), 'utf8');
  assert.match(entry, /const found = await geocodeAddress\(query\);/, 'the app shares one cache for the session');
});

test('two lookups in flight share one city fallback lookup, and a failed lookup stays cached for the session (Fable low on acbf7f8)', async () => {
  const { geocodeAddress } = await appModule('location.ts');
  const LA_DEFAULT = geocoded(34.0522, -118.2437);
  const CITY_HALL = geocoded(34.0537, -118.2428);
  let release;
  const late = new Promise((resolve) => {
    release = resolve;
  });
  const queries = [];
  globalThis.appStubs = {
    geocodeAsync: async (query) => {
      queries.push(query);
      if (query === 'Los Angeles, CA') {
        await late;
        return [LA_DEFAULT];
      }
      return query.endsWith(', Los Angeles, CA') ? [CITY_HALL] : [];
    },
    reverseGeocodeAsync: async () => [],
  };
  const session = new Map();
  const first = geocodeAddress('200 N Spring St', session);
  const second = geocodeAddress('201 N Spring St', session);
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.deepEqual(queries.filter((query) => query === 'Los Angeles, CA'), ['Los Angeles, CA'], 'two typing pauses in flight send one city lookup');
  assert.equal(a.length, 1);
  assert.equal(b.length, 1, 'both keep City Hall, about 185 m from the fallback');
  let failures = 0;
  globalThis.appStubs = {
    geocodeAsync: async (query) => {
      if (query === 'Los Angeles, CA') {
        failures += 1;
        throw new Error('geocoder offline');
      }
      return query.endsWith(', Los Angeles, CA') ? [LA_DEFAULT] : [];
    },
    reverseGeocodeAsync: async () => [],
  };
  const failing = new Map();
  assert.equal((await geocodeAddress('Qqqq Zzzz 9999', failing)).length, 1, 'a failed lookup keeps the result');
  assert.equal((await geocodeAddress('Qqqq Zzzz 9999', failing)).length, 1);
  assert.equal(failures, 1, 'a failed lookup is not retried in the same session');
});

test('a city fallback lookup that never answers times out and keeps the result, with no wait longer than the lookup timeout', async (t) => {
  const { geocodeAddress } = await appModule('location.ts');
  const LA_DEFAULT = geocoded(34.0522, -118.2437);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.appStubs = {
    geocodeAsync: (query) => (query === 'Los Angeles, CA' ? new Promise(() => {}) : Promise.resolve(query === 'Qqqq Zzzz 9999, Los Angeles, CA' ? [LA_DEFAULT] : [])),
    reverseGeocodeAsync: async () => [],
  };
  const answer = geocodeAddress('Qqqq Zzzz 9999', new Map());
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(5_000);
  assert.deepEqual(await answer, [{ lat: LA_DEFAULT.latitude, lng: LA_DEFAULT.longitude, accuracy: null, address: 'Qqqq Zzzz 9999', source: 'typed' }], 'a lookup that times out keeps the result, as before');
  const location = readFileSync(join(SRC, 'location.ts'), 'utf8');
  assert.match(location, /^const FALLBACK_LOOKUP_MS = 5_000;$/m);
  assert.match(location, /await settleWithin\(Location\.geocodeAsync\(`\$\{city\.name\}, CA`\), FALLBACK_LOOKUP_MS\)/, 'the lookup sends only the city name, with a timeout');
  assert.match(location, /^const CITY_FALLBACKS = new Map<CityId, Promise<Point \| null>>\(\);$/m, 'the cache lives in memory only, and holds the lookup itself so callers in flight share it');
  assert.doesNotMatch(location, /AsyncStorage|SecureStore|FileSystem|Paths\./, 'nothing is persisted');
});

test('an address found only outside the cities is outside only when the resident named that place; otherwise it is unplaced, with its own line (design should-fix)', async () => {
  const { geocodeAddress } = await appModule('location.ts');
  const OAKLAND = geocoded(37.8044, -122.2712);
  const NOWHERE = geocoded(39.5296, -119.8138);
  globalThis.appStubs = { geocodeAsync: async (query) => (query === 'Qqqq Zzzz 9999' ? [NOWHERE] : []), reverseGeocodeAsync: async () => [{ city: 'Reno' }] };
  assert.equal(await geocodeAddress('Qqqq Zzzz 9999', new Map()), 'unplaced', 'junk that the geocoder placed somewhere else is not called outside');
  globalThis.appStubs = { geocodeAsync: async (query) => (query === '123 Broadway Oakland' ? [OAKLAND] : []), reverseGeocodeAsync: async () => [{ city: 'Oakland' }] };
  assert.equal(await geocodeAddress('123 Broadway Oakland', new Map()), 'outside', 'a named place keeps the outside line');
  globalThis.appStubs = { geocodeAsync: async () => [], reverseGeocodeAsync: async () => [] };
  assert.deepEqual(await geocodeAddress('Qqqq Zzzz 9999', new Map()), [], 'found nowhere at all is still not found');
});

test('an SF street named after a place is not naming that place: the city suffixes still run and the SF match is offered, never the outside message', async () => {
  const { geocodeAddress } = await appModule('location.ts');
  const CASTRO = geocoded(37.7614, -122.4313);
  const OAKLAND = geocoded(37.8044, -122.2712);
  const namesakes = [
    ['2000 Sacramento St', 'Sacramento', geocoded(38.5816, -121.4944)],
    ['1500 California St', 'California', geocoded(36.7783, -119.4179)],
    ['500 San Jose Ave', 'San Jose', geocoded(37.3382, -121.8863)],
    ['100 Alameda St', 'Alameda', geocoded(37.7652, -122.2416)],
    ['50 Berkeley Way', 'Berkeley', geocoded(37.8715, -122.273)],
    ['1000 Geneva Ave', 'Geneva', geocoded(46.2044, 6.1432)],
    ['200 Brazil Ave', 'Brazil', geocoded(-15.7939, -47.8828)],
    ['300 Monterey Blvd', 'Monterey', geocoded(36.6002, -121.8947)],
    ['500 Oakland Ave', 'Oakland', OAKLAND],
  ];
  for (const [address, city, namesake] of namesakes) {
    assert.equal(inCalifornia(CASTRO.latitude, CASTRO.longitude), true);
    const queries = [];
    globalThis.appStubs = {
      geocodeAsync: async (query) => (queries.push(query), query === address ? [namesake] : query === `${address}, San Francisco, CA` ? [CASTRO] : []),
      reverseGeocodeAsync: async () => [{ city, region: 'CA' }],
    };
    const found = await geocodeAddress(address);
    assert.notEqual(found, 'outside', `${address}: a street named after ${city} must not read as outside`);
    assert.deepEqual(found, [{ lat: CASTRO.latitude, lng: CASTRO.longitude, accuracy: null, address, source: 'typed' }], address);
    assert.ok(queries.includes(`${address}, San Francisco, CA`), `${address}: the SF suffix runs`);
  }
  for (const [address, city, place] of [
    ['123 Broadway Oakland', 'Oakland', OAKLAND],
    ['123 Broadway Oakland CA 94607', 'Oakland', OAKLAND],
    ['1 Capitol Mall Sacramento', 'Sacramento', namesakes[0][2]],
    ['200 E Santa Clara St San Jose', 'San Jose', namesakes[2][2]],
  ]) {
    const queries = [];
    globalThis.appStubs = { geocodeAsync: async (query) => (queries.push(query), query === address ? [place] : [CASTRO]), reverseGeocodeAsync: async () => [{ city, region: 'CA' }] };
    assert.equal(await geocodeAddress(address), 'outside', `${address}: the city named after the street is named, so it is outside`);
    assert.deepEqual(queries, [address], `${address}: one query, no suffix tries`);
  }
});

test('typed text the geocoder cannot place is used only after the resident confirms it is in San Francisco, so it never reaches the v1 SF writer as a Los Angeles or San Diego report (#207 review, design copy round 2)', async () => {
  const texts = await import('../src/a11yText.ts');
  const text = readFileSync(join(SRC, 'components', 'AddressEntry.tsx'), 'utf8');
  const file = ts.createSourceFile('AddressEntry.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, name) => (ts.isFunctionDeclaration(node) && node.name?.text === name ? node : ts.forEachChild(node, (child) => find(child, name)));
  const js = ['askToSend', 'confirmText', 'refuseText']
    .map((name) => {
      const node = find(file, name);
      assert.ok(node, `no ${name} in AddressEntry.tsx`);
      return ts.transpile(node.getText(file), { target: ts.ScriptTarget.ES2022 });
    })
    .join('\n');
  const calls = { used: [], confirming: [], refused: [], said: [] };
  const { askToSend, confirmText, refuseText } = new Function(
    'onUseText',
    'setConfirming',
    'setRefused',
    'announce',
    'Platform',
    `${js}\nreturn { askToSend, confirmText, refuseText };`,
  )(
    (address) => calls.used.push(address),
    (query) => calls.confirming.push(query),
    (query) => calls.refused.push(query),
    (said) => calls.said.push(said),
    { OS: 'ios' },
  );
  askToSend('200 N Spring St');
  assert.deepEqual(calls.used, [], 'choosing to use the address as typed only asks');
  assert.deepEqual(calls.confirming, ['200 N Spring St']);
  refuseText('200 N Spring St');
  assert.deepEqual(calls.used, [], 'saying it is not in San Francisco uses nothing');
  assert.deepEqual(calls.refused, [null, '200 N Spring St'], 'asking clears an old refusal; saying no shows it');
  assert.equal(calls.confirming.at(-1), null);
  confirmText('3601 Lyon St');
  assert.deepEqual(calls.used, ['3601 Lyon St'], 'only the San Francisco confirmation uses the text');
  assert.deepEqual(calls.said, [], 'nothing is announced from these: focus moves instead, which reads the target');
  const code = text.replace(/\s+/g, ' ');
  assert.equal(code.split('onUseText(').length - 1, 1, 'confirmText is the one place that uses typed text');
  assert.match(code, /function confirmText\(query: string\) \{ setConfirming\(null\); onUseText\(query\); \}/);
  assert.match(code, /onPress=\{\(\) => askToSend\(current\.query\)\}/, 'the not found row asks first');
  assert.match(code, /<Text ref=\{question\} style=\{type\.body\}>\{textOnlyAskText\(\)\}<\/Text>/);
  assert.match(code, /<SecondaryButton label="Yes, it's in San Francisco" onPress=\{\(\) => confirmText\(current\.query\)\} \/>/);
  assert.match(code, /<SecondaryButton label="No, change the address" onPress=\{\(\) => refuseText\(current\.query\)\} \/>/);
  assert.match(code, /useEffect\(\(\) => \{ if \(confirming === null\) \{ return; \} const timer = setTimeout\(\(\) => moveFocus\(question\.current\), FOCUS_DELAY_MS\); return \(\) => clearTimeout\(timer\); \}, \[confirming\]\);/, 'the question takes focus when it replaces the row that had it');
  assert.match(code, /useEffect\(\(\) => \{ if \(refused === null\) \{ return; \} let spoken: ReturnType<typeof setTimeout> \| undefined; const timer = setTimeout\(\(\) => \{ field\.current\?\.focus\(\); moveFocus\(field\.current\); spoken = setTimeout\(\(\) => announce\(textOnlyRefusedText\(\)\), SPEECH_AFTER_FOCUS_MS\); \}, FOCUS_DELAY_MS\); return \(\) => \{ clearTimeout\(timer\); clearTimeout\(spoken\); \}; \}, \[refused\]\);/, 'No moves focus to the address field with the text kept, then says why, on both platforms');
  assert.match(code, /const quiet = current\?\.kind === 'searching' \|\| \(current\?\.kind === 'not_found' && \(confirming === current\.query \|\| refused === current\.query\)\);/, 'the results go quiet while the question or the refusal is up');
  assert.match(code, /<View style=\{styles\.results\} accessibilityLiveRegion=\{quiet \? 'none' : 'polite'\}>/, 'so the question is never in a live region when it takes focus, and the refusal is said once, after the focus move');
  assert.match(code, /useEffect\(\(\) => \{ setConfirming\(null\); \}, \[text\]\);/, 'an edit drops a pending question');
  assert.match(code, /<TextInput ref=\{field\} /, 'the field is the focus target');
  assert.match(code, /value=\{text\}/, 'the text stays in the field');
  assert.equal(texts.textOnlyAskText(), "Fixline couldn't find this address on the map. It can still use it as typed, but only in San Francisco. Is this address in San Francisco?");
  assert.equal(texts.textOnlyRefusedText(), 'Outside San Francisco, Fixline needs an address it can find. Check the spelling, or add the city.');
  assert.equal((await import('../src/place.ts')).addressOutsideText('123 Broadway Oakland'), `123 Broadway Oakland is outside the cities Fixline covers. Fixline works in San Francisco, Los Angeles and San Diego, so enter an address in one of them.`);
  assert.match(code, /\{current\.kind === 'outside' \? \( <Text style=\{\[type\.body, styles\.result\]\}>\{addressOutsideText\(current\.query\)\}<\/Text> \) : null\}/, 'an address found outside every city says so, with nothing to tap');
  assert.match(code, /setSearch\( found === 'outside' \|\| found === 'unplaced' \? \{ kind: found, query \} : found\.length > 0 \? \{ kind: 'found', query, fixes: found \} : \{ kind: 'not_found', query \}, \);/);
  assert.match(code, /\{current\.kind === 'unplaced' \? \( <Text style=\{\[type\.body, styles\.result\]\}>\{addressUnplacedText\(current\.query\)\}<\/Text> \) : null\}/, 'an unnamed address found only outside the cities says to check it, with nothing to tap');
  assert.equal((await import('../src/place.ts')).addressUnplacedText('Qqqq Zzzz 9999'), "Fixline couldn't find Qqqq Zzzz 9999 in San Francisco, Los Angeles or San Diego. Check the spelling, or add the city.");
  assert.match(readFileSync(join(SRC, 'place.ts'), 'utf8'), /return `Fixline couldn't find \$\{query\} in \$\{cityList\('or'\)\}\. Check the spelling, or add the city\.`;/);
});

test('on No, focus reaches the address field before the refusal is said, and an edit drops a pending question (review round 3)', () => {
  const text = readFileSync(join(SRC, 'components', 'AddressEntry.tsx'), 'utf8');
  const file = ts.createSourceFile('AddressEntry.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const effects = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'useEffect' && node.arguments.length === 2) {
      effects.push({ deps: node.arguments[1].getText(file), body: node.arguments[0].getText(file) });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  const effect = (deps) => {
    const found = effects.find((item) => item.deps === deps);
    assert.ok(found, `no effect on ${deps}`);
    return ts.transpile(`return (${found.body});`, { target: ts.ScriptTarget.ES2022 });
  };
  for (const os of ['ios', 'android']) {
    const events = [];
    let now = 0;
    const timers = [];
    const fake = {
      setTimeout: (fn, ms) => (timers.push({ at: now + ms, fn }), timers.length),
      clearTimeout: () => {},
    };
    const run = new Function('refused', 'field', 'moveFocus', 'announce', 'Platform', 'textOnlyRefusedText', 'FOCUS_DELAY_MS', 'SPEECH_AFTER_FOCUS_MS', 'setTimeout', 'clearTimeout', effect('[refused]'))(
      '200 N Spring St',
      { current: { focus: () => events.push(['focus', now]) } },
      (target) => events.push(['moveFocus', now, !!target]),
      (said) => events.push(['say', now, said]),
      { OS: os },
      () => 'Outside San Francisco, Fixline needs an address it can find. Check the spelling, or add the city.',
      250,
      500,
      fake.setTimeout,
      fake.clearTimeout,
    );
    run();
    while (timers.length) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers.shift();
      now = next.at;
      next.fn();
    }
    assert.deepEqual(events, [
      ['focus', 250],
      ['moveFocus', 250, true],
      ['say', 750, 'Outside San Francisco, Fixline needs an address it can find. Check the spelling, or add the city.'],
    ], `${os}: the field takes focus, then the refusal is said once the focus speech has started`);
  }
  const reset = [];
  new Function('setConfirming', effect('[text]'))((value) => reset.push(value))();
  assert.deepEqual(reset, [null], 'changing the text drops the question');
});

test('location.ts has no gate of its own: geocoding reads the same PLACE_CITIES list as placeFix, About and the outside note', () => {
  const location = readFileSync(join(SRC, 'location.ts'), 'utf8');
  assert.doesNotMatch(location, /CITY_SUFFIX|San Francisco|inSanFrancisco|\bsf\b/i, 'no city is written into location.ts');
  assert.match(location, /^import \{ type CityId, PLACE_CITIES, type PlaceCity, type Point, cityAt \} from '\.\/place';$/m);
  assert.match(location, /const city = cityAt\(result\.latitude, result\.longitude\);/);
  assert.match(location, /if \(typed\.length > 0 && \(await namesPlace\(address, typed\[0\]\)\)\) \{\s*return 'outside';\s*\}/, 'an address found only outside every city stops there only when the resident named that place');
  assert.match(location, /return found\.length > 0 \? found : typed\.length > 0 \? 'unplaced' : \[\];/, 'found only outside and not named is unplaced, never outside');
  assert.match(location, /PLACE_CITIES\.some\(\(city\) => city\.named\.test\(address\)\)/);
  assert.match(location, /Location\.geocodeAsync\(`\$\{address\}, \$\{city\.name\}, CA`\)/);
  assert.match(location, /return address\.includes\(','\) \|\| PLACE_CITIES\.some\(\(city\) => city\.named\.test\(address\)\) \? \[\] : PLACE_CITIES;/);
});

test('groupOf puts each of the 17 labels in its work group from contracts/work_groups.json, Other for anything else, and the map pins wear the same group', async () => {
  const { authorityOf, groupOf } = await appModule('categories.ts');
  const { pinMarkOf } = await appModule('mapPlace.ts');
  const groups = JSON.parse(readFileSync(join(ROOT, 'contracts', 'work_groups.json'), 'utf8'));
  const labels = JSON.parse(readFileSync(join(ROOT, 'contracts', 'categories.json'), 'utf8')).classes.map((c) => c.label);
  assert.deepEqual(Object.keys(groups.labels).sort(), [...labels].sort(), 'every one of the 17 labels has a group');
  for (const label of labels) {
    assert.equal(groupOf(label), groups.labels[label], label);
  }
  const byGroup = Object.fromEntries(groups.groups.map((group) => [group.id, labels.filter((label) => groupOf(label) === group.id).sort()]));
  assert.deepEqual(byGroup, {
    streets: ['curb_ramp_defect', 'pavement_defect', 'sewer_vent_cover', 'sidewalk_defect'],
    traffic: ['abandoned_vehicle', 'blocked_sidewalk', 'blocking_driveway', 'parked_on_sidewalk', 'traffic_sign'],
    water_sewer: ['sewer_flooding'],
    cleanliness: ['garbage_debris', 'graffiti', 'illegal_posting', 'litter_receptacle'],
    other: ['encampment', 'streetlight', 'tree_issue'],
  });
  for (const stray of ['', 'PW - Street and Sewer Repair', 'constructor', '__proto__', 'toString', undefined, null]) {
    assert.equal(groupOf(stray), 'other', String(stray));
  }
  for (const label of labels) {
    assert.equal(pinMarkOf({ category: label, lat: 0, lng: 0 }).key, groupOf(label), `${label}: the pin wears its work group`);
  }
  assert.equal(authorityOf('PW - Street and Sewer Repair').key, 'PW', 'the Result card still names the SF agency');
  const categories = readFileSync(join(SRC, 'categories.ts'), 'utf8');
  assert.match(categories, /^const LABEL_GROUPS = new Map<string, WorkGroup>\(Object\.entries\(workGroups\.labels as Record<string, WorkGroup>\)\);$/m, 'the label to group map is read from the contract, never copied');
  assert.doesNotMatch(categories.slice(categories.indexOf('const LABEL_GROUPS')), /letter|tone/, 'work groups carry no letters or tones yet');
});

const CONTRACT_EXAMPLES = join(ROOT, 'contracts', 'examples');

const PINNED_CONTRACT_EXAMPLES = {
  'jurisdiction.response.json': '{\n  "id": "la",\n  "kind": "adapter_city",\n  "name": "Los Angeles",\n  "county": "Los Angeles",\n  "near_boundary": false,\n  "boundaries_version": "geo-boundaries-v1"\n}\n',
  'jurisdiction.response.unavailable.json': '{\n  "error": "jurisdiction_unavailable",\n  "detail": "the boundary file is not loaded"\n}\n',
  'jurisdiction.response.bad_request.json': '{\n  "error": "bad_request",\n  "detail": "lat and lng must be a point on the map"\n}\n',
};

const contractExample = (name) => JSON.parse(readFileSync(join(CONTRACT_EXAMPLES, name), 'utf8'));

const RESOLVED = () => contractExample('jurisdiction.response.json');
const UNAVAILABLE = () => contractExample('jurisdiction.response.unavailable.json');
const BAD_REQUEST = () => contractExample('jurisdiction.response.bad_request.json');

test('the jurisdiction tests read the contract examples from contracts/examples/, byte-equal to the copies this client was written against', () => {
  const examples = readdirSync(CONTRACT_EXAMPLES).filter((name) => name.startsWith('jurisdiction.response'));
  assert.deepEqual(examples.sort(), Object.keys(PINNED_CONTRACT_EXAMPLES).sort(), 'a new /jurisdiction example needs a test here');
  for (const [name, text] of Object.entries(PINNED_CONTRACT_EXAMPLES)) {
    assert.equal(readFileSync(join(CONTRACT_EXAMPLES, name), 'utf8'), text, `${name} changed; check getJurisdiction, then copy it here again`);
  }
  assert.deepEqual(Object.keys(RESOLVED()), ['id', 'kind', 'name', 'county', 'near_boundary', 'boundaries_version']);
  assert.deepEqual(Object.keys(UNAVAILABLE()), ['error', 'detail']);
  assert.deepEqual(Object.keys(BAD_REQUEST()), ['error', 'detail']);
});

const API_BASE = 'https://api.example.test';

function stubFetch(status, text) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return { ok: status >= 200 && status < 300, status, statusText: '', json: async () => JSON.parse(text) };
  };
  return calls;
}

async function jurisdictionClient() {
  process.env.EXPO_PUBLIC_API_BASE_URL = API_BASE;
  return appModule('jurisdiction.ts');
}

test('the API client asks GET /jurisdiction with lat and lng, returns the 200, 400 and 503 contract bodies as sent, and makes any other answer an ApiError', async () => {
  const { httpApi } = await appModule('api/http.ts');
  const calls = stubFetch(200, JSON.stringify(RESOLVED()));
  assert.deepEqual(await httpApi(`${API_BASE}//`).jurisdiction({ lat: 34.0537, lng: -118.2428 }), RESOLVED());
  assert.equal(calls[0].url, `${API_BASE}/jurisdiction?lat=34.0537&lng=-118.2428`);
  assert.equal(calls[0].init.method, undefined, 'a plain GET');
  assert.ok(calls[0].init.signal, 'the request has a timeout');
  assert.match(readFileSync(join(SRC, 'api', 'http.ts'), 'utf8'), /const JURISDICTION_TIMEOUT_MS = 5_000;/);
  stubFetch(503, JSON.stringify(UNAVAILABLE()));
  assert.deepEqual(await httpApi(API_BASE).jurisdiction({ lat: 34, lng: -118 }), UNAVAILABLE());
  stubFetch(400, JSON.stringify(BAD_REQUEST()));
  assert.deepEqual(await httpApi(API_BASE).jurisdiction({ lat: 91, lng: 0 }), BAD_REQUEST());
  const { ApiError } = await appModule('api/types.ts');
  for (const status of [400, 502, 503]) {
    stubFetch(status, '<html>Bad Gateway</html>');
    await assert.rejects(
      httpApi(API_BASE).jurisdiction({ lat: 34, lng: -118 }),
      (error) => error instanceof ApiError && error.status === status,
      `a ${status} that is not JSON is an ApiError, like the rest of the client`,
    );
  }
});

test('getJurisdiction returns the resolved contract body, every field and nothing else', async () => {
  const { getJurisdiction } = await jurisdictionClient();
  const calls = stubFetch(200, JSON.stringify(RESOLVED()));
  assert.deepEqual(await getJurisdiction(34.0537, -118.2428), RESOLVED());
  assert.equal(calls[0].url, `${API_BASE}/jurisdiction?lat=34.0537&lng=-118.2428`);
  const kinds = JSON.parse(readFileSync(join(ROOT, 'contracts', 'context.response.schema.json'), 'utf8')).properties.jurisdiction.properties.kind.enum;
  for (const kind of kinds) {
    stubFetch(200, JSON.stringify({ ...RESOLVED(), kind, county: kind === 'outside_ca' ? null : 'Los Angeles' }));
    assert.equal((await getJurisdiction(34, -118))?.kind, kind, kind);
  }
});

test('getJurisdiction returns null for the 503 unavailable body, when the boundary file is not loaded', async () => {
  const { getJurisdiction } = await jurisdictionClient();
  stubFetch(503, JSON.stringify(UNAVAILABLE()));
  assert.equal(await getJurisdiction(37.7614, -122.4313), null);
  stubFetch(200, JSON.stringify(UNAVAILABLE()));
  assert.equal(await getJurisdiction(37.7614, -122.4313), null, 'the unavailable body is not a jurisdiction, even with a 200');
});

test('getJurisdiction returns null for the 400 bad_request body, for a point off the map', async () => {
  const { getJurisdiction } = await jurisdictionClient();
  const calls = stubFetch(400, JSON.stringify(BAD_REQUEST()));
  assert.equal(await getJurisdiction(91, 0), null);
  assert.equal(calls[0].url, `${API_BASE}/jurisdiction?lat=91&lng=0`);
  stubFetch(200, JSON.stringify(BAD_REQUEST()));
  assert.equal(await getJurisdiction(91, 0), null, 'the bad_request body is not a jurisdiction, even with a 200');
});

test('getJurisdiction returns null for a null body', async () => {
  const { getJurisdiction } = await jurisdictionClient();
  stubFetch(200, 'null');
  assert.equal(await getJurisdiction(37.7614, -122.4313), null);
  stubFetch(503, 'null');
  assert.equal(await getJurisdiction(37.7614, -122.4313), null);
});

test('getJurisdiction returns null for an HTML page instead of JSON', async () => {
  const { getJurisdiction } = await jurisdictionClient();
  for (const status of [200, 400, 503]) {
    stubFetch(status, '<!doctype html><title>Tunnel offline</title>');
    assert.equal(await getJurisdiction(37.7614, -122.4313), null, String(status));
  }
});

test('getJurisdiction returns null for a 502 and every other error status, and never throws', async () => {
  const { getJurisdiction } = await jurisdictionClient();
  for (const status of [400, 404, 429, 500, 502, 504]) {
    stubFetch(status, JSON.stringify({ detail: 'error' }));
    assert.equal(await getJurisdiction(37.7614, -122.4313), null, String(status));
  }
  globalThis.fetch = async () => {
    throw new TypeError('Network request failed');
  };
  assert.equal(await getJurisdiction(37.7614, -122.4313), null, 'a network failure');
});

test('getJurisdiction returns null when the request times out after 5 s', async (t) => {
  const { getJurisdiction } = await jurisdictionClient();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  globalThis.fetch = (url, init) =>
    new Promise((resolve, reject) => {
      calls.push(init);
      init.signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
    });
  const pending = getJurisdiction(37.7614, -122.4313);
  assert.equal(calls.length, 1);
  t.mock.timers.tick(4_999);
  assert.equal(calls[0].signal.aborted, false, 'still waiting at 4.999 s');
  t.mock.timers.tick(1);
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(await pending, null);
});

test('getJurisdiction returns null for a body that does not conform: an extra or missing field, or any wrong type', async () => {
  const { getJurisdiction } = await jurisdictionClient();
  const without = (field) => {
    const body = RESOLVED();
    delete body[field];
    return body;
  };
  const bodies = [
    ['an extra field', { ...RESOLVED(), filing: null }],
    ['the jurisdiction nested, not flat', { jurisdiction: RESOLVED(), boundaries_version: 'geo-boundaries-v1' }],
    ...Object.keys(RESOLVED()).map((field) => [`no ${field}`, without(field)]),
    ['a number id', { ...RESOLVED(), id: 7 }],
    ['a pack kind, not a jurisdiction kind', { ...RESOLVED(), kind: 'generic' }],
    ['a null name', { ...RESOLVED(), name: null }],
    ['a number county', { ...RESOLVED(), county: 6037 }],
    ['a string near_boundary', { ...RESOLVED(), near_boundary: 'false' }],
    ['a null boundaries_version', { ...RESOLVED(), boundaries_version: null }],
    ['an array', [RESOLVED()]],
    ['a string', 'la'],
    ['a number', 0],
  ];
  for (const [why, body] of bodies) {
    stubFetch(200, JSON.stringify(body));
    assert.equal(await getJurisdiction(34.0537, -118.2428), null, why);
  }
});

test('the mock /jurisdiction is honest: San Francisco inside the SF box, outside_ca beyond California, unavailable for the rest of California, and bad_request off the map', async () => {
  const { mockApi } = await appModule('api/mock.ts');
  const keys = Object.keys(RESOLVED()).sort();
  const sf = await mockApi.jurisdiction({ lat: 37.7614, lng: -122.4313 });
  assert.deepEqual(Object.keys(sf).sort(), keys);
  assert.equal(sf.id, 'sf');
  assert.equal(sf.boundaries_version, 'mock');
  const { boundaries_version: _version, ...jurisdiction } = sf;
  assert.deepEqual((await mockApi.context('pavement_defect', { lat: 37.7614, lng: -122.4313 })).jurisdiction, jurisdiction, 'the mock /context and /jurisdiction agree');
  const reno = await mockApi.jurisdiction({ lat: RENO[0], lng: RENO[1] });
  assert.deepEqual(Object.keys(reno).sort(), keys);
  assert.deepEqual(reno, { id: 'outside_ca', kind: 'outside_ca', name: 'Outside California', county: null, near_boundary: false, boundaries_version: 'mock' });
  for (const [lat, lng, where] of [[36.7378, -119.7871, 'Fresno'], [37.8044, -122.2712, 'Oakland']]) {
    const answer = await mockApi.jurisdiction({ lat, lng });
    assert.deepEqual(Object.keys(answer), Object.keys(UNAVAILABLE()), where);
    assert.equal(answer.error, 'jurisdiction_unavailable', `${where} is not claimed to be San Francisco`);
  }
  for (const [lat, lng] of [[91, 0], [0, -181], [Number.NaN, -122.43], [37.7614, Number.POSITIVE_INFINITY]]) {
    assert.deepEqual(await mockApi.jurisdiction({ lat, lng }), BAD_REQUEST(), `${lat}, ${lng}`);
  }
});

const PACK = (id) => JSON.parse(readFileSync(join(ROOT, 'contracts', 'jurisdictions', `${id}.json`), 'utf8'));
const LA_CITY_HALL = { lat: 34.0537, lng: -118.2428 };
const SD_CITY_HALL = { lat: 32.7157, lng: -117.1611 };
const SF_POINT = { lat: 37.7614, lng: -122.4313 };
const LA = { id: 'la', kind: 'adapter_city', name: 'Los Angeles', county: 'Los Angeles', near_boundary: false };

test('filing: San Francisco and an unknown jurisdiction keep the v1 SF path, so SF reads exactly as before', async () => {
  const { filingPlan } = await import('../src/filing.ts');
  const sf = contractExample('context.response.la.json');
  assert.equal(filingPlan({ ...LA, id: 'sf', name: 'San Francisco' }, { ...sf.filing, name: 'SF311', url: 'https://sf311.org' }, null), null);
  assert.equal(filingPlan(undefined, sf.filing, sf.request_type), null, 'a v1 /context has no jurisdiction');
  assert.equal(filingPlan(null, undefined, undefined), null);
});

test('filing: Los Angeles shows its own name, link, phone and app, copied from /context', async () => {
  const { filingPlan, openFilingLabel, callFilingLabel, fileHintText, reportFailedHintText, routeWhyText, routeDetailText } = await import('../src/filing.ts');
  const la = contractExample('context.response.la.json');
  const plan = filingPlan(la.jurisdiction, la.filing, la.request_type);
  assert.deepEqual(plan, {
    place: 'Los Angeles',
    name: 'MyLA311',
    url: 'https://myla311.lacity.gov',
    phone: '311',
    tel: 'tel:311',
    app: 'MyLA311',
    general: false,
    outside: false,
  });
  assert.equal(openFilingLabel(plan), 'Open MyLA311');
  assert.equal(callFilingLabel(plan), 'Call 311');
  assert.equal(fileHintText(plan), 'We never file for you. Paste the report into MyLA311 on the web or in the MyLA311 app.');
  assert.equal(reportFailedHintText(plan), 'Try again, or copy the details and file them with MyLA311 yourself.');
  assert.equal(routeWhyText(plan, la.request_type), 'MyLA311 files this as Graffiti Removal.');
  assert.equal(routeDetailText(la.request_type), 'Graffiti Removal, OCB - Normal Cases');
  for (const text of [fileHintText(plan), reportFailedHintText(plan), routeWhyText(plan, la.request_type)]) {
    assert.doesNotMatch(text, /sf311|SF311|San Francisco|\u2014/, text);
  }
  const report = contractExample('report.response.la.json');
  assert.deepEqual(filingPlan(report.jurisdiction, report.filing, report.request_type), plan, '/report carries the same filing');
});

test('filing: a label the city 311 does not handle goes to its general channel, with no app named', async () => {
  const { filingPlan, fileHintText, openFilingLabel, routeWhyText } = await import('../src/filing.ts');
  const redirect = PACK('la').not_handled.abandoned_vehicle.redirect;
  const plan = filingPlan(LA, { ...redirect, app: null, verified_on: '2026-12-17' }, null);
  assert.equal(plan.general, true);
  assert.equal(plan.app, null);
  assert.equal(openFilingLabel(plan), 'Open MyLA311');
  assert.equal(
    fileHintText(plan),
    'MyLA311 has no request type for this, so it goes in as a general request. We never file for you. Paste the report into MyLA311 on the web.',
  );
  assert.equal(routeWhyText(plan, null), 'MyLA311 has no request type for this, so it goes in as a general request.');
  assert.equal(filingPlan(LA, { ...redirect, app: null, verified_on: null }, undefined).general, false, 'a body without request_type says nothing about handling');
  const generic = contractExample('context.response.ca_generic.json');
  assert.equal(filingPlan(generic.jurisdiction, generic.filing, generic.request_type).general, false, 'a generic city has no request types at all');
});

test('filing: other California places and points outside it get honest text when a link or phone is missing', async () => {
  const { filingPlan, fileHintText, reportFailedHintText, routeWhyText } = await import('../src/filing.ts');
  const generic = contractExample('context.response.ca_generic.json');
  const fontana = filingPlan(generic.jurisdiction, generic.filing, generic.request_type);
  assert.equal(fontana.tel, 'tel:9093507600');
  assert.equal(fileHintText(fontana), 'We never file for you. Paste the report into Fontana on the web or in the Fontana 311 app.');
  assert.equal(routeWhyText(fontana, null), null);
  const nameOnly = { name: 'Needles', url: null, phone: null, app: null, verified_on: null };
  const needles = filingPlan({ ...generic.jurisdiction, name: 'Needles' }, nameOnly, null);
  assert.equal(needles.url, null);
  assert.equal(fileHintText(needles), 'We never file for you. Report it to Needles directly.');
  const phoneOnly = filingPlan({ ...generic.jurisdiction, name: 'Needles' }, { ...nameOnly, phone: '760-326-2113' }, null);
  assert.equal(fileHintText(phoneOnly), 'We never file for you. Call 760-326-2113 to report it.');
  const outside = filingPlan(
    { id: 'outside_ca', kind: 'outside_ca', name: 'Outside California', county: null, near_boundary: false },
    { name: 'Outside California', url: null, phone: null, app: null, verified_on: null },
    null,
  );
  assert.equal(fileHintText(outside), 'We never file for you. There is no filing link outside California.');
  assert.equal(reportFailedHintText(outside), 'Try again, or copy the details and file them yourself.');
});

test('filing: only an https link is opened and only a plain number is dialled, whatever the server sends', async () => {
  const { filingPlan, safeUrl, telUrl } = await import('../src/filing.ts');
  for (const url of ['https://myla311.lacity.gov', 'https://www.sandiego.gov/get-it-done', 'https://www.fontana311.org/s/', 'https://example.gov:8443/a?b=c#d']) {
    assert.equal(safeUrl(url), url);
  }
  for (const url of [
    'http://myla311.lacity.gov',
    'javascript:alert(1)',
    'intent://scan/#Intent;scheme=zxing;end',
    'tel:311',
    'https://user@evil.example',
    'https://evil.example\\@myla311.lacity.gov',
    'https://myla 311.gov',
    'https://',
    'HTTPS://MYLA311.LACITY.GOV',
    '',
    null,
    42,
    { url: 'https://x.gov' },
  ]) {
    assert.equal(safeUrl(url), null, String(url));
  }
  assert.equal(telUrl('311'), 'tel:311');
  assert.equal(telUrl('7-1-1'), 'tel:711');
  assert.equal(telUrl('(909) 350-7600'), 'tel:9093507600');
  assert.equal(telUrl('+1 619.527.7500'), 'tel:+16195277500');
  for (const phone of ['1-800-FIXLINE', '911;ext', '31', '1234567890123456', 'tel:311', '311,1234', '', null, 311]) {
    assert.equal(telUrl(phone), null, String(phone));
  }
  const odd = filingPlan(LA, { name: '  ', url: 'javascript:alert(1)', phone: '1-800-FIXLINE', app: '', verified_on: null }, null);
  assert.deepEqual(
    { name: odd.name, url: odd.url, phone: odd.phone, tel: odd.tel, app: odd.app },
    { name: 'Los Angeles', url: null, phone: '1-800-FIXLINE', tel: null, app: null },
    'a blank name falls back to the place, a bad link opens nothing, and a vanity number is shown but not dialled',
  );
});

test('the mock gives LA and SD points their own filing, request type and jurisdiction, as serve/packs.py builds them', async () => {
  const { mockApi } = await appModule('api/mock.ts');
  const expected = (id) => {
    const pack = PACK(id);
    const { web, app_ios, app_android, phone } = pack.channels;
    return { name: web.name, url: web.url, phone: phone[0]?.number ?? null, app: (app_ios ?? app_android)?.name ?? null, verified_on: pack.last_verified };
  };
  const la = await mockApi.context('pavement_defect', LA_CITY_HALL);
  assert.deepEqual(la.jurisdiction, LA);
  assert.deepEqual(la.filing, expected('la'));
  assert.deepEqual(la.filing, contractExample('context.response.la.json').filing, 'the same filing as the LA contract example');
  assert.deepEqual(la.request_type, { name: 'Street Pavement Issues', department: 'BSS - SMD', authority_group: 'streets', live_check: true });
  assert.equal(la.pack_version, PACK('la').pack_version);
  assert.equal(la.nearby_checked, true);
  assert.deepEqual(la.nearby_open, []);
  const sd = await mockApi.context('graffiti', SD_CITY_HALL);
  assert.equal(sd.jurisdiction.id, 'sd');
  assert.equal(sd.jurisdiction.name, 'San Diego');
  assert.deepEqual(sd.filing, expected('sd'));
  assert.equal(sd.filing.name, 'Get It Done');
  assert.equal(sd.filing.app, 'Get It Done San Diego');
  assert.equal(sd.request_type.authority_group, 'cleanliness');
  for (const [where, point] of [['LA', LA_CITY_HALL], ['SD', SD_CITY_HALL]]) {
    const { boundaries_version: version, ...resolved } = await mockApi.jurisdiction(point);
    assert.equal(version, 'mock');
    assert.deepEqual((await mockApi.context('graffiti', point)).jurisdiction, resolved, `${where}: the mock /context and /jurisdiction agree`);
  }
});

test('the mock places a point with the same city list as the gate, so a Van Nuys or La Jolla Result gets LA or SD filing, never SF', async () => {
  const { mockApi } = await appModule('api/mock.ts');
  const classification = contractExample('classify.response.json');
  const request = (location) => ({ image_b64: '', media_type: 'image/jpeg', classification, chosen_label: 'pavement_defect', language: 'en', location, user_note: null });
  for (const [where, point, id, service] of [
    ['Van Nuys', { lat: 34.1867, lng: -118.4487 }, 'la', 'MyLA311'],
    ['San Pedro', { lat: 33.7361, lng: -118.2923 }, 'la', 'MyLA311'],
    ['La Jolla', { lat: 32.8328, lng: -117.2713 }, 'sd', 'Get It Done'],
  ]) {
    const context = await mockApi.context('pavement_defect', point);
    assert.equal(context.jurisdiction.id, id, where);
    assert.equal(context.filing.name, service, where);
    const report = await mockApi.report(request({ ...point, address: where }));
    assert.equal(report.jurisdiction.id, id, `${where}: the mock Result is ${id}`);
    assert.equal(report.filing.name, service, where);
    assert.notEqual(report.filing.url, 'https://sf311.org', where);
    assert.equal((await mockApi.jurisdiction(point)).id, id, where);
  }
  const santaMonica = await mockApi.jurisdiction({ lat: 34.0195, lng: -118.4912 });
  assert.equal(santaMonica.error, 'jurisdiction_unavailable', 'Santa Monica is not Los Angeles in the mock either');
  const mock = readFileSync(join(SRC, 'api', 'mock.ts'), 'utf8');
  assert.match(mock, /import \{ type CityId, cityAt, inCalifornia, inSanFrancisco \} from '\.\.\/place';/);
  assert.doesNotMatch(mock, /\bbox\b|inBox|south: 34\.02/, 'no mock-only city boxes are left');
});

test('the mock sends a label LA does not handle to MyLA311\'s general channel, with no request type and no live check', async () => {
  const { mockApi } = await appModule('api/mock.ts');
  const { filingPlan, fileHintText } = await import('../src/filing.ts');
  const redirect = PACK('la').not_handled.abandoned_vehicle.redirect;
  const context = await mockApi.context('abandoned_vehicle', LA_CITY_HALL);
  assert.equal(context.request_type, null);
  assert.deepEqual(context.filing, { ...redirect, app: null, verified_on: PACK('la').last_verified });
  assert.equal(context.nearby_checked, false, 'as serve/cities/base.py unchecked()');
  assert.equal(context.fix_time, null);
  assert.match(fileHintText(filingPlan(context.jurisdiction, context.filing, context.request_type)), /^MyLA311 has no request type for this/);
  const sdRedirect = await mockApi.context('sewer_flooding', SD_CITY_HALL);
  assert.equal(sdRedirect.request_type, null);
  assert.equal(sdRedirect.filing.name, PACK('sd').not_handled.sewer_flooding.redirect.name);
});

test('the mock report carries the same jurisdiction fields, and SF stays SF with sf311.org', async () => {
  const { mockApi } = await appModule('api/mock.ts');
  const classification = contractExample('classify.response.json');
  const request = (location) => ({
    image_b64: '',
    media_type: 'image/jpeg',
    classification,
    chosen_label: 'graffiti',
    language: 'en',
    location,
    user_note: null,
  });
  const la = await mockApi.report(request({ ...LA_CITY_HALL, address: '200 N Spring St' }));
  assert.equal(la.jurisdiction.id, 'la');
  assert.equal(la.filing.name, 'MyLA311');
  assert.equal(la.agency, 'OCB - Normal Cases');
  const sf = await mockApi.report(request({ ...SF_POINT, address: '400 Van Ness Ave' }));
  assert.equal(sf.jurisdiction.id, 'sf');
  assert.equal(sf.filing.url, 'https://sf311.org');
  const categories = JSON.parse(readFileSync(join(ROOT, 'contracts', 'categories.json'), 'utf8'));
  assert.equal(sf.agency, categories.classes.find((item) => item.label === 'graffiti').primary_agency);
  const typed = await mockApi.report(request(null));
  assert.equal(typed.jurisdiction.id, 'sf', 'a typed address without a map point is SF, as in v1');
  const sfContext = await mockApi.context('pavement_defect', SF_POINT);
  assert.equal(sfContext.filing.name, 'SF311');
  assert.equal(sfContext.address, contractExample('context.response.json').address, 'the SF mock is still the SF example');
});

