import { useMemo } from 'react';
import { FlatList, type HostInstance, Pressable, StyleSheet, View } from 'react-native';
import { pinLabel, sortPlaces } from '../a11yText';
import { authorityOf } from '../categories';
import { ReportCluster } from '../live';
import { hairline, themed, useTheme } from '../theme';
import { Icon } from './Icon';
import { Text } from './Text';
import { Dot } from './ui';

export function PlaceList({
  clusters,
  selectedId,
  onSelect,
  rowRef,
  top,
  bottom,
  hidden,
}: {
  clusters: ReportCluster[];
  selectedId: string | null;
  onSelect: (cluster: ReportCluster) => void;
  rowRef?: (id: string, node: HostInstance | null) => void;
  top: number;
  bottom: number;
  hidden?: boolean;
}) {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const places = useMemo(() => sortPlaces(clusters), [clusters]);
  return (
    <FlatList
      style={[styles.list, { top, bottom }]}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      data={places}
      keyExtractor={(cluster) => cluster.id}
      ListEmptyComponent={<Text style={[type.data, styles.empty]}>No reports on the map yet.</Text>}
      renderItem={({ item }) => (
        <Pressable
          ref={(node) => rowRef?.(item.id, node)}
          onPress={() => onSelect(item)}
          accessibilityRole="button"
          accessibilityLabel={pinLabel(
            item.latest.display_name,
            item.count,
            item.latest.address,
            authorityOf(item.latest.agency).short,
            false,
          )}
          accessibilityState={{ selected: item.id === selectedId }}
          style={({ pressed }) => [styles.row, item.id === selectedId && styles.selected, pressed && styles.pressed]}
        >
          <View style={styles.dot}>
            <Dot color={colors[authorityOf(item.latest.agency).tone]} size={12} />
          </View>
          <View style={styles.body}>
            <Text style={type.data}>{item.latest.display_name}</Text>
            <Text style={type.small}>
              {item.count === 1 ? '1 report' : `${item.count} reports`} · {authorityOf(item.latest.agency).short}
            </Text>
            {item.latest.address ? <Text style={type.small}>{item.latest.address}</Text> : null}
          </View>
          {item.id === selectedId ? <Icon name="check" size={18} color={colors.accentText} /> : <Icon name="chevron" size={16} color={colors.textFaint} />}
        </Pressable>
      )}
    />
  );
}

const useStyles = themed(({ colors }) =>
  StyleSheet.create({
  list: { position: 'absolute', left: 0, right: 0, backgroundColor: colors.bg, borderTopWidth: hairline, borderTopColor: colors.border },
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderBottomWidth: hairline,
    borderBottomColor: colors.border,
  },
  selected: {
    backgroundColor: colors.accentSoft,
    borderLeftWidth: 3,
    borderLeftColor: colors.accentBorder,
    paddingLeft: 13,
  },
  pressed: { backgroundColor: colors.pressed },
  dot: { width: 12, alignItems: 'center' },
  body: { flex: 1, gap: 2 },
  empty: { paddingHorizontal: 16 },
}),
);
