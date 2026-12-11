import { Barlow_400Regular } from '@expo-google-fonts/barlow/400Regular';
import { Barlow_500Medium } from '@expo-google-fonts/barlow/500Medium';
import { BarlowCondensed_600SemiBold } from '@expo-google-fonts/barlow-condensed/600SemiBold';
import { ConvexProvider } from 'convex/react';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { convex } from '../live';
import { colors } from '../theme';

function Screens() {
  const insets = useSafeAreaInsets();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background, paddingLeft: insets.left, paddingRight: insets.right },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
      <Stack.Screen name="result" />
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
  const [loaded, failed] = useFonts({ Barlow_400Regular, Barlow_500Medium, BarlowCondensed_600SemiBold });
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar style="light" />
      {loaded || failed ? (
        convex ? (
          <ConvexProvider client={convex}>
            <Screens />
          </ConvexProvider>
        ) : (
          <Screens />
        )
      ) : null}
    </View>
  );
}
