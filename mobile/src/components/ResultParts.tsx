import { ComponentProps, ReactNode, useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from './Text';
import { duplicateRowLabel, optionLabel, pipelineStepLabel } from '../a11yText';
import { stepTime } from '../elapsed';
import { labelWidth } from '../textScale';
import { agencyTitle, authorityOf } from '../categories';
import { type Colors, hairline, radius as corner, themed, useTheme } from '../theme';
import { Icon } from './Icon';
import { LangText } from './LangText';
import { Badge, Card, Dot, Label, SectionHead, TextLink } from './ui';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function stamp(date: Date) {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${date.getDate()} ${MONTHS[date.getMonth()]}, ${hours}:${minutes}`;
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

export type StepState = 'done' | 'running' | 'waiting' | 'failed' | 'skipped';

export type Step = { label: string; state: StepState; ms?: number | null; note?: string };

const MARK: Record<StepState, string> = { done: '✓', running: '●', waiting: '○', failed: '✕', skipped: '–' };

function markColor(colors: Colors): Record<StepState, string> {
  return {
    done: colors.textMuted,
    running: colors.accentText,
    waiting: colors.textFaint,
    failed: colors.danger,
    skipped: colors.textFaint,
  };
}

export function PipelineLog({ steps, right }: { steps: Step[]; right?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View>
      <SectionHead left="Pipeline" right={right} />
      <View style={styles.list}>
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
    </View>
  );
}

export function Thumb({ uri }: { uri?: string | null }) {
  const styles = useStyles();
  return uri ? (
    <Image source={{ uri }} style={styles.thumb} accessible accessibilityRole="image" accessibilityLabel="Your photo" />
  ) : (
    <View style={styles.thumb} />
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
            <Text style={styles.confWord}>Your pick</Text>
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
    <Card style={styles.routed}>
      <View style={styles.routedHead}>
        <Label>{label}</Label>
        {right ? (
          <Badge label={right} tone={right === 'Your pick' ? 'accent' : 'neutral'} />
        ) : (
          <View style={styles.code}>
            <Dot color={colors[authority.tone]} size={8} />
            <Text style={styles.codeText}>{authority.code}</Text>
          </View>
        )}
      </View>
      <View style={[styles.code, styles.routedName]}>
        {right ? <Dot color={colors[authority.tone]} size={10} /> : null}
        <Text style={[type.title, styles.grow]}>{agencyTitle(agency)}</Text>
      </View>
      <Text style={[type.note, styles.routedWhy]}>{why}</Text>
    </Card>
  );
}

export function RoutedSkeleton() {
  const styles = useStyles();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Card style={styles.routed}>
        <Label>Routed to</Label>
        <View style={styles.skeletonTitle} />
        <View style={[styles.skeletonLine, { width: '90%', marginTop: 12 }]} />
        <View style={[styles.skeletonLine, { width: '60%', marginTop: 6 }]} />
      </Card>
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
      <View style={styles.dataLine}>
        <Text style={styles.dataKey}>
          Open {count === 1 ? 'report' : 'reports'} within {radius} m
        </Text>
        <Text style={[styles.dataCount, count > 0 && styles.countOpen]}>{shown}</Text>
      </View>
      {detail ? <Text style={type.note}>{detail}</Text> : null}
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
      <SectionHead left="Why this route" right={right} />
      <Card>
        {rows.map((row, index) => (
          <View
            key={row.key}
            style={[styles.evidence, index === 0 && styles.evidenceFirst]}
            accessible
            accessibilityLabel={`${row.key}: ${row.value}, ${row.detail}`}
          >
            <Text style={[type.label, styles.evidenceKey, { width: keyWidth }]}>{row.key}</Text>
            <Text style={[styles.evidenceValue, styles.grow]}>
              {row.value} <Text style={styles.evidenceDetail}>{row.detail}</Text>
            </Text>
            <Text style={[styles.evidenceMark, row.mark === '✕' && { color: colors.danger }]}>{row.mark}</Text>
          </View>
        ))}
      </Card>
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
          <Icon name="back" size={16} color={colors.textMuted} />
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
          <Icon name="alert" size={compact ? 16 : 18} color={colors.danger} />
          <Label color={colors.danger}>{kicker}</Label>
        </View>
        {action ? <TextLink linkRef={actionRef} label={action.label} onPress={action.onPress} /> : null}
      </View>
      {title ? <Text ref={titleRef} accessibilityRole="header" style={type.title}>{title}</Text> : null}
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

const useStyles = themed(({ colors, type }) =>
  StyleSheet.create({
    grow: { flex: 1 },
    list: { borderBottomWidth: hairline, borderBottomColor: colors.border },
    step: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minHeight: 40,
      paddingVertical: 8,
      borderTopWidth: hairline,
      borderTopColor: colors.border,
    },
    mark: { width: 16, textAlign: 'center', fontSize: 13, lineHeight: 18, fontWeight: '600' },
    stepText: { ...type.note, flex: 1, color: colors.text },
    quiet: { color: colors.textFaint },
    stepTime: { ...type.note, fontVariant: ['tabular-nums'] },
    thumb: {
      width: 48,
      height: 48,
      borderRadius: corner.sm,
      borderWidth: hairline,
      borderColor: colors.border,
      backgroundColor: colors.raised,
      overflow: 'hidden',
    },
    categoryRow: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingBottom: 14 },
    categoryLine: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 6 },
    conf: { ...type.data, fontVariant: ['tabular-nums'] },
    confWord: { ...type.note },
    track: { height: 4, borderRadius: 2, backgroundColor: colors.raised, position: 'relative' },
    fill: { height: 4, borderRadius: 2, backgroundColor: colors.textMuted },
    tick: { position: 'absolute', top: -3, width: 2, height: 10, borderRadius: 1, backgroundColor: colors.text },
    routed: { padding: 14, gap: 4 },
    routedHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 12, rowGap: 4 },
    code: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    codeText: { ...type.small, fontWeight: '600', color: colors.textMuted },
    routedName: { marginTop: 2 },
    routedWhy: { marginTop: 2 },
    skeletonTitle: { width: '72%', height: 26, marginTop: 8, borderRadius: corner.sm, backgroundColor: colors.raised },
    skeletonLine: { height: 10, borderRadius: 3, backgroundColor: colors.raised },
    dupRow: { paddingHorizontal: 14, paddingVertical: 12, gap: 4 },
    dataLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12 },
    dataKey: { ...type.body, flexShrink: 1, fontWeight: '500' },
    dataCount: { ...type.title, fontVariant: ['tabular-nums'], color: colors.textMuted },
    countOpen: { color: colors.text },
    evidence: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-start',
      columnGap: 12,
      rowGap: 2,
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderTopWidth: hairline,
      borderTopColor: colors.border,
    },
    evidenceFirst: { borderTopWidth: 0 },
    evidenceKey: {},
    evidenceValue: { ...type.data },
    evidenceDetail: { ...type.note },
    evidenceMark: { minWidth: 16, textAlign: 'right', fontSize: 14, lineHeight: 19, fontWeight: '600', color: colors.textMuted },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 52,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderBottomWidth: hairline,
      borderBottomColor: colors.border,
    },
    optionSelected: { backgroundColor: colors.accentSoft },
    optionPressed: { backgroundColor: colors.pressed },
    radio: {
      width: 18,
      height: 18,
      borderRadius: 9,
      borderWidth: 1.5,
      borderColor: colors.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioOn: { borderColor: colors.accentBorder },
    more: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-90deg' }] },
    radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accentBorder },
    optionLabel: { ...type.body, fontWeight: '500' },
    optionConf: { ...type.note, fontVariant: ['tabular-nums'] },
    fault: {
      borderWidth: 1,
      borderColor: colors.danger,
      borderRadius: corner.md,
      backgroundColor: colors.dangerSoft,
      padding: 14,
      gap: 8,
    },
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
      borderTopWidth: hairline,
      borderTopColor: colors.border,
    },
    box: {
      width: 20,
      height: 20,
      borderRadius: 4,
      borderWidth: 1.5,
      borderColor: colors.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    boxOn: { borderColor: colors.accentBorder, backgroundColor: colors.accent },
    ackText: { flex: 1, color: colors.text },
  }),
);
