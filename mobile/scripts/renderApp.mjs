import { readFileSync } from 'node:fs';
import { Fragment, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { appModule, stubModule } from './appModules.mjs';

const ICONS = readFileSync(new URL('../src/components/Icon.tsx', import.meta.url), 'utf8');
const GLYPH_PATHS = new Map([...ICONS.matchAll(/(\w+): \(?\s*<Path\s+(?:fillRule="evenodd"\s+)?d="([^"]+)"/g)].map(([, name, d]) => [d, name]));

const hidden = (props) =>
  props.accessibilityElementsHidden || props.importantForAccessibility === 'no' || props.importantForAccessibility === 'no-hide-descendants'
    ? 'true'
    : undefined;

const attrs = (props, extra = {}) => ({
  'data-label': props.accessibilityLabel,
  'data-role': props.accessibilityRole,
  'data-hidden': hidden(props),
  'data-selected': props.accessibilityState?.selected ? 'true' : undefined,
  ...extra,
  'data-expanded': props.accessibilityState?.expanded === undefined ? undefined : String(props.accessibilityState.expanded),
  'data-hint': props.accessibilityHint,
});

const flatStyle = (style) => (Array.isArray(style) ? Object.assign({}, ...style.map(flatStyle)) : style || {});

const viewAttrs = (props, extra = {}) => {
  const style = flatStyle(props.style);
  return attrs(props, {
    'data-align': style.alignItems,
    'data-mt': style.marginTop,
    'data-w': style.width,
    'data-bg': style.backgroundColor,
    'data-maxh': style.maxHeight,
    'data-accessible': props.accessible ? 'true' : undefined,
    ...extra,
  });
};
const View = (props) => createElement('div', viewAttrs(props), props.children);
const ScrollView = (props) =>
  createElement('div', viewAttrs(props, { 'data-scroll': 'true', 'data-rule': flatStyle(props.style).borderTopWidth ? 'true' : undefined }), props.children);
const Text = (props) => createElement('span', attrs(props), props.children);
export const presses = new Map();
const Pressable = (props) => {
  const style = flatStyle(typeof props.style === 'function' ? props.style({ pressed: false }) : props.style);
  if (props.accessibilityLabel) {
    presses.set(props.accessibilityLabel, props.onPress);
  }
  return createElement(
    'div',
    attrs(props, { 'data-minh': style.minHeight, 'data-minw': style.minWidth }),
    typeof props.children === 'function' ? props.children({ pressed: false }) : props.children,
  );
};
const FlatList = ({ data, renderItem, keyExtractor, ListEmptyComponent, ...props }) =>
  createElement(
    'div',
    attrs(props, { 'data-list': 'true' }),
    data.length ? data.map((item, index) => createElement(Fragment, { key: keyExtractor(item) }, renderItem({ item, index }))) : ListEmptyComponent,
  );
const none = () => null;
const quiet = { addEventListener: () => ({ remove() {} }) };

export const screen = { width: 390, height: 844, fontScale: 1, scheme: 'light', clusters: undefined };

process.env.EXPO_PUBLIC_CONVEX_URL = 'https://render-test.invalid';

stubModule('react-native', {
  View,
  Text,
  TextInput: Text,
  Pressable,
  ScrollView,
  FlatList,
  ActivityIndicator: none,
  Image: (props) => createElement('img', attrs(props)),
  StyleSheet: { create: (styles) => styles, hairlineWidth: 1, absoluteFill: {} },
  Platform: { OS: 'ios', select: (choices) => choices.ios ?? choices.default },
  useWindowDimensions: () => ({ width: screen.width, height: screen.height, fontScale: screen.fontScale, scale: 3 }),
  useColorScheme: () => screen.scheme,
  AccessibilityInfo: { announceForAccessibility() {}, announceForAccessibilityWithOptions() {}, sendAccessibilityEvent() {} },
  AppState: { currentState: 'active', ...quiet },
  BackHandler: quiet,
  PanResponder: { create: () => ({ panHandlers: {} }) },
});
stubModule('react-native-svg', {
  default: (props) => createElement('svg', { 'data-size': props.width, 'data-fill': props.fill }, props.children),
  Circle: none,
  Path: (props) => createElement('path', { d: props.d }),
  Rect: none,
});
stubModule('react-native-maps', {
  default: (props) => createElement('div', attrs(props, { 'data-map': 'true' }), props.children),
  Marker: (props) =>
    createElement('div', attrs(props, { 'data-marker': 'true', 'data-lat': props.coordinate?.latitude, 'data-lng': props.coordinate?.longitude, 'data-title': props.title }), props.children),
  Callout: none,
});
stubModule('react-native-safe-area-context', { useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) });
stubModule('expo-router', { router: { navigate() {}, back() {}, canGoBack: () => false }, useFocusEffect() {}, useIsFocused: () => true });
stubModule('expo-location', {
  getForegroundPermissionsAsync: async () => ({ status: 'undetermined' }),
  getLastKnownPositionAsync: async () => null,
});
stubModule('expo-localization', { getLocales: () => [{ languageTag: 'en-US', languageCode: 'en' }] });
stubModule('expo', { requireNativeView: none, requireOptionalNativeModule: none });
stubModule('convex/react', {
  ConvexReactClient: class {},
  useMutation: () => async () => 1,
  useQuery: () => screen.clusters,
  useConvexConnectionState: () => ({ isWebSocketConnected: true, hasEverConnected: true, connectionRetries: 0 }),
});

export async function renderApp(path, name, props = {}) {
  const module = await appModule(path);
  return renderToStaticMarkup(createElement(module[name], props));
}

const decode = (text) =>
  text.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function shownText(html) {
  return decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function labels(html) {
  return [...html.matchAll(/data-label="([^"]*)"/g)].map(([, label]) => decode(label));
}

export function letters(html) {
  return [...html.matchAll(/<span data-hidden="true">([A-Z])<\/span>/g)].map(([, letter]) => letter);
}

export function dots(html) {
  return [...html.matchAll(/<div data-align="center" data-w="([\d.]+)" data-bg="([^"]+)"><div data-hidden="true"><svg data-size="([\d.]+)" data-fill="([^"]+)"><path d="([^"]+)"><\/path><\/svg><\/div><\/div>/g)].map(
    ([, diameter, tone, size, ink, d]) => ({ glyph: GLYPH_PATHS.get(d) ?? null, diameter: Number(diameter), size: Number(size), tone, ink }),
  );
}

export function glyphs(html) {
  return dots(html).map((dot) => dot.glyph);
}

export function rows(html) {
  return html.split('<div data-label=').slice(1).filter((part) => part.includes('data-role="button"') && part.indexOf('data-role="button"') < part.indexOf('>'));
}
