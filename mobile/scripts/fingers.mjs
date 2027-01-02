import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const APP = fileURLToPath(new URL('../', import.meta.url));
const RN = 'node_modules/react-native/';
const need = createRequire(import.meta.url);

const REAL = [
  'src/private/renderer/events/dispatchNativeEvent.js',
  'src/private/renderer/events/ReactNativeResponder.js',
  'src/private/renderer/events/ReactNativeEventTypeMapping.js',
  'src/private/renderer/events/ResponderEvent.js',
  'src/private/renderer/events/LegacySyntheticEvent.js',
  'src/private/renderer/events/ResponderTouchHistoryStore.js',
  'src/private/webapis/dom/events/Event.js',
  'src/private/webapis/dom/events/EventTarget.js',
  'src/private/webapis/dom/events/internals/EventInternals.js',
  'src/private/webapis/dom/events/internals/EventTargetInternals.js',
  'Libraries/Pressability/Pressability.js',
  'Libraries/Pressability/PressabilityPerformanceEventEmitter.js',
  'Libraries/StyleSheet/Rect.js',
];
const baseName = (path) => path.split('/').pop().replace(/\.js$/, '');

export const source = (path) => readFileSync(join(APP, RN, path), 'utf8');

const { getDefaultConfig } = need('expo/metro-config');
const worker = need('@expo/metro-config/build/transform-worker/transform-worker.js');
const { transformer } = getDefaultConfig(APP);
const compiled = new Map();
await Promise.all(
  REAL.map(async (file) => {
    const { output, dependencies } = await worker.transform({ ...transformer }, APP, RN + file, Buffer.from(source(file)), {
      dev: false,
      hot: false,
      minify: false,
      platform: 'android',
      type: 'module',
      unstable_transformProfile: 'hermes-stable',
      customTransformOptions: { engine: 'hermes', environment: 'client' },
      experimentalImportSupport: false,
      inlineRequires: false,
    });
    compiled.set(baseName(file), { script: new vm.Script(output[0].data.code, { filename: file }), deps: dependencies.map((one) => one.name) });
  }),
);

const touch = (name) => ({ phasedRegistrationNames: { bubbled: name, captured: `${name}Capture` } });
const BUBBLING = { topTouchStart: touch('onTouchStart'), topTouchMove: touch('onTouchMove'), topTouchEnd: touch('onTouchEnd'), topTouchCancel: touch('onTouchCancel'), topClick: touch('onClick') };
const DIRECT = { topScroll: { registrationName: 'onScroll' } };

/** An element's number is unique in the whole app, so it is here for all phones of a test file. */
let tags = 0;

/**
 * One phone with React Native's own event code in it: what an event does in JavaScript is React Native's (REAL above).
 * What the phone sends is rebuilt here from the native source of each phone:
 * - Android: JSTouchDispatcher.kt 96-209 (every finger's event goes to the element under the first finger; nothing more
 *   once a native view has taken the fingers) and TouchesHelper.kt 95-155 (one event for each changed finger).
 * - iPhone: RCTSurfaceTouchHandler.mm 78-97 and 197-296 (each finger has its own element; one event for each element) and
 *   386-391 (a scroll view inside the page can't end the touches). The list of fingers has no fixed order there
 *   (Touch.h 16), so `order` turns it round, and for a second element once more. Its scroll event asks the elements only if a finger began the scroll
 *   (RCTScrollViewComponentView.mm 600, 786-845).
 * An element that is gone gets nothing, on either phone (UIManagerBinding.cpp 116-160).
 * `window` is a screen that an iPhone shows as a window of its own, above the page. It has its own touch handler, so it numbers
 * its fingers by itself, and each list holds only the fingers of one window (RNSScreen.mm, didMoveToWindow).
 *
 * A finger's own time, `timestamp`, is when it touched, not when the app hears of it. Android writes the event's time into
 * every finger in the list (TouchesHelper.kt 70, TouchEvent.kt 52). On an iPhone each finger has the time of its own last
 * event (RCTSurfaceTouchHandler.mm 70-71). `stamp` can take it away or spoil it, and `name` the
 * number of the element.
 *
 * React Native delivers a press before the views hear the lift that brings it (dispatchNativeEvent.js). With `pressLast` it's
 * the other way round, for code that shouldn't hang on that.
 */
export function makePhone({ os, order = 'first-first', stamp = (at) => at, name = (element) => element, pressLast = false }) {
  const world = { now: 0, slept: 0, timers: [], next: 1 };
  const setTimer = (call, ms = 0) => {
    world.timers.push({ id: world.next, at: world.now + ms, call });
    return world.next++;
  };
  const clearTimer = (id) => {
    world.timers = world.timers.filter((timer) => timer.id !== id);
  };
  const box = vm.createContext({
    console,
    setTimeout: setTimer,
    clearTimeout: clearTimer,
    Date: class extends Date { static now() { return 1000000 + world.now; } },
    performance: { now: () => world.now },
    process: { env: { NODE_ENV: 'production' } },
    __DEV__: false,
  });
  box.global = box;
  const stubs = {
    FabricUIManager: { getFabricUIManager: () => ({ setIsJSResponder() {} }) },
    NodeInternals: { getCurrentProps: (node) => node.props, getNativeElementReference: (node) => node },
    PlatformObjects: { setPlatformObject() {} },
    ReactNativeFeatureFlags: { __esModule: true, enableNativeEventTargetEventDispatching: () => true, shouldPressibilityUseW3CPointerEventsForHover: () => false },
    ReactNativeViewConfigRegistry: { customBubblingEventTypes: BUBBLING, customDirectEventTypes: DIRECT },
    SoundManager: { __esModule: true, default: { playTouchSound() {} } },
    UIManager: { __esModule: true, default: {} },
    Platform: { __esModule: true, default: { OS: os } },
    HoverState: { isHoverEnabled: () => false },
    invariant: (ok, text, ...args) => {
      if (!ok) {
        throw new Error(`invariant: ${text} ${args}`);
      }
    },
  };
  const loaded = {};
  const load = (name) => {
    const key = baseName(name);
    if (stubs[key]) {
      return stubs[key];
    }
    if (loaded[key]) {
      return loaded[key].exports;
    }
    if (!compiled.has(key)) {
      return need(name);
    }
    const module = { exports: {} };
    loaded[key] = module;
    const { script, deps } = compiled.get(key);
    box.__d = (factory) => factory(box, (at) => load(deps[at]), null, null, module, module.exports, deps.map((_, at) => at));
    script.runInContext(box);
    return module.exports;
  };
  const { default: EventTarget } = load('EventTarget');
  const { EVENT_TARGET_GET_THE_PARENT_KEY, EVENT_TARGET_GET_DECLARATIVE_LISTENER_KEY } = load('EventTargetInternals');
  const { getBubbledPropName, getCapturedPropName } = load('EventInternals');

  class Element extends EventTarget {
    constructor(name, parent, rect, props = {}) {
      super();
      Object.assign(this, { name, parent, rect, props, children: [], tag: (tags += 1), gone: false });
      parent?.children.push(this);
    }
    [EVENT_TARGET_GET_THE_PARENT_KEY]() {
      return this.parent;
    }
    [EVENT_TARGET_GET_DECLARATIVE_LISTENER_KEY](event, capture) {
      return this.props[capture ? getCapturedPropName(event) : getBubbledPropName(event)] ?? null;
    }
    contains(other) {
      for (let node = other; node; node = node.parent) {
        if (node === this) {
          return true;
        }
      }
      return false;
    }
    measure(answer) {
      const [x, y, width, height] = this.gone ? [0, 0, 0, 0] : this.rect;
      answer(x, y, width, height, x, y);
    }
    move(dx, dy) {
      const [x, y, width, height] = this.rect;
      this.rect = [x + dx, y + dy, width, height];
      this.children.forEach((child) => child.move(dx, dy));
    }
    remove() {
      this.gone = true;
      this.parent.children.splice(this.parent.children.indexOf(this), 1);
      this.children.slice().forEach((child) => child.remove());
    }
    hit(x, y) {
      const [left, top, width, height] = this.rect;
      if (x < left || y < top || x >= left + width || y >= top + height) {
        return null;
      }
      return this.children.reduceRight((found, child) => found ?? child.hit(x, y), null) ?? this;
    }
  }
  stubs.ReadOnlyElement = { __esModule: true, default: Element };
  const { default: dispatchNativeEvent } = load('dispatchNativeEvent');
  const { default: Pressability } = load('Pressability');

  const heard = [];
  const errors = [];
  let waiting = null;
  const late = [];
  const send = (target, type, payload) => {
    if (waiting) {
      waiting.push([target, type, payload]);
      return;
    }
    if (target.gone) {
      return;
    }
    heard.push([type, target.name]);
    try {
      dispatchNativeEvent(target, type, payload);
      late.splice(0).forEach((press) => press());
    } catch (error) {
      errors.push(error);
    }
  };

  const fingers = new Map();
  let first = null;
  let silent = false;
  let thrown = false;
  const android = os === 'android';
  const point = (finger) => ({ identifier: finger.id, pageX: finger.x, pageY: finger.y, target: name((android ? first : finger.target)?.tag), timestamp: stamp(android ? world.now : finger.at) });
  const room = (target) => (!android && phone.window?.contains(target) ? phone.window : null);
  const list = (within = null) => {
    const all = [...fingers.values()].filter((finger) => !finger.forgotten && finger.room === within).map(point);
    if (android) {
      return all.sort((a, b) => a.identifier - b.identifier);
    }
    return order === 'first-first' ? all : all.reverse();
  };
  const payload = (one, changed, touches) => ({ ...one, changedTouches: changed, touches });

  const phone = {
    os,
    world,
    heard,
    errors,
    Element,
    root: null,
    window: null,
    button(name, parent, rect, config) {
      const { onPress } = config;
      const press = new Pressability(pressLast ? { ...config, onPress: (event) => late.push(() => onPress(event)) } : config);
      return new Element(name, parent, rect, press.getEventHandlers());
    },
    wait(ms) {
      const end = world.now + ms;
      for (;;) {
        const [due] = world.timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at);
        if (!due) {
          break;
        }
        world.now = Math.max(world.now, due.at);
        clearTimer(due.id);
        due.call();
      }
      world.now = end;
    },
    down(...names) {
      const landed = names.map(([name, x, y]) => {
        const target = phone.root.hit(x, y);
        let id = 0;
        while ([...fingers.values()].some((finger) => finger.id === id && finger.room === room(target))) {
          id += 1;
        }
        const finger = { id, x, y, at: world.now, target, room: room(target) };
        if (android && fingers.size === 0) {
          first = finger.target;
          silent = false;
        }
        fingers.set(name, finger);
        if (android && !silent) {
          send(first, 'topTouchStart', payload(point(finger), [point(finger)], list()));
        }
        return finger;
      });
      if (!android) {
        const changed = landed.map(point);
        [...new Set(landed.map((finger) => finger.target))].forEach((target, at) => {
          send(target, 'topTouchStart', payload(changed[0], at > 0 && order !== 'first-first' ? changed.toReversed() : changed, list(landed[0].room)));
        });
      }
    },
    move(name, x, y) {
      const finger = fingers.get(name);
      Object.assign(finger, { x, y, at: world.now });
      if (android && !silent) {
        list().forEach((one, _, changed) => send(first, 'topTouchMove', payload(one, changed, list())));
      }
      if (!android && !finger.forgotten) {
        send(finger.target, 'topTouchMove', payload(point(finger), [point(finger)], list(finger.room)));
      }
    },
    up(...names) {
      const lifted = names.map((name) => {
        const finger = fingers.get(name);
        finger.at = world.now;
        fingers.delete(name);
        if (android && !silent) {
          send(first, 'topTouchEnd', payload(point(finger), [point(finger)], list()));
        }
        return finger;
      });
      if (!android) {
        const known = lifted.filter((finger) => !finger.forgotten);
        const changed = known.map(point);
        for (const target of new Set(known.map((finger) => finger.target))) {
          send(target, 'topTouchEnd', payload(changed[0], changed, list(lifted[0].room)));
        }
      }
      thrown &&= fingers.size > 0;
    },
    /** From now on the app hears nothing, until `hears`. Then it hears everything in its order, each finger with its own time. */
    busy() {
      waiting = [];
    },
    hears() {
      const late = waiting;
      waiting = null;
      late.forEach((one) => send(...one));
    },
    /** The phone sleeps. The app's clock goes on, the fingers' own doesn't. */
    sleeps(ms) {
      world.slept += ms;
    },
    /** A finger scrolls or pulls `scroll`. Android: the scroll view takes the fingers (ReactScrollView.kt 565-578). iPhone: only a scroll event. */
    fingerScroll(scroll, by = 0) {
      if (android) {
        phone.takeAway();
      }
      thrown = true;
      phone.appScroll(scroll, by);
    },
    /** The page goes on by itself after a finger has thrown it. For the iPhone that is still the finger's scroll. */
    coast(scroll, by) {
      thrown = true;
      phone.appScroll(scroll, by);
      thrown = false;
    },
    /** The app scrolls the page. Neither phone asks an element about it: ScrollEvent.kt 114-117 says so for every scroll, RCTScrollViewComponentView.mm 600 for this one. */
    appScroll(scroll, by) {
      scroll.children.forEach((child) => child.move(0, -by));
      send(scroll, 'topScroll', { responderIgnoreScroll: android || !thrown });
    },
    /** The phone takes the fingers away: a call comes in, a swipe back begins (RCTSurfaceTouchHandler.mm 343-383, JSTouchDispatcher.kt 49-67 and 196-209). */
    takeAway() {
      const changed = list();
      const targets = android ? changed.map(() => first) : [...new Set([...fingers.values()].filter((finger) => !finger.forgotten).map((finger) => finger.target))];
      if (!silent) {
        targets.forEach((target, at) => send(target, 'topTouchCancel', payload(changed[android ? at : 0], changed, [])));
      }
      silent = android;
      fingers.forEach((finger) => {
        finger.forgotten = !android;
      });
    },
    /** A press without a finger: a key, TalkBack, Switch Control (ViewGroupClickEvent.kt 21-29, Pressability.js 531-553). */
    click(element) {
      send(element, 'topClick', {});
    },
  };
  return phone;
}
