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
import { type Colors, control, hairline, radius, space, themed, useTheme } from '../theme';
import { Icon, IconName } from './Icon';
import { LocaleA11yView } from '../../modules/locale-a11y';
import { stackedButton, textScale } from '../textScale';
import { takeArrival } from '../arrival';
import { inScreenOrder } from '../a11yText';

export const BRAND = { name: 'Fixline', suffix: 'SF' };

export const FOCUS_DELAY_MS = 250;

export const LEADING_ICON = 40;
const LEADING_GAP = 12;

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

export function Glass({ style, children }: { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={[styles.glass, style]}>
      <View style={styles.glassFill} />
      {children}
    </View>
  );
}

export function GroupedList({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={[styles.card, styles.groupedEdge, style]}>
      <View style={styles.groupedClip}>{children}</View>
    </View>
  );
}

export function StatRow({
  label,
  detail,
  value,
  first,
}: {
  label: string;
  detail?: string;
  value: string;
  first?: boolean;
}) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const stacked = stackedButton(fontScale);
  return (
    <View style={[styles.stat, stacked && styles.statStacked]} accessible accessibilityLabel={inScreenOrder(label, detail, value)}>
      {first ? null : <View style={styles.statRule} />}
      <View style={stacked ? styles.statTextStacked : styles.statText}>
        <Text style={styles.statLabel}>{label}</Text>
        {detail ? <Text style={styles.statDetail}>{detail}</Text> : null}
      </View>
      <Text style={styles.statValue}>{value}</Text>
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
  const { type } = useTheme();
  return <Text nativeID={nativeID} style={[type.label, color ? { color } : null, style]}>{children}</Text>;
}

export function PrimaryButton({
  label,
  onPress,
  disabled,
  loading,
  height = control.primary,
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
  height = control.primary,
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
  tinted,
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
  tinted?: boolean;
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
  const theme = useTheme();
  const colors = tinted ? tintedInk(theme.colors) : theme.colors;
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
        tinted && styles.secondaryTinted,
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
            style={[styles.secondaryText, tinted && styles.secondaryTextTinted, selected && styles.secondaryTextSelected]}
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

function tintedInk(colors: Colors) {
  return { ...colors, text: colors.accentText };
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
  return <View style={{ width: size, height: size, borderRadius: Math.round(size / 3), backgroundColor: colors.tint }} />;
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
  last,
  accessibilityLabel,
  ref,
}: {
  title: string;
  subtitle?: string;
  onPress: () => void;
  leading?: ReactNode;
  last?: boolean;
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
      <Icon name="chevron" size={16} color={colors.textFaint} strokeWidth={2.2} />
      {last ? null : <View style={[styles.listRowRule, leading ? styles.listRowRuleAfterIcon : null]} />}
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
  const { fontScale } = useWindowDimensions();
  const stacked = !!right && stackedButton(fontScale);
  return (
    <View style={[styles.titleBar, onBack ? styles.titleBarBack : null, stacked ? styles.titleBarStacked : null]}>
      <Pressable
        onPress={onBack}
        disabled={!onBack}
        hitSlop={12}
        accessibilityRole={onBack ? 'button' : 'header'}
        accessibilityLabel={onBack ? `Back. ${title}` : title}
        style={[styles.titleLeft, onBack ? styles.titleLeftBack : null]}
      >
        {onBack ? (
          <View style={styles.backTile}>
            <Icon name="back" size={22} color={colors.accentText} strokeWidth={2.4} />
          </View>
        ) : null}
        <Text style={styles.title} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
          {title}
        </Text>
      </Pressable>
      {right ? (
        <Text
          style={[styles.titleRight, stacked && onBack ? styles.titleRightStacked : null, rightColor ? { color: rightColor, fontSize: 13 } : null]}
          maxFontSizeMultiplier={CHROME_FONT_SCALE}
        >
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

const useStyles = themed(({ colors, type, shadow, glassOpacity }) =>
  StyleSheet.create({
    card: {
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      ...shadow.card,
    },
    groupedEdge: { borderWidth: hairline, borderColor: colors.border },
    groupedClip: { borderRadius: radius.lg, overflow: 'hidden' },
    glass: { borderRadius: radius.lg, ...shadow.float },
    glassFill: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderRadius: radius.lg,
      borderWidth: hairline,
      borderColor: colors.border,
      backgroundColor: colors.glass,
      opacity: glassOpacity,
    },
    stat: {
      flexDirection: 'row',
      alignItems: 'center',
      columnGap: space.md,
      rowGap: space.xs,
      minHeight: 72,
      paddingVertical: space.md,
      paddingHorizontal: space.roomy,
    },
    statRule: { position: 'absolute', top: 0, left: space.roomy, right: 0, height: hairline, backgroundColor: colors.border },
    statStacked: { flexDirection: 'column', alignItems: 'flex-start' },
    statText: { flex: 1, gap: 2 },
    statTextStacked: { alignSelf: 'stretch', gap: 2 },
    statLabel: { ...type.subhead },
    statDetail: { ...type.footnote },
    statValue: { ...type.numeral },
    buttonRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16 },
    markRow: { flexWrap: 'nowrap' },
    stackRow: { flexDirection: 'column', gap: 4 },
    primary: {
      alignSelf: 'stretch',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.control,
      backgroundColor: colors.accent,
    },
    primaryPressed: { backgroundColor: colors.accentPressed },
    primaryText: { flexShrink: 1, textAlign: 'center', fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.onAccent },
    destructive: {
      alignSelf: 'stretch',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.control,
      backgroundColor: colors.dangerFill,
    },
    destructivePressed: { backgroundColor: colors.dangerPressed },
    destructiveText: { flexShrink: 1, textAlign: 'center', fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.onDanger },
    disabled: { opacity: 0.45 },
    textLink: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'flex-start' },
    linkPressed: { opacity: 0.6 },
    secondary: {
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      backgroundColor: colors.raised,
    },
    secondaryTinted: { borderColor: colors.accentBorder, backgroundColor: colors.accentSoft },
    secondaryTextTinted: { color: colors.accentText },
    secondarySelected: { borderColor: colors.accentBorder, backgroundColor: colors.accentSoft },
    secondaryPressed: { backgroundColor: colors.pressed },
    secondaryText: {
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '600',
      color: colors.text,
      textAlign: 'center',
      flexShrink: 1,
    },
    secondaryTextSelected: { color: colors.text, fontWeight: '600' },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 32,
      paddingHorizontal: 12,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.raised,
      backgroundColor: colors.raised,
    },
    chipSelected: { borderColor: colors.accentBorder, backgroundColor: colors.accentSoft },
    chipText: { ...type.footnote, color: colors.text, fontWeight: '600' },
    chipTextSelected: { fontWeight: '700' },
    badge: {
      alignSelf: 'flex-start',
      paddingHorizontal: 8,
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
      paddingVertical: 12,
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
      gap: LEADING_GAP,
      minHeight: 48,
      paddingVertical: 11,
      paddingHorizontal: space.margin,
    },
    listRowRule: { position: 'absolute', bottom: 0, left: space.margin, right: 0, height: hairline, backgroundColor: colors.border },
    listRowRuleAfterIcon: { left: space.margin + LEADING_ICON + LEADING_GAP },
    listRowPressed: { backgroundColor: colors.pressed },
    listRowText: { flex: 1, gap: 2 },
    listRowTitle: { ...type.body, fontWeight: '600' },
    listRowSubtitle: { ...type.note },
    brandBar: {
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingHorizontal: space.margin,
    },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    brandName: { ...type.title2 },
    brandSuffix: { ...type.title2, color: colors.textMuted },
    barRight: { flexShrink: 1, textAlign: 'right' },
    titleBar: {
      minHeight: 52,
      flexDirection: 'row',
      columnGap: 12,
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: space.margin,
    },
    titleBarBack: { paddingLeft: 12 },
    titleBarStacked: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center', rowGap: 2, paddingVertical: 6 },
    titleLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
    titleLeftBack: { minHeight: 48, minWidth: 48 },
    backTile: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.raised },
    title: { flexShrink: 1, fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text },
    titleRight: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.textMuted, fontVariant: ['tabular-nums'] },
    titleRightStacked: { paddingLeft: 44 },
    sectionHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 12, paddingBottom: 8 },
  }),
);
