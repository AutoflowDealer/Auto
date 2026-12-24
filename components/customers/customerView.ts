import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";

export type Customer = Doc<"customers">;
export type CustomerId = Id<"customers">;
export type ListFacts = FunctionReturnType<typeof api.customerFacts.forList>;
export type Totals = FunctionReturnType<typeof api.customerFacts.totals>;
export type Owing = NonNullable<Totals["owing"]>;
/** What the server read about one customer. "unchecked": it could not, which is never "nothing". */
export type Fact = (ListFacts["rows"][number] & { currency: string }) | "unchecked";
/** A customer who is not in the map is still being looked up. */
export type Facts = ReadonlyMap<string, Fact>;

export type Access = Readonly<{
  money: boolean;
  deals: boolean;
  add: boolean;
  edit: boolean;
  remove: boolean;
}>;

export const nameOf = ({ firstName, lastName }: Pick<Customer, "firstName" | "lastName">) =>
  `${firstName ?? ""} ${lastName ?? ""}`.trim();

/** WhatsApp links need the country code: a Jordanian mobile stored as 07… gets it, any other number stays as it is. */
export const chatNumber = ({ whatsapp, phone }: Pick<Customer, "whatsapp" | "phone">) =>
  (whatsapp || phone || "").replace(/[\s()-]/g, "").replace(/^0(?=7\d{8}$)/, "962").replace(/^00/, "");

/** Keeps a stored name's own direction out of the sentence around it. */
export const isolated = (name: string) => `\u2068${name}\u2069`;

/** A figure as it reads inside a sentence of either direction. */
export const moneyText = (amount: number, currency: string, locale: Wording["locale"]) =>
  `\u2066${formatMoneyDisplay(amount, currency, locale)}\u2069`;

export type OwedState =
  | { state: "loading" }
  | { state: "unknown" }
  | { state: "none" }
  | { state: "owes"; amount: number; late: number; currency: string };

/**
 * What a row may say about money: a figure only from a whole read. A part of one is not even "at
 * least" that much, because an invoice that was not reached can replace a larger collections figure.
 */
export function owedState(fact: Fact | undefined): OwedState {
  if (!fact) return { state: "loading" };
  if (fact === "unchecked" || !fact.owed?.complete) return { state: "unknown" };
  const { amount, late } = fact.owed;
  return amount > 0 ? { state: "owes", amount, late, currency: fact.currency } : { state: "none" };
}

export type DealState =
  | { state: "loading" }
  | { state: "unknown" }
  | { state: "none" }
  | { state: "open"; deal: NonNullable<NonNullable<Exclude<Fact, "unchecked">["deal"]>["open"]>; more: boolean };

export function dealState(fact: Fact | undefined): DealState {
  if (!fact) return { state: "loading" };
  if (fact === "unchecked" || !fact.deal) return { state: "unknown" };
  const { open, more, complete } = fact.deal;
  if (open) return { state: "open", deal: open, more: more > 0 };
  return { state: complete ? "none" : "unknown" };
}

export const dealHref = (orgId: string, { kind, id }: { kind: "APPLICATION" | "SALE"; id: string }) =>
  `/${orgId}/${kind === "SALE" ? "sales" : "applications"}/${id}/deal`;

type Headline = Readonly<{ sentence: string; turn: string; calm: boolean }>;

/**
 * The sentences at the top, and whether anything is needed. Money is said only from a whole read.
 * Who owes is counted apart from the customers, because someone who was removed can still owe.
 */
export function owingHeadline(
  wording: Wording,
  customers: number,
  { owing, currency }: { owing: Owing; currency: string },
): Headline {
  const { t } = wording;
  const have = counted(wording, "FolkHave", customers);
  if (!owing.complete) return { sentence: `${have} ${t("FolkOweUnsure")}`, turn: t("FolkTurnUnsure"), calm: false };
  if (owing.customers === 0) return { sentence: `${have} ${t("FolkNoneOwe")}`, turn: t("FolkTurnCalm"), calm: true };
  const money = (amount: number) => moneyText(amount, currency, wording.locale);
  const sentence = `${have} ${counted(wording, "FolkOwe", owing.customers, { amount: money(owing.amount) })}`;
  if (owing.late > 0) return { sentence, turn: t("FolkTurnLate").replace("{amount}", () => money(owing.late)), calm: false };
  return { sentence, turn: t("FolkTurnNotLate"), calm: true };
}

/** At most this many customers are asked about in one read of `customerFacts.forList`. */
const FACTS_READ = 25;

/** Splits the ids into reads that stay the same while the list grows at its end. */
export function factReads(ids: readonly CustomerId[]): CustomerId[][] {
  const reads: CustomerId[][] = [];
  for (let at = 0; at < ids.length; at += FACTS_READ) reads.push(ids.slice(at, at + FACTS_READ));
  return reads;
}
