import { Stack } from 'expo-router/stack';
import { StatusBar } from 'expo-status-bar';

// Root navigator. The three tabs live inside the "(tabs)" group; screens that
// should cover the tab bar (e.g. the Review flow in Phase 2) will be added
// here later as siblings of "(tabs)".
export default function RootLayout() {
  return (
    <>
      <StatusBar style="dark" />
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}
