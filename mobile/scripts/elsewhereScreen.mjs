import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React, { cloneElement, createElement } from 'react';
import { appModule, stubModule } from './appModules.mjs';
import { labels, liveApp, shownText } from './renderApp.mjs';

export const contract = (path) => JSON.parse(readFileSync(new URL(`../../contracts/${path}`, import.meta.url), 'utf8'));

export const said = [];
export const opened = [];
export const copied = [];
export const drawn = [];
export const focusedOn = [];
export const requests = [];
let first = null;

const base = globalThis.__appStubs['react-native'];
const words = (children) => [children].flat(4).filter((part) => typeof part === 'string' || typeof part === 'number').join('');
const flat = (style) => (Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : style || {});

stubModule('react-native', {
  ...base,
  Text: (props) => {
    drawn.push(props.accessibilityLabel ?? words(props.children));
    React.useEffect(() => {
      if (props.ref && typeof props.ref === 'object') {
        props.ref.current = { name: props.accessibilityLabel ?? words(props.children) };
      }
    });
    return cloneElement(base.Text(props), { 'data-text-align': flat(props.style).textAlign });
  },
  Pressable: (props) => {
    React.useEffect(() => {
      if (props.ref && typeof props.ref === 'object') {
        props.ref.current = { name: props.accessibilityLabel ?? 'pressable' };
      }
    });
    return cloneElement(base.Pressable(props), { 'data-disabled': props.disabled ? 'true' : undefined });
  },
  Linking: { openURL: async (url) => opened.push(url) },
  AccessibilityInfo: {
    ...base.AccessibilityInfo,
    announceForAccessibility: (line) => said.push(line),
    announceForAccessibilityWithOptions: (line) => said.push(line),
    sendAccessibilityEvent: (target) => focusedOn.push(target.name),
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
  router: { navigate() {}, back() {}, canGoBack: () => false },
  useLocalSearchParams: () => ({ handoff: first }),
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

export const CLASSIFIED = contract('examples/classify.response.json');
export const UNSURE = contract('examples/classify.response.abstain.json');
export const LABEL = CLASSIFIED.top_k[0].label;

const LISTED = contract('jurisdictions/ca_generic.json').places;

export const PLACES = {
  'Daly City': { point: { lat: 37.708, lng: -122.45 }, kind: 'ca_city', name: 'Daly City', county: 'San Mateo', near: true },
  Brisbane: { point: { lat: 37.708, lng: -122.396 }, kind: 'ca_city', name: 'Brisbane', county: 'San Mateo', near: true },
  'Oakland, in the old San Francisco box': { point: { lat: 37.825, lng: -122.341 }, kind: 'ca_city', name: 'Oakland', county: 'Alameda' },
  Oakland: { point: { lat: 37.8044, lng: -122.2712 }, kind: 'ca_city', name: 'Oakland', county: 'Alameda' },
  Fresno: { point: { lat: 36.7378, lng: -119.7871 }, kind: 'ca_city', name: 'Fresno', county: 'Fresno' },
  'Long Beach': { point: { lat: 33.7701, lng: -118.1937 }, kind: 'ca_city', name: 'Long Beach', county: 'Los Angeles' },
  'unincorporated East Los Angeles': { point: { lat: 34.0239, lng: -118.172 }, kind: 'ca_unincorporated', name: 'Los Angeles', county: 'Los Angeles' },
  Modesto: { point: { lat: 37.6391, lng: -120.9969 }, kind: 'ca_city', name: 'Modesto', county: 'Stanislaus' },
  'unincorporated Sacramento County': { point: { lat: 38.4, lng: -121.2 }, kind: 'ca_unincorporated', name: 'Sacramento', county: 'Sacramento' },
  'unincorporated Alameda County': { point: { lat: 37.6955, lng: -122.0754 }, kind: 'ca_unincorporated', name: 'Alameda', county: 'Alameda' },
  'just past the Nevada line': { point: { lat: 38.9667745, lng: -119.9442746 }, kind: 'outside_ca', name: 'Outside California', county: null },
};

export function placeName(place) {
  return place.kind === 'ca_unincorporated' ? `${place.county} County` : place.name;
}

export function placeBody(place, more = {}) {
  const listed = LISTED.find((one) => one.name === place.name && one.kind === (place.kind === 'ca_city' ? 'city' : 'county'));
  const linked = place.kind !== 'outside_ca' && listed?.web;
  return {
    label: LABEL,
    address: null,
    nearby_open: [],
    nearby_checked: false,
    fix_time: null,
    data_as_of: '2026-12-23T00:00:00',
    jurisdiction: { id: place.kind === 'outside_ca' ? 'outside_ca' : 'ca_generic', kind: place.kind, name: place.name, county: place.county, near_boundary: !!place.near },
    request_type: null,
    filing: {
      name: placeName(place),
      url: linked ? listed.web : null,
      ...(linked && listed.takes ? { takes: listed.takes } : {}),
      phone: linked ? listed.phone : null,
      app: linked ? listed.app : null,
      verified_on: linked ? listed.verified_on : null,
    },
    pack_version: '1.0.0',
    report_writer_on: false,
    ...more,
  };
}

export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let answer = {};
globalThis.fetch = async (url, init = {}) => {
  const path = new URL(url).pathname;
  requests.push({ url: String(url), path, body: init.body });
  assert.ok(answer[path], `unexpected request to ${path}`);
  return answer[path]();
};

const settle = async () => {
  for (let i = 0; i < 12; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

export async function open(t, point, context, { classified = CLASSIFIED, ...more } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  for (const list of [said, opened, copied, drawn, focusedOn, requests]) {
    list.length = 0;
  }
  answer = { '/classify': () => json(classified), '/context': context, ...more };
  first = handOff({ uri: 'file:///photo.jpg', key: 'one', language: 'en', note: 'By the gate', ...(point ?? {}), address: '200 Main St', source: point ? 'gps' : 'typed' });
  const live = await liveApp('app/result.tsx', 'default');
  t.after(() => live.unmount());
  const hear = async () => {
    await settle();
    for (let step = 0; step < 8; step += 1) {
      t.mock.timers.tick(250);
    }
    await settle();
  };
  await hear();
  return {
    hear,
    settle,
    html: () => live.html(),
    text: () => shownText(live.html()),
    names: () => labels(live.html()),
    has: (label) => live.idOf(label) !== null,
    idOf: (label) => live.idOf(label),
    async tap(label) {
      live.press(label);
      await settle();
    },
    async press(label) {
      live.press(label);
      await hear();
    },
    card() {
      const html = live.html();
      return shownText(html.slice(html.indexOf('Routed to'), html.indexOf('data-role="button"', html.indexOf('Routed to'))).replace(/<[^>]*$/, ''));
    },
    footer() {
      const html = live.html();
      const at = html.lastIndexOf('data-label="Change category"');
      assert.ok(at > 0, 'the evidence table ends with Change');
      return shownText(html.slice(html.indexOf('</span>', at)));
    },
  };
}

export const heightOf = (html, label) => html.match(new RegExp(`data-label="${label}"[^>]*data-minh="(\\d+)"`))?.[1];

export const everything = (screen) => [...drawn, ...said, ...copied, ...opened, ...focusedOn, screen.text(), ...screen.names()];
