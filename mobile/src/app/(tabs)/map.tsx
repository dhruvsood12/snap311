import { useQuery } from 'convex/react';
import { useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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

function Summary({ clusters, top }: { clusters: ReportCluster[]; top: number }) {
  const reports = clusters.reduce((total, cluster) => total + cluster.count, 0);
  const counts = new Map<string, number>();
  for (const cluster of clusters) {
    const key = authorityOf(cluster.latest.agency).key;
    counts.set(key, (counts.get(key) ?? 0) + cluster.count);
  }
  return (
    <View style={[styles.summary, { top: top + 4 }]}>
      <View style={styles.summaryHead}>
        <Text style={type.category}>San Francisco</Text>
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
      <Text style={type.small}>Number on a pin = reports within 75 m</Text>
    </View>
  );
}

function LiveMap() {
  const clusters = useQuery(listClusters, {});
  const insets = useSafeAreaInsets();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = clusters?.find((cluster) => cluster.id === selectedId) ?? null;

  return (
    <View style={styles.screen}>
      <MapView
        style={StyleSheet.absoluteFill}
        initialRegion={SAN_FRANCISCO}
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
        {clusters?.map((cluster) => (
          <Marker
            key={cluster.id}
            coordinate={{ latitude: cluster.lat, longitude: cluster.lng }}
            onPress={() => setSelectedId(cluster.id)}
            accessibilityLabel={`${cluster.latest.display_name}, ${cluster.count} reports`}
          >
            <Pin cluster={cluster} selected={cluster.id === selectedId} />
          </Marker>
        ))}
      </MapView>
      {clusters ? <Summary clusters={clusters} top={insets.top} /> : null}
      {clusters === undefined ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.accent} />
          <Text style={type.data}>Connecting to the live map…</Text>
        </View>
      ) : null}
      {selected ? <ClusterCard cluster={selected} onClose={() => setSelectedId(null)} /> : null}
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
  pinBox: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  selected: {
    borderWidth: 2,
    borderColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { borderWidth: 2, borderColor: palette.ground },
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
  summaryHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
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
