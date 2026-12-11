import { router, useFocusEffect } from 'expo-router';
import { ReactNode, Ref, useCallback, useRef } from 'react';
import {
  AccessibilityInfo,
  AccessibilityState,
  BackHandler,
  ActivityIndicator,
  type HostInstance,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  TextStyle,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { CHROME_FONT_SCALE, Text } from './Text';
import { colors, fonts, palette, type } from '../theme';
import { Icon, IconName } from './Icon';
import { LocaleA11yView } from '../../modules/locale-a11y';
import { textScale } from '../textScale';
import { takeArrival } from '../arrival';

export const BRAND = { name: 'Fixline', suffix: 'SF' };

export const FOCUS_DELAY_MS = 250;

export function moveFocus(target: HostInstance | null | undefined) {
  if (target) {
    AccessibilityInfo.sendAccessibilityEvent(target, 'focus');
  }
}

function Corner({ at }: { at: 'tl' | 'tr' | 'bl' | 'br' }) {
  return (
    <View pointerEvents="none" style={[styles.corner, styles[at]]}>
      <View style={styles.cornerUp} />
      <View style={styles.cornerAcross} />
    </View>
  );
}

export function Corners() {
  return (
    <>
      <Corner at="tl" />
      <Corner at="tr" />
      <Corner at="bl" />
      <Corner at="br" />
    </>
  );
}

export function Blueprint({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <View style={[styles.blueprint, style]}>
      {children}
      <Corners />
    </View>
  );
}

export function Label({
  children,
  color,
  style,
  nativeID,
}: {
  children: ReactNode;
  color?: string;
  style?: StyleProp<TextStyle>;
  nativeID?: string;
}) {
  return <Text nativeID={nativeID} style={[type.label, color ? { color } : null, style]}>{children}</Text>;
}

export function PrimaryButton({
  label,
  onPress,
  disabled,
  loading,
  height = 48,
  icon,
  accessibilityHint,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  height?: number;
  icon?: IconName;
  accessibilityHint?: string;
  accessibilityLabel?: string;
}) {
  const size = height >= 52 ? 17 : 16;
  const { fontScale } = useWindowDimensions();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [
        styles.primary,
        { minHeight: height, paddingVertical: 8 },
        pressed && styles.primaryPressed,
        disabled && styles.disabled,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={colors.onAccent} />
      ) : (
        <View style={styles.buttonRow}>
          {icon ? <Icon name={icon} size={Math.round(16 * textScale(fontScale, CHROME_FONT_SCALE))} color={colors.onAccent} /> : null}
          <Text style={[styles.primaryText, { fontSize: size, letterSpacing: size * 0.08 }]} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
            {label}
          </Text>
        </View>
      )}
      <Corners />
    </Pressable>
  );
}

export function SecondaryButton({
  label,
  onPress,
  disabled,
  selected,
  loading,
  busy,
  height = 48,
  icon,
  style,
  accessibilityLabel,
  accessibilityRole,
  accessibilityLanguage,
  hitSlop,
  ref,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
  loading?: boolean;
  busy?: boolean;
  height?: number;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityRole?: 'button' | 'radio' | 'link';
  accessibilityLanguage?: string;
  hitSlop?: number;
  ref?: Ref<HostInstance>;
}) {
  const mark = selected ? 'check' : icon;
  const tagged = !!accessibilityLanguage && !!LocaleA11yView;
  const { fontScale } = useWindowDimensions();
  return (
    <Pressable
      onPress={onPress}
      ref={ref}
      disabled={disabled || loading}
      hitSlop={hitSlop}
      accessible={!tagged}
      focusable={!tagged}
      importantForAccessibility={tagged ? 'no' : 'auto'}
      accessibilityLanguage={accessibilityLanguage}
      accessibilityRole={accessibilityRole ?? 'button'}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={
        accessibilityRole === 'radio'
          ? { disabled: !!(disabled || loading), checked: !!selected, busy: busy ?? !!loading }
          : { disabled: !!(disabled || loading), selected: !!selected, busy: busy ?? !!loading }
      }
      style={({ pressed }) => [
        styles.secondary,
        { minHeight: height, paddingVertical: 8 },
        selected && styles.secondarySelected,
        pressed && styles.secondaryPressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={colors.text} />
      ) : (
        <View style={styles.buttonRow} importantForAccessibility={tagged ? 'no-hide-descendants' : 'auto'}>
          {mark ? <Icon name={mark} size={Math.round(15 * textScale(fontScale, CHROME_FONT_SCALE))} color={selected ? colors.accent : colors.text} /> : null}
          <Text
            style={[styles.secondaryText, selected && styles.secondaryTextSelected]}
            maxFontSizeMultiplier={CHROME_FONT_SCALE}
          >
            {label}
          </Text>
        </View>
      )}
      {accessibilityLanguage && LocaleA11yView ? (
        <LocaleA11yView
          style={StyleSheet.absoluteFill}
          lang={accessibilityLanguage}
          text={accessibilityLabel ?? label}
          role={accessibilityRole === 'radio' ? 'radio' : 'button'}
          checked={!!selected}
          disabled={!!(disabled || loading)}
          onActivate={onPress}
          importantForAccessibility="yes"
        />
      ) : null}
    </Pressable>
  );
}

export function toggleAction(expanded: boolean | undefined, platform: string) {
  if (platform !== 'android' || expanded === undefined) {
    return null;
  }
  return expanded ? 'collapse' : 'expand';
}

export function TextLink({
  label,
  onPress,
  style,
  accessibilityLabel,
  accessibilityRole = 'button',
  accessibilityState,
  linkRef,
}: {
  label: string;
  onPress: () => void;
  style?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
  accessibilityRole?: 'link' | 'button';
  accessibilityState?: AccessibilityState;
  linkRef?: Ref<HostInstance>;
}) {
  const toggle = toggleAction(accessibilityState?.expanded, Platform.OS);
  return (
    <Pressable
      ref={linkRef}
      onPress={onPress}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
      accessibilityActions={toggle ? [{ name: toggle }] : undefined}
      onAccessibilityAction={
        toggle
          ? (event) => {
              if (event.nativeEvent.actionName === toggle) {
                onPress();
              }
            }
          : undefined
      }
      style={styles.textLink}
    >
      {({ pressed }) => <Text style={[type.link, pressed && { color: palette.lane600 }, style]}>{label}</Text>}
    </Pressable>
  );
}

export function Dot({ color, size = 10 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
}

export function Square({ size = 10 }: { size?: number }) {
  return <View style={{ width: size, height: size, backgroundColor: colors.accent }} />;
}

export function BrandBar({ right }: { right?: string }) {
  const brand = useRef<HostInstance>(null);
  useFocusEffect(
    useCallback(() => {
      if (!takeArrival('report')) {
        return;
      }
      const timer = setTimeout(() => moveFocus(brand.current), FOCUS_DELAY_MS);
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        router.navigate('/map');
        return true;
      });
      return () => {
        clearTimeout(timer);
        back.remove();
      };
    }, []),
  );
  return (
    <View style={styles.brandBar}>
      <View ref={brand} style={styles.brand} accessible accessibilityRole="header" accessibilityLabel={`${BRAND.name} ${BRAND.suffix}`}>
        <Square />
        <Text style={styles.brandName} maxFontSizeMultiplier={CHROME_FONT_SCALE}>{BRAND.name}</Text>
        <Text style={styles.brandSuffix} maxFontSizeMultiplier={CHROME_FONT_SCALE}>{BRAND.suffix}</Text>
      </View>
      {right ? (
        <Text style={[type.label, styles.barRight]} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
          {right}
        </Text>
      ) : null}
    </View>
  );
}

export function TitleBar({
  title,
  right,
  rightColor,
  onBack,
}: {
  title: string;
  right?: string;
  rightColor?: string;
  onBack?: () => void;
}) {
  return (
    <View style={[styles.titleBar, onBack ? styles.titleBarBack : null]}>
      <Pressable
        onPress={onBack}
        disabled={!onBack}
        hitSlop={12}
        accessibilityRole={onBack ? 'button' : 'header'}
        accessibilityLabel={onBack ? `Back. ${title}` : title}
        style={[styles.titleLeft, onBack ? styles.titleLeftBack : null]}
      >
        {onBack ? <Icon name="back" size={22} color={colors.text} /> : null}
        <Text style={styles.title} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
          {title}
        </Text>
      </Pressable>
      {right ? (
        <Text style={[styles.titleRight, rightColor ? { color: rightColor, fontSize: 13 } : null]} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
          {right}
        </Text>
      ) : null}
    </View>
  );
}

export function SectionHead({ left, right, nativeID }: { left: string; right?: ReactNode; nativeID?: string }) {
  return (
    <View style={styles.sectionHead}>
      <Text accessibilityRole="header" nativeID={nativeID} style={type.label}>{left}</Text>
      {typeof right === 'string' ? <Label>{right}</Label> : right ?? null}
    </View>
  );
}

const styles = StyleSheet.create({
  blueprint: { position: 'relative', borderWidth: 1, borderColor: colors.border },
  corner: { position: 'absolute', width: 11, height: 11 },
  tl: { top: -6, left: -6 },
  tr: { top: -6, right: -6 },
  bl: { bottom: -6, left: -6 },
  br: { bottom: -6, right: -6 },
  cornerUp: { position: 'absolute', left: 5, top: 0, width: 1, height: 11, backgroundColor: palette.corner },
  cornerAcross: { position: 'absolute', top: 5, left: 0, height: 1, width: 11, backgroundColor: palette.corner },
  buttonRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 8 },
  primary: {
    position: 'relative',
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  primaryPressed: { backgroundColor: palette.lane700, borderColor: palette.lane700 },
  primaryText: { flexShrink: 1, textAlign: 'center', fontFamily: fonts.heading, textTransform: 'uppercase', color: colors.onAccent },
  disabled: { opacity: 0.45 },
  textLink: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'flex-start' },
  secondary: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.faint,
    backgroundColor: 'transparent',
  },
  secondarySelected: { borderColor: colors.accent, backgroundColor: colors.surface },
  secondaryPressed: { backgroundColor: palette.pressed },
  secondaryText: {
    fontFamily: fonts.heading,
    fontSize: 13,
    lineHeight: 15,
    letterSpacing: 0.78,
    textTransform: 'uppercase',
    color: colors.text,
    textAlign: 'center',
    flexShrink: 1,
  },
  secondaryTextSelected: { color: colors.accent },
  brandBar: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 16,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandName: {
    fontFamily: fonts.heading,
    fontSize: 17,
    letterSpacing: 1.02,
    textTransform: 'uppercase',
    color: colors.text,
  },
  brandSuffix: { fontFamily: fonts.heading, fontSize: 17, color: colors.faint },
  barRight: { color: colors.muted, flexShrink: 1, textAlign: 'right' },
  titleBar: {
    minHeight: 40,
    flexDirection: 'row',
    columnGap: 12,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  titleBarBack: { paddingLeft: 8 },
  titleLeft: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 1 },
  titleLeftBack: { minHeight: 48, minWidth: 48 },
  title: {
    flexShrink: 1,
    fontFamily: fonts.heading,
    fontSize: 15,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.text,
  },
  titleRight: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] },
  sectionHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 12, paddingBottom: 6 },
});
