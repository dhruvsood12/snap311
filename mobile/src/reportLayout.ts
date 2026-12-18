export const COMPACT_STEP_SCALE = 1.3;
export const FONT_SCALE_CAP = 2;
export const STEP_LABEL = 'Step 1 of 2';

export function compactHeader(fontScale: number) {
  return fontScale >= COMPACT_STEP_SCALE;
}

export function lineBox(lineHeight: number, fontScale: number, cap = FONT_SCALE_CAP) {
  return Math.round(lineHeight * Math.min(Math.max(fontScale, 1), cap));
}

export function estimatedWidth(text: string, fontSize: number, fontScale: number, cap = FONT_SCALE_CAP, em = 0.55) {
  return Math.ceil(text.length * fontSize * Math.min(Math.max(fontScale, 1), cap) * em);
}

export function inlineHeaderFits(screenWidth: number, fontScale: number, margin = 16, gap = 8) {
  const brand = estimatedWidth('Fixline', 22, fontScale) + estimatedWidth('SF', 22, fontScale) + 10 + 2 * gap;
  const step = estimatedWidth(STEP_LABEL, 13, fontScale, FONT_SCALE_CAP, 0.5);
  return brand + step + gap <= screenWidth - 2 * margin;
}
