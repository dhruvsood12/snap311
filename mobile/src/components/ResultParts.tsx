import { ComponentProps, ReactNode, useEffect, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import workGroups from '../../../contracts/work_groups.json';
import { Text } from './Text';
import { duplicateRowLabel, optionLabel, pipelineStepLabel, saidText, shownMeters } from '../a11yText';
import type { WorkGroup } from '../api';
import { authorityOf } from '../categories';
import { stepTime } from '../elapsed';
import { GROUP_MARKS } from '../groupMarks';
import { labelWidth, STACK_SCALE, textScale } from '../textScale';
import { type Colors, hairline, radius as corner, space, themed, useTheme } from '../theme';
import { Icon } from './Icon';
import { LangText } from './LangText';
import { Badge, Card, Label, SectionHead, TextLink, toggleAction } from './ui';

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

export function PhotoHero({ uri, place }: { uri: string; place?: string | null }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const below = textScale(fontScale) >= STACK_SCALE;
  const chip = place ? (
    <View style={styles.heroChip}>
      <Icon name="pinFill" size={15} color={colors.text} />
      <Text style={styles.heroChipText} numberOfLines={below ? undefined : 2}>
        {place}
      </Text>
    </View>
  ) : null;
  return (
    <View>
      <View style={styles.hero}>
        <Image source={{ uri }} style={styles.heroImage} accessible accessibilityRole="image" accessibilityLabel="Your photo" />
        {chip && !below ? <View style={styles.heroChipRow}>{chip}</View> : null}
      </View>
      {chip && below ? <View style={styles.heroChipBelow}>{chip}</View> : null}
    </View>
  );
}

export function CategoryHeader({
  uri,
  name,
  confidence,
  threshold,
  place,
  titleRef,
}: {
  uri: string;
  name: string;
  confidence: number | null;
  threshold: number;
  place?: string | null;
  titleRef?: ComponentProps<typeof Text>['ref'];
}) {
  const styles = useStyles();
  const { type } = useTheme();
  return (
    <View style={styles.categoryRow}>
      <PhotoHero uri={uri} place={place} />
      <View style={styles.categoryText}>
        <View style={styles.categoryLine}>
          <Text ref={titleRef} style={[type.title2, styles.grow]} accessibilityRole="header">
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

const GROUP_NAMES: ReadonlyMap<string, string> = new Map(workGroups.groups.map((group) => [group.id, group.display_name]));

export function groupName(group: WorkGroup) {
  return GROUP_NAMES.get(group) ?? group;
}

export function GroupTile({ group }: { group: WorkGroup }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const mark = GROUP_MARKS[group] ?? GROUP_MARKS.other;
  return (
    <View
      style={[styles.groupTile, { backgroundColor: colors[mark.tone] }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Icon name={mark.glyph} size={22} color={colors.onGroup} />
    </View>
  );
}

export function RoutedCard({
  name,
  detail,
  group,
  why,
  agency,
  label = 'Routed to',
  right,
  nameRef,
}: {
  name: string;
  nameRef?: ComponentProps<typeof Text>['ref'];
  detail?: string | null;
  group: WorkGroup;
  why?: string | null;
  agency?: string;
  label?: string;
  right?: string;
}) {
  const styles = useStyles();
  const { type } = useTheme();
  const { fontScale } = useWindowDimensions();
  const below = textScale(fontScale) >= STACK_SCALE;
  const authority = agency ? authorityOf(agency) : null;
  return (
    <View style={styles.routed}>
      <View style={styles.routedHead}>
        <Label>{label}</Label>
        {right ? (
          <Badge label={right} tone={right === 'Your pick' ? 'accent' : 'neutral'} />
        ) : authority ? (
          <Text style={styles.codeText}>{authority.code}</Text>
        ) : null}
      </View>
      <View style={[styles.who, { alignItems: below ? 'flex-start' : 'center' }]}>
        <GroupTile group={group} />
        <View style={styles.whoText}>
          <Text ref={nameRef} style={type.headline}>{name}</Text>
          {detail ? <Text style={styles.whoDetail}>{detail}</Text> : null}
          <Text style={type.footnote}>{groupName(group)}</Text>
        </View>
      </View>
      {why ? <Text style={[type.note, styles.routedWhy]}>{why}</Text> : null}
    </View>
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
  note = null,
  action,
  rowRef,
}: {
  count: number;
  capped?: boolean;
  radius: number;
  detail: string | null;
  note?: string | null;
  action?: ReactNode;
  rowRef?: ComponentProps<typeof View>['ref'];
}) {
  const styles = useStyles();
  const shown = count === 0 ? 'None' : `${count}${capped ? '+' : ''}`;
  return (
    <View ref={rowRef} style={styles.dupRow} accessible accessibilityLabel={duplicateRowLabel(count, capped, radius, detail, note)}>
      <View style={styles.statText}>
        <Text style={styles.statLabel}>
          Open {count === 1 ? 'report' : 'reports'} within {shownMeters(radius)}
        </Text>
        {detail ? <Text style={styles.statDetail}>{detail}</Text> : null}
      </View>
      <Text style={[styles.statValue, count > 0 && styles.countOpen]}>{shown}</Text>
      {action ?? null}
      {note ? <Text style={styles.statNote}>{note}</Text> : null}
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
  const [open, setOpen] = useState(false);
  const toggle = toggleAction(open, Platform.OS);
  return (
    <View>
      <View style={styles.whyHead}>
        <Pressable
          onPress={() => setOpen((value) => !value)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityValue={Platform.OS === 'ios' && !open ? { text: 'collapsed' } : undefined}
          accessibilityActions={toggle ? [{ name: toggle }] : undefined}
          onAccessibilityAction={
            toggle
              ? (event) => {
                  if (event.nativeEvent.actionName === toggle) {
                    setOpen((value) => !value);
                  }
                }
              : undefined
          }
          style={({ pressed }) => [styles.whyToggle, pressed && styles.whyPressed]}
        >
          <Text style={styles.whyTitle}>Why this route</Text>
          <Icon name={open ? 'chevronUp' : 'chevronDown'} size={16} color={colors.textFaint} strokeWidth={2.6} />
        </Pressable>
        {right ?? null}
      </View>
      {open ? (
        <Card>
          {rows.map((row, index) => (
            <View
              key={row.key}
              style={[styles.evidence, index === 0 && styles.evidenceFirst]}
              accessible
              accessibilityLabel={saidText(`${row.key}: ${row.value}, ${row.detail}`)}
            >
              <Text style={[type.label, styles.evidenceKey, { width: keyWidth }]}>{row.key}</Text>
              <Text style={[styles.evidenceValue, styles.grow]}>
                {row.value} <Text style={styles.evidenceDetail}>{row.detail}</Text>
              </Text>
              <Text style={[styles.evidenceMark, row.mark === '✕' && { color: colors.danger }]}>{row.mark}</Text>
            </View>
          ))}
        </Card>
      ) : null}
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
  titleLabel,
  lead,
  body,
  bodyRef,
  bodyLanguage,
  action,
  compact,
  children,
  actionRef,
}: {
  kicker: string;
  title?: string;
  titleRef?: ComponentProps<typeof Text>['ref'];
  titleLabel?: string;
  lead?: ReactNode;
  body: string;
  bodyRef?: ComponentProps<typeof LangText>['ref'];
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
        <View
          style={styles.faultCode}
          accessibilityElementsHidden={!!titleLabel}
          importantForAccessibility={titleLabel ? 'no-hide-descendants' : 'auto'}
        >
          <Icon name="alert" size={compact ? 16 : 18} color={colors.danger} />
          <Label color={colors.danger} style={styles.faultHeading}>{kicker}</Label>
        </View>
        {action ? <TextLink linkRef={actionRef} label={action.label} onPress={action.onPress} /> : null}
      </View>
      {title ? <Text ref={titleRef} accessibilityRole="header" accessibilityLabel={titleLabel} style={type.title}>{title}</Text> : null}
      {lead}
      <LangText ref={bodyRef} lang={bodyLanguage} style={title ? type.bodyMuted : type.body}>{body}</LangText>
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

const useStyles = themed(({ colors, type, shadow }) =>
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
    categoryRow: { gap: space.roomy, paddingBottom: space.md },
    categoryText: { gap: 6 },
    categoryLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
    hero: { height: 176, borderRadius: corner.lg, overflow: 'hidden', backgroundColor: colors.raised },
    heroImage: { width: '100%', height: '100%' },
    heroChipRow: { position: 'absolute', left: space.md, right: space.md, bottom: space.md, alignItems: 'flex-start' },
    heroChipBelow: { alignItems: 'flex-start', marginTop: space.sm },
    heroChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      minHeight: 32,
      maxWidth: '100%',
      paddingVertical: 6,
      paddingLeft: 10,
      paddingRight: 12,
      borderRadius: 16,
      borderWidth: hairline,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      ...shadow.float,
    },
    heroChipText: { ...type.footnote, flexShrink: 1, fontWeight: '600', color: colors.text },
    conf: { ...type.data, fontVariant: ['tabular-nums'] },
    confWord: { ...type.note },
    track: { height: 4, borderRadius: 2, backgroundColor: colors.raised, position: 'relative' },
    fill: { height: 4, borderRadius: 2, backgroundColor: colors.textMuted },
    tick: { position: 'absolute', top: -3, width: 2, height: 10, borderRadius: 1, backgroundColor: colors.text },
    routed: { gap: space.sm, paddingTop: space.xs },
    routedHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 12, rowGap: 4 },
    who: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    whoText: { flex: 1, gap: 2 },
    whoDetail: { ...type.subhead, color: colors.textMuted },
    groupTile: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    codeText: { ...type.small, fontWeight: '600', color: colors.textMuted },
    routedWhy: { marginTop: 2 },
    skeletonTitle: { width: '72%', height: 26, marginTop: 8, borderRadius: corner.sm, backgroundColor: colors.raised },
    skeletonLine: { height: 10, borderRadius: 3, backgroundColor: colors.raised },
    dupRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: space.md,
      rowGap: space.xs,
      minHeight: 72,
      paddingVertical: space.md,
      paddingHorizontal: space.roomy,
    },
    statText: { flex: 1, minWidth: 140, gap: 2 },
    statLabel: { ...type.bodyLarge },
    statDetail: { ...type.footnote },
    statNote: { ...type.footnote, width: '100%' },
    statValue: { ...type.numeral, color: colors.textMuted },
    countOpen: { color: colors.text },
    whyHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 12 },
    whyToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, flexShrink: 1 },
    whyPressed: { opacity: 0.6 },
    whyTitle: { ...type.bodyLarge, flexShrink: 1 },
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
    faultCode: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
    faultHeading: { flexShrink: 1 },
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
