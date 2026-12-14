import { useLocalSearchParams, useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { DateField } from '@/components/DateField';
import { Screen } from '@/components/Screen';
import { Button, Field } from '@/components/ui';
import { createExam, deleteExam, getExam, updateExam } from '@/db/queries';
import { isValidDate } from '@/scheduler/dates';

// "Add exam" (courseId only) and "Edit exam" (courseId + id).
export default function ExamEditScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const params = useLocalSearchParams<{ courseId: string; id?: string }>();
  const courseId = Number(params.courseId);
  const examId = params.id ? Number(params.id) : null;

  const [name, setName] = useState('');
  const [date, setDate] = useState('');

  useEffect(() => {
    if (examId === null) return;
    getExam(db, examId).then((exam) => {
      if (exam) {
        setName(exam.name);
        setDate(exam.date);
      }
    });
  }, [db, examId]);

  const trimmedName = name.trim();
  const dateIsValid = isValidDate(date); // false until a date has been chosen

  async function save() {
    if (examId === null) {
      await createExam(db, courseId, trimmedName, date);
    } else {
      await updateExam(db, examId, trimmedName, date);
    }
    router.back();
  }

  function confirmDelete() {
    if (examId === null) return;
    Alert.alert('Delete this exam?', 'Objectives are kept, but they will no longer be linked to this exam.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteExam(db, examId);
          router.back();
        },
      },
    ]);
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: examId === null ? 'Add exam' : 'Edit exam' }} />
      <Field
        label="Exam name"
        value={name}
        onChangeText={setName}
        placeholder="e.g. Midterm"
        autoFocus={examId === null}
      />
      <DateField label="Exam date" value={date} onChange={setDate} />
      <Button title="Save" onPress={save} disabled={trimmedName === '' || !dateIsValid} />
      {examId !== null ? <Button title="Delete exam" kind="danger" onPress={confirmDelete} /> : null}
    </Screen>
  );
}
