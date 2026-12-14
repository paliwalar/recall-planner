import Constants from 'expo-constants';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text } from 'react-native';

import { DateField } from '@/components/DateField';
import { Screen } from '@/components/Screen';
import { Button, EmptyNote, Field, SectionHeader, colors } from '@/components/ui';
import { resetDatabase } from '@/db/schedule';
import { getSetting, getToday, setSetting } from '@/db/settings';
import { formatDateForDisplay } from '@/scheduler/dates';

const TAPS_TO_UNLOCK_DEVELOPER = 5;

export default function SettingsScreen() {
  const db = useSQLiteContext();
  const [minutesText, setMinutesText] = useState('');
  const [todayOverride, setTodayOverride] = useState('');
  const [appToday, setAppToday] = useState('');
  const [versionTaps, setVersionTaps] = useState(0);

  async function loadSettings() {
    setMinutesText(await getSetting(db, 'daily_minutes_cap'));
    setTodayOverride(await getSetting(db, 'dev_today_override'));
    setAppToday(await getToday(db));
  }

  useEffect(() => {
    loadSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db]);

  const minutes = Number(minutesText);
  const minutesValid = /^\d+$/.test(minutesText) && minutes >= 5 && minutes <= 600;

  // Saved as you type, as soon as the number is valid.
  async function changeMinutes(text: string) {
    const digitsOnly = text.replace(/\D/g, '');
    setMinutesText(digitsOnly);
    const value = Number(digitsOnly);
    if (digitsOnly !== '' && value >= 5 && value <= 600) {
      await setSetting(db, 'daily_minutes_cap', String(value));
    }
  }

  async function changeTodayOverride(date: string) {
    await setSetting(db, 'dev_today_override', date);
    await loadSettings();
  }

  function confirmReset() {
    Alert.alert('Reset database?', 'Deletes ALL courses, exams, objectives and reviews. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete everything',
        style: 'destructive',
        onPress: async () => {
          await resetDatabase(db);
          await loadSettings();
        },
      },
    ]);
  }

  const developerUnlocked = versionTaps >= TAPS_TO_UNLOCK_DEVELOPER;

  return (
    <Screen>
      <Field
        label="Daily study limit (minutes)"
        value={minutesText}
        onChangeText={changeMinutes}
        keyboardType="number-pad"
        maxLength={3}
        error={minutesValid ? undefined : 'Enter a number between 5 and 600.'}
      />
      <EmptyNote>Each day's plan stops adding objectives once it reaches this many minutes.</EmptyNote>

      {/* Tapping the version label 5 times reveals the Developer section. */}
      <Text style={styles.version} onPress={() => setVersionTaps((taps) => taps + 1)} suppressHighlighting>
        {`Recall Planner ${Constants.expoConfig?.version ?? ''}`}
      </Text>

      {developerUnlocked ? (
        <>
          <SectionHeader title="Developer" />
          <EmptyNote>{`The app currently thinks today is ${appToday ? formatDateForDisplay(appToday) : '…'}.`}</EmptyNote>
          <DateField label="Override today" value={todayOverride} onChange={changeTodayOverride} />
          {todayOverride !== '' ? (
            <Button title="Use the real date again" kind="secondary" onPress={() => changeTodayOverride('')} />
          ) : null}
          <Button title="Reset database" kind="danger" onPress={confirmReset} />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  version: { fontSize: 14, color: colors.muted, textAlign: 'center', paddingVertical: 16 },
});
