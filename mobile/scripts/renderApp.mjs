import { readFileSync } from 'node:fs';
import React, { Fragment, createElement } from 'react';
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
    'data-touch': props.pointerEvents,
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
const FlatList = ({ data, renderItem, keyExtractor, ListEmptyComponent, ListHeaderComponent, ...props }) =>
  createElement(
    'div',
    attrs(props, { 'data-list': 'true', 'data-top': flatStyle(props.style).top }),
    ListHeaderComponent ?? null,
    data.length ? data.map((item, index) => createElement(Fragment, { key: keyExtractor(item) }, renderItem({ item, index }))) : ListEmptyComponent,
  );
const NODE_HOSTS = new Set([View, Text, ScrollView]);
const none = () => null;
const Callout = () => null;
const quiet = { addEventListener: () => ({ remove() {} }) };

const INSETS = { top: 47, bottom: 34, left: 0, right: 0 };
const CONNECTED = { isWebSocketConnected: true, hasEverConnected: true, connectionRetries: 0 };

export const screen = {
  width: 390,
  height: 844,
  fontScale: 1,
  scheme: 'light',
  clusters: undefined,
  focused: true,
  insets: INSETS,
  connection: CONNECTED,
};

process.env.EXPO_PUBLIC_CONVEX_URL = 'https://render-test.invalid';
process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.render-test.invalid';

stubModule('react-native', {
  View,
  Text,
  TextInput: Text,
  Pressable,
  ScrollView,
  FlatList,
  ActivityIndicator: none,
  Image: (props) => createElement('img', attrs(props)),
  StyleSheet: { create: (styles) => styles, flatten: (style) => (style ? flatStyle(style) : undefined), hairlineWidth: 1, absoluteFill: {} },
  Platform: { OS: 'ios', select: (choices) => choices.ios ?? choices.default },
  useWindowDimensions: () => ({ width: screen.width, height: screen.height, fontScale: screen.fontScale, scale: 3 }),
  useColorScheme: () => screen.scheme,
  AccessibilityInfo: {
    announceForAccessibility() {},
    announceForAccessibilityWithOptions() {},
    sendAccessibilityEvent() {},
    isReduceMotionEnabled: async () => false,
    ...quiet,
  },
  Alert: { alert() {} },
  AppState: { currentState: 'active', ...quiet },
  Keyboard: { isVisible: () => false },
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
  Callout,
});
stubModule('react-native-safe-area-context', { useSafeAreaInsets: () => screen.insets });
stubModule('expo-router', { router: { navigate() {}, back() {}, canGoBack: () => false }, useFocusEffect() {}, useIsFocused: () => screen.focused, usePreventRemove() {} });
stubModule('expo-location', {
  getForegroundPermissionsAsync: async () => ({ status: 'undetermined' }),
  getLastKnownPositionAsync: async () => null,
});
stubModule('expo-localization', { getLocales: () => [{ languageTag: 'en-US', languageCode: 'en' }] });
stubModule('expo', { requireNativeView: none, requireOptionalNativeModule: none });
stubModule('expo-file-system', { File: class File {} });
stubModule('convex/react', {
  ConvexReactClient: class {},
  useMutation: () => async () => 1,
  useQuery: () => screen.clusters,
  useConvexConnectionState: () => screen.connection,
});

export async function renderApp(path, name, props = {}) {
  const module = await appModule(path);
  return renderToStaticMarkup(createElement(module[name], props));
}

const internals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
const escapeHtml = (text) =>
  String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const depsChanged = (last, next) => !last || !next || last.length !== next.length || next.some((value, at) => !Object.is(value, last[at]));

function markup(nodes) {
  return nodes
    .map((node) => {
      if (typeof node === 'string') {
        return escapeHtml(node);
      }
      const attributes = Object.entries(node.props)
        .filter(([name, value]) => name !== 'children' && name !== 'ref' && value !== undefined && value !== null && value !== false)
        .map(([name, value]) => ` ${name}="${escapeHtml(value)}"`)
        .join('');
      return node.type === 'img' ? `<img${attributes}/>` : `<${node.type}${attributes}>${markup(node.children)}</${node.type}>`;
    })
    .join('');
}

export async function liveApp(path, name, props = {}, measure = () => null) {
  const module = await appModule(path);
  const stubbed = new Set(
    Object.values(globalThis.__appStubs).flatMap((exports) => Object.values(exports).filter((value) => typeof value === 'function')),
  );
  const instances = new Map();
  const sizes = new Map();
  const nodes = new Map();
  let tree = [];
  let parts = [];
  let effects = [];
  let seen = new Set();
  let current = null;
  let dirty = true;
  let busy = false;
  let live = true;
  let effectsHeld = false;
  let framesHeld = false;
  let batched = false;
  const late = [];

  const slot = (make) => {
    const at = current.cursor++;
    if (!(at in current.hooks)) {
      current.hooks[at] = make();
    }
    return current.hooks[at];
  };
  const schedule = () => {
    dirty = true;
    if (busy || framesHeld) {
      return;
    }
    if (!batched) {
      flush();
      return;
    }
    queueMicrotask(() => {
      if (live && dirty && !busy && !framesHeld) {
        flush();
      }
    });
  };
  const state = (initial, reduce) => {
    const hook = slot(() => ({ value: !reduce && typeof initial === 'function' ? initial() : initial }));
    hook.set ??= (action) => {
      const next = reduce ? reduce(hook.value, action) : typeof action === 'function' ? action(hook.value) : action;
      if (live && !Object.is(next, hook.value)) {
        hook.value = next;
        schedule();
      }
    };
    return [hook.value, hook.set];
  };
  const effect = (run, deps) => {
    const owner = current;
    const hook = slot(() => ({}));
    if (deps === undefined || depsChanged(hook.deps, deps)) {
      owner.effects.push(() => {
        hook.cleanup?.();
        const cleanup = run();
        hook.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
        hook.deps = deps;
      });
    }
  };
  const memo = (make, deps) => {
    const hook = slot(() => ({}));
    if (!('value' in hook) || depsChanged(hook.deps, deps)) {
      hook.value = make();
      hook.deps = deps;
    }
    return hook.value;
  };
  const dispatcher = {
    useState: (initial) => state(initial),
    useReducer: (reduce, initial) => state(initial, reduce),
    useRef: (initial) => slot(() => ({ current: initial })),
    useMemo: memo,
    useCallback: (callback, deps) => memo(() => callback, deps),
    useEffect: effect,
    useLayoutEffect: effect,
    useContext: (context) => context._currentValue,
  };

  function visit(node, path, out, owner) {
    if (node === null || node === undefined || typeof node === 'boolean') {
      return;
    }
    if (typeof node === 'string' || typeof node === 'number') {
      out.push(String(node));
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((child, at) => visit(child, `${path}.${child?.key ?? at}`, out, owner));
      return;
    }
    const { type, props: given } = node;
    if (type === Fragment) {
      visit(given.children, node.key === null || node.key === undefined ? path : `${path}#${node.key}`, out, owner);
      return;
    }
    if (typeof type === 'string') {
      const host = { type, props: given, children: [] };
      visit(given.children, `${path}/${type}`, host.children, owner);
      out.push(host);
      return;
    }
    if (typeof type !== 'function') {
      throw new Error(`liveApp cannot render ${String(type?.$$typeof ?? type)}`);
    }
    const id = `${path}/${type.name}${node.key === null || node.key === undefined ? '' : `#${node.key}`}`;
    if (instances.has(id) && instances.get(id).type !== type) {
      replace(id);
    }
    const instance = instances.get(id) ?? { hooks: [], type };
    instances.set(id, instance);
    seen.add(id);
    instance.cursor = 0;
    instance.effects = [];
    const outer = current;
    const dispatching = internals.H;
    current = instance;
    internals.H = dispatcher;
    let rendered;
    try {
      rendered = type(given);
    } finally {
      internals.H = dispatching;
      current = outer;
    }
    const host = stubbed.has(type);
    const part = { id, owner, host, type, props: given, hosts: [] };
    parts.push(part);
    const start = out.length;
    visit(rendered, id, out, host ? owner : type.name);
    part.hosts = out.slice(start);
    effects.push(...instance.effects);
  }

  function unmount(instance) {
    for (const hook of instance.hooks) {
      hook?.cleanup?.();
    }
  }

  function replace(id) {
    for (const [at, instance] of [...instances]) {
      if (at === id || (at.startsWith(id) && './#'.includes(at[id.length]))) {
        unmount(instance);
        instances.delete(at);
        sizes.delete(at);
        if (nodes.has(at)) {
          nodes.get(at).ref.current = null;
          nodes.delete(at);
        }
      }
    }
  }

  function flush() {
    busy = true;
    try {
      for (let round = 0; dirty; round += 1) {
        if (round > 50) {
          throw new Error('liveApp: the screen never settles');
        }
        dirty = false;
        seen = new Set();
        parts = [];
        effects = [];
        tree = [];
        visit(createElement(module[name], props), '', tree, null);
        for (const [id, instance] of instances) {
          if (!seen.has(id)) {
            unmount(instance);
            instances.delete(id);
          }
        }
        for (const [id, held] of nodes) {
          if (!parts.some((part) => part.id === id && part.props.ref === held.ref)) {
            held.ref.current = null;
            nodes.delete(id);
          }
        }
        for (const part of parts) {
          const ref = part.host && NODE_HOSTS.has(part.type) ? part.props.ref : null;
          if (ref && typeof ref === 'object' && !nodes.has(part.id)) {
            const node = { id: part.id, scrolls: [], scrollTo: (to) => node.scrolls.push(to) };
            ref.current = node;
            nodes.set(part.id, { ref, node });
          }
        }
        if (effectsHeld) {
          late.push(...effects);
        } else {
          for (const run of effects) {
            run();
          }
        }
        const laidOut = parts.filter((part) => part.host && typeof part.props.onLayout === 'function');
        for (const id of sizes.keys()) {
          if (!laidOut.some((part) => part.id === id)) {
            sizes.delete(id);
          }
        }
        for (const part of laidOut) {
          const size = measure({ owner: part.owner, props: part.props, html: markup(part.hosts) });
          const last = sizes.get(part.id);
          if (!size || (last && last.width === size.width && last.height === size.height && last.y === size.y)) {
            continue;
          }
          sizes.set(part.id, size);
          part.props.onLayout({ nativeEvent: { layout: { x: 0, y: size.y ?? 0, width: size.width, height: size.height } } });
        }
      }
    } finally {
      busy = false;
    }
  }

  function act(run) {
    busy = true;
    try {
      run();
    } finally {
      busy = false;
    }
    if (!framesHeld) {
      flush();
    }
  }

  const nameOf = (part) => part.props.accessibilityLabel ?? shownText(markup(part.hosts));
  const pressable = (label) => parts.find((part) => part.host && typeof part.props.onPress === 'function' && nameOf(part) === label);

  flush();
  return {
    html: () => markup(tree),
    parts: () => parts,
    node: (id) => nodes.get(id)?.node ?? null,
    change(run) {
      act(() => {
        run();
        dirty = true;
      });
    },
    idOf: (label) => pressable(label)?.id ?? null,
    buttons: () => parts.filter((part) => part.host && typeof part.props.onPress === 'function').map(nameOf),
    press(label) {
      const part = pressable(label);
      if (!part) {
        throw new Error(`liveApp: nothing to press is labelled ${label}`);
      }
      act(() => part.props.onPress());
    },
    batch() {
      batched = true;
    },
    holdEffects() {
      effectsHeld = true;
    },
    holdFrames() {
      framesHeld = true;
    },
    release() {
      effectsHeld = false;
      framesHeld = false;
      act(() => late.splice(0).forEach((run) => run()));
    },
    unmount() {
      live = false;
      for (const instance of instances.values()) {
        unmount(instance);
      }
      instances.clear();
    },
  };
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
