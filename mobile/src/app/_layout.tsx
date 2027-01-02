import { ConvexProvider } from 'convex/react';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { listening } from '../latePress';
import { convex } from '../live';
import { loadJournal, sweepPhotoCache } from '../photo';
import { useReduceMotion } from '../reduceMotion';
import { useTheme } from '../theme';

function Screens() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const reduceMotion = useReduceMotion();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background, paddingLeft: insets.left, paddingRight: insets.right },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
      <Stack.Screen name="result" options={{ animation: reduceMotion ? 'fade' : 'default' }} />
      <Stack.Screen name="privacy" options={{ animation: reduceMotion ? 'fade' : 'default' }} />
      <Stack.Screen name="terms" options={{ animation: reduceMotion ? 'fade' : 'default' }} />
      <Stack.Screen
        name="welcome"
        options={({ route }) => ({
          presentation: (route.params as { from?: string } | undefined)?.from === 'about' ? 'fullScreenModal' : 'card',
          animation: 'fade',
        })}
      />
    </Stack>
  );
}

export default function RootLayout() {
  useEffect(() => {
    loadJournal();
    sweepPhotoCache();
  }, []);
  const { scheme, colors } = useTheme();
  const navigation = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return (
    <ThemeProvider
      value={{
        ...navigation,
        dark: scheme === 'dark',
        colors: {
          ...navigation.colors,
          primary: colors.accentText,
          background: colors.background,
          card: colors.surface,
          text: colors.text,
          border: colors.border,
          notification: colors.dangerFill,
        },
      }}
    >
      <View {...listening} style={{ flex: 1, backgroundColor: colors.background }}>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        {convex ? (
          <ConvexProvider client={convex}>
            <Screens />
          </ConvexProvider>
        ) : (
          <Screens />
        )}
      </View>
    </ThemeProvider>
  );
}
