import type { CommandIdentity } from "@/hooks/useCommandIdentity";
import type { Outcome } from "./useSending";

/**
 * An answer can come after its window was closed and opened again. It then speaks only for its own attempt: a repeat may
 * have used up the key since, and something else may have been typed.
 */
export type Attempt = Readonly<{ command: CommandIdentity; intent: string; key: string; outcome: Outcome }>;

/** Whether the key is still the one this attempt was sent with. A key that was recorded is retired by the attempt that saw it. */
export const speaksForKey = ({ command, intent, key }: Omit<Attempt, "outcome">): boolean => command.for(intent) === key;

/** What an answer makes of the draft as it is by then. `intentOf` says what that draft asks for. */
export function afterAnswer<Draft extends Readonly<{ lost: string | null }>>(
  attempt: Attempt,
  intentOf: (draft: Draft) => string,
  empty: Draft,
): (now: Draft) => Draft {
  const { command, intent, outcome } = attempt;
  if (!speaksForKey(attempt)) return (now) => now;
  if (outcome === "lost") return (now) => ({ ...now, lost: intent });
  if (outcome === "done") command.retire(intent);
  return (now) => {
    if (outcome === "done" && intentOf(now) === intent) return empty;
    return now.lost === intent ? { ...now, lost: null } : now;
  };
}
