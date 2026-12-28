import { useState } from "react";

/** Follows a command until it is answered, also after the window that sent it was left. The answer passes through it. */
export type Track = <T>(answer: Promise<T>) => Promise<T>;

/**
 * The cheques whose last command has no answer yet. Without a connection the answer can take as long as it likes, so the
 * window that sent it can be left, and it is the page that keeps the cheque from being sent a second time.
 */
export function useUnanswered() {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  return {
    isUnanswered: (id: string) => ids.has(id),
    /** For the commands about one cheque. */
    trackFor: (id: string): Track => async (answer) => {
      setIds((before) => new Set(before).add(id));
      try {
        return await answer;
      } finally {
        setIds((before) => new Set([...before].filter((one) => one !== id)));
      }
    },
  };
}
