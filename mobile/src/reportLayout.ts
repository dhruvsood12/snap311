export const COMPACT_STEP_SCALE = 1.3;
export const FONT_SCALE_CAP = 2;
export const TARGET = 48;
export const ICON = 18;
export const SMALLEST_SCALE = 0.5;

export function compactHeader(fontScale: number) {
  return fontScale >= COMPACT_STEP_SCALE;
}

export function rowMetrics(lineHeight: number, fontScale: number) {
  const scale = Math.min(Math.max(fontScale, SMALLEST_SCALE), FONT_SCALE_CAP);
  const slot = Math.max(ICON, Math.round(lineHeight * scale));
  const pad = Math.max(0, (TARGET - slot) / 2);
  const textInset = Math.max(0, slot - lineHeight * scale) / 2;
  return {
    slot,
    pad,
    textInset,
    iconCentre: pad + slot / 2,
    textCentre: pad + slot / 2,
    linkCentre: TARGET / 2,
    rowHeight: Math.max(pad + slot, TARGET),
  };
}

export function estimatedWidth(text: string, fontSize: number, fontScale: number, cap = FONT_SCALE_CAP, em = 0.55) {
  return Math.ceil(text.length * fontSize * Math.min(Math.max(fontScale, 1), cap) * em);
}

export function inlineHeaderFits(screenWidth: number, fontScale: number, margin = 16, gap = 8) {
  const brand = estimatedWidth('Fixline', 22, fontScale) + estimatedWidth('SF', 22, fontScale) + 10 + 2 * gap;
  const step = estimatedWidth('Step 1 of 2', 13, fontScale, FONT_SCALE_CAP, 0.5);
  return brand + step + gap <= screenWidth - 2 * margin;
}
