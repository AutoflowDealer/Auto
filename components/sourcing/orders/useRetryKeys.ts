import { useCallback, useRef } from "react";

/**
 * One key for a payment until the server takes it, so that trying again is the same command and never a second
 * one. It is kept by the page, not by the window: closing the window and opening it again, or opening another
 * line in between, is still the same payment.
 */
export function useRetryKeys() {
  const kept = useRef(new Map<string, string>());

  const keyFor = useCallback((subject: string): string => {
    const known = kept.current.get(subject);
    if (known) return known;
    const made = crypto.randomUUID();
    kept.current.set(subject, made);
    return made;
  }, []);

  /** The server took it. Whatever comes next on this line is a new command. */
  const forget = useCallback((subject: string) => {
    kept.current.delete(subject);
  }, []);

  return { keyFor, forget };
}
export type RetryKeys = ReturnType<typeof useRetryKeys>;
