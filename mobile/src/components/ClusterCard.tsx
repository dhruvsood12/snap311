import { useMutation } from 'convex/react';
import { router, useFocusEffect } from 'expo-router';
import { ComponentRef, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  LayoutChangeEvent,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  plusOneBusyLabel,
  plusOneDoneLabel,
  plusOneDoneText,
  plusOneErrorLabel,
  plusOneFailedText,
  plusOneGoneLabel,
  plusOneGoneText,
  plusOneLabel,
} from '../a11yText';
import { announce } from './announce';
import { Text } from './Text';
import { agencyTitle, agencyUnit, authorityOf, categoryInfo } from '../categories';
import { arriveAt } from '../arrival';
import { ago, agoSpoken } from '../elapsed';
import { languageName } from '../languages';
import { MAP_BUSY, ReportCluster, confirmReport } from '../live';
import { plusOneProblem } from '../mapSave';
import { markPlusOneGone, plusOneGone, plusOnePending, plusOned, trackPlusOne } from '../plusOnes';
import { labelWidth } from '../textScale';
import { sheetDismissed, sheetPulled } from '../mapLayout';
import { hairline, radius, themed, useTheme } from '../theme';
import { Dot, FOCUS_DELAY_MS, Label, SecondaryButton, moveFocus } from './ui';

const SOURCE_WHY = {
  photo: "From the photo's own GPS",
  gps: "Phone's location when the report was made",
  typed: 'Address the resident typed',
};

function reportItToo() {
  arriveAt('report');
  router.navigate('/');
}

const ROW_LABEL_WIDTH = 72;

function Row({ label, spoken, children }: { label: string; spoken: string; children: ReactNode }) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}: ${spoken}`}>
      <Label style={[styles.rowLabel, { width: labelWidth(fontScale, ROW_LABEL_WIDTH) }]}>{label}</Label>
      <Text style={styles.rowValue}>{children}</Text>
    </View>
  );
}

function PlusOne({ cluster, reportId }: { cluster: ReportCluster; reportId: string }) {
  const styles = useStyles();
  const confirm = useMutation(confirmReport);
  const pending = useRef(plusOnePending(reportId));
  const [state, setState] = useState<'idle' | 'saving' | 'done' | 'error' | 'busy' | 'gone'>(() =>
    plusOned(reportId) ? 'done' : plusOneGone(reportId) ? 'gone' : pending.current ? 'saving' : 'idle',
  );
  const initial = useRef(state);

  useEffect(() => {
    if (state === initial.current) {
      return;
    }
    if (state === 'done') {
      announce(plusOneDoneText());
    } else if (state === 'error') {
      announce(plusOneFailedText());
    } else if (state === 'busy') {
      announce(MAP_BUSY);
    } else if (state === 'gone') {
      announce(plusOneGoneText());
    }
  }, [state]);

  useEffect(() => {
    if (pending.current) {
      void follow(pending.current);
    }
  }, []);

  async function follow(request: Promise<unknown>) {
    try {
      await request;
      setState('done');
    } catch (error) {
      const problem = plusOneProblem(error);
      if (problem === 'gone') {
        markPlusOneGone(reportId);
      }
      setState(problem);
    }
  }

  async function add() {
    setState('saving');
    await follow(trackPlusOne(reportId, confirm({ id: reportId })));
  }

  const label =
    state === 'saving'
      ? 'Saving…'
      : state === 'done'
        ? '+1 added'
        : state === 'gone'
          ? 'Report removed'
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
      busy={false}
      disabled={state === 'done' || state === 'gone'}
      selected={state === 'done'}
      accessibilityLabel={
        state === 'saving'
          ? label
          : state === 'done'
            ? plusOneDoneLabel()
            : state === 'gone'
              ? plusOneGoneLabel()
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
  reportId,
  focusKey,
  onClose,
  onLayout,
  maxHeight,
  top,
}: {
  cluster: ReportCluster;
  reportId: string;
  focusKey: number;
  onClose: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  maxHeight?: number;
  top?: number;
}) {
  const styles = useStyles();
  const { type } = useTheme();
  const focusTarget = useRef<ComponentRef<typeof Text>>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const swipe = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) => sheetPulled(gesture.dy, gesture.dx),
      onPanResponderRelease: (_event, gesture) => {
        if (sheetDismissed(gesture.dy, gesture.vy)) {
          close.current();
        }
      },
    }),
  ).current;
  useEffect(() => {
    const timer = setTimeout(() => moveFocus(focusTarget.current), FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [focusKey]);
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        onClose();
        return true;
      });
      return () => subscription.remove();
    }, [onClose]),
  );
  const { colors } = useTheme();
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
  const issueNote = !report.agrees_with_classifier
    ? "Claude's pick"
    : report.chosen_by === 'model'
      ? confidence
      : "resident's pick";
  const issueSpoken = `${report.display_name}, ${report.agrees_with_classifier && report.chosen_by === 'model' ? `confidence ${confidence}` : issueNote}`;
  const countSpoken = cluster.count > 1 ? `${cluster.count} reports within 75 meters, first ${agoSpoken(cluster.first_reported_at)}` : `1 report, ${agoSpoken(cluster.last_reported_at)}`;
  const source =
    report.model_version === 'mock'
      ? 'Mock data: no model or Claude call was made'
      : report.model_version === 'demo-seed'
        ? 'Seeded demo report'
        : report.model_version;
  const locationSpoken = `${SOURCE_WHY[report.location_source]}${report.address ? `, ${report.address}` : ''}`;
  const modelSpoken = `${source}, report in ${languageName(report.language)}`;

  return (
    <View
      style={[styles.sheet, maxHeight !== undefined && { maxHeight }, top !== undefined && { top }]}
      onLayout={onLayout}
      onAccessibilityEscape={onClose}
    >
      <View style={styles.header} {...swipe.panHandlers}>
        <View style={styles.grabber} accessibilityElementsHidden importantForAccessibility="no" />
        <View style={styles.top}>
          <View style={styles.topLabels} accessible accessibilityLabel={countSpoken}>
            <Label>{cluster.count > 1 ? `${cluster.count} reports within 75 m` : '1 report'}</Label>
            <Label>
              {cluster.count > 1 ? `first ${ago(cluster.first_reported_at)}` : ago(cluster.last_reported_at)}
            </Label>
          </View>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={styles.close}>
            <Label style={styles.closeText}>Close</Label>
          </Pressable>
        </View>
        <View style={styles.agency}>
          <Dot color={colors[authority.tone]} size={14} />
          <Text ref={focusTarget} style={[type.title, styles.agencyName]}>
            {agencyTitle(report.agency)}
          </Text>
        </View>
      </View>
      <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} alwaysBounceVertical={false}>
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
          <Row label="Issue" spoken={issueSpoken}>
            <Text style={styles.strong}>{report.display_name}</Text> {issueNote}
          </Row>
          {unit ? <Row label="Unit" spoken={unit}>{unit}</Row> : null}
          <Row label="Why" spoken={why}>{why}</Row>
          <Row label="Location" spoken={locationSpoken}>
            {`${SOURCE_WHY[report.location_source]}${report.address ? ` · ${report.address}` : ''}`}
          </Row>
          <Row label="Model" spoken={modelSpoken}>{`${source} · report in ${languageName(report.language)}`}</Row>
        </View>
        <View style={styles.actions}>
          <PlusOne key={reportId} reportId={reportId} cluster={cluster} />
          <SecondaryButton label="Report it too" onPress={reportItToo} style={styles.action} />
        </View>
        <Text style={type.small}>+1 counts on this map only. To tell the city, file on sf311.org.</Text>
      </ScrollView>
    </View>
  );
}

const useStyles = themed(({ colors }) =>
  StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: hairline,
    borderBottomWidth: 0,
    borderColor: colors.border,
    maxHeight: '60%',
    paddingTop: 6,
    paddingHorizontal: 16,
    paddingBottom: 14,
    gap: 10,
  },
  header: { gap: 6 },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong },
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8 },
  topLabels: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 },
  close: { minHeight: 48, minWidth: 48, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colors.text },
  body: { flexGrow: 0 },
  bodyContent: { gap: 10 },
  agency: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  agencyName: { flex: 1 },
  grid: { borderTopWidth: hairline, borderTopColor: colors.border },
  row: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 2, paddingVertical: 8, borderBottomWidth: hairline, borderBottomColor: colors.border },
  rowLabel: { lineHeight: 18 },
  rowValue: {
    flex: 1,
    fontSize: 14,
    lineHeight: 18,
    color: colors.textMuted,
    fontVariant: ['tabular-nums', 'lining-nums'],
  },
  strong: { fontWeight: '600', color: colors.text },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1 },
}),
);
