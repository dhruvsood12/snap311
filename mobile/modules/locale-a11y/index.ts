import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { ComponentType } from 'react';
import { Platform, type ViewProps } from 'react-native';

export type LocaleA11yViewProps = ViewProps & {
  lang: string;
  text: string;
  heading?: boolean;
  role?: 'radio' | 'button';
  checked?: boolean;
  disabled?: boolean;
  onActivate?: () => void;
};

export const LocaleA11yView: ComponentType<LocaleA11yViewProps> | null =
  Platform.OS === 'android' && requireOptionalNativeModule('LocaleA11y') ? requireNativeView('LocaleA11y') : null;
