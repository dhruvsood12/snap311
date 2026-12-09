import { Tabs, router } from 'expo-router';
import { useEffect } from 'react';
import { TabBar } from '../../components/TabBar';
import { colors } from '../../theme';
import { welcome } from '../../welcomeStore';

export default function TabsLayout() {
  useEffect(() => {
    if (welcome.shouldShow()) {
      router.push('/welcome');
    }
  }, []);
  return (
    <Tabs
      backBehavior="history"
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}
    >
      <Tabs.Screen name="index" options={{ title: 'Report' }} />
      <Tabs.Screen name="map" options={{ title: 'Map' }} />
      <Tabs.Screen name="about" options={{ title: 'About' }} />
    </Tabs>
  );
}
