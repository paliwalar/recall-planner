import { Tabs } from 'expo-router/js-tabs';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import type { ColorValue } from 'react-native';

// Small helper so each tab can pick an SF Symbol (Apple's built-in icon set).
function tabIcon(name: SFSymbol) {
  return ({ color, size }: { color: ColorValue; size: number }) => (
    <SymbolView name={name} tintColor={color} size={size} />
  );
}

export default function TabsLayout() {
  return (
    <Tabs>
      <Tabs.Screen name="index" options={{ title: 'Today', tabBarIcon: tabIcon('calendar') }} />
      <Tabs.Screen
        name="courses"
        options={{ title: 'Courses', tabBarIcon: tabIcon('books.vertical') }}
      />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: tabIcon('gearshape') }} />
    </Tabs>
  );
}
