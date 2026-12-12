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
import { hairline, radius, themed, useTheme } from '../theme';
import { Icon, IconName } from './Icon';
import { LocaleA11yView } from '../../modules/locale-a11y';
import { stackedButton, textScale } from '../textScale';
import { takeArrival } from '../arrival';

export const BRAND = { name: 'Fixline', suffix: 'SF' };

export const FOCUS_DELAY_MS = 250;

export function moveFocus(target: HostInstance | null | undefined) {
  if (target) {
    AccessibilityInfo.sendAccessibilityEvent(target, 'focus');
  }
}

export function Card({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const styles = useStyles();
  return <View style={[styles.card, style]}>{children}</View>;
}

export const Blueprint = Card;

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
  const { type } = useTheme();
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
  const styles = useStyles();
  const { colors } = useTheme();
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
          <Text style={styles.primaryText} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

export function DestructiveButton({
  label,
  onPress,
  disabled,
  height = 48,
  icon,
  accessibilityHint,
  accessibilityLabel,
  ref,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  height?: number;
  icon?: IconName;
  accessibilityHint?: string;
  accessibilityLabel?: string;
  ref?: Ref<HostInstance>;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  return (
    <Pressable
      onPress={onPress}
      ref={ref}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [
        styles.destructive,
        { minHeight: height, paddingVertical: 8 },
        pressed && styles.destructivePressed,
        disabled && styles.disabled,
      ]}
    >
      <View style={styles.buttonRow}>
        {icon ? <Icon name={icon} size={Math.round(16 * textScale(fontScale, CHROME_FONT_SCALE))} color={colors.onDanger} /> : null}
        <Text style={styles.destructiveText} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
          {label}
        </Text>
      </View>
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
  const styles = useStyles();
  const { colors } = useTheme();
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
        <View style={[styles.buttonRow, stackedButton(fontScale) ? styles.stackRow : styles.markRow]} importantForAccessibility={tagged ? 'no-hide-descendants' : 'auto'}>
          {mark ? (
            <Icon name={mark} size={Math.round(15 * textScale(fontScale, CHROME_FONT_SCALE))} color={selected ? colors.accentText : colors.text} />
          ) : stackedButton(fontScale) && selected !== undefined ? (
            <View style={{ width: Math.round(15 * textScale(fontScale, CHROME_FONT_SCALE)), height: Math.round(15 * textScale(fontScale, CHROME_FONT_SCALE)) }} />
          ) : null}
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
  const styles = useStyles();
  const { type } = useTheme();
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
      {({ pressed }) => <Text style={[type.link, pressed && styles.linkPressed, style]}>{label}</Text>}
    </Pressable>
  );
}

export function Dot({ color, size = 10 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
}

export function Square({ size = 10 }: { size?: number }) {
  const { colors } = useTheme();
  return <View style={{ width: size, height: size, borderRadius: Math.round(size / 4), backgroundColor: colors.accent }} />;
}

export function Chip({ label, selected, tone }: { label: string; selected?: boolean; tone?: string }) {
  const styles = useStyles();
  return (
    <View style={[styles.chip, selected && styles.chipSelected]}>
      {tone ? <Dot color={tone} size={8} /> : null}
      <Text style={[styles.chipText, selected && styles.chipTextSelected]} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
        {label}
      </Text>
    </View>
  );
}

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'accent' | 'danger' }) {
  const styles = useStyles();
  return (
    <View style={[styles.badge, tone === 'accent' && styles.badgeAccent, tone === 'danger' && styles.badgeDanger]}>
      <Text
        style={[styles.badgeText, tone === 'accent' && styles.badgeTextAccent, tone === 'danger' && styles.badgeTextDanger]}
        maxFontSizeMultiplier={CHROME_FONT_SCALE}
      >
        {label}
      </Text>
    </View>
  );
}

export function PropertyRow({
  label,
  value,
  detail,
  mark,
  last,
}: {
  label: string;
  value: string;
  detail?: string;
  mark?: ReactNode;
  last?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.property, last && styles.propertyLast]} accessible accessibilityLabel={[label, value, detail].filter(Boolean).join(': ')}>
      <Text style={styles.propertyLabel}>{label}</Text>
      <View style={styles.propertyValue}>
        <Text style={styles.propertyText}>
          {value}
          {detail ? <Text style={styles.propertyDetail}>{`  ${detail}`}</Text> : null}
        </Text>
        {mark ?? null}
      </View>
    </View>
  );
}

export function ListRow({
  title,
  subtitle,
  onPress,
  leading,
  accessibilityLabel,
  ref,
}: {
  title: string;
  subtitle?: string;
  onPress: () => void;
  leading?: ReactNode;
  accessibilityLabel?: string;
  ref?: Ref<HostInstance>;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, subtitle].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.listRow, pressed && styles.listRowPressed]}
    >
      {leading ?? null}
      <View style={styles.listRowText}>
        <Text style={styles.listRowTitle}>{title}</Text>
        {subtitle ? <Text style={styles.listRowSubtitle}>{subtitle}</Text> : null}
      </View>
      <Icon name="chevron" size={16} color={colors.textFaint} />
    </Pressable>
  );
}

export function BrandBar({ right }: { right?: string }) {
  const styles = useStyles();
  const { type } = useTheme();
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
  const styles = useStyles();
  const { colors } = useTheme();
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
  const styles = useStyles();
  const { type } = useTheme();
  return (
    <View style={styles.sectionHead}>
      <Text accessibilityRole="header" nativeID={nativeID} style={type.label}>{left}</Text>
      {typeof right === 'string' ? <Label>{right}</Label> : right ?? null}
    </View>
  );
}

const useStyles = themed(({ colors, type }) =>
  StyleSheet.create({
    card: {
      borderWidth: hairline,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
    },
    buttonRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
    markRow: { flexWrap: 'nowrap' },
    stackRow: { flexDirection: 'column', gap: 4 },
    primary: {
      alignSelf: 'stretch',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
      backgroundColor: colors.accent,
      borderWidth: 1,
      borderColor: colors.accentBorder,
    },
    primaryPressed: { backgroundColor: colors.accentPressed },
    primaryText: { flexShrink: 1, textAlign: 'center', fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.onAccent },
    destructive: {
      alignSelf: 'stretch',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
      backgroundColor: colors.dangerFill,
    },
    destructivePressed: { backgroundColor: colors.dangerPressed },
    destructiveText: { flexShrink: 1, textAlign: 'center', fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.onDanger },
    disabled: { opacity: 0.45 },
    textLink: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'flex-start' },
    linkPressed: { opacity: 0.6 },
    secondary: {
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      backgroundColor: 'transparent',
    },
    secondarySelected: { borderColor: colors.accentBorder, backgroundColor: colors.accentSoft },
    secondaryPressed: { backgroundColor: colors.pressed },
    secondaryText: {
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '500',
      color: colors.text,
      textAlign: 'center',
      flexShrink: 1,
    },
    secondaryTextSelected: { color: colors.text, fontWeight: '600' },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 28,
      paddingHorizontal: 10,
      borderRadius: radius.sm,
      borderWidth: hairline,
      borderColor: colors.border,
      backgroundColor: colors.raised,
    },
    chipSelected: { borderColor: colors.accentBorder, backgroundColor: colors.accentSoft },
    chipText: { ...type.small, color: colors.text, fontWeight: '500' },
    chipTextSelected: { fontWeight: '600' },
    badge: {
      alignSelf: 'flex-start',
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: radius.sm,
      backgroundColor: colors.raised,
    },
    badgeAccent: { backgroundColor: colors.accentSoft },
    badgeDanger: { backgroundColor: colors.dangerSoft },
    badgeText: { ...type.small, fontWeight: '600', color: colors.textMuted },
    badgeTextAccent: { color: colors.accentText },
    badgeTextDanger: { color: colors.danger },
    property: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-start',
      columnGap: 12,
      rowGap: 2,
      paddingVertical: 10,
      borderBottomWidth: hairline,
      borderBottomColor: colors.border,
    },
    propertyLast: { borderBottomWidth: 0 },
    propertyLabel: { ...type.note, width: 108 },
    propertyValue: { flex: 1, minWidth: 140, flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    propertyText: { ...type.data, flex: 1 },
    propertyDetail: { ...type.note },
    listRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 48,
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderBottomWidth: hairline,
      borderBottomColor: colors.border,
    },
    listRowPressed: { backgroundColor: colors.pressed },
    listRowText: { flex: 1, gap: 2 },
    listRowTitle: { ...type.body, fontWeight: '500' },
    listRowSubtitle: { ...type.note },
    brandBar: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingHorizontal: 16,
    },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    brandName: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text },
    brandSuffix: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.textMuted },
    barRight: { flexShrink: 1, textAlign: 'right' },
    titleBar: {
      minHeight: 44,
      flexDirection: 'row',
      columnGap: 12,
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
    },
    titleBarBack: { paddingLeft: 8 },
    titleLeft: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 1 },
    titleLeftBack: { minHeight: 48, minWidth: 48 },
    title: { flexShrink: 1, fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text },
    titleRight: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.textMuted, fontVariant: ['tabular-nums'] },
    sectionHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 12, paddingBottom: 6 },
  }),
);
