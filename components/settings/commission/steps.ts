import { calculateCommissionFromTiers, type CommissionTier } from "@/lib/commissionRule";
import { PERCENT_DECIMAL_PLACES } from "@/lib/financingEconomics";
import { moneyDisplayScale, parseTypedAmount, parseTypedMajorAmount } from "@/lib/moneyDisplay";

/** The steps of the "same share for everyone" rule (SCRUM-1207). Pure, without React. */
export type Step = CommissionTier;

/** Lowest limit first, the way the server reads them. */
export const inOrder = (steps: readonly Step[]): Step[] =>
  [...steps].sort((one, other) => one.minProfitAmount - other.minProfitAmount);

/** Whether two lists hold the same steps, whatever their order. */
export function sameSteps(one: readonly Step[], other: readonly Step[]): boolean {
  const others = inOrder(other);
  return (
    one.length === other.length &&
    inOrder(one).every(
      (step, at) => step.minProfitAmount === others[at].minProfitAmount && step.commissionPct === others[at].commissionPct,
    )
  );
}

export type StepLine = Readonly<{
  step: Step;
  /** From this profit; undefined when it starts from any profit. */
  from?: number;
  /** Up to, and not at, this profit; undefined for the last one. */
  to?: number;
  /** A later step starts at the same profit, so the server never uses this one. */
  unused: boolean;
}>;

export function stepLines(steps: readonly Step[]): StepLine[] {
  const ordered = inOrder(steps);
  return ordered.map((step, at) => {
    const next = ordered[at + 1];
    return {
      step,
      from: step.minProfitAmount > 0 ? step.minProfitAmount : undefined,
      to: next?.minProfitAmount,
      unused: next?.minProfitAmount === step.minProfitAmount,
    };
  });
}

/** The decimals a stored limit needs: the currency's, or its own when it is finer (the phone app can store one). */
export function limitScale(limit: number, currency: string): number {
  const exact = new Intl.NumberFormat("en-US", { maximumFractionDigits: 20, useGrouping: false }).format(limit);
  return Math.max(moneyDisplayScale(currency), exact.split(".")[1]?.length ?? 0);
}

/** The smallest amount of the currency that is not under `limit`. */
function amountFrom(limit: number, currency: string): number | undefined {
  const factor = 10 ** moneyDisplayScale(currency);
  let minor = Math.floor(limit * factor);
  if (!Number.isSafeInteger(minor)) return undefined;
  while (minor / factor < limit) minor += 1;
  return minor / factor;
}

/** A profit for the example of a step: inside it, and one the currency can hold. Undefined when there is none. */
export function profitIn({ from, to, unused }: StepLine, currency: string): number | undefined {
  if (unused) return undefined;
  if (from === undefined && to === undefined) return 1000;
  const profit = amountFrom(from ?? (to ?? 0) / 2, currency);
  if (profit === undefined || profit <= 0) return undefined;
  return to === undefined || profit < to ? profit : undefined;
}

export type StepForm = Readonly<{ limit: string; share: string }>;
/** What is wrong with a field, as the key of its sentence. */
export type StepProblems = Readonly<{
  limit?: "SetComNeedLimit" | "SetComTakenLimit";
  share?: "SetComNeedShare";
}>;

export const formOfStep = (step?: Step): StepForm => ({
  limit: step ? String(step.minProfitAmount) : "",
  share: step ? String(step.commissionPct) : "",
});

/** What is stored stays exactly as it is when its text was left alone. */
function numberIn(text: string, stored: number | undefined, read: (text: string) => number | null): number | null {
  if (stored !== undefined && text.trim() === String(stored)) return stored;
  return read(text);
}

const readShare = (text: string): number | null => {
  const { minor } = parseTypedAmount(text, PERCENT_DECIMAL_PLACES);
  return minor === null ? null : minor / 10 ** PERCENT_DECIMAL_PLACES;
};

/** The typed step, or why it cannot be one. A blank is a missing answer, never 0. */
export function readStep(form: StepForm, { others, step, currency }: Readonly<{
  /** The other steps on the list. */
  others: readonly Step[];
  /** The step being changed; left out for a new one. */
  step?: Step;
  currency: string;
}>): { step: Step; problems?: undefined } | { step?: undefined; problems: StepProblems } {
  const limit = numberIn(form.limit, step?.minProfitAmount, (text) => parseTypedMajorAmount(text, currency));
  const share = numberIn(form.share, step?.commissionPct, readShare);
  const isTaken = others.some((other) => other.minProfitAmount === limit);
  const limitIsFine = limit !== null && limit >= 0 && !isTaken;
  const shareIsFine = share !== null && share > 0 && share <= 100;
  if (limitIsFine && shareIsFine) return { step: { minProfitAmount: limit, commissionPct: share } };
  return {
    problems: {
      limit: limitIsFine ? undefined : isTaken ? "SetComTakenLimit" : "SetComNeedLimit",
      share: shareIsFine ? undefined : "SetComNeedShare",
    },
  };
}

/** A typed profit. A loss is one too: it earns nothing, and the example says so. */
export function readProfit(text: string, currency: string): number | null {
  const loss = /^\s*[-−]/.test(text);
  const amount = parseTypedMajorAmount(loss ? text.replace(/[-−]/, "") : text, currency);
  if (amount === null) return null;
  return loss && amount > 0 ? -amount : amount;
}

export type Example =
  | { kind: "ask" | "loss" | "noSteps" }
  | { kind: "under"; profit: number }
  | { kind: "gets"; profit: number; share: number };

/** What the rule gives on one profit, by the server's own calculation. */
export function exampleOf(profit: number | null, steps: readonly Step[]): Example {
  if (steps.length === 0) return { kind: "noSteps" };
  if (profit === null) return { kind: "ask" };
  if (profit <= 0) return { kind: "loss" };
  if (profit < inOrder(steps)[0].minProfitAmount) return { kind: "under", profit };
  return { kind: "gets", profit, share: calculateCommissionFromTiers(profit, [...steps]) };
}
