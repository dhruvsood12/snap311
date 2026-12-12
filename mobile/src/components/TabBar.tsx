import type { BottomTabBarProps } from 'expo-router/tabs';
import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { CHROME_FONT_SCALE, Text } from './Text';
import { Icon, IconName } from './Icon';
import { hairline, themed, useTheme } from '../theme';
import { textScale } from '../textScale';

const TAB_ROLES = Platform.select({ ios: { bar: 'tabbar', tab: 'button' }, default: { bar: 'tablist', tab: 'tab' } } as const);

const TAB_ICONS: Record<string, IconName> = { index: 'camera', map: 'map', about: 'info' };

export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const iconSize = Math.round(20 * textScale(fontScale, CHROME_FONT_SCALE));
  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom }]} accessibilityRole={TAB_ROLES.bar}>
      {state.routes.map((route, index) => {
        const focused = index === state.index;
        const label = descriptors[route.key].options.title ?? route.name;
        return (
          <Pressable
            key={route.key}
            accessibilityRole={TAB_ROLES.tab}
            accessibilityState={{ selected: focused }}
            onPress={() => {
              const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) {
                navigateToTab(route.key);
              }
            }}
            style={({ pressed }) => [styles.tab, pressed && styles.tabPressed]}
          >
            <View style={[styles.indicator, focused && styles.indicatorActive]} />
            <Icon name={TAB_ICONS[route.name] ?? 'info'} size={iconSize} color={focused ? colors.text : colors.textFaint} strokeWidth={focused ? 2 : 1.5} />
            <Text style={[styles.text, focused && styles.textActive]} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = themed(({ colors }) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      borderTopWidth: hairline,
      borderTopColor: colors.border,
      backgroundColor: colors.surface,
    },
    tab: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', gap: 2, paddingTop: 6, paddingBottom: 4 },
    tabPressed: { backgroundColor: colors.pressed },
    indicator: { position: 'absolute', top: 0, height: 2, width: 24, borderRadius: 1, backgroundColor: 'transparent' },
    indicatorActive: { backgroundColor: colors.accentBorder },
    text: { fontSize: 11, lineHeight: 14, fontWeight: '500', color: colors.textFaint },
    textActive: { color: colors.text, fontWeight: '600' },
  }),
);
