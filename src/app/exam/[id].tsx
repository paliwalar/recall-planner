import { useLocalSearchParams, useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { StyleSheet, Text, View } from 'react-native';

import { RATINGS, describeRating } from '@/components/ratings';
import { Screen } from '@/components/Screen';
import { Button, EmptyNote, Row, SectionHeader, colors } from '@/components/ui';
import { getExam, listExamObjectives } from '@/db/queries';
import { getToday } from '@/db/settings';
import { useFocusLoad } from '@/hooks/useFocusLoad';
import { daysBetween, formatDateForDisplay } from '@/scheduler/dates';

const UNRATED_COLOR = '#c4c4cc';

function describeDaysLeft(daysLeft: number): string {
  if (daysLeft < 0) return 'already happened';
  if (daysLeft === 0) return 'today';
  return `in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`;
}

// Shows how close one exam is to ready, objective by objective.
export default function ExamDetailScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const examId = Number(params.id);

  const data = useFocusLoad(async () => {
    const [exam, objectives, today] = await Promise.all([
      getExam(db, examId),
      listExamObjectives(db, examId),
      getToday(db),
    ]);
    return { exam, objectives, today };
  }, [db, examId]);

  if (!data) return <Screen>{null}</Screen>;
  const { exam, objectives, today } = data;
  if (!exam) {
    return (
      <Screen>
        <EmptyNote>This exam no longer exists.</EmptyNote>
      </Screen>
    );
  }

  const total = objectives.length;
  const countWithRating = (rating: number) => objectives.filter((o) => o.rating === rating).length;
  const percent = (count: number) => (total === 0 ? 0 : Math.round((count / total) * 100));
  const fours = countWithRating(4);
  const threes = countWithRating(3);

  // Strongest on the left of the bar, not-yet-reviewed on the right.
  const segments = [
    ...[...RATINGS].reverse().map((r) => ({ key: r.value, count: countWithRating(r.value), color: r.color, label: `${r.value} · ${r.label}` })),
    { key: 0, count: countWithRating(0), color: UNRATED_COLOR, label: 'Not reviewed yet' },
  ];

  return (
    <Screen>
      <Stack.Screen options={{ title: exam.name }} />
      <Text style={styles.date}>{`${formatDateForDisplay(exam.date)} · ${describeDaysLeft(daysBetween(today, exam.date))}`}</Text>

      {total === 0 ? (
        <EmptyNote>No objectives are linked to this exam yet. Open an objective and tick this exam to link it.</EmptyNote>
      ) : (
        <>
          <Text style={styles.headline}>{`${fours} of ${total} at "Could teach it"`}</Text>
          <Text style={styles.sub}>
            {`All 4s: ${percent(fours)}% · Rated 3 or 4: ${percent(fours + threes)}%`}
          </Text>

          <View style={styles.bar}>
            {segments
              .filter((segment) => segment.count > 0)
              .map((segment) => (
                <View key={segment.key} style={{ flex: segment.count, backgroundColor: segment.color }} />
              ))}
          </View>
          {segments.map((segment) => (
            <View key={segment.key} style={styles.legendRow}>
              <View style={[styles.dot, { backgroundColor: segment.color }]} />
              <Text style={styles.legendLabel}>{segment.label}</Text>
              <Text style={styles.legendCount}>{segment.count}</Text>
            </View>
          ))}

          <SectionHeader title="Objectives, weakest first" />
          {objectives.map((objective) => {
            const color = RATINGS.find((r) => r.value === objective.rating)?.color ?? UNRATED_COLOR;
            const lines = [describeRating(objective.rating)];
            if (objective.last_reviewed) lines[0] += ` · last reviewed ${formatDateForDisplay(objective.last_reviewed)}`;
            if (objective.recall_note) lines.push(`Missed: ${objective.recall_note}`);
            return (
              <Row
                key={objective.id}
                title={objective.text}
                subtitle={lines.join('\n')}
                left={<View style={[styles.ratingBadge, { backgroundColor: color }]}>
                  <Text style={styles.ratingBadgeText}>{objective.rating === 0 ? '–' : objective.rating}</Text>
                </View>}
                onPress={() =>
                  router.push({
                    pathname: '/objective/edit',
                    params: { courseId: exam.course_id, id: objective.id },
                  })
                }
              />
            );
          })}
        </>
      )}

      <SectionHeader title="Exam" />
      <Button
        title="Edit or delete exam"
        kind="secondary"
        onPress={() => router.push({ pathname: '/exam/edit', params: { courseId: exam.course_id, id: exam.id } })}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  date: { fontSize: 16, color: colors.muted },
  headline: { fontSize: 24, fontWeight: '700', color: colors.text },
  sub: { fontSize: 15, color: colors.muted, marginTop: -6 },
  bar: { flexDirection: 'row', height: 18, borderRadius: 9, overflow: 'hidden' },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 14, height: 14, borderRadius: 7 },
  legendLabel: { flex: 1, fontSize: 16, color: colors.text },
  legendCount: { fontSize: 16, fontWeight: '600', color: colors.text },
  ratingBadge: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  ratingBadgeText: { color: '#fff', fontSize: 17, fontWeight: '700' },
});
