import * as Clipboard from 'expo-clipboard';
import { router, useIsFocused, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { ComponentProps, ComponentRef, ReactNode, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  AppState,
  BackHandler,
  type HostInstance,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ApiError,
  CityContext,
  Classification,
  GeoPoint,
  NearbyReport,
  PreparedPhoto,
  NOTE_LIMIT,
  Report,
  ReportRequest,
  api,
  usingMock,
} from '../api';
import { CLASSIFY_TIMEOUT_MS, TimeoutError } from '../api/http';
import {
  abstainText,
  classificationText,
  type CheckNews,
  checkNews,
  classifyFailedText,
  emergencyText,
  findingPlaceText,
  mapNeedsServerText,
  missingRecordsText,
  nearBoundaryText,
  offMapText,
  placeLostBody,
  placeLostName,
  placeNews,
  placeLostTitle,
  reportFailedText,
  reportWrittenText,
  shownMeters,
  writerOffHereText,
  writingReportText,
} from '../a11yText';
import { ALL_CATEGORIES, CATEGORY_COUNT, agencyTitle, agencyUnit, categoryInfo, groupOf } from '../categories';
import { AddToMap, type SaveRun, type SaveState } from '../components/AddToMap';
import { announce } from '../components/announce';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { LangText } from '../components/LangText';
import { ResultBar } from '../components/ResultBar';
import {
  AckBox,
  CategoryHeader,
  CategoryOption,
  DuplicateRow,
  Evidence,
  EvidenceTable,
  FaultCard,
  PipelineLog,
  RoutedCard,
  RoutedSkeleton,
  Step,
  Thumb,
  groupName,
  stamp,
  useElapsed,
} from '../components/ResultParts';
import { clock, monthDay } from '../elapsed';
import {
  Card,
  DestructiveButton,
  FOCUS_DELAY_MS,
  GroupedList,
  Label,
  PrimaryButton,
  SecondaryButton,
  SectionHead,
  TextLink,
  moveFocus,
} from '../components/ui';
import {
  callFilingLabel,
  callFilingName,
  fileHintText,
  openFilingLabel,
  openReportPageLabel,
  reportFailedHintText,
} from '../filing';
import {
  answerFor,
  checkFails,
  checkStarts,
  cityServiceOf,
  contextFits,
  elsewhereNews,
  elsewhereOf,
  filedText,
  isSanFrancisco,
  lastYearLine,
  missingYear,
  noCheckLine,
  noLiveCheck,
  noReportText,
  offersReport,
  pickerSourceText,
  placeKnown,
  resultPlan,
  routeCityId,
  routeTexts,
  routedName,
  serviceCategoryText,
  serviceWhyText,
  withRoute,
} from '../cityService';
import { IdentifyRequest, handedOff } from '../handoff';
import { languageName } from '../languages';
import { noLatePress } from '../latePress';
import { warnAway } from '../lateWarning';
import { NewReport, convex } from '../live';
import { LocationSource, SOURCE_LABEL } from '../location';
import { onMap } from '../mapSave';
import { discardPhoto, endFlow, finishPhoto, holdPhoto, preparePhoto } from '../photo';
import { sanFranciscoDate } from '../place';
import { useReduceMotion } from '../reduceMotion';
import { revealOffset } from '../scroll';
import { hairline, radius, space, themed, useTheme } from '../theme';

type Duplicate = 'confirm' | 'file' | null;

type MapSave = { state: SaveState; heard: boolean; run: SaveRun | null };

type ContextState = 'idle' | 'loading' | 'ready' | 'none' | 'error' | 'skipped';

type Timing = { started: number; prepared: number | null; failed: number | null; timedOut: boolean };

const NEARBY_RADIUS_M = 75;
const NEARBY_MAX = 5;
const STEP = 'Step\u00A02\u00A0of\u00A02';
const SF_FILE_HINT = 'We never file for you. Paste the report into sf311.org or the SF311 app.';
const SF_FAILED_HINT = 'Try again, or copy the details and file them on sf311.org yourself.';
const CHECKING_HINT = 'Checking open city reports nearby…';
const NO_REPORT_HINT = 'We never file for you.';
const SF_PICK_NOTE = 'The category decides who gets the report. Choose the closest one.';
const PICK_NOTE = 'The category names the problem in the text you copy. Choose the closest one.';
const COPY_DETAILS = 'Copy details for the city';
const COPY_DETAILS_COUNTY = 'Copy details for the county';
const COPY_DETAILS_NO_PLACE = 'Copy details';
const LOCATION_SOURCE_NAME: Record<LocationSource, string> = {
  photo: 'Photo GPS',
  gps: 'Phone location',
  typed: 'Typed address',
};

function clampNote(userNote: string, extras: string[]) {
  const extra = extras.join(' ');
  const room = NOTE_LIMIT - (extra ? extra.length + 1 : 0);
  const note = userNote.length > room ? `${userNote.slice(0, Math.max(0, room - 1))}…` : userNote;
  return [note, extra].filter(Boolean).join(' ').slice(0, NOTE_LIMIT);
}

function sentence(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function days(n: number) {
  const rounded = Math.max(1, Math.round(n));
  return `${rounded} ${rounded === 1 ? 'day' : 'days'}`;
}

function describeCategory(label: string, classification: Classification) {
  const candidate = classification.top_k.find((item) => item.label === label);
  const info = categoryInfo(label);
  return {
    name: candidate?.display_name ?? info?.display_name ?? label,
    agency: candidate?.agency ?? info?.primary_agency ?? null,
  };
}

function closest(reports: NearbyReport[]) {
  return reports.reduce<NearbyReport | null>(
    (best, item) => (!best || item.distance_m < best.distance_m ? item : best),
    null,
  );
}

function routeWhy(agency: string) {
  return `In San Francisco's own 311 history, this category usually goes to ${agencyUnit(agency) ?? agencyTitle(agency)}.`;
}

function placeText(address: string | undefined, location: GeoPoint | null) {
  const point = location ? `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}` : null;
  return address && point ? `${address} (${point})` : address || point || '';
}

function departmentLine(agency: string | null) {
  return agency ? `Usually handled by: ${agency}` : null;
}

function reportText(report: Report, categoryName: string, address: string | undefined, location: GeoPoint | null, line: string | null) {
  const where = placeText(address, location);
  return [
    report.title_en,
    '',
    report.description_en,
    '',
    `Category: ${categoryName}`,
    line,
    where ? `Location: ${where}` : null,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

function detailsText(
  category: { name: string; line: string | null },
  address: string | undefined,
  location: GeoPoint | null,
  note: string | undefined,
) {
  const where = placeText(address, location);
  return [
    `Category: ${category.name}`,
    category.line,
    where ? `Location: ${where}` : null,
    note ? `Note: ${note}` : null,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

function reportFailure(e: unknown) {
  if (e instanceof ApiError && e.status === 503) {
    return "The report writer isn't available right now.";
  }
  if (e instanceof ApiError && e.status === 429) {
    return 'Too many reports right now. Try again later, or copy the details below.';
  }
  return e instanceof Error ? e.message : String(e);
}

function mapDraft(
  report: Report,
  classification: Classification,
  selected: string,
  location: GeoPoint,
  source: LocationSource,
  context: CityContext | null,
): NewReport {
  const top = classification.top_k[0];
  const reported = classification.top_k.find((candidate) => candidate.label === report.category);
  return {
    category: report.category,
    display_name: categoryInfo(report.category)?.display_name ?? reported?.display_name ?? report.category,
    agency: report.agency,
    lat: location.lat,
    lng: location.lng,
    address: null,
    location_source: source,
    language: report.language,
    title_en: '',
    model_label: top.label,
    submitted_label: selected,
    confidence: top.prob,
    chosen_by: !classification.abstain && selected === top.label ? 'model' : 'resident',
    agrees_with_classifier: report.category === selected,
    model_version: usingMock ? 'mock' : classification.model_version,
    ...(context?.nearby_checked ? { city_open_nearby: context.nearby_open.length } : {}),
  };
}

function goBack() {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.navigate('/');
  }
}

function CopyButton({ text, label, primary }: { text: string; label: string; primary?: boolean }) {
  const styles = useStyles();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    await Clipboard.setStringAsync(text);
    setCopied(true);
    if (Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility('Copied');
    }
  }

  const shown = copied ? 'Copied' : label;
  return primary ? (
    <PrimaryButton label={shown} onPress={copy} accessibilityLabel={copied ? `Copied. ${label}` : label} />
  ) : (
    <SecondaryButton
      label={shown}
      onPress={copy}
      icon={copied ? 'check' : undefined}
      accessibilityLabel={copied ? `Copied. ${label}` : label}
      style={styles.cell}
    />
  );
}

function OpenSf311() {
  return <OpenFiling label="Open sf311.org" url="https://sf311.org" />;
}

function OpenFiling({ label, url }: { label: string; url: string }) {
  const styles = useStyles();
  return (
    <SecondaryButton
      label={label}
      accessibilityRole="link"
      tinted
      icon="arrowUpRight"
      onPress={() => Linking.openURL(url)}
      style={styles.cell}
    />
  );
}

function CallFiling({ label, name, caption, tel }: { label: string; name: string; caption: string; tel: string }) {
  const styles = useStyles();
  return (
    <View>
      <TextLink label={label} accessibilityLabel={name} accessibilityRole="link" onPress={() => Linking.openURL(tel)} style={styles.callText} />
      <Text style={styles.callCaption} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {caption}
      </Text>
    </View>
  );
}

const SPEECH_AFTER_FOCUS_MS = 500;
const WARNING_HOLD_MS = 1000;

type FocusTarget = 'heading' | 'more' | 'report' | 'checking' | 'duplicate' | 'retry' | 'noCheck' | 'fault' | 'route';

function ReportCard({ report, titleRef }: { report: Report; titleRef: ComponentProps<typeof Text>['ref'] }) {
  const styles = useStyles();
  const { type } = useTheme();
  const [showEnglish, setShowEnglish] = useState(false);
  const translated = report.language !== 'en';

  if (report.emergency) {
    return (
      <FaultCard
        titleRef={titleRef}
        titleLabel={emergencyText()}
        kicker="Possible emergency"
        title="This looks dangerous. Call 911."
        lead={<DestructiveButton label="Call 911" height={56} {...noLatePress(() => Linking.openURL('tel:911').catch(() => {}))} />}
        body={report.description}
        bodyLanguage={report.language}
      />
    );
  }

  return (
    <View style={styles.report}>
      <SectionHead left={`Your report in ${languageName(report.language)}`} />
      <Card style={styles.reportCard}>
        <LangText ref={titleRef} lang={report.language} heading style={type.category}>{report.title}</LangText>
        <LangText lang={report.language} style={type.body}>{report.description}</LangText>
        <LangText lang={report.language} style={type.note}>{report.next_steps}</LangText>
        {usingMock ? null : <Text style={type.footnote}>Written by Claude (AI)</Text>}
        {translated ? (
          <TextLink
            label={`${showEnglish ? 'Hide' : 'Show'} the English copy for the city`}
            onPress={() => setShowEnglish((value) => !value)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showEnglish }}
          />
        ) : null}
        {translated && showEnglish ? (
          <View style={styles.english}>
            <Text style={[type.body, styles.strong]}>{report.title_en}</Text>
            <Text style={type.body}>{report.description_en}</Text>
          </View>
        ) : null}
      </Card>
    </View>
  );
}

export default function ResultScreen() {
  const { handoff } = useLocalSearchParams<{ handoff?: string }>();
  return <Loaded key={handoff} token={handoff} />;
}

function Loaded({ token }: { token: string | undefined }) {
  const styles = useStyles();
  const [input] = useState(() => handedOff(token));
  if (!input) {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
        <ResultBar onBack={goBack} />
        <EmptyState icon="camera" title="Photo no longer loaded" message="Go back and choose or take the photo again." />
      </SafeAreaView>
    );
  }
  return <Result input={input} />;
}

function Result({ input }: { input: IdentifyRequest }) {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const photoUri = input.uri;
  const location: GeoPoint | null =
    input.lat !== undefined && input.lng !== undefined ? { lat: input.lat, lng: input.lng } : null;

  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [classification, setClassification] = useState<Classification | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [timing, setTiming] = useState<Timing>({ started: Date.now(), prepared: null, failed: null, timedOut: false });
  const [selected, setSelected] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [context, setContext] = useState<CityContext | null>(null);
  const [contextState, setContextState] = useState<ContextState>('idle');
  const [contextError, setContextError] = useState<string | null>(null);
  const [contextAttempt, setContextAttempt] = useState(0);
  const [classifyAttempt, setClassifyAttempt] = useState(0);
  const [duplicate, setDuplicate] = useState<Duplicate>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [reportFor, setReportFor] = useState<string | null>(null);
  const [mapSaves, setMapSaves] = useState<ReadonlyMap<Report, MapSave>>(() => new Map());
  const [reportState, setReportState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [reportError, setReportError] = useState<string | null>(null);
  const [notYetLine, setNotYetLine] = useState<string | null>(null);
  const [refused, setRefused] = useState<'place' | 'city' | null>(null);
  const reportRequest = useRef(0);
  const warned = useRef(false);
  const justWarned = useRef(false);
  const unseen = useRef<Report | null>(null);
  const warningGiven = useRef(false);
  const focused = useIsFocused();
  const onScreen = useRef(true);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const viewportHeight = useRef(0);
  const contentHeight = useRef(0);
  const emergencyTop = useRef<number | null>(null);
  const reveal = useRef({ layout: false, size: false, done: false });
  const reduceMotion = useReduceMotion();
  const heading = useRef<ComponentRef<typeof Text>>(null);
  const reportTitle = useRef<ComponentRef<typeof Text>>(null);
  const firstMore = useRef<ComponentRef<typeof View>>(null);
  const checkingText = useRef<ComponentRef<typeof Text>>(null);
  const noCheckMessage = useRef<ComponentRef<typeof Text>>(null);
  const faultLine = useRef<ComponentRef<typeof Text>>(null);
  const routeName = useRef<ComponentRef<typeof Text>>(null);
  const duplicateRow = useRef<ComponentRef<typeof View>>(null);
  const retryLink = useRef<HostInstance>(null);
  const retrying = useRef(false);
  const pendingSpeech = useRef<string[] | null>(null);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useRef(true);
  const [focusRequest, setFocusRequest] = useState<{ target: FocusTarget } | null>(null);
  const pickerOpen = useRef(false);
  const reportNews = useRef<string | null>(null);
  const reportFailed = useRef<string | null>(null);

  useEffect(() => {
    pickerOpen.current = picking;
  }, [picking]);

  useEffect(() => {
    onScreen.current = focused;
  }, [focused]);

  useEffect(
    () => () => {
      if (unseen.current) {
        unseen.current = null;
        warnAway();
      }
    },
    [],
  );

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      clearTimeout(focusTimer.current);
      pendingSpeech.current = null;
    };
  }, []);

  useEffect(() => {
    if (!focusRequest) {
      return;
    }
    const { target } = focusRequest;
    focusTimer.current = setTimeout(() => {
      const ref = { heading, more: firstMore, report: reportTitle, checking: checkingText, duplicate: duplicateRow, retry: retryLink, noCheck: noCheckMessage, fault: faultLine, route: routeName }[target];
      moveFocus(ref.current);
      if (target === 'report' && ref.current && AppState.currentState === 'active') {
        warningGiven.current = true;
      }
      focusTimer.current = setTimeout(() => {
        const said = pendingSpeech.current ?? [];
        pendingSpeech.current = null;
        for (const line of said) {
          announce(line);
        }
      }, SPEECH_AFTER_FOCUS_MS);
    }, FOCUS_DELAY_MS);
    return () => clearTimeout(focusTimer.current);
  }, [focusRequest]);

  function focusSoon(target: FocusTarget, speech: string[] = []) {
    if (!live.current) {
      return;
    }
    clearTimeout(focusTimer.current);
    pendingSpeech.current = [...(pendingSpeech.current ?? []), ...speech];
    setFocusRequest({ target });
  }

  function say(text: string) {
    if (!live.current) {
      return;
    }
    if (pendingSpeech.current) {
      pendingSpeech.current.push(text);
    } else {
      announce(text);
    }
  }

  function tell(news: CheckNews) {
    if (warned.current) {
      return;
    }
    if (news.focus) {
      focusSoon(news.focus, news.speech);
    } else {
      news.speech.forEach(say);
    }
  }

  function revealEmergency(seen: 'layout' | 'size') {
    if (!report?.emergency || reveal.current.done) {
      return;
    }
    reveal.current[seen] = true;
    if (emergencyTop.current === null) {
      return;
    }
    scroller.current?.scrollTo({ y: revealOffset(emergencyTop.current, contentHeight.current, viewportHeight.current), animated: !reduceMotion });
    reveal.current.done = reveal.current.layout && reveal.current.size;
  }

  useEffect(() => {
    focusSoon('heading');
  }, []);

  const resizedUri = useRef<string | null>(null);
  const classified = useRef(false);
  useEffect(() => {
    holdPhoto(photoUri);
    return () => endFlow(photoUri, resizedUri.current, classified.current);
  }, []);

  const classifying = !classification && !error;
  const elapsed = useElapsed(timing.started, classifying);

  useEffect(() => {
    let cancelled = false;
    const started = Date.now();
    setTiming({ started, prepared: null, failed: null, timedOut: false });
    (async () => {
      try {
        const prepared = await preparePhoto(photoUri, input.key);
        if (cancelled) {
          discardPhoto(prepared.uri);
          return;
        }
        discardPhoto(resizedUri.current);
        resizedUri.current = prepared.uri;
        setTiming((current) => ({ ...current, prepared: Date.now() }));
        const result = await api.classify(prepared, location);
        if (cancelled) {
          return;
        }
        classified.current = true;
        finishPhoto(photoUri);
        setPhoto(prepared);
        setClassification(result);
        if (result.abstain) {
          setSelected(null);
          setPending(null);
          setPicking(true);
          focusSoon('heading', [abstainText()]);
        } else {
          setSelected(result.top_k[0].label);
          setPicking(false);
          const top = result.top_k[0];
          const { name, agency } = describeCategory(top.label, result);
          focusSoon('heading', [classificationText(name, top.prob, routedName(location, agency))]);
        }
      } catch (e) {
        if (!cancelled) {
          setTiming((current) => ({ ...current, failed: Date.now(), timedOut: e instanceof TimeoutError }));
          setError((e instanceof Error ? e.message : String(e)) || "Couldn't identify this photo.");
          focusSoon('heading', [classifyFailedText(e instanceof TimeoutError)]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [photoUri, classifyAttempt]);

  useEffect(() => {
    if (reportState !== 'error' || warned.current) {
      return;
    }
    const line = notYetLine ?? reportFailedText(reportError);
    if (pickerOpen.current) {
      reportFailed.current = line;
    } else if (notYetLine) {
      focusSoon('fault');
    } else {
      say(line);
    }
  }, [reportState]);

  useEffect(() => {
    setContext(null);
    setContextError(null);
    setDuplicate(null);
    if (!selected || !location) {
      setContextState('idle');
      return;
    }
    const retry = retrying.current;
    retrying.current = false;
    setContextState('loading');
    const lost = refused === 'place';
    tell(lost ? placeNews('finding', retry) : checkStarts(location, NEARBY_RADIUS_M, retry));
    let cancelled = false;
    api
      .context(selected, location)
      .then((result) => {
        if (!cancelled) {
          const fits = contextFits(result, location);
          const known = fits ? answerFor(result) : null;
          setContext(known);
          const unavailable = (failed: boolean) => (!refused && offersReport(known, location) ? null : noReportText(known, location, failed));
          const settle = (news: CheckNews) => tell(withRoute(news, known, location, () => (classification ? describeCategory(selected, classification).agency : null)));
          if (fits && noLiveCheck(result)) {
            setContextError(null);
            setContextState('none');
            const elsewhere = elsewhereNews(result, location);
            if (elsewhere) {
              tell(elsewhere);
            } else {
              settle(checkNews({ state: 'none', line: noCheckLine(result, location) }, NEARBY_RADIUS_M, retry, unavailable(false)));
            }
          } else if (!fits || result.nearby_checked === false) {
            setContextError(null);
            setContextState('error');
            settle(lost && !known?.jurisdiction ? placeNews('lost', retry) : checkFails(known, location, NEARBY_RADIUS_M, retry, !!refused));
          } else {
            setContextState('ready');
            settle(
              checkNews(
                { state: 'ready', count: result.nearby_open.length, capped: result.nearby_open.length >= NEARBY_MAX, note: lastYearLine(result) },
                NEARBY_RADIUS_M,
                retry,
                unavailable(false),
              ),
            );
          }
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setContextError(e instanceof Error ? e.message : String(e));
          setContextState('error');
          tell(lost ? placeNews('lost', retry) : checkFails(null, location, NEARBY_RADIUS_M, retry, !!refused));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selected, contextAttempt]);

  function dropReport() {
    reportRequest.current += 1;
    warned.current = false;
    setReport(null);
    emergencyTop.current = null;
    reveal.current = { layout: false, size: false, done: false };
    setReportState('idle');
    setReportError(null);
  }

  function sayWarning() {
    warningGiven.current = false;
    pendingSpeech.current = null;
    focusSoon('report');
  }

  function showEmergency(written: Report, label: string, id: number) {
    if (!live.current || !onScreen.current) {
      if (id === reportRequest.current) {
        setReportState('idle');
      }
      warnAway();
      return;
    }
    if (warned.current && !pickerOpen.current) {
      return;
    }
    dropReport();
    warned.current = true;
    unseen.current = written;
    justWarned.current = true;
    setTimeout(() => {
      justWarned.current = false;
    }, WARNING_HOLD_MS);
    setReportFor(label);
    setReport(written);
    setPicking(false);
    sayWarning();
  }

  const warningShown = !!report?.emergency;
  useEffect(() => {
    if (!warningShown) {
      return;
    }
    const back = BackHandler.addEventListener('hardwareBackPress', () => justWarned.current);
    return () => back.remove();
  }, [warningShown]);

  useEffect(() => {
    if (!report || unseen.current !== report) {
      return;
    }
    if (!focused) {
      unseen.current = null;
      dropReport();
      warnAway();
      return;
    }
    if (picking) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unheard = false;
    const look = () => {
      clearTimeout(timer);
      if (AppState.currentState !== 'active') {
        unheard = !warningGiven.current;
        return;
      }
      if (unheard) {
        unheard = false;
        sayWarning();
      }
      timer = setTimeout(() => {
        unseen.current = null;
      }, WARNING_HOLD_MS);
    };
    look();
    const watch = AppState.addEventListener('change', look);
    return () => {
      clearTimeout(timer);
      watch.remove();
    };
  }, [report, focused, picking]);

  async function writeReport() {
    if (!photo || !classification || !selected || justWarned.current) {
      return;
    }
    const extras: string[] = [];
    if (!location && input.address) {
      extras.push(`Location: ${input.address}.`);
    }
    const nearest = closest(context?.nearby_open ?? []);
    if (duplicate === 'confirm' && nearest) {
      extras.push(`Also seen on ${sanFranciscoDate()}. Same problem as open case ${nearest.service_request_id}.`);
    }
    if (contextState === 'skipped') {
      extras.push('Not checked against open city reports.');
    }
    const userNote = clampNote(input.note, extras);
    const request: ReportRequest = {
      image_b64: photo.base64,
      media_type: 'image/jpeg',
      classification,
      chosen_label: selected,
      language: input.language,
      location: location ? { ...location, address: input.address || null } : null,
      user_note: userNote || null,
    };
    const id = ++reportRequest.current;
    reportNews.current = null;
    reportFailed.current = null;
    setReportState('loading');
    setReportError(null);
    say(writingReportText(languageName(input.language)));
    try {
      const written = await api.report(request);
      if (written.emergency) {
        showEmergency(written, selected, id);
      } else if (id === reportRequest.current) {
        setReportFor(selected);
        setReport(written);
        setReportState('idle');
        const news = reportWrittenText(languageName(written.language));
        if (pickerOpen.current) {
          reportNews.current = news;
        } else {
          focusSoon('report', [news]);
        }
      }
    } catch (e) {
      if (id === reportRequest.current) {
        const notYet = e instanceof ApiError && e.code === 'not_yet';
        const unsure = !!location && !plan && !city?.jurisdiction;
        setReportError(reportFailure(e));
        setNotYetLine(notYet ? (unsure ? writerOffHereText() : noReportText(city, location, false, selected)) : null);
        if (notYet) {
          setRefused(unsure ? 'place' : 'city');
        }
        setReportState('error');
      }
    }
  }

  function retryCheck() {
    if (justWarned.current) {
      return;
    }
    dropReport();
    retrying.current = true;
    setContextAttempt((n) => n + 1);
  }

  function retryClassify() {
    setError(null);
    setClassification(null);
    setClassifyAttempt((n) => n + 1);
    focusSoon('heading');
  }

  function openPicker() {
    if (justWarned.current) {
      return;
    }
    setPending(selected);
    setShowAll(!!selected && !classification?.top_k.some((candidate) => candidate.label === selected));
    setPicking(true);
    focusSoon('heading');
  }

  function usePick() {
    if (!pending || justWarned.current) {
      return;
    }
    const changed = pending !== selected;
    if (changed) {
      dropReport();
      setSelected(pending);
    }
    closePicker(changed);
  }

  function closePicker(changed = false) {
    if (justWarned.current) {
      return;
    }
    reveal.current = { layout: false, size: false, done: false };
    setPicking(false);
    const news = reportNews.current;
    reportNews.current = null;
    const failed = reportFailed.current;
    reportFailed.current = null;
    const kept = changed ? null : report;
    if (kept?.emergency) {
      sayWarning();
      return;
    }
    if (kept && news) {
      focusSoon('report', [news]);
      return;
    }
    focusSoon('heading', !changed && failed ? [failed] : []);
  }

  function showMore() {
    if (justWarned.current) {
      return;
    }
    setShowAll(true);
    focusSoon('more');
  }

  function leave() {
    if (!justWarned.current) {
      goBack();
    }
  }

  usePreventRemove(picking && selected !== null, () => closePicker());

  const source = input.source ?? (location ? 'gps' : 'typed');
  const accuracy = input.accuracy ?? null;
  const where = input.address || (location ? placeText(undefined, location) : null);
  const placeLine = where
    ? `${where}${accuracy ? `, ±${shownMeters(accuracy)}` : ''}, ${SOURCE_LABEL[source]}`
    : 'No location';
  const failedAfter = timing.failed ? timing.failed - timing.started : 0;
  const timedOut = timing.timedOut;
  const time = classifying
    ? clock(elapsed)
    : error
      ? clock(failedAfter)
      : stamp(new Date(timing.started));
  const timeColor = classifying ? colors.accentText : error ? colors.danger : undefined;
  const stepLine = (
    <View style={[styles.stepLine, classifying || error ? null : styles.stepAbove]}>
      <Label>{STEP}</Label>
      <Text style={[styles.time, timeColor ? { color: timeColor } : null]}>{time}</Text>
    </View>
  );

  const shell = (body: ReactNode) => (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <ResultBar onBack={leave} />
      {usingMock ? (
        <Label color={colors.accentText} style={styles.mock}>
          Mock data: no model or Claude call
        </Label>
      ) : null}
      {body}
    </SafeAreaView>
  );

  const locationStep: Step = location
    ? { label: `Location: ${SOURCE_LABEL[source]}${accuracy ? `, ±${shownMeters(accuracy)}` : ''}`, state: 'done' }
    : { label: 'Location: typed address, no map point', state: 'done' };

  if (classifying || error) {
    const prepMs = timing.prepared ? timing.prepared - timing.started : null;
    const modelMs = timing.prepared ? (error ? (timing.failed ?? Date.now()) : Date.now()) - timing.prepared : null;
    const after: Step['state'] = error ? 'skipped' : 'waiting';
    const steps: Step[] = [
      { label: 'Photo prepared', state: timing.prepared ? 'done' : error ? 'failed' : 'running', ms: prepMs },
      locationStep,
      {
        label: !timing.prepared
          ? 'Image model'
          : error
            ? timedOut
              ? 'Image model: no response'
              : 'Image model: error'
            : 'Image model: classifying',
        state: !timing.prepared ? (error ? 'skipped' : 'waiting') : error ? 'failed' : 'running',
        ms: modelMs,
      },
      placeKnown(null, location)
        ? {
            label: `Open city reports within ${shownMeters(NEARBY_RADIUS_M)}`,
            state: location ? after : 'skipped',
            note: location ? undefined : 'no map point',
          }
        : { label: 'City or county', state: after },
      { label: 'Claude writes the report, where Fixline can', state: after, note: error ? undefined : 'when you ask' },
    ];

    if (error) {
      return shell(
        <ScrollView key="classify-error" style={styles.grow} contentContainerStyle={styles.body}>
          {stepLine}
          <FaultCard
            titleRef={heading}
            kicker={`${timedOut ? 'Timed out' : 'Failed'}, attempt ${classifyAttempt + 1}`}
            title={timedOut ? 'Classification timed out' : "Couldn't identify this photo"}
            body={
              timedOut
                ? `The image model didn't answer within ${CLASSIFY_TIMEOUT_MS / 1000} seconds. Your photo, location and note are still here.`
                : `${error} Your photo, location and note are still here.`
            }
          />
          <PipelineLog steps={steps} />
          <View style={styles.footer}>
            <PrimaryButton label="Retry" icon="retry" onPress={retryClassify} />
            <SecondaryButton label="Back to the photo" onPress={goBack} />
          </View>
        </ScrollView>,
      );
    }

    return shell(
      <ScrollView key="classify-loading" style={styles.grow} contentContainerStyle={styles.body}>
        {stepLine}
        <View style={styles.identRow}>
          <Thumb uri={photoUri} />
          <View style={styles.grow}>
            <Text ref={heading} style={type.category}>Identifying…</Text>
            <Text style={type.small}>{placeLine}</Text>
          </View>
        </View>
        <RoutedSkeleton />
        <PipelineLog steps={steps} right={usingMock ? undefined : `Times out at ${CLASSIFY_TIMEOUT_MS / 1000} s`} />
        <View style={styles.footer}>
          <SecondaryButton label="Cancel" onPress={goBack} />
        </View>
      </ScrollView>,
    );
  }

  if (!classification) {
    return null;
  }

  const top = classification.top_k[0];
  const floor = classification.abstain_threshold.toFixed(2);
  const checked = report && reportFor === selected ? report : null;
  const city = checked?.jurisdiction ? checked : context;
  const plan = resultPlan(city, location);
  const cityId = routeCityId(city, location);
  const service = cityServiceOf(cityId);
  const lost = refused === 'place' && !city?.jurisdiction;
  const sf = !lost && isSanFrancisco(city, location);
  const placed = !lost && placeKnown(city, location);

  if (picking) {
    const suggested = new Set(classification.top_k.map((candidate) => candidate.label));
    const others = ALL_CATEGORIES.filter((category) => !suggested.has(category.label));
    const pendingInfo = pending ? describeCategory(pending, classification) : null;
    return shell(
      <ScrollView key="pick" style={styles.grow} contentContainerStyle={styles.scroll}>
        {stepLine}
        <View style={styles.pickHead}>
          {classification.abstain ? (
            <View style={styles.inline}>
              <Icon name="info" size={16} color={colors.accentText} />
              <Label color={colors.accentText}>Below {floor}: the model isn't sure</Label>
            </View>
          ) : (
            <Label>Change category</Label>
          )}
          <Text ref={heading} accessibilityRole="header" style={type.heading}>What is this?</Text>
          <Text style={type.note}>{sf ? SF_PICK_NOTE : PICK_NOTE}</Text>
        </View>
        <View style={styles.options}>
          <View accessibilityRole="radiogroup" collapsable={false}>
            {classification.top_k.map((candidate) => (
              <CategoryOption
                key={candidate.label}
                option={{
                  id: candidate.label,
                  label: candidate.display_name,
                  source: 'Image model',
                  confidence: candidate.prob.toFixed(2),
                }}
                selected={pending === candidate.label}
                onPress={() => setPending(candidate.label)}
              />
            ))}
            {showAll
              ? others.map((category, index) => (
                  <CategoryOption
                    key={category.label}
                    optionRef={index === 0 ? firstMore : undefined}
                    option={{
                      id: category.label,
                      label: category.display_name,
                      source: service ? pickerSourceText(service, category.label) : sf ? `Usually ${agencyTitle(category.primary_agency)}` : groupName(groupOf(category.label)),
                      confidence: '',
                    }}
                    selected={pending === category.label}
                    onPress={() => setPending(category.label)}
                  />
                ))
              : null}
          </View>
          {showAll ? null : (
            <CategoryOption
              option={{
                id: 'more',
                label: 'Something else',
                source: `See all ${CATEGORY_COUNT} categories`,
                confidence: '',
              }}
              selected={false}
              action
              onPress={showMore}
            />
          )}
        </View>
        {pending && service && plan ? (
          <RoutedCard
            label="Routes to"
            right={pending === top.label ? 'Model pick' : 'Your pick'}
            name={plan.place}
            detail={null}
            group={groupOf(pending)}
            why={serviceWhyText(service, pending)}
          />
        ) : pending && pendingInfo?.agency && sf ? (
          <RoutedCard
            label="Routes to"
            right={pending === top.label ? 'Model pick' : 'Your pick'}
            name={agencyTitle(pendingInfo.agency)}
            detail={agencyUnit(pendingInfo.agency)}
            group={groupOf(pending)}
            why={routeWhy(pendingInfo.agency)}
          />
        ) : null}
        <View style={styles.footer}>
          <PrimaryButton
            label="Use this category"
            onPress={usePick}
            disabled={!pending}
            accessibilityHint={pending ? undefined : 'Pick a category above first'}
          />
          {selected ? <SecondaryButton label="Cancel" onPress={() => closePicker()} /> : null}
          {!pending ? <Text style={[type.small, styles.center]}>Pick the closest category above.</Text> : null}
        </View>
      </ScrollView>,
    );
  }

  if (!selected) {
    return null;
  }

  const chosen = describeCategory(selected, classification);
  const chosenCandidate = classification.top_k.find((candidate) => candidate.label === selected) ?? null;
  const byModel = !classification.abstain && selected === top.label;
  const nearby = context?.nearby_open ?? [];
  const nearest = closest(nearby);
  const newest = nearby[0];
  const hasDuplicate = nearby.length > 0;
  const lastYear = context ? lastYearLine(context) : null;
  const missing = context ? missingYear(context) : null;
  const contextSettled = !location || contextState === 'ready' || contextState === 'none' || contextState === 'skipped';
  const canWrite = contextSettled && (!hasDuplicate || duplicate !== null);
  const canReport = !refused && offersReport(context, location);
  const checking = !context && (contextState === 'idle' || contextState === 'loading');
  const notCityIssue = report?.category === 'not_a_311_issue';
  const knownReportLabel =
    !!report && (!!categoryInfo(report.category) || classification.top_k.some((item) => item.label === report.category));
  const reportName = report && knownReportLabel ? describeCategory(report.category, classification).name : null;
  const claudeSaid = notCityIssue ? 'not a city issue' : (reportName ?? report?.category ?? '').toLowerCase();
  const englishCopy = !!report && report.language !== 'en';
  const group = plan ? (city?.request_type?.authority_group ?? groupOf(selected)) : groupOf(selected);
  const routeLabel = checked && city === checked ? checked.category : selected;
  const elsewhere = elsewhereOf(city);
  const route = plan ? routeTexts(plan, city?.jurisdiction ?? (cityId ? { id: cityId } : null), city?.request_type, routeLabel) : null;
  const mapped = !!report && onMap(report.category);
  const fileHint = plan ? fileHintText(plan) : sf ? SF_FILE_HINT : NO_REPORT_HINT;
  const failedHint = plan ? reportFailedHintText(plan) : sf ? SF_FAILED_HINT : '';
  const noReportLine = lost ? writerOffHereText() : checking && placed ? CHECKING_HINT : noReportText(city, location, contextState === 'error' && !missing && !refused, selected);
  const copyLabel = !placed || plan?.outside ? COPY_DETAILS_NO_PLACE : elsewhere === 'county' ? COPY_DETAILS_COUNTY : COPY_DETAILS;
  const details = detailsText(
    {
      name: chosen.name,
      line: service ? serviceCategoryText(service, selected) : plan ? departmentLine(city?.request_type?.department ?? null) : sf ? departmentLine(chosen.agency) : null,
    },
    input.address,
    location,
    input.note,
  );
  const filingLink = plan ? (
    plan.url ? (
      <OpenFiling label={elsewhere ? openReportPageLabel(plan) : openFilingLabel(plan)} url={plan.url} />
    ) : null
  ) : sf ? (
    <OpenSf311 />
  ) : null;
  const callLink =
    plan?.tel && plan.phoneLabel ? (
      <CallFiling label={callFilingLabel(plan)} name={callFilingName(plan)} caption={plan.phoneLabel} tel={plan.tel} />
    ) : null;

  const evidence: Evidence[] = [
    { key: 'Category', value: chosen.name, detail: byModel ? 'image model' : 'your pick', mark: '✓' },
    chosenCandidate
      ? {
          key: 'Confidence',
          value: chosenCandidate.prob.toFixed(2),
          detail: chosenCandidate.prob >= classification.abstain_threshold ? `≥ ${floor} floor` : `below ${floor} floor`,
          mark: chosenCandidate.prob >= classification.abstain_threshold ? '✓' : '–',
        }
      : { key: 'Confidence', value: 'n/a', detail: "not in the model's top 3", mark: '–' },
    checked
      ? usingMock
        ? { key: 'Cross-check', value: 'Mock', detail: 'no Claude call', mark: '–' }
        : checked.category === selected
          ? { key: 'Cross-check', value: 'Agree', detail: `Claude: ${claudeSaid}`, mark: '✓' }
          : { key: 'Cross-check', value: 'Changed', detail: `Claude: ${claudeSaid}`, mark: '–' }
      : canReport && !report
        ? { key: 'Cross-check', value: 'Pending', detail: 'Claude checks it when writing', mark: '…' }
        : { key: 'Cross-check', value: 'Not run', detail: 'Claude checks only when it writes a report', mark: '–' },
    selected === top.label
      ? {
          key: 'Override',
          value: 'None',
          detail: byModel ? 'you kept the model pick' : "you confirmed the model's top guess",
          mark: '–',
        }
      : { key: 'Override', value: 'Yes', detail: `model's top guess: ${top.display_name.toLowerCase()}`, mark: '✓' },
    location
      ? {
          key: 'Location',
          value: LOCATION_SOURCE_NAME[source],
          detail: accuracy ? `±${shownMeters(accuracy)}` : (input.address ?? ''),
          mark: '✓',
        }
      : { key: 'Location', value: 'Text only', detail: 'no map point', mark: '–' },
  ];

  const hint =
    reportState === 'loading'
      ? `Claude is writing it in ${languageName(input.language)}…`
      : !location
        ? 'No map point, so open city reports were not checked.'
        : checking
          ? CHECKING_HINT
          : contextState === 'error'
            ? 'Tick the box above to file without the check.'
            : contextState === 'skipped'
              ? 'Duplicate check skipped. This may already be open with the city.'
              : hasDuplicate && !duplicate
                ? 'Say whether yours is the same issue first.'
                : `Claude writes it in ${languageName(input.language)}, with an English copy for the city.`;

  return shell(
    <ScrollView
      ref={scroller}
      key="report"
      style={styles.grow}
      contentContainerStyle={styles.scroll}
      onLayout={(event) => {
        viewportHeight.current = event.nativeEvent.layout.height;
      }}
      onContentSizeChange={(_, height) => {
        contentHeight.current = height;
        revealEmergency('size');
      }}
    >
      {stepLine}
      <CategoryHeader
        titleRef={heading}
        uri={photoUri}
        name={chosen.name}
        confidence={chosenCandidate ? chosenCandidate.prob : null}
        threshold={classification.abstain_threshold}
        place={where}
      />
      {plan ? (
        <RoutedCard nameRef={routeName} name={plan.place} detail={route?.detail} group={group} why={route?.why} />
      ) : !placed ? (
        <RoutedCard nameRef={routeName} name={contextState === 'idle' || contextState === 'loading' ? findingPlaceText() : placeLostName()} group={group} />
      ) : chosen.agency ? (
        <RoutedCard
          name={agencyTitle(chosen.agency)}
          detail={agencyUnit(chosen.agency)}
          group={group}
          why={routeWhy(chosen.agency)}
          agency={chosen.agency}
        />
      ) : null}
      {plan && elsewhere && city?.jurisdiction?.near_boundary ? (
        <Text style={[type.note, styles.near]}>{nearBoundaryText(plan.place)}</Text>
      ) : null}

      {location && placed && checking && contextState === 'loading' ? (
        <GroupedList style={styles.check}>
          <View style={styles.dupLoading}>
            <ActivityIndicator color={colors.textMuted} />
            <Text ref={checkingText} style={type.bodyMuted}>Checking open city reports within {shownMeters(NEARBY_RADIUS_M)}…</Text>
          </View>
        </GroupedList>
      ) : null}

      {location && context && (contextState === 'ready' || contextState === 'none' || context.fix_time) ? (
        <GroupedList style={styles.check}>
          {contextState === 'ready' ? (
            <DuplicateRow
              rowRef={duplicateRow}
              count={nearby.length}
              capped={nearby.length >= NEARBY_MAX}
              radius={NEARBY_RADIUS_M}
              detail={
                nearest && newest
                  ? `${nearby.length >= NEARBY_MAX ? `Closest of the ${NEARBY_MAX} newest` : 'Nearest'} ${shownMeters(Math.round(nearest.distance_m))}, newest filed ${lastYear ? monthDay(newest.requested_at) : `${filedText(newest)}, last 30 days`}`
                  : 'Same kind, last 30 days'
              }
              note={lastYear}
            />
          ) : null}
          {contextState === 'none' ? (
            <View style={styles.noCheck}>
              <Text ref={noCheckMessage} style={type.bodyMuted}>{noCheckLine(context, location)}</Text>
            </View>
          ) : null}
          {contextState === 'ready' && hasDuplicate && canReport ? (
            <View style={styles.dupChoice} accessibilityRole="radiogroup" collapsable={false}>
              <SecondaryButton
                label="Same issue, add mine"
                accessibilityRole="radio"
                selected={duplicate === 'confirm'}
                onPress={() => setDuplicate('confirm')}
                style={styles.cell}
              />
              <SecondaryButton
                label="Different, file anyway"
                accessibilityRole="radio"
                selected={duplicate === 'file'}
                onPress={() => setDuplicate('file')}
                style={styles.cell}
              />
            </View>
          ) : null}
          {context.fix_time ? (
            <View
              style={styles.fixRow}
              accessible
              accessibilityLabel={`Similar issues are typically fixed in about ${days(context.fix_time.median_days)}, most within ${days(context.fix_time.p75_days)}. ${context.fix_time.scope}`}
            >
              {contextState === 'ready' || contextState === 'none' ? <View style={styles.rule} /> : null}
              <View style={styles.fixText}>
                <Text style={styles.fixKey}>Usually fixed in about</Text>
                <Text style={type.footnote}>
                  Most within {days(context.fix_time.p75_days)}. {sentence(context.fix_time.scope)}
                </Text>
              </View>
              <Text style={styles.fixValue}>{days(context.fix_time.median_days)}</Text>
            </View>
          ) : null}
        </GroupedList>
      ) : null}

      {!placed && (contextState === 'error' || contextState === 'skipped') && !report && reportState !== 'loading' ? (
        <View style={styles.section}>
          <FaultCard
            compact
            kicker={placeLostTitle()}
            body={placeLostBody(contextError)}
            action={{ label: 'Try again', onPress: retryCheck }}
            actionRef={retryLink}
          />
        </View>
      ) : null}
      {location && placed && (contextState === 'error' || contextState === 'skipped') && !report && reportState !== 'loading' ? (
        <View style={styles.section}>
          <FaultCard
            compact
            kicker={missing ? 'Duplicate check incomplete' : 'Duplicate check failed'}
            body={
              missing
                ? missingRecordsText(missing)
                : `Couldn't check for open reports nearby${contextError ? ` (${contextError})` : ''}. Neighbors may already have reported this.`
            }
            bodyRef={missing ? noCheckMessage : undefined}
            action={missing ? undefined : { label: 'Retry check', onPress: retryCheck }}
            actionRef={retryLink}
          >
            {canReport ? (
              <AckBox
                checked={contextState === 'skipped'}
                onToggle={() => setContextState((state) => (state === 'skipped' ? 'error' : 'skipped'))}
                text="File without the check. I accept this may duplicate an open report."
              />
            ) : null}
          </FaultCard>
        </View>
      ) : null}
      {location && contextState === 'skipped' && (checked || reportState === 'loading') ? (
        <Text style={[type.small, styles.section]}>Written without the duplicate check.</Text>
      ) : null}

      <View style={styles.section}>
        <EvidenceTable rows={evidence} right={<TextLink label="Change" onPress={openPicker} accessibilityLabel="Change category" />} />
      </View>

      {report ? (
        <View
          key={report.emergency ? 'warning' : 'report'}
          style={styles.section}
          onLayout={(event) => {
            emergencyTop.current = event.nativeEvent.layout.y;
            revealEmergency('layout');
          }}
        >
          <ReportCard report={report} titleRef={reportTitle} />
        </View>
      ) : null}

      {reportState === 'error' ? (
        <View style={styles.section}>
          <FaultCard
            kicker="Couldn't write the report"
            bodyRef={faultLine}
            body={
              notYetLine ??
              `${reportError ?? ''} Your photo, category and choices are kept. ${failedHint}`.trim()
            }
          />
        </View>
      ) : null}

      <View style={styles.footer}>
        {report && !report.emergency ? (
          <>
            <CopyButton
              text={reportText(
                report,
                reportName ?? (notCityIssue ? 'Not a city issue' : chosen.name),
                input.address,
                location,
                service ? serviceCategoryText(service, report.category) : departmentLine(report.agency),
              )}
              label={englishCopy ? 'Copy English report for the city' : 'Copy report'}
              primary
            />
            {filingLink ? <View style={styles.grid}>{filingLink}</View> : null}
            {callLink}
            {convex && location && !notCityIssue && mapped ? (
              <View style={styles.grid}>
                <AddToMap
                  draft={mapDraft(report, classification, selected, location, source, context)}
                  filingName={plan?.name}
                  state={mapSaves.get(report)?.state ?? 'idle'}
                  heard={mapSaves.get(report)?.heard ?? false}
                  run={mapSaves.get(report)?.run ?? null}
                  onState={(next, run) =>
                    setMapSaves((saves) => new Map(saves).set(report, { state: next, heard: false, run }))
                  }
                  onHeard={() =>
                    setMapSaves((saves) => {
                      const saved = saves.get(report);
                      return saved && !saved.heard ? new Map(saves).set(report, { ...saved, heard: true }) : saves;
                    })
                  }
                  say={say}
                  style={styles.cell}
                />
              </View>
            ) : null}
            <Text style={[type.small, styles.center]}>
              {notCityIssue
                ? "This doesn't look like a city issue, so it isn't added to the map."
                : convex && !mapped
                  ? `${offMapText()} ${fileHint}`
                  : convex && !location
                    ? usingMock
                      ? `${mapNeedsServerText()} ${fileHint}`
                      : 'Add a location with a map point to put this on the live map.'
                    : fileHint}
            </Text>
          </>
        ) : !report && !canReport ? (
          <>
            {reportState === 'error' ? null : <Text style={type.bodyMuted}>{noReportLine}</Text>}
            <CopyButton text={details} label={copyLabel} primary />
            {filingLink ? <View style={styles.grid}>{filingLink}</View> : null}
            {callLink}
            <Text style={[type.small, styles.center]}>{NO_REPORT_HINT}</Text>
          </>
        ) : !report ? (
          <>
            <PrimaryButton
              label={reportState === 'error' ? 'Try again' : 'Write my report'}
              onPress={writeReport}
              disabled={!canWrite}
              loading={reportState === 'loading'}
              accessibilityHint={canWrite ? undefined : hint}
            />
            <Text style={[type.small, styles.center]}>{hint}</Text>
            <View style={styles.grid}>
              <CopyButton text={details} label={copyLabel} />
              {filingLink}
            </View>
            {callLink}
          </>
        ) : null}
      </View>
    </ScrollView>,
  );
}

const useStyles = themed(({ colors, type }) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    grow: { flex: 1 },
    mock: { paddingHorizontal: 16, paddingBottom: 4 },
    body: { flexGrow: 1, paddingTop: 8, paddingHorizontal: 16, gap: 16 },
    scroll: { flexGrow: 1, paddingTop: 8, paddingHorizontal: 16 },
    stepLine: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: space.md },
    stepAbove: { marginBottom: space.margin },
    time: { ...type.note, fontWeight: '500' },
    identRow: { flexDirection: 'row', gap: 12, alignItems: 'center' },
    inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    pickHead: { gap: 6, paddingBottom: 14 },
    options: {
      borderWidth: hairline,
      borderColor: colors.border,
      borderBottomWidth: 0,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      overflow: 'hidden',
      marginBottom: 16,
    },
    footer: { marginTop: 'auto', paddingTop: 16, paddingBottom: 14, gap: 10 },
    center: { textAlign: 'center' },
    section: { paddingTop: 20 },
    check: { marginTop: space.roomy },
    near: { paddingTop: space.sm },
    dupLoading: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 72, paddingHorizontal: space.roomy, paddingVertical: space.md },
    noCheck: { justifyContent: 'center', minHeight: 72, paddingHorizontal: space.roomy, paddingVertical: space.md },
    dupChoice: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: space.roomy, paddingBottom: space.md },
    fixRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: space.md,
      rowGap: space.xs,
      minHeight: 72,
      paddingVertical: space.md,
      paddingHorizontal: space.roomy,
    },
    rule: { position: 'absolute', top: 0, left: space.roomy, right: 0, height: hairline, backgroundColor: colors.border },
    fixText: { flex: 1, minWidth: 140, gap: 2 },
    fixKey: { ...type.bodyLarge },
    fixValue: { ...type.numeral },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    cell: { flexGrow: 1, flexBasis: 140 },
    callText: { alignSelf: 'center', textAlign: 'center' },
    callCaption: { ...type.footnote, textAlign: 'center' },
    report: { gap: 0 },
    reportCard: { padding: space.roomy, gap: space.sm },
    english: { borderTopWidth: hairline, borderTopColor: colors.border, paddingTop: 10, marginTop: 2, gap: 4 },
    strong: { fontWeight: '600' },
  }),
);
