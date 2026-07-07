import { useState, useEffect, useRef } from 'react';

/**
 * Like useState but persists the value in localStorage under `key`.
 * Silently falls back to the default value when localStorage is unavailable
 * (private browsing, storage quota exceeded, SSR).
 */
export function usePersistentState<T>(key: string, defaultValue: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [state, setState] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return defaultValue;
      return JSON.parse(raw) as T;
    } catch {
      return defaultValue;
    }
  });

  const isFirstRender = useRef(true);

  useEffect(() => {
    // Skip the first effect run — initial value was already read from storage
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {
      // Storage quota exceeded or unavailable — ignore
    }
  }, [key, state]);

  return [state, setState];
}
