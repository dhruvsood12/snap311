import { useMemo, type Ref } from 'react';
import type { HostInstance, StyleProp, TextStyle } from 'react-native';
import { LocaleA11yView, type LocaleA11yViewHandle } from '../../modules/locale-a11y';
import { Text } from './Text';

function hostRef(ref: Ref<HostInstance> | undefined) {
  return (view: LocaleA11yViewHandle | null) => {
    const host = view?.getNativeRef() ?? null;
    if (typeof ref === 'function') {
      return ref(host);
    }
    if (ref) {
      ref.current = host;
    }
    return undefined;
  };
}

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
  const nativeRef = useMemo(() => hostRef(ref), [ref]);
  if (!lang || !LocaleA11yView) {
    return (
      <Text ref={ref} accessibilityRole={heading ? 'header' : undefined} accessibilityLanguage={lang} style={style}>
        {children}
      </Text>
    );
  }
  return (
    <LocaleA11yView ref={nativeRef} lang={lang} text={children} heading={heading} importantForAccessibility="yes">
      <Text importantForAccessibility="no-hide-descendants" style={style}>
        {children}
      </Text>
    </LocaleA11yView>
  );
}
