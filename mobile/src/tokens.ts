export type Scheme = 'light' | 'dark';

const base = {
  dark: {
    bg: '#0B0B0D',
    surface: '#151518',
    raised: '#1D1D21',
    pressed: '#27272C',
    border: '#2C2C31',
    borderStrong: '#6B6B74',
    text: '#EDEDEF',
    textMuted: '#A1A1AA',
    textFaint: '#93939C',
    accent: '#F2C230',
    accentPressed: '#D9AC22',
    accentBorder: '#F2C230',
    accentText: '#F2C230',
    accentSoft: '#2A2410',
    onAccent: '#0B0B0D',
    danger: '#F87171',
    dangerFill: '#DC2626',
    dangerPressed: '#B91C1C',
    dangerSoft: '#2A1414',
    onDanger: '#FFFFFF',
    authorityPW: '#7FA6CC',
    authorityMTA: '#D5849A',
    authorityPUC: '#A795D4',
    authorityOther: '#62B5A3',
    onAuthority: '#0B0B0D',
    scrim: 'rgba(11,11,13,0.88)',
  },
  light: {
    bg: '#FFFFFF',
    surface: '#FAFAFA',
    raised: '#F4F4F5',
    pressed: '#E9E9EC',
    border: '#E4E4E7',
    borderStrong: '#85858D',
    text: '#18181B',
    textMuted: '#52525B',
    textFaint: '#63636C',
    accent: '#F2C230',
    accentPressed: '#E0B020',
    accentBorder: '#A67C00',
    accentText: '#7F5D00',
    accentSoft: '#FDF4D6',
    onAccent: '#18181B',
    danger: '#B91C1C',
    dangerFill: '#DC2626',
    dangerPressed: '#B91C1C',
    dangerSoft: '#FDECEC',
    onDanger: '#FFFFFF',
    authorityPW: '#3E73A8',
    authorityMTA: '#B4466E',
    authorityPUC: '#7458C2',
    authorityOther: '#187A64',
    onAuthority: '#FFFFFF',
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

export const CONTRAST_TEXT = ['text', 'textMuted', 'textFaint', 'accentText', 'danger'] as const;
export const CONTRAST_GROUNDS = ['bg', 'surface', 'raised', 'pressed', 'accentSoft', 'dangerSoft'] as const;
export const CONTRAST_ON = [
  ['onAccent', 'accent'],
  ['onAccent', 'accentPressed'],
  ['onDanger', 'dangerFill'],
  ['onDanger', 'dangerPressed'],
  ['onAuthority', 'authorityPW'],
  ['onAuthority', 'authorityMTA'],
  ['onAuthority', 'authorityPUC'],
  ['onAuthority', 'authorityOther'],
] as const;
export const CONTRAST_UI = ['borderStrong', 'accentBorder', 'dangerFill', 'authorityPW', 'authorityMTA', 'authorityPUC', 'authorityOther'] as const;
export const CONTRAST_UI_GROUNDS = ['bg', 'surface', 'raised'] as const;
