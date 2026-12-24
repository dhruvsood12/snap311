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
import { usingMock } from '../api';
import {
  demoCardText,
  fileItText,
  plusOneDoneLabel,
  plusOneDoneText,
  plusOneErrorLabel,
  plusOneFailedText,
  plusOneGoneLabel,
  plusOneGoneText,
  plusOneLabel,
  plusOneNeedsServerText,
  plusOneRetryLabel,
} from '../a11yText';
import { announce } from './announce';
import { Text } from './Text';
import { plusOneAnswered, plusOneBusyText, sendPlusOne } from '../plusOneWrite';
import { agencyTitle, agencyUnit } from '../categories';
import { arriveAt } from '../arrival';
import { cityServiceOf, serviceWhyText } from '../cityService';
import { languageName } from '../languages';
import { ReportCluster } from '../live';
import { categoryName, pinMarkOf, placeAddress, placeAgency, placeCity, placeCount, placeDemo, placeInSF, placeName, placeNear, shapeOf } from '../mapPlace';
import { plusOneProblem } from '../mapSave';
import { markPlusOneGone, plusOneGone, plusOnePending, plusOned, trackPlusOne } from '../plusOnes';
import { MAX_TEXT_SCALE, labelWidth, pinGeometry, textScale } from '../textScale';
import { cardHeaderScrolls, sheetDismissed, sheetPulled } from '../mapLayout';
import { hairline, radius, themed, useTheme } from '../theme';
import { PinDot } from './PinDot';
import { FOCUS_DELAY_MS, Label, SecondaryButton, moveFocus } from './ui';

const SOURCE_WHY = {
  photo: "From the photo's own GPS",
  gps: "Phone's location when the report was made",
  typed: 'Address the resident typed',
};

type PlusOneNote = { reportId: string; text: string };

function reportItToo() {
  arriveAt('report');
  router.navigate('/');
}

const ROW_LABEL_WIDTH = 72;
const LONGEST_WORD = 59;
const BUTTON_SIDES = 34;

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

function useActionStyle() {
  const { fontScale } = useWindowDimensions();
  return { flex: 1, minWidth: BUTTON_SIDES + Math.ceil(LONGEST_WORD * textScale(fontScale)) };
}

function PlusOne({ cluster, reportId, onNote }: { cluster: ReportCluster; reportId: string; onNote: (note: PlusOneNote | null) => void }) {
  const action = useActionStyle();
  const pending = useRef(plusOnePending(reportId));
  const [state, setState] = useState<'idle' | 'saving' | 'done' | 'error' | 'busy' | 'gone'>(() =>
    plusOned(reportId) ? 'done' : plusOneGone(reportId) ? 'gone' : pending.current ? 'saving' : 'idle',
  );
  const [busy, setBusy] = useState(() => plusOneBusyText(null));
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
      announce(busy);
    } else if (state === 'gone') {
      announce(plusOneGoneText());
    }
  }, [state]);

  useEffect(() => {
    if (pending.current) {
      void follow(pending.current);
    }
  }, []);

  useEffect(() => {
    onNote(state === 'busy' ? { reportId, text: busy } : null);
  }, [state, busy]);

  async function follow(request: Promise<unknown>) {
    try {
      await request;
      setState('done');
    } catch (error) {
      const problem = plusOneProblem(error);
      if (problem === 'gone') {
        markPlusOneGone(reportId);
      }
      setBusy(plusOneBusyText(error));
      setState(problem);
    }
  }

  async function add() {
    if (plusOnePending(reportId)) {
      return;
    }
    setState('saving');
    await follow(trackPlusOne(reportId, sendPlusOne(reportId), plusOneAnswered));
  }

  if (usingMock) {
    return null;
  }

  const label =
    state === 'saving'
      ? 'Saving…'
      : state === 'done'
        ? '+1 added'
        : state === 'gone'
          ? 'Report removed'
          : state === 'busy' || state === 'error'
            ? 'Retry +1'
            : (cluster.count ?? 1) > 1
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
                ? plusOneRetryLabel(busy)
                : state === 'error'
                  ? plusOneErrorLabel()
                  : plusOneLabel(label)
      }
      style={action}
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
  room,
}: {
  cluster: ReportCluster;
  reportId: string;
  focusKey: number;
  onClose: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  maxHeight?: number;
  top?: number;
  room: number | null;
}) {
  const styles = useStyles();
  const { type } = useTheme();
  const { fontScale } = useWindowDimensions();
  const action = useActionStyle();
  const focusTarget = useRef<ComponentRef<typeof Text>>(null);
  const body = useRef<ComponentRef<typeof ScrollView>>(null);
  const [headingHeight, setHeadingHeight] = useState<number | null>(null);
  const headerScrolls = cardHeaderScrolls(room, textScale(fontScale), headingHeight);
  const close = useRef(onClose);
  close.current = onClose;
  const [plusOneNote, setPlusOneNote] = useState<PlusOneNote | null>(null);
  const shownNote = plusOneNote?.reportId === reportId ? plusOneNote.text : null;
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
  useEffect(() => {
    body.current?.scrollTo({ y: 0, animated: false });
  }, [focusKey]);
  useEffect(() => {
    if (headerScrolls) {
      body.current?.scrollTo({ y: 0, animated: false });
    }
  }, [headerScrolls]);
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        onClose();
        return true;
      });
      return () => subscription.remove();
    }, [onClose]),
  );
  const report = cluster.latest;
  const demo = placeDemo(report);
  const confirmations = cluster.confirmations ?? 0;
  const mark = pinMarkOf(report);
  const sf = placeInSF(report);
  const service = sf ? null : cityServiceOf(placeCity(report));
  const agency = placeAgency(report);
  const unit = sf ? agencyUnit(agency) : null;
  const name = placeName(report);
  const title = sf ? agencyTitle(agency) : name;
  const address = placeAddress(report);
  const place = typeof report.place === 'string' && report.place ? report.place : null;
  const confidence = typeof report.confidence === 'number' && report.confidence >= 0 && report.confidence <= 1 ? report.confidence.toFixed(2) : null;
  const modelLabel = report.model_label ?? report.category;
  const modelName = categoryName(modelLabel);
  const submittedName = categoryName(report.submitted_label ?? modelLabel);
  const decided = report.chosen_by !== undefined && report.agrees_with_classifier !== undefined;

  const category = !decided
    ? null
    : report.chosen_by === 'model'
      ? "The model's top pick"
      : `Picked by the resident. The model's top guess was ${modelName}${confidence ? `, ${confidence}` : ''}`;
  const claude = !decided
    ? null
    : report.model_version === 'mock'
      ? 'Mock data, so no Claude call was made'
      : report.agrees_with_classifier
        ? 'Claude agreed with the category'
        : `Claude changed it from ${submittedName} to ${name}`;
  const why = sf
    ? ["The usual agency for this category in SF's own 311 history", category, claude].filter(Boolean).join('. ')
    : service
      ? serviceWhyText(service, report.category)
      : null;
  const issueNote = !decided
    ? null
    : !report.agrees_with_classifier
      ? "Claude's pick"
      : report.chosen_by === 'model'
        ? confidence
        : "resident's pick";
  const issueSpoken = !sf ? null : issueNote ? `${name}, ${report.agrees_with_classifier && report.chosen_by === 'model' ? `confidence ${confidence}` : issueNote}` : name;
  const count = placeCount(cluster);
  const source = typeof report.model_version !== 'string' || !report.model_version
    ? null
    : report.model_version === 'mock'
      ? 'Mock data: no model or Claude call was made'
      : report.model_version === 'demo-seed'
        ? 'Seeded demo report'
        : report.model_version;
  const near = placeNear(report);
  const locationSpoken = near
    ? `Near ${near}. Pin rounded to about 100 meters`
    : shapeOf(cluster) === 'v1'
      ? [report.location_source && Object.keys(SOURCE_WHY).includes(report.location_source) ? SOURCE_WHY[report.location_source] : null, address].filter(Boolean).join(', ') || 'Not recorded'
      : `${place ? `${place}, pin` : 'Pin'} rounded to about 100 meters`;
  const modelSpoken = source && typeof report.language === 'string' ? `${source}, report in ${languageName(report.language)}` : null;
  const markSize = pinGeometry(1, fontScale, false).dot;
  const markTop = Math.max(0, (type.title.lineHeight * Math.min(fontScale, MAX_TEXT_SCALE) - markSize) / 2);

  const labels = (
    <View style={headerScrolls ? styles.labels : styles.topLabels} accessible={count.spoken !== null} accessibilityLabel={count.spoken ?? undefined}>
      {count.count ? <Label>{count.count}</Label> : null}
      {count.time ? <Label>{count.time}</Label> : null}
    </View>
  );
  const heading = (
    <View style={styles.heading} onLayout={(event) => setHeadingHeight(event.nativeEvent.layout.height)}>
      <View style={styles.agency}>
        <View style={{ marginTop: markTop }}>
          <PinDot mark={mark} diameter={markSize} />
        </View>
        <Text ref={focusTarget} accessibilityRole="header" style={[type.title, styles.agencyName]}>
          {title}
        </Text>
      </View>
      {mark.name === title ? null : <Text style={type.footnote}>{mark.name}</Text>}
      {demo ? <Text style={styles.demo}>{demoCardText(cluster.count !== 1)}</Text> : null}
    </View>
  );

  return (
    <View
      style={[styles.sheet, maxHeight !== undefined && { maxHeight }, top !== undefined && { top }]}
      onLayout={onLayout}
      onAccessibilityEscape={onClose}
    >
      <View style={styles.header} {...swipe.panHandlers}>
        <View style={styles.grabber} accessibilityElementsHidden importantForAccessibility="no" />
        <View style={[styles.top, headerScrolls && styles.topAlone]}>
          {headerScrolls ? null : labels}
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={styles.close}>
            <Label style={styles.closeText}>Close</Label>
          </Pressable>
        </View>
        {headerScrolls ? null : heading}
      </View>
      <ScrollView ref={body} style={styles.body} contentContainerStyle={styles.bodyContent} alwaysBounceVertical={false}>
        {headerScrolls ? labels : null}
        {headerScrolls ? heading : null}
        {cluster.city_open_nearby ? (
          <Text style={type.small}>
            Plus {cluster.city_open_nearby} open city {cluster.city_open_nearby === 1 ? 'report' : 'reports'} nearby
          </Text>
        ) : null}
        {confirmations > 0 && !demo ? (
          <Text style={type.small}>
            {confirmations === 1 ? '+1 added once on this map' : `+1 added ${confirmations} times on this map`}
          </Text>
        ) : null}
        <View style={styles.grid}>
          {issueSpoken ? (
            <Row label="Issue" spoken={issueSpoken}>
              <Text style={styles.strong}>{name}</Text>
              {issueNote ? ` ${issueNote}` : null}
            </Row>
          ) : null}
          {unit ? <Row label="Unit" spoken={unit}>{unit}</Row> : null}
          {why ? <Row label="Why" spoken={why}>{why}</Row> : null}
          <Row label="Location" spoken={locationSpoken}>{locationSpoken}</Row>
          {modelSpoken ? <Row label="Model" spoken={modelSpoken}>{modelSpoken}</Row> : null}
        </View>
        {demo ? null : (
          <>
            <View style={styles.actions}>
              <PlusOne key={reportId} reportId={reportId} cluster={cluster} onNote={setPlusOneNote} />
              <SecondaryButton label="Report it too" onPress={reportItToo} style={action} />
            </View>
            <Text style={shownNote ? styles.note : type.small}>
              {shownNote
                ? shownNote
                : usingMock
                  ? plusOneNeedsServerText()
                  : sf
                    ? '+1 counts on this map only. To tell the city, file on sf311.org.'
                    : service
                      ? `+1 counts on this map only. To tell the city, ${fileItText(service.channel)}.`
                      : '+1 counts on this map only.'}
            </Text>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = themed(({ colors, type }) =>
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
  topAlone: { justifyContent: 'flex-end' },
  labels: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 },
  heading: { gap: 6 },
  close: { minHeight: 48, minWidth: 48, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colors.text },
  body: { flexGrow: 0 },
  bodyContent: { gap: 10 },
  agency: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  agencyName: { flex: 1 },
  note: { ...type.small, color: colors.danger },
  demo: { ...type.footnote, color: colors.text },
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
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
}),
);
