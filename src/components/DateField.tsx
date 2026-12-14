import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';

import { formatDateForDisplay, localDateString } from '@/scheduler/dates';

import { colors } from './ui';

type Props = {
  label: string;
  /** "YYYY-MM-DD", or "" when nothing has been chosen yet. */
  value: string;
  onChange: (date: string) => void;
};

// The calendar works with JavaScript Date objects, but the app stores plain
// "YYYY-MM-DD" strings. Noon is used so the result can't slip to the day
// before/after when the clocks change.
function toPickerDate(value: string): Date {
  if (value === '') return new Date();
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

/** A box showing the chosen date; tapping it opens a small calendar underneath. */
export function DateField({ label, value, onChange }: Props) {
  const [calendarOpen, setCalendarOpen] = useState(false);

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        onPress={() => {
          Keyboard.dismiss(); // otherwise the keyboard would cover the calendar
          setCalendarOpen((open) => !open);
        }}
        accessibilityRole="button"
        style={[styles.box, calendarOpen && styles.boxOpen]}>
        <Text style={[styles.value, value === '' && styles.placeholder]}>
          {value === '' ? 'Choose a date' : formatDateForDisplay(value)}
        </Text>
        <Text style={styles.action}>{calendarOpen ? 'Done' : value === '' ? 'Choose' : 'Change'}</Text>
      </Pressable>

      {calendarOpen ? (
        <DateTimePicker
          mode="date"
          display="inline"
          themeVariant="light"
          accentColor={colors.primary}
          value={toPickerDate(value)}
          onValueChange={(_event, picked) => onChange(localDateString(picked))}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 15, fontWeight: '600', color: colors.text },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 48,
  },
  boxOpen: { borderColor: colors.primary },
  value: { fontSize: 17, color: colors.text },
  placeholder: { color: '#999' },
  action: { fontSize: 17, color: colors.primary, fontWeight: '600' },
});
