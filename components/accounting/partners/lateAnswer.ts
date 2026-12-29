import type { CommandIdentity } from "@/hooks/useCommandIdentity";
import type { Outcome } from "./useSending";

/** What every draft keeps beside what was typed. */
export type Kept = Readonly<{
  /** Goes up with every change and with every emptying, so one number never stands for two texts. */
  revision: number;
  /** The commands whose answer was lost. Sending one again uses its own key, so it is not recorded twice. */
  lost: readonly string[];
}>;
export const NOTHING_KEPT: Kept = { revision: 0, lost: [] };

export const edited = <Draft extends Kept>(now: Draft, part: Partial<Omit<Draft, keyof Kept>>): Draft => ({ ...now, ...part, revision: now.revision + 1 });

/**
 * What an answer makes of the draft as it is by then. The answer can come after its window was closed and opened again,
 * so it empties only the revision that was sent, and marks only its own command.
 */
export function afterAnswer<Draft extends Kept>(
  { command, intent, key, outcome, revision }: Readonly<{ command: CommandIdentity; intent: string; key: string; outcome: Outcome; revision: number }>,
  empty: Draft,
): (now: Draft) => Draft {
  // Only a recorded command retires its key. So when the key is not in use any more, a repeat has learned that it is recorded.
  const current = command.for(intent) === key;
  if (current && outcome === "done") command.retire(intent);
  const recorded = outcome === "done" || !current;
  return (now) => {
    const others = now.lost.filter((other) => other !== intent);
    const lost = !current ? now.lost : outcome === "lost" ? [...others, intent] : others;
    return recorded && now.revision === revision ? { ...empty, lost, revision: revision + 1 } : { ...now, lost };
  };
}
