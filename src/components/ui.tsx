// Small shared building blocks, made from plain React Native components.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';

export const colors = {
  text: '#111',
  muted: '#666',
  border: '#d0d0d5',
  primary: '#0a66d8',
  danger: '#c62828',
  rowBackground: '#f4f4f7',
};

type ButtonProps = {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
};

export function Button({ title, onPress, kind = 'primary', disabled = false }: ButtonProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' && styles.buttonPrimary,
        kind === 'secondary' && styles.buttonSecondary,
        kind === 'danger' && styles.buttonDanger,
        (pressed || disabled) && styles.dimmed,
      ]}>
      <Text
        style={[
          styles.buttonText,
          kind === 'secondary' && { color: colors.primary },
          kind === 'danger' && { color: colors.danger },
        ]}>
        {title}
      </Text>
    </Pressable>
  );
}

type FieldProps = TextInputProps & {
  label: string;
  /** Shown in red under the box when set. */
  error?: string;
};

export function Field({ label, error, style, ...inputProps }: FieldProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor="#999"
        {...inputProps}
        style={[styles.input, inputProps.multiline && styles.inputMultiline, style]}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

type SectionHeaderProps = { title: string; actionLabel?: string; onAction?: () => void };

export function SectionHeader({ title, actionLabel, onAction }: SectionHeaderProps) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} hitSlop={12} accessibilityRole="button">
          <Text style={styles.sectionAction}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

type RowProps = { title: string; subtitle?: string; onPress?: () => void; left?: ReactNode };

/** One tappable line in a list. */
export function Row({ title, subtitle, onPress, left }: RowProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [styles.row, pressed && styles.dimmed]}>
      {left}
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
      </View>
      {onPress && !left ? <Text style={styles.chevron}>›</Text> : null}
    </Pressable>
  );
}

type CheckRowProps = {
  title: string;
  subtitle?: string;
  state: 'on' | 'off' | 'partly';
  onPress: () => void;
};

/** A list line with a tick box in front. */
export function CheckRow({ title, subtitle, state, onPress }: CheckRowProps) {
  const mark = state === 'on' ? '\u2713' : state === 'partly' ? '\u2013' : '';
  return (
    <Row
      title={title}
      subtitle={subtitle}
      onPress={onPress}
      left={<Text style={[styles.checkbox, state !== 'off' && styles.checkboxOn]}>{mark}</Text>}
    />
  );
}

export function EmptyNote({ children }: { children: string }) {
  return <Text style={styles.empty}>{children}</Text>;
}

/** A coloured box for things the user shouldn't miss. */
export function Banner({ kind, children }: { kind: 'info' | 'warning'; children: string }) {
  return (
    <View style={[styles.banner, kind === 'warning' ? styles.bannerWarning : styles.bannerInfo]}>
      <Text style={styles.bannerText}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  buttonPrimary: { backgroundColor: colors.primary },
  buttonSecondary: { borderWidth: 1, borderColor: colors.primary },
  buttonDanger: { borderWidth: 1, borderColor: colors.danger },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  dimmed: { opacity: 0.5 },

  field: { gap: 6 },
  label: { fontSize: 15, fontWeight: '600', color: colors.text },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 17,
    color: colors.text,
  },
  inputMultiline: { minHeight: 110, textAlignVertical: 'top' },
  error: { color: colors.danger, fontSize: 14 },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  sectionTitle: { fontSize: 20, fontWeight: '700', color: colors.text },
  sectionAction: { fontSize: 17, color: colors.primary, fontWeight: '600' },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.rowBackground,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 52,
  },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 17, color: colors.text },
  rowSubtitle: { fontSize: 14, color: colors.muted },
  chevron: { fontSize: 22, color: '#aaa' },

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
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },

  empty: { fontSize: 16, color: colors.muted, paddingVertical: 8 },

  banner: { borderRadius: 10, padding: 14, borderLeftWidth: 5 },
  bannerInfo: { backgroundColor: '#e8f1fd', borderLeftColor: colors.primary },
  bannerWarning: { backgroundColor: '#fff4e0', borderLeftColor: '#e07b00' },
  bannerText: { fontSize: 16, color: colors.text, lineHeight: 22 },
});
