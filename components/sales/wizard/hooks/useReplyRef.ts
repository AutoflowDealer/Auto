import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * SCRUM-1255: an async reply lands renders later. The ref holds the callback of
 * the latest committed render (the current rows), and null once the component is
 * gone, so a late reply acts on what is on screen or on nothing.
 */
export function useReplyRef<Callback>(callback: Callback): RefObject<Callback | null> {
  const ref = useRef<Callback | null>(callback);
  useLayoutEffect(() => {
    ref.current = callback;
    return () => {
      ref.current = null;
    };
  }, [callback]);
  return ref;
}
