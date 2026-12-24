import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as layouts from '../src/mapLayout.ts';
import { STACK_SCALE } from '../src/textScale.ts';
import { appModule, fixture } from './appModules.mjs';
import { labels, liveApp, renderApp, screen, shownText } from './renderApp.mjs';
import { closedSummaryHeight, tabBarHeight } from './screenModel.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');
const NATIVE = join(HERE, '..', 'node_modules', 'react-native-maps', 'ios', 'AirMaps');
const source = (path) => readFileSync(join(SRC, path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const V1 = fixture('mapClusters.v1.json');
const PUBLIC = fixture('mapClusters.public.json');
const NOW = PUBLIC.now;
const MAP = 'app/(tabs)/map.tsx';
const native = () => globalThis.__appStubs['react-native'];

const PORTRAIT = { top: 47, bottom: 34, left: 0, right: 0 };
const UPRIGHT = [
  ['iPhone SE 3', 375, 667, 20, 0],
  ['iPhone 14', 390, 844, 47, 34],
  ['iPhone 15 Pro', 393, 852, 59, 34],
  ['iPhone 17 Pro', 402, 874, 62, 34],
  ['iPhone 15 Pro Max', 430, 932, 59, 34],
  ['Android 360x640', 360, 640, 24, 48],
  ['Android 360x800', 360, 800, 24, 24],
  ['Android 412x915', 412, 915, 24, 24],
];
const SIDEWAYS = [
  ['iPhone SE 3', 667, 375, 0, 0],
  ['iPhone 14', 844, 390, 0, 21],
  ['iPhone 15 Pro', 852, 393, 0, 21],
  ['iPhone 17 Pro', 874, 402, 0, 20],
  ['iPhone 15 Pro Max', 932, 430, 0, 21],
  ['Android 412x915', 915, 412, 24, 24],
];

function near(id, meters) {
  const first = V1.clusters[0];
  return { ...first, id, lat: first.lat + meters / 111000, latest: { ...first.latest, _id: `${id}-r` } };
}

async function onMap({ waiting = false, clusters = waiting ? undefined : V1.clusters, fontScale = 1, width = 390, height = 844, insets = PORTRAIT, os = 'ios', heading = null, notice = 0, key = 72, keyOpen = false, above = height - tabBarHeight(fontScale, insets.bottom), closed = closedSummaryHeight(fontScale), t }, check) {
  const saved = { ...screen };
  const realNow = Date.now;
  const stub = native();
  const { announceForAccessibilityWithOptions, sendAccessibilityEvent } = stub.AccessibilityInfo;
  const platform = stub.Platform.OS;
  const keys = await appModule('mapKey.ts');
  const said = [];
  const focused = [];
  const view = { above, closed, key, heading, notice, said, focused, card: 300, cards: [] };
  const measure = ({ owner, props, html }) => {
    if (owner === 'Summary') {
      const toggle = /data-label="(?:Show|Hide) key"/.test(html);
      const line = toggle ? view.closed - 63 : view.closed - 63 - (screen.fontScale >= STACK_SCALE ? 48 : 0);
      if (!/data-label="Show (?:the map|places as a list)"/.test(html)) {
        return { width: screen.width - 48, height: line, y: 52 };
      }
      const cap = Number(html.slice(0, html.indexOf('>')).match(/data-maxh="([\d.]+)"/)?.[1] ?? Infinity);
      const natural = !/ in \d+ places?\b/.test(shownText(html)) ? 54 : 63 + line + (html.includes('data-scroll="true"') ? 10 + view.key : 0);
      return { width: screen.width - 24, height: Math.min(natural, cap) };
    }
    if (owner === 'StaleNotice') {
      return { width: screen.width - 24, height: view.notice };
    }
    if (owner === 'ClusterCard') {
      if (html.includes('data-label="Close"')) {
        view.cards.push(styleOf(props.style));
        return { width: screen.width, height: view.card };
      }
      return view.heading === null ? null : { width: screen.width - 34, height: view.heading };
    }
    return owner === 'LiveMap' && props.collapsable !== false ? { width: screen.width, height: view.above } : null;
  };
  Object.assign(screen, { width, height, fontScale, clusters, insets, focused: true });
  Date.now = () => NOW;
  stub.Platform.OS = os;
  stub.AccessibilityInfo.announceForAccessibilityWithOptions = (text) => said.push(text);
  stub.AccessibilityInfo.sendAccessibilityEvent = (node) => focused.push(node.id);
  keys.chooseKey(keyOpen);
  t?.mock.timers.enable({ apis: ['setTimeout'] });
  const live = await liveApp(MAP, 'default', {}, measure);
  try {
    await check(live, view);
  } finally {
    live.unmount();
    t?.mock.timers.reset();
    Object.assign(screen, saved);
    Date.now = realNow;
    stub.Platform.OS = platform;
    Object.assign(stub.AccessibilityInfo, { announceForAccessibilityWithOptions, sendAccessibilityEvent });
  }
}

const down = { isWebSocketConnected: false, hasEverConnected: true, connectionRetries: 3 };
const markers = (live) => live.parts().filter((part) => part.host && part.type.name === 'Marker');
const pinOf = (live) => markers(live).find((part) => !part.props.accessibilityLabel.includes('Zoom in')).props.accessibilityLabel;
const styleOf = (style) => (Array.isArray(style) ? Object.assign({}, ...style.map(styleOf)) : style || {});
const cardOf = (live) => {
  const html = live.html();
  return html.slice(html.lastIndexOf('<div data-align="center"', html.indexOf('data-label="Close"')));
};
const scroller = (live) => live.parts().find((part) => part.host && part.owner === 'ClusterCard' && part.type.name === 'ScrollView');
const split = (live) => {
  const body = scroller(live);
  const inside = shownText(
    live
      .parts()
      .filter((part) => part.id.startsWith(`${body.id}/`) && part.host && part.type.name === 'Text')
      .map((part) => (typeof part.props.children === 'string' ? `${part.props.children} |` : ''))
      .join(' '),
  );
  return { inside, sticks: (text) => cardOf(live).includes(text) && !inside.includes(text) };
};

test('on iPhone and Android every pin and ring hands the map its spoken name as the title, with a callout that shows nothing', async () => {
  for (const os of ['ios', 'android']) {
    for (const clusters of [V1.clusters, [...V1.clusters, near('close-by', 200)]]) {
      await onMap({ os, clusters }, async (live) => {
        const found = markers(live);
        assert.ok(found.length >= 1, os);
        assert.equal(found.some((part) => part.props.accessibilityLabel.includes('Zoom in')), clusters.length > V1.clusters.length, `${os}: a ring is on the map only when two places are close`);
        for (const marker of found) {
          assert.ok(marker.props.accessibilityLabel.length > 5, os);
          assert.equal(marker.props.title, marker.props.accessibilityLabel, `${os}: VoiceOver reads "Map pin" for an annotation with no title`);
          const callouts = live.parts().filter((part) => part.type.name === 'Callout' && part.id.startsWith(marker.id));
          assert.equal(callouts.length, 1, `${os}: without a callout a title draws a bubble on tap`);
          assert.equal(callouts[0].props.tooltip, true, `${os}: a tooltip draws no bubble of its own`);
          const child = callouts[0].props.children;
          assert.deepEqual([styleOf(child.props.style), child.props.collapsable], [{ width: 1, height: 1 }, false]);
        }
      });
    }
  }
});

test('opening a pin says so in its title on both platforms', async () => {
  for (const os of ['ios', 'android']) {
    await onMap({ os }, async (live) => {
      const pin = pinOf(live);
      live.press(pin);
      const titles = markers(live).map((part) => part.props.title);
      assert.ok(titles.includes(`${pin}, selected`), `${os}: ${titles.join(' / ')}`);
    });
  }
});

test('on iPhone the empty callout lets every touch around the pin through; Android keeps its callout as it was', async () => {
  const callout = readFileSync(join(NATIVE, 'Callout', 'SMCalloutView.m'), 'utf8');
  const map = readFileSync(join(NATIVE, 'AIRMap.mm'), 'utf8');
  const width = Number(callout.match(/#define CALLOUT_MIN_WIDTH (\d+)/)[1]);
  const inset = callout.match(/self\.contentViewInset = UIEdgeInsetsMake\((\d+), (\d+), (\d+), (\d+)\);/).slice(1).map(Number);
  assert.deepEqual(inset, [12, 12, 12, 12]);
  assert.match(flat(map), /if \(!\[callout isPointInside:touchPointReal\]\) \{ return \[super hitTest:point withEvent:event\]; \}/, 'a see-through point goes to the map');
  await onMap({ os: 'ios' }, async (live) => {
    const callouts = live.parts().filter((each) => each.type.name === 'Callout');
    assert.equal(callouts.length, markers(live).length);
    for (const part of callouts) {
      assert.equal(part.props.alphaHitTest, true);
      const { top, left, bottom, right } = part.props.hitSlop;
      assert.ok(top >= inset[0] && left >= inset[1] && bottom >= inset[2], 'the callout reaches over its own margins');
      assert.ok(right >= width - inset[1] - 1, `and across the ${width} pt the library never goes below`);
    }
  });
  await onMap({ os: 'android' }, async (live) => {
    for (const part of live.parts().filter((each) => each.type.name === 'Callout')) {
      assert.deepEqual(Object.keys(part.props).sort(), ['children', 'tooltip']);
    }
  });
});

const need = (scale) => Math.max(48, 16 + 20 * scale) + 10 + 16 * scale;
const cardFor = ([, , height, top, bottom], scale) => {
  const above = height - tabBarHeight(scale, bottom);
  const closed = closedSummaryHeight(scale);
  const open = { screen: above, top, cardOpen: true, list: false };
  const first = layouts.mapLayout({ ...open, fullSummary: closed, summary: closed });
  const bare = closed - (scale >= STACK_SCALE ? 48 : 0);
  const settled = layouts.mapLayout({ ...open, fullSummary: first.compact ? closed : bare, summary: first.compact ? 54 : bare });
  return layouts.cardRoom(settled, above);
};
const headingOf = (lines, scale) => (28 * lines + 6 + 18) * scale;
const fixedHead = (heading, scale) => 16 + Math.max(48, 36 * scale) + heading;
const bodyUnder = (room, head) => room - 31 - head;

test('the card header scrolls exactly when a whole button and a line of text no longer fit under it', () => {
  for (const scale of [1, 1.3, 2]) {
    for (const heading of [52 * scale, 200]) {
      const edge = 31 + fixedHead(heading, scale) + need(scale);
      assert.equal(layouts.cardHeaderScrolls(edge, scale, heading), false, `${scale} ${heading}: just fits`);
      assert.equal(layouts.cardHeaderScrolls(edge - 1, scale, heading), true, `${scale} ${heading}: one point short`);
    }
    assert.equal(layouts.cardHeaderScrolls(31 + fixedHead(headingOf(1, scale), scale) + need(scale), scale, null), false, 'before the title is measured it counts as one line');
    assert.equal(layouts.cardHeaderScrolls(30 + fixedHead(headingOf(1, scale), scale) + need(scale), scale, null), true);
  }
  assert.equal(layouts.cardHeaderScrolls(null, 2, 300), false, 'nothing moves before the screen is measured');
  assert.equal(layouts.cardRoom(layouts.mapLayout({ screen: 0, top: 0, fullSummary: 120, summary: 120, cardOpen: true, list: false }), 0), null);
  assert.equal(layouts.cardRoom(layouts.mapLayout({ screen: 700, top: 47, fullSummary: 100, summary: 100, cardOpen: true, list: false }), 700), 420, 'the card takes its share of the screen');
  assert.equal(layouts.cardRoom(layouts.mapLayout({ screen: 259, top: 0, fullSummary: 148, summary: 54, cardOpen: true, list: false }), 259), 259 - 66, 'or everything under the summary when it covers the map');
});

test('upright below 1.3x text the header stays fixed on every phone, however long the title', () => {
  for (const phone of UPRIGHT) {
    for (const scale of [1, 1.15, 1.29]) {
      for (const lines of [1, 2]) {
        assert.equal(layouts.cardHeaderScrolls(cardFor(phone, scale), scale, headingOf(lines, scale)), false, `${phone[0]} ${scale} ${lines}`);
      }
    }
  }
});

test('at every text size, upright or on its side, the part that scrolls shows a whole button', () => {
  for (const phone of [...UPRIGHT, ...SIDEWAYS]) {
    for (const scale of [1, 1.3, 1.5, 1.75, 2]) {
      const button = Math.max(48, 16 + 20 * scale);
      for (const lines of [1, 2, 3, 4]) {
        const room = cardFor(phone, scale);
        const heading = headingOf(lines, scale);
        const scrolls = layouts.cardHeaderScrolls(room, scale, heading);
        const body = bodyUnder(room, scrolls ? 10 + 48 : fixedHead(heading, scale));
        assert.ok(body >= button, `${phone[0]} ${scale} ${lines}: ${body} for a ${button} button`);
      }
    }
  }
});

test('with room, the count, the title and the kind of work stay fixed above the part that scrolls, as before', async () => {
  await onMap({ heading: 52 }, async (live) => {
    live.press(pinOf(live));
    const { inside, sticks } = split(live);
    const html = cardOf(live);
    for (const text of ['3 reports', 'Public Works', 'Streets and sidewalks']) {
      assert.ok(sticks(text), `${text} is above the ScrollView: ${inside}`);
    }
    assert.ok(html.indexOf('3 reports') < html.indexOf('data-label="Close"'), 'the count comes before Close');
    assert.ok(html.indexOf('data-label="Close"') < html.indexOf('Public Works'));
    assert.match(inside, /Report it too/);
  });
});

test('short of room, only Close stays fixed and the count, the title and the kind of work lead the part that scrolls', async () => {
  await onMap({ fontScale: 2, width: 844, height: 390, insets: { top: 0, bottom: 21, left: 47, right: 47 }, heading: 104 }, async (live) => {
    live.press(pinOf(live));
    const { inside } = split(live);
    const order = ['3 reports', 'Public Works', 'Streets and sidewalks', 'Report it too'].map((text) => inside.indexOf(text));
    assert.ok(order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1])), inside);
    const html = cardOf(live);
    const fixed = html.slice(0, html.lastIndexOf('<', html.indexOf('data-scroll="true"')));
    assert.equal(shownText(fixed), 'Close', 'nothing else is fixed');
    assert.equal(shownText(html).split('3 reports').length - 1, 1, 'the count is drawn once');
    const top = live.parts().find((part) => part.owner === 'ClusterCard' && part.type.name === 'View' && styleOf(part.props.style).minHeight === undefined && styleOf(part.props.style).justifyContent === 'flex-end');
    assert.ok(top, 'Close stays on the right with nothing beside it');
  });
});

test('a long title is enough to make the header scroll, and the change is decided by the measured title, not the phone', async () => {
  for (const [heading, scrolls] of [[104, false], [328, true]]) {
    await onMap({ fontScale: 2, heading }, async (live) => {
      live.press(pinOf(live));
      assert.equal(split(live).inside.includes('Public Works'), scrolls, `${heading} pt of title at 2x on an iPhone 14, upright`);
    });
  }
});

test('the title is a heading and takes the focus when the card opens, fixed or scrolling', async (t) => {
  for (const [options, where] of [[{ heading: 52 }, 'fixed'], [{ fontScale: 2, width: 844, height: 390, insets: { top: 0, bottom: 21, left: 47, right: 47 }, heading: 104 }, 'scrolling']]) {
    await onMap({ ...options, t }, async (live, view) => {
      live.press(pinOf(live));
      const title = live.parts().find((part) => part.host && part.owner === 'Text' && part.props.ref && live.node(part.id) && String(part.props.children).includes('Public Works'));
      assert.equal(title?.props.accessibilityRole, 'header', where);
      t.mock.timers.tick(1000);
      assert.deepEqual(view.focused, [title.id], `${where}: once, on the title that is on screen`);
    });
  }
});

test('each time a card opens it starts at its top, with a fixed header or a scrolling one', async () => {
  for (const options of [{ heading: 52 }, { fontScale: 2, width: 844, height: 390, insets: { top: 0, bottom: 21, left: 47, right: 47 }, heading: 104 }]) {
    await onMap(options, async (live) => {
      const [first, second] = markers(live).map((part) => part.props.accessibilityLabel);
      live.press(first);
      const node = live.node(scroller(live).id);
      const before = node.scrolls.length;
      live.press(second);
      assert.equal(live.node(scroller(live).id), node, 'the same ScrollView, so it would keep its place');
      assert.deepEqual(node.scrolls.slice(before), [{ y: 0, animated: false }]);
    });
  }
});

test('when the header starts to scroll with the card open, the card goes back to its top, where the title is; when it is fixed again nothing moves', async () => {
  await onMap({ fontScale: 2, heading: 104 }, async (live, view) => {
    live.press(pinOf(live));
    assert.equal(split(live).inside.includes('Public Works'), false, 'the title is fixed at first');
    const node = live.node(scroller(live).id);
    const before = node.scrolls.length;
    live.change(() => {
      view.heading = 328;
    });
    assert.equal(split(live).inside.includes('Public Works'), true, 'a longer title moves into the part that scrolls');
    assert.equal(live.node(scroller(live).id), node, 'the same ScrollView, still where it was scrolled to');
    assert.deepEqual(node.scrolls.slice(before), [{ y: 0, animated: false }]);
    live.change(() => {
      view.heading = 104;
    });
    assert.equal(split(live).inside.includes('Public Works'), false);
    assert.equal(node.scrolls.length, before + 1);
  });
});

test('the card buttons share a row while their longest word fits, and stack when it does not', async () => {
  const LONGEST = 117.2 / 2;
  await onMap({ heading: 52 }, async (live) => {
    live.press(pinOf(live));
    const row = live.parts().find((part) => part.owner === 'ClusterCard' && styleOf(part.props.style).flexWrap === 'wrap' && styleOf(part.props.style).gap === 8);
    assert.ok(row, 'the row can wrap');
  });
  for (const [width, scale, stacks] of [[320, 1, false], [320, 2, true], [360, 1, false], [360, 2, false], [375, 2, false], [390, 2, false]]) {
    await onMap({ fontScale: scale, width, heading: 52 * scale }, async (live) => {
      live.press(pinOf(live));
      const buttons = live.parts().filter((part) => part.type.name === 'SecondaryButton' && part.owner !== 'EmptyState');
      const mins = buttons.map((part) => styleOf(part.props.style)).map((style) => [style.flex, style.minWidth]);
      assert.equal(mins.length, 2);
      const inner = width - 32 - 2 / 3;
      for (const [flex, min] of mins) {
        assert.equal(flex, 1, 'both grow to the same width');
        assert.ok(min - 34 >= LONGEST * scale, `${width} ${scale}: "removed" fits in ${min - 34}`);
        assert.equal(2 * min + 8 > inner, stacks, `${width} ${scale}: ${min} each in ${inner}`);
      }
    });
  }
});

const later = (t, ms) => t.mock.timers.tick(ms);
const floating = (live) => {
  const part = live.parts().find((each) => each.type.name === 'StaleNotice');
  return part ? !live.parts().some((each) => each.type.name === 'FlatList' && part.id.startsWith(each.id)) : null;
};
const listTop = (live) => Number(live.html().match(/data-list="true" data-top="([\d.]+)"/)?.[1]);
const NOTICE = "The live map isn't updating Places shown may be out of date. They update by themselves once Fixline can connect.";

function goStale(live, t) {
  live.change(() => {
    screen.connection = down;
  });
  live.change(() => later(t, 8000));
}

test('with room the out of date notice stays put above the list; short of room it leads the list and scrolls with it', async (t) => {
  for (const [options, floats] of [
    [{ notice: 60 }, true],
    [{ fontScale: 2, width: 844, height: 390, insets: { top: 0, bottom: 21, left: 47, right: 47 }, notice: 115 }, false],
  ]) {
    await onMap({ ...options, t }, async (live, view) => {
      live.press('Show places as a list');
      const before = listTop(live);
      assert.equal(floating(live), null, 'no notice while the map is up to date');
      goStale(live, t);
      assert.equal(floating(live), floats);
      assert.equal(listTop(live), floats ? before + view.notice + 8 : before, 'only a notice that stays put takes room from the list');
      const html = live.html();
      assert.equal(html.split('Places shown may be out of date').length - 1, 1, 'it is drawn once');
      assert.ok(view.above - listTop(live) >= layouts.MIN_LIST_PT, `${view.above - listTop(live)} pt of list`);
      if (!floats) {
        const list = html.slice(html.indexOf('data-list="true"'));
        assert.ok(shownText(list.slice(list.indexOf('>') + 1)).startsWith(NOTICE), 'above the first row');
      }
      later(t, 1000);
      assert.equal(view.said.filter((text) => text.includes("isn't updating")).length, 1, 'and it is spoken once');
      live.change(() => {
        screen.connection = { isWebSocketConnected: true, hasEverConnected: true, connectionRetries: 0 };
      });
      assert.equal(floating(live), null, 'it goes when the map is up to date');
      assert.equal(listTop(live), before);
    });
  }
});

test('an open card counts as space the notice cannot use, in the list and on the map', async (t) => {
  for (const [card, joins] of [[300, false], [440, true]]) {
    await onMap({ notice: 60, heading: 52, t }, async (live, view) => {
      view.card = card;
      live.press('Show places as a list');
      const row = live.parts().find((part) => part.type.name === 'Pressable' && part.owner === 'PlaceList').props.accessibilityLabel;
      live.press(row);
      goStale(live, t);
      assert.equal(floating(live), !joins, `list, ${card} pt of card`);
      assert.ok(view.above - card - listTop(live) >= layouts.MIN_LIST_PT);
    });
  }
  await onMap({ fontScale: 2, notice: 147, heading: 56, t }, async (live, view) => {
    view.card = 420;
    live.press(pinOf(live));
    goStale(live, t);
    const notice = live.parts().find((part) => part.type.name === 'StaleNotice');
    assert.ok(notice, 'with no list to join, the notice stays on the map');
    const holder = live.parts().find((part) => part.host && part.owner === 'LiveStatus' && notice.id.startsWith(part.id));
    const { top, maxHeight } = styleOf(holder.props.style);
    assert.equal(top + maxHeight + 8, view.above - 420, 'it ends 8 pt above the card instead of under it');
  });
});

test('the layout rules use the sizes the styles draw', () => {
  const card = flat(source('components/ClusterCard.tsx'));
  const map = flat(source(MAP));
  const theme = flat(source('theme.ts'));
  const ui = flat(source('components/ui.tsx'));
  const rules = flat(source('mapLayout.ts'));
  const entry = (code, name) => code.slice(code.indexOf('StyleSheet.create(')).match(new RegExp(` ${name}: \\{([^}]*)\\}`))?.[1] ?? '';
  const size = (text, name) => Number(text.match(new RegExp(`\\b${name}: (-?\\d+)`))?.[1]);
  const sheet = entry(card, 'sheet');
  assert.match(rules, new RegExp(`const CARD_PADDING_PT = ${size(sheet, 'paddingTop')} \\+ ${size(sheet, 'gap')} \\+ ${size(sheet, 'paddingBottom')} \\+ ROUNDING_PT;`));
  const between = size(entry(card, 'header'), 'gap');
  assert.match(rules, new RegExp(`const CARD_HEAD_PT = ${size(entry(card, 'grabber'), 'height')} \\+ ${between} \\+ ${between};`));
  assert.match(rules, new RegExp(`const CLOSE_PT = ${size(entry(card, 'close'), 'minHeight')};`));
  const line = (name) => Number(theme.match(new RegExp(`\\b${name}: \\{[^}]*lineHeight: (\\d+)`))[1]);
  assert.match(rules, new RegExp(`const COUNT_PT = 2 \\* ${line('label')};`));
  assert.match(rules, new RegExp(`const TITLE_PT = ${line('title')} \\+ ${size(entry(card, 'heading'), 'gap')} \\+ ${line('footnote')};`));
  assert.match(rules, new RegExp(`const LINE_PT = ${line('small')};`));
  assert.match(rules, new RegExp(`Math\\.max\\(48, 16 \\+ ${size(entry(ui, 'secondaryText'), 'lineHeight')} \\* scale\\)`));
  assert.equal(size(entry(card, 'bodyContent'), 'gap'), 10);
  const summaryStyle = entry(map, 'summary');
  assert.match(map, new RegExp(`const SUMMARY_PADDING = ${size(summaryStyle, 'paddingVertical')};`));
  assert.match(map, new RegExp(`const TOGGLE_LINE = ${size(entry(ui, 'textLink'), 'minHeight')};`));
  assert.match(rules, new RegExp(`const KEY_GAP_PT = ${size(summaryStyle, 'gap')};`));
});

test('exactly the shortest list still keeps the notice above it, and one point less moves the notice into the list', () => {
  assert.equal(layouts.noticeJoinsList(500, 200, 500 - 200 - 8 - layouts.MIN_LIST_PT), false);
  assert.equal(layouts.noticeJoinsList(500, 200, 501 - 200 - 8 - layouts.MIN_LIST_PT), true);
  assert.equal(layouts.noticeJoinsList(0, 200, 400), false, 'nothing moves before the screen is measured');
});

test('on the map the notice lets taps through while it fits, and scrolls inside the room there is when it does not', async (t) => {
  for (const [options, fits] of [
    [{ notice: 60 }, true],
    [{ fontScale: 2, width: 844, height: 390, insets: { top: 0, bottom: 21, left: 47, right: 47 }, notice: 115 }, false],
  ]) {
    await onMap({ ...options, t }, async (live, view) => {
      goStale(live, t);
      const notice = live.parts().find((part) => part.type.name === 'StaleNotice');
      assert.ok(notice, 'with no list to join, the notice stays on the map');
      const holder = live.parts().find((part) => part.host && part.owner === 'LiveStatus' && notice.id.startsWith(part.id));
      const style = styleOf(holder.props.style);
      const strip = view.above - (style.top - 8);
      if (fits) {
        assert.deepEqual([holder.type.name, holder.props.pointerEvents], ['View', 'none']);
        assert.ok(view.notice + 16 <= strip);
      } else {
        assert.deepEqual([holder.type.name, holder.props.pointerEvents], ['ScrollView', undefined]);
        assert.equal(style.maxHeight, strip - 16, 'it ends 8 pt above the tab bar');
        assert.ok(style.maxHeight < view.notice && style.maxHeight >= 48, `${style.maxHeight} pt to read it in`);
      }
    });
  }
});

test('an open key leaves the shortest list under it when it can keep as much itself, so the notice and the list stay on the screen (#219)', async (t) => {
  assert.equal(layouts.summaryMax(530, 24, 148), 530 - 24 - 12 - layouts.MIN_LIST_PT, '360x640 at 2x');
  const spare = 148 + 10 + layouts.MIN_LIST_PT;
  assert.equal(layouts.summaryMax(12 + layouts.MIN_LIST_PT + spare, 0, 148), spare, 'the key keeps exactly as much as the list');
  assert.equal(layouts.summaryMax(11 + layouts.MIN_LIST_PT + spare, 0, 148), spare - 1 + layouts.MIN_LIST_PT, 'one point less and the key takes the screen');
  await onMap({ fontScale: 2, width: 360, height: 640, insets: { top: 24, bottom: 0, left: 0, right: 0 }, key: 900, keyOpen: true, notice: 150, t }, async (live, view) => {
    live.press('Show places as a list');
    assert.equal(view.above - listTop(live), layouts.MIN_LIST_PT);
    goStale(live, t);
    assert.equal(floating(live), false, 'the notice leads the list instead of drawing under the tab bar');
    assert.equal(view.above - listTop(live), layouts.MIN_LIST_PT);
  });
});

test('when an open key takes the whole screen, what it squeezes to nothing leaves the screen reader too, and comes back with Hide key (#219)', async (t) => {
  await onMap({ fontScale: 2, width: 844, height: 390, insets: { top: 0, bottom: 21, left: 47, right: 47 }, key: 900, keyOpen: true, notice: 115, t }, async (live, view) => {
    const area = () => live.parts().find((part) => part.owner === 'LiveMap' && part.props.collapsable === false);
    const list = () => live.parts().find((part) => part.host && part.type.name === 'FlatList');
    assert.equal(styleOf(area().props.style).top, view.above, 'the map has no height left');
    assert.equal(area().props.importantForAccessibility, 'no-hide-descendants');
    assert.equal(area().props.accessibilityElementsHidden, true);
    goStale(live, t);
    assert.equal(floating(live), null, 'no notice is drawn below the screen, over the map');
    live.press('Show places as a list');
    assert.equal(list().props.accessibilityElementsHidden, true);
    assert.ok(floating(live) !== true, 'or over the list');
    live.press('Hide key');
    assert.equal(list().props.accessibilityElementsHidden, false);
    assert.equal(floating(live), false, 'the notice shows in the list again');
  });
});

test('the screen that says the map could not load scrolls when it does not fit, and stays centred when it does', async () => {
  const html = await renderApp('components/EmptyState.tsx', 'EmptyState', { icon: 'map', title: 'T', message: 'M' });
  assert.match(html, /^<div[^>]*data-scroll="true"/, 'the ScrollView is the outermost view');
  const code = flat(source('components/EmptyState.tsx'));
  assert.match(code, /<ScrollView style=\{styles\.fill\} contentContainerStyle=\{styles\.container\} alwaysBounceVertical=\{false\}>/);
  assert.match(code, /fill: \{ flex: 1, backgroundColor: colors\.background \},/);
  assert.match(code, /container: \{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10, \},/, 'it grows to the screen, so a short message stays centred, and past it, so a long one scrolls');
});

const summary = (live) => {
  const html = live.html();
  return shownText(html.slice(0, html.lastIndexOf('<div', html.indexOf('data-map="true"'))));
};

test('from STACK_SCALE a card keeps the totals whether the key was open or closed (#231)', async () => {
  for (const [width, height, insets, whole] of [
    [390, 844, PORTRAIT, true],
    [430, 932, { top: 59, bottom: 34, left: 0, right: 0 }, true],
    [844, 390, { top: 0, bottom: 21, left: 47, right: 47 }, false],
  ]) {
    const seen = [];
    for (const keyOpen of [false, true]) {
      await onMap({ fontScale: 2, width, height, insets, key: 300, keyOpen }, async (live) => {
        const pin = pinOf(live);
        live.press(pin);
        seen.push(summary(live));
        live.press('Close');
        assert.equal(live.idOf('Hide key') !== null, keyOpen, 'the choice comes back when the card closes');
      });
    }
    assert.equal(seen[1], seen[0], `${width}x${height}: the same with the key open or closed`);
    assert.equal(seen[0].includes('7 reports in 4 places'), whole, `${width}x${height}: ${seen[0]}`);
  }
});

test('turning the phone with a card open folds the summary exactly as opening the card on its side does', async () => {
  const side = { top: 0, bottom: 21, left: 59, right: 59 };
  let opened;
  await onMap({ fontScale: 2, width: 932, height: 430, insets: side }, async (live) => {
    live.press(pinOf(live));
    opened = summary(live);
  });
  await onMap({ fontScale: 2, width: 430, height: 932, insets: { top: 59, bottom: 34, left: 0, right: 0 } }, async (live, view) => {
    live.press(pinOf(live));
    assert.match(summary(live), /7 reports in 4 places/, 'upright the totals stay');
    live.change(() => {
      Object.assign(screen, { width: 932, height: 430, insets: side });
      view.above = 430 - tabBarHeight(2, 21);
    });
    assert.equal(summary(live), opened);
    assert.equal(opened, 'San Francisco List');
  });
});

test('a text size changed while a card is open folds the summary exactly as opening the card at that size does', async () => {
  const phone = { width: 390, height: 590, insets: { top: 24, bottom: 48, left: 0, right: 0 } };
  let opened;
  await onMap({ ...phone, fontScale: 2 }, async (live) => {
    live.press(pinOf(live));
    opened = summary(live);
  });
  await onMap({ ...phone, fontScale: 1.3 }, async (live, view) => {
    live.press(pinOf(live));
    assert.match(summary(live), /7 reports in 4 places/, 'at 1.3x the closed summary fits above the card');
    live.change(() => {
      screen.fontScale = 2;
      view.above = phone.height - tabBarHeight(2, phone.insets.bottom);
      view.closed = closedSummaryHeight(2);
    });
    assert.equal(summary(live), opened);
    assert.equal(opened, 'San Francisco List');
  });
});

test('below STACK_SCALE a key held open above a card survives a smaller screen while the closed summary still fits (#230)', async () => {
  await onMap({ key: 400 }, async (live, view) => {
    live.press(pinOf(live));
    live.press('Show key');
    const held = live.idOf('Hide key');
    assert.ok(held, 'the key is held open above the card');
    for (const cut of [20, 60]) {
      live.change(() => {
        view.above -= cut;
      });
      assert.equal(live.idOf('Hide key'), held, `${cut} pt shorter: the toggle stays, on the same element`);
      assert.match(summary(live), /7 reports in 4 places Hide key/);
    }
    live.change(() => {
      view.above = 330;
    });
    assert.equal(summary(live), 'San Francisco List', 'with no room for the closed summary it still folds to its header');
  });
});

test('below STACK_SCALE a held key folds when the lines above it grow past the card (#230)', async () => {
  await onMap({ key: 400 }, async (live, view) => {
    live.press(pinOf(live));
    live.press('Show key');
    assert.match(summary(live), /Hide key/);
    live.change(() => {
      view.closed += 60;
    });
    assert.match(summary(live), /Hide key/, 'growth that still fits changes nothing');
    assert.doesNotThrow(
      () =>
        live.change(() => {
          view.closed += 100;
        }),
      'it folds once, and does not unfold and fold again for ever',
    );
    assert.equal(summary(live), 'San Francisco List', 'the capped height hid this growth before');
    live.press('Close');
    assert.match(summary(live), /7 reports in 4 places Hide key/, 'and it is whole again once the card closes');
  });
});

const DEMO_KEY = 'Demo reports are made up to show how the map works.';
const CHIP = 'Streets and sidewalks, 3 reports';
const somewhereDemo = V1.clusters.map((cluster, index) => (index === 0 ? { ...cluster, latest: { ...cluster.latest, demo: true } } : cluster));
const PRO_17 = { width: 402, height: 874, insets: { top: 62, bottom: 34, left: 0, right: 0 }, above: 764.5, closed: 184.9 - 74 };
const openKeyEnding = (below) => below - 184.9 - 10;
const mapArea = (live) => live.parts().find((part) => part.owner === 'LiveMap' && part.props.collapsable === false);
const mapShows = (live) => mapArea(live).props.accessibilityElementsHidden === false;
const mapStrip = (live, view) => (view.cards.at(-1).top ?? view.above * (1 - layouts.CARD_SHARE)) - styleOf(mapArea(live).props.style).top;
const toggleState = (live) => ['Show key', 'Hide key'].flatMap((label) => live.parts().filter((part) => part.type.name === 'TextLink' && part.props.label === label).map((part) => [label, part.props.accessibilityState.expanded]));
const FOLDED = [['Show key', false]];
const UNFOLDED = [['Hide key', true]];
const pins = (live) => markers(live).map((part) => part.props.accessibilityLabel).filter((label) => !label.includes('Zoom in'));
const rowsOf = (live) => live.parts().filter((part) => part.host && part.type.name === 'Pressable' && part.owner === 'PlaceList').map((part) => part.props.accessibilityLabel);

test('on an iPhone 17 Pro a pin tapped with the key open folds the key in the same step, and the map, the totals and Show key stay above the card (#335)', async (t) => {
  for (const [clusters, ends, totals] of [
    [somewhereDemo, 327.5, '7 reports in 4 places, 3 of them demo'],
    [V1.clusters, 301.3, '7 reports in 4 places'],
  ]) {
    for (const keyOpen of [null, true]) {
      await onMap({ ...PRO_17, clusters, key: openKeyEnding(ends), keyOpen, heading: 52, t }, async (live, view) => {
        const at = `${ends} ${keyOpen === null ? 'open by default' : 'opened by the resident'}`;
        const closedTop = () => styleOf(mapArea(live).props.style).top;
        assert.deepEqual(toggleState(live), UNFOLDED, `${at}: the key is open before the tap`);
        assert.equal(summary(live).includes(DEMO_KEY), clusters === somewhereDemo, at);
        assert.ok(Math.abs(closedTop() - ends) < 1e-6, `${at}: the open summary ends at ${closedTop()}`);
        const toggle = live.idOf('Hide key');
        later(t, 1000);
        const said = view.said.length;
        live.press(pinOf(live));
        assert.ok(live.idOf('Close'), `${at}: the card is open`);
        assert.equal(summary(live), `San Francisco List ${totals} Show key`, `${at}: the heading, List, the totals and Show key stay`);
        assert.deepEqual(toggleState(live), FOLDED, `${at}: and the button says the key is collapsed`);
        assert.equal(live.idOf('Show key'), toggle, `${at}: it is the same button`);
        assert.ok(Math.abs(closedTop() - 184.9) < 1e-6, `${at}: the folded summary ends at ${closedTop()}`);
        assert.ok(mapShows(live), `${at}: the map is not covered`);
        const strip = mapStrip(live, view);
        assert.ok(strip >= layouts.MIN_LIST_PT, `${at}: ${strip} pt of map above the card`);
        assert.ok(Math.abs(strip - 120.9) < 1e-6, `${at}: ${strip}`);
        assert.ok(view.cards.length > 0 && view.cards.every((card) => card.top === undefined), `${at}: the card is never drawn over the map first: ${JSON.stringify(view.cards)}`);
        later(t, 1000);
        const title = live.parts().find((part) => part.host && part.owner === 'Text' && part.props.accessibilityRole === 'header' && String(part.props.children).includes('Public Works'));
        assert.deepEqual(view.focused, [title.id], `${at}: focus goes to the card title, once`);
        assert.deepEqual(view.said.slice(said), [], `${at}: and the fold is not spoken`);
        live.press('Close');
        assert.deepEqual(toggleState(live), UNFOLDED, `${at}: the key is back once the card closes`);
        assert.ok(labels(live.html()).includes(CHIP), at);
        assert.ok(Math.abs(closedTop() - ends) < 1e-6, at);
      });
    }
  }
});

test('on every phone, upright or on its side, a card opened over an open key looks from its first frame as it does over a closed one (#335)', async () => {
  const covered = [];
  for (const [phones, side] of [[UPRIGHT, false], [SIDEWAYS, true]]) {
    for (const [name, width, height, top, bottom] of phones) {
      for (const fontScale of [1, 1.29, STACK_SCALE, 2]) {
        const seen = [];
        for (const keyOpen of [false, true]) {
          await onMap({ fontScale, width, height, insets: { top, bottom, left: 0, right: 0 }, key: 142, keyOpen }, async (live, view) => {
            const at = `${name} ${fontScale} ${keyOpen}`;
            live.press(pinOf(live));
            const shown = mapShows(live);
            seen.push([summary(live), shown, view.cards.slice()]);
            assert.equal(shown, mapStrip(live, view) >= layouts.MIN_LIST_PT, at);
            const room = view.above * (1 - layouts.CARD_SHARE) - top - 12 >= view.closed;
            assert.ok(side || fontScale >= STACK_SCALE || room, `${at}: upright the folded summary always fits`);
            if (!room) {
              assert.equal(summary(live), 'San Francisco List', `${at}: not even the folded summary fits above the card`);
            } else if (fontScale < STACK_SCALE) {
              assert.equal(summary(live), 'San Francisco List 7 reports in 4 places Show key', at);
              assert.deepEqual(toggleState(live), FOLDED, at);
              if (!side && keyOpen && !shown) {
                covered.push(`${name} ${fontScale}`);
              }
            } else {
              assert.equal(summary(live), 'San Francisco List 7 reports in 4 places', at);
              assert.deepEqual(toggleState(live), [], `${at}: no key is offered over a card at this size`);
            }
            live.press('Close');
            assert.deepEqual(toggleState(live), keyOpen ? UNFOLDED : FOLDED, `${at}: the choice comes back`);
          });
        }
        assert.deepEqual(seen[1], seen[0], `${name} ${fontScale}: the same whichever way the key was`);
      }
    }
  }
  assert.deepEqual(covered, ['Android 360x640 1', 'Android 360x640 1.29'], 'the one phone design accepted with less than 72 pt of map');
});

test('with a card open, Show key opens the key above the card and never shrinks the summary to its heading, another pin leaves it open, and Hide key brings the map back (#335)', async (t) => {
  for (const ends of [301.3, 327.5, 900]) {
    await onMap({ ...PRO_17, key: openKeyEnding(ends), keyOpen: true, heading: 52, t }, async (live, view) => {
      const [first, second] = pins(live);
      live.press(first);
      later(t, 1000);
      assert.deepEqual(toggleState(live), FOLDED, `${ends}: folded by the card`);
      const toggle = live.idOf('Show key');
      const focused = view.focused.length;
      live.press('Show key');
      assert.deepEqual(toggleState(live), UNFOLDED, `${ends}`);
      assert.equal(live.idOf('Hide key'), toggle, `${ends}: the same button, so focus stays on it`);
      later(t, 1000);
      assert.equal(view.focused.length, focused, `${ends}: Show key leaves the focus where it is`);
      assert.match(summary(live), /^San Francisco List 7 reports in 4 places Hide key Streets and sidewalks 3 /, `${ends}: the heading, List, the totals and Hide key stay`);
      assert.equal(mapShows(live), false, `${ends}: there is no room for the map too`);
      assert.equal(mapStrip(live, view), 0, `${ends}: the card meets the key`);
      assert.ok(view.cards.at(-1).top <= view.above * (1 - layouts.CARD_SHARE), `${ends}: the key takes only the room above the card`);
      live.press(second);
      assert.ok(live.parts().some((part) => part.type.name === 'Marker' && part.props.accessibilityLabel === `${second}, selected`), `${ends}: the second card is open`);
      assert.deepEqual(toggleState(live), UNFOLDED, `${ends}: going from card to card leaves the key open`);
      later(t, 1000);
      const settled = view.focused.length;
      assert.equal(settled, focused + 1, `${ends}: only the second card moved the focus`);
      live.press('Hide key');
      assert.ok(live.idOf('Close'), `${ends}: the card stays open`);
      assert.equal(live.idOf('Show key'), toggle);
      assert.equal(summary(live), 'San Francisco List 7 reports in 4 places Show key');
      assert.ok(mapShows(live) && mapStrip(live, view) >= layouts.MIN_LIST_PT, `${ends}: one press brings the map back`);
      later(t, 1000);
      assert.equal(view.focused.length, settled, `${ends}: and focus stays on the button`);
      live.press('Close');
      assert.deepEqual(toggleState(live), FOLDED, `${ends}: hidden by the resident meanwhile, so it stays hidden`);
    });
  }
});

test('the fold is not the resident\'s choice: it lasts from card to card, ends with the card however it closes, and starts again with the next one (#335)', async () => {
  const closings = [
    ['Close', (live) => live.press('Close')],
    ['a tap on the map', (live) => live.change(() => live.parts().find((part) => part.host && part.props.initialRegion).props.onPress({ nativeEvent: {} }))],
    ['the place leaving the map', (live) => live.change(() => {
      screen.clusters = V1.clusters.filter((cluster) => !live.parts().some((part) => part.type.name === 'ClusterCard' && part.props.cluster.id === cluster.id));
    })],
  ];
  for (const [how, close] of closings) {
    for (const chosen of [null, true, false]) {
      await onMap({ ...PRO_17, key: 132.6, keyOpen: chosen }, async (live) => {
        const at = `${how} ${chosen}`;
        const before = chosen === false ? FOLDED : UNFOLDED;
        const [first, second, third] = pins(live);
        assert.deepEqual(toggleState(live), before, at);
        live.press(first);
        assert.deepEqual(toggleState(live), FOLDED, at);
        live.press(second);
        assert.deepEqual(toggleState(live), FOLDED, `${at}: still folded on the next card`);
        close(live);
        assert.equal(live.idOf('Close'), null, `${at}: the card is closed`);
        assert.deepEqual(toggleState(live), before, `${at}: the key is as the resident left it`);
        live.press(third);
        assert.deepEqual(toggleState(live), FOLDED, at);
        live.press('Show key');
        close(live);
        assert.deepEqual(toggleState(live), UNFOLDED, `${at}: opened by hand meanwhile, so it stays open`);
        live.press(first);
        assert.deepEqual(toggleState(live), FOLDED, `${at}: and the next card folds it again`);
      });
    }
  }
});

test('a card opened from the list folds the key too, the list keeps its room, and Map and List leave the fold alone (#335)', async () => {
  await onMap({ ...PRO_17, clusters: somewhereDemo, key: openKeyEnding(327.5), keyOpen: true }, async (live, view) => {
    const listShown = () => live.parts().find((part) => part.host && part.type.name === 'FlatList').props.accessibilityElementsHidden === false;
    live.press('Show places as a list');
    assert.deepEqual(toggleState(live), UNFOLDED);
    const [row, next] = rowsOf(live);
    live.press(row);
    assert.ok(live.idOf('Close'));
    assert.deepEqual(toggleState(live), FOLDED);
    assert.equal(summary(live), 'San Francisco Map 7 reports in 4 places, 3 of them demo Show key');
    assert.ok(listShown(), 'the list is not covered');
    assert.ok(view.above * (1 - layouts.CARD_SHARE) - listTop(live) >= layouts.MIN_LIST_PT, `${listTop(live)}`);
    assert.ok(view.cards.every((card) => card.top === undefined), 'and never was');
    live.press('Show the map');
    assert.deepEqual(toggleState(live), FOLDED);
    assert.ok(mapShows(live));
    live.press('Show places as a list');
    live.press(next);
    assert.deepEqual(toggleState(live), FOLDED);
    live.press('Show key');
    assert.deepEqual(toggleState(live), UNFOLDED);
    assert.match(summary(live), /^San Francisco Map 7 reports in 4 places, 3 of them demo Hide key /);
    live.press('Close');
    assert.deepEqual(toggleState(live), UNFOLDED);
  });
});

test('turned on its side and back with a card open, the summary comes back whole, with the key as it was over the card (#335)', async () => {
  const { width, height, insets, above, closed } = PRO_17;
  for (const byHand of [false, true]) {
    await onMap({ ...PRO_17, key: 400, keyOpen: true }, async (live, view) => {
      live.press(pinOf(live));
      if (byHand) {
        live.press('Show key');
      }
      const upright = summary(live);
      assert.match(upright, byHand ? /7 reports in 4 places Hide key / : /7 reports in 4 places Show key$/);
      live.change(() => {
        Object.assign(screen, { width: height, height: width, insets: { top: 0, bottom: 20, left: 62, right: 62 } });
        view.above = width - tabBarHeight(1, 20);
      });
      assert.equal(summary(live), 'San Francisco List', `${byHand}: on its side only the heading fits`);
      live.change(() => {
        Object.assign(screen, { width, height, insets });
        Object.assign(view, { above, closed });
      });
      assert.equal(summary(live), upright, `${byHand}: upright again`);
      live.press('Close');
      assert.deepEqual(toggleState(live), UNFOLDED, `${byHand}`);
    });
  }
});

test('a key opened by hand over a card goes while the text is 1.3x or larger, and is still the resident\'s choice when the text shrinks or the card closes (#335)', async () => {
  const phone = { width: 390, height: 844, insets: PORTRAIT };
  const resize = (live, view, scale) =>
    live.change(() => {
      screen.fontScale = scale;
      view.above = phone.height - tabBarHeight(scale, phone.insets.bottom);
      view.closed = closedSummaryHeight(scale);
    });
  for (const large of [STACK_SCALE, 2]) {
    for (const shrinks of [false, true]) {
      await onMap({ ...phone, key: 142, keyOpen: false }, async (live, view) => {
        const at = `${large} ${shrinks ? 'and back' : 'then closed'}`;
        live.press(pinOf(live));
        live.press('Show key');
        assert.deepEqual(toggleState(live), UNFOLDED, at);
        resize(live, view, large);
        assert.ok(live.idOf('Close'), `${at}: the card is still open`);
        assert.equal(summary(live), 'San Francisco List 7 reports in 4 places', `${at}: no key is offered over a card at this size`);
        assert.deepEqual(toggleState(live), [], at);
        if (shrinks) {
          resize(live, view, 1);
          assert.deepEqual(toggleState(live), UNFOLDED, `${at}: the key is open over the card again`);
        }
        live.press('Close');
        assert.deepEqual(toggleState(live), UNFOLDED, `${at}: and open once the card closes`);
      });
    }
  }
});

test('with a card open, the key stays as it was while another tab is in front and when the Map comes back (#335)', async () => {
  for (const byHand of [false, true]) {
    await onMap({ ...PRO_17, key: 132.6, keyOpen: true }, async (live) => {
      const key = byHand ? UNFOLDED : FOLDED;
      live.press(pinOf(live));
      if (byHand) {
        live.press('Show key');
      }
      const before = summary(live);
      for (const focused of [false, true]) {
        live.change(() => {
          screen.focused = focused;
        });
        const at = `${byHand ? 'opened by hand' : 'folded'}, ${focused ? 'back on the Map' : 'on the Report tab'}`;
        assert.ok(live.idOf('Close'), `${at}: the card is still open`);
        assert.deepEqual(toggleState(live), key, at);
        assert.equal(summary(live), before, at);
        assert.equal(mapShows(live), !byHand, at);
      }
      live.press('Close');
      assert.deepEqual(toggleState(live), UNFOLDED, `${byHand}: the choice comes back with the card closed`);
    });
  }
});

test('a card that follows its report to another place keeps the key as it was over the card (#335)', async () => {
  const [first, ...rest] = V1.clusters;
  const moved = { ...first, id: 'moved', latest: { ...first.latest, _id: 'moved' } };
  for (const byHand of [false, true]) {
    await onMap({ ...PRO_17, key: 132.6, keyOpen: true }, async (live) => {
      const pin = markers(live).find((part) => Math.abs(part.props.coordinate.latitude - first.lat) < 0.001).props.accessibilityLabel;
      live.press(pin);
      if (byHand) {
        live.press('Show key');
      }
      live.change(() => {
        screen.clusters = [moved, ...rest];
      });
      assert.equal(live.parts().find((part) => part.type.name === 'ClusterCard').props.cluster.id, 'moved');
      assert.deepEqual(toggleState(live), byHand ? UNFOLDED : FOLDED);
    });
  }
});

test('the layout rule reads the open key\'s height as the folded one while the card has the key folded (#335)', () => {
  const heights = { screen: 764.5, top: 62, fullSummary: 327.5 - 74, summary: 327.5 - 74, cardOpen: true, list: false, fits: 184.9 - 74 };
  const folded = layouts.mapLayout({ ...heights, folded: true });
  assert.deepEqual([folded.compact, folded.cover, folded.cardTop, folded.cardMax], [false, false, null, null]);
  assert.ok(Math.abs(folded.mapTop - 184.9) < 1e-6 && Math.abs(folded.below - 184.9) < 1e-6);
  const measured = layouts.mapLayout({ ...heights, fullSummary: 100, summary: 54, folded: true });
  assert.deepEqual([measured.below, measured.mapTop], [62 + 4 + 54 + 8, 62 + 4 + 100 + 8], 'a summary already shorter than that keeps its own height');
  const held = layouts.mapLayout({ ...heights, folded: false });
  assert.deepEqual([held.compact, held.cover], [false, true], 'a key opened over the card is covered up to, not collapsed');
});

test('the room above a card is never negative (#230)', () => {
  assert.equal(layouts.roomAboveCard(20, 47), 0);
});

const [POTHOLE, GRAFFITI] = PUBLIC.clusters;
const SAN_DIEGO = { jurisdiction: 'sd', place: 'San Diego', lat: 32.795, lng: -117.235 };
const LOS_ANGELES = { jurisdiction: 'la', place: 'Los Angeles', lat: 34.05, lng: -118.25 };
const entry = (row, latest) => ({ ...row, lat: latest.lat ?? row.lat, lng: latest.lng ?? row.lng, latest: { ...row.latest, ...latest } });

async function shownFor(row) {
  const { readPlaces, placeLabel } = await appModule('mapPlace.ts');
  const [place] = readPlaces([row]);
  const realNow = Date.now;
  Date.now = () => NOW;
  try {
    const list = await renderApp('components/PlaceList.tsx', 'PlaceList', { clusters: [place], selectedId: null, onSelect() {}, top: 0, bottom: 0 });
    const card = await renderApp('components/ClusterCard.tsx', 'ClusterCard', { cluster: place, reportId: place.id, focusKey: 1, onClose() {}, room: null });
    return { row: shownText(list), rowLabel: labels(list)[0], pin: placeLabel(place, false, NOW), location: labels(card).find((label) => label.startsWith('Location: ')), card: shownText(card), all: `${list}${card}` };
  } finally {
    Date.now = realNow;
  }
}

test('with an area name, the list row, the card and the pin say what the problem is near (#306)', async () => {
  for (const [row, latest, near, group] of [
    [GRAFFITI, { area: 'Mission' }, 'Mission', 'Cleanliness'],
    [GRAFFITI, { ...SAN_DIEGO, area: 'Pacific Beach' }, 'Pacific Beach, San Diego', 'Cleanliness'],
    [POTHOLE, { ...SAN_DIEGO, area: 'Pacific Beach' }, 'Pacific Beach, San Diego', 'Streets and sidewalks'],
    [GRAFFITI, { ...SAN_DIEGO, place: null, area: 'Pacific Beach' }, 'Pacific Beach, San Diego', 'Cleanliness'],
    [GRAFFITI, { ...LOS_ANGELES, area: 'Arroyo Seco' }, 'Arroyo Seco, Los Angeles', 'Cleanliness'],
    [GRAFFITI, { ...LOS_ANGELES, area: 'Downtown Los Angeles' }, 'Downtown Los Angeles', 'Cleanliness'],
    [GRAFFITI, { ...LOS_ANGELES, area: 'downtown LOS angeles' }, 'downtown LOS angeles', 'Cleanliness'],
    [GRAFFITI, { ...SAN_DIEGO, area: 'Rancho Pe\u00f1asquitos' }, 'Rancho Pe\u00f1asquitos, San Diego', 'Cleanliness'],
    [GRAFFITI, { ...SAN_DIEGO, area: 'Otay Mesa-Nestor' }, 'Otay Mesa-Nestor, San Diego', 'Cleanliness'],
    [GRAFFITI, { area: 'the area west of Twin Peaks' }, 'the area west of Twin Peaks', 'Cleanliness'],
    [GRAFFITI, { area: '\u00c0\u00d6\u00d8\u00f6\u00f8\u00ff' }, '\u00c0\u00d6\u00d8\u00f6\u00f8\u00ff', 'Cleanliness'],
    [GRAFFITI, { area: '  Mission  ' }, 'Mission', 'Cleanliness'],
  ]) {
    const shown = await shownFor(entry(row, latest));
    const [name, count] = row === GRAFFITI ? ['Graffiti', '1 report, yesterday'] : ['Pothole or street pavement damage', '3 reports, latest today'];
    assert.equal(shown.row, `${name} ${count}, ${group} Near ${near}`, 'the city leaves the second line once the area line has it');
    assert.equal(shown.rowLabel, `${name}, ${count}, near ${near}, ${group}`);
    assert.equal(shown.pin, shown.rowLabel, 'the pin is named as its row');
    assert.equal(shown.location, `Location: Near ${near}. Pin rounded to about 100 meters`);
    assert.ok(shown.card.includes(`Near ${near}. Pin rounded to about 100 meters`), 'seen and spoken are the same');
  }
});

test('an entry with no area, or with one that is not a plain name, looks and sounds exactly as it does without the field (#306)', async () => {
  const bad = [
    undefined, null, '', '   ', 42, true, {}, ['Mission'], 'x'.repeat(61),
    'Mission 24', '400 Van Ness Ave', 'Zone \u0661', 'Zone \u06f1', 'Zone \u0967', 'Zone \u09e7', 'Zone \uff11', 'Zone \u00b2', 'Zone \u2460', 'Zone \u2163', 'Zone \u{1d7ce}',
    'Miss\nion', 'Miss\tion', 'Mission\u0000', 'Miss\u0085ion', 'Mis\u00adsion', 'Mission\u200b', 'Mission\u200d', 'Mission\u202e', 'Mission\u2060',
    'The\u00a0Mission', 'The\u2003Mission', '\u3164', '\u2800', '\u115f', 'Mission\u3164',
    'Mission \u00d7 Castro', 'Mission \u00f7', 'Pen\u0303asquitos', '\u0100rea', 'Mi\u017f\u017fion', '\u041cission', '\u4f20\u6559\u533a', 'Mission \u{1f4a9}',
    '<b>Mission</b>', 'Mission/Castro', 'Mission, Castro', "Fisherman's Wharf", 'evil.com', 'Mission: now', 'Mission\u2013Castro', '-', '-Mission',
  ];
  for (const place of [{}, SAN_DIEGO, LOS_ANGELES]) {
    const today = await shownFor(entry(GRAFFITI, place));
    assert.equal(today.location, place.place ? `Location: ${place.place}, pin rounded to about 100 meters` : 'Location: San Francisco, pin rounded to about 100 meters');
    for (const area of bad) {
      assert.deepEqual(await shownFor(entry(GRAFFITI, { ...place, area })), today, `${place.place ?? 'San Francisco'}: ${JSON.stringify(area)}`);
    }
  }
  assert.match((await shownFor(entry(GRAFFITI, { area: 'x'.repeat(60) }))).row, /Near x{60}$/, '60 characters is a name');
  const { readPlaces } = await appModule('mapPlace.ts');
  assert.ok(!('area' in readPlaces([entry(GRAFFITI, { area: 'Mission 24' })])[0].latest), 'a refused name never reaches a screen');
  assert.equal(readPlaces([entry(GRAFFITI, { area: 'Mission' })])[0].latest.area, 'Mission');
});

test('a v1 entry with an address keeps its address and names no area; one without an address can name it (#306)', async () => {
  const [withAddress, , , noAddress] = V1.clusters;
  assert.ok(withAddress.latest.address && !noAddress.latest.address);
  assert.deepEqual(await shownFor(entry(withAddress, { area: 'Civic Center' })), await shownFor(withAddress));
  assert.equal((await shownFor(entry(noAddress, { area: 'Civic Center' }))).location, 'Location: Near Civic Center. Pin rounded to about 100 meters');
});

test('a ring names no area, whether its places share one or not (#306)', async () => {
  for (const other of ['Mission', 'Castro']) {
    const pair = [entry(POTHOLE, { area: 'Mission' }), { ...entry(GRAFFITI, { area: other }), lat: POTHOLE.lat + 0.002 }];
    await onMap({ clusters: pair }, async (live) => {
      const names = markers(live).map((part) => part.props.title);
      assert.deepEqual(names, ['4 reports in 2 places nearby. Zoom in'], other);
      live.press('Show places as a list');
      const html = live.html();
      const rows = shownText(html.slice(html.indexOf('data-list="true"')));
      assert.ok(rows.includes('Near Mission') && rows.includes(`Near ${other}`), 'the list names each place');
    });
  }
});

test('the row and the pin say the day, so two reports of one kind near one place can be told apart', async () => {
  const day = (last_day, count = 1) => ({ ...entry(GRAFFITI, { area: 'Mission' }), count, first_day: '2026-11-02', last_day });
  for (const [row, says] of [
    [day('2026-12-18'), '1 report, today'],
    [day('2026-12-17'), '1 report, yesterday'],
    [day('2026-12-15'), '1 report, 3 days ago'],
    [day('2026-12-15', 3), '3 reports, latest 3 days ago'],
    [day(undefined), '1 report'],
    [day('2026-12-15', null), '3 days ago'],
  ]) {
    const shown = await shownFor(row);
    assert.equal(shown.row, `Graffiti ${says}, Cleanliness Near Mission`);
    assert.equal(shown.pin, `Graffiti, ${says}, near Mission, Cleanliness`);
  }
});

test('waiting for the live map is spoken once, and only when it lasts two seconds', async (t) => {
  const WAIT = 'Connecting to the live map…';
  await onMap({ waiting: true, t }, async (live, view) => {
    assert.match(shownText(live.html()), /Connecting to the live map…/);
    later(t, 1999);
    assert.deepEqual(view.said, [], 'a quick answer stays quiet');
    later(t, 1);
    assert.deepEqual(view.said, [WAIT]);
    live.change(() => {
      screen.focused = false;
    });
    live.change(() => {
      screen.focused = true;
    });
    later(t, 3000);
    assert.deepEqual(view.said, [WAIT], 'not again after two more seconds on the next return');
    later(t, 3000);
    later(t, 1000);
    assert.equal(view.said.length, 2, 'then only the offline message');
    assert.match(view.said[1], /^Can't reach the live map/);
  });
});

test('waiting for the live map stays silent on another tab and once the places are in', async (t) => {
  await onMap({ t }, async (live, view) => {
    live.change(() => {
      screen.clusters = undefined;
      screen.focused = false;
    });
    later(t, 5000);
    assert.deepEqual(view.said, [], 'another tab is showing');
    live.change(() => {
      screen.focused = true;
    });
    later(t, 1500);
    live.change(() => {
      screen.clusters = V1.clusters;
    });
    later(t, 4000);
    assert.deepEqual(view.said, ['Live map loaded. 7 reports at 4 places.']);
  });
});

test('the harness tells two elements apart, keeps one across a redraw, and drops one that leaves (#230)', async () => {
  await onMap({ heading: 52 }, async (live) => {
    const [first, second] = markers(live).map((part) => part.props.accessibilityLabel);
    assert.notEqual(live.idOf(first), live.idOf(second), 'two pins of one component differ by key');
    assert.notEqual(live.idOf(first), live.idOf('Show places as a list'));
    const list = live.idOf('Show places as a list');
    live.press('Show places as a list');
    assert.equal(live.idOf('Show the map'), list, 'a new label on the same button is the same element');
    live.press('Show the map');
    const plusOne = () => live.parts().find((part) => part.type.name === 'PlusOne').id;
    live.press(first);
    const one = plusOne();
    live.change(() => {});
    assert.equal(plusOne(), one, 'a redraw keeps the +1 button of the same report');
    live.press(second);
    assert.notEqual(plusOne(), one, 'one element with a new key is a new element');
    assert.ok(live.idOf('Close'));
    live.press('Close');
    assert.equal(live.idOf('Close'), null);
    assert.throws(() => live.press('Close'), /nothing to press/);
  });
});

test('the harness runs an effect after the first draw and again only when what it depends on changes, and cleans up (#230)', async (t) => {
  await onMap({ t }, async (live, view) => {
    assert.deepEqual(view.focused, []);
    live.press(pinOf(live));
    live.change(() => {});
    live.change(() => {});
    later(t, 1000);
    assert.equal(view.focused.length, 1, 'three draws, one focus move');
    live.press(pinOf(live));
    live.press('Close');
    later(t, 1000);
    assert.equal(view.focused.length, 2, 'closing cancels the move the reopened card had waiting, and focus goes back once');
  });
});
