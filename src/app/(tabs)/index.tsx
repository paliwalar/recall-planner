import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { type ReactNode, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { describeRating } from '@/components/ratings';
import { Screen } from '@/components/Screen';
import { Banner, Button, EmptyNote, Row, SectionHeader, colors } from '@/components/ui';
import { loadTodayPlan } from '@/db/schedule';
import { useFocusLoad } from '@/hooks/useFocusLoad';
import { formatDateForDisplay } from '@/scheduler/dates';
import type { ForecastDay } from '@/scheduler/types';

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export default function TodayScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  // Reloaded every time this tab comes into view, e.g. after a review session,
  // so the plan and the week ahead always reflect the latest ratings.
  const data = useFocusLoad(() => loadTodayPlan(db), [db]);

  if (!data) return <Screen>{null}</Screen>;
  const { today, plan, ahead, forecast, reviewedTodayCount, courseCount } = data;
  const comingDays = forecast.slice(1); // forecast[0] is today, already shown above

  return (
    <Screen>
      <Text style={styles.date}>{formatDateForDisplay(today)}</Text>

      {plan.examsToday.map((exam) => (
        <Banner key={exam.id} kind="info">{`Exam today: ${exam.name}. Good luck!`}</Banner>
      ))}

      {plan.warnings.map(({ exam, minutesNeeded, minutesAvailable }) => (
        <Banner key={exam.id} kind="warning">
          {`Behind schedule for ${exam.name}: about ${minutesNeeded} min of review left, ` +
            `but only ${minutesAvailable} min before the exam at your daily limit.`}
        </Banner>
      ))}

      {courseCount === 0 ? (
        <>
          <EmptyNote>No courses yet. Add one to get started.</EmptyNote>
          <Button title="Add a course" onPress={() => router.push('/course/edit')} />
        </>
      ) : plan.items.length === 0 ? (
        <>
          <Text style={styles.bigMessage}>
            {reviewedTodayCount > 0
              ? `Done for today 🎉\n${plural(reviewedTodayCount, 'objective')} reviewed`
              : 'Nothing due today 🎉'}
          </Text>
          {/* Finished early? Offer the next planned day's work now. */}
          {ahead ? (
            <>
              <Button
                title={`Review more: ${plural(ahead.plan.items.length, 'objective')} · about ${ahead.plan.totalMinutes} min`}
                kind="secondary"
                onPress={() => router.push({ pathname: '/review', params: { ahead: '1' } })}
              />
              <EmptyNote>{`Optional. Gets ahead on the plan for ${formatDateForDisplay(ahead.fromDate)}.`}</EmptyNote>
            </>
          ) : null}
        </>
      ) : (
        <>
          <Text style={styles.summary}>
            {`${plural(plan.items.length, 'objective')} · about ${plan.totalMinutes} min`}
          </Text>
          {reviewedTodayCount > 0 ? (
            <EmptyNote>{`${reviewedTodayCount} already reviewed today.`}</EmptyNote>
          ) : null}
          <Button
            title={reviewedTodayCount > 0 ? 'Continue review' : 'Start review'}
            onPress={() => router.push('/review')}
          />

          {plan.groups.map((group) => (
            <GroupOfRows
              key={group.exam.id}
              title={group.exam.name}
              when={`${formatDateForDisplay(group.exam.date)} · in ${plural(group.daysLeft, 'day')}`}>
              {group.items.map((item) => (
                <Row
                  key={item.objective.id}
                  title={item.objective.text}
                  subtitle={`${item.isNew ? 'New' : describeRating(item.objective.rating)} · ${item.minutes} min`}
                />
              ))}
            </GroupOfRows>
          ))}
        </>
      )}

      {courseCount > 0 ? (
        <>
          <SectionHeader title="Next 7 days" />
          <Text style={styles.when}>An estimate, assuming you finish each day's plan. Tap a day to see it.</Text>
          {comingDays.map((day) => (
            <ForecastRow key={day.date} day={day} />
          ))}
        </>
      ) : null}
    </Screen>
  );
}

function GroupOfRows({ title, when, children }: { title: string; when: string; children: ReactNode }) {
  return (
    <>
      <SectionHeader title={title} />
      <Text style={styles.when}>{when}</Text>
      {children}
    </>
  );
}

/** One day of the week ahead. Tapping it shows or hides that day's objectives. */
function ForecastRow({ day }: { day: ForecastDay }) {
  const [open, setOpen] = useState(false);
  const newCount = day.items.filter((item) => item.isNew).length;

  const parts: string[] = [];
  for (const exam of day.examsToday) parts.push(`Exam: ${exam.name}`);
  if (day.items.length > 0) {
    parts.push(
      `${plural(day.items.length, 'objective')}${newCount > 0 ? ` (${newCount} new)` : ''} · about ${day.totalMinutes} min`
    );
  } else if (day.examsToday.length === 0) {
    parts.push('Nothing planned');
  }

  return (
    <>
      <Row
        title={formatDateForDisplay(day.date)}
        subtitle={parts.join('\n')}
        onPress={day.items.length > 0 ? () => setOpen(!open) : undefined}
      />
      {open
        ? day.items.map((item) => (
            <Text key={item.objective.id} style={styles.forecastItem}>
              {`• ${item.objective.text}  (${item.isNew ? 'new' : `rated ${item.objective.rating}`})`}
            </Text>
          ))
        : null}
    </>
  );
}

const styles = StyleSheet.create({
  date: { fontSize: 16, color: colors.muted },
  summary: { fontSize: 24, fontWeight: '700', color: colors.text },
  bigMessage: {
    fontSize: 22,
    fontWeight: '600',
    color: colors.text,
    textAlign: 'center',
    paddingVertical: 32,
    lineHeight: 32,
  },
  when: { fontSize: 14, color: colors.muted, marginTop: -8 },
  forecastItem: { fontSize: 15, color: colors.text, paddingHorizontal: 14, lineHeight: 21 },
});
