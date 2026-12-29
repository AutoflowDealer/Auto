/**
 * Walks every order of a small set of events for one draft, and checks after each event what must always hold.
 *
 * The fake server records a key once and gives its first answer again after that. A lost answer counts as recorded, the
 * worse of the two cases, which nobody in front of the page can tell apart. A refusal can come before the server looks at
 * the key, for example when the right was withdrawn, so it says nothing about what was sent with that key before.
 */
import type { CommandIdentity } from "@/hooks/useCommandIdentity";
import type { Outcome } from "../useSending";

export type Typed = Readonly<{ amount: string; notes: string }>;

/** The rules under test. `Draft` and `Review` are theirs, so that the walk cannot lean on what they keep. */
export type Rules<Draft extends Typed, Review> = Readonly<{
  empty: Draft;
  edit: (now: Draft, part: Partial<Typed>) => Draft;
  /** Whether the person is told that sending this is a repeat. */
  repeats: (draft: Draft, intent: string) => boolean;
  review: (draft: Draft, command: CommandIdentity, intent: string) => Review;
  stands: (review: Review, draft: Draft, command: CommandIdentity, intent: string) => boolean;
  /** Null when nothing may be sent. Otherwise it takes the answer, and says how the command went. */
  begin: (
    sent: Readonly<{
      command: CommandIdentity;
      /** Kept for the rules beside the draft. It is not drawn, so a press sees it as it is and not as it was. */
      lostKeys: { current: Set<string> };
      intent: string;
      key: string;
      review: Review;
      onDraft: (next: (now: Draft) => Draft) => void;
    }>,
  ) => ((outcome: Outcome) => Outcome) | null;
}>;

export type Walk = Readonly<{
  /** A money window reviews before it sends. A settlement is sent at once, and somebody can refuse it on the page. */
  window: "money" | "settlement";
  depth: number;
  /** How many commands may be sent in one order. */
  sends: number;
}>;

type Attempt = { key: string; intent: string; window: number; answer: (outcome: Outcome) => Outcome };

class World<Draft extends Typed, Review> {
  draft: Draft;
  /** The draft and the review as they were drawn before the last answer: a press can come before the page is drawn again. */
  drawn: { draft: Draft; review: Review | null; told: boolean } | null = null;
  review: Review | null = null;
  /** What the review on the page said when it was written. */
  told = false;
  window = 0;
  saving = false;
  refusals = 0;
  attempts: Attempt[] = [];
  sent = 0;
  private minted = 0;
  private readonly keys = new Map<string, string>();
  /** What really happened, kept apart from the rules. */
  private readonly intents = new Map<string, string>();
  private readonly recorded = new Set<string>();
  private readonly learned = new Set<string>();
  private readonly unanswered = new Set<string>();
  private readonly lostKeys = { current: new Set<string>() };
  private untouchedSince: string | null = null;
  readonly wrong: string[] = [];

  readonly command: CommandIdentity = {
    for: (intent) => {
      const key = this.keys.get(intent) ?? `k${(this.minted += 1)}`;
      this.keys.set(intent, key);
      return key;
    },
    retire: (intent) => void this.keys.delete(intent),
  };

  constructor(private readonly rules: Rules<Draft, Review>, private readonly walk: Walk) {
    this.draft = rules.empty;
  }

  private readonly intentOf = (draft: Draft) => JSON.stringify([draft.amount, this.refusals]);
  private readonly onDraft = (next: (now: Draft) => Draft) => { this.draft = next(this.draft); };
  private claim(holds: boolean, what: string) { if (!holds) this.wrong.push(what); }

  events(): string[] {
    const answers = this.attempts.flatMap((_, at) => (["done", "lost", "refused"] as const).map((outcome) => `answer ${at + 1} ${outcome}`));
    const page = this.walk.window === "settlement" && this.refusals === 0 && this.sent > 0 ? ["the page shows a refusal"] : [];
    if (this.saving) return [...answers, ...page, "reopen"];
    const press = this.draft.amount !== "" ? ["press"] : [];
    const early = this.drawn && this.drawn.draft.amount !== "" ? ["press before it is drawn"] : [];
    return ["type 60", "type 40", "type notes", ...press, ...early, ...(this.sent > 0 ? ["reopen"] : []), ...answers, ...page];
  }

  do(event: string) {
    const { drawn } = this;
    this.drawn = null;
    if (event.startsWith("type")) this.type(event);
    else if (event === "press") this.press(this.draft, this.review, this.told);
    else if (event === "press before it is drawn") this.press(drawn!.draft, drawn!.review, drawn!.told, true);
    else if (event === "the page shows a refusal") this.refusals += 1;
    else if (event === "reopen") {
      this.window += 1;
      this.saving = false;
      this.review = null;
    } else this.answer(Number(event.split(" ")[1]) - 1, event.split(" ")[2] as Outcome);
    this.always();
  }

  private type(event: string) {
    const word = event.slice(5);
    this.draft = this.rules.edit(this.draft, word === "notes" ? { notes: `${this.draft.notes}.` } : { amount: word });
    this.review = null;
    this.untouchedSince = null;
  }

  private standing(draft: Draft, review: Review | null) {
    return review !== null && this.rules.stands(review, draft, this.command, this.intentOf(draft)) ? review : null;
  }

  private press(draft: Draft, held: Review | null, saidRepeat: boolean, early = false) {
    const { rules, command } = this;
    const intent = this.intentOf(draft);
    let review = early ? held : this.standing(draft, held);
    let told = saidRepeat;
    if (this.walk.window === "settlement") {
      review = rules.review(draft, command, intent);
      told = rules.repeats(draft, intent);
    } else if (review === null) {
      this.review = rules.review(draft, command, intent);
      this.told = rules.repeats(draft, intent);
      return;
    }
    if (this.sent >= this.walk.sends) return;
    const key = command.for(intent);
    const answer = rules.begin({ command, lostKeys: this.lostKeys, intent, key, review: review!, onDraft: this.onDraft });
    if (answer === null) {
      this.review = null;
      return;
    }
    this.claim(!told || this.intents.get(key) === intent, `a: what was said to be a repeat goes as a new command${early ? ", pressed before the page was drawn again" : ""}`);
    this.claim(told === this.isLost(key), "a: what was said about the command was not true at the press");
    this.claim(!this.learned.has(key), "a: a command that is known to be recorded is sent again");
    this.claim((this.intents.get(key) ?? intent) === intent, "d: one key stands for two intents");
    this.intents.set(key, intent);
    this.sent += 1;
    this.saving = true;
    this.untouchedSince = key;
    this.attempts.push({ key, intent, window: this.window, answer });
  }

  private readonly isLost = (key: string) => this.unanswered.has(key);

  private answer(at: number, outcome: Outcome) {
    const [{ key, window, answer }] = this.attempts.splice(at, 1) as [Attempt];
    const before = this.draft;
    const mine = window === this.window && this.saving;
    this.drawn = mine ? null : { draft: before, review: this.standing(before, this.review), told: this.told };
    if (outcome !== "refused") this.recorded.add(key);
    if (outcome === "done") this.learned.add(key);
    const known = this.learned.has(key);
    if (known) this.unanswered.delete(key);
    else if (outcome === "lost") this.unanswered.add(key);

    const said = answer(outcome);
    const { amount, notes } = this.draft;
    if (this.untouchedSince !== key) this.claim(amount === before.amount && notes === before.notes, "b: an answer changed a draft that is not its own any more");
    else if (known) {
      this.claim(amount === "" && notes === "", "b: a recorded command is still in its own draft");
      this.untouchedSince = null;
    }
    this.claim((said === "done") === known, "a: the window is not told that its command is recorded");
    if (!mine) return;
    this.saving = false;
    if (said === "done") {
      this.window += 1;
      this.review = null;
    } else if (said === "lost" && this.walk.window === "money") {
      this.review = this.rules.review(this.draft, this.command, this.intentOf(this.draft));
      this.told = true;
    }
  }

  private always() {
    for (const key of this.unanswered) {
      const intent = this.intents.get(key)!;
      this.claim(this.keys.get(intent) === key, "c: a lost command has lost its key");
      this.claim(this.rules.repeats(this.draft, intent), "c: a lost command is not offered as a repeat");
    }
    for (const [key, intent] of this.intents) {
      if (!this.isLost(key) && !(this.keys.get(intent) !== key && this.isLost(this.keys.get(intent) ?? ""))) {
        this.claim(!this.rules.repeats(this.draft, intent), "c: a command with its answer is still said to be lost");
      }
    }
  }

  /** Two orders that lead to the same state have the same future, so only the first is walked on. Keys are named by their place. */
  state(): string {
    const names = new Map<string, string>();
    return JSON.stringify([
      this.draft, this.drawn, this.review, this.told, this.saving, this.refusals, this.sent, [...this.keys], [...this.intents],
      [...this.recorded], [...this.learned], [...this.unanswered], [...this.lostKeys.current], this.untouchedSince,
      this.attempts.map(({ key, intent, window }) => [key, intent, window === this.window]),
    ]).replace(/\bk\d+\b/g, (key) => names.get(key) ?? (names.set(key, `k#${names.size}`), names.get(key)!));
  }
}

/** Each wrong thing with the shortest order that leads to it, and how many states were seen. */
export function walkEveryOrder<Draft extends Typed, Review>(rules: Rules<Draft, Review>, walk: Walk) {
  const wrong: Record<string, string> = {};
  const seen = new Set<string>();
  let orders: string[][] = [[]];
  for (let depth = 0; depth < walk.depth; depth += 1) {
    const next: string[][] = [];
    for (const order of orders) {
      const at = () => {
        const world = new World(rules, walk);
        for (const event of order) world.do(event);
        return world;
      };
      for (const event of at().events()) {
        const world = at();
        world.do(event);
        for (const what of world.wrong) wrong[what] ??= [...order, event].join(" > ");
        if (world.wrong.length > 0) continue;
        const state = world.state();
        if (seen.has(state)) continue;
        seen.add(state);
        next.push([...order, event]);
      }
    }
    orders = next;
  }
  return { wrong, states: seen.size };
}
