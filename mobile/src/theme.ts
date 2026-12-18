import { Platform, StyleSheet, TextStyle, ViewStyle, useColorScheme } from 'react-native';
import { type Colors, type Scheme, TOKENS } from './tokens';

export { TOKENS };
export type { Colors, Scheme };

export const radius = { sm: 10, md: 16, lg: 22, control: 26, sheet: 34 };
export const space = { xs: 4, sm: 8, md: 12, margin: 16, roomy: 20, section: 24, sectionLarge: 32 };
export const control = { primary: 52, secondary: 48, row: 44, target: 48 };
export const hairline = StyleSheet.hairlineWidth;

export const fonts = {
  mono: Platform.select({ ios: 'Menlo', default: 'monospace' }),
};

export const figures: TextStyle['fontVariant'] = ['tabular-nums', 'lining-nums'];

const GLASS_OPACITY = 0.84;

const SHADOWS: Record<Scheme, { card: ViewStyle; float: ViewStyle }> = {
  light: {
    card: { boxShadow: '0 1px 2px rgba(0,0,0,0.06), 0 6px 20px rgba(0,0,0,0.08)' },
    float: { boxShadow: '0 1px 2px rgba(0,0,0,0.06), 0 8px 24px rgba(0,0,0,0.12)' },
  },
  dark: {
    card: {},
    float: { boxShadow: '0 8px 24px rgba(0,0,0,0.4)' },
  },
};

function typeScale(colors: Colors) {
  return {
    largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: '700', letterSpacing: -0.4, color: colors.text },
    title1: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.4, color: colors.text },
    title2: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.3, color: colors.text },
    title3: { fontSize: 20, lineHeight: 25, fontWeight: '600', letterSpacing: -0.2, color: colors.text },
    headline: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text },
    bodyLarge: { fontSize: 17, lineHeight: 22, color: colors.text, fontVariant: figures },
    callout: { fontSize: 16, lineHeight: 21, color: colors.text, fontVariant: figures },
    subhead: { fontSize: 15, lineHeight: 20, color: colors.text, fontVariant: figures },
    footnote: { fontSize: 13, lineHeight: 18, color: colors.textMuted, fontVariant: figures },
    caption1: { fontSize: 12, lineHeight: 16, color: colors.textMuted, fontVariant: figures },
    caption2: { fontSize: 11, lineHeight: 13, color: colors.textMuted, fontVariant: figures },
    numeral: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.4, color: colors.text, fontVariant: figures },
    display: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.4, color: colors.text },
    count: { fontSize: 34, lineHeight: 41, fontWeight: '700', letterSpacing: -0.4, color: colors.text, fontVariant: figures },
    title: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.3, color: colors.text },
    heading: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text },
    category: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text },
    body: { fontSize: 15, lineHeight: 20, color: colors.text, fontVariant: figures },
    bodyMuted: { fontSize: 15, lineHeight: 20, color: colors.textMuted, fontVariant: figures },
    note: { fontSize: 13, lineHeight: 18, color: colors.textMuted, fontVariant: figures },
    data: { fontSize: 15, lineHeight: 20, fontWeight: '500', color: colors.text, fontVariant: figures },
    small: { fontSize: 12, lineHeight: 16, color: colors.textMuted, fontVariant: figures },
    label: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.textMuted },
    link: { fontSize: 15, lineHeight: 20, fontWeight: '500', color: colors.accentText },
    mono: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 18, color: colors.text, fontVariant: figures },
  } satisfies Record<string, TextStyle>;
}

export type TypeScale = ReturnType<typeof typeScale>;
export type Shadows = (typeof SHADOWS)[Scheme];
export type Theme = { scheme: Scheme; colors: Colors; type: TypeScale; shadow: Shadows; glassOpacity: number };

const THEMES: Record<Scheme, Theme> = {
  dark: { scheme: 'dark', colors: TOKENS.dark, type: typeScale(TOKENS.dark), shadow: SHADOWS.dark, glassOpacity: GLASS_OPACITY },
  light: { scheme: 'light', colors: TOKENS.light, type: typeScale(TOKENS.light), shadow: SHADOWS.light, glassOpacity: GLASS_OPACITY },
};

export function schemeOf(system: string | null | undefined): Scheme {
  return system === 'light' ? 'light' : 'dark';
}

export function themeFor(scheme: Scheme): Theme {
  return THEMES[scheme];
}

export function useTheme(): Theme {
  return THEMES[schemeOf(useColorScheme())];
}

export function themed<T>(build: (theme: Theme) => T): () => T {
  const cache: Partial<Record<Scheme, T>> = {};
  return function useThemed() {
    const theme = useTheme();
    return (cache[theme.scheme] ??= build(theme));
  };
}
