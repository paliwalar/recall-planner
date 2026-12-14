import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

// On an iPad the screen is very wide, so every screen's content is kept in a
// centered column instead of stretching edge to edge.
export const MAX_CONTENT_WIDTH = 700;

export function Screen({ children }: { children: ReactNode }) {
  return (
    <View style={styles.outer}>
      <View style={styles.inner}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: '#fff',
  },
  inner: {
    flex: 1,
    width: '100%',
    maxWidth: MAX_CONTENT_WIDTH,
    padding: 16,
  },
});
