import type { ComponentProps } from 'react';
import { Text as NativeText, TextInput as NativeTextInput } from 'react-native';

export const CHROME_FONT_SCALE = 1.5;

const DEFAULT_MAX_FONT_SCALE = 2;

export function Text({ maxFontSizeMultiplier = DEFAULT_MAX_FONT_SCALE, ref, ...rest }: ComponentProps<typeof NativeText>) {
  return <NativeText ref={ref} maxFontSizeMultiplier={maxFontSizeMultiplier} {...rest} />;
}

export function TextInput({
  maxFontSizeMultiplier = DEFAULT_MAX_FONT_SCALE,
  ref,
  ...rest
}: ComponentProps<typeof NativeTextInput>) {
  return <NativeTextInput ref={ref} maxFontSizeMultiplier={maxFontSizeMultiplier} {...rest} />;
}
