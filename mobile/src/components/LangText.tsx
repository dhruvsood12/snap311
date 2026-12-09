import type { Ref } from 'react';
import type { HostInstance, StyleProp, TextStyle } from 'react-native';
import { LocaleA11yView } from '../../modules/locale-a11y';
import { Text } from './Text';

export function LangText({
  ref,
  lang,
  heading,
  style,
  children,
}: {
  ref?: Ref<HostInstance>;
  lang?: string;
  heading?: boolean;
  style?: StyleProp<TextStyle>;
  children: string;
}) {
  if (!lang || !LocaleA11yView) {
    return (
      <Text ref={ref} accessibilityRole={heading ? 'header' : undefined} accessibilityLanguage={lang} style={style}>
        {children}
      </Text>
    );
  }
  return (
    <LocaleA11yView ref={ref} lang={lang} text={children} heading={heading} importantForAccessibility="yes">
      <Text importantForAccessibility="no-hide-descendants" style={style}>
        {children}
      </Text>
    </LocaleA11yView>
  );
}
