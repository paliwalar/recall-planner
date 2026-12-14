import { useLocalSearchParams, useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text } from 'react-native';

import { Screen } from '@/components/Screen';
import { Button, EmptyNote, Field, Row, SectionHeader, colors } from '@/components/ui';
import {
  createObjective,
  deleteObjective,
  type Exam,
  getObjective,
  getObjectiveExamIds,
  listExams,
  updateObjective,
} from '@/db/queries';
import { formatDateForDisplay } from '@/scheduler/dates';

// "Add objective" (courseId only) and "Edit objective" (courseId + id).
export default function ObjectiveEditScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const params = useLocalSearchParams<{ courseId: string; id?: string }>();
  const courseId = Number(params.courseId);
  const objectiveId = params.id ? Number(params.id) : null;

  const [text, setText] = useState('');
  const [note, setNote] = useState(''); // the "what I missed" note; only editable for existing objectives
  const [exams, setExams] = useState<Exam[]>([]);
  const [selectedExamIds, setSelectedExamIds] = useState<number[]>([]);
  const [savedCount, setSavedCount] = useState(0);

  useEffect(() => {
    listExams(db, courseId).then(setExams);
    if (objectiveId === null) return;
    getObjective(db, objectiveId).then((objective) => {
      if (objective) {
        setText(objective.text);
        setNote(objective.recall_note);
      }
    });
    getObjectiveExamIds(db, objectiveId).then(setSelectedExamIds);
  }, [db, courseId, objectiveId]);

  const trimmedText = text.trim();

  function toggleExam(examId: number) {
    setSelectedExamIds((current) =>
      current.includes(examId) ? current.filter((id) => id !== examId) : [...current, examId]
    );
  }

  async function save() {
    if (objectiveId === null) {
      await createObjective(db, courseId, trimmedText, selectedExamIds);
    } else {
      await updateObjective(db, objectiveId, trimmedText, selectedExamIds, note.trim());
    }
    router.back();
  }

  // For entering several in a row: saves, clears the text, keeps the ticked exams.
  async function saveAndAddAnother() {
    await createObjective(db, courseId, trimmedText, selectedExamIds);
    setText('');
    setSavedCount((count) => count + 1);
  }

  function confirmDelete() {
    if (objectiveId === null) return;
    Alert.alert('Delete this objective?', 'Its review history will be deleted too.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteObjective(db, objectiveId);
          router.back();
        },
      },
    ]);
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: objectiveId === null ? 'Add objective' : 'Edit objective' }} />
      <Field
        label="Learning objective"
        value={text}
        onChangeText={setText}
        placeholder="e.g. Explain how increased heart rate reduces diastolic filling time"
        multiline
        autoFocus={objectiveId === null}
      />

      {objectiveId !== null ? (
        <Field
          label="What I missed (your note for next time)"
          value={note}
          onChangeText={setNote}
          placeholder="Optional. You can also write this while reviewing."
          multiline
          style={styles.noteInput}
        />
      ) : null}

      <SectionHeader title="Covered by which exams?" />
      {exams.length === 0 ? (
        <EmptyNote>This course has no exams yet. You can link this objective later.</EmptyNote>
      ) : null}
      {exams.map((exam) => {
        const selected = selectedExamIds.includes(exam.id);
        return (
          <Row
            key={exam.id}
            title={exam.name}
            subtitle={formatDateForDisplay(exam.date)}
            onPress={() => toggleExam(exam.id)}
            left={<Text style={[styles.checkbox, selected && styles.checkboxOn]}>{selected ? '✓' : ''}</Text>}
          />
        );
      })}

      <Button title="Save" onPress={save} disabled={trimmedText === ''} />
      {objectiveId === null ? (
        <Button
          title="Save and add another"
          kind="secondary"
          onPress={saveAndAddAnother}
          disabled={trimmedText === ''}
        />
      ) : (
        <Button title="Delete objective" kind="danger" onPress={confirmDelete} />
      )}
      {savedCount > 0 ? <EmptyNote>{`Saved ${savedCount} so far.`}</EmptyNote> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  noteInput: { minHeight: 80 },
  checkbox: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.border,
    textAlign: 'center',
    lineHeight: 24,
    fontSize: 18,
    fontWeight: '700',
    color: '#fff',
    overflow: 'hidden',
  },
  checkboxOn: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
});
