import { StyleSheet, Text, View } from 'react-native';

import { Screen } from './Screen';

// Temporary content for tabs that aren't built yet. Removed as each phase lands.
export function Placeholder({ title, note }: { title: string; note: string }) {
  return (
    <Screen scroll={false}>
      <View style={styles.center}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.note}>{note}</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  title: {
    fontSize: 28,
    fontWeight: '600',
  },
  note: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
  },
});
