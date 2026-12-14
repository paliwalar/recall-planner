import { useLocalSearchParams, useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { RATINGS } from '@/components/ratings';
import { Screen } from '@/components/Screen';
import { Button, EmptyNote, Field, colors } from '@/components/ui';
import { getObjective } from '@/db/queries';
import { loadTodayPlan, recordReview } from '@/db/schedule';
import type { PlanItem } from '@/scheduler/types';

type Session = { today: string; items: PlanItem[] };

export default function ReviewScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  // "/review" is today's plan; "/review?ahead=1" is the "Review more" session.
  const params = useLocalSearchParams<{ ahead?: string }>();
  const isAhead = params.ahead === '1';

  // The list is fixed when the session starts, so it can't change under the user.
  const [session, setSession] = useState<Session | null>(null);
  const [index, setIndex] = useState(0);
  const [showRatings, setShowRatings] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadTodayPlan(db).then(({ today, plan, ahead }) =>
      setSession({ today, items: isAhead ? (ahead?.plan.items ?? []) : plan.items })
    );
  }, [db, isAhead]);

  // Fetch the user's "what I missed" note for the objective being shown.
  const currentId = session?.items[index]?.objective.id;
  useEffect(() => {
    setNote('');
    if (currentId === undefined) return;
    getObjective(db, currentId).then((objective) => setNote(objective?.recall_note ?? ''));
  }, [db, currentId]);

  if (!session) return <Screen>{null}</Screen>;
  const { today, items } = session;
  const total = items.length;

  if (index >= total) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Review' }} />
        <Text style={styles.doneTitle}>{total === 0 ? 'Nothing to review' : 'Session complete 🎉'}</Text>
        {total > 0 ? <EmptyNote>{`You reviewed ${total} objective${total === 1 ? '' : 's'}.`}</EmptyNote> : null}
        <Button title="Back to Today" onPress={() => router.back()} />
      </Screen>
    );
  }

  const item = items[index];

  async function rate(rating: number) {
    if (saving) return; // ignore double taps
    setSaving(true);
    try {
      // Saved straight away, so quitting halfway never loses a rating.
      await recordReview(db, item.objective.id, rating, today, note.trim());
      setIndex(index + 1);
      setShowRatings(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: `${index + 1} / ${total}` }} />

      <Text style={styles.exam}>{isAhead ? `${item.exam.name} · ahead of schedule` : item.exam.name}</Text>
      <View style={styles.card}>
        <Text style={styles.objective}>{item.objective.text}</Text>
      </View>

      {!showRatings ? (
        <>
          <EmptyNote>Explain it from memory: in your head, out loud or on paper.</EmptyNote>
          <Pressable
            onPress={() => setShowRatings(true)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.bigButton, styles.recalled, pressed && styles.pressed]}>
            <Text style={styles.bigButtonText}>I've recalled it</Text>
          </Pressable>
        </>
      ) : (
        <>
          {/* Only shown after recalling, so the note can't give the answer away. */}
          <Field
            label="What I missed (your note for next time)"
            value={note}
            onChangeText={setNote}
            placeholder="Optional. e.g. Forgot the effect on preload"
            multiline
            style={styles.noteInput}
          />
          <EmptyNote>How well did you know it?</EmptyNote>
          {RATINGS.map((rating) => (
            <Pressable
              key={rating.value}
              onPress={() => rate(rating.value)}
              disabled={saving}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.bigButton,
                { backgroundColor: rating.color },
                (pressed || saving) && styles.pressed,
              ]}>
              <Text style={styles.bigButtonText}>{`${rating.value}  ${rating.label}`}</Text>
            </Pressable>
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  exam: { fontSize: 15, color: colors.muted },
  card: {
    backgroundColor: colors.rowBackground,
    borderRadius: 14,
    padding: 20,
    minHeight: 160,
    justifyContent: 'center',
  },
  objective: { fontSize: 22, lineHeight: 30, color: colors.text, fontWeight: '500' },
  noteInput: { minHeight: 80 },
  bigButton: {
    minHeight: 64,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  recalled: { backgroundColor: colors.primary },
  bigButtonText: { color: '#fff', fontSize: 20, fontWeight: '700' },
  pressed: { opacity: 0.6 },
  doneTitle: { fontSize: 26, fontWeight: '700', color: colors.text, textAlign: 'center', paddingTop: 48 },
});
