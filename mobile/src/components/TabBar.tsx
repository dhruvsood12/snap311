import type { BottomTabBarProps } from 'expo-router/tabs';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { CHROME_FONT_SCALE, Text } from './Text';
import { colors, fonts } from '../theme';

const TAB_ROLES = Platform.select({ ios: { bar: 'tabbar', tab: 'button' }, default: { bar: 'tablist', tab: 'tab' } } as const);

export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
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
            style={[styles.tab, focused && styles.tabActive]}
          >
            <Text style={[styles.text, focused && styles.textActive]} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
  },
  tab: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  tabActive: { borderTopWidth: 2, borderTopColor: colors.accent, marginTop: -1 },
  text: {
    fontFamily: fonts.heading,
    fontSize: 13,
    letterSpacing: 1.3,
    textTransform: 'uppercase',
    color: colors.faint,
  },
  textActive: { color: colors.text },
});
