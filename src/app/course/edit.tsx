import { useLocalSearchParams, useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { Screen } from '@/components/Screen';
import { Button, Field } from '@/components/ui';
import { createCourse, deleteCourse, getCourse, renameCourse } from '@/db/queries';

// One screen for both "Add course" (no id in the URL) and "Edit course" (id given).
export default function CourseEditScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const courseId = params.id ? Number(params.id) : null;

  const [name, setName] = useState('');

  // When editing, fill the box with the current name.
  useEffect(() => {
    if (courseId === null) return;
    getCourse(db, courseId).then((course) => {
      if (course) setName(course.name);
    });
  }, [db, courseId]);

  const trimmedName = name.trim();

  async function save() {
    if (courseId === null) {
      const newId = await createCourse(db, trimmedName);
      // "replace" so that Back from the new course goes to the list, not this form.
      router.replace({ pathname: '/course/[id]', params: { id: newId } });
    } else {
      await renameCourse(db, courseId, trimmedName);
      router.back();
    }
  }

  function confirmDelete() {
    if (courseId === null) return;
    Alert.alert(
      'Delete this course?',
      'Its exams, notes, objectives and review history will be deleted too. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteCourse(db, courseId);
            router.dismissAll(); // back to the tabs
          },
        },
      ]
    );
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: courseId === null ? 'Add course' : 'Edit course' }} />
      <Field
        label="Course name"
        value={name}
        onChangeText={setName}
        placeholder="e.g. Cardiology"
        autoFocus={courseId === null}
        returnKeyType="done"
      />
      <Button title="Save" onPress={save} disabled={trimmedName === ''} />
      {courseId !== null ? <Button title="Delete course" kind="danger" onPress={confirmDelete} /> : null}
    </Screen>
  );
}
