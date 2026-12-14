import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { Screen } from '@/components/Screen';
import { Button, EmptyNote, Row } from '@/components/ui';
import { listCourses } from '@/db/queries';
import { useFocusLoad } from '@/hooks/useFocusLoad';

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export default function CoursesScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const courses = useFocusLoad(() => listCourses(db), [db]);

  return (
    <Screen>
      {courses?.length === 0 ? <EmptyNote>No courses yet. Add your first one below.</EmptyNote> : null}

      {courses?.map((course) => (
        <Row
          key={course.id}
          title={course.name}
          subtitle={`${plural(course.exam_count, 'exam')} · ${plural(course.objective_count, 'objective')}`}
          onPress={() => router.push({ pathname: '/course/[id]', params: { id: course.id } })}
        />
      ))}

      <Button title="Add course" onPress={() => router.push('/course/edit')} />
    </Screen>
  );
}
