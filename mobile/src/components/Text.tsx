import type { ComponentProps } from 'react';
import { Text as NativeText, TextInput as NativeTextInput } from 'react-native';
import { useTheme } from '../theme';

export const CHROME_FONT_SCALE = 2;

const DEFAULT_MAX_FONT_SCALE = 2;

export function Text({ maxFontSizeMultiplier = DEFAULT_MAX_FONT_SCALE, ref, style, ...rest }: ComponentProps<typeof NativeText>) {
  const { colors } = useTheme();
  return <NativeText ref={ref} maxFontSizeMultiplier={maxFontSizeMultiplier} style={[{ color: colors.text }, style]} {...rest} />;
}

export function TextInput({
  maxFontSizeMultiplier = DEFAULT_MAX_FONT_SCALE,
  ref,
  style,
  ...rest
}: ComponentProps<typeof NativeTextInput>) {
  const { colors, scheme } = useTheme();
  return (
    <NativeTextInput
      ref={ref}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      keyboardAppearance={scheme}
      placeholderTextColor={colors.textFaint}
      style={[{ color: colors.text }, style]}
      {...rest}
    />
  );
}
