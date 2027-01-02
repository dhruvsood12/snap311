import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { appModule, freshModule, stubModule } from './appModules.mjs';
import { makePhone, source } from './fingers.mjs';
import { passTime } from './phoneClock.mjs';
import { liveApp } from './renderApp.mjs';
import { CHECKED, checkWith, example, json, open, opened, phoneIs, settle } from './resultScreen.mjs';

/**
 * A press on a 911 button goes out only if it belongs to a touch in which a finger landed on it (#393). Nothing here can call:
 * the fingers are made up, and `Linking` only writes down what it was asked for.
 */
const PHONES = [
  ['Android', { os: 'android' }],
  ['iPhone', { os: 'ios' }],
  ['iPhone, the fingers listed the other way round', { os: 'ios', order: 'last-first' }],
];
/** React Native delivers a press before the views hear the lift that brings it. Nothing here may hang on that. */
const KINDS = [['the press before the lift', {}], ['the press after the lift', { pressLast: true }]];
const PHOTO = [100, 150];
const TEXT = [50, 510];
const PHOTO_LEFT = [20, 300];
const BACK = [30, 28];
const TAB = [200, 760];
const ABOVE = [140, 224];
const BUTTONS = { One: [340, 424], Two: [300, 28] };

/** A page with two harmless buttons that stand for the 911 buttons, *One* on the page and *Two* in the bar above it. */
async function pageOn(options, { held = true, listens = true } = {}) {
  const { listening, inOwnWindow, noLatePress } = await freshModule('latePress.ts');
  const phone = makePhone(options);
  const said = [];
  const say = (name) => () => said.push(`${name} ${phone.world.now}`);
  const { Element } = phone;
  phone.root = new Element('root', null, [0, 0, 400, 800], held && listens ? { ...listening } : {});
  const button = (name, parent, rect) => {
    const { onPress, ...own } = held ? noLatePress(say(name)) : { onPress: say(name) };
    const element = phone.button(name, parent, rect, { onPress });
    Object.assign(element.props, own);
    new Element(`${name}'s label`, element, rect);
    return element;
  };
  const bar = new Element('bar', phone.root, [0, 0, 400, 56]);
  phone.button('Back', bar, [12, 6, 44, 44], { onPress: say('Back') });
  const two = button('Two', bar, [250, 4, 134, 48]);
  const page = new Element('page', phone.root, [0, 56, 400, 664]);
  const photo = new Element('photo', page, [16, 70, 368, 200]);
  const one = button('One', page, [300, 400, 84, 48]);
  new Element('text', page, [16, 500, 200, 20]);
  phone.button('Tab', phone.root, [150, 720, 100, 80], { onPress: say('Tab') });
  const over = (marked = true) => {
    phone.window = new Element('window', phone.root, [0, 0, 400, 800], held && marked ? { ...inOwnWindow } : {});
    new Element('words', phone.window, [0, 480, 400, 60]);
    button('Above', phone.window, [100, 200, 84, 48]);
  };
  return { phone, said, photo, page, over, one, two };
}

const names = (said) => said.map((one) => one.split(' ')[0]);
const presses = (said) => said.filter((one) => /^(One|Two|Above) /.test(one));
const taps = ({ phone }, at, name = 'finger') => {
  phone.down([name, ...at]);
  phone.wait(100);
  phone.up(name);
};

/** What lay under the thumb leaves the page, before the tap on the button or after it, in every way that leaves the button waiting. */
const GONE = {
  'a finger taps the button, then it leaves': ({ phone, photo }, at) => {
    phone.down(['thumb', ...PHOTO]);
    phone.wait(500);
    taps({ phone }, at);
    photo.remove();
    phone.up('thumb');
  },
  'it leaves, then a finger taps the button': ({ phone, photo }, at) => {
    phone.down(['thumb', ...PHOTO]);
    phone.wait(500);
    photo.remove();
    taps({ phone }, at);
    phone.up('thumb');
  },
  'the same, and the thumb moves a little': ({ phone, photo }, at) => {
    phone.down(['thumb', ...PHOTO]);
    phone.wait(500);
    photo.remove();
    taps({ phone }, at);
    phone.move('thumb', PHOTO[0], PHOTO[1] + 3);
    phone.up('thumb');
  },
  'the button first, then the thumb': ({ phone, photo }, at) => {
    phone.down(['finger', ...at]);
    phone.wait(100);
    phone.down(['thumb', ...PHOTO]);
    phone.wait(100);
    phone.up('finger');
    photo.remove();
    phone.up('thumb');
  },
  'both in the same instant': ({ phone, photo }, at) => {
    phone.down(['thumb', ...PHOTO], ['finger', ...at]);
    phone.wait(100);
    phone.up('finger');
    photo.remove();
    phone.up('thumb');
  },
  'a third finger on the text that is tapped later, and it lifts last but the thumb': ({ phone, photo }, at) => {
    phone.down(['thumb', ...PHOTO]);
    phone.down(['third', ...TEXT]);
    phone.down(['finger', ...at]);
    phone.wait(100);
    phone.up('finger');
    phone.up('third');
    photo.remove();
    phone.up('thumb');
  },
  'the same, it lifts first, and the thumb\'s part has left before': ({ phone, photo }, at) => {
    phone.down(['thumb', ...PHOTO]);
    phone.down(['third', ...TEXT]);
    photo.remove();
    phone.down(['finger', ...at]);
    phone.wait(100);
    phone.up('third');
    phone.up('finger');
    phone.up('thumb');
  },
};

for (const [who, options] of PHONES) {
  const ios = options.os === 'ios';

  for (const [name, run] of Object.entries(GONE)) {
    test(`${who}: something leaves under the thumb: ${name}: the next tap elsewhere calls nothing, and one on a button calls at once and once`, async () => {
      for (const [button, spot] of Object.entries(BUTTONS)) {
        for (const [where, at] of Object.entries({ text: TEXT, Back: BACK, Tab: TAB, ...BUTTONS })) {
          for (const wait of [40, 3000]) {
            for (const held of [false, true]) {
              const label = `${button}, then ${where} ${wait} ms later, ${held ? 'with the hold' : 'today'}`;
              const page = await pageOn(options, { held });
              run(page, spot);
              page.phone.wait(wait);
              const before = page.said.length;
              taps(page, at);
              const { now } = page.phone.world;
              const own = where in BUTTONS;
              const expected = ios ? (own || !held ? [`${button} ${now}`] : []) : own ? [`${where} ${now}`] : [];
              assert.deepEqual(presses(page.said.slice(before)), expected, label);
              page.phone.wait(wait);
              taps(page, TEXT);
              assert.deepEqual([presses(page.said.slice(before)), page.phone.errors], [expected, []], `${label}, and nothing after it`);
            }
          }
        }
      }
    });
  }

  test(`${who}: a finger rests on the button, another one lands somewhere else and lifts, on the page or in a window above it: the finger on the button still calls`, async () => {
    for (const [where, at, above] of [['a text', TEXT], ['the photo', PHOTO], ['the other button', BUTTONS.Two], ['a text above', TEXT, true], ['a button above', ABOVE, true]]) {
      for (const times of [1, 3]) {
        const said = [];
        for (const held of [false, true]) {
          const page = await pageOn(options, { held });
          page.phone.down(['finger', ...BUTTONS.One]);
          if (above) {
            page.over();
          }
          for (let i = 0; i < times; i += 1) {
            page.phone.wait(50);
            taps(page, at, 'other');
          }
          page.phone.up('finger');
          said.push(names(page.said));
        }
        assert.deepEqual(said[1], said[0], `${where}, ${times} times`);
        assert.ok(said[1].length > 0, `${where}: it calls`);
      }
    }
  });

  test(`${who}: a thumb rests and another finger has tapped the button; a window comes up, and a finger lands in it: the thumb's lift calls as it does today`, async () => {
    for (const last of ['thumb', 'above']) {
      const said = [];
      for (const held of [false, true]) {
        const page = await pageOn(options, { held });
        page.phone.down(['thumb', ...PHOTO]);
        taps(page, BUTTONS.One);
        page.over();
        page.phone.down(['above', ...TEXT]);
        page.phone.up(last === 'thumb' ? 'above' : 'thumb');
        page.phone.up(last);
        said.push(page.said);
      }
      assert.deepEqual(said, ios ? [['One 100'], ['One 100']] : [[], []], `${last} lifts last`);
    }
  });

  test(`${who}: a 911 button in a window of its own: one finger on it calls, also while a thumb rests on the page below. Accepted: an old press from below goes out there, as today`, async () => {
    for (const resting of ios ? [false, true] : [false]) {
      const page = await pageOn(options);
      taps(page, TEXT);
      if (resting) {
        page.phone.down(['thumb', ...PHOTO]);
      }
      page.over();
      taps(page, ABOVE);
      assert.deepEqual(names(page.said), ['Above'], resting ? 'a thumb rests below' : 'nothing below');
    }
    if (ios) {
      const page = await pageOn(options);
      page.phone.down(['thumb', ...PHOTO]);
      page.over();
      page.phone.down(['finger', ...ABOVE]);
      page.phone.up('thumb');
      page.phone.up('finger');
      assert.deepEqual(names(page.said), ['Above'], 'the thumb below lifts first');
    }
    const page = await pageOn(options);
    GONE['a finger taps the button, then it leaves'](page, BUTTONS.One);
    page.over();
    taps(page, TEXT);
    assert.deepEqual(names(page.said), ios ? ['One'] : []);
  });

  test(`${who}: the element of a finger on a button stays noted until that finger lifts, whatever lands elsewhere, also in a window that isn't marked`, async () => {
    for (const others of [[ABOVE], [ABOVE, TEXT]]) {
      const page = await pageOn(options);
      page.phone.down(['finger', ...BUTTONS.One]);
      page.over(false);
      others.forEach((at, i) => page.phone.down([`other ${i}`, ...at]));
      if (others.length > 1) {
        page.phone.up('other 1');
      }
      page.phone.up('finger');
      page.phone.up('other 0');
      assert.deepEqual(names(page.said), ['One']);
    }
  });

  test(`${who}: a finger that lands later in the same touch, while the thumb's part leaves, still lets the press out as today`, async () => {
    const said = [];
    for (const held of [false, true]) {
      const page = await pageOn(options, { held });
      page.phone.down(['thumb', ...PHOTO]);
      taps(page, BUTTONS.One);
      page.phone.down(['later', ...TEXT]);
      page.photo.remove();
      page.phone.up('thumb');
      page.phone.wait(50);
      page.phone.up('later');
      said.push(page.said);
    }
    assert.deepEqual(said, ios ? [['One 150'], ['One 150']] : [[], []]);
  });

  test(`${who}: an earlier touch, ended or taken away by the phone, leaves nothing behind for the next old press`, async () => {
    for (const ends of ['up', 'takeAway']) {
      const page = await pageOn(options);
      page.phone.down(['thumb', ...TEXT]);
      page.phone.down(['finger', ...BUTTONS.One]);
      page.phone.wait(50);
      page.phone.up('finger');
      page.phone[ends]('thumb');
      if (ends === 'takeAway') {
        page.phone.up('thumb');
      }
      const before = page.said.length;
      GONE['a finger taps the button, then it leaves'](page, BUTTONS.One);
      taps(page, TEXT);
      assert.deepEqual(page.said.slice(before), [], ends);
    }
  });

  test(`${who}: the views hear each lift before the press that it brings: one finger on either button calls, and an old press still doesn't go out with a tap elsewhere`, async () => {
    const page = await pageOn({ ...options, pressLast: true });
    taps(page, BUTTONS.One);
    taps(page, TEXT);
    taps(page, BUTTONS.Two);
    assert.deepEqual(names(page.said), ['One', 'Two']);
    for (const run of Object.values(GONE)) {
      const old = await pageOn({ ...options, pressLast: true });
      run(old, BUTTONS.One);
      const before = old.said.length;
      taps(old, TEXT);
      assert.deepEqual(old.said.slice(before), []);
    }
  });

  test(`${who}: accepted: two fingers land in the same instant, one of them on a text of the old touch: an old press goes out as today, or not at all`, async () => {
    for (const landing of [[['x', ...PHOTO_LEFT], ['y', ...TEXT]], [['y', ...TEXT], ['x', ...PHOTO_LEFT]]]) {
      const said = [];
      for (const held of [false, true]) {
        const page = await pageOn(options, { held });
        GONE['a third finger on the text that is tapped later, and it lifts last but the thumb'](page, BUTTONS.One);
        page.phone.down(...landing);
        page.phone.up('x');
        page.phone.up('y');
        said.push(page.said.length);
      }
      assert.deepEqual(said, ios ? [1, landing[0][0] === 'x' ? 1 : 0] : [0, 0], `${landing[0][0]} named first`);
    }
  });

  test(`${who}: two fingers land in the same instant beside one on the button, and any of them may lift last: it calls as today`, async () => {
    const [photo, text] = [['photo', ...PHOTO], ['text', ...TEXT]];
    for (const landing of [[photo, text], [text, photo]]) {
      for (const last of ['photo', 'text', 'finger']) {
        const said = [];
        for (const held of [false, true]) {
          const page = await pageOn(options, { held });
          page.phone.down(['finger', ...BUTTONS.One]);
          page.phone.down(...landing);
          ['finger', 'photo', 'text'].filter((one) => one !== last).forEach((one) => page.phone.up(one));
          page.phone.up(last);
          said.push(names(page.said));
        }
        assert.deepEqual(said, [['One'], ['One']], `${landing.map(([name]) => name)}, ${last} last`);
      }
    }
  });

  test(`${who}: only the finger on the button had no name at its landing, and a thumb lands beside it: it still calls`, async () => {
    for (const last of ['finger', 'thumb']) {
      let blank = true;
      const page = await pageOn({ ...options, name: (element) => (blank ? null : element) });
      page.phone.down(['finger', ...BUTTONS.One]);
      blank = false;
      page.phone.down(['thumb', ...PHOTO]);
      page.phone.up(last === 'finger' ? 'thumb' : 'finger');
      page.phone.up(last);
      assert.deepEqual(names(page.said), ['One'], `${last} last`);
    }
  });

  test(`${who}: a touch whose element had no name counts, and leaves nothing behind for a later old press`, async () => {
    let blank = true;
    const page = await pageOn({ ...options, name: (element) => (blank ? null : element) });
    taps(page, BUTTONS.One);
    blank = false;
    GONE['a finger taps the button, then it leaves'](page, BUTTONS.One);
    taps(page, TEXT);
    assert.deepEqual(names(page.said), ['One']);
  });

  test(`${who}: the event of a press lists no finger at all: it counts`, async () => {
    const page = await pageOn(options);
    page.phone.down(['finger', ...BUTTONS.One]);
    page.phone.up('finger');
    taps(page, TEXT);
    const { onResponderRelease } = page.one.props;
    page.one.props.onResponderRelease = (event) => {
      Object.defineProperty(event, 'nativeEvent', { value: { ...event.nativeEvent, changedTouches: [] } });
      onResponderRelease(event);
    };
    GONE['a finger taps the button, then it leaves'](page, BUTTONS.One);
    taps(page, TEXT);
    assert.deepEqual(names(page.said), ios ? ['One', 'One'] : ['One']);
  });

  test(`${who}: an event doesn't name the element, at the landing, at the lift or at both: the press counts`, async () => {
    for (const nothing of [null, undefined]) {
      for (const [landing, lift] of [[true, false], [false, true], [true, true]]) {
        for (const beside of [false, true]) {
          let blank = false;
          const page = await pageOn({ ...options, name: (element) => (blank ? nothing : element) });
          taps(page, TEXT);
          blank = landing;
          page.phone.down(['finger', ...BUTTONS.One]);
          if (beside) {
            page.phone.down(['thumb', ...PHOTO]);
          }
          blank = lift;
          page.phone.up('finger');
          if (beside) {
            page.phone.up('thumb');
          }
          assert.deepEqual(page.said, ['One 100'], `${nothing}, ${landing ? 'landing' : ''} ${lift ? 'lift' : ''} ${beside ? 'with a thumb' : 'alone'}`);
        }
      }
    }
  });

  test(`${who}: a finger's lift that is lost to a scroll or a cancelled touch leaves no old press for the next tap on the same spot, or the same as today`, async () => {
    for (const lost of ['takeAway', 'fingerScroll']) {
      for (const at of [PHOTO, TEXT, BACK]) {
        const said = [];
        for (const held of [false, true]) {
          const page = await pageOn(options, { held });
          page.phone.down(['thumb', ...PHOTO]);
          taps(page, BUTTONS.One);
          page.phone[lost](page.page);
          page.phone.up('thumb');
          const before = page.said.length;
          taps(page, at);
          assert.deepEqual(presses(page.said.slice(before)), [], `${lost}, ${held ? 'with the hold' : 'today'}`);
          said.push(page.said);
        }
        assert.deepEqual(said[1], said[0], lost);
      }
    }
  });

  test(`${who}: the button calls also if the outermost view hears nothing: one finger, and one beside a resting thumb as today`, async () => {
    const page = await pageOn(options, { listens: false });
    taps(page, TEXT);
    taps(page, BUTTONS.One);
    page.phone.down(['thumb', ...PHOTO]);
    taps(page, BUTTONS.One);
    page.phone.up('thumb');
    assert.deepEqual(page.said, ['One 200', ...(ios ? ['One 300'] : [])]);
  });

  test(`${who}: a key or a screen reader calls without any finger on the button: before any, after a tap elsewhere, and while a thumb rests`, async () => {
    const page = await pageOn(options);
    page.phone.click(page.one);
    taps(page, TEXT);
    page.phone.click(page.two);
    page.phone.down(['thumb', ...PHOTO]);
    page.phone.click(page.one);
    assert.deepEqual(page.said, ['One 0', 'Two 100', 'One 100']);
  });

  for (const [kind, more] of KINDS) test(`${who}, ${kind}: in every order of up to five steps, a press of today with a finger of its touch on the button still comes, and no other`, async () => {
    const spots = { p: PHOTO, b: BUTTONS.One, t: TEXT };
    const steps = {
      leaves: ({ photo }) => photo.remove(),
      cancels: ({ phone }) => phone.takeAway(),
      scrolls: ({ phone, page }) => phone.fingerScroll(page),
    };
    const play = async (order, held) => {
      const page = await pageOn({ ...options, ...more }, { held });
      const log = [];
      let own = false;
      for (const { lands, lifts, rests, step } of order) {
        const before = page.said.length;
        if (lands) {
          own = (rests && own) || lands.some(([, spot]) => spot === 'b');
          page.phone.down(...lands.map(([finger, spot]) => [finger, ...spots[spot]]));
        } else if (lifts) {
          page.phone.up(lifts);
        } else {
          steps[step](page);
        }
        log.push(...page.said.slice(before).filter(() => held || own));
        page.phone.wait(40);
      }
      assert.deepEqual(page.phone.errors, []);
      return log;
    };
    let [orders, calls] = [0, 0];
    const walk = async (order, down, next) => {
      if (down.length === 0 && order.some(({ lands }) => lands?.some(([, spot]) => spot === 'b'))) {
        const today = await play(order, false);
        assert.deepEqual(await play(order, true), today, JSON.stringify(order));
        orders += 1;
        calls += today.length;
      }
      if (order.length === 5) {
        return;
      }
      for (const lands of [['p'], ['b'], ['t'], ['p', 'b'], ['b', 'p']]) {
        if (down.length + lands.length <= 3 && !(lands.includes('p') && order.some(({ step }) => step === 'leaves'))) {
          const fingers = lands.map((spot, at) => [`finger ${next + at}`, spot]);
          await walk([...order, { lands: fingers, rests: down.length > 0 }], [...down, ...fingers.map(([finger]) => finger)], next + lands.length);
        }
      }
      for (const finger of down) {
        await walk([...order, { lifts: finger }], down.filter((one) => one !== finger), next);
      }
      if (down.length > 0 && !order.some(({ step }) => step)) {
        for (const step of Object.keys(steps)) {
          await walk([...order, { step }], down, next);
        }
      }
    };
    await walk([], [], 0);
    assert.ok(orders > 250 && calls > 100, `${orders} orders with ${calls} calls`);
  });
}

const LINK = 'In danger? Call 911';
const RED = 'Call 911';
const FIX = { lat: 37.7614, lng: -122.4313, address: '200 Main St', accuracy: 12, source: 'gps' };
const REPORT = { ...example('report.response.json'), language: 'en' };
const DANGER = { ...REPORT, emergency: true };
let found = async () => FIX;
let looked = async () => [FIX];
let asked = {};
const router = globalThis.__appStubs['expo-router'];
stubModule('expo-router', {
  ...router,
  Stack: Object.assign(function Stack() { return null; }, { Screen: () => null }),
  ThemeProvider: function ThemeProvider({ children }) { return children; },
  DarkTheme: { colors: {} },
  DefaultTheme: { colors: {} },
  useLocalSearchParams: () => ({ ...router.useLocalSearchParams(), ...asked }),
});
stubModule('react-native-safe-area-context', { ...globalThis.__appStubs['react-native-safe-area-context'], useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) });
stubModule('../welcomeStore', { welcome: { shouldShow: () => false, opened() {}, markSeen() {} } });
stubModule('expo-status-bar', { StatusBar: () => null });
stubModule('convex/react', { ...globalThis.__appStubs['convex/react'], ConvexProvider: function ConvexProvider({ children }) { return children; } });
stubModule('../photo', { ...globalThis.__appStubs['../photo'], loadJournal() {}, sweepPhotoCache() {} });
stubModule('../../location', { ...(await appModule('location.ts')), photoLocation: async () => null, locateHere: () => found() });
stubModule('../location', { ...(await appModule('location.ts')), geocodeAddress: () => looked() });
stubModule('../../photo', { discardPhoto() {}, photoFinished: () => false, recordPicked() {}, releasePhoto() {}, sweepPhotoCache() {} });
stubModule('expo-image-picker', {
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  launchCameraAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///one.jpg', exif: null }] }),
  launchImageLibraryAsync: async () => ({ canceled: true }),
});

const words = (nodes) => nodes.map((node) => (typeof node === 'string' ? node : words(node.children))).join('');
const nameOf = (part) => (part.props.accessibilityLabel ?? words(part.hosts)).replace(/\s+/g, ' ');
const holds = (outer, inner) => inner.id !== outer.id && inner.id.startsWith(outer.id) && './#'.includes(inner.id[outer.id.length]);
const hosts = (live) => live.parts().filter((part) => part.host);
const isCall = (name) => name === LINK || name === RED;

const app = await liveApp('app/_layout.tsx', 'default');
const outer = hosts(app).find((part) => part.type.name === 'View');
const OUTER = Object.fromEntries(Object.entries(outer.props).filter(([name]) => name.startsWith('onTouch')));

function later() {
  let give;
  const answer = new Promise((resolve) => { give = resolve; });
  return { answer, give };
}

async function report(t) {
  const live = await liveApp('app/(tabs)/index.tsx', 'default');
  const tabs = ['index', 'map', 'about'];
  const bar = await liveApp('components/TabBar.tsx', 'TabBar', {
    state: { index: 0, routes: tabs.map((name) => ({ key: name, name })) },
    descriptors: { index: { options: { title: 'Report' } }, map: { options: { title: 'Map' } }, about: { options: { title: 'About' } } },
    emitter: { emit: () => ({ defaultPrevented: true }) },
    navigateToTab() {},
    insets: { bottom: 34 },
  });
  t.after(() => [live, bar].forEach((one) => one.unmount()));
  return { live, pages: [live, bar], button: LINK, elsewhere: ['Step 1 of 2', 'Map', 'About'] };
}

async function writing(t) {
  const screen = await open(t);
  await screen.press('Write my report');
  return { screen, pages: [screen], elsewhere: ['Step 2 of 2', 'Back. Result'] };
}

/** Each 911 button on its own page: what the thumb rests on, and what makes that leave. */
const PLACES = {
  'Call 911 on the red card, before the tap': async (t) => {
    const { screen, ...page } = await writing(t);
    return { ...page, button: RED, under: 'Write my report', leaves: () => screen.answer(0, DANGER) };
  },
  'Call 911 on the red card, after the tap': async (t) => {
    const { screen, ...page } = await writing(t);
    const { answer, give } = later();
    checkWith(() => answer);
    await screen.press('Change category');
    await screen.press('Damaged sidewalk, Image model, 0.11');
    await screen.press('Use this category');
    await screen.answer(0, DANGER);
    return { ...page, button: RED, after: true, under: 'Checking open city reports within 75 m…', leaves: async () => { give(json(CHECKED)); await settle(); } };
  },
  'the link on Result, before the tap': async (t) => {
    const { screen, ...page } = await writing(t);
    return { ...page, button: LINK, under: 'Write my report', leaves: () => screen.answer(0, REPORT) };
  },
  'the link on Result, after the tap': async (t) => {
    const { screen, ...page } = await writing(t);
    return { ...page, button: LINK, after: true, under: 'Claude is writing it in English…', leaves: () => screen.answer(0, REPORT) };
  },
  'the link on Report, before the tap': async (t) => {
    const { answer, give } = later();
    found = () => answer;
    const page = await report(t);
    page.live.press('Take photo');
    await settle();
    return { ...page, under: 'Finding the location…', leaves: async () => { give(FIX); await settle(); } };
  },
  'the link on Report, after the tap': async (t) => {
    const { answer, give } = later();
    found = async () => 'denied';
    looked = () => answer;
    const page = await report(t);
    page.live.press('Take photo');
    await settle();
    const field = () => hosts(page.live).find((part) => part.props.accessibilityLabel === 'Street address' && part.props.onSubmitEditing).props;
    field().onChangeText('200 Main St');
    field().onSubmitEditing();
    await settle();
    return { ...page, after: true, under: 'Looking up 200 Main St…', leaves: async () => { give([FIX]); await settle(); } };
  },
};

/**
 * The pages on the phone: one element for each of their own, in rows below each other, for as long as the page keeps it. A 911
 * button has what the app gave it, and `Linking` writes the call down. Any other button only writes down its name.
 */
function onPhone(t, options, pages, held = true) {
  const phone = makePhone(options);
  phoneIs(options.os);
  t.after(() => phoneIs('ios'));
  phone.root = new phone.Element('root', null, [], held ? OUTER : {});
  opened.length = 0;
  const elements = new Map();
  const said = [];
  const draw = () => {
    const all = pages.flatMap((page, at) => hosts(page).map((part) => ({ ...part, id: `${at}${part.id}` })));
    for (const [id, element] of [...elements]) {
      if (!all.some((part) => part.id === id)) {
        elements.delete(id);
        if (!element.gone) {
          element.remove();
        }
      }
    }
    let rows = 0;
    const leaf = (part) => !all.some((one) => holds(part, one));
    for (const part of all) {
      const name = nameOf(part);
      if (!elements.has(part.id)) {
        const parent = elements.get(all.filter((one) => holds(one, part)).at(-1)?.id) ?? phone.root;
        const props = () => elements.get(part.id).given;
        const press = (event) => (isCall(name) ? props().onPress(held ? event : undefined) : said.push(name));
        const element = part.props.onPress ? phone.button(name, parent, [], { onPress: press, disabled: part.props.disabled }) : new phone.Element(name, parent, []);
        if (held && part.props.onTouchStart) {
          element.props.onTouchStart = (event) => props().onTouchStart(event);
        }
        elements.set(part.id, element);
      }
      const height = all.filter((one) => (one === part || holds(part, one)) && leaf(one)).length * 10;
      Object.assign(elements.get(part.id), { name, given: part.props, rect: [0, rows, 400, height] });
      rows += leaf(part) ? 10 : 0;
    }
    phone.root.rect = [0, 0, 400, rows];
  };
  const at = (name) => {
    const element = [...elements.values()].find((one) => one.name === name && (!isCall(name) || one.given.onPress));
    assert.ok(element, `${name} is on the page`);
    const [x, y, width, height] = element.rect;
    return [x + width / 2, y + height / 2];
  };
  const wait = (ms) => {
    phone.wait(ms);
    passTime(ms);
  };
  const tap = (name) => {
    phone.down(['finger', ...at(name)]);
    wait(100);
    phone.up('finger');
  };
  const click = (name) => phone.click([...elements.values()].find((one) => one.name === name && one.given.onPress));
  draw();
  return { phone, draw, at, wait, tap, click, said };
}

const REACHED = {
  'Call 911 on the red card': async (t) => {
    const { screen, ...page } = await writing(t);
    await screen.answer(0, DANGER);
    return { ...page, button: RED };
  },
  'the link on Result': async (t) => ({ ...(await writing(t)), button: LINK }),
  'the link on Report': (t) => report(t),
};

for (const [who, options] of PHONES) {
  const ios = options.os === 'ios';

  for (const [where, go] of Object.entries(REACHED)) for (const [kind, more] of KINDS) {
    test(`${who}, ${kind}, ${where}: one finger lands on something else and lifts, then one finger on the button calls at once, and a key or a screen reader calls without any finger`, async (t) => {
      const { pages, button, elsewhere } = await go(t);
      const page = onPhone(t, { ...options, ...more }, pages);
      page.click(button);
      assert.deepEqual(opened, ['tel:911'], 'a key, before any finger');
      for (const name of elsewhere) {
        opened.length = 0;
        page.tap(name);
        assert.deepEqual(opened, [], name);
        page.tap(button);
        assert.deepEqual(opened, ['tel:911'], `after ${name}`);
        page.tap(name);
        page.click(button);
        assert.deepEqual(opened, ['tel:911', 'tel:911'], `a key, after ${name}`);
      }
      assert.deepEqual(page.phone.errors, []);
    });
  }

  for (const [where, go] of Object.entries(PLACES)) {
    test(`${who}, ${where}: what lay under the thumb leaves: the next tap elsewhere calls nothing, and the next one on the button calls at once and once`, async (t) => {
      const { elsewhere } = await go(t);
      for (const next of [...elsewhere, 'the button']) {
        for (const held of [false, true]) {
          await t.test(`${next}, ${held ? 'with the hold' : 'today'}`, async (one) => {
            const { pages, button, under, leaves, after } = await go(one);
            const page = onPhone(one, options, pages, held);
            const rested = page.phone.root.hit(...page.at(under));
            page.phone.down(['thumb', ...page.at(under)]);
            page.wait(500);
            const goes = async () => {
              await leaves();
              page.draw();
              assert.ok(rested.gone, `${under} has left the page`);
            };
            if (!after) {
              await goes();
            }
            page.tap(button);
            page.wait(200);
            if (after) {
              await goes();
            }
            page.phone.up('thumb');
            page.wait(500);
            assert.deepEqual([opened, page.said], [[], []], 'the tap beside the thumb');
            page.tap(next === 'the button' ? button : next);
            assert.deepEqual(opened, next === 'the button' || (ios && !held) ? ['tel:911'] : [], next);
            page.wait(1000);
            opened.length = 0;
            page.tap(elsewhere[0]);
            assert.deepEqual([opened, page.phone.errors], [[], []], 'and nothing after it');
          });
        }
      }
    });
  }

  test(`${who}: the red card has only just been drawn, with React still to run its effects, and the first touch after it is on Call 911: it calls at once`, async (t) => {
    const { screen, pages, elsewhere } = await writing(t);
    const page = onPhone(t, options, pages);
    page.tap(elsewhere[0]);
    screen.holdEffects();
    await screen.answer(0, DANGER);
    page.draw();
    page.tap(RED);
    assert.deepEqual(opened, ['tel:911']);
    screen.release();
  });
}

test("the app's outermost view listens, and every page lies in it", async () => {
  const { listening } = await appModule('latePress.ts');
  assert.deepEqual(OUTER, { ...listening });
  const around = hosts(app).filter((part) => !holds(outer, part) && part !== outer).map((part) => part.type.name);
  assert.deepEqual(around, ['ThemeProvider']);
  assert.ok(hosts(app).some((part) => part.type.name === 'Stack' && holds(outer, part)));
});

const SRC = new URL('../src/', import.meta.url);
const files = readdirSync(SRC, { recursive: true }).filter((path) => /\.tsx?$/.test(path)).map((path) => [path, readFileSync(new URL(path, SRC), 'utf8')]);

/** Every place that writes 911's number or uses `call911`, and whether it's inside `{...noLatePress(…)}` on an element. */
function callsIn(path, code) {
  const file = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const calls = [];
  const visit = (node, around) => {
    const number = (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) && /^(tel:|sms:)?\s*\+?1?[\s-]*9-?1-?1$/.test(node.text);
    const one = ts.isIdentifier(node) && node.text === 'call911' && !ts.isImportSpecifier(node.parent) && !ts.isFunctionDeclaration(node.parent);
    if (number || one) {
      const at = around.findLastIndex((one) => ts.isCallExpression(one) && one.expression.getText(file) === 'noLatePress');
      const spread = at > 0 && ts.isJsxSpreadAttribute(around[at - 1]) ? around[at - 1].parent.parent : null;
      calls.push([path, spread?.tagName.getText(file) ?? 'not held']);
    }
    ts.forEachChild(node, (child) => visit(child, [...around, node]));
  };
  visit(file, []);
  return calls;
}

test('nothing in the app stops an event, so every landing on a 911 button reaches it', () => {
  assert.deepEqual(files.filter(([, code]) => /stop(Immediate)?Propagation|cancelBubble/.test(code.replace(/`stopPropagation`/g, ''))).map(([path]) => path), []);
});

test('every call to 911 on a page goes through the hold; the only other one is in the late alert, which is a window of the phone', () => {
  assert.deepEqual(files.flatMap(([path, code]) => callsIn(path, code)).sort(), [
    ['app/result.tsx', 'DestructiveButton'],
    ['components/DangerLink.tsx', 'TextLink'],
    ['lateWarning.ts', 'not held'],
  ]);
  assert.deepEqual(callsIn('a.tsx', "const a = <Pressable onPress={() => Linking.openURL('tel:911')} />;"), [['a.tsx', 'not held']]);
  assert.deepEqual(callsIn('a.tsx', 'const a = <Pressable onPress={call911} />;'), [['a.tsx', 'not held']]);
  assert.deepEqual(callsIn('a.tsx', "const { onPress } = noLatePress(() => Linking.openURL('tel:911')); const a = <Pressable onPress={onPress} />;"), [['a.tsx', 'not held']]);
});

test('both 911 labels are fixed text, and stay as long as their button, pressed or not and whatever the page does', async (t) => {
  for (const [path, tag, label] of [['app/result.tsx', 'DestructiveButton', RED], ['components/DangerLink.tsx', 'TextLink', LINK]]) {
    const code = files.find(([one]) => one === path)[1];
    assert.equal(code.split(`label="${label}"`).length - 1, 1, `${path}: ${tag}`);
  }
  const seen = new Map();
  const met = new Set();
  const look = (where, page) => {
    for (const button of hosts(page).filter((part) => part.props.onPress && isCall(nameOf(part)))) {
      const inside = hosts(page).filter((part) => holds(button, part)).map((part) => part.id).join();
      assert.ok(inside, 'the label is an element of its own');
      assert.equal(seen.get(button.id) ?? inside, inside);
      seen.set(button.id, inside);
      met.add(`${where}: ${nameOf(button)}`);
      const { children } = button.props;
      if (typeof children === 'function') {
        const [up, down] = [false, true].map((pressed) => children({ pressed }));
        assert.deepEqual([up.type, up.key, up.props.children], [down.type, down.key, down.props.children]);
      }
    }
  };
  for (const answer of [REPORT, DANGER]) {
    const { screen } = await writing(t);
    look('Result', screen);
    await screen.press('Change category');
    look('Result', screen);
    await screen.press('Damaged sidewalk, Image model, 0.11');
    look('Result', screen);
    await screen.press('Cancel');
    look('Result', screen);
    await screen.answer(0, answer);
    look('Result', screen);
    const card = screen.has(RED);
    for (let i = 0; i < 2; i += 1) {
      await screen.press('Why this route');
      look('Result', screen);
    }
    assert.equal(screen.has(RED), card, 'the page is drawn anew with the card still on it');
    await screen.press('Change category');
    look('Result', screen);
  }
  found = async () => 'denied';
  const { live } = await report(t);
  look('Report', live);
  live.press('Take photo');
  look('Report', live);
  await settle();
  look('Report', live);
  assert.deepEqual([...met].sort(), [`Report: ${LINK}`, `Result: ${RED}`, `Result: ${LINK}`]);
});

test('no 911 button lies in a window of its own: only the welcome opened from About is one, and it says so', async (t) => {
  const { inOwnWindow } = await appModule('latePress.ts');
  const layout = files.find(([path]) => path === 'app/_layout.tsx')[1];
  assert.deepEqual(files.filter(([, code]) => /presentation:|\bModal\b|FullWindowOverlay/.test(code)).map(([path]) => path), ['app/_layout.tsx']);
  assert.equal(layout.split('presentation:').length - 1, 1);
  assert.match(layout.replace(/\s+/g, ' '), /name="welcome" options=\{\(\{ route \}\) => \(\{ presentation: \(route\.params as \{ from\?: string \} \| undefined\)\?\.from === 'about' \? 'fullScreenModal' : 'card'/);
  for (const from of ['about', undefined]) {
    asked = { from };
    const live = await liveApp('app/welcome.tsx', 'default');
    t.after(() => live.unmount());
    const [root] = hosts(live);
    assert.equal(root.props.onTouchStartCapture, from ? inOwnWindow.onTouchStartCapture : undefined, String(from));
    assert.ok(hosts(live).every((part) => part === root || holds(root, part)));
    assert.ok(!hosts(live).some((part) => isCall(nameOf(part))));
  }
  asked = {};
});

test('what the made-up phones are built on is still so in this version of React Native and of react-native-screens', () => {
  const kt = 'ReactAndroid/src/main/java/com/facebook/react/';
  const print = (path) => createHash('sha256').update(source(path)).digest('hex').slice(0, 16);
  const files = {
    [`${kt}uimanager/JSTouchDispatcher.kt`]: 'e781e85b566d299d',
    [`${kt}uimanager/events/TouchesHelper.kt`]: 'c23f4cecd710c508',
    [`${kt}views/scroll/ScrollEvent.kt`]: '470dc21a5eee4bdd',
    'React/Fabric/RCTSurfaceTouchHandler.mm': '7a3f2f2598c72902',
    'React/Fabric/Mounting/ComponentViews/ScrollView/RCTScrollViewComponentView.mm': '3612cca094b7513c',
    'Libraries/Components/ScrollView/ScrollView.js': '5c99c1de2118ffd4',
  };
  assert.deepEqual(Object.fromEntries(Object.keys(files).map((path) => [path, print(path)])), files, 'one of these files has changed: read it again and compare scripts/fingers.mjs and src/latePress.ts with it');
  const flags = source('src/private/featureflags/ReactNativeFeatureFlags.js');
  assert.match(flags, /createJavaScriptFlagGetter\('enableNativeEventTargetEventDispatching', true\)/);
  assert.match(flags, /createNativeFlagGetter\('shouldTriggerResponderTransferOnScrollAndroid', false\)/);
  assert.match(source('Libraries/Renderer/implementations/ReactFabric-prod.js'), /null != eventTarget &&\s*reactPrivateInterface\.dispatchNativeEvent\(/, "a finger's event reaches nobody if its element has left the page");
  assert.match(source('ReactCommon/react/renderer/uimanager/UIManagerBinding.cpp'), /if \(instanceHandle\.isUndefined\(\)\) \{\s*return jsi::Value::null\(\);/, 'the same, on the phone');
  const screens = readFileSync(new URL('../node_modules/react-native-screens/ios/RNSScreen.mm', import.meta.url), 'utf8');
  assert.match(screens, /if \(self\.window != nil && !\[self isMountedUnderScreenOrReactRoot\]\) \{\s*if \(_touchHandler == nil\) \{\s*_touchHandler = \[RCTSurfaceTouchHandler new\];/, 'a screen in a window of its own has a touch handler of its own');
});
