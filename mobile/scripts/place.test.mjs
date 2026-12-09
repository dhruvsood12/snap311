import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { inSanFrancisco, noLocationNote, outsideNote, phoneForPhotoNote, placedNote, placeFix } from '../src/place.ts';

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
  assert.match(between(source, 'async function takePhoto(', 'async function choosePhoto('), /locate\(null\)/);
  assert.match(between(source, 'locationLinks={', 'onCancel={'), /locate\(null, true\)/);
  assert.match(between(source, 'async function choosePhoto(', 'function retake('), /locate\(result\.assets\[0\]\)/);
});

test('a location found for an older photo never replaces a newer one', () => {
  const source = readFileSync(CAPTURE, 'utf8');
  const file = ts.createSourceFile('index.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const text = (node) => node?.getText(file).replace(/\s+/g, ' ');
  const hasAwait = (node) => Boolean(find(node, ts.isAwaitExpression));
  const isApply = (node) => ts.isCallExpression(node) && ['setLocation', 'announce', 'tell', 'setFocusAfter'].includes(node.expression.getText(file));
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
  assert.match(code, /onPress=\{\(\) => \{ setLanguage\(option\.tag\); setLanguageOpen\(false\); setFocusAfter\(\{ target: 'language' \}\); \}\}/);
  assert.match(code, /<Text ref=\{languageSummary\} style=\{\[type\.body, styles\.grow\]\}> <Text style=\{styles\.muted\}>Report in <\/Text>/);
});

test('leaving the address entry moves screen reader focus to the location row, and Change focuses the address field', () => {
  const code = capture();
  const entry = code.slice(code.indexOf('<AddressEntry'), code.indexOf('/>', code.indexOf('onCancel=', code.indexOf('<AddressEntry'))));
  assert.match(entry, /\bautoFocus=\{editing\}/);
  assert.match(entry, /onResolved=\{\(resolved\) => \{ setLocation\(\{ kind: 'ready', fix: resolved \}\); setEditing\(false\); setFocusAfter\(\{ target: 'location' \}\); \}\}/);
  assert.match(entry, /onUseText=\{\(address\) => \{ setLocation\(\{ kind: 'address', address \}\); setEditing\(false\); setFocusAfter\(\{ target: 'location' \}\); \}\}/);
  assert.match(entry, /onCancel=\{ ?editing && located \? \(\) => \{ setEditing\(false\); setFocusAfter\(\{ target: 'location' \}\); \} : undefined ?\}/);
  assert.match(code, /<Icon name="pin" size=\{18\} \/> <Text ref=\{locationSummary\} style=\{\[type\.body, styles\.grow\]\}>/);
  const entryFile = readFileSync(join(dirname(CAPTURE), '..', '..', 'components', 'AddressEntry.tsx'), 'utf8').replace(/\s+/g, ' ');
  assert.match(entryFile, /autoFocus\?: boolean;/);
  assert.match(entryFile, /<TextInput [^>]*\bautoFocus=\{autoFocus\}/);
});

test('the focus move waits for the new view, then is cleared unless a newer move replaced it, and its timer is cleared on unmount', () => {
  const code = capture();
  assert.match(code, /type FocusTarget = 'language' \| 'location' \| 'locating' \| 'warning';/);
  assert.match(code, /const \[focusAfter, setFocusAfter\] = useState<\{ target: FocusTarget; speech\?: string \} \| null>\(null\);/);
  assert.match(code, /const FOCUS_DELAY_MS = 250;/);
  assert.match(
    code,
    /useEffect\(\(\) => \{ if \(!focusAfter\) \{ return; \} const target = \{ language: languageSummary, location: locationSummary, locating: locatingSummary, warning: warningSummary, \}\[focusAfter\.target\]; const timer = setTimeout\(\(\) => \{ const node = findNodeHandle\(target\.current\); if \(node\) \{ AccessibilityInfo\.setAccessibilityFocus\(node\); \} if \(focusAfter\.speech\) \{ announce\(focusAfter\.speech\); \} setFocusAfter\(\(current\) => \(current === focusAfter \? null : current\)\); \}, FOCUS_DELAY_MS\); return \(\) => clearTimeout\(timer\); \}, \[focusAfter\]\);/,
  );
});

test('"Use my location instead" moves focus to "Finding the location…", then to the result, and speaks after the focus lands', () => {
  const code = capture();
  const entry = code.slice(code.indexOf('<AddressEntry'), code.indexOf('/>', code.indexOf('onCancel=', code.indexOf('<AddressEntry'))));
  assert.match(entry, /\{ label: 'Use my location instead', onPress: \(\) => locate\(null, true\) \}/);
  assert.match(code, /<ActivityIndicator size="small" color=\{colors\.muted\} \/> <Text ref=\{locatingSummary\} style=\{\[type\.bodyMuted, styles\.grow\]\}>Finding the location…<\/Text>/);
  assert.match(code, /<Text ref=\{warningSummary\} style=\{type\.note\}> \{location\.kind === 'outside'/);
  const locate = code.slice(code.indexOf('async function locate('), code.indexOf('async function takePhoto('));
  assert.match(locate, /^async function locate\(asset: ImagePicker\.ImagePickerAsset \| null, moveFocus = false\) \{/);
  assert.match(locate, /setLocation\(\{ kind: 'locating' \}\); if \(moveFocus\) \{ setFocusAfter\(\{ target: 'locating' \}\); \}/);
  assert.match(locate, /setLocation\(\{ kind: 'denied', chosenPhoto: asset !== null \}\); tell\(moveFocus, locationFailedText\(true\), 'warning'\); return;/);
  assert.match(locate, /const note = placedNote\(placed\); if \(placed\.kind === 'ready'\) \{ tell\(moveFocus, note \?\? locationFoundText\(\), 'location'\); \} else \{ tell\(moveFocus, note \?\? locationFoundText\(\), 'warning'\); \}/);
  assert.match(locate, /setLocation\(\{ kind: 'failed', chosenPhoto: asset !== null \}\); tell\(moveFocus, locationFailedText\(false\), 'warning'\);/);
  assert.doesNotMatch(locate, /\bannounce\(/);
});

test('after "Use my location instead", a warning is spoken in full after the focus move, since TalkBack can put focus back on the link', () => {
  const source = readFileSync(CAPTURE, 'utf8');
  const file = ts.createSourceFile('index.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const find = (node, match) => (match(node) ? node : ts.forEachChild(node, (child) => find(child, match)));
  const declaration = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'tell');
  assert.ok(declaration, 'no tell()');
  const js = ts.transpile(declaration.getText(file), { target: ts.ScriptTarget.ES2022 });
  const calls = [];
  const tell = new Function('setFocusAfter', 'announce', `${js}; return tell;`)(
    (value) => calls.push(['focus', value]),
    (text) => calls.push(['say', text]),
  );
  tell(true, 'Location access is off. Type the street address instead.', 'warning');
  tell(true, 'Location found.', 'location');
  tell(false, 'Location access is off. Type the street address instead.', 'warning');
  assert.deepStrictEqual(calls, [
    ['focus', { target: 'warning', speech: 'Location access is off. Type the street address instead.' }],
    ['focus', { target: 'location', speech: undefined }],
    ['say', 'Location access is off. Type the street address instead.'],
  ]);
});

test('the note says its limit in its hint and announces when the limit is reached', () => {
  const code = capture();
  const input = code.slice(code.indexOf('<TextInput style={[styles.note'), code.indexOf('/>', code.indexOf('<TextInput style={[styles.note')));
  assert.match(input, /onChangeText=\{changeNote\}/);
  assert.match(input, /accessibilityHint=\{`Up to \$\{NOTE_LIMIT\} characters\.`\}/);
  assert.match(
    code,
    /function changeNote\(text: string\) \{ if \(text\.length >= NOTE_LIMIT && note\.length < NOTE_LIMIT\) \{ announce\(noteLimitText\(NOTE_LIMIT\)\); \} setNote\(text\); \}/,
  );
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
