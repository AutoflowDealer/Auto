/**
 * What a money window says about sending its draft, when it may send, and what an answer does to the draft. The answer
 * can come after the window was closed and opened again. `everyOrder.test.ts` walks every order of these events.
 */
import type { RefObject } from "react";
import type { CommandIdentity } from "@/hooks/useCommandIdentity";
import type { Outcome } from "./useSending";

/** What every draft keeps beside what was typed. */
export type Kept = Readonly<{
  /** The key it was last sent with. Null once anything was changed after that. */
  sent: string | null;
  /** The commands whose answer was lost, each with its key. Sending one again uses that key, so it is not recorded twice. */
  lost: Readonly<Record<string, string>>;
}>;
export const NOTHING_KEPT: Kept = { sent: null, lost: {} };
/** Every key that ever lost an answer. The press reads it, because the draft that was drawn can be older than the last answer. */
export type LostKeys = RefObject<Set<string>>;

export const edited = <Draft extends Kept>(now: Draft, part: Partial<Omit<Draft, keyof Kept>>): Draft => ({ ...now, ...part, sent: null });

export const repeatsLost = (draft: Kept, intent: string): boolean => intent in draft.lost;
export const lostAnother = (draft: Kept, intent: string): boolean => Object.keys(draft.lost).some((other) => other !== intent);

/** The command that the person was told about, and whether it was called a repeat. */
export type Told = Readonly<{ key: string; repeats: boolean }>;
export const toldNow = (draft: Kept, command: CommandIdentity, intent: string): Told => ({
  key: draft.lost[intent] ?? command.for(intent),
  repeats: repeatsLost(draft, intent),
});
/** Whether sending what is drawn is still what the person was told. */
export const stillTrue = (told: Told, draft: Kept, command: CommandIdentity, intent: string): boolean =>
  told.key === command.for(intent) && told.repeats === repeatsLost(draft, intent);

/**
 * Called at the press, before the command goes. Null when what the person was told is not true any more: then nothing is
 * sent. Otherwise it takes the answer and says how the command went, which is `done` too when another answer said so.
 */
export function begin<Draft extends Kept>(
  { command, lostKeys, intent, key, told, onDraft }: Readonly<{
    command: CommandIdentity;
    lostKeys: LostKeys;
    intent: string;
    /** The key that `command` has for the intent at the press. */
    key: string;
    told: Told;
    onDraft: (next: (now: Draft) => Draft) => void;
  }>,
  empty: Draft,
): ((outcome: Outcome) => Outcome) | null {
  if (told.key !== key || told.repeats !== lostKeys.current.has(key)) return null;
  onDraft((now) => ({ ...now, sent: key }));
  return (outcome) => {
    // Only a recorded command retires its key. So when the key is not in use any more, this command is recorded.
    const current = command.for(intent) === key;
    const went = current ? outcome : "done";
    // A refusal can come before the server looks at the key, so it does not say what became of a lost command.
    if (went === "refused") return went;
    if (went === "lost") {
      lostKeys.current.add(key);
      onDraft((now) => ({ ...now, lost: { ...now.lost, [intent]: key } }));
      return went;
    }
    if (current) command.retire(intent);
    onDraft((now) => {
      const { [intent]: own, ...others } = now.lost;
      const lost = own === key ? others : now.lost;
      return now.sent === key ? { ...empty, lost } : { ...now, lost };
    });
    return went;
  };
}
