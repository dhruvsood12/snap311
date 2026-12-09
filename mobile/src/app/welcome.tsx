import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, ScrollView, StyleSheet, View, findNodeHandle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '../components/Text';
import { Label, PrimaryButton, SecondaryButton, TextLink } from '../components/ui';
import { colors, type } from '../theme';
import { WELCOME_CARDS, welcomeHeadingLabel, welcomePosition } from '../welcome';
import { welcome } from '../welcomeStore';

const FOCUS_DELAY_MS = 250;

export default function WelcomeScreen() {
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
    const timer = setTimeout(() => {
      const node = findNodeHandle(heading.current);
      if (node) {
        AccessibilityInfo.setAccessibilityFocus(node);
      }
    }, FOCUS_DELAY_MS);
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
      style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
      collapsable={false}
      onAccessibilityEscape={close}
    >
      <View style={styles.body}>
        <View style={styles.top}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Label color={colors.muted}>{welcomePosition(index)}</Label>
          </View>
          <TextLink label={fromAbout ? 'Close' : 'Skip'} onPress={close} />
        </View>
        <ScrollView key={index} contentContainerStyle={styles.content}>
          <Text ref={heading} style={type.title} accessibilityRole="header" accessibilityLabel={welcomeHeadingLabel(index)}>
            {card.title}
          </Text>
          <Text style={type.body}>{card.body}</Text>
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

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1, paddingHorizontal: 20, paddingBottom: 14 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  content: { paddingTop: 16, paddingBottom: 24, gap: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 12 },
  action: { flexGrow: 1, flexBasis: 140 },
});
