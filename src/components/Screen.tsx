import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

// On an iPad the screen is very wide, so every screen's content is kept in a
// centered column instead of stretching edge to edge.
export const MAX_CONTENT_WIDTH = 700;

type Props = {
  children: ReactNode;
  /** Set to false for screens that must not scroll. Default: scrolls. */
  scroll?: boolean;
};

export function Screen({ children, scroll = true }: Props) {
  if (!scroll) {
    return (
      <View style={[styles.outer, styles.centerColumn]}>
        <View style={[styles.inner, styles.fill]}>{children}</View>
      </View>
    );
  }
  return (
    <ScrollView
      style={styles.outer}
      contentContainerStyle={styles.centerColumn}
      // Lets a tap on a button work while the keyboard is open.
      keyboardShouldPersistTaps="handled"
      // iOS: keeps the focused text box visible above the keyboard, and keeps
      // content clear of the notch in landscape.
      automaticallyAdjustKeyboardInsets
      contentInsetAdjustmentBehavior="automatic">
      <View style={styles.inner}>{children}</View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  outer: {
    flex: 1,
    backgroundColor: '#fff',
  },
  centerColumn: {
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: MAX_CONTENT_WIDTH,
    padding: 16,
    gap: 12,
  },
  fill: {
    flex: 1,
  },
});
