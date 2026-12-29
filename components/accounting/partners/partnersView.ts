/** What the partners page says, worked out from what the server answered. */
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { listed, minorMoney, type Minor } from "../page/minorMoney";
import type { Said } from "../page/said";

export type Partner = FunctionReturnType<typeof api.partnerEquity.list>["page"][number];
export type Movement = FunctionReturnType<typeof api.partnerEquity.listTransactions>[number];

/** The pages of partners read so far. */
export type PartnerPages = Readonly<
  | { state: "loading" }
  | { state: "failed"; retry: () => void }
  | { state: "ready"; rows: readonly Partner[]; more: boolean; reading: boolean; loadMore: () => void }
>;

/** More names than this do not fit in the headline. */
const MOST_NAMES = 3;

/** The share, only when the server has verified it. Null is "not certain", and it is never a figure. */
export function shareOf({ balanceStatus, balanceMinor, currency }: Partner): Minor | null {
  return balanceStatus === "VERIFIED" && balanceMinor !== null ? { minor: balanceMinor, currency } : null;
}

/** An amount that cannot be written exactly in its currency cannot be recorded in it either. */
export const isKnownCurrency = (said: Said, currency: string) => minorMoney(said, { minor: 0, currency }) !== "—";

/** The exact sum of amounts in one currency, or null when there is none to say. */
function sumOf(amounts: readonly Minor[]): Minor | null {
  const [first] = amounts;
  if (!first || amounts.some(({ currency }) => currency !== first.currency)) return null;
  const minor = amounts.reduce((sum, amount) => sum + amount.minor, 0);
  return Number.isSafeInteger(minor) && amounts.every((amount) => Number.isSafeInteger(amount.minor)) ? { minor, currency: first.currency } : null;
}

export type Headline = Readonly<{
  sentence: string;
  values?: Readonly<Record<string, string>>;
  note?: string;
  /** The sum was said, so the shares can be compared. */
  summed?: boolean;
}>;

/** One sentence. It has a sum only when every partner was read and every share is certain. */
export function headline(pages: PartnerPages, said: Said): Headline {
  if (pages.state === "loading") return { sentence: "PartnersReading" };
  if (pages.state === "failed") return { sentence: "PartnersUnread" };
  const { rows, more } = pages;
  const name = (partner: Partner | undefined) => partner?.partnerName || said.t("PartnersUnknown");
  const unsure = rows.filter((row) => shareOf(row) === null);
  if (unsure.length > MOST_NAMES) return { sentence: "PartnersUnsureMany", note: "PartnersUnsureNote" };
  if (unsure.length > 0) {
    return { sentence: "PartnersUnsure", values: { names: listed(said.locale, unsure.map(name)) }, note: "PartnersUnsureNote" };
  }
  if (more) return { sentence: "PartnersNotAll", note: "PartnersUnsureNote" };
  if (rows.length === 0) return { sentence: "PartnersNone", note: "PartnersNoneNote" };
  const sum = sumOf(rows.flatMap((row) => shareOf(row) ?? []));
  if (sum === null || !isKnownCurrency(said, sum.currency)) return { sentence: "PartnersNoSum", note: "PartnersNoSumNote" };
  const amount = minorMoney(said, sum);
  const below = sum.minor < 0;
  if (rows.length === 1) return { sentence: below ? "PartnersOneBelow" : "PartnersOneIn", values: { name: name(rows[0]), amount } };
  return { sentence: below ? "PartnersAllBelow" : "PartnersAllIn", values: { amount }, summed: !below };
}

/** What a movement did to the share. Only money taken out lowers it, as convex/utils/partnerMovementRecord.ts counts. */
export const signed = ({ type, amountMinor }: Movement) => (type === "DRAW" ? -amountMinor : amountMinor);

/**
 * What the partner had before the movements that are listed: the first-day balance. Null when it cannot be said: the
 * share is not certain, the list and the share were not read of the same moment, or the currencies differ.
 */
export function before(partner: Partner, movements: readonly Movement[]): Minor | null {
  const share = shareOf(partner);
  if (share === null || partner.transactionCount !== movements.length) return null;
  const moved = movements.map((movement) => ({ minor: -signed(movement), currency: movement.currency }));
  const first = sumOf([share, ...moved]);
  return first?.minor === 0 ? null : first;
}

export const isOld = ({ currentBalance, initialCapital }: Partner) => Boolean(currentBalance || initialCapital);

export const METHOD_WORDS = {
  CASH: "PartnersCash",
  BANK_TRANSFER: "PartnersTransfer",
  CHEQUE: "PartnersCheque",
  CARD: "PartnersCard",
} as const;
export type Method = keyof typeof METHOD_WORDS;
export const METHODS = ["CASH", "BANK_TRANSFER", "CHEQUE", "CARD"] as const satisfies readonly Method[];
