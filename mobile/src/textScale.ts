export const MAX_TEXT_SCALE = 2;
export const STACK_SCALE = 1.3;
export const PIN_BOX = 48;
const BADGE_DIGIT = 0.475 * 12;

function rounded(fontScale: number) {
  return Math.round(fontScale * 100) / 100;
}

export function textScale(fontScale: number, cap = MAX_TEXT_SCALE) {
  return Math.min(cap, Math.max(1, rounded(fontScale)));
}

export function labelWidth(fontScale: number, width: number): number | '100%' {
  const scale = rounded(fontScale);
  return scale >= STACK_SCALE ? '100%' : Math.round(width * Math.max(1, scale));
}

export function pinGeometry(count: number, fontScale: number, growBox = true) {
  const scale = count > 1 ? textScale(fontScale) : 1;
  const wider = Math.max(0, String(count).length - 2);
  const box = growBox ? Math.round(PIN_BOX * scale) + 2 * Math.ceil(wider * BADGE_DIGIT * scale) : PIN_BOX;
  return {
    box,
    badge: {
      left: box / 2 + 0.5,
      bottom: box / 2 - 0.5,
      minWidth: Math.round(20 * scale),
      minHeight: Math.round(20 * scale),
      paddingHorizontal: Math.round(4 * scale),
    },
  };
}
