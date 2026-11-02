import { TextStyle } from 'react-native';

export const palette = {
  asphalt: '#161513',
  tar: '#1E1C19',
  slab: '#282521',
  seam: '#3A3631',
  rule: '#2A2723',
  frame: '#2E2B27',
  ground: '#1A1916',
  chalk: '#ECE7DE',
  concrete: '#A9A297',
  gravel: '#8D867B',
  lane: '#F2C230',
  lane600: '#D9AC22',
  lane700: '#BF961A',
  fault: '#E2725B',
  scrim: 'rgba(22,21,19,0.88)',
  corner: 'rgba(236,231,222,0.55)',
  pressed: 'rgba(236,231,222,0.14)',
};

export const agencyColors = {
  PW: '#7FA6CC',
  MTA: '#D5849A',
  PUC: '#A795D4',
  OTHER: '#62B5A3',
};

export const colors = {
  accent: palette.lane,
  accentSoft: palette.tar,
  text: palette.chalk,
  muted: palette.concrete,
  faint: palette.gravel,
  border: palette.seam,
  rule: palette.rule,
  surface: palette.tar,
  fill: palette.slab,
  background: palette.asphalt,
  onAccent: palette.asphalt,
  warning: palette.lane,
  warningSoft: palette.tar,
  danger: palette.fault,
  dangerSoft: palette.tar,
  authorityPW: agencyColors.PW,
  authorityMTA: agencyColors.MTA,
  authorityPUC: agencyColors.PUC,
  authorityOther: agencyColors.OTHER,
};

export const fonts = {
  heading: 'BarlowCondensed_600SemiBold',
  body: 'Barlow_400Regular',
  bodyMedium: 'Barlow_500Medium',
};

export const figures: TextStyle['fontVariant'] = ['tabular-nums', 'lining-nums'];

export const type = {
  display: { fontFamily: fonts.heading, fontSize: 35, lineHeight: 36, letterSpacing: -0.35, color: colors.text },
  count: { fontFamily: fonts.heading, fontSize: 44, lineHeight: 44, color: colors.accent, fontVariant: figures },
  title: { fontFamily: fonts.heading, fontSize: 29, lineHeight: 31, color: colors.text },
  heading: { fontFamily: fonts.heading, fontSize: 24, lineHeight: 28, color: colors.text },
  category: { fontFamily: fonts.heading, fontSize: 20, lineHeight: 22, color: colors.text },
  body: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.text, fontVariant: figures },
  bodyMuted: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.muted, fontVariant: figures },
  note: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.muted, fontVariant: figures },
  data: { fontFamily: fonts.bodyMedium, fontSize: 13, lineHeight: 17, color: colors.text, fontVariant: figures },
  small: { fontFamily: fonts.body, fontSize: 12, lineHeight: 16, color: colors.muted, fontVariant: figures },
  label: {
    fontFamily: fonts.heading,
    fontSize: 11,
    lineHeight: 13,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.faint,
  },
  link: { fontFamily: fonts.bodyMedium, fontSize: 14, lineHeight: 20, color: colors.accent },
} satisfies Record<string, TextStyle>;
