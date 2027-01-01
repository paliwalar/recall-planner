import { useLocalSearchParams, useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert } from 'react-native';

import { describeRating } from '@/components/ratings';
import { Screen } from '@/components/Screen';
import { Button, CheckRow, EmptyNote, Row, SectionHeader } from '@/components/ui';
import {
  deleteNote,
  getNote,
  getNoteExamCounts,
  listExams,
  listNoteObjectives,
  setNoteExam,
} from '@/db/queries';
import { useFocusLoad } from '@/hooks/useFocusLoad';
import { formatDateForDisplay } from '@/scheduler/dates';

// One uploaded document: which exams it is for, and the objectives in it.
export default function NoteDetailScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const noteId = Number(params.id);

  // Increasing this number makes the screen load its data again (used after tagging an exam).
  const [reloadCount, setReloadCount] = useState(0);

  const data = useFocusLoad(async () => {
    const note = await getNote(db, noteId);
    if (!note) return { note: null };
    const [exams, objectives, examCounts] = await Promise.all([
      listExams(db, note.course_id),
      listNoteObjectives(db, noteId),
      getNoteExamCounts(db, noteId),
    ]);
    return { note, exams, objectives, examCounts };
  }, [db, noteId, reloadCount]);

  if (!data) return <Screen>{null}</Screen>;
  if (!data.note) {
    return (
      <Screen>
        <EmptyNote>This document no longer exists.</EmptyNote>
      </Screen>
    );
  }
  const { note, exams, objectives, examCounts } = data;
  const total = objectives.length;

  async function toggleExam(examId: number, allLinked: boolean) {
    await setNoteExam(db, noteId, examId, !allLinked);
    setReloadCount((count) => count + 1);
  }

  function confirmDelete() {
    const remove = async (deleteObjectives: boolean) => {
      await deleteNote(db, noteId, deleteObjectives);
      router.back();
    };
    Alert.alert('Delete this document?', 'Objectives that another document also covers are always kept.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete, but keep its objectives', onPress: () => remove(false) },
      { text: 'Delete it and its objectives', style: 'destructive', onPress: () => remove(true) },
    ]);
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: note.title }} />
      <EmptyNote>{`From ${note.source_filename}`}</EmptyNote>

      <SectionHeader title="Which exams is this document for?" />
      <EmptyNote>
        {exams.length === 0
          ? 'This course has no exams yet.'
          : 'Ticking an exam links every objective below to it. Unticking removes them all from it.'}
      </EmptyNote>
      {exams.map((exam) => {
        const linked = examCounts.get(exam.id) ?? 0;
        const allLinked = total > 0 && linked === total;
        const partly = linked > 0 && !allLinked;
        return (
          <CheckRow
            key={exam.id}
            title={exam.name}
            subtitle={
              formatDateForDisplay(exam.date) + (partly ? ` · ${linked} of ${total} objectives linked` : '')
            }
            state={allLinked ? 'on' : partly ? 'partly' : 'off'}
            onPress={() => toggleExam(exam.id, allLinked)}
          />
        );
      })}

      <SectionHeader title={`Objectives (${total})`} />
      {total === 0 ? <EmptyNote>No objectives are left in this document.</EmptyNote> : null}
      {objectives.map((objective) => (
        <Row
          key={objective.id}
          title={objective.text}
          subtitle={
            describeRating(objective.rating) +
            (objective.note_id === noteId ? '' : ' · Was already in this course')
          }
          onPress={() =>
            router.push({
              pathname: '/objective/edit',
              params: { courseId: note.course_id, id: objective.id },
            })
          }
        />
      ))}

      <SectionHeader title="Document" />
      <Button title="Delete document" kind="danger" onPress={confirmDelete} />
    </Screen>
  );
}
