import { ComponentProps, ReactNode, useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from './Text';
import Svg, { Path, Rect } from 'react-native-svg';
import { duplicateRowLabel, optionLabel, pipelineStepLabel } from '../a11yText';
import { stepTime } from '../elapsed';
import { labelWidth } from '../textScale';
import { agencyTitle, authorityOf } from '../categories';
import { type Colors, themed, useTheme } from '../theme';
import { Icon } from './Icon';
import { LangText } from './LangText';
import { Blueprint, Dot, Label, SectionHead, TextLink } from './ui';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function stamp(date: Date) {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${date.getDate()} ${MONTHS[date.getMonth()]} · ${hours}:${minutes}`;
}

export function useElapsed(since: number, running: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) {
      return;
    }
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [since, running]);
  return now - since;
}

const STRIPE_PERIOD = 17;
const HATCH_SPAN = 480;

export function Hatch({ width, height }: { width: number | `${number}%`; height: number }) {
  const { colors } = useTheme();
  const offsets = Array.from({ length: Math.ceil((HATCH_SPAN + height) / STRIPE_PERIOD) }, (_, i) => i * STRIPE_PERIOD - height);
  return (
    <Svg width={width} height={height}>
      <Rect width="100%" height="100%" fill={colors.surface} />
      {offsets.map((x) => (
        <Path key={x} d={`M${x - 6} ${height + 6}L${x + height + 6} -6`} stroke={colors.raised} strokeWidth={6} />
      ))}
    </Svg>
  );
}

export type StepState = 'done' | 'running' | 'waiting' | 'failed' | 'skipped';

export type Step = { label: string; state: StepState; ms?: number | null; note?: string };

const MARK: Record<StepState, string> = { done: '✓', running: '▸', waiting: '○', failed: '✕', skipped: '○' };

function markColor(colors: Colors): Record<StepState, string> {
  return {
    done: colors.muted,
    running: colors.accentText,
    waiting: colors.faint,
    failed: colors.danger,
    skipped: colors.faint,
  };
}

export function PipelineLog({ steps, right }: { steps: Step[]; right?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View>
      <SectionHead left="Pipeline" right={right} />
      {steps.map((step) => {
        const quiet = step.state === 'waiting' || step.state === 'skipped';
        const time = stepTime(step);
        return (
          <View key={step.label} style={styles.step} accessible accessibilityLabel={pipelineStepLabel(step)}>
            <Text style={[styles.mark, { color: markColor(colors)[step.state] }]}>{MARK[step.state]}</Text>
            <Text style={[styles.stepText, quiet && styles.quiet]}>{step.label}</Text>
            <Text style={styles.stepTime}>{time}</Text>
          </View>
        );
      })}
    </View>
  );
}

export function Thumb({ uri }: { uri?: string | null }) {
  const styles = useStyles();
  return uri ? (
    <Image source={{ uri }} style={styles.thumb} accessible accessibilityRole="image" accessibilityLabel="Your photo" />
  ) : (
    <View style={styles.thumb}>
      <Hatch width={48} height={48} />
    </View>
  );
}

export function ConfidenceBar({ value, threshold }: { value: number; threshold: number }) {
  const styles = useStyles();
  const percent = Math.round(Math.min(1, value) * 100);
  return (
    <View
      style={styles.track}
      accessible
      accessibilityLabel={`Confidence ${value.toFixed(2)}, floor ${threshold.toFixed(2)}`}
    >
      <View style={[styles.fill, { width: `${percent}%` }]} />
      <View style={[styles.tick, { left: `${Math.round(threshold * 100)}%` }]} />
    </View>
  );
}

export function CategoryHeader({
  uri,
  name,
  confidence,
  threshold,
  titleRef,
}: {
  uri: string;
  name: string;
  confidence: number | null;
  threshold: number;
  titleRef?: ComponentProps<typeof Text>['ref'];
}) {
  const styles = useStyles();
  const { type } = useTheme();
  return (
    <View style={styles.categoryRow}>
      <Thumb uri={uri} />
      <View style={styles.grow}>
        <View style={styles.categoryLine}>
          <Text ref={titleRef} style={[type.category, styles.grow]} accessibilityRole="header">
            {name}
          </Text>
          {confidence != null ? (
            <Text style={styles.conf}>
              {confidence.toFixed(2)} <Text style={styles.confWord}>conf.</Text>
            </Text>
          ) : (
            <Text style={styles.confWord}>your pick</Text>
          )}
        </View>
        {confidence != null ? <ConfidenceBar value={confidence} threshold={threshold} /> : null}
      </View>
    </View>
  );
}

export function RoutedCard({
  agency,
  why,
  label = 'Routed to',
  right,
}: {
  agency: string;
  why: string;
  label?: string;
  right?: string;
}) {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const authority = authorityOf(agency);
  return (
    <Blueprint style={right ? styles.routesTo : styles.routed}>
      <View style={styles.routedHead}>
        <Label>{label}</Label>
        {right ? (
          <Label>{right}</Label>
        ) : (
          <View style={styles.code}>
            <Dot color={colors[authority.tone]} />
            <Label color={colors.muted}>{authority.code}</Label>
          </View>
        )}
      </View>
      {right ? (
        <View style={[styles.code, styles.routedName]}>
          <Dot color={colors[authority.tone]} size={12} />
          <Text style={[type.title, styles.grow]}>{agencyTitle(agency)}</Text>
        </View>
      ) : (
        <Text style={[type.display, styles.routedName]}>{agencyTitle(agency)}</Text>
      )}
      <Text style={[right ? type.note : type.bodyMuted, styles.routedWhy]}>{why}</Text>
    </Blueprint>
  );
}

export function RoutedSkeleton() {
  const styles = useStyles();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Blueprint style={styles.routed}>
        <Label>Routed to</Label>
        <View style={styles.skeletonTitle}>
          <Hatch width="100%" height={30} />
        </View>
        <View style={[styles.skeletonLine, { width: '90%', marginTop: 12 }]} />
        <View style={[styles.skeletonLine, { width: '60%', marginTop: 6 }]} />
      </Blueprint>
    </View>
  );
}

export function DuplicateRow({
  count,
  capped,
  radius,
  detail,
  action,
  rowRef,
}: {
  count: number;
  capped?: boolean;
  radius: number;
  detail: string | null;
  action?: ReactNode;
  rowRef?: ComponentProps<typeof View>['ref'];
}) {
  const styles = useStyles();
  const { type } = useTheme();
  const shown = `${count}${capped ? '+' : ''}`;
  return (
    <View ref={rowRef} style={styles.dupRow} accessible accessibilityLabel={duplicateRowLabel(count, capped, radius, detail)}>
      <Text style={[type.count, count === 0 && styles.countZero]}>{shown}</Text>
      <View style={styles.grow}>
        <Text style={styles.dupTitle}>
          open {count === 1 ? 'report' : 'reports'} within {radius} m
        </Text>
        {detail ? <Text style={type.small}>{detail}</Text> : null}
      </View>
      {action ?? null}
    </View>
  );
}

export type Evidence = { key: string; value: string; detail: string; mark: '✓' | '–' | '✕' | '…' };

const EVIDENCE_KEY_WIDTH = 92;

export function EvidenceTable({ rows, right }: { rows: Evidence[]; right?: ReactNode }) {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const { fontScale } = useWindowDimensions();
  const keyWidth = labelWidth(fontScale, EVIDENCE_KEY_WIDTH);
  return (
    <View>
      <SectionHead left={`Why this route · ${rows.length} signals`} right={right} />
      {rows.map((row) => (
        <View key={row.key} style={styles.evidence} accessible accessibilityLabel={`${row.key}: ${row.value}, ${row.detail}`}>
          <Text style={[type.label, styles.evidenceKey, { width: keyWidth }]}>{row.key}</Text>
          <Text style={[styles.evidenceValue, styles.grow]}>
            {row.value} <Text style={styles.evidenceDetail}>{row.detail}</Text>
          </Text>
          <Text style={[styles.evidenceMark, row.mark === '✕' && { color: colors.danger }]}>{row.mark}</Text>
        </View>
      ))}
    </View>
  );
}

export type PickOption = { id: string; label: string; source: string; confidence: string };

export function CategoryOption({
  option,
  selected,
  onPress,
  action,
  optionRef,
}: {
  option: PickOption;
  selected: boolean;
  onPress: () => void;
  action?: boolean;
  optionRef?: ComponentProps<typeof Pressable>['ref'];
}) {
  const styles = useStyles();
  const { colors, type } = useTheme();
  return (
    <Pressable
      ref={optionRef}
      onPress={onPress}
      accessibilityRole={action ? 'button' : 'radio'}
      accessibilityState={action ? undefined : { checked: selected }}
      accessibilityLabel={optionLabel(option)}
      style={({ pressed }) => [styles.option, selected && styles.optionSelected, pressed && styles.optionPressed]}
    >
      {action ? (
        <View style={styles.more}>
          <Icon name="back" size={16} color={colors.muted} />
        </View>
      ) : (
        <View style={[styles.radio, selected && styles.radioOn]}>
          {selected ? <View style={styles.radioDot} /> : null}
        </View>
      )}
      <View style={styles.grow}>
        <Text style={styles.optionLabel}>{option.label}</Text>
        <Text style={type.small}>{option.source}</Text>
      </View>
      <Text style={styles.optionConf}>{option.confidence}</Text>
    </Pressable>
  );
}

export function FaultCard({
  kicker,
  title,
  titleRef,
  body,
  bodyLanguage,
  action,
  compact,
  children,
  actionRef,
}: {
  kicker: string;
  title?: string;
  titleRef?: ComponentProps<typeof Text>['ref'];
  body: string;
  bodyLanguage?: string;
  action?: { label: string; onPress: () => void };
  compact?: boolean;
  children?: ReactNode;
  actionRef?: ComponentProps<typeof TextLink>['linkRef'];
}) {
  const styles = useStyles();
  const { colors, type } = useTheme();
  return (
    <View style={[styles.fault, compact && styles.faultCompact]}>
      <View style={styles.faultHead}>
        <View style={[styles.code, styles.faultCode]}>
          {compact ? null : <Icon name="alert" size={18} color={colors.danger} />}
          <Label color={colors.danger}>{kicker}</Label>
        </View>
        {action ? <TextLink linkRef={actionRef} label={action.label} onPress={action.onPress} /> : null}
      </View>
      {title ? <Text ref={titleRef} accessibilityRole="header" style={type.heading}>{title}</Text> : null}
      <LangText lang={bodyLanguage} style={title ? type.bodyMuted : type.body}>{body}</LangText>
      {children}
    </View>
  );
}

export function AckBox({ checked, onToggle, text }: { checked: boolean; onToggle: () => void; text: string }) {
  const styles = useStyles();
  const { colors, type } = useTheme();
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      style={styles.ack}
    >
      <View style={[styles.box, checked && styles.boxOn]}>
        {checked ? <Icon name="check" size={14} color={colors.onAccent} strokeWidth={2} /> : null}
      </View>
      <Text style={[type.note, styles.ackText]}>{text}</Text>
    </Pressable>
  );
}

const useStyles = themed(({ colors }) =>
  StyleSheet.create({
  grow: { flex: 1 },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.rule,
  },
  mark: { width: 18, fontWeight: '500', fontSize: 13 },
  stepText: { flex: 1, fontSize: 13, lineHeight: 17, color: colors.text },
  quiet: { color: colors.faint },
  stepTime: { fontSize: 13, color: colors.muted, fontVariant: ['tabular-nums'] },
  thumb: { width: 48, height: 48, backgroundColor: colors.fill, overflow: 'hidden' },
  categoryRow: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingBottom: 12 },
  categoryLine: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 5 },
  conf: { fontWeight: '500', fontSize: 14, color: colors.text, fontVariant: ['tabular-nums'] },
  confWord: { fontWeight: '500', fontSize: 14, color: colors.faint },
  track: { height: 4, backgroundColor: colors.fill, position: 'relative' },
  fill: { height: 4, backgroundColor: colors.muted },
  tick: { position: 'absolute', top: -3, width: 1, height: 10, backgroundColor: colors.text },
  routed: { padding: 14, marginTop: 4 },
  routesTo: { paddingVertical: 12, paddingHorizontal: 14 },
  routedHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  code: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  routedName: { marginTop: 6 },
  routedWhy: { marginTop: 4 },
  skeletonTitle: { width: '72%', height: 30, marginTop: 10, overflow: 'hidden' },
  skeletonLine: { height: 10, backgroundColor: colors.raised },
  dupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  countZero: { color: colors.muted },
  dupTitle: { fontWeight: '500', fontSize: 15, lineHeight: 19, color: colors.text },
  evidence: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    rowGap: 2,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: colors.rule,
  },
  evidenceKey: {},
  evidenceValue: { fontWeight: '500', fontSize: 13, lineHeight: 17, color: colors.text },
  evidenceDetail: { color: colors.muted },
  evidenceMark: { minWidth: 16, textAlign: 'right', fontWeight: '500', fontSize: 13, color: colors.muted },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  optionSelected: { backgroundColor: colors.accentSoft },
  optionPressed: { backgroundColor: colors.pressed },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: colors.faint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: colors.accentBorder },
  more: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-90deg' }] },
  radioDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.accentBorder },
  optionLabel: { fontWeight: '500', fontSize: 15, lineHeight: 18, color: colors.text },
  optionConf: { fontWeight: '500', fontSize: 13, color: colors.muted, fontVariant: ['tabular-nums'] },
  fault: { borderWidth: 1, borderColor: colors.danger, padding: 14, gap: 8 },
  faultCompact: { padding: 12, gap: 10 },
  faultHead: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    columnGap: 16,
    rowGap: 4,
  },
  faultCode: { flexShrink: 1 },
  ack: {
    minHeight: 48,
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.rule,
  },
  box: {
    width: 20,
    height: 20,
    borderWidth: 1.5,
    borderColor: colors.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { borderColor: colors.accentBorder, backgroundColor: colors.accent },
  ackText: { flex: 1, color: colors.text },
}),
);
