import { useState, useEffect, useRef, useCallback } from 'react';

interface ResizableHeightOptions {
  storageKey: string;
  defaultHeight: number;
  minHeight: number;
  /** Max height as a fraction of the viewport height. */
  maxViewportRatio: number;
  /** Pixels moved per arrow-key press on the handle. */
  keyboardStep?: number;
}

/**
 * Height for a bottom-docked panel resized by dragging its top edge.
 * The stored height is read after mount (not during render) so the SSR markup
 * and the first client render match — no hydration mismatch.
 */
export function useResizableHeight({
  storageKey,
  defaultHeight,
  minHeight,
  maxViewportRatio,
  keyboardStep = 16,
}: ResizableHeightOptions) {
  const [height, setHeight] = useState(defaultHeight);
  const [isResizing, setIsResizing] = useState(false);
  // Mirrors `height` for event handlers; always written together via applyHeight.
  const heightRef = useRef(defaultHeight);

  const clamp = useCallback(
    (h: number) => Math.round(Math.min(Math.max(h, minHeight), window.innerHeight * maxViewportRatio)),
    [minHeight, maxViewportRatio],
  );

  const applyHeight = useCallback((h: number) => {
    heightRef.current = h;
    setHeight(h);
  }, []);

  const persist = useCallback((h: number) => {
    try {
      localStorage.setItem(storageKey, String(h));
    } catch {
      // Storage unavailable (private browsing) — keep the in-memory height
    }
  }, [storageKey]);

  useEffect(() => {
    try {
      const stored = Number(localStorage.getItem(storageKey));
      // Post-mount restore is intentional: reading storage during render would
      // make the SSR and client markup differ (hydration mismatch).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (stored > 0) applyHeight(clamp(stored));
    } catch {
      // Storage unavailable — keep the default height
    }
    const onWindowResize = () => applyHeight(clamp(heightRef.current));
    window.addEventListener('resize', onWindowResize);
    return () => window.removeEventListener('resize', onWindowResize);
  }, [storageKey, clamp, applyHeight]);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = heightRef.current;
    setIsResizing(true);
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => applyHeight(clamp(startHeight + (startY - ev.clientY)));
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setIsResizing(false);
      persist(heightRef.current);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, [clamp, persist, applyHeight]);

  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    const delta = e.key === 'ArrowUp' ? keyboardStep : e.key === 'ArrowDown' ? -keyboardStep : 0;
    if (!delta) return;
    e.preventDefault();
    const next = clamp(heightRef.current + delta);
    applyHeight(next);
    persist(next);
  }, [clamp, persist, applyHeight, keyboardStep]);

  const reset = useCallback(() => {
    const next = clamp(defaultHeight);
    applyHeight(next);
    persist(next);
  }, [clamp, persist, applyHeight, defaultHeight]);

  return { height, isResizing, handleProps: { onPointerDown, onKeyDown, onDoubleClick: reset } };
}
