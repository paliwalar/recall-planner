import * as DocumentPicker from 'expo-document-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { extractObjectives, isExtractionConfigured } from '@/api/extractObjectives';
import { Screen } from '@/components/Screen';
import { Banner, Button, CheckRow, EmptyNote, Field, Row, SectionHeader, colors } from '@/components/ui';
import { type Exam, createNoteWithObjectives, getCourse, listExams, listObjectives } from '@/db/queries';
import { formatDateForDisplay } from '@/scheduler/dates';

type PickedFile = { uri: string; name: string };

// One row of the editable list. `key` is only for React; it is not saved.
type DraftObjective = { key: number; text: string; sourcePage: number | null; lowConfidence: boolean };

// An objective already in the course. included can be unticked if the AI matched it wrongly.
type CoveredObjective = { id: number; text: string; included: boolean };

// The screen moves through these steps:
//   choose  → pick a PDF (and see any error from the last attempt)
//   loading → uploading and waiting for the AI
//   review  → edit the objectives, choose exams, save
type Step = 'choose' | 'loading' | 'review';

let nextKey = 1;

export default function AddNotesScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const params = useLocalSearchParams<{ courseId: string }>();
  const courseId = Number(params.courseId);

  const [courseName, setCourseName] = useState('');
  const [exams, setExams] = useState<Exam[]>([]);

  const [step, setStep] = useState<Step>('choose');
  const [file, setFile] = useState<PickedFile | null>(null);
  const [context, setContext] = useState('');
  const [error, setError] = useState('');

  const [title, setTitle] = useState('');
  const [objectives, setObjectives] = useState<DraftObjective[]>([]);
  // Objectives the course already has that this PDF also covers, so they aren't added twice.
  const [covered, setCovered] = useState<CoveredObjective[]>([]);
  const [selectedExamIds, setSelectedExamIds] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getCourse(db, courseId).then((course) => setCourseName(course?.name ?? ''));
    listExams(db, courseId).then(setExams);
  }, [db, courseId]);

  async function choosePdf() {
    const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf' });
    if (result.canceled) return;
    const picked = result.assets[0];
    setFile({ uri: picked.uri, name: picked.name });
    setTitle(picked.name.replace(/\.pdf$/i, ''));
    setError('');
  }

  async function runExtraction() {
    if (!file) return;
    setStep('loading');
    setError('');
    try {
      const existing = (await listObjectives(db, courseId)).map(({ id, text }) => ({ id, text }));
      const extracted = await extractObjectives({ uri: file.uri, courseName, context, existing });
      setCovered(
        existing
          .filter((item) => extracted.alreadyCovered.includes(item.id))
          .map((item) => ({ ...item, included: true }))
      );
      setObjectives(
        extracted.objectives.map((item) => ({
          key: nextKey++,
          text: item.text,
          sourcePage: item.source_page,
          lowConfidence: item.confidence === 'low',
        }))
      );
      setStep('review');
    } catch (problem) {
      // The picked file is kept, so "Try again" doesn't need a new upload choice.
      setError(problem instanceof Error ? problem.message : 'Something went wrong. Please try again.');
      setStep('choose');
    }
  }

  function changeText(key: number, text: string) {
    setObjectives((list) => list.map((item) => (item.key === key ? { ...item, text } : item)));
  }

  function removeObjective(key: number) {
    setObjectives((list) => list.filter((item) => item.key !== key));
  }

  function addObjective() {
    setObjectives((list) => [...list, { key: nextKey++, text: '', sourcePage: null, lowConfidence: false }]);
  }

  function toggleCovered(id: number) {
    setCovered((list) => list.map((item) => (item.id === id ? { ...item, included: !item.included } : item)));
  }

  function toggleExam(examId: number) {
    setSelectedExamIds((current) =>
      current.includes(examId) ? current.filter((id) => id !== examId) : [...current, examId]
    );
  }

  const filled = objectives.filter((item) => item.text.trim() !== '');
  const includedCovered = covered.filter((item) => item.included);
  const lowCount = objectives.filter((item) => item.lowConfidence).length;

  async function save() {
    if (!file || saving) return;
    setSaving(true);
    try {
      await createNoteWithObjectives(db, {
        courseId,
        title: title.trim() || file.name,
        sourceFilename: file.name,
        objectives: filled.map((item) => ({ text: item.text.trim(), sourcePage: item.sourcePage })),
        sharedObjectiveIds: includedCovered.map((item) => item.id),
        examIds: selectedExamIds,
      });
      router.back();
    } finally {
      setSaving(false);
    }
  }

  // ---------- Step: loading ----------
  if (step === 'loading') {
    return (
      <Screen>
        <View style={styles.loading}>
          <ActivityIndicator size="large" />
          <Text style={styles.loadingTitle}>Reading your notes…</Text>
          <EmptyNote>This can take a minute or more for long or handwritten PDFs. Keep the app open.</EmptyNote>
        </View>
      </Screen>
    );
  }

  // ---------- Step: choose ----------
  if (step === 'choose') {
    return (
      <Screen>
        {!isExtractionConfigured() ? (
          <Banner kind="warning">
            PDF extraction is not set up yet. Follow docs/supabase-setup.md, fill in the .env file, then restart the
            dev server.
          </Banner>
        ) : null}
        {error !== '' ? <Banner kind="warning">{error}</Banner> : null}

        <EmptyNote>
          Choose a PDF of notes or a syllabus (typed or handwritten, up to 20 MB and 100 pages). The AI turns it into
          learning objectives that you can edit before saving.
        </EmptyNote>

        {file ? <Row title={file.name} subtitle="Tap to choose a different PDF" onPress={choosePdf} /> : null}
        {!file ? <Button title="Choose PDF" onPress={choosePdf} /> : null}

        <Field
          label="Context (optional)"
          value={context}
          onChangeText={setContext}
          placeholder="e.g. Med school, cardiology block"
        />
        <EmptyNote>Helps the AI read abbreviations and shorthand correctly.</EmptyNote>

        {file ? (
          <Button title={error !== '' ? 'Try again' : 'Extract objectives'} onPress={runExtraction} />
        ) : null}
      </Screen>
    );
  }

  // ---------- Step: review ----------
  return (
    <Screen>
      <Field label="Title for these notes" value={title} onChangeText={setTitle} />

      <SectionHeader title={`New objectives (${filled.length})`} actionLabel="Add" onAction={addObjective} />
      {objectives.length === 0 ? (
        <EmptyNote>
          {covered.length > 0
            ? 'Nothing new: this course already has everything the AI found in this PDF.'
            : 'The AI found no objectives in this PDF. You can add some by hand, or go back and try another file.'}
        </EmptyNote>
      ) : (
        <EmptyNote>Edit anything that is wrong, and delete what you don't need.</EmptyNote>
      )}
      {lowCount > 0 ? (
        <Banner kind="warning">
          {`${lowCount} highlighted ${lowCount === 1 ? 'objective was' : 'objectives were'} hard to read in the PDF. Please check ${lowCount === 1 ? 'it' : 'them'} against your notes.`}
        </Banner>
      ) : null}

      {objectives.map((item) => (
        <View key={item.key} style={[styles.card, item.lowConfidence && styles.cardLow]}>
          <TextInput
            value={item.text}
            onChangeText={(text) => changeText(item.key, text)}
            placeholder="Write a learning objective"
            placeholderTextColor="#999"
            multiline
            style={styles.cardInput}
          />
          <View style={styles.cardFooter}>
            <Text style={styles.cardMeta}>
              {[item.sourcePage ? `Page ${item.sourcePage}` : 'Added by you', item.lowConfidence ? 'Hard to read: check this' : '']
                .filter(Boolean)
                .join(' · ')}
            </Text>
            <Pressable onPress={() => removeObjective(item.key)} hitSlop={12} accessibilityRole="button">
              <Text style={styles.delete}>Delete</Text>
            </Pressable>
          </View>
        </View>
      ))}
      {objectives.length > 0 ? <Button title="Add objective" kind="secondary" onPress={addObjective} /> : null}

      {covered.length > 0 ? (
        <>
          <SectionHeader title={`Already in this course (${covered.length})`} />
          <EmptyNote>
            This PDF covers these too, so they were not added again. They keep their ratings and are also linked to the
            exams you tick below. Untick any that don't belong with this document.
          </EmptyNote>
          {covered.map((item) => (
            <CheckRow
              key={item.id}
              title={item.text}
              state={item.included ? 'on' : 'off'}
              onPress={() => toggleCovered(item.id)}
            />
          ))}
        </>
      ) : null}

      <SectionHeader title="Which exams is this document for?" />
      {exams.length === 0 ? (
        <EmptyNote>This course has no exams yet. You can link the objectives to an exam later.</EmptyNote>
      ) : (
        <EmptyNote>Every objective above is linked to the exams you tick. You can change this later.</EmptyNote>
      )}
      {exams.map((exam) => {
        const selected = selectedExamIds.includes(exam.id);
        return (
          <CheckRow
            key={exam.id}
            title={exam.name}
            subtitle={formatDateForDisplay(exam.date)}
            state={selected ? 'on' : 'off'}
            onPress={() => toggleExam(exam.id)}
          />
        );
      })}

      <Button
        title={filled.length === 0 ? 'Save document' : `Save ${filled.length} new objective${filled.length === 1 ? '' : 's'}`}
        onPress={save}
        disabled={(filled.length === 0 && includedCovered.length === 0) || saving}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: { alignItems: 'center', gap: 16, paddingVertical: 64 },
  loadingTitle: { fontSize: 22, fontWeight: '600', color: colors.text },

  card: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  cardLow: { backgroundColor: '#fff4e0', borderColor: '#e07b00' },
  cardInput: { fontSize: 17, lineHeight: 23, color: colors.text, padding: 0 },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardMeta: { fontSize: 13, color: colors.muted, flex: 1 },
  delete: { fontSize: 15, color: colors.danger, fontWeight: '600' },

});
