import { useConvexConnectionState, useQuery } from 'convex/react';
import * as Location from 'expo-location';
import { type ErrorBoundaryProps, useIsFocused } from 'expo-router';
import { ComponentRef, RefObject, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  type HostInstance,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { CHROME_FONT_SCALE, Text } from '../../components/Text';
import { Icon } from '../../components/Icon';
import MapView, { Callout, Marker, Region } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AT_LEAST,
  areaLabel,
  demoKeyText,
  demoShareText,
  floorCount,
  legendLabel,
  mapFailedMessage,
  mapFailedText,
  mapFailedTitle,
  mapFreshText,
  mapLoadedText,
  mapOfflineMessage,
  mapOfflineText,
  mapOfflineTitle,
  mapStaleMessage,
  mapStaleText,
  mapStaleTitle,
  mapStillOfflineText,
  modeText,
  placeGoneText,
  reportTally,
  shownMeters,
  totalsNoun,
  zoomedText,
} from '../../a11yText';
import { followOpened, openCluster, roundCoord } from '../../clusterMatch';
import { ClusterCard } from '../../components/ClusterCard';
import { EmptyState } from '../../components/EmptyState';
import { announce } from '../../components/announce';
import { PinDot } from '../../components/PinDot';
import { PlaceList } from '../../components/PlaceList';
import { FOCUS_DELAY_MS, SecondaryButton, TextLink, moveFocus } from '../../components/ui';
import { ReportCluster, convex, listClusters } from '../../live';
import { HIDE_KEY, SHOW_KEY, chooseKey, keyShown, keyStacked } from '../../mapKey';
import {
  MERCATOR_EDGE,
  cardRoom,
  mapLayout,
  mercatorLatitude,
  mercatorY,
  noticeInset,
  noticeJoinsList,
  noticeRoom,
  roomAboveCard,
  screenDegrees,
  squeezedOut,
  summaryMax,
  validRegion,
  wrapLongitude,
} from '../../mapLayout';
import { SAN_FRANCISCO, openingCamera, openingRegion, saveCamera, savedCamera } from '../../mapOpening';
import { PIN_MARKS, mapRadius, pinMarkOf, placeLabel, placeSetName, readPlaces } from '../../mapPlace';
import { CONNECTING, CONNECTING_SPOKEN_MS, type MapNews, OFFLINE_AFTER_MS, mapStatus, statusNews } from '../../mapStatus';
import { useReduceMotion } from '../../reduceMotion';
import { areaCell, areaGeometry, pinGeometry, textScale } from '../../textScale';
import { type Colors, type Scheme, figures, hairline, radius, themed, useTheme } from '../../theme';

function androidMapStyle(scheme: Scheme, colors: Colors) {
  if (scheme === 'light') {
    return [
      { featureType: 'poi', stylers: [{ visibility: 'off' }] },
      { featureType: 'transit', stylers: [{ visibility: 'off' }] },
    ];
  }
  return [
  { elementType: 'geometry', stylers: [{ color: colors.bg }] },
  { elementType: 'labels.text.fill', stylers: [{ color: colors.textFaint }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: colors.bg }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#34302A' }] },
  { featureType: 'road.local', elementType: 'geometry', stylers: [{ color: '#26241F' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0F0E0D' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
];
}

const MARKER_CENTER = { x: 0.5, y: 0.5 };
const GROW_PIN_BOX = Platform.OS === 'android';
const SPEECH_AFTER_FOCUS_MS = 500;
const AREA_MIN_LNG_DELTA = 0.015;

type Area = { id: string; lat: number; lng: number; reports: number; places: number; partial: boolean; demos: number; demoPartial: boolean };

type Mark = { kind: 'pin'; cluster: ReportCluster; lat: number; lng: number } | { kind: 'area'; area: Area };

type Opened = { id: string; report: ReportCluster['latest']; focus: number; unfolded: boolean };

function groupIntoAreas(
  clusters: ReportCluster[],
  region: Region,
  size: { width: number; height: number },
  keep: string | null,
  cell: number,
): Mark[] {
  const pin = (cluster: ReportCluster): Mark => ({ kind: 'pin', cluster, lat: cluster.lat, lng: cluster.lng });
  const marks: Mark[] = [];
  const { perLng, perY } = screenDegrees(region, size);
  if (region.longitudeDelta < AREA_MIN_LNG_DELTA) {
    marks.push(...clusters.map(pin));
  } else {
    const cellLng = perLng * cell;
    const cellY = perY * cell;
    const cells = new Map<string, ReportCluster[]>();
    for (const cluster of clusters) {
      if (cluster.id === keep) {
        marks.push(pin(cluster));
        continue;
      }
      const key = `${Math.floor(mercatorY(cluster.lat) / cellY)}:${Math.floor(cluster.lng / cellLng)}`;
      cells.set(key, [...(cells.get(key) ?? []), cluster]);
    }
    for (const [key, members] of cells) {
      if (members.length === 1) {
        marks.push(pin(members[0]));
        continue;
      }
      const reports = members.reduce((total, member) => total + (member.count ?? 1), 0);
      const { demos, demoPartial } = reportTally(members);
      marks.push({
        kind: 'area',
        area: {
          id: `area-${key}`,
          lat: members.reduce((total, member) => total + member.lat * (member.count ?? 1), 0) / reports,
          lng: members.reduce((total, member) => total + member.lng * (member.count ?? 1), 0) / reports,
          reports,
          places: members.length,
          partial: members.some((member) => member.count === null),
          demos,
          demoPartial,
        },
      });
    }
  }
  const spots = new Map<string, Extract<Mark, { kind: 'pin' }>[]>();
  for (const mark of marks) {
    if (mark.kind === 'pin') {
      const spot = `${roundCoord(mark.cluster.lat)}:${roundCoord(mark.cluster.lng)}`;
      spots.set(spot, [...(spots.get(spot) ?? []), mark]);
    }
  }
  for (const shared of spots.values()) {
    if (shared.length < 2) {
      continue;
    }
    const reach = cell / 2 / Math.sin(Math.PI / shared.length);
    const reachY = reach * perY;
    const reachLng = reach * perLng;
    shared.sort((a, b) => (a.cluster.id < b.cluster.id ? -1 : a.cluster.id > b.cluster.id ? 1 : 0));
    shared.forEach((mark, index) => {
      const turn = (2 * Math.PI * index) / shared.length;
      const y = Math.min(MERCATOR_EDGE - reachY, Math.max(reachY - MERCATOR_EDGE, mercatorY(roundCoord(mark.cluster.lat))));
      mark.lat = mercatorLatitude(y + Math.cos(turn) * reachY);
      mark.lng = wrapLongitude(roundCoord(mark.cluster.lng) + Math.sin(turn) * reachLng);
    });
  }
  const open = marks.find((mark): mark is Extract<Mark, { kind: 'pin' }> => mark.kind === 'pin' && mark.cluster.id === keep);
  if (open && Number.isFinite(perY) && Number.isFinite(perLng) && perY > 0 && perLng > 0) {
    let pair: { area: Area; east: number; north: number; apart: number } | null = null;
    for (const mark of marks) {
      if (mark.kind !== 'area') {
        continue;
      }
      const east = wrapLongitude(open.lng - mark.area.lng) / perLng;
      const north = (mercatorY(open.lat) - mercatorY(mark.area.lat)) / perY;
      const apart = Math.hypot(east, north);
      if (apart < cell && (!pair || apart < pair.apart)) {
        pair = { area: mark.area, east, north, apart };
      }
    }
    if (pair) {
      const [unitEast, unitNorth] = pair.apart > 0 ? [pair.east / pair.apart, pair.north / pair.apart] : [0, 1];
      const midY = (mercatorY(open.lat) + mercatorY(pair.area.lat)) / 2;
      const midLng = pair.area.lng + (pair.east * perLng) / 2;
      open.lat = mercatorLatitude(midY + (unitNorth * cell * perY) / 2);
      open.lng = wrapLongitude(midLng + (unitEast * cell * perLng) / 2);
      pair.area.lat = mercatorLatitude(midY - (unitNorth * cell * perY) / 2);
      pair.area.lng = wrapLongitude(midLng - (unitEast * cell * perLng) / 2);
    }
  }
  for (const mark of marks) {
    const at = mark.kind === 'pin' ? mark : mark.area;
    at.lat = Math.min(90, Math.max(-90, at.lat));
    at.lng = Math.min(180, Math.max(-180, at.lng));
  }
  return marks;
}

function AreaMark({ reports, partial }: { reports: number; partial: boolean }) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const geometry = areaGeometry(reports, fontScale, GROW_PIN_BOX, partial);
  return (
    <View style={[styles.pinBox, { width: geometry.box, height: geometry.box }]}>
      <View style={[styles.area, { width: geometry.size, height: geometry.size, borderRadius: geometry.size / 2 }]}>
        <Text style={[styles.areaText, Platform.OS === 'ios' && { transform: [{ translateY: geometry.inkDrop }] }]}>{floorCount(reports, partial)}</Text>
      </View>
    </View>
  );
}

function Pin({ cluster, selected }: { cluster: ReportCluster; selected: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const count = cluster.count ?? 1;
  const geometry = pinGeometry(count, fontScale, GROW_PIN_BOX);
  const mark = pinMarkOf(cluster.latest);
  const dot = <PinDot mark={mark} diameter={geometry.dot} />;
  const ring = { width: geometry.ring, height: geometry.ring, borderRadius: geometry.ring / 2 };
  return (
    <View style={[styles.pinBox, { width: geometry.box, height: geometry.box }]}>
      <View style={[styles.ring, ring, { borderColor: selected ? colors.text : 'transparent' }]}>{dot}</View>
      {count > 1 ? (
        <View style={[styles.badge, geometry.badge]}>
          <Text style={styles.badgeText}>{count}</Text>
        </View>
      ) : null}
    </View>
  );
}

const TOUCH_THROUGH = { alphaHitTest: true, hitSlop: { top: 48, bottom: 48, left: 48, right: 48 } };

function SilentCallout() {
  const styles = useStyles();
  return (
    <Callout tooltip {...(Platform.OS === 'ios' ? TOUCH_THROUGH : null)}>
      <View collapsable={false} style={styles.silent} />
    </Callout>
  );
}

const SUMMARY_PADDING = 10;
const TOGGLE_LINE = 48;

function plural(n: number, one: string, many: string) {
  return n === 1 ? one : many;
}

function Summary({
  clusters,
  top,
  header,
  list,
  compact,
  cardOpen,
  keyFolded,
  maxHeight: belowTabs,
  cardRoom,
  onToggle,
  onUnfold,
  onHeight,
  onClosedHeight,
}: {
  clusters: ReportCluster[];
  top: number;
  header: RefObject<ComponentRef<typeof Text> | null>;
  list: boolean;
  compact: boolean;
  cardOpen: boolean;
  keyFolded: boolean;
  maxHeight: number | null;
  cardRoom: number | null;
  onToggle: () => void;
  onUnfold: () => void;
  onHeight: (height: number, compact: boolean) => void;
  onClosedHeight: (height: number) => void;
}) {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [, redraw] = useReducer((turn: number) => turn + 1, 0);
  const stacked = keyStacked(fontScale);
  const offerKey = !(cardOpen && stacked);
  const keyOpen = offerKey && !keyFolded && keyShown(fontScale);
  const maxHeight = cardRoom ?? belowTabs;
  const legendDot = pinGeometry(1, fontScale, false).dot;
  const reports = clusters.reduce((total, cluster) => total + (cluster.count ?? 1), 0);
  const partial = clusters.some((cluster) => cluster.count === null);
  const tally = reportTally(clusters);
  const share = demoShareText(tally);
  const heading = placeSetName(clusters.map((cluster) => cluster.latest));
  const radius = mapRadius(clusters);
  const counts = new Map<string, number>();
  const unknown = new Set<string>();
  for (const cluster of clusters) {
    const key = pinMarkOf(cluster.latest).key;
    counts.set(key, (counts.get(key) ?? 0) + (cluster.count ?? 1));
    if (cluster.count === null) {
      unknown.add(key);
    }
  }
  function toggleKey() {
    chooseKey(!keyOpen);
    if (keyFolded) {
      onUnfold();
    }
    redraw();
  }
  return (
    <View
      style={[styles.summary, { top: top + 4 }, keyOpen && maxHeight !== null && { maxHeight }]}
      onLayout={(event) => onHeight(event.nativeEvent.layout.height, compact)}
    >
      <View style={styles.summaryHead}>
        <Text ref={header} accessibilityRole="header" style={type.category}>{heading}</Text>
        <Pressable
          onPress={onToggle}
          accessibilityRole="button"
          accessibilityLabel={list ? 'Show the map' : 'Show places as a list'}
          style={styles.toggle}
        >
          {({ pressed }) => (
            <View style={[styles.toggleFace, pressed && styles.togglePressed]}>
              <Icon name={list ? 'map' : 'list'} size={Math.round(15 * textScale(fontScale, CHROME_FONT_SCALE))} color={colors.text} />
              <Text style={styles.toggleText} maxFontSizeMultiplier={CHROME_FONT_SCALE}>{list ? 'Map' : 'List'}</Text>
            </View>
          )}
        </Pressable>
      </View>
      {compact ? null : (
        <>
          <View
            style={stacked ? styles.keyLineStacked : styles.keyLine}
            onLayout={(event) => {
              const { y, height } = event.nativeEvent.layout;
              onClosedHeight(y + height + (offerKey ? 0 : TOGGLE_LINE) + SUMMARY_PADDING + hairline);
            }}
          >
            <Text style={[styles.totals, !stacked && styles.totalsBeside]}>
              {partial ? <Text style={styles.totalsWord}>{AT_LEAST} </Text> : null}
              {reports}
              <Text style={styles.totalsWord}> {totalsNoun(tally)} in </Text>
              {clusters.length}
              <Text style={styles.totalsWord}> {plural(clusters.length, 'place', 'places')}{share ? `, ${share}` : null}</Text>
            </Text>
            {offerKey ? (
              <TextLink
                label={keyOpen ? HIDE_KEY : SHOW_KEY}
                accessibilityLabel={keyOpen ? HIDE_KEY : SHOW_KEY}
                accessibilityState={{ expanded: keyOpen }}
                onPress={toggleKey}
                style={styles.keyText}
              />
            ) : null}
          </View>
          {keyOpen ? (
            <ScrollView style={[styles.key, stacked && styles.keyRule]} contentContainerStyle={styles.keyContent} alwaysBounceVertical={false}>
              {tally.demos > 0 ? <Text style={type.small}>{demoKeyText()}</Text> : null}
              <View style={styles.legend}>
                {PIN_MARKS.map((mark) => (
                  <View
                    key={mark.key}
                    style={styles.legendItem}
                    accessible
                    accessibilityLabel={legendLabel(mark.name, counts.get(mark.key) ?? 0, unknown.has(mark.key))}
                  >
                    <PinDot mark={mark} diameter={legendDot} />
                    <Text style={styles.legendText}>
                      {mark.name} <Text style={styles.legendCount}>{floorCount(counts.get(mark.key) ?? 0, unknown.has(mark.key))}</Text>
                    </Text>
                  </View>
                ))}
              </View>
              {radius === null ? null : (
                <Text style={type.small}>Number on a pin = reports within {shownMeters(radius)}. A ring groups nearby places; tap it to zoom in.</Text>
              )}
            </ScrollView>
          ) : null}
        </>
      )}
    </View>
  );
}

function useAppActive() {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  return active;
}

function StaleNotice({ onHeight }: { onHeight: (height: number) => void }) {
  const styles = useStyles();
  const { type } = useTheme();
  return (
    <View style={styles.stale} onLayout={(event) => onHeight(event.nativeEvent.layout.height)}>
      <Text accessibilityRole="header" style={type.label}>{mapStaleTitle()}</Text>
      <Text style={type.small}>{mapStaleMessage()}</Text>
    </View>
  );
}

function LiveStatus({
  clusters,
  shownTab,
  top,
  mapTop,
  away,
  notice,
  room,
  onStale,
  onNotice,
}: {
  clusters: ReportCluster[] | undefined;
  shownTab: boolean;
  top: number;
  mapTop: number;
  away: boolean;
  notice: number;
  room: number | null;
  onStale: (stale: boolean) => void;
  onNotice: (height: number) => void;
}) {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const [waited, setWaited] = useState(false);
  const [stale, setStale] = useState(false);
  const staleSaid = useRef(false);
  const waitSaid = useRef(false);
  const connection = useConvexConnectionState();
  const active = useAppActive();
  const [said, setSaid] = useState<MapNews | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(clusters);
  const loaded = clusters !== undefined;
  const status = mapStatus({ loaded, waited, warned: said === 'offline' });
  const down = active && loaded && connection.hasEverConnected && !connection.isWebSocketConnected;
  const synced = connection.isWebSocketConnected && connection.connectionRetries === 0;
  useEffect(() => {
    if (loaded) {
      return;
    }
    const wait = setTimeout(() => setWaited(true), OFFLINE_AFTER_MS);
    return () => clearTimeout(wait);
  }, [loaded]);
  useEffect(() => {
    latest.current = clusters;
  }, [clusters]);
  useEffect(() => {
    const news = statusNews(said, status);
    if (!news || !shownTab) {
      return;
    }
    if (timer.current) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => {
      setSaid(news);
      announce(news === 'loaded' ? mapLoadedText(latest.current ?? []) : mapOfflineText());
    }, SPEECH_AFTER_FOCUS_MS);
  }, [status, said, shownTab]);
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    },
    [shownTab],
  );
  useEffect(() => {
    if (status !== 'loading' || !shownTab || waitSaid.current) {
      return;
    }
    const say = setTimeout(() => {
      waitSaid.current = true;
      announce(CONNECTING);
    }, CONNECTING_SPOKEN_MS);
    return () => clearTimeout(say);
  }, [status, shownTab]);
  useEffect(() => {
    if (!down) {
      return;
    }
    const wait = setTimeout(() => setStale(true), OFFLINE_AFTER_MS);
    return () => clearTimeout(wait);
  }, [down]);
  useEffect(() => {
    if (!stale) {
      staleSaid.current = false;
      return;
    }
    if (!shownTab || staleSaid.current) {
      return;
    }
    const say = setTimeout(() => {
      staleSaid.current = true;
      announce(mapStaleText());
    }, SPEECH_AFTER_FOCUS_MS);
    return () => clearTimeout(say);
  }, [stale, shownTab]);
  useEffect(() => {
    if (synced && stale) {
      setStale(false);
      if (shownTab) {
        announce(mapFreshText());
      }
    }
  }, [synced, stale, shownTab]);
  useEffect(() => onStale(stale), [stale]);
  if (status === 'ready' && stale) {
    if (away) {
      return null;
    }
    return room === null || notice <= room ? (
      <View pointerEvents="none" style={[styles.notice, { top: mapTop + 8 }]}>
        <StaleNotice onHeight={onNotice} />
      </View>
    ) : (
      <ScrollView style={[styles.notice, { top: mapTop + 8, maxHeight: room }]} alwaysBounceVertical={false}>
        <StaleNotice onHeight={onNotice} />
      </ScrollView>
    );
  }
  if (status === 'loading') {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.accentText} />
        <Text style={type.data}>{CONNECTING}</Text>
      </View>
    );
  }
  if (status === 'offline') {
    return (
      <View style={[styles.offline, { top: top + 4 }]}>
        <Text accessibilityRole="header" style={type.heading}>{mapOfflineTitle()}</Text>
        <Text style={type.bodyMuted}>{mapOfflineMessage()}</Text>
      </View>
    );
  }
  return null;
}

function LiveMap() {
  const styles = useStyles();
  const { colors, scheme } = useTheme();
  const listed = useQuery(listClusters, {});
  const places = useMemo(() => readPlaces(listed), [listed]);
  const clusters = places ?? undefined;
  const shownTab = useIsFocused();
  const insets = useSafeAreaInsets();
  const [mapSize, setMapSize] = useState<{ width: number; height: number } | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [stale, setStale] = useState(false);
  const [noticeHeight, setNoticeHeight] = useState(0);
  const [list, setList] = useState(false);
  const [cardHeight, setCardHeight] = useState(0);
  const [summaryHeight, setSummaryHeight] = useState(120);
  const [fullSummaryHeight, setFullSummaryHeight] = useState(120);
  const [closedSummaryHeight, setClosedSummaryHeight] = useState(120);
  const [screenHeight, setScreenHeight] = useState(0);
  const [startRegion] = useState<Region>(() => savedCamera() ?? SAN_FRANCISCO);
  const [region, setRegion] = useState<Region>(startRegion);
  const reduceMotion = useReduceMotion();
  const size = useWindowDimensions();
  const map = useRef<MapView>(null);
  const opening = useRef(openingCamera((to) => map.current?.animateToRegion(to, 0)));
  useEffect(() => {
    if (savedCamera()) {
      opening.current.touched();
      return;
    }
    let live = true;
    void openingRegion(Location).then((to) => {
      if (live && to !== SAN_FRANCISCO) {
        opening.current.arrive(to);
      }
    });
    return () => {
      live = false;
    };
  }, []);
  const header = useRef<ComponentRef<typeof Text>>(null);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rows = useRef(new Map<string, HostInstance>());
  useEffect(
    () => () => {
      if (focusTimer.current) {
        clearTimeout(focusTimer.current);
      }
    },
    [],
  );
  const selected = openCluster(opened, clusters);
  const activeId = selected?.id ?? null;
  const cardOpen = !!(selected && opened);
  const keyFolded = cardOpen && !opened.unfolded;
  const layout = mapLayout({
    screen: screenHeight,
    top: insets.top,
    fullSummary: fullSummaryHeight,
    summary: summaryHeight,
    cardOpen,
    list,
    fits: closedSummaryHeight,
    folded: keyFolded,
  });
  const hidden = layout.cover || squeezedOut(screenHeight, layout.mapTop);
  const mapHidden = list || !clusters || hidden;
  const floor = screenHeight - (cardOpen ? cardHeight : 0);
  const joined = list && noticeJoinsList(floor, layout.mapTop, noticeHeight);
  useEffect(() => {
    if (!opened || !clusters) {
      return;
    }
    const next = followOpened(opened, clusters);
    if (next === opened) {
      return;
    }
    setOpened((current) => (current === opened ? next : current));
    if (!next && shownTab) {
      focusBack(null, placeGoneText());
    }
  }, [opened, clusters, shownTab]);
  const area = mapSize && mapSize.width > 0 && mapSize.height > 0 ? mapSize : size;
  const marks = useMemo(
    () =>
      clusters
        ? groupIntoAreas(clusters, region, area, activeId, areaCell(size.fontScale, GROW_PIN_BOX, clusters.reduce((most, cluster) => Math.max(most, cluster.count ?? 1), 1)))
        : [],
    [clusters, region, area.width, area.height, activeId, size.fontScale],
  );

  function open(cluster: ReportCluster) {
    if (focusTimer.current) {
      clearTimeout(focusTimer.current);
      focusTimer.current = null;
    }
    setOpened((last) => ({
      id: cluster.id,
      report: last && last.id === cluster.id ? last.report : cluster.latest,
      focus: (last?.focus ?? 0) + 1,
      unfolded: last?.unfolded ?? false,
    }));
  }

  function rememberRow(id: string, node: HostInstance | null) {
    if (node) {
      rows.current.set(id, node);
    } else {
      rows.current.delete(id);
    }
  }

  function closeCard() {
    const row = opened?.id ?? null;
    setOpened(null);
    focusBack(row);
  }

  function focusBack(row: string | null, speech?: string) {
    if (focusTimer.current) {
      clearTimeout(focusTimer.current);
    }
    focusTimer.current = setTimeout(() => {
      moveFocus((row && rows.current.get(row)) || header.current);
      if (speech) {
        focusTimer.current = setTimeout(() => announce(speech), SPEECH_AFTER_FOCUS_MS);
      }
    }, FOCUS_DELAY_MS);
  }

  function measureSummary(height: number, compact: boolean) {
    setSummaryHeight(height);
    if (!compact) {
      setFullSummaryHeight(height);
    }
  }

  function unfoldKey() {
    setOpened((last) => last && { ...last, unfolded: true });
  }

  function toggleList() {
    const next = !list;
    setList(next);
    announce(modeText(next));
  }

  function chooseFromList(cluster: ReportCluster) {
    open(cluster);
    opening.current.touched();
    map.current?.animateToRegion(
      validRegion(
        {
          latitude: cluster.lat,
          longitude: cluster.lng,
          latitudeDelta: region.latitudeDelta,
          longitudeDelta: region.longitudeDelta,
        },
        SAN_FRANCISCO,
      ),
      0,
    );
  }

  function zoomInto(area: Area) {
    map.current?.animateToRegion(
      validRegion(
        {
          latitude: area.lat,
          longitude: area.lng,
          latitudeDelta: region.latitudeDelta / 3,
          longitudeDelta: region.longitudeDelta / 3,
        },
        SAN_FRANCISCO,
      ),
      reduceMotion ? 0 : 350,
    );
    focusBack(null, zoomedText(area.places));
  }

  if (places === null) {
    return <MapUnavailable />;
  }

  return (
    <View style={styles.screen} onLayout={(event) => setScreenHeight(event.nativeEvent.layout.height)}>
      {clusters ? (
        <Summary
          clusters={clusters}
          top={insets.top}
          header={header}
          list={list}
          compact={layout.compact}
          cardOpen={cardOpen}
          keyFolded={keyFolded}
          maxHeight={summaryMax(screenHeight, insets.top, closedSummaryHeight)}
          cardRoom={cardOpen && !layout.compact ? roomAboveCard(screenHeight, insets.top) : null}
          onToggle={toggleList}
          onUnfold={unfoldKey}
          onHeight={measureSummary}
          onClosedHeight={setClosedSummaryHeight}
        />
      ) : null}
      <View
        style={[styles.mapArea, { top: layout.mapTop }]}
        collapsable={false}
        onLayout={(event) => setMapSize({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
        onTouchStart={() => opening.current.touched()}
        accessibilityElementsHidden={mapHidden}
        importantForAccessibility={mapHidden ? 'no-hide-descendants' : 'auto'}
        pointerEvents={list ? 'none' : 'auto'}
      >
      <MapView
        ref={map}
        style={StyleSheet.absoluteFill}
        initialRegion={startRegion}
        onMapReady={() => opening.current.ready()}
        onRegionChangeComplete={(next) => {
          setRegion(next);
          saveCamera(next);
        }}
        mapType={Platform.OS === 'ios' ? 'mutedStandard' : 'standard'}
        customMapStyle={Platform.OS === 'android' ? androidMapStyle(scheme, colors) : undefined}
        showsPointsOfInterests={false}
        showsBuildings={false}
        onPress={(event) => {
          const action: string | undefined = event.nativeEvent.action;
          if (action !== 'marker-press' && action !== 'callout-press' && opened) {
            setOpened(null);
            focusBack(null);
          }
        }}
      >
        {marks.map((mark) => {
          const name =
            mark.kind === 'pin'
              ? placeLabel(mark.cluster, mark.cluster.id === activeId)
              : areaLabel(mark.area.reports, mark.area.places, mark.area.partial, mark.area.demos, mark.area.demoPartial);
          return mark.kind === 'pin' ? (
            <Marker
              key={mark.cluster.id}
              coordinate={{ latitude: mark.lat, longitude: mark.lng }}
              anchor={MARKER_CENTER}
              onPress={() => {
                opening.current.touched();
                open(mark.cluster);
              }}
              accessibilityRole="button"
              accessibilityLabel={name}
              title={name}
            >
              <Pin cluster={mark.cluster} selected={mark.cluster.id === activeId} />
              <SilentCallout />
            </Marker>
          ) : (
            <Marker
              key={mark.area.id}
              coordinate={{ latitude: mark.area.lat, longitude: mark.area.lng }}
              anchor={MARKER_CENTER}
              onPress={() => {
                opening.current.touched();
                zoomInto(mark.area);
              }}
              accessibilityRole="button"
              accessibilityLabel={name}
              title={name}
            >
              <AreaMark reports={mark.area.reports} partial={mark.area.partial} />
              <SilentCallout />
            </Marker>
          );
        })}
      </MapView>
      </View>
      {list && clusters ? (
        <PlaceList
          clusters={clusters}
          selectedId={activeId}
          onSelect={chooseFromList}
          rowRef={rememberRow}
          top={layout.mapTop + (stale && !joined ? noticeInset(noticeHeight) : 0)}
          bottom={selected ? cardHeight : 0}
          hidden={hidden}
          notice={
            stale && joined ? (
              <View style={styles.noticeRow}>
                <StaleNotice onHeight={setNoticeHeight} />
              </View>
            ) : undefined
          }
        />
      ) : null}
      <LiveStatus
        clusters={clusters}
        shownTab={shownTab}
        top={insets.top}
        mapTop={layout.mapTop}
        away={hidden || joined}
        notice={noticeHeight}
        room={noticeRoom(floor, layout.mapTop)}
        onStale={setStale}
        onNotice={setNoticeHeight}
      />
      {selected && opened ? (
        <ClusterCard
          cluster={selected}
          reportId={opened.report._id}
          focusKey={opened.focus}
          onClose={closeCard}
          onLayout={(event) => setCardHeight(event.nativeEvent.layout.height)}
          maxHeight={layout.cardMax ?? undefined}
          top={layout.cardTop ?? undefined}
          room={cardRoom(layout, screenHeight)}
        />
      ) : null}
    </View>
  );
}

export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  const { type } = useTheme();
  const shownTab = useIsFocused();
  const connection = useConvexConnectionState();
  const down = !connection.isWebSocketConnected;
  const synced = connection.isWebSocketConnected && connection.connectionRetries === 0;
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!shownTab) {
      return;
    }
    const timer = setTimeout(() => announce(mapFailedText()), SPEECH_AFTER_FOCUS_MS);
    return () => clearTimeout(timer);
  }, [shownTab]);
  useEffect(() => {
    if (waiting && synced) {
      setWaiting(false);
      void retry();
    }
  }, [waiting, synced]);
  function tryAgain() {
    if (down) {
      setWaiting(true);
      announce(mapStillOfflineText());
      return;
    }
    void retry();
  }
  return (
    <EmptyState icon="map" title={mapFailedTitle()} message={mapFailedMessage()}>
      <SecondaryButton label="Try again" onPress={tryAgain} />
      {waiting ? <Text style={type.bodyMuted}>{mapStillOfflineText()}</Text> : null}
    </EmptyState>
  );
}

function MapUnavailable() {
  return (
    <EmptyState
      icon="map"
      title="The live map isn't available"
      message="This version of Fixline can't show the live map. You can still make a report on the Report tab and file it with the city."
    />
  );
}

export default function MapScreen() {
  if (!convex) {
    return <MapUnavailable />;
  }
  return <LiveMap />;
}

const useStyles = themed(({ colors }) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  mapArea: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  pinBox: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  ring: { borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  area: {
    borderWidth: 1.5,
    borderColor: colors.muted,
    backgroundColor: colors.scrim,
    alignItems: 'center',
    justifyContent: 'center',
  },
  areaText: { fontWeight: '600', fontSize: 15, lineHeight: 15, color: colors.text, fontVariant: figures },
  badge: {
    position: 'absolute',
    borderRadius: 999,
    backgroundColor: colors.accent,
    borderWidth: 1.5,
    borderColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontWeight: '600', fontSize: 12,
    lineHeight: 15,
    color: colors.onAccent,
    textAlign: 'center',
    fontVariant: figures,
  },
  summary: {
    position: 'absolute',
    left: 12,
    right: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: hairline,
    borderColor: colors.border,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 10,
  },
  silent: { width: 1, height: 1 },
  toggle: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'flex-end' },
  toggleFace: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 32,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.bg,
  },
  togglePressed: { backgroundColor: colors.pressed },
  toggleText: { fontWeight: '600', fontSize: 13, color: colors.text },
  summaryHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 8, marginVertical: -8 },
  keyLine: { flexDirection: 'row', alignItems: 'center', columnGap: 8 },
  keyLineStacked: { alignItems: 'flex-start' },
  totals: { fontWeight: '500', fontSize: 13, lineHeight: 18, color: colors.text, fontVariant: figures },
  totalsBeside: { flex: 1 },
  totalsWord: { color: colors.textMuted },
  keyText: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  key: { flexGrow: 0 },
  keyRule: { borderTopWidth: hairline, borderTopColor: colors.border },
  keyContent: { gap: 10, paddingTop: 2 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 28,
    maxWidth: '100%',
    paddingLeft: 4,
    paddingRight: 8,
    borderRadius: radius.sm,
    borderWidth: hairline,
    borderColor: colors.border,
    backgroundColor: colors.raised,
  },
  legendText: { flexShrink: 1, fontWeight: '500', fontSize: 12, color: colors.textMuted, fontVariant: figures },
  legendCount: { color: colors.text },
  notice: { position: 'absolute', left: 12, right: 12, flexGrow: 0 },
  noticeRow: { padding: 8, paddingHorizontal: 12 },
  stale: {
    gap: 2,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: hairline,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  offline: {
    position: 'absolute',
    left: 12,
    right: 12,
    gap: 6,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: hairline,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  loading: {
    position: 'absolute',
    top: '45%',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: hairline,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
}),
);
