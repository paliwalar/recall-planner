import { useLocalSearchParams, useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';

import { Screen } from '@/components/Screen';
import { Button, EmptyNote, Row, SectionHeader } from '@/components/ui';
import { getCourse, listExams, listObjectives } from '@/db/queries';
import { useFocusLoad } from '@/hooks/useFocusLoad';
import { formatDateForDisplay } from '@/scheduler/dates';

export default function CourseDetailScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const courseId = Number(params.id);

  const data = useFocusLoad(async () => {
    const [course, exams, objectives] = await Promise.all([
      getCourse(db, courseId),
      listExams(db, courseId),
      listObjectives(db, courseId),
    ]);
    return { course, exams, objectives };
  }, [db, courseId]);

  if (!data) return <Screen>{null}</Screen>;
  const { course, exams, objectives } = data;
  if (!course) {
    return (
      <Screen>
        <EmptyNote>This course no longer exists.</EmptyNote>
      </Screen>
    );
  }

  return (
    <Screen>
      {/* Puts the course name in the bar at the top of the screen. */}
      <Stack.Screen options={{ title: course.name }} />

      <SectionHeader
        title="Exams"
        actionLabel="Add exam"
        onAction={() => router.push({ pathname: '/exam/edit', params: { courseId } })}
      />
      {exams.length === 0 ? <EmptyNote>No exams yet.</EmptyNote> : null}
      {exams.map((exam) => (
        <Row
          key={exam.id}
          title={exam.name}
          subtitle={formatDateForDisplay(exam.date)}
          onPress={() => router.push({ pathname: '/exam/edit', params: { courseId, id: exam.id } })}
        />
      ))}

      <SectionHeader
        title={`Objectives (${objectives.length})`}
        actionLabel="Add objective"
        onAction={() => router.push({ pathname: '/objective/edit', params: { courseId } })}
      />
      {objectives.length === 0 ? <EmptyNote>No objectives yet.</EmptyNote> : null}
      {objectives.map((objective) => (
        <Row
          key={objective.id}
          title={objective.text}
          subtitle={objective.exam_names ? `Exams: ${objective.exam_names}` : 'Not linked to an exam'}
          onPress={() =>
            router.push({ pathname: '/objective/edit', params: { courseId, id: objective.id } })
          }
        />
      ))}

      <SectionHeader title="Course" />
      <Button
        title="Rename or delete course"
        kind="secondary"
        onPress={() => router.push({ pathname: '/course/edit', params: { id: courseId } })}
      />
    </Screen>
  );
}
