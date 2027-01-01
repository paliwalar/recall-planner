import { useLocalSearchParams, useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';

import { Screen } from '@/components/Screen';
import { Button, EmptyNote, Row, SectionHeader } from '@/components/ui';
import { describeRating } from '@/components/ratings';
import { getCourse, listExams, listNotes, listObjectives } from '@/db/queries';
import { loadSchedulerData } from '@/db/schedule';
import { useFocusLoad } from '@/hooks/useFocusLoad';
import { formatDateForDisplay } from '@/scheduler/dates';
import { examReadiness } from '@/scheduler/plan';

export default function CourseDetailScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const courseId = Number(params.id);

  const data = useFocusLoad(async () => {
    const [course, exams, notes, objectives, schedulerData] = await Promise.all([
      getCourse(db, courseId),
      listExams(db, courseId),
      listNotes(db, courseId),
      listObjectives(db, courseId),
      loadSchedulerData(db),
    ]);
    // Readiness per exam: % of its objectives rated 3 or 4 ("—" if it has none).
    const readiness = new Map(exams.map((exam) => [exam.id, examReadiness(exam.id, schedulerData.objectives)]));
    return { course, exams, notes, objectives, readiness };
  }, [db, courseId]);

  if (!data) return <Screen>{null}</Screen>;
  const { course, exams, notes, objectives, readiness } = data;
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
          subtitle={`${formatDateForDisplay(exam.date)} · Ready: ${
            readiness.get(exam.id) == null ? '—' : `${readiness.get(exam.id)}%`
          }`}
          // Opens the exam's breakdown; editing the exam is a button on that screen.
          onPress={() => router.push({ pathname: '/exam/[id]', params: { id: exam.id } })}
        />
      ))}

      <SectionHeader
        title="Notes"
        actionLabel="Add PDF"
        onAction={() => router.push({ pathname: '/note/add', params: { courseId } })}
      />
      {notes.length === 0 ? (
        <EmptyNote>No notes yet. Add a PDF to turn it into objectives automatically.</EmptyNote>
      ) : null}
      {notes.map((note) => (
        <Row
          key={note.id}
          title={note.title}
          subtitle={`${note.objective_count} objective${note.objective_count === 1 ? '' : 's'}${
            note.page_count ? ` · ${note.page_count} page${note.page_count === 1 ? '' : 's'}` : ''
          }`}
          // Opens the document: tag it to exams, see its objectives, delete it.
          onPress={() => router.push({ pathname: '/note/[id]', params: { id: note.id } })}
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
          subtitle={`${describeRating(objective.rating)} · ${
            objective.exam_names ? `Exams: ${objective.exam_names}` : 'Not linked to an exam'
          }`}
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
