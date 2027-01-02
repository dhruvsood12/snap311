import type { BottomTabBarProps } from 'expo-router/tabs';
import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { CHROME_FONT_SCALE, Text } from './Text';
import { Icon, IconName } from './Icon';
import { hairline, themed, useTheme } from '../theme';
import { textScale } from '../textScale';

const TAB_ROLES = Platform.select({ ios: { bar: 'tabbar', tab: 'button' }, default: { bar: 'tablist', tab: 'tab' } } as const);

const TAB_ICONS: Record<string, { rest: IconName; selected: IconName }> = {
  index: { rest: 'camera', selected: 'cameraFill' },
  map: { rest: 'map', selected: 'mapFill' },
  about: { rest: 'info', selected: 'infoFill' },
};

export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const page = StyleSheet.flatten(descriptors[state.routes[state.index].key].options.sceneStyle);
  const iconSize = Math.round(24 * textScale(fontScale, CHROME_FONT_SCALE));
  return (
    <View style={[styles.dock, { paddingBottom: insets.bottom, backgroundColor: page?.backgroundColor ?? colors.background }]}>
      <View style={styles.capsule}>
        <View style={styles.glass} />
        <View style={styles.tabs} accessibilityRole={TAB_ROLES.bar}>
          {state.routes.map((route, index) => {
            const focused = index === state.index;
            const label = descriptors[route.key].options.title ?? route.name;
            const icons = TAB_ICONS[route.name] ?? TAB_ICONS.about;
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
                style={({ pressed }) => [styles.tab, focused && styles.tabSelected, pressed && styles.tabPressed]}
              >
                <Icon name={focused ? icons.selected : icons.rest} size={iconSize} color={focused ? colors.accentText : colors.text} />
                <Text style={[styles.text, focused && styles.textActive]} maxFontSizeMultiplier={CHROME_FONT_SCALE}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const useStyles = themed(({ colors, shadow, glassOpacity }) =>
  StyleSheet.create({
    dock: { alignItems: 'center', paddingTop: 6 },
    capsule: { marginBottom: 8, borderRadius: 31, ...shadow.float },
    glass: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderRadius: 31,
      borderWidth: hairline,
      borderColor: colors.border,
      backgroundColor: colors.glass,
      opacity: glassOpacity,
    },
    tabs: { flexDirection: 'row', padding: 4 },
    tab: {
      minHeight: 54,
      minWidth: 88,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderRadius: 27,
    },
    tabSelected: { backgroundColor: colors.raised },
    tabPressed: { backgroundColor: colors.pressed },
    text: { fontSize: 11, lineHeight: 13, fontWeight: '500', color: colors.text },
    textActive: { color: colors.accentText, fontWeight: '600' },
  }),
);
