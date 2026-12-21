import { STACK_SCALE, textScale } from './textScale';

export const SHOW_KEY = 'Show key';
export const HIDE_KEY = 'Hide key';

let chosen: boolean | null = null;

export function keyStacked(fontScale: number) {
  return textScale(fontScale) >= STACK_SCALE;
}

export function keyShown(fontScale: number) {
  return chosen ?? !keyStacked(fontScale);
}

export function chooseKey(shown: boolean) {
  chosen = shown;
}
