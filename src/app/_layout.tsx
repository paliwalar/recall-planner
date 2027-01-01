import { Stack } from 'expo-router/stack';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';

import { migrate } from '@/db/migrations';

// Root of the app. SQLiteProvider opens the database file, runs any pending
// migrations (onInit), and only then shows the screens. Any screen can get
// the database with useSQLiteContext().
export default function RootLayout() {
  return (
    <SQLiteProvider databaseName="recall-planner.db" onInit={migrate}>
      <StatusBar style="dark" />
      {/* The tabs are one entry in this stack; the other screens slide in over them. */}
      <Stack screenOptions={{ headerBackTitle: 'Back' }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="course/[id]" options={{ title: 'Course' }} />
        <Stack.Screen name="course/edit" options={{ title: 'Course' }} />
        <Stack.Screen name="exam/[id]" options={{ title: 'Exam' }} />
        <Stack.Screen name="exam/edit" options={{ title: 'Exam' }} />
        <Stack.Screen name="objective/edit" options={{ title: 'Objective' }} />
        <Stack.Screen name="note/[id]" options={{ title: 'Document' }} />
        <Stack.Screen name="note/add" options={{ title: 'Add notes' }} />
        <Stack.Screen name="review" options={{ title: 'Review', headerBackTitle: 'Stop' }} />
      </Stack>
    </SQLiteProvider>
  );
}
