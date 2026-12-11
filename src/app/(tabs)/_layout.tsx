import { Tabs } from 'expo-router';
import { TabBar } from '../../components/TabBar';
import { C } from '../../theme';

// Four tabs behind a floating capsule bar. Each screen draws its own header (logo, title),
// so the navigator's header is off. Settings is not a tab: it opens from Home.
// Switching tabs shifts the pages left or right, in the same direction the bar's pill slides.
export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: C.bg }, animation: 'shift' }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="transactions" options={{ title: 'Transactions' }} />
      <Tabs.Screen name="insights" options={{ title: 'Insights' }} />
      <Tabs.Screen name="plan" options={{ title: 'Plan' }} />
    </Tabs>
  );
}
