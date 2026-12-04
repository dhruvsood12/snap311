import { useMutation } from 'convex/react';
import { router } from 'expo-router';
import { ComponentRef, ReactNode, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, LayoutChangeEvent, Pressable, StyleSheet, View, findNodeHandle } from 'react-native';
import {
  plusOneBusyLabel,
  plusOneDoneLabel,
  plusOneDoneText,
  plusOneErrorLabel,
  plusOneFailedText,
  plusOneLabel,
} from '../a11yText';
import { announce } from './announce';
import { Text } from './Text';
import { agencyTitle, agencyUnit, authorityOf, categoryInfo } from '../categories';
import { languageName } from '../languages';
import { MAP_BUSY, ReportCluster, confirmReport, isRateLimited } from '../live';
import { colors, fonts, type } from '../theme';
import { Dot, Label, SecondaryButton } from './ui';

const FOCUS_DELAY_MS = 250;

const SOURCE_WHY = {
  photo: "From the photo's own GPS",
  gps: "Phone's GPS when the photo was taken",
  typed: 'Address the resident typed',
};

function ago(timestamp: number) {
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  if (minutes < 1) {
    return 'just now';
  }
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours} h ago`;
  }
  return `${Math.round(hours / 24)} d ago`;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <Label style={styles.rowLabel}>{label}</Label>
      <Text style={styles.rowValue}>{children}</Text>
    </View>
  );
}

function PlusOne({ cluster }: { cluster: ReportCluster }) {
  const confirm = useMutation(confirmReport);
  const [state, setState] = useState<'idle' | 'saving' | 'done' | 'error' | 'busy'>('idle');

  useEffect(() => {
    if (state === 'done') {
      announce(plusOneDoneText());
    } else if (state === 'error') {
      announce(plusOneFailedText());
    } else if (state === 'busy') {
      announce(MAP_BUSY);
    }
  }, [state]);

  async function add() {
    setState('saving');
    try {
      await confirm({ id: cluster.latest._id });
      setState('done');
    } catch (error) {
      setState(isRateLimited(error) ? 'busy' : 'error');
    }
  }

  const label =
    state === 'done'
      ? '+1 added'
      : state === 'busy'
        ? 'Map busy · retry'
        : state === 'error'
          ? 'Retry +1'
          : cluster.count > 1
            ? '+1 this report'
            : 'Same issue? +1';
  return (
    <SecondaryButton
      label={label}
      onPress={add}
      loading={state === 'saving'}
      disabled={state === 'done'}
      selected={state === 'done'}
      accessibilityLabel={
        state === 'done'
          ? plusOneDoneLabel()
          : state === 'busy'
            ? plusOneBusyLabel(MAP_BUSY)
            : state === 'error'
              ? plusOneErrorLabel()
              : plusOneLabel(label)
      }
      style={styles.action}
    />
  );
}

export function ClusterCard({
  cluster,
  onClose,
  onLayout,
}: {
  cluster: ReportCluster;
  onClose: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
}) {
  const focusTarget = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      const node = findNodeHandle(focusTarget.current);
      if (node) {
        AccessibilityInfo.setAccessibilityFocus(node);
      }
    }, FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [cluster.id]);
  const report = cluster.latest;
  const confirmations = cluster.confirmations ?? 0;
  const authority = authorityOf(report.agency);
  const unit = agencyUnit(report.agency);
  const confidence = report.confidence.toFixed(2);
  const modelName = categoryInfo(report.model_label)?.display_name ?? report.model_label;
  const submitted = report.submitted_label ?? report.model_label;
  const submittedName = categoryInfo(submitted)?.display_name ?? submitted;

  const category =
    report.chosen_by === 'model'
      ? "The model's top pick"
      : `Picked by the resident. The model's top guess was ${modelName}, ${confidence}`;
  const claude =
    report.model_version === 'mock'
      ? 'Mock data, so no Claude call was made'
      : report.agrees_with_classifier
        ? 'Claude agreed with the category'
        : `Claude changed it from ${submittedName} to ${report.display_name}`;
  const why = ["The usual agency for this category in SF's own 311 history", category, claude].join('. ');
  const source =
    report.model_version === 'mock'
      ? 'Mock data: no model or Claude call was made'
      : report.model_version === 'demo-seed'
        ? 'Seeded demo report'
        : report.model_version;

  return (
    <View style={styles.sheet} onLayout={onLayout}>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={styles.handleBox}>
        <View style={styles.handle} />
      </Pressable>
      <View style={styles.head}>
        <Label>{cluster.count > 1 ? `${cluster.count} reports within 75 m` : '1 report'}</Label>
        <Label>
          {cluster.count > 1 ? `first ${ago(cluster.first_reported_at)}` : ago(cluster.last_reported_at)}
        </Label>
      </View>
      <View style={styles.agency}>
        <Dot color={authority.color} size={14} />
        <Text ref={focusTarget} style={[type.title, styles.agencyName]}>
          {agencyTitle(report.agency)}
        </Text>
      </View>
      {cluster.city_open_nearby ? (
        <Text style={type.small}>
          Plus {cluster.city_open_nearby} open city {cluster.city_open_nearby === 1 ? 'report' : 'reports'} nearby
        </Text>
      ) : null}
      {confirmations > 0 ? (
        <Text style={type.small}>
          {confirmations === 1 ? '+1 added once on this map' : `+1 added ${confirmations} times on this map`}
        </Text>
      ) : null}
      <View style={styles.grid}>
        <Row label="Issue">
          <Text style={styles.strong}>{report.display_name}</Text>{' '}
          {!report.agrees_with_classifier
            ? "Claude's pick"
            : report.chosen_by === 'model'
              ? confidence
              : "resident's pick"}
        </Row>
        {unit ? <Row label="Unit">{unit}</Row> : null}
        <Row label="Why">{why}</Row>
        <Row label="Location">
          {`${SOURCE_WHY[report.location_source]}${report.address ? ` · ${report.address}` : ''}`}
        </Row>
        <Row label="Model">{`${source} · report in ${languageName(report.language)}`}</Row>
      </View>
      <View style={styles.actions}>
        <PlusOne key={cluster.id} cluster={cluster} />
        <SecondaryButton label="Report it too" onPress={() => router.navigate('/')} style={styles.action} />
      </View>
      <Text style={type.small}>+1 counts on this map only. To tell the city, file on sf311.org.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.background,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 0,
    paddingHorizontal: 16,
    paddingBottom: 14,
    gap: 10,
  },
  handleBox: {
    alignSelf: 'center',
    minHeight: 48,
    minWidth: 48,
    marginTop: 0,
    marginBottom: -29,
    paddingTop: 12,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'flex-start',
    zIndex: 1,
  },
  handle: { width: 36, height: 3, backgroundColor: colors.border },
  head: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  agency: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  agencyName: { flex: 1 },
  grid: { gap: 6 },
  row: { flexDirection: 'row', columnGap: 8 },
  rowLabel: { width: 72, lineHeight: 18 },
  rowValue: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
    fontVariant: ['tabular-nums', 'lining-nums'],
  },
  strong: { fontFamily: fonts.bodyMedium, color: colors.text },
  actions: { flexDirection: 'row', gap: 6 },
  action: { flex: 1 },
});
