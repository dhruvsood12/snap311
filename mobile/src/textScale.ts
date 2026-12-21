export const MAX_TEXT_SCALE = 2;
export const STACK_SCALE = 1.3;
export const PIN_BOX = 48;
const BADGE_DIGIT = 0.68 * 12;
const BADGE_CLEAR = 5.5;
const PIXEL_ROOM = 1;

function hundredths(value: number) {
  return Math.round(value * 100) / 100;
}

function rounded(fontScale: number) {
  return Math.round(fontScale * 100) / 100;
}

export function textScale(fontScale: number, cap = MAX_TEXT_SCALE) {
  return Math.min(cap, Math.max(1, rounded(fontScale)));
}

const DASH = 10;

export function firstLineTop(lineHeight: number, fontScale: number, mark = 1) {
  return (lineHeight * Math.min(fontScale, MAX_TEXT_SCALE) - mark) / 2;
}

export function dashMark(lineHeight: number, fontScale: number, edge: number) {
  const scale = textScale(fontScale);
  const width = Math.round(DASH * scale);
  const height = Math.max(1, Math.round(scale));
  return { width, height, marginTop: firstLineTop(lineHeight, fontScale, height), marginRight: edge - width };
}

export function stackedButton(fontScale: number) {
  return rounded(fontScale) >= STACK_SCALE;
}

export function labelWidth(fontScale: number, width: number): number | '100%' {
  const scale = rounded(fontScale);
  return scale >= STACK_SCALE ? '100%' : Math.round(width * Math.max(1, scale));
}

export function pinGeometry(count: number, fontScale: number, growBox = true) {
  const scale = textScale(fontScale);
  const counted = count > 1;
  const dot = Math.round((counted ? 24 : 18) * scale);
  const clear = hundredths(BADGE_CLEAR * scale);
  const minWidth = Math.round(20 * scale);
  const paddingHorizontal = Math.round(4 * scale);
  const width = Math.max(minWidth, String(count).length * BADGE_DIGIT * scale + 2 * paddingHorizontal + 3 + PIXEL_ROOM);
  const box = growBox && counted ? Math.max(Math.round(PIN_BOX * scale), Math.ceil(2 * (clear + width))) : PIN_BOX;
  return {
    box,
    dot,
    ring: dot + 8,
    badge: {
      left: hundredths(box / 2 + clear),
      bottom: box / 2 - 0.5,
      minWidth,
      minHeight: Math.round(20 * scale),
      paddingHorizontal,
    },
  };
}

const AREA_CELL = 56;
const AREA_DIGIT = 0.68 * 15;
const AREA_INK_HEIGHT = 0.741 * 15;
const AREA_INK_RISE = 0.089 * 15;

export function areaGeometry(reports: number, fontScale: number, growBox = true, partial = false) {
  const scale = textScale(fontScale);
  const base = Math.round(26 + Math.min(18, reports * 0.45));
  const shown = String(reports).length + (partial ? 1 : 0);
  const ink = Math.hypot(shown * AREA_DIGIT * scale, AREA_INK_HEIGHT * scale);
  const size = Math.max(base, Math.ceil(ink + 3 + 2));
  return { size, box: growBox ? Math.max(PIN_BOX, size) : PIN_BOX, inkDrop: hundredths(AREA_INK_RISE * scale) };
}

export function areaCell(fontScale: number, growBox = true, most = 1) {
  const cell = Math.round(AREA_CELL * (growBox ? textScale(fontScale) : 1));
  return growBox ? Math.max(cell, pinGeometry(most, fontScale, true).box) : cell;
}
