import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '../components/Text';
import { FOCUS_DELAY_MS, GroupedList, Label, PrimaryButton, SecondaryButton, TextLink, moveFocus } from '../components/ui';
import { inOwnWindow } from '../latePress';
import { themed, useTheme } from '../theme';
import { WELCOME_CARDS, welcomeHeadingLabel, welcomePosition } from '../welcome';
import { welcome } from '../welcomeStore';

export default function WelcomeScreen() {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const fromAbout = from === 'about';
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  const heading = useRef<ComponentRef<typeof Text>>(null);
  const closed = useRef(false);
  const card = WELCOME_CARDS[index];
  const last = index === WELCOME_CARDS.length - 1;

  const close = useCallback(() => {
    if (closed.current) {
      return;
    }
    closed.current = true;
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, []);

  useEffect(() => {
    welcome.opened();
  }, []);
  useEffect(() => () => welcome.markSeen(), []);

  useEffect(() => {
    const timer = setTimeout(() => moveFocus(heading.current), FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [index]);

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        close();
        return true;
      });
      return () => subscription.remove();
    }, [close]),
  );

  return (
    <View
      {...(fromAbout && inOwnWindow)}
      style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
      collapsable={false}
      onAccessibilityEscape={close}
    >
      <View style={styles.body}>
        <View style={styles.top}>
          <View style={styles.progress} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={styles.segments}>
              {WELCOME_CARDS.map((shown, step) => (
                <View key={shown.title} style={[styles.segment, step <= index && styles.segmentDone]} />
              ))}
            </View>
            <Label color={colors.muted}>{welcomePosition(index)}</Label>
          </View>
          <TextLink label={fromAbout ? 'Close' : 'Skip'} onPress={close} />
        </View>
        <ScrollView key={index} contentContainerStyle={styles.content}>
          <GroupedList>
            <View style={styles.card}>
              <Text ref={heading} style={type.title} accessibilityRole="header" accessibilityLabel={welcomeHeadingLabel(index)}>
                {card.title}
              </Text>
              <Text style={type.bodyLarge}>{card.body}</Text>
            </View>
          </GroupedList>
        </ScrollView>
        <View style={styles.actions}>
          {index > 0 ? <SecondaryButton label="Back" onPress={() => setIndex(index - 1)} style={styles.action} /> : null}
          <View style={styles.action}>
            <PrimaryButton label={last ? (fromAbout ? 'Done' : 'Get started') : 'Next'} onPress={last ? close : () => setIndex(index + 1)} />
          </View>
        </View>
      </View>
    </View>
  );
}

const useStyles = themed(({ colors }) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1, paddingHorizontal: 20, paddingBottom: 14 },
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 0 },
  segments: { flexDirection: 'row', gap: 4 },
  segment: { width: 20, height: 3, borderRadius: 2, backgroundColor: colors.border },
  segmentDone: { backgroundColor: colors.accentBorder },
  content: { paddingTop: 16, paddingBottom: 24 },
  card: { padding: 20, gap: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 12 },
  action: { flexGrow: 1, flexBasis: 140 },
}),
);
