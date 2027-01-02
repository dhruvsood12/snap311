import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { locationFailedText, locationFoundText, noteFullText, noteLimitText, photoAddedText } from '../src/a11yText.ts';
import { OUTSIDE_LABEL, inCalifornia, inSanFrancisco, elsewhereNote, inV1SanFranciscoBox, noLocationNote, outsideNote, pacificDate, phoneForPhotoNote, placedNote, placeFix, sanFranciscoDate } from '../src/place.ts';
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

test("San Francisco is its real outline, not a box: the neighbours the old box held are out, and the city's own points at the line are in (#319)", () => {
  for (const [lat, lng, where] of [
    [37.708, -122.45, 'Daly City'],
    [37.7081, -122.445, 'Daly City'],
    [37.708, -122.396, 'Brisbane'],
    [37.708, -122.491, 'unincorporated San Mateo County'],
    [37.825, -122.341, 'Oakland'],
    [37.839, -122.349, 'Berkeley'],
    [37.801, -122.34, 'Alameda'],
  ]) {
    assert.equal(inV1SanFranciscoBox(lat, lng), true, `${where}: the old box took it in`);
    assert.equal(inSanFrancisco(lat, lng), false, `${where}: ${lat}, ${lng}`);
  }
  for (const [lat, lng, where] of [
    [37.7087, -122.45, 'just north of the Daly City line'],
    [37.7096, -122.47, 'Ocean View, at the line'],
    [37.7125, -122.39, 'Candlestick Point'],
    [37.7599, -122.5107, 'Ocean Beach'],
    [37.8189, -122.3707, 'Treasure Island'],
  ]) {
    assert.equal(inSanFrancisco(lat, lng), true, `${where}: ${lat}, ${lng}`);
  }
});

test('a GPS or photo fix outside California is flagged, not ready; anywhere inside it is ready', () => {
  const reno = fix(39.5296, -119.8138);
  assert.deepEqual(placeFix(reno), { kind: 'outside', fix: reno, phoneForPhoto: false });
  const mendocino = fix(39.2373, -123.15);
  assert.deepEqual(placeFix(mendocino), { kind: 'ready', fix: mendocino, phoneForPhoto: false });
  const castro = fix(37.7614, -122.4313);
  assert.deepEqual(placeFix(castro), { kind: 'ready', fix: castro, phoneForPhoto: false });
});

test('the note says where the fix came from and what to do', () => {
  const then = ' Fixline works in California only, so enter an address in California.';
  assert.equal(outsideNote('gps'), `Your phone is outside California.${then}`);
  assert.equal(outsideNote('photo'), `The photo was taken outside California.${then}`);
  assert.equal(outsideNote('gps', true), `This photo's location couldn't be read, and your phone is outside California.${then}`);
  assert.equal(outsideNote('photo', true), outsideNote('photo'));
});

test('outside California the label and the blocked reason say California; the note for the rest of California builds its city list from the one list', async () => {
  const { OUTSIDE_LABEL, cityList, elsewhereNote } = await import('../src/place.ts');
  const { identifyBlockedReason } = await appModule('blockedReason.ts');
  assert.equal(OUTSIDE_LABEL, 'Outside California');
  assert.equal(elsewhereNote(), "Outside San Francisco, Los Angeles and San Diego, Fixline names the problem and the city or county to report it to. It can't check for open reports or write one.");
  assert.equal(cityList('and'), 'San Francisco, Los Angeles and San Diego');
  assert.equal(cityList('or'), 'San Francisco, Los Angeles or San Diego');
  assert.equal(identifyBlockedReason({ hasPhoto: true, editing: false, locationKind: 'outside' }), 'Needs a location in California. Enter an address above.');
  const place = readFileSync(join(SRC, 'place.ts'), 'utf8');
  assert.match(place, /\$\{cityList\('and'\)\}/, 'the note builds its list from PLACE_CITIES');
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
  const away = fix(39.5296, -119.8138);
  assert.deepEqual(placeFix(away, true), { kind: 'outside', fix: away, phoneForPhoto: true });
});

test('the notes say when the phone stood in for the photo', () => {
  assert.equal(
    phoneForPhotoNote(),
    "This photo's location couldn't be read, so Fixline used your phone's. If you took the photo somewhere else, change the location.",
  );
  assert.equal(placedNote(placeFix(fix(37.7614, -122.4313))), null);
  assert.equal(placedNote(placeFix(fix(37.7614, -122.4313), true)), phoneForPhotoNote());
  assert.equal(placedNote(placeFix(fix(...RENO), true)), outsideNote('gps', true));
  assert.equal(placedNote(placeFix(fix(...RENO))), outsideNote('gps'));
  assert.equal(placedNote(placeFix(fix(39.2373, -123.15))), elsewhereNote(), 'Mendocino County: ready, with what Fixline cannot do there');
  assert.equal(placedNote(placeFix(fix(39.2373, -123.15), true)), `${phoneForPhotoNote()} ${elsewhereNote()}`, 'both notes, the phone one first');
  assert.equal(placedNote(placeFix(fix(39.2373, -123.15, 'photo'), true)), elsewhereNote());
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

test('the language chips stay two to a row until 1.75, then go one to a row, on Android\'s float scales too', () => {
  const code = capture();
  const scale = code.match(/const scale = [^;]*;/)?.[0];
  const width = code.match(/const chipWidth = [^;]*;/)?.[0];
  assert.ok(scale && width, 'no scale or chipWidth');
  const styles = { languageChipFull: 'full' };
  const chip = (fontScale) => new Function('fontScale', 'styles', `${scale} ${width} return chipWidth;`)(fontScale, styles);
  assert.equal(chip(1), null);
  assert.equal(chip(Math.fround(1.15)), null);
  assert.equal(chip(Math.fround(1.3)), null);
  assert.equal(chip(Math.fround(1.5)), null);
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

test('the readiness gate is California: a fix anywhere in it is ready and one past the state line is outside, and no screen asks /jurisdiction before Identify', () => {
  for (const [lat, lng, where] of [
    [37.8044, -122.2712, 'Oakland'],
    [36.7378, -119.7871, 'Fresno'],
    [34.0195, -118.4912, 'Santa Monica'],
    [32.6859, -117.1831, 'Coronado'],
  ]) {
    assert.equal(inCalifornia(lat, lng), true, where);
    assert.equal(placeFix(fix(lat, lng)).kind, 'ready', where);
    assert.equal(placeFix(fix(lat, lng, 'photo'), true).kind, 'ready', where);
  }
  for (const [lat, lng, where] of [[...RENO, 'Reno'], [38.9667745, -119.9442746, 'Stateline, Nevada'], [32.6927, -114.6277, 'Yuma'], [42.0526, -124.284, 'Brookings'], [0, 0, 'null island'], [Number.NaN, -122.43, 'no latitude']]) {
    assert.equal(placeFix(fix(lat, lng)).kind, 'outside', where);
  }
  assert.equal(placeFix(fix(32.5424, -117.03)).kind, 'ready', 'a point the San Diego outline takes in stays ready, though the server puts it in Mexico');
  const place = readFileSync(join(SRC, 'place.ts'), 'utf8');
  assert.match(place, /export const PLACE_CITIES: readonly PlaceCity\[\] = Object\.freeze\(\[\n {2}\{ id: 'sf', name: 'San Francisco', named: [^\n]+, contains: inSanFrancisco \},\n {2}\{ id: 'la', name: 'Los Angeles', named: [^\n]+, contains: inLosAngeles \},\n {2}\{ id: 'sd', name: 'San Diego', named: [^\n]+, contains: inSanDiego \},\n\]\);/);
  assert.match(place, /return \{ kind: cityAt\(fix\.lat, fix\.lng\) \|\| inCalifornia\(fix\.lat, fix\.lng\) \? 'ready' : 'outside', fix, phoneForPhoto \};/);
  const app = sources((path) => /\.tsx?$/.test(path) && !['place.ts', join('api', 'mock.ts')].includes(path));
  assert.doesNotMatch(app, /\binCalifornia\b/, 'only place.ts and the mock use the California outline');
  assert.doesNotMatch(sources((path) => path.endsWith('.tsx')), /\bgetJurisdiction\b/, 'the privacy policy says the location is sent when the resident taps Identify, so no screen asks for the city before');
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
  assert.match(coverage, /^const FIRST_CLASS: readonly \{ id: CityId; name: string; does: string \}\[\] = \[$/m);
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

const CITY_OUTLINES = { SAN_FRANCISCO: { geoid: '0667000', contains: 'inSanFrancisco' }, LOS_ANGELES: { geoid: '0644000', contains: 'inLosAngeles' }, SAN_DIEGO: { geoid: '0666000', contains: 'inSanDiego' } };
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
  assert.match(script, /^OUTLINES = \{"SAN_FRANCISCO": "0667000", "LOS_ANGELES": "0644000", "SAN_DIEGO": "0666000"\}$/m);
  assert.match(script, /^PRECISION = \{"SAN_FRANCISCO": \(0\.0, 6\)\}$/m, 'San Francisco is not simplified, so no neighbour is taken for it (#319)');
  const places = { SAN_FRANCISCO: 6, LOS_ANGELES: 4, SAN_DIEGO: 4 };
  const boxes = { SAN_FRANCISCO: [37.6, 38, -123.2, -122.2], LOS_ANGELES: [33.6, 34.4, -118.7, -118.1], SAN_DIEGO: [32.5, 33.2, -117.3, -116.5] };
  for (const name of Object.keys(CITY_OUTLINES)) {
    const block = outlineBlock(place, name);
    const vertices = [...block.matchAll(/\[(-?\d+(?:\.\d+)?), (-?\d+(?:\.\d+)?)\]/g)].map(([, lng, lat]) => [Number(lng), Number(lat)]);
    assert.equal(vertices.length, expected[name], `${name} vertex count`);
    const [south, north, west, east] = boxes[name];
    for (const [lng, lat] of vertices) {
      assert.ok(lat > south && lat < north && lng > west && lng < east, `${name} ${lng}, ${lat} stays near the city`);
      const rounded = new RegExp(`^-?\\d+(\\.\\d{1,${places[name]}})?$`);
      assert.ok(rounded.test(String(lng)) && rounded.test(String(lat)), `${name} rounds to ${places[name]} places`);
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

test('the city outlines agree with the cached CA boundary file: San Francisco everywhere, Los Angeles and San Diego everywhere but within 100 m of the city line (skips when the file is not cached)', async (t) => {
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
          if (name === 'SAN_FRANCISCO' || off > OUTLINE_TOLERANCE_M) wrong.push(`${lat.toFixed(4)}, ${lng.toFixed(4)} is ${Math.round(off)} m from the line`);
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
  'expo-location': 'export const Accuracy = { Balanced: 3, High: 4 }; export const geocodeAsync = (query) => globalThis.appStubs.geocodeAsync(query); export const reverseGeocodeAsync = (point) => globalThis.appStubs.reverseGeocodeAsync(point); export const getForegroundPermissionsAsync = () => (globalThis.appStubs.getForegroundPermissionsAsync ?? (async () => ({ status: "undetermined" })))(); export const getLastKnownPositionAsync = () => (globalThis.appStubs.getLastKnownPositionAsync ?? (async () => null))(); export const requestForegroundPermissionsAsync = () => (globalThis.appStubs.requestForegroundPermissionsAsync ?? (async () => { throw new Error("geocoding must never ask for location"); }))();',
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

const GEO = {
  MOUNTAIN_VIEW: geocoded(37.3893889, -122.0832101),
  OAKLAND: geocoded(37.8044, -122.2712),
  DALY_CITY: geocoded(37.6879, -122.4702),
  SANTA_MONICA: geocoded(34.0195, -118.4912),
  SACRAMENTO: geocoded(38.5816, -121.4944),
  CASTRO: geocoded(37.7614, -122.4313),
  NORTH_BEACH: geocoded(37.8024, -122.4058),
  LA_CITY_HALL: geocoded(34.0537, -118.2428),
  VAN_NUYS: geocoded(34.1867, -118.4487),
  SD_CITY_HALL: geocoded(32.7157, -117.1611),
  LA_JOLLA: geocoded(32.8328, -117.2713),
  SF_DEFAULT: geocoded(37.7749, -122.4194),
  LA_DEFAULT: geocoded(34.0522, -118.2437),
  SD_DEFAULT: geocoded(32.7157, -117.1611),
};

const typedFix = (place, address, city) => ({ lat: place.latitude, lng: place.longitude, accuracy: null, address, source: 'typed', ...(city ? { city } : {}) });

function geocoder(table, { reverse = {}, permission = 'undetermined', last = null } = {}) {
  const calls = { geocode: [], reverse: [], permission: 0, request: 0 };
  globalThis.appStubs = {
    geocodeAsync: async (query) => {
      calls.geocode.push(query);
      const answer = Object.hasOwn(table, query) ? table[query] : [];
      if (answer instanceof Error) throw answer;
      return typeof answer === 'function' ? answer() : answer;
    },
    reverseGeocodeAsync: async ({ latitude, longitude }) => {
      calls.reverse.push([latitude, longitude]);
      const city = reverse[`${latitude},${longitude}`];
      if (city instanceof Error) throw city;
      return city ? [typeof city === 'string' ? { city, region: 'CA' } : city] : [];
    },
    getForegroundPermissionsAsync: async () => {
      calls.permission += 1;
      return { status: permission };
    },
    getLastKnownPositionAsync: async () => last,
    requestForegroundPermissionsAsync: async () => {
      calls.request += 1;
      return { status: 'granted' };
    },
  };
  return calls;
}

const at = (place) => `${place.latitude},${place.longitude}`;

test('a typed address is offered in each enabled city that places it, one labelled row per city, then where the geocoder put it elsewhere in California, and is outside only when the resident named a place outside the state', async () => {
  const { geocodeAddress } = await appModule('location.ts');
  for (const place of [GEO.MOUNTAIN_VIEW, GEO.OAKLAND, GEO.DALY_CITY, GEO.SANTA_MONICA, GEO.SACRAMENTO]) {
    assert.equal(inSanFrancisco(place.latitude, place.longitude), false);
  }
  let calls = geocoder({ '2 Castro St': [GEO.MOUNTAIN_VIEW, GEO.CASTRO], '2 Castro St, San Francisco, CA': [GEO.CASTRO] });
  assert.deepEqual(await geocodeAddress('  2 Castro St  ', new Map()), [typedFix(GEO.CASTRO, '2 Castro St')], 'Mountain View comes first, but the San Francisco match is kept');
  assert.deepEqual(calls.geocode, ['2 Castro St', 'San Francisco, CA', '2 Castro St, Los Angeles, CA', '2 Castro St, San Diego, CA'], 'sent as typed first, then in each city the bare answer did not already place (round 9), with one SF fallback lookup');
  assert.equal(calls.request, 0, 'never asks for location');

  geocoder({ '1 Grant Ave': [GEO.OAKLAND, GEO.MOUNTAIN_VIEW, GEO.NORTH_BEACH, GEO.CASTRO] });
  assert.deepEqual(await geocodeAddress('1 Grant Ave', new Map()), [typedFix(GEO.NORTH_BEACH, '1 Grant Ave')], 'one row per city: the first in San Francisco');

  geocoder({ '200 N Spring St': [GEO.SANTA_MONICA, GEO.LA_CITY_HALL] });
  assert.deepEqual(await geocodeAddress('200 N Spring St', new Map()), [typedFix(GEO.LA_CITY_HALL, '200 N Spring St')]);

  geocoder({ '1200 Third Ave': [GEO.SD_CITY_HALL, GEO.CASTRO] });
  assert.deepEqual(await geocodeAddress('1200 Third Ave', new Map()), [typedFix(GEO.SD_CITY_HALL, '1200 Third Ave'), typedFix(GEO.CASTRO, '1200 Third Ave')], 'two cities, two rows, in the order the geocoder answers');

  const market = { '1 Market St': [GEO.NORTH_BEACH], '1 Market St, Los Angeles, CA': [GEO.LA_CITY_HALL] };
  calls = geocoder(market);
  assert.deepEqual(await geocodeAddress('1 Market St', new Map()), [typedFix(GEO.NORTH_BEACH, '1 Market St'), typedFix(GEO.LA_CITY_HALL, '1 Market St')], 'M1: with no phone city, every city is tried, so an LA resident also sees the LA row');
  calls = geocoder(market);
  assert.deepEqual(await geocodeAddress('1 Market St', new Map(), 'la'), [typedFix(GEO.LA_CITY_HALL, '1 Market St'), typedFix(GEO.NORTH_BEACH, '1 Market St')], "M1: the phone's city is offered first");
  assert.ok(!calls.geocode.includes('1 Market St, San Francisco, CA') && !calls.geocode.includes('1 Market St, San Diego, CA'), 'once the phone city or the address as typed places it, the other cities are not tried');
  calls = geocoder(market, { permission: 'granted', last: { coords: { latitude: 34.1867, longitude: -118.4487 } } });
  assert.deepEqual((await geocodeAddress('1 Market St', new Map()))[0], typedFix(GEO.LA_CITY_HALL, '1 Market St'), "with location already allowed and the last position in LA, LA comes first");
  assert.equal(calls.request, 0, 'the bias never asks for location');
  for (const permission of ['denied', 'undetermined']) {
    calls = geocoder(market, { permission, last: { coords: { latitude: 34.1867, longitude: -118.4487 } } });
    assert.deepEqual((await geocodeAddress('1 Market St', new Map()))[0], typedFix(GEO.NORTH_BEACH, '1 Market St'), `${permission}: no bias`);
    assert.equal(calls.request, 0);
  }
  calls = geocoder(market, { permission: 'granted', last: { coords: { latitude: 37.8044, longitude: -122.2712 } } });
  assert.deepEqual((await geocodeAddress('1 Market St', new Map()))[0], typedFix(GEO.NORTH_BEACH, '1 Market St'), 'a last position outside every city gives no bias');

  calls = geocoder({ '123 Broadway Oakland': [GEO.OAKLAND] }, { reverse: { [at(GEO.OAKLAND)]: 'Oakland' } });
  assert.deepEqual(await geocodeAddress('123 Broadway Oakland', new Map()), [typedFix(GEO.OAKLAND, '123 Broadway Oakland', 'Oakland')], 'the resident named Oakland, so Oakland is the only row');
  assert.deepEqual(calls.geocode, ['123 Broadway Oakland', 'Oakland, CA'], 'as typed, then the lookup of the city centre, and no try in the three cities');
  for (const text of ['123 Broadway Oakland.', '123 Broadway Oakland Apt 3', '123 Broadway, Oakland, Calif.', '123 Broadway Oakland CA 94607']) {
    geocoder({ [text]: [GEO.OAKLAND] }, { reverse: { [at(GEO.OAKLAND)]: 'Oakland' } });
    assert.deepEqual(await geocodeAddress(text, new Map()), [typedFix(GEO.OAKLAND, text, 'Oakland')], `${text}: a trailing period, unit, "Calif." or ZIP still names Oakland`);
  }
  geocoder({ '1 Santa Clara St San Jose': [GEO.MOUNTAIN_VIEW] }, { reverse: { [at(GEO.MOUNTAIN_VIEW)]: 'San José' } });
  calls = geocoder({ '1 Santa Clara St San Jose': [GEO.MOUNTAIN_VIEW] }, { reverse: { [at(GEO.MOUNTAIN_VIEW)]: 'San José' } });
  assert.deepEqual(await geocodeAddress('1 Santa Clara St San Jose', new Map()), [typedFix(GEO.MOUNTAIN_VIEW, '1 Santa Clara St San Jose', 'San José')]);
  assert.equal(calls.geocode.length, 2, 'San José and San Jose are the same name, so the three cities are not tried');
  calls = geocoder({ Oakland: [GEO.OAKLAND] }, { reverse: { [at(GEO.OAKLAND)]: 'Oakland' } });
  assert.equal(await geocodeAddress('Oakland', new Map()), 'place_only', "the bare word Oakland is a city's name, not an address");
  assert.deepEqual(calls.geocode, ['Oakland'], 'and nothing else is tried');

  calls = geocoder({ '2 Castro St': [GEO.MOUNTAIN_VIEW], '2 Castro St, San Francisco, CA': [GEO.CASTRO] }, { reverse: { [at(GEO.MOUNTAIN_VIEW)]: 'Mountain View' } });
  assert.deepEqual(await geocodeAddress('2 Castro St', new Map()), [typedFix(GEO.CASTRO, '2 Castro St'), typedFix(GEO.MOUNTAIN_VIEW, '2 Castro St', 'Mountain View')], 'the resident did not name Mountain View, so the three cities are tried first, and the Mountain View match follows under its own name');
  assert.deepEqual(calls.reverse, [[GEO.MOUNTAIN_VIEW.latitude, GEO.MOUNTAIN_VIEW.longitude]]);

  calls = geocoder({});
  assert.deepEqual(await geocodeAddress('123 Main St', new Map()), []);
  assert.deepEqual(calls.geocode, ['123 Main St', '123 Main St, San Francisco, CA', '123 Main St, Los Angeles, CA', '123 Main St, San Diego, CA']);

  geocoder({ '1 Main St': [GEO.MOUNTAIN_VIEW, GEO.OAKLAND, GEO.DALY_CITY, GEO.SANTA_MONICA] });
  assert.equal(await geocodeAddress('1 Main St', new Map()), 'unplaced', 'a match whose city the geocoder cannot name is not offered: every match shows its city');

  for (const text of ['1200 Sacramento St, Apt 3', '1200 Sacramento St #4', '1200 Sacramento St, Suite 200', '1200 Sacramento St Unit 5B']) {
    calls = geocoder({ [text]: [GEO.SACRAMENTO], '1200 Sacramento St, San Francisco, CA': [GEO.CASTRO] }, { reverse: { [at(GEO.SACRAMENTO)]: 'Sacramento' } });
    assert.deepEqual(await geocodeAddress(text, new Map()), [typedFix(GEO.CASTRO, text), typedFix(GEO.SACRAMENTO, text, 'Sacramento')], `M2: ${text}: a trailing unit is not the place, and its comma does not stop the city tries`);
    assert.ok(calls.geocode.includes('1200 Sacramento St, San Francisco, CA'), text);
  }
  calls = geocoder({ '1200 Sacramento St SF': [GEO.SACRAMENTO], '1200 Sacramento St, San Francisco, CA': [GEO.CASTRO] }, { reverse: { [at(GEO.SACRAMENTO)]: 'Sacramento' } });
  assert.deepEqual(await geocodeAddress('1200 Sacramento St SF', new Map()), [typedFix(GEO.CASTRO, '1200 Sacramento St SF')], 'M2: naming only SF still runs the SF try');
  assert.deepEqual(calls.geocode, ['1200 Sacramento St SF', '1200 Sacramento St, San Francisco, CA', 'San Francisco, CA'], 'the SF try with the abbreviation swapped for the city, never appended twice (round 9), then the SF fallback lookup');

  calls = geocoder({});
  assert.deepEqual(await geocodeAddress('123 Broadway, Oakland', new Map()), []);
  assert.deepEqual(calls.geocode, ['123 Broadway, Oakland'], 'a comma that is not a unit names a place, so no city is added');
  calls = geocoder({});
  await geocodeAddress('600 W Broadway San Diego', new Map());
  assert.deepEqual(calls.geocode, ['600 W Broadway San Diego'], 'an address that names a city in full is sent as typed, and the city is never appended again (round 9)');
  calls = geocoder({});
  await geocodeAddress('1 Main St San Diego Los Angeles', new Map());
  assert.deepEqual(calls.geocode, ['1 Main St San Diego Los Angeles'], 'naming two cities adds none');
  calls = geocoder({});
  await geocodeAddress('6300 La Jolla Blvd', new Map());
  assert.equal(calls.geocode.length, 4, '"La" in a street name is not Los Angeles');
  calls = geocoder({});
  await geocodeAddress('1 Grant Ave, SF', new Map());
  assert.deepEqual(calls.geocode, ['1 Grant Ave, SF', '1 Grant Ave, San Francisco, CA'], 'the SF abbreviation is swapped for the city');

  geocoder({ '2 Castro St': new Error('geocoder offline'), '2 Castro St, San Francisco, CA': new Error('geocoder offline') });
  assert.deepEqual(await geocodeAddress('2 Castro St', new Map()), [], 'a geocoder failure reads as not found');
  geocoder({ '2 Castro St': [GEO.MOUNTAIN_VIEW], '2 Castro St, San Francisco, CA': [GEO.CASTRO] }, { reverse: { [at(GEO.MOUNTAIN_VIEW)]: new Error('reverse offline') } });
  assert.deepEqual(await geocodeAddress('2 Castro St', new Map()), [typedFix(GEO.CASTRO, '2 Castro St')], 'a failed reverse lookup counts as not named');
});

test("a match at its city's own fallback point is dropped, as typed or tried, so junk text never files at City Hall (iOS evidence, M3)", async () => {
  const { geocodeAddress } = await appModule('location.ts');
  const DEFAULTS = { 'San Francisco, CA': [GEO.SF_DEFAULT], 'Los Angeles, CA': [GEO.LA_DEFAULT], 'San Diego, CA': [GEO.SD_DEFAULT] };
  const junk = 'Qqqq Zzzz 9999';
  let calls = geocoder({ ...DEFAULTS, [`${junk}, San Francisco, CA`]: [GEO.SF_DEFAULT], [`${junk}, Los Angeles, CA`]: [GEO.LA_DEFAULT], [`${junk}, San Diego, CA`]: [GEO.SD_DEFAULT] });
  const session = new Map();
  assert.deepEqual(await geocodeAddress(junk, session), [], 'junk text is not found in all three cities');
  assert.deepEqual(calls.geocode.filter((query) => Object.hasOwn(DEFAULTS, query)), ['San Francisco, CA', 'Los Angeles, CA', 'San Diego, CA'], 'the lookups send only the city name');
  assert.deepEqual(calls.geocode.filter((query) => query !== junk && !query.startsWith(`${junk}, `)), ['San Francisco, CA', 'Los Angeles, CA', 'San Diego, CA'], 'never what the resident typed');
  calls = geocoder({ ...DEFAULTS, [`${junk}, San Francisco, CA`]: [GEO.SF_DEFAULT] });
  await geocodeAddress(junk, session);
  assert.deepEqual(calls.geocode.filter((query) => Object.hasOwn(DEFAULTS, query)), [], 'a found fallback point is cached for the session');

  geocoder({ ...DEFAULTS, 'Qqqq Zzzz, Los Angeles': [GEO.LA_DEFAULT] });
  assert.deepEqual(await geocodeAddress('Qqqq Zzzz, Los Angeles', new Map()), [], 'M3: junk that names the city lands on its fallback point as typed and is dropped; with nothing else found it is not found (round 9, L-b)');
  geocoder({ ...DEFAULTS, 'Los Angeles City Hall': [GEO.LA_DEFAULT] });
  assert.deepEqual(await geocodeAddress('Los Angeles City Hall', new Map()), [], 'a real place at the fallback point is dropped as well (known limit), and reads as not found');
  geocoder({ ...DEFAULTS, '200 N Spring St': [GEO.LA_CITY_HALL] });
  assert.deepEqual(await geocodeAddress('200 N Spring St', new Map()), [typedFix(GEO.LA_CITY_HALL, '200 N Spring St')], 'City Hall, about 185 m from the fallback, is a real address');
  const NEAR = geocoded(GEO.LA_DEFAULT.latitude + 25 / 110540, GEO.LA_DEFAULT.longitude);
  geocoder({ ...DEFAULTS, 'Spring St, Los Angeles, CA': [NEAR] });
  assert.deepEqual(await geocodeAddress('Spring St', new Map()), [], 'a tried match 25 m from the fallback is the fallback (known limit: type the city)');

  geocoder({ [`${junk}, Los Angeles, CA`]: [GEO.LA_DEFAULT], 'Los Angeles, CA': new Error('geocoder offline') });
  assert.deepEqual(await geocodeAddress(junk, new Map()), [typedFix(GEO.LA_DEFAULT, junk)], 'a failed lookup keeps the result, as before');
  geocoder({ [`${junk}, Los Angeles, CA`]: [GEO.LA_DEFAULT] });
  assert.deepEqual(await geocodeAddress(junk, new Map()), [typedFix(GEO.LA_DEFAULT, junk)], 'a lookup with no answer keeps the result');
  geocoder({ [`${junk}, Los Angeles, CA`]: [GEO.LA_DEFAULT], 'Los Angeles, CA': [GEO.SF_DEFAULT] });
  assert.deepEqual(await geocodeAddress(junk, new Map()), [typedFix(GEO.LA_DEFAULT, junk)], 'a lookup outside its own city is not a fallback point');

  const realNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const retry = new Map();
    let lookups = 0;
    geocoder({ [`${junk}, Los Angeles, CA`]: [GEO.LA_DEFAULT], 'Los Angeles, CA': () => (lookups += 1, []) });
    await geocodeAddress(junk, retry);
    await geocodeAddress(junk, retry);
    assert.equal(lookups, 1, 'M4: an empty lookup is not repeated within the back-off');
    now += 61_000;
    await geocodeAddress(junk, retry);
    assert.equal(lookups, 2, 'M4: after 60 s it is tried again, since only a success is cached for the session');
    geocoder({ [`${junk}, Los Angeles, CA`]: [GEO.LA_DEFAULT], 'Los Angeles, CA': () => (lookups += 1, [GEO.LA_DEFAULT]) });
    now += 61_000;
    assert.deepEqual(await geocodeAddress(junk, retry), []);
    now += 3_600_000;
    await geocodeAddress(junk, retry);
    assert.equal(lookups, 3, 'a found point is kept for the session');
  } finally {
    Date.now = realNow;
  }
  const entry = readFileSync(join(SRC, 'components', 'AddressEntry.tsx'), 'utf8');
  assert.match(entry, /const found = await geocodeAddress\(query\);/, 'the app shares one session cache');
});

test('a pause costs at most 9 geocoder calls with a cold cache and 5 once the cities are cached, and 3 when the phone city places it (M4)', async () => {
  const { geocodeAddress } = await appModule('location.ts');
  const text = '9 Elm St';
  const table = {
    [text]: [GEO.MOUNTAIN_VIEW],
    [`${text}, San Francisco, CA`]: [GEO.CASTRO],
    [`${text}, Los Angeles, CA`]: [GEO.LA_CITY_HALL],
    [`${text}, San Diego, CA`]: [GEO.LA_JOLLA],
    'San Francisco, CA': [GEO.SF_DEFAULT],
    'Los Angeles, CA': [GEO.LA_DEFAULT],
    'San Diego, CA': [GEO.SD_DEFAULT],
  };
  const session = new Map();
  let calls = geocoder(table, { reverse: { [at(GEO.MOUNTAIN_VIEW)]: 'Mountain View' } });
  assert.deepEqual((await geocodeAddress(text, session)).map((row) => row.city ?? null), [null, null, null, 'Mountain View'], 'one row per city, then Mountain View');
  assert.equal(calls.geocode.length + calls.reverse.length, 9, 'cold: 1 as typed, 1 reverse, 3 city tries and 4 centre lookups');
  calls = geocoder(table, { reverse: { [at(GEO.MOUNTAIN_VIEW)]: 'Mountain View' } });
  await geocodeAddress(text, session);
  assert.equal(calls.geocode.length + calls.reverse.length, 5, 'warm: the fallback points are cached');
  calls = geocoder({ [`${text}, Los Angeles, CA`]: [GEO.LA_CITY_HALL], 'Los Angeles, CA': [GEO.LA_DEFAULT] });
  assert.deepEqual(await geocodeAddress(text, new Map(), 'la'), [typedFix(GEO.LA_CITY_HALL, text)]);
  assert.equal(calls.geocode.length + calls.reverse.length, 3, 'with a phone city: 1 as typed, 1 try and 1 fallback lookup');
  assert.match(readFileSync(join(SRC, 'components', 'AddressEntry.tsx'), 'utf8'), /const SEARCH_DELAY_MS = 700;/, 'a lookup runs only after a 700 ms pause');
});

test("a city's or county's name alone is refused, by the words and never by where the point falls; a landmark is accepted, inside the three cities and outside", async () => {
  const { geocodeAddress } = await appModule('location.ts');
  const NEEDLES = geocoded(34.8481, -114.6141);
  const CASTRO_VALLEY = geocoded(37.6941, -122.0864);
  for (const [text, place, named] of [
    ['Oakland', GEO.OAKLAND, { city: 'Oakland', subregion: 'Alameda County' }],
    ['oakland, ca', GEO.OAKLAND, { city: 'Oakland', subregion: 'Alameda County' }],
    ['Oakland CA 94607', GEO.OAKLAND, { city: 'Oakland', subregion: 'Alameda County' }],
    ['City of Oakland', GEO.OAKLAND, { city: 'Oakland', subregion: 'Alameda County' }],
    ['Needles', NEEDLES, { city: 'Needles', subregion: 'San Bernardino' }],
    ['San Bernardino County', NEEDLES, { city: 'Needles', subregion: 'San Bernardino' }],
    ['Alameda County', CASTRO_VALLEY, { city: null, subregion: 'Alameda County' }],
    ['Alameda County, California', CASTRO_VALLEY, { city: null, subregion: 'Alameda' }],
    ['County of Alameda', CASTRO_VALLEY, { city: null, subregion: 'Alameda County' }],
    ['San José', GEO.MOUNTAIN_VIEW, { city: 'San Jose', subregion: 'Santa Clara County' }],
    ['South San Francisco', GEO.DALY_CITY, { city: 'South San Francisco', subregion: 'San Mateo County' }],
    ['East Los Angeles', geocoded(34.0239, -118.172), { city: 'East Los Angeles', subregion: 'Los Angeles County' }],
    ['California', geocoded(36.7783, -119.4179), { city: null, subregion: 'Fresno County' }],
    ['94607', GEO.OAKLAND, { city: 'Oakland', subregion: 'Alameda County' }],
  ]) {
    const calls = geocoder({ [text]: [place] }, { reverse: { [at(place)]: named } });
    assert.equal(await geocodeAddress(text, new Map()), 'place_only', text);
    assert.deepEqual(calls.geocode, [text], `${text}: never tried in another city`);
  }
  for (const text of ['San Francisco County', 'Los Angeles County, CA', 'san diego county']) {
    const calls = geocoder({ [text]: [GEO.CASTRO] });
    assert.equal(await geocodeAddress(text, new Map()), 'place_only', text);
    assert.deepEqual(calls.geocode, [], `${text}: no query, as for the city name alone`);
  }
  const LAKE_MERRITT = geocoded(37.8025, -122.2586);
  const calls = geocoder({ 'Lake Merritt': [LAKE_MERRITT] }, { reverse: { [at(LAKE_MERRITT)]: { city: 'Oakland', subregion: 'Alameda County' } } });
  assert.deepEqual(await geocodeAddress('Lake Merritt', new Map()), [typedFix(LAKE_MERRITT, 'Lake Merritt', 'Oakland')]);
  assert.deepEqual(calls.geocode, ['Lake Merritt', 'Lake Merritt, San Francisco, CA', 'Lake Merritt, Los Angeles, CA', 'Lake Merritt, San Diego, CA', 'Oakland, CA'], 'the three cities are still tried first');
  geocoder({ 'Lake Merritt, Oakland': [LAKE_MERRITT] }, { reverse: { [at(LAKE_MERRITT)]: 'Oakland' } });
  assert.deepEqual(await geocodeAddress('Lake Merritt, Oakland', new Map()), [typedFix(LAKE_MERRITT, 'Lake Merritt, Oakland', 'Oakland')]);
  const DOLORES = geocoded(37.7596, -122.4269);
  const park = geocoder({ 'Dolores Park': [DOLORES] }, { reverse: { [at(DOLORES)]: 'San Francisco' } });
  assert.deepEqual((await geocodeAddress('Dolores Park', new Map()))[0], typedFix(DOLORES, 'Dolores Park'));
  assert.equal(park.reverse.length, 0, 'a landmark inside the three cities costs no extra lookup');
});

test("a match at the middle of a city elsewhere is not the problem's place, so an address the map service cannot find never lands on Oakland's centre", async () => {
  const { geocodeAddress } = await appModule('location.ts');
  const named = { reverse: { [at(GEO.OAKLAND)]: { city: 'Oakland', subregion: 'Alameda County' } } };
  geocoder({ '9999 Nowhere St, Oakland': [GEO.OAKLAND], 'Oakland, CA': [GEO.OAKLAND] }, named);
  assert.equal(await geocodeAddress('9999 Nowhere St, Oakland', new Map()), 'unplaced');
  geocoder({ 'Qqqq Zzzz 9999': [GEO.OAKLAND], 'Oakland, CA': [GEO.OAKLAND] }, named);
  assert.equal(await geocodeAddress('Qqqq Zzzz 9999', new Map()), 'unplaced');
  geocoder({ '9999 Nowhere St, Oakland': [GEO.OAKLAND], 'Oakland, CA': [GEO.LA_DEFAULT] }, named);
  assert.equal((await geocodeAddress('9999 Nowhere St, Oakland', new Map())).length, 1, 'a centre lookup that lands in one of the three cities is no centre of Oakland');
  const session = new Map();
  let calls = geocoder({ '1 Main St, Oakland': [geocoded(37.81, -122.28)], 'Oakland, CA': [GEO.OAKLAND] }, { reverse: { '37.81,-122.28': 'Oakland' } });
  await geocodeAddress('1 Main St, Oakland', session);
  await geocodeAddress('1 Main St, Oakland', session);
  assert.equal(calls.geocode.filter((query) => query === 'Oakland, CA').length, 1, 'the centre is looked up once a session, by name only');
});

test('a named place decides: a South San Francisco address is never offered in San Francisco, and a Los Angeles one stays in Los Angeles even beside a county address with a Los Angeles postal name', async () => {
  const { geocodeAddress } = await appModule('location.ts');
  const SOUTH = geocoded(37.6547, -122.4077);
  const EAST = geocoded(34.0239, -118.172);
  geocoder({ '400 Grand Ave, South San Francisco': [GEO.CASTRO, SOUTH] }, { reverse: { [at(SOUTH)]: 'South San Francisco' } });
  assert.deepEqual(await geocodeAddress('400 Grand Ave, South San Francisco', new Map()), [typedFix(SOUTH, '400 Grand Ave, South San Francisco', 'South San Francisco')]);
  geocoder({ '4801 E 3rd St, Los Angeles, CA 90022': [EAST] }, { reverse: { [at(EAST)]: { city: 'East Los Angeles', subregion: 'Los Angeles County' } } });
  assert.deepEqual(await geocodeAddress('4801 E 3rd St, Los Angeles, CA 90022', new Map()), [typedFix(EAST, '4801 E 3rd St, Los Angeles, CA 90022', 'East Los Angeles')], 'a county address with a Los Angeles postal name is offered under the name the map service gives');
  geocoder({ '200 N Spring St, Los Angeles': [GEO.LA_CITY_HALL, EAST] }, { reverse: { [at(EAST)]: { city: 'Los Angeles', subregion: 'Los Angeles County' } } });
  assert.deepEqual(await geocodeAddress('200 N Spring St, Los Angeles', new Map()), [typedFix(GEO.LA_CITY_HALL, '200 N Spring St, Los Angeles')], 'a Los Angeles match for a Los Angeles address stays the only row');
  geocoder({ '12 Mines Rd': [geocoded(37.55, -121.6)] }, { reverse: { '37.55,-121.6': { city: null, subregion: 'Alameda' } } });
  assert.deepEqual((await geocodeAddress('12 Mines Rd', new Map())).map((row) => row.city), ['Alameda County'], 'with no city, the match shows its county');
});

test('two lookups in flight share one city fallback lookup (Fable low on acbf7f8)', async () => {
  const { geocodeAddress } = await appModule('location.ts');
  let release;
  const late = new Promise((resolve) => {
    release = resolve;
  });
  const calls = geocoder({
    'Los Angeles, CA': async () => {
      await late;
      return [GEO.LA_DEFAULT];
    },
    '200 N Spring St, Los Angeles, CA': [GEO.LA_CITY_HALL],
    '201 N Spring St, Los Angeles, CA': [GEO.LA_CITY_HALL],
  });
  const session = new Map();
  const first = geocodeAddress('200 N Spring St', session);
  const second = geocodeAddress('201 N Spring St', session);
  for (let i = 0; i < 40; i += 1) await new Promise((resolve) => setImmediate(resolve));
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.deepEqual(calls.geocode.filter((query) => query === 'Los Angeles, CA'), ['Los Angeles, CA'], 'two typing pauses in flight send one city lookup');
  assert.equal(a.length, 1);
  assert.equal(b.length, 1);
});

test('a city fallback lookup that never answers times out and keeps the result', async (t) => {
  const { geocodeAddress } = await appModule('location.ts');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  geocoder({ 'Los Angeles, CA': () => new Promise(() => {}), 'Qqqq Zzzz 9999, Los Angeles, CA': [GEO.LA_DEFAULT] });
  const answer = geocodeAddress('Qqqq Zzzz 9999', new Map());
  for (let i = 0; i < 40; i += 1) await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(5_000);
  assert.deepEqual(await answer, [typedFix(GEO.LA_DEFAULT, 'Qqqq Zzzz 9999')], 'a lookup that times out keeps the result, as before');
  const location = readFileSync(join(SRC, 'location.ts'), 'utf8');
  assert.match(location, /^const FALLBACK_LOOKUP_MS = 5_000;$/m, 'no longer than the jurisdiction lookup timeout');
  assert.match(location, /^const FALLBACK_RETRY_MS = 60_000;$/m);
  assert.match(location, /await settleWithin\(Location\.geocodeAsync\(`\$\{city\.name\}, CA`\), FALLBACK_LOOKUP_MS\)/, 'only the city name, with a timeout');
  assert.match(location, /^const CITY_FALLBACKS = new Map<string, Fallback>\(\);$/m, 'the cache lives in memory only');
  assert.doesNotMatch(location, /AsyncStorage|SecureStore|FileSystem|Paths\./, 'nothing is persisted');
});

test('an SF street named after a place is not naming that place: the SF match is offered, never an outside line', async () => {
  const { geocodeAddress } = await appModule('location.ts');
  for (const [address, city, namesake] of [
    ['2000 Sacramento St', 'Sacramento', GEO.SACRAMENTO],
    ['1500 California St', 'California', geocoded(36.7783, -119.4179)],
    ['500 San Jose Ave', 'San Jose', geocoded(37.3382, -121.8863)],
    ['100 Alameda St', 'Alameda', geocoded(37.7652, -122.2416)],
    ['50 Berkeley Way', 'Berkeley', geocoded(37.8715, -122.273)],
    ['1000 Geneva Ave', 'Geneva', geocoded(46.2044, 6.1432)],
    ['200 Brazil Ave', 'Brazil', geocoded(-15.7939, -47.8828)],
    ['300 Monterey Blvd', 'Monterey', geocoded(36.6002, -121.8947)],
    ['500 Oakland Ave', 'Oakland', GEO.OAKLAND],
  ]) {
    const calls = geocoder({ [address]: [namesake], [`${address}, San Francisco, CA`]: [GEO.CASTRO] }, { reverse: { [at(namesake)]: city } });
    const found = await geocodeAddress(address, new Map());
    assert.notEqual(found, 'outside', `${address}: a street named after ${city} must not read as outside`);
    const rest = inCalifornia(namesake.latitude, namesake.longitude) ? [typedFix(namesake, address, city)] : [];
    assert.deepEqual(found, [typedFix(GEO.CASTRO, address), ...rest], `${address}: San Francisco first, then the namesake if it is in California`);
    assert.ok(calls.geocode.includes(`${address}, San Francisco, CA`), `${address}: the SF suffix runs`);
  }
  for (const [address, city, place] of [
    ['123 Broadway Oakland', 'Oakland', GEO.OAKLAND],
    ['1 Capitol Mall Sacramento', 'Sacramento', GEO.SACRAMENTO],
  ]) {
    const calls = geocoder({ [address]: [place] }, { reverse: { [at(place)]: city } });
    assert.deepEqual(await geocodeAddress(address, new Map()), [typedFix(place, address, city)], address);
    assert.deepEqual(calls.geocode, [address, `${city}, CA`], `${address}: no city tries`);
  }
});

test('an address found only outside California is outside only when named; otherwise it is unplaced, with its own line', async () => {
  const { geocodeAddress } = await appModule('location.ts');
  geocoder({ 'Qqqq Zzzz 9999': [geocoded(39.5296, -119.8138)] }, { reverse: { '39.5296,-119.8138': 'Reno' } });
  assert.equal(await geocodeAddress('Qqqq Zzzz 9999', new Map()), 'unplaced');
  geocoder({ '123 Virginia St Reno': [geocoded(39.5296, -119.8138)] }, { reverse: { '39.5296,-119.8138': 'Reno' } });
  assert.equal(await geocodeAddress('123 Virginia St Reno', new Map()), 'outside');
  geocoder({});
  assert.deepEqual(await geocodeAddress('Qqqq Zzzz 9999', new Map()), []);
});

test('round 8: a named city keeps only the tried matches inside it, and an address that names a city gets the short not-found line', async () => {
  const { geocodeAddress } = await appModule('location.ts');
  const { addressUnplacedText } = await import('../src/place.ts');
  let calls = geocoder({ '500 Main St, San Francisco, CA': [GEO.LA_CITY_HALL] });
  assert.deepEqual(await geocodeAddress('500 Main St SF', new Map()), [], '"500 Main St SF" can never offer an LA row');
  assert.deepEqual(calls.geocode, ['500 Main St SF', '500 Main St, San Francisco, CA']);
  geocoder({ '500 Main St, San Francisco, CA': [GEO.LA_CITY_HALL, GEO.CASTRO] });
  assert.deepEqual(await geocodeAddress('500 Main St SF', new Map()), [typedFix(GEO.CASTRO, '500 Main St SF')], 'only the SF match is kept');
  calls = geocoder({ '9 Elm St, San Francisco, CA': [GEO.LA_CITY_HALL], '9 Elm St, Los Angeles, CA': [GEO.LA_JOLLA] });
  assert.deepEqual(await geocodeAddress('9 Elm St', new Map()), [], 'each city try keeps only matches inside that city');
  assert.equal(addressUnplacedText('Qqqq Zzzz 9999'), "Fixline couldn't find Qqqq Zzzz 9999 in California. Check the spelling, or add the city.");
  for (const query of ['Qqqq Zzzz, Los Angeles', '200 N Spring St, Los Angeles', 'Qqqq St SF', '600 W Broadway San Diego']) {
    assert.equal(addressUnplacedText(query), `Fixline couldn't find ${query}. Check the spelling.`, `${query}: it already names the city`);
  }
});

test('round 9: a unit keyword must be a whole word, so street names that start like one stay whole', async () => {
  const { withoutUnit } = await import('../src/place.ts');
  const { geocodeAddress } = await appModule('location.ts');
  for (const street of ['2000 Steiner', '2000 Florida', '700 Flower', 'Filbert Steps', '100 Stevenson St', '1 Steuart St', '50 Sterling St', '9 Flood Ave', '2000 Steiner St']) {
    assert.equal(withoutUnit(street), street, `${street} is a street, not a unit`);
  }
  for (const [text, core] of [['1200 Sacramento St Apt3', '1200 Sacramento St'], ['1200 Sacramento St, Apt 3', '1200 Sacramento St'], ['1200 Sacramento St Ste. 5', '1200 Sacramento St'], ['1200 Sacramento St, Fl 2', '1200 Sacramento St'], ['1200 Sacramento St #4', '1200 Sacramento St']]) {
    assert.equal(withoutUnit(text), core, text);
  }
  const calls = geocoder({});
  await geocodeAddress('2000 Steiner', new Map());
  assert.deepEqual(calls.geocode, ['2000 Steiner', '2000 Steiner, San Francisco, CA', '2000 Steiner, Los Angeles, CA', '2000 Steiner, San Diego, CA'], 'never "2000, San Francisco, CA"');
  geocoder({ '1 Market St, Apt 3': [GEO.NORTH_BEACH], '1 Market St, Los Angeles, CA': [GEO.LA_CITY_HALL] }, { permission: 'granted', last: { coords: { latitude: 34.1867, longitude: -118.4487 } } });
  assert.deepEqual((await geocodeAddress('1 Market St, Apt 3', new Map()))[0], typedFix(GEO.LA_CITY_HALL, '1 Market St, Apt 3'), 'mutant U2: an address whose only comma is its unit still gets the phone city first');
});

test('lastPartIs: a city was typed only when it is the whole part after the last comma, leaving out a unit, the state and a ZIP code', async () => {
  const { lastPartIs } = await import('../src/place.ts');
  for (const [text, place] of [
    ['Lake Merritt, Oakland', 'Oakland'],
    ['1 Main St, Oakland CA 94612', 'Oakland'],
    ['1 Main St, Oakland, CA 94612', 'Oakland'],
    ['1 Main St, OAKLAND, California, USA', 'Oakland'],
    ['1 Main St, Oakland, Apt 4', 'Oakland'],
    ['1 Main St, St Helena', 'St. Helena'],
    ['1 Main St, La Canada Flintridge', 'La Cañada Flintridge'],
    ['200 Grand Ave, South San Francisco', 'South San Francisco'],
    ['673 Grove Way, Alameda County', 'Alameda County'],
  ]) {
    assert.equal(lastPartIs(text, place), true, `${text}: ${place}`);
  }
  for (const [text, place] of [
    ['200 Grand Ave, South San Francisco', 'San Francisco'],
    ['4801 E 3rd St, East Los Angeles', 'Los Angeles'],
    ['100 Citrus Ave, West Covina', 'Covina'],
    ['1700 7th St, West Oakland', 'Oakland'],
    ['673 Grove Way, Alameda County', 'Alameda'],
    ['1500 Camino Del Mar', 'Del Mar'],
    ['2000 Sacramento', 'Sacramento'],
    ['1 Main St Oakland', 'Oakland'],
    ['Oakland', 'Oakland'],
    ['Oakland, CA', 'Oakland'],
    ['Oakland, 1 Main St', 'Oakland'],
    ['12 Main St, Oakland, Alameda', 'Oakland'],
    ['Lake Merritt', ''],
    ['', 'Oakland'],
  ]) {
    assert.equal(lastPartIs(text, place), false, `${text}: ${place}`);
  }
});

test('round 9: a city the bare answer already placed is not tried again, a city the text names is never appended, and the budgets hold', async () => {
  const { geocodeAddress } = await appModule('location.ts');
  const market = { '1 Market St': [GEO.NORTH_BEACH], 'San Francisco, CA': [GEO.SF_DEFAULT], 'Los Angeles, CA': [GEO.LA_DEFAULT], 'San Diego, CA': [GEO.SD_DEFAULT], '1 Market St, Los Angeles, CA': [GEO.LA_CITY_HALL], '1 Market St, San Diego, CA': [GEO.LA_JOLLA] };
  const session = new Map();
  let calls = geocoder(market);
  assert.equal((await geocodeAddress('1 Market St', session)).length, 3);
  assert.ok(!calls.geocode.includes('1 Market St, San Francisco, CA'), 'the bare answer already placed it in SF');
  assert.equal(calls.geocode.length + calls.reverse.length, 6, 'cold, bare answer in SF: 1 as typed, 2 city tries, 3 fallback lookups');
  calls = geocoder(market);
  await geocodeAddress('1 Market St', session);
  assert.equal(calls.geocode.length + calls.reverse.length, 3, 'warm: 1 as typed and 2 city tries');
  calls = geocoder({});
  await geocodeAddress('1 Grant Ave, San Francisco', new Map());
  assert.deepEqual(calls.geocode, ['1 Grant Ave, San Francisco'], 'SF named in full: no "San Francisco, San Francisco, CA"');
  calls = geocoder({});
  await geocodeAddress('1 Grant Ave Apt 2 SF', new Map());
  assert.deepEqual(calls.geocode, ['1 Grant Ave Apt 2 SF', '1 Grant Ave Apt 2, San Francisco, CA'], 'the short name is swapped for the city wherever it sits');
  calls = geocoder({ 'Qqqq Zzzz, Los Angeles': [GEO.LA_DEFAULT], 'Los Angeles, CA': [GEO.LA_DEFAULT] });
  assert.deepEqual(await geocodeAddress('Qqqq Zzzz, Los Angeles', new Map()), []);
  assert.deepEqual(calls.geocode, ['Qqqq Zzzz, Los Angeles', 'Los Angeles, CA'], 'no "Qqqq Zzzz, Los Angeles, Los Angeles, CA"');
  geocoder({ 'Qqqq Zzzz 9999': [geocoded(39.5296, -119.8138)] }, { reverse: { '39.5296,-119.8138': 'Reno' } });
  assert.equal(await geocodeAddress('Qqqq Zzzz 9999', new Map()), 'unplaced', 'found only outside the cities, unnamed: unplaced');
  geocoder({ 'Qqqq Zzzz 9999': [GEO.SF_DEFAULT], 'San Francisco, CA': [GEO.SF_DEFAULT] });
  assert.deepEqual(await geocodeAddress('Qqqq Zzzz 9999', new Map()), [], 'L-b: every in-city answer dropped as a centroid reads as not found, not unplaced');
});

test('round 9 (Fable MEDIUM): a city name counts as the city only at the end, so a street named after a city still gets that city try', async () => {
  const { geocodeAddress } = await appModule('location.ts');
  let calls = geocoder({ '100 N Los Angeles St, Los Angeles, CA': [GEO.LA_CITY_HALL] });
  assert.deepEqual(await geocodeAddress('100 N Los Angeles St', new Map()), [typedFix(GEO.LA_CITY_HALL, '100 N Los Angeles St')], 'a bare miss tries LA and offers the LA match');
  assert.deepEqual(calls.geocode, ['100 N Los Angeles St', '100 N Los Angeles St, Los Angeles, CA', 'Los Angeles, CA'], 'one LA try, its fallback lookup, nothing else');
  calls = geocoder({ '2400 San Diego Ave': [geocoded(39.5296, -119.8138)], '2400 San Diego Ave, San Diego, CA': [GEO.LA_JOLLA] }, { reverse: { '39.5296,-119.8138': 'Reno' } });
  assert.deepEqual(await geocodeAddress('2400 San Diego Ave', new Map()), [typedFix(GEO.LA_JOLLA, '2400 San Diego Ave')], 'answered elsewhere, it tries SD and offers the SD match, never unplaced');
  assert.deepEqual(calls.geocode, ['2400 San Diego Ave', '2400 San Diego Ave, San Diego, CA', 'San Diego, CA']);
  calls = geocoder({ '123 Main St, Los Angeles': [GEO.LA_CITY_HALL] });
  assert.deepEqual(await geocodeAddress('123 Main St, Los Angeles', new Map()), [typedFix(GEO.LA_CITY_HALL, '123 Main St, Los Angeles')]);
  assert.deepEqual(calls.geocode, ['123 Main St, Los Angeles', 'Los Angeles, CA'], 'a trailing city is never appended again');
  for (const text of ['123 Main St, Los Angeles', '123 Main St Los Angeles CA 90012', '1 San Diego Ave, Los Angeles', '100 N Los Angeles St, Los Angeles']) {
    calls = geocoder({});
    await geocodeAddress(text, new Map());
    assert.deepEqual(calls.geocode, [text], `${text}: a bare miss adds no try when the text ends with its city`);
  }
  calls = geocoder({});
  await geocodeAddress('1 San Francisco St SF', new Map());
  assert.deepEqual(calls.geocode, ['1 San Francisco St SF', '1 San Francisco St, San Francisco, CA'], 'the short name goes, a street named after the city stays');
});

async function entryNotFoundText() {
  const texts = await import('../src/a11yText.ts');
  const place = await import('../src/place.ts');
  const text = readFileSync(join(SRC, 'components', 'AddressEntry.tsx'), 'utf8');
  const file = ts.createSourceFile('AddressEntry.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const pick = (name) => {
    const find = (node) => (ts.isFunctionDeclaration(node) && node.name?.text === name ? node : ts.forEachChild(node, find));
    const node = find(file);
    assert.ok(node, `AddressEntry has ${name}`);
    return ts.transpile(node.getText(file), { target: ts.ScriptTarget.ES2022 });
  };
  return new Function('trailingCity', 'endsWithPlace', 'onlyCityName', 'matchesText', 'addressUnplacedText', 'addressCityOnlyText', `${pick('offersTyped')}\n${pick('notFoundText')}\nreturn Object.assign(notFoundText, { offersTyped });`)(place.trailingCity, place.endsWithPlace, place.onlyCityName, texts.matchesText, place.addressUnplacedText, place.addressCityOnlyText);
}

test('round 12 (design): a city name alone, or SF alone, sends no query and reads "Enter a street address in {City}, not just the city." in the row and the speech', async () => {
  const place = await import('../src/place.ts');
  const texts = await import('../src/a11yText.ts');
  const { geocodeAddress } = await appModule('location.ts');
  const notFoundText = await entryNotFoundText();
  for (const [text, city] of [
    ['San Francisco', 'San Francisco'],
    ['san francisco, ca 94103', 'San Francisco'],
    ['SF', 'San Francisco'],
    ['SF, CA', 'San Francisco'],
    ['San Francisco CA USA', 'San Francisco'],
    ['Los Angeles', 'Los Angeles'],
    ['Los Angeles, CA', 'Los Angeles'],
    ['Los Angeles 90012', 'Los Angeles'],
    ['San Diego', 'San Diego'],
    ['san diego ca', 'San Diego'],
  ]) {
    const calls = geocoder({ [text]: [GEO.LA_DEFAULT], 'Los Angeles, CA': [GEO.LA_DEFAULT] });
    assert.deepEqual(await geocodeAddress(text, new Map()), [], text);
    assert.deepEqual(calls.geocode, [], `${text}: 0 geocoder calls`);
    assert.equal(calls.reverse.length + calls.permission, 0, text);
    assert.equal(notFoundText(text), `Enter a street address in ${city}, not just the city.`, `${text}: design's line names the city, never the typed text`);
    assert.equal(notFoundText.offersTyped(text), false, `${text}: no use-as-typed row beside it`);
    assert.equal(place.onlyCityName(text)?.name, city, text);
    assert.equal(place.addressCityOnlyText(place.onlyCityName(text)), `Enter a street address in ${city}, not just the city.`, text);
  }
  for (const text of ['1 Los Angeles', 'Los Angeles St', 'East Los Angeles', 'Los Angeles City Hall', 'San Diego Ave', 'South San Francisco', 'San Diego Country Estates', 'SF Giants', 'SF State', 'LA', 'LA, CA', '1 Grant Ave, San Francisco', '1200 Sacramento St SF', 'Qqqq Zzzz 9999']) {
    assert.equal(place.onlyCityName(text), null, `${text} is more than a city name`);
  }
  for (const text of ['Los Angeles St', 'San Diego Ave', 'East Los Angeles', 'South San Francisco', 'San Diego Country Estates', 'SF Giants', 'SF State', 'LA, CA']) {
    const calls = geocoder({});
    await geocodeAddress(text, new Map());
    assert.equal(calls.geocode[0], text, `${text}: still sent as typed`);
  }
  assert.equal(notFoundText('1 Grant Ave, San Francisco'), texts.matchesText(0), 'unchanged: an SF street with its city offers use as typed');
  assert.deepEqual(['1 Grant Ave, San Francisco', '3601 Lyon St', '1200 Sacramento St SF', '200 N Spring St, Los Angeles', 'SF Giants'].map(notFoundText.offersTyped), [true, true, true, false, true], 'the use-as-typed row is unchanged for streets');
  assert.equal(notFoundText('3601 Lyon St'), texts.matchesText(0), 'unchanged: unnamed text offers use as typed');
  assert.equal(notFoundText('Qqqq Zzzz, Los Angeles'), "Fixline couldn't find Qqqq Zzzz, Los Angeles. Check the spelling.", 'unchanged: a named city with junk keeps its line');
  assert.equal(notFoundText('200 N Spring St, Los Angeles'), place.addressUnplacedText('200 N Spring St, Los Angeles'));
  assert.equal(place.addressUnplacedText('Qqqq Zzzz 9999'), "Fixline couldn't find Qqqq Zzzz 9999 in California. Check the spelling, or add the city.", 'unchanged: the unplaced line for unnamed text');
  assert.equal(place.trailingCity('Los Angeles')?.id, 'la');
  assert.equal(place.endsWithCity('San Diego, CA'), true);
  const location = readFileSync(join(SRC, 'location.ts'), 'utf8').replace(/\s+/g, ' ');
  assert.match(location, /const core = withoutUnit\(address\); if \(onlyCityName\(core\)\) \{ return \[\]; \} if \(onlyCountyName\(core\)\) \{ return 'place_only'; \} const open =/, 'before any query, the permission read included');
  const placeCode = readFileSync(join(SRC, 'place.ts'), 'utf8').replace(/\s+/g, ' ');
  assert.match(placeCode, /export function addressUnplacedText\(query: string\) \{ .*? \} export function addressCityOnlyText\(city: PlaceCity\) \{ return `Enter a street address in \$\{city\.name\}, not just the city\.`; \}/, "defined beside addressUnplacedText, from the city's display name");
  const entry = readFileSync(join(SRC, 'components', 'AddressEntry.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(entry, /function notFoundText\(query: string\) \{ const city = onlyCityName\(query\); return city \? addressCityOnlyText\(city\) : offersTyped\(query\) \? matchesText\(0\) : addressUnplacedText\(query\); \}/);
  assert.match(entry, /\} else if \(Platform\.OS === 'ios' && search\.kind === 'not_found'\) \{ announce\(notFoundText\(search\.query\)\); \}/, 'iOS speaks notFoundText');
  assert.match(entry, /\{current\.kind === 'unplaced' \|\| \(current\.kind === 'not_found' && !typedOnly\) \? \( <Text style=\{\[type\.body, styles\.result\]\}>\{current\.kind === 'unplaced' \? addressUnplacedText\(current\.query\) : notFoundText\(current\.query\)\}<\/Text> \) : null\}/, 'and the not-found row shows the same notFoundText, so the row text equals the speech');
  assert.match(entry, /\} else if \(Platform\.OS === 'ios' && search\.kind === 'unplaced'\) \{ announce\(addressUnplacedText\(search\.query\)\); \}/, 'the unplaced row and its speech share addressUnplacedText');
});

test('round 11: probe (a) end to end, nothing as typed and every city try at its own fallback point is not found, with the SF "use as typed" offer', async () => {
  const { geocodeAddress } = await appModule('location.ts');
  const { matchesText } = await import('../src/a11yText.ts');
  const notFoundText = await entryNotFoundText();
  const junk = 'Qqqq Zzzz 9999';
  const calls = geocoder({
    'San Francisco, CA': [GEO.SF_DEFAULT],
    'Los Angeles, CA': [GEO.LA_DEFAULT],
    'San Diego, CA': [GEO.SD_DEFAULT],
    [`${junk}, San Francisco, CA`]: [GEO.SF_DEFAULT],
    [`${junk}, Los Angeles, CA`]: [GEO.LA_DEFAULT],
    [`${junk}, San Diego, CA`]: [GEO.SD_DEFAULT],
  });
  assert.deepEqual(await geocodeAddress(junk, new Map()), [], 'not unplaced: nothing was found outside the cities');
  assert.deepEqual(calls.geocode, [junk, `${junk}, San Francisco, CA`, 'San Francisco, CA', `${junk}, Los Angeles, CA`, 'Los Angeles, CA', `${junk}, San Diego, CA`, 'San Diego, CA']);
  assert.equal(notFoundText(junk), matchesText(0), 'so the row is the SF "use as typed" offer and iOS says so');
});

test('round 9: a not-found answer is spoken as the line it shows, the SF offer only when it is shown', async () => {
  const texts = await import('../src/a11yText.ts');
  const place = await import('../src/place.ts');
  const text = readFileSync(join(SRC, 'components', 'AddressEntry.tsx'), 'utf8');
  const notFoundText = await entryNotFoundText();
  assert.equal(notFoundText('3601 Lyon St'), texts.matchesText(0), 'an SF or unnamed address offers use as typed, so iOS says so');
  assert.equal(notFoundText('1 Grant Ave, San Francisco'), texts.matchesText(0));
  assert.equal(notFoundText('200 N Spring St, Los Angeles'), place.addressUnplacedText('200 N Spring St, Los Angeles'), 'an LA address gets the line it shows, never the SF offer');
  const code = text.replace(/\s+/g, ' ');
  assert.match(code, /\} else if \(Platform\.OS === 'ios' && search\.kind === 'not_found'\) \{ announce\(notFoundText\(search\.query\)\); \}/);
  assert.match(code, /function notFoundText\(query: string\) \{ const city = onlyCityName\(query\); return city \? addressCityOnlyText\(city\) : offersTyped\(query\) \? matchesText\(0\) : addressUnplacedText\(query\); \}/);
  assert.match(code, /const typedOnly = current\?\.kind === 'not_found' && offersTyped\(current\.query\);/, 'the row and the speech come from one rule');
  assert.doesNotMatch(code, /announce\(matchesText\(0\)\)/, 'never the SF offer for every not found');
});

test('round 9: a /context answer with no jurisdiction for a point outside SF is SF data, so its nearby and fix-time rows never show (L-f)', async () => {
  const S = await appModule('cityService.ts');
  const v1 = { label: 'graffiti', nearby_open: [{ service_request_id: '101' }], nearby_checked: true, fix_time: { median_days: 2 } };
  assert.equal(S.contextFits(v1, { lat: 34.1867, lng: -118.4487 }), false, 'an LA point with a v1 SF body');
  assert.equal(S.contextFits(v1, { lat: 32.8328, lng: -117.2713 }), false);
  assert.equal(S.contextFits(v1, { lat: 37.7614, lng: -122.4313 }), true, 'an SF point with v1 data is SF data');
  assert.equal(S.contextFits({ ...v1, jurisdiction: { id: 'la', kind: 'adapter_city', name: 'Los Angeles', county: 'Los Angeles', near_boundary: false } }, { lat: 34.1867, lng: -118.4487 }), true, 'the server named the city');
  assert.equal(S.contextFits(v1, { lat: 34.0922, lng: -117.435 }), false, 'a point outside every city: not SF data either');
  assert.equal(S.contextFits(v1, null), true, 'no point: v1 as before');
  assert.equal(S.contextFits({ ...v1, jurisdiction: null }, { lat: 37.7614, lng: -122.4313 }), true);
  const result = readFileSync(join(SRC, 'app', 'result.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(result, /const fits = contextFits\(result, location\); const known = fits \? answerFor\(result\) : null; setContext\(known\); const unavailable = \(failed: boolean\) => \(!refused && offersReport\(known, location\) \? null : noReportText\(known, location, failed\)\); const settle = [^;]*; if \(fits && noLiveCheck\(result\)\) \{ .*? \} else if \(!fits \|\| result\.nearby_checked === false\) \{/, 'a misfit body is kept out of state and reads as an unchecked duplicate check, never as "no check" (S4)');
  assert.match(result, /\{location && context && \(contextState === 'ready' \|\| contextState === 'none' \|\| context\.fix_time\) \? \(/, 'the nearby and fix-time rows need the context, which a misfit never sets');
  assert.match(result, /const nearest = closest\(context\?\.nearby_open \?\? \[\]\);/, 'nor can a misfit name an SF case in the report');
  assert.match(result, /\.\.\.\(context\?\.nearby_checked \? \{ city_open_nearby: context\.nearby_open\.length \} : \{\}\),/, 'nor count SF cases on the map');
});

test('trailing words name a city only after the street, so "use as typed" is never offered for an address that names LA or SD (L2)', async () => {
  const { trailingCity, withoutUnit } = await import('../src/place.ts');
  for (const [text, id] of [
    ['200 N Spring St, Los Angeles', 'la'],
    ['200 N Spring St Los Angeles CA 90012', 'la'],
    ['600 W Broadway, San Diego, Calif.', 'sd'],
    ['1 Grant Ave, San Francisco', 'sf'],
    ['3601 Lyon St', null],
    ['Los Angeles', 'la'],
    ['500 Los Angeles St', null],
  ]) {
    assert.equal(trailingCity(text)?.id ?? null, id, text);
  }
  assert.equal(withoutUnit('1200 Sacramento St, Apt 3'), '1200 Sacramento St');
  assert.equal(withoutUnit('1200 Sacramento St #4'), '1200 Sacramento St');
  assert.equal(withoutUnit('1200 Sacramento St, Ste. 5'), '1200 Sacramento St');
  assert.equal(withoutUnit('1200 Sacramento St'), '1200 Sacramento St');
  const code = readFileSync(join(SRC, 'components', 'AddressEntry.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(code, /function offersTyped\(query: string\) \{ const other = trailingCity\(query\); return !onlyCityName\(query\) && \(!other \|\| other\.id === 'sf'\); \}/);
  assert.match(code, /const typedOnly = current\?\.kind === 'not_found' && offersTyped\(current\.query\);/);
  assert.equal(code.split('use as typed').length - 1, 1, 'the "use as typed" row is drawn in one place');
  assert.match(code, /\{typedOnly && confirming !== current\.query \? \( <Pressable/, 'and only for a not_found answer that names no LA or SD');
  assert.match(code, /\{typedOnly && confirming === current\.query \? \( <View style=\{styles\.confirm\}>/);
  assert.match(code, /\{current\.kind === 'unplaced' \|\| \(current\.kind === 'not_found' && !typedOnly\) \? \( <Text style=\{\[type\.body, styles\.result\]\}>\{current\.kind === 'unplaced' \? addressUnplacedText\(current\.query\) : notFoundText\(current\.query\)\}<\/Text> \) : null\}/, 'an LA or SD address the geocoder cannot find gets the check-the-spelling line, never the SF question');
});

test('mutants: the SD hole stays out, and the outline blocks in place.ts match the sha256 the build script pins, without the boundary file', async () => {
  const { createHash } = await import('node:crypto');
  const { inSanDiego } = await import('../src/place.ts');
  assert.equal(inSanDiego(32.896, -117.111), false, 'the unincorporated island inside San Diego (ring 4) is not the city');
  assert.equal(inSanDiego(32.9005, -117.111), true, 'just north of it is');
  const place = readFileSync(join(SRC, 'place.ts'), 'utf8');
  const script = readFileSync(join(ROOT, 'scripts', 'build_city_outlines.py'), 'utf8');
  const pinned = Object.fromEntries([...script.match(/^OUTLINE_SHA256 = \{([^}]*)\}$/m)[1].matchAll(/"(\w+)": "([0-9a-f]{64})"/g)].map(([, name, hash]) => [name, hash]));
  assert.deepEqual(Object.keys(pinned).sort(), ['LOS_ANGELES', 'SAN_DIEGO', 'SAN_FRANCISCO']);
  for (const [name, hash] of Object.entries(pinned)) {
    assert.equal(createHash('sha256').update(outlineBlock(place, name)).digest('hex'), hash, `${name} in place.ts is the block the script pins; rebuild it, never edit it`);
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
  assert.equal((await import('../src/place.ts')).addressOutsideText('123 Virginia St Reno'), '123 Virginia St Reno is outside California. Fixline works in California only, so enter an address in California.');
  assert.match(code, /\{current\.kind === 'outside' \? \( <Text style=\{\[type\.body, styles\.result\]\}>\{addressOutsideText\(current\.query\)\}<\/Text> \) : null\}/, 'an address found outside California says so, with nothing to tap');
  assert.match(code, /setSearch\( typeof found === 'string' \? \{ kind: found, query \} : found\.length > 0 \? \{ kind: 'found', query, fixes: found \} : \{ kind: 'not_found', query \}, \);/);
  assert.match(code, /\{current\.kind === 'unplaced' \|\| \(current\.kind === 'not_found' && !typedOnly\) \? \( <Text style=\{\[type\.body, styles\.result\]\}>\{current\.kind === 'unplaced' \? addressUnplacedText\(current\.query\) : notFoundText\(current\.query\)\}<\/Text> \) : null\}/, 'an unnamed address found only outside the cities says to check it, with nothing to tap');
  assert.equal((await import('../src/place.ts')).addressUnplacedText('Qqqq Zzzz 9999'), "Fixline couldn't find Qqqq Zzzz 9999 in California. Check the spelling, or add the city.");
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
  assert.match(location, /^import \{ type CityId, PLACE_CITIES, type PlaceCity, type Point, cityAt, elsewhereInCalifornia, endsWithCity, endsWithPlace, namesOnlyPlace, onlyCityName, onlyCountyName, withoutShortName, withoutUnit \} from '\.\/place';$/m);
  assert.match(location, /const city = cityAt\(result\.latitude, result\.longitude\);/);
  assert.match(location, /\} else if \(bare\.length === 0 && away && namesPlace\(core, await placeOf\(away\)\)\) \{\s*return 'outside';\s*\}/, 'an address found only outside California stops there only when the resident named that place');
  assert.match(location, /return found\.length > 0 \? found : elsewhere \|\| away \? 'unplaced' : \[\];/, 'found only outside and not named is unplaced, never outside; in-city answers all dropped as fallback points read as not found (round 9, L-b)');
  assert.match(location, /return PLACE_CITIES\.filter\(\(city\) => city\.named\.test\(core\)\);/);
  assert.match(location, /Location\.geocodeAsync\(`\$\{query\}, \$\{city\.name\}, CA`\)/);
  assert.match(location, /if \(named\.length > 1 \|\| endsWithCity\(core\)\) \{\s*return \[\];\s*\}\s*if \(named\.length === 1\) \{\s*const query = withoutShortName\(core, named\[0\]\);\s*return placed\.has\(named\[0\]\.id\) \|\| !query \? \[\] : \[\{ city: named\[0\], query \}\];\s*\}\s*if \(core\.includes\(','\)\) \{\s*return \[\];\s*\}/, 'a text that ends with its city, or names two, adds no try; a city name inside a street name still gets its try, with a short name swapped for the city; a comma adds none (round 9)');
  assert.match(location, /return order\.filter\(\(city\) => !placed\.has\(city\.id\)\)\.map\(\(city\) => \(\{ city, query: core \}\)\);/, 'a city the bare answer placed is not tried again');
  const geocoding = location.slice(location.indexOf('function namedCities('), location.indexOf('export const SOURCE_LABEL'));
  assert.ok(geocoding.includes('async function phoneCity()') && geocoding.includes('getForegroundPermissionsAsync'));
  assert.doesNotMatch(geocoding, /requestForegroundPermissionsAsync/, 'geocoding reads the permission and never asks for it');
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

test('a 503 not yet from /report is an ApiError the Result can tell apart from any other 503 (round 7 L4)', async () => {
  const { httpApi } = await appModule('api/http.ts');
  const request = { image_b64: '', media_type: 'image/jpeg', classification: contractExample('classify.response.json'), chosen_label: 'graffiti', language: 'en', location: { lat: 34.0537, lng: -118.2428, address: null }, user_note: null };
  stubFetch(503, JSON.stringify({ error: 'report_unavailable', detail: 'the report writer is not yet available for this city' }));
  await assert.rejects(httpApi(API_BASE).report(request), (e) => e.status === 503 && e.code === 'not_yet');
  stubFetch(503, JSON.stringify({ error: 'report_unavailable', detail: 'the report writer is unavailable' }));
  await assert.rejects(httpApi(API_BASE).report(request), (e) => e.status === 503 && e.code === undefined, 'the writer being down is not "not yet"');
  stubFetch(503, '<html>busy</html>');
  await assert.rejects(httpApi(API_BASE).report(request), (e) => e.status === 503 && e.code === undefined, 'a body that is not JSON is a plain 503');
  stubFetch(500, JSON.stringify({ detail: 'the report writer is not yet available for this city' }));
  await assert.rejects(httpApi(API_BASE).report(request), (e) => e.status === 500 && e.code === undefined, 'only a 503 can be not yet');
  const serve = readFileSync(join(ROOT, 'serve', 'app.py'), 'utf8');
  assert.match(serve, /"detail": "the report writer is not yet available for this city"/, 'the detail the app reads is the one the server sends');
});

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
    phoneLabel: 'Inside Los Angeles',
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

test('filing: other California places get their name and nothing else from the pack: no link, no phone, no app; and so does a point outside', async () => {
  const { filingPlan, fileHintText, reportFailedHintText, routeWhyText } = await import('../src/filing.ts');
  const generic = contractExample('context.response.ca_generic.json');
  const sent = { ...generic.filing, url: 'https://www.fontana311.org/s/', phone: '909-350-7600', app: 'Fontana 311', verified_on: '2026-12-17' };
  const fontana = filingPlan(generic.jurisdiction, sent, generic.request_type);
  assert.deepEqual([generic.filing.url, generic.filing.phone, generic.filing.app], [null, null, null], 'the server sends the name alone');
  assert.equal(generic.filing.phone_label, undefined, 'a generic place has no labelled reporting line');
  const read = filingPlan(generic.jurisdiction, { ...sent, takes: ['graffiti', 'dumping'] }, null);
  assert.deepEqual([read.url, read.phone, read.app], [sent.url, null, null], 'with the record of what its page takes, the link counts; the number and the app never do');
  assert.deepEqual(fontana, { place: 'Fontana', name: 'Fontana', url: null, phone: null, phoneLabel: null, tel: null, app: null, general: false, outside: false });
  assert.equal(fileHintText(fontana), 'We never file for you. Report it to Fontana directly.');
  assert.equal(routeWhyText(fontana, null), null);
  const nameOnly = { name: 'Needles', url: null, phone: null, app: null, verified_on: null };
  const needles = filingPlan({ ...generic.jurisdiction, name: 'Needles' }, nameOnly, null);
  assert.equal(needles.url, null);
  assert.equal(fileHintText(needles), 'We never file for you. Report it to Needles directly.');
  const labelled = filingPlan({ ...generic.jurisdiction, name: 'Needles' }, { ...nameOnly, phone: '760-326-2113', phone_label: 'City Hall' }, null);
  assert.deepEqual([labelled.phone, labelled.phoneLabel, labelled.tel], [null, null, null], 'not even with a label: no line of theirs is recorded as taking street problems (#313)');
  const alameda = { id: 'ca_generic', kind: 'ca_unincorporated', name: 'Alameda', county: 'Alameda', near_boundary: false };
  assert.equal(filingPlan(alameda, { ...nameOnly, name: 'Alameda County' }, null).place, 'Alameda County', 'outside every city the place is the county, by the server name');
  assert.equal(filingPlan(alameda, null, null).place, 'Alameda County', 'and without one, never the bare word that is also a city');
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
  const odd = filingPlan(LA, { name: '  ', url: 'javascript:alert(1)', phone: '1-800-FIXLINE', phone_label: 'Vanity line', app: '', verified_on: null }, null);
  assert.deepEqual(
    { name: odd.name, url: odd.url, phone: odd.phone, tel: odd.tel, app: odd.app },
    { name: 'Los Angeles', url: null, phone: '1-800-FIXLINE', tel: null, app: null },
    'a blank name falls back to the place, a bad link opens nothing, and a vanity number is shown but not dialled',
  );
});

test('the mock gives LA and SD points their own filing, request type and jurisdiction, as serve/packs.py builds them', async () => {
  const { mockApi } = await appModule('api/mock.ts');
  const expected = (id, label) => {
    const pack = PACK(id);
    const { web, app_ios, app_android, phone } = pack.channels;
    const line = phone.find((one) => one.reports_for === 'all' || (Array.isArray(one.reports_for) && one.reports_for.includes(label)));
    const call = line ? { phone: line.number, phone_label: line.label } : { phone: null };
    return { name: web.name, url: web.url, ...call, app: (app_ios ?? app_android)?.name ?? null, verified_on: pack.last_verified };
  };
  const la = await mockApi.context('pavement_defect', LA_CITY_HALL);
  assert.deepEqual(la.jurisdiction, LA);
  assert.deepEqual(la.filing, expected('la', 'pavement_defect'));
  assert.deepEqual(la.filing, contractExample('context.response.la.json').filing, 'the same filing as the LA contract example');
  assert.deepEqual(la.request_type, { name: 'Street Pavement Issues', department: 'BSS - SMD', authority_group: 'streets', live_check: true });
  assert.equal(la.pack_version, PACK('la').pack_version);
  assert.equal(la.nearby_checked, true);
  assert.deepEqual(la.nearby_open, []);
  const sd = await mockApi.context('graffiti', SD_CITY_HALL);
  assert.equal(sd.jurisdiction.id, 'sd');
  assert.equal(sd.jurisdiction.name, 'San Diego');
  assert.deepEqual(sd.filing, expected('sd', 'graffiti'));
  assert.equal(sd.filing.phone, null, 'the SD dispatch line is not a reporting line');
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
  await Promise.all([['Oakland', { lat: 37.8044, lng: -122.2712 }], ['Daly City, in the old San Francisco box', { lat: 37.708, lng: -122.45 }], ['Fresno', { lat: 36.7378, lng: -119.7871 }]].flatMap(([where, point]) => {
    const refused = { message: 'the mock knows San Francisco, Los Angeles and San Diego only, not other California places' };
    return [
      assert.rejects(mockApi.context('pavement_defect', point), refused, `${where}: the mock names no city for it, San Francisco least of all`),
      assert.rejects(mockApi.report(request({ ...point, address: where })), refused, where),
    ];
  }));
  const reno = await mockApi.context('pavement_defect', { lat: RENO[0], lng: RENO[1] });
  assert.deepEqual([reno.jurisdiction.id, reno.filing.url, reno.request_type, reno.nearby_open, reno.nearby_checked], ['outside_ca', null, null, [], false], 'and past the state line it is outside California, with no link');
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
  assert.deepEqual(context.filing, { ...redirect, phone_label: 'Inside Los Angeles', app: null, verified_on: PACK('la').last_verified });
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


async function entryShows(search, { confirming = null, refused = null } = {}) {
  const texts = await import('../src/a11yText.ts');
  const place = await import('../src/place.ts');
  const code = readFileSync(join(SRC, 'components', 'AddressEntry.tsx'), 'utf8').replace(/^import .*$/gm, '');
  const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
  const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }) };
  const states = [search.query, false, search, confirming, refused];
  let next = 0;
  const anything = new Proxy({}, { get: () => ({}) });
  const deps = {
    React,
    useState: (initial) => [next < states.length ? states[next++] : initial, () => {}],
    useRef: (value) => ({ current: value ?? null }),
    useEffect: () => {},
    ActivityIndicator: 'ActivityIndicator',
    Platform: { OS: 'ios' },
    Pressable: 'Pressable',
    StyleSheet: { create: (styles) => styles },
    View: 'View',
    ...texts,
    MAP_TEXT_LIMIT: 200,
    LIMIT_SETTLE_MS: 0,
    keyRefused: () => false,
    announce: () => {},
    Text: 'Text',
    TextInput: 'TextInput',
    geocodeAddress: async () => [],
    ...place,
    hairline: 1,
    radius: anything,
    themed: () => () => anything,
    useTheme: () => ({ colors: anything, type: anything }),
    FOCUS_DELAY_MS: 0,
    Label: 'Label',
    SecondaryButton: 'SecondaryButton',
    TextLink: 'TextLink',
    moveFocus: () => {},
  };
  const module = { exports: {} };
  new Function('module', 'exports', ...Object.keys(deps), js)(module, module.exports, ...Object.values(deps));
  const tree = module.exports.AddressEntry({ initial: '', onResolved() {}, onUseText() {}, locationLinks: [] });
  const said = [];
  const walk = (node) => {
    if (node === null || node === undefined || node === false) return;
    if (typeof node === 'string' || typeof node === 'number') {
      said.push(String(node));
      return;
    }
    for (const key of ['accessibilityLabel', 'label']) {
      if (typeof node.props?.[key] === 'string') said.push(node.props[key]);
    }
    for (const child of node.children ?? []) walk(child);
  };
  walk(tree);
  return said.join(' | ');
}

test('"use as typed" is offered only for a not_found answer, never for an unplaced or outside one, even mid-question (#210 review)', async () => {
  const ask = "Fixline couldn't find this address on the map. It can still use it as typed, but only in San Francisco. Is this address in San Francisco?";
  for (const query of ['3601 Lyon St', '1 Grant Ave, San Francisco', 'Qqqq Zzzz 9999']) {
    const shown = await entryShows({ kind: 'not_found', query });
    assert.ok(shown.includes(`${query}, not found, use as typed`), `${query}: ${shown}`);
    assert.ok((await entryShows({ kind: 'not_found', query }, { confirming: query })).includes(ask), `${query}: the SF question follows a tap`);
  }
  const cases = [
    ['unplaced', 'Qqqq Zzzz 9999'],
    ['unplaced', '1 Foo St, Oakland'],
    ['unplaced', '3601 Lyon St'],
    ['outside', '1 Main St, Reno'],
    ['outside', '3601 Lyon St'],
    ['place_only', 'Oakland'],
    ['place_only', 'Alameda County'],
    ['not_found', '200 N Spring St, Los Angeles'],
    ['not_found', 'San Diego'],
  ];
  for (const [kind, query] of cases) {
    for (const asked of [null, query]) {
      const shown = await entryShows({ kind, query }, { confirming: asked, refused: asked });
      assert.doesNotMatch(shown, /as typed/, `${kind} ${query}${asked ? ', with the question state set' : ''}: ${shown}`);
      assert.ok(!shown.includes(ask), `${kind} ${query}`);
    }
  }
  assert.match(await entryShows({ kind: 'outside', query: '1 Main St, Reno' }), /1 Main St, Reno is outside California\. Fixline works in California only, so enter an address in California\./);
  assert.match(await entryShows({ kind: 'unplaced', query: 'Qqqq Zzzz 9999' }), /Fixline couldn't find Qqqq Zzzz 9999 in California\./);
  for (const query of ['Oakland', 'Alameda County']) {
    assert.match(await entryShows({ kind: 'place_only', query }), /Enter a street address or a landmark, not just the city or county\./, query);
  }
  for (const kind of ['found', 'searching']) {
    assert.doesNotMatch(await entryShows({ kind, query: '3601 Lyon St', fixes: [] }), /as typed/, kind);
  }
});
