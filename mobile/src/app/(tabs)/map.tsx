import { useQuery } from 'convex/react';
import { ComponentRef, RefObject, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  StyleSheet,
  View,
  findNodeHandle,
  useWindowDimensions,
} from 'react-native';
import { Text } from '../../components/Text';
import MapView, { Marker, Region } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { areaLabel, pinLabel } from '../../a11yText';
import { AUTHORITIES, authorityOf } from '../../categories';
import { ClusterCard } from '../../components/ClusterCard';
import { EmptyState } from '../../components/EmptyState';
import { Dot } from '../../components/ui';
import { ReportCluster, convex, listClusters } from '../../live';
import { colors, figures, fonts, palette, type } from '../../theme';

const SAN_FRANCISCO = {
  latitude: 37.7599,
  longitude: -122.4348,
  latitudeDelta: 0.13,
  longitudeDelta: 0.1,
};

const ANDROID_DARK = [
  { elementType: 'geometry', stylers: [{ color: palette.ground }] },
  { elementType: 'labels.text.fill', stylers: [{ color: palette.gravel }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: palette.asphalt }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#34302A' }] },
  { featureType: 'road.local', elementType: 'geometry', stylers: [{ color: '#26241F' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0F0E0D' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
];

const FOCUS_DELAY_MS = 250;
const AREA_CELL_PT = 56;
const AREA_MIN_LNG_DELTA = 0.015;

type Area = { id: string; lat: number; lng: number; reports: number; places: number };

type Mark = { kind: 'pin'; cluster: ReportCluster } | { kind: 'area'; area: Area };

function groupIntoAreas(
  clusters: ReportCluster[],
  region: Region,
  size: { width: number; height: number },
  keep: string | null,
): Mark[] {
  if (region.longitudeDelta < AREA_MIN_LNG_DELTA) {
    return clusters.map((cluster) => ({ kind: 'pin', cluster }));
  }
  const cellLng = (region.longitudeDelta / size.width) * AREA_CELL_PT;
  const cellLat = (region.latitudeDelta / size.height) * AREA_CELL_PT;
  const cells = new Map<string, ReportCluster[]>();
  const marks: Mark[] = [];
  for (const cluster of clusters) {
    if (cluster.id === keep) {
      marks.push({ kind: 'pin', cluster });
      continue;
    }
    const key = `${Math.floor(cluster.lat / cellLat)}:${Math.floor(cluster.lng / cellLng)}`;
    cells.set(key, [...(cells.get(key) ?? []), cluster]);
  }
  for (const [key, members] of cells) {
    if (members.length === 1) {
      marks.push({ kind: 'pin', cluster: members[0] });
      continue;
    }
    const reports = members.reduce((total, member) => total + member.count, 0);
    marks.push({
      kind: 'area',
      area: {
        id: `area-${key}`,
        lat: members.reduce((total, member) => total + member.lat * member.count, 0) / reports,
        lng: members.reduce((total, member) => total + member.lng * member.count, 0) / reports,
        reports,
        places: members.length,
      },
    });
  }
  return marks;
}

function AreaMark({ reports }: { reports: number }) {
  const size = Math.round(26 + Math.min(18, reports * 0.45));
  return (
    <View style={styles.pinBox}>
      <View style={[styles.area, { width: size, height: size, borderRadius: size / 2 }]}>
        <Text style={styles.areaText}>{reports}</Text>
      </View>
    </View>
  );
}

function Pin({ cluster, selected }: { cluster: ReportCluster; selected: boolean }) {
  const color = authorityOf(cluster.latest.agency).color;
  const multiple = cluster.count > 1;
  const size = multiple ? 20 : 12;
  const dot = (
    <View
      style={[
        styles.dot,
        { width: size + 4, height: size + 4, borderRadius: (size + 4) / 2, backgroundColor: color },
      ]}
    >
      {multiple ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{cluster.count}</Text>
        </View>
      ) : null}
    </View>
  );
  return (
    <View style={styles.pinBox}>
      {selected ? (
        <View style={[styles.selected, { width: size + 8, height: size + 8, borderRadius: (size + 8) / 2 }]}>
          {dot}
        </View>
      ) : (
        dot
      )}
    </View>
  );
}

function plural(n: number, one: string, many: string) {
  return n === 1 ? one : many;
}

function Summary({
  clusters,
  top,
  header,
}: {
  clusters: ReportCluster[];
  top: number;
  header: RefObject<ComponentRef<typeof Text> | null>;
}) {
  const reports = clusters.reduce((total, cluster) => total + cluster.count, 0);
  const counts = new Map<string, number>();
  for (const cluster of clusters) {
    const key = authorityOf(cluster.latest.agency).key;
    counts.set(key, (counts.get(key) ?? 0) + cluster.count);
  }
  return (
    <View style={[styles.summary, { top: top + 4 }]}>
      <View style={styles.summaryHead}>
        <Text ref={header} accessibilityRole="header" style={type.category}>San Francisco</Text>
        <Text style={styles.totals}>
          {reports}
          <Text style={styles.totalsWord}> {plural(reports, 'report', 'reports')} · </Text>
          {clusters.length}
          <Text style={styles.totalsWord}> {plural(clusters.length, 'place', 'places')}</Text>
        </Text>
      </View>
      <View style={styles.legend}>
        {AUTHORITIES.map((authority) => (
          <View
            key={authority.key}
            style={styles.legendItem}
            accessible
            accessibilityLabel={`${authority.short}, ${counts.get(authority.key) ?? 0} reports`}
          >
            <Dot color={authority.color} size={8} />
            <Text style={styles.legendText}>
              {authority.code} {counts.get(authority.key) ?? 0}
            </Text>
          </View>
        ))}
      </View>
      <Text style={type.small}>Number on a pin = reports within 75 m. A ring groups nearby places; tap it to zoom in.</Text>
    </View>
  );
}

function LiveMap() {
  const clusters = useQuery(listClusters, {});
  const insets = useSafeAreaInsets();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [region, setRegion] = useState<Region>(SAN_FRANCISCO);
  const size = useWindowDimensions();
  const map = useRef<MapView>(null);
  const header = useRef<ComponentRef<typeof Text>>(null);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (focusTimer.current) {
        clearTimeout(focusTimer.current);
      }
    },
    [],
  );
  const selected = clusters?.find((cluster) => cluster.id === selectedId) ?? null;
  const marks = useMemo(
    () => (clusters ? groupIntoAreas(clusters, region, size, selectedId) : []),
    [clusters, region, size.width, size.height, selectedId],
  );

  function closeCard() {
    setSelectedId(null);
    if (focusTimer.current) {
      clearTimeout(focusTimer.current);
    }
    focusTimer.current = setTimeout(() => {
      const node = findNodeHandle(header.current);
      if (node) {
        AccessibilityInfo.setAccessibilityFocus(node);
      }
    }, FOCUS_DELAY_MS);
  }

  function zoomInto(area: Area) {
    map.current?.animateToRegion(
      {
        latitude: area.lat,
        longitude: area.lng,
        latitudeDelta: region.latitudeDelta / 3,
        longitudeDelta: region.longitudeDelta / 3,
      },
      350,
    );
  }

  return (
    <View style={styles.screen}>
      <MapView
        ref={map}
        style={StyleSheet.absoluteFill}
        initialRegion={SAN_FRANCISCO}
        onRegionChangeComplete={setRegion}
        userInterfaceStyle="dark"
        mapType={Platform.OS === 'ios' ? 'mutedStandard' : 'standard'}
        customMapStyle={Platform.OS === 'android' ? ANDROID_DARK : undefined}
        showsPointsOfInterests={false}
        showsBuildings={false}
        onPress={(event) => {
          if (event.nativeEvent.action !== 'marker-press') {
            setSelectedId(null);
          }
        }}
      >
        {marks.map((mark) =>
          mark.kind === 'pin' ? (
            <Marker
              key={mark.cluster.id}
              coordinate={{ latitude: mark.cluster.lat, longitude: mark.cluster.lng }}
              onPress={() => setSelectedId(mark.cluster.id)}
              accessibilityRole="button"
              accessibilityLabel={pinLabel(
                mark.cluster.latest.display_name,
                mark.cluster.count,
                mark.cluster.latest.address,
                mark.cluster.id === selectedId,
              )}
            >
              <Pin cluster={mark.cluster} selected={mark.cluster.id === selectedId} />
            </Marker>
          ) : (
            <Marker
              key={mark.area.id}
              coordinate={{ latitude: mark.area.lat, longitude: mark.area.lng }}
              onPress={() => zoomInto(mark.area)}
              accessibilityRole="button"
              accessibilityLabel={areaLabel(mark.area.reports, mark.area.places)}
            >
              <AreaMark reports={mark.area.reports} />
            </Marker>
          ),
        )}
      </MapView>
      {clusters ? <Summary clusters={clusters} top={insets.top} header={header} /> : null}
      {clusters === undefined ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.accent} />
          <Text style={type.data}>Connecting to the live map…</Text>
        </View>
      ) : null}
      {selected ? <ClusterCard cluster={selected} onClose={closeCard} /> : null}
    </View>
  );
}

export default function MapScreen() {
  if (!convex) {
    return (
      <EmptyState
        icon="map"
        title="Live map isn't connected"
        message="Set EXPO_PUBLIC_CONVEX_URL in mobile/.env to the Convex deployment URL, then restart Expo."
      />
    );
  }
  return <LiveMap />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.ground },
  pinBox: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  selected: {
    borderWidth: 2,
    borderColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { borderWidth: 2, borderColor: palette.ground },
  area: {
    borderWidth: 1.5,
    borderColor: colors.muted,
    backgroundColor: 'rgba(22,21,19,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  areaText: { fontFamily: fonts.heading, fontSize: 15, lineHeight: 17, color: colors.text, fontVariant: figures },
  badge: {
    position: 'absolute',
    top: -9.5,
    left: 10.5,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 4,
    backgroundColor: colors.accent,
    borderWidth: 1.5,
    borderColor: palette.ground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontFamily: fonts.heading,
    fontSize: 12,
    lineHeight: 15,
    color: colors.onAccent,
    textAlign: 'center',
    fontVariant: figures,
  },
  summary: {
    position: 'absolute',
    left: 12,
    right: 12,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 8,
  },
  summaryHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: 8 },
  totals: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.text, fontVariant: figures },
  totalsWord: { color: colors.faint },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendText: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.muted, fontVariant: figures },
  loading: {
    position: 'absolute',
    top: '45%',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
});
