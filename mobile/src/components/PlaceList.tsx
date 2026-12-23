import { type ReactElement, useMemo } from 'react';
import { FlatList, type HostInstance, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { sortPlaces } from '../a11yText';
import { ReportCluster } from '../live';
import { pinMarkOf, placeAddress, placeDay, placeLabel, placeName, placeNear, placeOrGroup } from '../mapPlace';
import { pinGeometry } from '../textScale';
import { hairline, themed, useTheme } from '../theme';
import { Icon } from './Icon';
import { PinDot } from './PinDot';
import { Text } from './Text';

export function PlaceList({
  clusters,
  selectedId,
  onSelect,
  rowRef,
  top,
  bottom,
  hidden,
  notice,
}: {
  clusters: ReportCluster[];
  selectedId: string | null;
  onSelect: (cluster: ReportCluster) => void;
  rowRef?: (id: string, node: HostInstance | null) => void;
  top: number;
  bottom: number;
  hidden?: boolean;
  notice?: ReactElement;
}) {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const { fontScale } = useWindowDimensions();
  const markSize = pinGeometry(1, fontScale, false).dot;
  const places = useMemo(() => sortPlaces(clusters), [clusters]);
  return (
    <FlatList
      style={[styles.list, { top, bottom }]}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      data={places}
      keyExtractor={(cluster) => cluster.id}
      ListHeaderComponent={notice}
      ListEmptyComponent={<Text style={[type.data, styles.empty]}>No reports on the map yet.</Text>}
      renderItem={({ item }) => {
        const mark = pinMarkOf(item.latest);
        const name = placeName(item.latest);
        const near = placeNear(item.latest);
        const where = placeAddress(item.latest) ?? (near ? `Near ${near}` : null);
        const tail = placeOrGroup(item.latest);
        const reports = item.count === null ? null : item.count === 1 ? '1 report' : `${item.count} reports`;
        const line = [reports, placeDay(item), tail].filter(Boolean).join(', ');
        return (
          <Pressable
            ref={(node) => rowRef?.(item.id, node)}
            onPress={() => onSelect(item)}
            accessibilityRole="button"
            accessibilityLabel={placeLabel(item, false)}
            accessibilityState={{ selected: item.id === selectedId }}
            style={({ pressed }) => [styles.row, item.id === selectedId && styles.selected, pressed && styles.pressed]}
          >
            <PinDot mark={mark} diameter={markSize} />
            <View style={styles.body}>
              <Text style={type.data}>{name}</Text>
              {line ? <Text style={type.small}>{line}</Text> : null}
              {where ? <Text style={type.small}>{where}</Text> : null}
            </View>
            {item.id === selectedId ? <Icon name="check" size={18} color={colors.accentText} /> : <Icon name="chevron" size={16} color={colors.textFaint} />}
          </Pressable>
        );
      }}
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
  body: { flex: 1, gap: 2 },
  empty: { paddingHorizontal: 16 },
}),
);
