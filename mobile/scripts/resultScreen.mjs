import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React, { cloneElement, createElement } from 'react';
import { appModule, stubModule } from './appModules.mjs';
import { clock, holdTimers, passTime } from './phoneClock.mjs';
import { labels, liveApp, shownText } from './renderApp.mjs';

export const example = (name) => JSON.parse(readFileSync(new URL(`../../contracts/examples/${name}`, import.meta.url), 'utf8'));
const words = (children) => [children].flat(3).filter((part) => typeof part === 'string' || typeof part === 'number').join('');

export const log = [];
export const opened = [];
const handlers = new Map();
const fields = new Map();
export const hardware = [];
export const alerts = [];
export const copied = [];
export const showing = () => alerts.filter((alert) => alert.up);
const appWatchers = new Set();
let appState = 'active';
let looked = 0;
let broken = false;
let noAlert = false;
let planned = null;
let paused = false;
export const keyboard = { visible: false, cursor: false, broken: null, asked: 0 };
let dialler = async () => true;
let leave = null;
let stopped = null;
let go = null;
let setFocused = null;
let first = null;

export const CARD_TOP = 600;
const PAGE = 2000;
const VIEWPORT = 700;

function useHost(props, make) {
  React.useEffect(() => {
    if (!props.ref) {
      return undefined;
    }
    props.ref.current = make();
    return () => {
      props.ref.current = null;
    };
  }, [props.ref, props.accessibilityLabel, words(props.children)]);
}

const base = globalThis.__appStubs['react-native'];
stubModule('react-native', {
  ...base,
  Text: function Text(props) {
    useHost(props, () => ({ name: props.accessibilityLabel ?? words(props.children) }));
    return base.Text(props);
  },
  View: function View(props) {
    useHost(props, () => ({ name: props.accessibilityLabel ?? null }));
    React.useEffect(() => {
      props.onLayout?.({ nativeEvent: { layout: { x: 0, y: CARD_TOP, width: 358, height: 300 } } });
    }, []);
    return base.View(props);
  },
  ScrollView: function ScrollView(props) {
    useHost(props, () => ({ scrollTo: (to) => log.push(['scroll', to.y]) }));
    React.useEffect(() => {
      props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height: VIEWPORT } } });
      props.onContentSizeChange?.(390, PAGE);
    }, []);
    return base.ScrollView(props);
  },
  Pressable: function Pressable(props) {
    useHost(props, () => ({ name: props.accessibilityLabel ?? null }));
    const name = props.accessibilityLabel ?? (typeof props.children === 'function' ? words(props.children({ pressed: false }).props.children) : '');
    if (name) {
      handlers.set(name, props.onPress);
    }
    return cloneElement(base.Pressable(props), { 'data-disabled': props.disabled || props.accessibilityState?.disabled ? 'true' : undefined });
  },
  TextInput: Object.assign(function TextInput(props) {
    useHost(props, () => ({ name: props.accessibilityLabel, focus() {} }));
    fields.set(props.accessibilityLabel, props.onChangeText);
    return base.Text({ ...props, children: props.value });
  }, { State: { currentlyFocusedInput: () => (askPhone('cursor') ? {} : null) } }),
  Keyboard: { isVisible: () => askPhone('visible') },
  Linking: {
    openURL: (url) => {
      opened.push(url);
      return dialler();
    },
  },
  Alert: {
    alert: (title, text, buttons, options) => {
      if (noAlert) {
        throw new Error('Alert is broken');
      }
      const android = globalThis.__appStubs['react-native'].Platform.OS === 'android';
      const dropped = paused;
      const [old] = android && !dropped ? showing().filter((alert) => alert.drawn) : [];
      alerts.push({ title, text, buttons, options, up: !dropped, drawn: false, at: clock.now, watched: appWatchers.size });
      assert.ok(alerts.length < 60, 'the alerts keep replacing each other');
      if (old) {
        takeDown(old);
      }
      tellFalseActives('asked');
    },
  },
  AppState: {
    get currentState() {
      looked += 1;
      checkAppState('looking');
      return appState;
    },
    addEventListener: (name, watcher) => {
      checkAppState('listening');
      assert.equal(name, 'change');
      const entry = { watcher };
      appWatchers.add(entry);
      tellFalseActives('watched');
      return { remove: () => appWatchers.delete(entry) };
    },
  },
  BackHandler: {
    addEventListener: (name, handler) => {
      assert.equal(name, 'hardwareBackPress');
      hardware.push(handler);
      return { remove: () => hardware.splice(hardware.indexOf(handler), 1) };
    },
  },
  AccessibilityInfo: {
    ...base.AccessibilityInfo,
    announceForAccessibility: (line) => log.push(['say', line]),
    announceForAccessibilityWithOptions: (line) => log.push(['say', line]),
    sendAccessibilityEvent: (target, type) => log.push([type, target.name]),
  },
});
stubModule('react-native-safe-area-context', { SafeAreaView: (props) => createElement('div', {}, props.children) });
stubModule('expo-clipboard', { setStringAsync: async (text) => copied.push(text) });
stubModule('expo-file-system', {
  File: class extends Blob {
    constructor(uri) {
      super([uri]);
    }
  },
});
stubModule('expo-router', {
  ...globalThis.__appStubs['expo-router'],
  router: { navigate() {}, back: () => (stopped ? stopped() : leave?.()), canGoBack: () => true },
  usePreventRemove: (on, callback) => {
    stopped = on ? callback : null;
  },
  useIsFocused: () => {
    const [focused, set] = React.useState(true);
    setFocused = set;
    return focused;
  },
  useLocalSearchParams: () => {
    const [handoff, setHandoff] = React.useState(first);
    go = setHandoff;
    return { handoff };
  },
});
stubModule('../photo', {
  holdPhoto() {},
  endFlow() {},
  finishPhoto() {},
  discardPhoto() {},
  preparePhoto: async (uri, key) => ({ uri: `${uri}.resized`, key, base64: 'QUJD' }),
});
const { httpApi } = await appModule('api/http.ts');
stubModule('../api', { ...(await appModule('api/types.ts')), api: httpApi('https://api.test.invalid'), usingMock: false });
const { handOff } = await appModule('handoff.ts');

export const CLASSIFIED = example('classify.response.json');
const SF = { lat: 37.7614, lng: -122.4313 };
export const CHECKED = { ...example('context.response.json'), nearby_open: [] };

export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
export const asked = [];
export const reports = [];
let answerCheck = () => json(CHECKED);
let answerPhoto = () => json(CLASSIFIED);

export function checkWith(answer) {
  answerCheck = answer;
}

export function dialWith(answer) {
  dialler = answer;
}

export function dialFails() {
  const calls = { made: 0, caught: 0 };
  dialler = () => {
    const call = Promise.reject(new Error('This phone cannot place a call.'));
    const { then } = call;
    then.call(call, undefined, () => {});
    call.then = (done, failed) => {
      calls.caught += failed ? 1 : 0;
      return then.call(call, done, failed);
    };
    calls.made += 1;
    return call;
  };
  return calls;
}

export function phoneIs(os) {
  globalThis.__appStubs['react-native'].Platform.OS = os;
}

export function takeDown(alert) {
  alert.up = false;
  if (globalThis.__appStubs['react-native'].Platform.OS === 'android') {
    alert.options.onDismiss?.();
  }
}

/** The alert in front: the newest one, which on an iPhone can stand in front of older ones. */
export const front = () => showing().at(-1);

export async function pressAlert(text) {
  const alert = front();
  assert.ok(alert, `an alert is up to press ${text} on`);
  alert.up = false;
  alert.buttons.find((button) => button.text === text).onPress();
  await settle();
}

/** Somebody reads each alert for five seconds and closes it, until none is up. */
export async function closeAlerts() {
  for (let i = 0; showing().length > 0; i += 1) {
    assert.ok(i < 10, 'Close brings the alert back for ever');
    passTime(5000);
    await pressAlert('Close');
  }
}

/**
 * What lies between two tests: nobody types, the phone can call, the person has been out of the app
 * and is back, so a call is over. What is still up is read and closed, and a minute passes.
 */
export async function rest() {
  breakAppState(false);
  breakAlert(false);
  setKeyboard();
  dialWith(async () => true);
  turnApp('background');
  turnApp('active');
  await closeAlerts();
  passTime(60000);
}

const isAndroid = () => globalThis.__appStubs['react-native'].Platform.OS === 'android';

function checkAppState(part) {
  if (broken === true || broken === part) {
    throw new Error('AppState is broken');
  }
}

/**
 * Every look at AppState throws from now on, and so does every try to watch it, until it is mended. With 'listening',
 * only the try to watch it throws, as in React Native when the phone gives the app no AppState.
 */
export function breakAppState(on = true) {
  broken = on;
}

/** Every alert the app asks for throws from now on, until it is mended. */
export function breakAlert(on = true) {
  noAlert = on;
}

/**
 * The phone has the app in the background already, and the app hasn't heard of it. An alert asked for now is lost without a
 * word: Android drops it, and an iPhone gives it no place on the screen (RCTAlertController.mm, RCTKeyWindow in RCTUtils.mm).
 */
export function pausePhone() {
  paused = true;
  holdTimers(isAndroid());
}

function askPhone(part) {
  keyboard.asked += 1;
  if (keyboard.broken === part) {
    throw new Error(`the phone cannot say: ${part}`);
  }
  return keyboard[part];
}

export function setKeyboard(state = {}) {
  Object.assign(keyboard, { visible: false, cursor: false, broken: null, asked: 0, ...state });
}

export function tellApp(state) {
  appState = state;
  for (const { watcher } of [...appWatchers]) {
    watcher(state);
  }
}

export function falseActiveWhen(moment, times) {
  planned = { moment, times, sent: 0 };
  return planned;
}

function tellFalseActives(moment) {
  if (planned?.moment !== moment) {
    return;
  }
  const now = planned;
  planned = null;
  while (now.sent < now.times) {
    now.sent += 1;
    tellApp('active');
  }
}

export function drawAlerts() {
  for (const alert of showing()) {
    alert.drawn = true;
  }
}

export function turnApp(state) {
  paused = state === 'background';
  if (state === 'active') {
    drawAlerts();
  }
  tellApp(state);
  holdTimers(paused && isAndroid());
}

/**
 * Android builds the screen anew, after a new text size for example: Expo's AndroidManifest.xml leaves that out of
 * configChanges, and its MainActivity starts from onCreate(null). The app hears that it is paused, that the alert on the
 * old screen is gone (AlertFragment.onDismiss), and that it is active. An alert that was still on its way
 * comes up on the new screen.
 */
export function rebuildScreen() {
  tellApp('background');
  showing().filter((alert) => alert.drawn).forEach(takeDown);
  tellApp('active');
}

export const watching = () => appWatchers.size;

/** The app is started anew: nothing of the one before listens any more. */
export function startApp() {
  appWatchers.clear();
  appState = 'active';
  paused = false;
}

export const looks = () => looked;

export const type = (field, text) => fields.get(field)(text);

globalThis.fetch = async (url, init = {}) => {
  const path = new URL(url).pathname;
  asked.push(path);
  if (path === '/classify') {
    return answerPhoto(init.signal);
  }
  if (path === '/context') {
    return answerCheck();
  }
  assert.equal(path, '/report');
  return new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    reports.push({ label: JSON.parse(init.body).chosen_label, sent: init.body, answer: (body, status) => resolve(json(body, status)), fail: () => reject(new TypeError('Network request failed')) });
  });
};

export const settle = async () => {
  for (let i = 0; i < 12; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  drawAlerts();
};

const photo = (key, where = SF) => handOff({ uri: `file:///${key}.jpg`, key, language: 'en', note: '', ...where, address: '200 Main St', source: 'gps' });

/** Opens Result on the phone in `os`. The app picks some sizes once, when it is loaded, so for Android the process has to be one from asPhone.mjs. */
export async function open(t, options = {}) {
  const { where = SF, check = CHECKED, classify = () => json(CLASSIFIED), os = 'ios', gone = false, batched = false } = options;
  for (const list of [log, opened, asked, reports, hardware, alerts, copied]) {
    list.length = 0;
  }
  handlers.clear();
  setKeyboard();
  answerCheck = typeof check === 'function' ? check : () => json(check);
  answerPhoto = classify;
  first = gone ? 'no longer loaded' : photo('one', where);
  phoneIs(os);
  const live = await liveApp('app/result.tsx', 'default');
  if (batched) {
    live.batch();
  }
  let up = true;
  let slow = false;
  const close = () => {
    if (up) {
      up = false;
      stopped = null;
      live.unmount();
    }
  };
  t.after(async () => {
    close();
    await rest();
  });
  const wanted = options.os ?? 'ios';
  const { Platform } = globalThis.__appStubs['react-native'];
  assert.deepEqual({ now: Platform.OS, loadedAs: Platform.select({ ios: 'ios', default: 'android' }) }, { now: wanted, loadedAs: wanted }, 'Result is open on the phone that was asked for');
  leave = () => (slow ? live.holdFrames() : close());
  const pass = async (ms) => {
    await settle();
    passTime(ms);
    await settle();
  };
  await pass(2000);
  return {
    pass,
    settle,
    up: () => up,
    swipeBack: () => (stopped ? stopped() : leave()),
    slowly() {
      slow = true;
    },
    gone: close,
    cover: () => setFocused(false),
    uncover: () => setFocused(true),
    html: () => live.html(),
    text: () => shownText(live.html()),
    names: () => labels(live.html()),
    idOf: live.idOf,
    has: (label) => live.idOf(label) !== null,
    buttons: live.buttons,
    parts: live.parts,
    grab(label) {
      assert.ok(live.idOf(label), `${label} is on screen`);
      return handlers.get(label);
    },
    tap: (label) => live.press(label),
    holdEffects: live.holdEffects,
    holdFrames: live.holdFrames,
    release: live.release,
    async press(label) {
      live.press(label);
      await pass(2000);
    },
    async replacePhoto(key) {
      go(photo(key));
      await pass(2000);
    },
    async answer(which, body, status) {
      reports[which].answer(body, status);
      await settle();
    },
  };
}
