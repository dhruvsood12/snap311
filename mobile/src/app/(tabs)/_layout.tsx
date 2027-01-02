import { Redirect, Tabs } from 'expo-router';
import { useState } from 'react';
import { TabBar } from '../../components/TabBar';
import { useTheme } from '../../theme';
import { welcome } from '../../welcomeStore';

export default function TabsLayout() {
  const [first] = useState(() => welcome.shouldShow());
  const { colors } = useTheme();
  if (first) {
    return <Redirect href="/welcome" />;
  }
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}
    >
      <Tabs.Screen name="index" options={{ title: 'Report' }} />
      <Tabs.Screen name="map" options={{ title: 'Map' }} />
      <Tabs.Screen name="about" options={{ title: 'About', sceneStyle: { backgroundColor: colors.grouped } }} />
    </Tabs>
  );
}
