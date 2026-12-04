export function revealOffset(top: number, contentHeight: number, viewportHeight: number) {
  return Math.max(0, Math.min(top, contentHeight - viewportHeight));
}
