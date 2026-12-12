import { Platform, StyleSheet, TextStyle, useColorScheme } from 'react-native';
import { type Colors, type Scheme, TOKENS } from './tokens';

export { TOKENS };
export type { Colors, Scheme };

export const radius = { sm: 6, md: 8, lg: 12 };
export const hairline = StyleSheet.hairlineWidth;

export const fonts = {
  mono: Platform.select({ ios: 'Menlo', default: 'monospace' }),
};

export const figures: TextStyle['fontVariant'] = ['tabular-nums', 'lining-nums'];

function typeScale(colors: Colors) {
  return {
    display: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.4, color: colors.text },
    count: { fontSize: 34, lineHeight: 40, fontWeight: '600', color: colors.text, fontVariant: figures },
    title: { fontSize: 22, lineHeight: 28, fontWeight: '600', letterSpacing: -0.2, color: colors.text },
    heading: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text },
    category: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text },
    body: { fontSize: 15, lineHeight: 21, color: colors.text, fontVariant: figures },
    bodyMuted: { fontSize: 15, lineHeight: 21, color: colors.textMuted, fontVariant: figures },
    note: { fontSize: 13, lineHeight: 18, color: colors.textMuted, fontVariant: figures },
    data: { fontSize: 14, lineHeight: 19, fontWeight: '500', color: colors.text, fontVariant: figures },
    small: { fontSize: 12, lineHeight: 16, color: colors.textMuted, fontVariant: figures },
    label: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.textMuted },
    link: { fontSize: 15, lineHeight: 21, fontWeight: '500', color: colors.accentText },
    mono: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 18, color: colors.text, fontVariant: figures },
  } satisfies Record<string, TextStyle>;
}

export type TypeScale = ReturnType<typeof typeScale>;
export type Theme = { scheme: Scheme; colors: Colors; type: TypeScale };

const THEMES: Record<Scheme, Theme> = {
  dark: { scheme: 'dark', colors: TOKENS.dark, type: typeScale(TOKENS.dark) },
  light: { scheme: 'light', colors: TOKENS.light, type: typeScale(TOKENS.light) },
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
