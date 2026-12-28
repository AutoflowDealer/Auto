import { useCallback, useRef } from "react";

/** What a try sent once and sends again when it is tried again. */
type Sent = { key: string; day?: string; at?: number };

/**
 * One key for a payment or a receipt until the server takes it, so that trying again is the same command and
 * never a second one. It is kept by the page, not by the window: closing the window and opening it again, or
 * opening another line in between, is still the same payment.
 */
export function useRetryKeys() {
  const kept = useRef(new Map<string, Sent>());

  const sentFor = useCallback((subject: string): Sent => {
    const known = kept.current.get(subject);
    if (known) return known;
    const made = { key: crypto.randomUUID() };
    kept.current.set(subject, made);
    return made;
  }, []);

  /** The server compares the moment too, so the same day is sent as the same moment. */
  const momentFor = useCallback(
    (subject: string, day: string): number => {
      const sent = sentFor(subject);
      if (sent.day === day && sent.at !== undefined) return sent.at;
      // Noon of the chosen day, and never later than now.
      const noon = new Date(`${day}T12:00:00`).getTime();
      sent.day = day;
      sent.at = Math.min(Number.isFinite(noon) ? noon : Date.now(), Date.now() - 1_000);
      return sent.at;
    },
    [sentFor],
  );

  /** The server took it. Whatever comes next on this line is a new command. */
  const forget = useCallback((subject: string) => {
    kept.current.delete(subject);
  }, []);

  return { sentFor, momentFor, forget };
}
export type RetryKeys = ReturnType<typeof useRetryKeys>;
