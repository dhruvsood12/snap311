export type Scheme = 'light' | 'dark';

const base = {
  dark: {
    bg: '#000000',
    grouped: '#000000',
    surface: '#1C1C1E',
    raised: '#2C2C2E',
    pressed: '#343437',
    glass: '#1E1E20',
    border: '#38383A',
    borderStrong: '#8E8E93',
    text: '#FFFFFF',
    textMuted: '#AEAEB2',
    textFaint: '#A8A8AD',
    accent: '#FFFFFF',
    accentPressed: '#E5E5EA',
    accentBorder: '#FF6B9D',
    accentText: '#FF6B9D',
    accentSoft: '#3A1626',
    onAccent: '#000000',
    tint: '#FF6B9D',
    onTint: '#000000',
    danger: '#FF7369',
    dangerFill: '#FF453A',
    dangerPressed: '#E5483F',
    dangerSoft: '#3A1512',
    onDanger: '#000000',
    groupStreets: '#FF9F0A',
    groupTraffic: '#BF5AF2',
    groupWater: '#40C8E0',
    groupCleanliness: '#30D158',
    groupOther: '#8E8E93',
    onGroup: '#000000',
    authorityPW: '#7FA6CC',
    authorityMTA: '#D5849A',
    authorityPUC: '#A795D4',
    authorityOther: '#62B5A3',
    scrim: 'rgba(0,0,0,0.88)',
  },
  light: {
    bg: '#FFFFFF',
    grouped: '#F2F2F7',
    surface: '#FFFFFF',
    raised: '#F2F2F7',
    pressed: '#E9E9EE',
    glass: '#FFFFFF',
    border: '#C6C6C8',
    borderStrong: '#848489',
    text: '#000000',
    textMuted: '#636366',
    textFaint: '#68686C',
    accent: '#000000',
    accentPressed: '#2C2C2E',
    accentBorder: '#C81E5B',
    accentText: '#C81E5B',
    accentSoft: '#FCEEF3',
    onAccent: '#FFFFFF',
    tint: '#C81E5B',
    onTint: '#FFFFFF',
    danger: '#C5221F',
    dangerFill: '#D70015',
    dangerPressed: '#B00012',
    dangerSoft: '#FDECEC',
    onDanger: '#FFFFFF',
    groupStreets: '#BA5400',
    groupTraffic: '#9D4FC5',
    groupWater: '#007AA7',
    groupCleanliness: '#1A833A',
    groupOther: '#717176',
    onGroup: '#FFFFFF',
    authorityPW: '#3E73A8',
    authorityMTA: '#B4466E',
    authorityPUC: '#7458C2',
    authorityOther: '#187A64',
    scrim: 'rgba(255,255,255,0.92)',
  },
} as const;

function withRoles<T extends (typeof base)[Scheme]>(tokens: T) {
  return {
    ...tokens,
    background: tokens.bg,
    fill: tokens.raised,
    muted: tokens.textMuted,
    faint: tokens.textFaint,
    rule: tokens.border,
    warning: tokens.accentText,
    warningSoft: tokens.accentSoft,
  };
}

export const TOKENS = { dark: withRoles(base.dark), light: withRoles(base.light) };

export type Colors = (typeof TOKENS)[Scheme];

export const GROUP_TONES = ['groupStreets', 'groupTraffic', 'groupWater', 'groupCleanliness', 'groupOther'] as const;

export const CONTRAST_TEXT = ['text', 'textMuted', 'textFaint', 'accentText', 'danger'] as const;
export const CONTRAST_GROUNDS = ['bg', 'grouped', 'surface', 'raised', 'pressed', 'glass', 'accentSoft', 'dangerSoft'] as const;
export const CONTRAST_ON = [
  ['onAccent', 'accent'],
  ['onAccent', 'accentPressed'],
  ['onTint', 'tint'],
  ['onDanger', 'dangerFill'],
  ['onDanger', 'dangerPressed'],
  ['onGroup', 'groupStreets'],
  ['onGroup', 'groupTraffic'],
  ['onGroup', 'groupWater'],
  ['onGroup', 'groupCleanliness'],
  ['onGroup', 'groupOther'],
] as const;
export const CONTRAST_UI = [
  'borderStrong',
  'accentBorder',
  'accent',
  'tint',
  'dangerFill',
  ...GROUP_TONES,
  'authorityPW',
  'authorityMTA',
  'authorityPUC',
  'authorityOther',
] as const;
export const CONTRAST_UI_GROUNDS = ['bg', 'grouped', 'surface', 'raised', 'pressed', 'glass'] as const;
