import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const MAP = 'app/(tabs)/map.tsx';

function find(node, match) {
  return match(node) ? node : ts.forEachChild(node, (child) => find(child, match));
}

function functionIn(name) {
  const file = ts.createSourceFile('map.tsx', source(MAP), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const fn = find(file, (node) => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(fn, `no ${name} in map.tsx`);
  return { file, fn };
}

function effect(name, deps) {
  const { file, fn } = functionIn(name);
  const call = find(fn, (node) => ts.isCallExpression(node) && node.expression.getText(file) === 'useEffect' && node.arguments[1]?.getText(file) === deps);
  assert.ok(call, `no useEffect with ${deps} in ${name}`);
  const js = ts.transpile(`const effect = ${call.arguments[0].getText(file)};`, { target: ts.ScriptTarget.ES2022 });
  return (scope) => new Function(...Object.keys(scope), `${js}\nreturn effect;`)(...Object.values(scope))();
}

function newsEffect() {
  const { file, fn } = functionIn('LiveStatus');
  const call = find(
    fn,
    (node) => ts.isCallExpression(node) && node.expression.getText(file) === 'useEffect' && node.arguments[0].getText(file).includes('statusNews('),
  );
  assert.ok(call, 'no news effect in LiveStatus');
  const deps = call.arguments[1].elements.map((element) => element.getText(file));
  const js = ts.transpile(`const effect = ${call.arguments[0].getText(file)};`, { target: ts.ScriptTarget.ES2022 });
  return { deps, run: (scope) => new Function(...Object.keys(scope), `${js}\nreturn effect;`)(...Object.values(scope))() };
}

function inner(name, inside) {
  const { file, fn } = functionIn(inside);
  const found = find(fn, (node) => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(found, `no ${name} in ${inside}`);
  const js = ts.transpile(found.getText(file), { target: ts.ScriptTarget.ES2022 });
  return (scope) => new Function(...Object.keys(scope), `${js}\nreturn ${name};`)(...Object.values(scope));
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
      timers = timers.filter((t) => t.id !== id);
    },
    advance(ms) {
      const until = now + ms;
      for (;;) {
        const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers = timers.filter((t) => t !== due);
        now = due.at;
        due.fn();
      }
      now = until;
    },
  };
}

test('the approved copy for a live map that stops updating, starts again, or still cannot be reached', async () => {
  const t = await import('../src/a11yText.ts');
  assert.equal(t.mapStaleTitle(), "The live map isn't updating");
  assert.equal(t.mapStaleMessage(), 'Places shown may be out of date. They update by themselves once Fixline can connect.');
  assert.equal(t.mapStaleText(), "The live map isn't updating. Places shown may be out of date. They update by themselves once Fixline can connect.");
  assert.equal(t.mapFreshText(), 'The live map is updating again.');
  assert.equal(t.mapStillOfflineText(), "Still can't reach the live map. Fixline tries again by itself once it can connect.");
});

test('places that load while another tab shows are announced once the Map tab is back, and only once', async () => {
  const { statusNews } = await import('../src/mapStatus.ts');
  const run = effect('LiveStatus', '[status, said, shownTab]');
  const log = [];
  const scope = (said, shownTab, status = 'ready') => ({
    statusNews,
    said,
    status,
    shownTab,
    clusters: [{ count: 2 }],
    latest: { current: [{ count: 2 }] },
    setSaid: (n) => log.push(['said', n]),
    mapLoadedText: () => 'loaded text',
    mapOfflineText: () => 'offline text',
    timer: { current: null },
    setTimeout: (fn) => fn(),
    clearTimeout: () => {},
    announce: (text) => log.push(['say', text]),
    SPEECH_AFTER_FOCUS_MS: 500,
  });
  run(scope(null, false, 'offline'));
  run(scope(null, false));
  assert.deepEqual(log, [], 'hidden: offline then loaded waits instead of being used up');
  run(scope(null, true));
  assert.deepEqual(log, [['said', 'loaded'], ['say', 'loaded text']], 'only the latest news, once');
  log.length = 0;
  run(scope('loaded', true));
  assert.deepEqual(log, [], 'not again on the next return');
});

test('news is used up only when it is spoken, so a tab switch inside the 500 ms wait keeps it', () => {
  const run = effect('LiveStatus', '[status, said, shownTab]');
  const log = [];
  const pending = [];
  run({
    statusNews: () => 'loaded',
    said: null,
    status: 'ready',
    shownTab: true,
    clusters: [],
    latest: { current: [] },
    setSaid: (n) => log.push(['said', n]),
    mapLoadedText: () => 'loaded text',
    mapOfflineText: () => 'offline text',
    timer: { current: null },
    setTimeout: (fn) => pending.push(fn),
    clearTimeout: () => {},
    announce: (text) => log.push(['say', text]),
    SPEECH_AFTER_FOCUS_MS: 500,
  });
  assert.deepEqual(log, [], 'nothing is marked said before the speech runs');
  pending[0]();
  assert.deepEqual(log, [['said', 'loaded'], ['say', 'loaded text']]);
});

test('once places have loaded, a connection down for the full wait marks the map stale; a shorter drop does not', () => {
  const run = effect('LiveStatus', '[down]');
  const clock = fakeClock();
  const marks = [];
  const scope = (down) => ({ down, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, setStale: (v) => marks.push(v), OFFLINE_AFTER_MS: 8000 });
  const flap = run(scope(true));
  clock.advance(7999);
  flap?.();
  run(scope(false));
  clock.advance(10000);
  assert.deepEqual(marks, [], 'a drop shorter than 8 s says nothing');
  run(scope(true));
  clock.advance(8000);
  assert.deepEqual(marks, [true]);
});

test('the stale notice is spoken once per spell, after the same settle delay as other map news, and focus never moves', () => {
  const run = effect('LiveStatus', '[stale, shownTab]');
  const said = [];
  const staleSaid = { current: false };
  const scope = (stale, shownTab) => ({
    stale,
    shownTab,
    staleSaid,
    announce: (t) => said.push(t),
    mapStaleText: () => 'stale text',
    setTimeout: (fn, ms) => {
      assert.equal(ms, 500);
      queue.push(fn);
      return 1;
    },
    clearTimeout: () => {},
    SPEECH_AFTER_FOCUS_MS: 500,
  });
  const queue = [];
  const flush = () => queue.splice(0).forEach((fn) => fn());
  run(scope(false, true));
  run(scope(true, false));
  assert.deepEqual(said, [], 'nothing while hidden or fresh');
  run(scope(true, true));
  assert.deepEqual(said, [], 'not at once: it waits for the tab to settle');
  flush();
  assert.deepEqual(said, ['stale text']);
  run(scope(true, false));
  run(scope(true, true));
  flush();
  assert.deepEqual(said, ['stale text'], 'once per stale spell, not again on every return to the tab');
  run(scope(false, true));
  run(scope(true, true));
  flush();
  assert.deepEqual(said, ['stale text', 'stale text'], 'a new spell is said again');
  const code = flat(source(MAP));
  const live = code.slice(code.indexOf('function LiveStatus('), code.indexOf('function LiveMap('));
  assert.doesNotMatch(live, /moveFocus|focusBack/, 'a status message, not a focus move (4.1.3)');
});

test('"updating again" is said only after the stale notice was shown, so a flapping socket stays quiet', () => {
  const run = effect('LiveStatus', '[synced, stale, shownTab]');
  const log = [];
  const scope = (synced, stale, shownTab = true) => ({
    synced,
    stale,
    shownTab,
    setStale: (v) => log.push(['stale', v]),
    announce: (t) => log.push(['say', t]),
    mapFreshText: () => 'fresh text',
  });
  run(scope(true, false));
  run(scope(false, true));
  assert.deepEqual(log, [], 'nothing until the first sync after the reconnect');
  run(scope(true, true));
  assert.deepEqual(log, [['stale', false], ['say', 'fresh text']]);
});

test('the stale panel is small, sits below the Summary, and lets taps through to the pins', () => {
  const code = flat(source(MAP));
  const live = code.slice(code.indexOf('function LiveStatus('), code.indexOf('function LiveMap('));
  assert.match(live, /const connection = useConvexConnectionState\(\);/);
  assert.match(live, /const active = useAppActive\(\);/);
  assert.match(live, /const down = active && loaded && connection\.hasEverConnected && !connection\.isWebSocketConnected;/, 'a backgrounded app is not down: the wait restarts in the foreground');
  assert.match(live, /const synced = connection\.isWebSocketConnected && connection\.connectionRetries === 0;/, 'convex resets retries only after the first sync after a reconnect');
  assert.match(
    live,
    /if \(status === 'ready' && stale\) \{ if \(away\) \{ return null; \} return room === null \|\| notice <= room \? \( <View pointerEvents="none" style=\{\[styles\.notice, \{ top: mapTop \+ 8 \}\]\}> <StaleNotice onHeight=\{onNotice\} \/> <\/View> \) : \( <ScrollView style=\{\[styles\.notice, \{ top: mapTop \+ 8, maxHeight: room \}\]\} alwaysBounceVertical=\{false\}> <StaleNotice onHeight=\{onNotice\} \/> <\/ScrollView> \); \}/,
  );
  assert.match(
    code,
    /function StaleNotice\(\{ onHeight \}: \{ onHeight: \(height: number\) => void \}\) \{.*?<View style=\{styles\.stale\} onLayout=\{\(event\) => onHeight\(event\.nativeEvent\.layout\.height\)\}> <Text accessibilityRole="header" style=\{type\.label\}>\{mapStaleTitle\(\)\}<\/Text> <Text style=\{type\.small\}>\{mapStaleMessage\(\)\}<\/Text> <\/View>/,
  );
  assert.match(live, /useEffect\(\(\) => onStale\(stale\), \[stale\]\);/);
  assert.match(code, /top=\{layout\.mapTop \+ \(stale && !joined \? noticeInset\(noticeHeight\) : 0\)\}/, 'in List mode the rows start below the panel instead of under it');
  assert.match(code, /function useAppActive\(\) \{ const \[active, setActive\] = useState\(AppState\.currentState === 'active'\); useEffect\(\(\) => \{ const subscription = AppState\.addEventListener\('change', \(state\) => setActive\(state === 'active'\)\); return \(\) => subscription\.remove\(\); \}, \[\]\); return active; \}/);
  assert.match(code, /import \{ useConvexConnectionState, useQuery \} from 'convex\/react';/);
});

test('Try again while still offline waits and says so, instead of throwing the same error again', () => {
  const make = inner('tryAgain', 'ErrorBoundary');
  const log = [];
  const scope = (down) => ({
    down,
    retry: async () => log.push('retry'),
    setWaiting: (v) => log.push(['waiting', v]),
    announce: (t) => log.push(['say', t]),
    mapStillOfflineText: () => 'still text',
  });
  make(scope(true))();
  assert.deepEqual(log, [['waiting', true], ['say', 'still text']]);
  log.length = 0;
  make(scope(false))();
  assert.deepEqual(log, ['retry'], 'online, Try again works as before');
});

test('after waiting offline, the map retries once when the connection is back, not in a loop', () => {
  const run = effect('ErrorBoundary', '[waiting, synced]');
  const log = [];
  const scope = (waiting, synced) => ({ waiting, synced, setWaiting: (v) => log.push(['waiting', v]), retry: async () => log.push('retry') });
  run(scope(true, false));
  assert.deepEqual(log, [], 'not at socket open: the cached error would throw again before the first sync');
  run(scope(true, true));
  assert.deepEqual(log, [['waiting', false], 'retry']);
  log.length = 0;
  run(scope(false, true));
  assert.deepEqual(log, [], 'no retry without a wait');
  const code = flat(source(MAP));
  const boundary = code.slice(code.indexOf('export function ErrorBoundary('), code.indexOf('export default function MapScreen('));
  assert.match(boundary, /const down = !connection\.isWebSocketConnected;/);
  assert.match(boundary, /const synced = connection\.isWebSocketConnected && connection\.connectionRetries === 0;/);
  assert.match(boundary, /<SecondaryButton label="Try again" onPress=\{tryAgain\} \/>/);
  assert.match(boundary, /\{waiting \? <Text style=\{type\.bodyMuted\}>\{mapStillOfflineText\(\)\}<\/Text> : null\}/);
});

test('cluster updates while the "loaded" news waits do not push it back, and it reads the latest places', () => {
  const { deps, run } = newsEffect();
  const clock = fakeClock();
  const log = [];
  const timer = { current: null };
  const latest = { current: undefined };
  let previous = null;
  const render = (clusters) => {
    latest.current = clusters;
    const scope = {
      statusNews: (said) => (said === 'loaded' ? null : 'loaded'),
      said: log.length ? 'loaded' : null,
      status: 'ready',
      shownTab: true,
      clusters,
      latest,
      setSaid: (news) => log.push(['said', news]),
      mapLoadedText: (places) => `loaded ${places.length}`,
      mapOfflineText: () => 'offline text',
      timer,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      announce: (text) => log.push(['say', text]),
      SPEECH_AFTER_FOCUS_MS: 500,
    };
    const values = deps.map((name) => scope[name]);
    if (!previous || values.some((value, index) => !Object.is(value, previous[index]))) {
      run(scope);
    }
    previous = values;
  };
  for (let update = 0; update < 10; update += 1) {
    render(Array.from({ length: update + 1 }, () => ({})));
    clock.advance(300);
  }
  assert.deepEqual(
    log.slice(0, 2),
    [['said', 'loaded'], ['say', 'loaded 2']],
    'places updating every 300 ms kept restarting the 500 ms wait, so the news waited for the stream to stop',
  );
  assert.ok(!deps.includes('clusters'), `deps ${deps.join(', ')}`);
  assert.match(flat(source(MAP)), /useEffect\(\(\) => \{ latest\.current = clusters; \}, \[clusters\]\);/);
});
