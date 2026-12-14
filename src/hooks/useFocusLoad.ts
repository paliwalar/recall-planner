import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

/**
 * Loads data every time the screen comes into view (including when you come
 * back to it from another screen), so lists are always fresh after an edit.
 * Returns undefined until the first load finishes.
 */
export function useFocusLoad<T>(load: () => Promise<T>, deps: unknown[]): T | undefined {
  const [data, setData] = useState<T>();

  useFocusEffect(
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useCallback(() => {
      let stillOnScreen = true;
      load()
        .then((result) => {
          if (stillOnScreen) setData(result);
        })
        .catch((error) => console.error('Failed to load data', error));
      return () => {
        stillOnScreen = false;
      };
    }, deps)
  );

  return data;
}
