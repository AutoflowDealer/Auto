/**
 * What a money window says about sending its draft, when it may send, and what an answer does to the draft. The answer
 * can come after the window was closed and opened again. `everyOrder.test.ts` walks every order of these events.
 */
import type { CommandIdentity } from "@/hooks/useCommandIdentity";
import type { Outcome } from "./useSending";

/** What every draft keeps beside what was typed. */
export type Kept = Readonly<{
  /** How many times it was sent. */
  sends: number;
  /** The key it was last sent with. Null once anything was changed after that. */
  sent: string | null;
  /**
   * The commands whose answer was lost, each with its key and the send that lost it. Sending one again uses its own key,
   * so it is not recorded twice.
   */
  lost: Readonly<Record<string, Readonly<{ key: string; nth: number }>>>;
}>;
export const NOTHING_KEPT: Kept = { sends: 0, sent: null, lost: {} };

export const edited = <Draft extends Kept>(now: Draft, part: Partial<Omit<Draft, keyof Kept>>): Draft => ({ ...now, ...part, sent: null });

export const repeatsLost = (draft: Kept, intent: string): boolean => intent in draft.lost;
export const lostAnother = (draft: Kept, intent: string): boolean => Object.keys(draft.lost).some((other) => other !== intent);

/** The command that the person was told about, and whether it was called a repeat. */
export type Told = Readonly<{ key: string; repeats: boolean }>;
export const toldNow = (draft: Kept, command: CommandIdentity, intent: string): Told => ({
  key: draft.lost[intent]?.key ?? command.for(intent),
  repeats: repeatsLost(draft, intent),
});
/** Whether sending now is still what the person was told. */
export const stillTrue = (told: Told, draft: Kept, command: CommandIdentity, intent: string): boolean =>
  told.key === command.for(intent) && told.repeats === repeatsLost(draft, intent);

/**
 * Called at the press, before the command goes. Null when what the person was told is not true any more: then nothing is
 * sent. Otherwise it takes the answer and says how the command went, which is `done` too when another answer said so.
 */
export function begin<Draft extends Kept>(
  { command, intent, key, told, draft, onDraft }: Readonly<{
    command: CommandIdentity;
    intent: string;
    key: string;
    told: Told;
    draft: Draft;
    onDraft: (next: (now: Draft) => Draft) => void;
  }>,
  empty: Draft,
): ((outcome: Outcome) => Outcome) | null {
  if (!stillTrue(told, draft, command, intent)) return null;
  const nth = draft.sends + 1;
  onDraft((now) => ({ ...now, sends: nth, sent: key }));
  return (outcome) => {
    // Only a recorded command retires its key. So when the key is not in use any more, this command is recorded.
    const current = command.for(intent) === key;
    const went = current ? outcome : "done";
    if (current && went === "done") command.retire(intent);
    onDraft((now) => {
      const { [intent]: own, ...others } = now.lost;
      let kept: Kept["lost"][string] | undefined = own;
      if (went === "lost") kept = { key, nth: Math.max(nth, own?.nth ?? 0) };
      // A refusal says nothing about a send that came after it.
      else if (own?.key === key && (went === "done" || own.nth <= nth)) kept = undefined;
      const lost = kept ? { ...others, [intent]: kept } : others;
      return went === "done" && now.sent === key ? { ...empty, sends: now.sends, lost } : { ...now, lost };
    });
    return went;
  };
}
