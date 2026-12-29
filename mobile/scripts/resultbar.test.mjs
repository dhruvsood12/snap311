import assert from 'node:assert/strict';
import test from 'node:test';
import { PHONES, asPhone, every, treeOf, wordsOf } from './asPhone.mjs';

const LINK = 'In danger? Call 911';
const BACK = 'Back. Result';
const STEP = 'Step\u00A02\u00A0of\u00A02';

const EVERY_VIEW = `
  const REACH = ['pointerEvents', 'disabled', 'accessible', 'focusable', 'accessibilityElementsHidden', 'aria-hidden', 'importantForAccessibility', 'accessibilityViewIsModal', 'aria-modal'];
  const styled = (props) => ({
    'data-style': JSON.stringify(flat(typeof props.style === 'function' ? props.style({ pressed: false }) : props.style)),
    'data-reach': JSON.stringify(Object.fromEntries(REACH.filter((name) => props[name] !== undefined).map((name) => [name, props[name]]))),
  });
  const { cloneElement, createElement } = (await import('react')).default;
  const SafeAreaView = (props) => createElement('div', styled(props), props.children);
  stubModule('react-native', {
    ...base,
    View: (props) => cloneElement(base.View(props), styled(props)),
    Text: (props) => cloneElement(base.Text(props), styled(props)),
    Pressable: (props) => cloneElement(base.Pressable(props), { ...styled(props), 'data-press': 'true', 'data-slop': props.hitSlop === undefined ? undefined : JSON.stringify(props.hitSlop) }),
    ScrollView: (props) => createElement('div', { ...styled(props), 'data-scroll': 'true' }, props.children),
  });
  const { CHECKED, checkWith, example, json, log, open, opened, reports } = await import('./scripts/resultScreen.mjs');
  stubModule('react-native-safe-area-context', { SafeAreaView });
  const { liveApp } = await import('./scripts/renderApp.mjs');
  const never = () => new Promise(() => {});
  const noAnswer = (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('Aborted'))));
  const CLASSIFIED = example('classify.response.json');
  const UNSURE = example('classify.response.abstain.json');
  const REPORT = { ...example('report.response.json'), language: 'en' };
  const LA = { where: { lat: 34.0537, lng: -118.2428 }, check: { ...example('context.response.la.json'), report_writer_on: true } };
  const write = (body, status) => async (screen) => {
    await screen.press('Write my report');
    await screen.answer(0, body, status);
    await screen.pass(1000);
  };
  const VIEWS = {
    identifying: { more: { classify: never }, shows: 'Identifying…' },
    failed: { more: { classify: () => json({}, 500) }, shows: "Couldn't identify this photo" },
    'timed out': { more: { classify: noAnswer }, act: async (screen) => screen.pass(11000), shows: 'Classification timed out' },
    'the list by itself': { more: { classify: () => json(UNSURE) }, shows: 'What is this?' },
    'the list through Change': { act: (screen) => screen.press('Change category'), shows: 'What is this?' },
    'the check runs': { more: { check: never }, shows: 'Checking open city reports' },
    'the check failed': { more: { check: () => json({}, 500) }, shows: 'Duplicate check failed' },
    finished: { shows: 'Write my report' },
    'a report is written': { act: write(REPORT), shows: 'Your report in English' },
    'the report failed': { act: write({ error: 'x' }, 500), shows: "Couldn't write the report" },
    'a late not yet': { more: LA, act: write({ error: 'report_unavailable', detail: 'the report writer is not yet available for this city' }, 503), shows: "Fixline can't write reports for Los Angeles yet." },
    'not a city issue': { act: write({ ...REPORT, category: 'not_a_311_issue' }), shows: "doesn't look like a city issue" },
    'the red card': { act: write({ ...REPORT, emergency: true }), shows: 'This looks dangerous. Call 911.' },
    'no longer loaded': { more: { gone: true }, shows: 'Photo no longer loaded' },
  };
  const views = {};
  for (const [size, width, fontScale] of [['normal', 390, 1], ['largest', 390, 2], ['largest, 320 wide', 320, 2], ['largest, sideways', 844, 2]]) {
    Object.assign(phone, { width, fontScale });
    views[size] = {};
    for (const [name, { more = {}, act = async () => {}, shows }] of Object.entries(VIEWS)) {
      const after = [];
      const screen = await open({ after: (run) => after.push(run), mock }, { ...more, os });
      const first = [...log];
      await act(screen);
      const html = screen.html();
      const text = screen.text();
      if (!text.includes(shows)) {
        throw new Error(name + ' shows ' + text);
      }
      const heard = log.filter(([kind]) => kind !== 'scroll');
      opened.length = 0;
      screen.tap('In danger? Call 911');
      views[size][name] = { html, first, heard, opened: [...opened], same: screen.html() === html };
      for (const run of after.reverse()) {
        await run();
      }
    }
  }
  const words = {};
  for (const width of [320, 360, 390, 430, 568, 599, 600, 844]) {
    for (const fontScale of [0.8, 1, 1.15, 1.2, 1.25, 1.2999, 1.3, 1.31, 1.43, 1.44, 1.89, 1.9, 2, 3.1]) {
      Object.assign(phone, { width, fontScale });
      const bar = await liveApp('components/ResultBar.tsx', 'ResultBar', { onBack() {} });
      words[width + ' at ' + fontScale] = /<span[^>]*>Result<\\/span>/.test(bar.html());
      bar.unmount();
    }
  }
  stubModule('../../location', { ...(await appModule('location.ts')), photoLocation: async () => null, locateHere: async () => 'denied' });
  stubModule('../../photo', { discardPhoto() {}, photoFinished: () => false, recordPicked() {}, releasePhoto() {}, sweepPhotoCache() {} });
  stubModule('expo-image-picker', {});
  const report = {};
  for (const fontScale of [1, 2]) {
    Object.assign(phone, { width: 390, fontScale });
    const live = await liveApp('app/(tabs)/index.tsx', 'default');
    report[fontScale] = live.html();
    live.unmount();
  }
  const { fonts } = await appModule('theme.ts');
  tell({ loadedAs: fonts.mono, views, words, report });
`;

const EVERY_CHANGE = `
  const { cloneElement, useEffect, useState } = (await import('react')).default;
  const up = new Map();
  let made = 0;
  stubModule('react-native', {
    ...base,
    Pressable: (props) => {
      const [number] = useState(() => (made += 1));
      up.set(number, props.onPress);
      useEffect(() => () => up.delete(number), []);
      return cloneElement(base.Pressable(props), { 'data-made': number });
    },
  });
  const { CHECKED, CLASSIFIED, checkWith, example, json, open, opened } = await import('./scripts/resultScreen.mjs');
  const UNSURE = example('classify.response.abstain.json');
  const REPORT = { ...example('report.response.json'), language: 'en' };
  const LA = { where: { lat: 34.0537, lng: -118.2428 }, check: { ...example('context.response.la.json'), report_writer_on: true } };
  const asks = [];
  const later = (signal) =>
    new Promise((resolve, reject) => {
      asks.push(resolve);
      signal?.addEventListener('abort', () => reject(new Error('Aborted')));
    });
  const answer = (screen, body, status) => {
    asks.shift()(json(body, status));
    return screen.pass(1000);
  };
  const linkOf = (screen) => {
    const found = [...screen.html().matchAll(/ data-made="(\\d+)"[^>]*>(?:<[^>]*>)*In danger\\? Call 911</g)];
    if (found.length !== 1) {
      throw new Error(found.length + ' links in ' + screen.html());
    }
    return { id: screen.idOf('In danger? Call 911'), made: Number(found[0][1]) };
  };
  const changes = [];
  const across = async (screen, name, shows, change) => {
    const was = screen.text();
    const before = linkOf(screen);
    opened.length = 0;
    await change();
    const text = screen.text();
    if (was.includes(shows) || !text.includes(shows)) {
      throw new Error(name + ': from ' + was + ' to ' + text);
    }
    up.get(before.made)?.();
    changes.push({ name, before, after: linkOf(screen), opened: [...opened] });
  };
  const on = async (more, walk) => {
    const after = [];
    await walk(await open({ after: (run) => after.push(run), mock }, { ...more, os, batched: true }));
    for (const run of after.reverse()) {
      await run();
    }
  };
  const Photo = { classify: later };
  const IDENTIFYING = 'Identifying…';
  const LIST = 'What is this?';
  const FINISHED = 'Write my report';
  await on(Photo, async (screen) => {
    await across(screen, 'Identifying to failed', "Couldn't identify this photo", () => answer(screen, {}, 500));
    await across(screen, 'Retry', IDENTIFYING, () => screen.press('Retry'));
    await across(screen, 'Identifying to the list', LIST, () => answer(screen, UNSURE));
    checkWith(later);
    await screen.press('Blocked sidewalk, Image model, 0.31');
    await across(screen, 'the list to the finished result, the check still runs', 'Checking open city reports', () => screen.press('Use this category'));
    await across(screen, 'the check failed', 'Duplicate check failed', () => answer(screen, {}, 500));
    await across(screen, 'Retry check', 'Checking open city reports', () => screen.press('Retry check'));
    await across(screen, 'the check is done', 'Open reports within', () => answer(screen, CHECKED));
  });
  await on(Photo, async (screen) => {
    await across(screen, 'Identifying timed out', 'Classification timed out', () => screen.pass(10000));
    asks.length = 0;
    await across(screen, 'Retry after that', IDENTIFYING, () => screen.press('Retry'));
    await across(screen, 'Identifying to the finished result', FINISHED, () => answer(screen, CLASSIFIED));
    await across(screen, 'Change opens the list', LIST, () => screen.press('Change category'));
    await across(screen, 'Cancel closes the list', FINISHED, () => screen.press('Cancel'));
    await across(screen, 'Change once more', LIST, () => screen.press('Change category'));
    await across(screen, 'a swipe back closes the list', FINISHED, async () => {
      screen.swipeBack();
      await screen.pass(1000);
    });
    await screen.press('Change category');
    await screen.press('Damaged sidewalk, Image model, 0.11');
    await across(screen, 'another category', FINISHED, () => screen.press('Use this category'));
  });
  const write = async (screen, body, status) => {
    await screen.press('Write my report');
    return () => screen.answer(0, body, status).then(() => screen.pass(1000));
  };
  const RED = { ...REPORT, emergency: true };
  const RED_CARD = 'This looks dangerous. Call 911.';
  await on({}, async (screen) => {
    await across(screen, 'the red card', RED_CARD, await write(screen, RED));
    await across(screen, 'the list over the red card', LIST, () => screen.press('Change category'));
    await across(screen, 'Cancel, back to the red card', RED_CARD, () => screen.press('Cancel'));
  });
  await on({}, async (screen) => {
    const comes = await write(screen, RED);
    await screen.press('Change category');
    await across(screen, 'the red card closes the list', RED_CARD, comes);
  });
  await on({}, async (screen) => across(screen, 'a report', 'Your report in English', await write(screen, REPORT)));
  await on({}, async (screen) => across(screen, 'the report failed', "Couldn't write the report", await write(screen, { error: 'x' }, 500)));
  await on({}, async (screen) => across(screen, 'not a city issue', "doesn't look like a city issue", await write(screen, { ...REPORT, category: 'not_a_311_issue' })));
  await on(LA, async (screen) =>
    across(screen, 'a late not yet', "Fixline can't write reports for Los Angeles yet.", await write(screen, { error: 'report_unavailable', detail: 'the report writer is not yet available for this city' }, 503)),
  );
  const { fonts } = await appModule('theme.ts');
  tell({ loadedAs: fonts.mono, changes });
`;

const AREA = {
  ios: {
    bar: 60,
    link: [12, 56],
    middle: 34,
    page: 56,
    wraps: [
      { name: 'iPhone SE with the display zoomed', width: 320, link: 252, height: 568, top: 20, keyboard: 253, tabBar: 0, free: 79 },
      { name: '6.1-inch iPhone with the display zoomed', width: 320, link: 252, height: 693, top: 39, keyboard: 340, tabBar: 0, free: 98 },
    ],
  },
  android: {
    bar: 56,
    link: [4, 52],
    middle: 28,
    page: 52,
    wraps: [
      { name: 'Android 360x640, bold text, a window that gets smaller for the keyboard', width: 360, link: 288, height: 640, top: 24, keyboard: 320, tabBar: 110, free: -34 },
      { name: 'Android 320x640, a window that gets smaller for the keyboard', width: 320, link: 264, height: 640, top: 24, keyboard: 320, tabBar: 110, free: -34 },
    ],
  },
};
const seen = new Map();
const onPhone = (os) => {
  if (!seen.has(os)) {
    seen.set(os, asPhone(os, EVERY_VIEW));
  }
  return seen.get(os);
};

function parts(html) {
  const [screen] = treeOf(html);
  const at = screen.children.findIndex((node) => node.scroll);
  assert.ok(at > 0, 'the page scrolls under the bar');
  const [bar] = screen.children;
  const [back, end] = bar.children;
  return { screen, bar, back, end, link: end?.children[0], page: screen.children[at], above: screen.children.slice(0, at) };
}

const controls = (nodes) => every(nodes).filter((node) => node.press);

const reachOf = (node) => (node.reach ? JSON.parse(node.reach) : {});

function assertReachable(way, why) {
  for (const node of way) {
    const { pointerEvents = 'auto', importantForAccessibility = 'auto', accessible, focusable, ...rest } = reachOf(node);
    assert.ok(['auto', 'box-none'].includes(pointerEvents), `${why}: a finger gets through (pointerEvents ${pointerEvents})`);
    assert.ok(!rest.disabled, `${why}: it isn't switched off`);
    assert.ok(!rest.accessibilityElementsHidden && !rest['aria-hidden'], `${why}: VoiceOver gets through`);
    assert.ok(['auto', 'yes'].includes(importantForAccessibility), `${why}: TalkBack gets through (importantForAccessibility ${importantForAccessibility})`);
    assert.ok(node.style.display !== 'none' && (node.style.opacity ?? 1) === 1, `${why}: it can be seen`);
    if (node === way.at(-1)) {
      assert.ok(!['none', 'box-none'].includes(pointerEvents) && accessible !== false && focusable !== false, `${why}: it takes the finger and the focus itself`);
    } else {
      assert.ok(!accessible, `${why}: nothing around it takes the focus in its place`);
    }
  }
}

function frame({ bar, back, end, link }) {
  assert.equal(bar.style.alignItems, 'flex-start', 'both start at the top of the bar');
  const { paddingVertical = 0, paddingTop = paddingVertical, paddingBottom = paddingVertical } = bar.style;
  const backBox = [paddingTop, paddingTop + back.style.minHeight];
  const linkTop = paddingTop + (end.style.paddingTop ?? 0);
  const linkBox = [linkTop, linkTop + link.style.minHeight];
  const [tile] = back.children;
  const inside = back.style.paddingTop ?? 0;
  return {
    back: backBox,
    link: linkBox,
    bar: Math.max(backBox[1], linkBox[1]) + paddingBottom,
    arrow: backBox[0] + inside + (back.style.minHeight - inside) / 2,
    tileFits: tile.style.height <= back.style.minHeight - inside,
  };
}

function pageStarts(html, scale) {
  const [screen] = treeOf(html);
  const [bar, page] = screen.children;
  assert.ok(page.scroll, "Report's page scrolls under its bar");
  const name = every([bar]).find((node) => node.style?.fontSize && wordsOf(node) === 'Fixline');
  return Math.max(bar.style.minHeight, name.style.lineHeight * scale) + (bar.style.marginBottom ?? 0);
}

for (const [os, font] of PHONES) {
  const area = AREA[os];

  test(`${os}: every view of Result has the 911 link in the bar at the top, once, at the same frame, with the red card, a late "not yet" and no photo too (#380, #384)`, () => {
    const { loadedAs, views } = onPhone(os);
    assert.equal(loadedAs, font, 'the app was loaded on this phone');
    for (const [size, all] of Object.entries(views)) {
      assert.equal(Object.keys(all).length, 14);
      let first = null;
      for (const [name, view] of Object.entries(all)) {
        const why = `${size}, ${name}`;
        const { bar, link, above, page } = parts(view.html);
        assert.equal(wordsOf(link), LINK, why);
        assert.equal(link.role, 'link', why);
        assert.equal(link.label, undefined, `${why}: its name is its text`);
        assert.equal(every(treeOf(view.html)).filter((node) => node.press && wordsOf(node) === LINK).length, 1, `${why}: once on the screen`);
        assert.deepEqual(above, [bar], `${why}: nothing else stands above the page`);
        assert.ok(!every([page]).some((node) => wordsOf(node) === LINK), `${why}: not in the page, which scrolls`);
        first ??= bar;
        assert.deepEqual(bar, first, `${why}: the bar is the same, so the link can't move when the view changes`);
        assert.deepEqual(view.opened, ['tel:911'], why);
      }
    }
  });

  test(`${os}: the link and Back can be touched, seen and reached with VoiceOver and TalkBack in every view, and each has its role (#380)`, () => {
    for (const [size, all] of Object.entries(onPhone(os).views)) {
      for (const [name, view] of Object.entries(all)) {
        const why = `${size}, ${name}`;
        const { screen, bar, back, end, link, page } = parts(view.html);
        assertReachable([screen, bar, end, link], `${why}, the link`);
        assertReachable([screen, bar, back], `${why}, Back`);
        assertReachable([link.children[0]], `${why}, the link's words`);
        assert.deepEqual([link.role, back.role], ['link', 'button'], why);
        for (const other of [page, ...every([page])]) {
          const { accessibilityViewIsModal, 'aria-modal': modal } = reachOf(other);
          assert.ok(!accessibilityViewIsModal && !modal, `${why}: nothing in the page shuts the bar out for VoiceOver`);
        }
      }
    }
  });

  test(`${os}: the link is the same button before and after every change of view, so a press that begins before it and ends after it still opens the call (#380)`, () => {
    const { loadedAs, changes } = asPhone(os, EVERY_CHANGE);
    assert.equal(loadedAs, font);
    assert.equal(changes.length, 23);
    for (const { name, before, after, opened } of changes) {
      assert.deepEqual(after, before, `${name}: the same button, never made anew`);
      assert.deepEqual(opened, ['tel:911'], `${name}: a finger that was on it when the view changed`);
    }
  });

  test(`${os}: the link's touch area runs from ${area.link[0]} to ${area.link[1]} in a bar ${area.bar} high, 4 above the page, on one line with the arrow, at every text size where it fits into one row (#380)`, () => {
    for (const [size, all] of Object.entries(onPhone(os).views)) {
      if (size === 'largest, 320 wide') {
        continue;
      }
      const p = parts(all.finished.html);
      const box = frame(p);
      assert.deepEqual(box.link, area.link, size);
      assert.equal(box.bar, area.bar, size);
      assert.ok(box.bar - box.link[1] >= 4, size);
      assert.equal((box.link[0] + box.link[1]) / 2, area.middle, size);
      assert.equal(box.arrow, area.middle, size);
      assert.ok(box.tileFits, size);
      assert.ok(box.link[1] - box.link[0] >= (os === 'ios' ? 44 : 48), size);
      assert.ok(p.link.style.minWidth >= 48, size);
      const [, title] = p.back.children;
      assert.equal(!!title, size !== 'largest', `${size}: the word is there where it has room`);
      if (title) {
        const tall = title.style.lineHeight * (size === 'normal' ? 1 : 2) + 2 * (title.style.marginVertical ?? 0);
        assert.ok(tall <= p.back.style.minHeight - (p.back.style.paddingTop ?? 0), `${size}: the word doesn't push the arrow off the line`);
      }
    }
  });

  test(`${os}: only the words of the link react, on the right, and it wraps to the right when the row is too narrow (#380)`, () => {
    const { bar, back, end, link } = parts(onPhone(os).views.normal.finished.html);
    assert.equal(bar.style.flexDirection, 'row');
    assert.equal(bar.style.flexWrap, 'wrap');
    assert.equal(bar.style.columnGap, 16, 'between Back and the link');
    assert.equal(bar.style.columnGap - back.slop.right, 8, 'free between the two touch areas');
    assert.equal(end.style.marginLeft, 'auto');
    assert.deepEqual([bar.style.paddingRight, end.style.marginRight, link.style.marginRight], [16, undefined, undefined], 'it ends 16 from the edge');
    for (const part of [back, end, link]) {
      assert.deepEqual([part.style.flex, part.style.flexGrow, part.style.width, part.style.alignSelf], [undefined, undefined, undefined, undefined], 'nothing stretches');
    }
    assert.equal(link.slop, null, 'and nothing around the words');
    const box = frame({ bar, back, end, link });
    const wrapped = box.back[1] + bar.style.rowGap + (end.style.paddingTop ?? 0);
    assert.equal(wrapped - (box.back[1] + back.slop.bottom), 8, 'a wrapped link starts clear of Back');
  });

  test(`${os}: at the largest text the arrow and the link share a row on a screen 360 wide, with the link as wide as Android 13 draws it (#380)`, () => {
    const { bar, back, link } = parts(onPhone(os).views.largest.finished.html);
    const LINK_AT_1X = 132;
    assert.equal(back.children.length, 1, 'only the arrow');
    const needed = bar.style.paddingLeft + back.style.minWidth + bar.style.columnGap + 2 * LINK_AT_1X + bar.style.paddingRight;
    assert.ok(needed <= 360, `they need ${needed}`);
    assert.equal(link.style.paddingHorizontal, undefined);
  });

  test(`${os}: no button that changes the screen stands in the bar's right half: Back at its left end and the link are all there is (#380)`, () => {
    for (const [size, all] of Object.entries(onPhone(os).views)) {
      for (const [name, view] of Object.entries(all)) {
        const { bar, back, end } = parts(view.html);
        assert.deepEqual(controls([bar]).map((node) => node.label ?? wordsOf(node)), [BACK, LINK], `${size}, ${name}`);
        assert.equal(bar.children.length, 2, `${size}, ${name}`);
        assert.deepEqual(controls([end]).map(wordsOf), [LINK], `${size}, ${name}`);
        assert.ok(back.press && back.children.length <= 2, `${size}, ${name}`);
        assert.ok(view.same, `${size}, ${name}: the link itself changes nothing on the screen`);
      }
    }
  });

  test(`${os}: Back on Result ends above the place where Report's link can stand, at every text size, and is 44 or more both ways (#380)`, () => {
    const { views, report } = onPhone(os);
    for (const all of Object.values(views)) {
      const p = parts(all.finished.html);
      assert.ok(p.back.style.minHeight >= 44 && p.back.style.minWidth >= 44);
      assert.deepEqual(p.back.slop, { top: 12, left: 12, right: 8, bottom: 0 }, 'nothing below Back belongs to it');
      assert.deepEqual(frame(p).back, [4, 52], 'Back stands at the top of the bar, not in its middle');
      const lowest = frame(p).back[1] + p.back.slop.bottom;
      for (let scale = 0.8; scale <= 2; scale += 0.05) {
        const starts = pageStarts(report[1], scale);
        assert.ok(lowest <= starts, `Back ends at ${lowest}, Report's page and the link in it start at ${starts} at ${scale.toFixed(2)}x`);
      }
    }
  });

  test(`${os}: Report's page starts at or below the end of Result's link while that stands in one row, at every text size (#380)`, () => {
    const { views, report } = onPhone(os);
    const [, ends] = frame(parts(views.normal.finished.html)).link;
    assert.equal(ends, area.link[1]);
    for (let scale = 0.8; scale <= 2; scale += 0.05) {
      const starts = pageStarts(report[1], scale);
      assert.ok(starts >= ends, `Report's page starts at ${starts} and the link ends at ${ends}, at ${scale.toFixed(2)}x`);
    }
    assert.equal(pageStarts(report[1], 1), area.page);
    assert.equal(pageStarts(report[2], 2), pageStarts(report[1], 2), 'the bar without "Step 1 of 2" is as high');
  });

  for (const { name, width, link, height, top, keyboard, tabBar, free } of area.wraps) {
    test(`${os}: a wrapped link, ${name}: ${free > 0 ? `${free} free` : `${-free} over Identify, a case Civic accepted`}, with the keyboard open and at the largest text (#380)`, () => {
      const { views, report } = onPhone(os);
      const p = parts(views['largest, 320 wide'].finished.html);
      const { paddingLeft, paddingRight, columnGap, rowGap } = p.bar.style;
      assert.ok(paddingLeft + p.back.style.minWidth + columnGap + link + paddingRight > width, 'it does wrap there');
      const ends = top + frame(p).back[1] + rowGap + (p.end.style.paddingTop ?? 0) + p.link.style.minHeight;
      const footer = every(treeOf(report[2])).filter((node) => node.children.length === 2 && node.children[0].press && wordsOf(node.children[0]) === 'Identify');
      assert.equal(footer.length, 1);
      const [button, status] = footer[0].children;
      const label = every([button]).find((node) => node.style?.lineHeight).style.lineHeight;
      const below = Math.max(button.style.minHeight, 2 * label + 2 * button.style.paddingVertical) + footer[0].style.gap + 2 * status.style.lineHeight + footer[0].style.paddingBottom;
      const identify = height - keyboard - tabBar - below;
      assert.equal(identify - ends, free, `the link ends at ${ends}, and Identify can be scrolled up to ${identify}`);
    });
  }

  test(`${os}: a screen reader meets Back, the link, the step and the time, then the page; focus stays on the heading, and nothing says a word about the link (#380)`, () => {
    const { views } = onPhone(os);
    const start = (name) => wordsOf({ children: parts(views.normal[name].html).screen.children }).replace(/\d\d:\d\d|\d+ [A-Z][a-z]{2}, \d\d:\d\d/, 'TIME');
    const spoken = STEP.replace(/\u00A0/g, ' ');
    assert.ok(start('identifying').startsWith(`Result ${LINK} ${spoken} TIME Identifying… 200 Main St`), start('identifying'));
    assert.ok(start('failed').startsWith(`Result ${LINK} ${spoken} TIME Failed, attempt 1 Couldn't identify this photo`), start('failed'));
    assert.ok(start('the list by itself').startsWith(`Result ${LINK} ${spoken} TIME Below 0.55: the model isn't sure What is this?`));
    assert.ok(start('the list through Change').startsWith(`Result ${LINK} ${spoken} TIME Change category What is this?`));
    assert.ok(start('finished').startsWith(`Result ${LINK} ${spoken} TIME 200 Main St Pothole or street pavement damage`), start('finished'));
    assert.ok(start('no longer loaded').startsWith(`Result ${LINK} Photo no longer loaded`), 'no step without a photo');
    for (const [name, focus] of [['identifying', 'Identifying…'], ['failed', "Couldn't identify this photo"], ['the list by itself', 'What is this?'], ['finished', 'Pothole or street pavement damage']]) {
      const moves = views.normal[name].first.filter(([kind]) => kind === 'focus').map(([, target]) => target);
      assert.equal(moves.at(-1), focus, name);
    }
    for (const [name, view] of Object.entries(views.normal)) {
      for (const [kind, line] of view.heard) {
        assert.ok(!line?.includes(LINK), `${name}: ${kind} ${line}`);
      }
    }
  });

  test(`${os}: the step and the time are the first line of the page, scroll with it, and the time wraps under the step (#380)`, () => {
    for (const [size, all] of Object.entries(onPhone(os).views)) {
      for (const [name, view] of Object.entries(all)) {
        const { page } = parts(view.html);
        const [line] = page.children;
        if (name === 'no longer loaded') {
          assert.ok(!wordsOf(page).includes('Step'), name);
          continue;
        }
        const [step, time, ...rest] = line.children;
        assert.deepEqual(rest, []);
        assert.equal(step.children[0].text, STEP, `${size}, ${name}: no-break spaces hold the step together`);
        assert.match(wordsOf(time), /^(\d\d:\d\d|\d+ [A-Z][a-z]{2}, \d\d:\d\d)$/, `${size}, ${name}`);
        assert.deepEqual([line.style.flexDirection, line.style.flexWrap, line.style.justifyContent], ['row', 'wrap', 'space-between']);
        assert.ok(line.style.columnGap >= 12);
        assert.deepEqual([step.style.fontSize, step.style.fontWeight, time.style.fontSize, time.style.fontWeight], [13, '600', 13, '500']);
        const gapped = ['identifying', 'failed', 'timed out'].includes(name);
        assert.equal(line.style.marginBottom, gapped ? undefined : 16, `${size}, ${name}: 16 below it, from the page's own gap or its own`);
      }
    }
    const color = (name) => parts(onPhone(os).views.normal[name].html).page.children[0].children[1].style.color;
    assert.equal(new Set(['identifying', 'failed', 'finished'].map(color)).size, 3, 'its own color while identifying, after a failure, and once it is done');
  });

  test(`${os}: the word "Result" shows where the screen is at least 300 pt times the text size wide, and Back always says it (#380)`, () => {
    const { words, views } = onPhone(os);
    for (const [at, shown] of Object.entries(words)) {
      const [width, scale] = at.split(' at ').map(Number);
      const size = Math.min(2, Math.max(1, Math.round(scale * 100) / 100));
      assert.equal(shown, width >= 300 * size, at);
    }
    assert.deepEqual(['320 at 1', '320 at 1.15', '360 at 1.2', '360 at 1.25', '390 at 1.2999', '390 at 1.31', '430 at 1.43', '430 at 1.44', '568 at 1.89', '568 at 1.9', '599 at 2', '600 at 2', '600 at 3.1', '844 at 2'].map((at) => words[at]), [true, false, true, false, true, false, true, false, true, false, false, true, true, true]);
    for (const all of Object.values(views)) {
      assert.equal(parts(all.finished.html).back.label, BACK);
    }
  });
}
