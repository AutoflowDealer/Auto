/** What the page of cash and banks says, worked out from what was read. Nothing here asks or draws. */
import { interpolate } from "@/lib/i18n/interpolate";
import { formatExactMinorAmount } from "@/lib/moneyDisplay";
import type { Id } from "@/convex/_generated/dataModel";
import { isWholeList } from "../drawer/drawerView";
import { listed, minorMoney, type Minor } from "../page/minorMoney";
import { todayKey, type Said, type Today } from "../page/said";
import type { Account, BookBalance, CashReads } from "./useCashReads";

/** One place money is in. `amount` is null when its balance could not be checked, "hidden" when the server keeps it. */
export type Place = Readonly<{
  key: string;
  name: string;
  amount: Minor | null | "hidden";
  /** The box has none. A bank keeps its balance's own words, or null when none came, and its record when that was read. */
  bank?: Readonly<{ id: Id<"bankAccounts">; book: BookBalance | null; account: Account | undefined }>;
}>;

export type Total = Readonly<{ key: string; small: string; amount: Minor }>;
export type CashView =
  | { state: "loading" }
  | { state: "failed" | "empty"; places: readonly Place[] }
  | Readonly<{
      state: "ready";
      /** A dictionary key and what fills it. */
      sentence: string;
      values: Readonly<Record<string, string>>;
      note: string | null;
      places: readonly Place[];
      totals: readonly Total[];
    }>;

type Liquidity = Extract<CashReads["money"], { state: "ready" }>["data"];

/** Without its scale, a currency's stored figure cannot be read or added. */
const hasScale = (currency: string) => formatExactMinorAmount(0, currency) !== "—";
const isKnown = (amount: Place["amount"]): amount is Minor => amount !== null && amount !== "hidden";
/** Currencies that hold money. When none does, the first says zero. */
const told = <T extends { balanceMinor: number | null }>(rows: readonly T[]): readonly T[] => {
  const some = rows.filter(({ balanceMinor }) => balanceMinor !== 0);
  return some.length > 0 ? some : rows.slice(0, 1);
};

function boxPlaces({ t }: Said, money: CashReads["money"]): Place[] {
  const box = { key: "box", name: t("CashPageBox") };
  if (money.state !== "ready") return [{ ...box, amount: null }];
  if (money.data === null) return [{ ...box, amount: "hidden" }];
  const rows = told(money.data.cash);
  if (rows.length === 0) return [{ ...box, amount: null }];
  return rows.map(({ currency, balanceMinor }) => ({
    key: `box-${currency}`,
    name: rows.length > 1 ? interpolate(t("CashPageBoxIn"), { currency }) : box.name,
    amount: balanceMinor === null ? null : { minor: balanceMinor, currency },
  }));
}

/** Each bank with its balance, and each one whose record was read but whose balance did not come. */
function bankPlaces({ t }: Said, { books, accounts }: CashReads): Place[] {
  const records = accounts.state === "ready" ? accounts.data : [];
  // The server names no bank when it could not read them at all.
  const rows = books.state === "ready" ? books.data.flatMap((book) => (book.bankAccountId ? [{ book, id: book.bankAccountId }] : [])) : [];
  const places = rows.map(({ book, id }): Place => ({
    key: id,
    name: book.name ?? t("CashPageBanks"),
    amount: book.balanceMinor === null || book.currency === null || !hasScale(book.currency)
      ? null
      : { minor: book.balanceMinor, currency: book.currency },
    bank: { id, book, account: records.find(({ _id }) => _id === id) },
  }));
  const without = records
    .filter(({ _id }) => !rows.some(({ id }) => id === _id))
    .map((account): Place => ({ key: account._id, name: account.name, amount: null, bank: { id: account._id, book: null, account } }));
  const all = [...places, ...without];
  const unnamed = books.state !== "ready" || books.data.length > rows.length;
  return unnamed && without.length === 0 ? [...all, { key: "banks", name: t("CashPageBanks"), amount: null }] : all;
}

/** Whole minor units of one currency, added only to that currency. */
function sums(places: readonly Place[]): Minor[] {
  const byCurrency = new Map<string, number>();
  for (const { amount } of places) {
    if (isKnown(amount)) byCurrency.set(amount.currency, (byCurrency.get(amount.currency) ?? 0) + amount.minor);
  }
  const all = [...byCurrency].map(([currency, minor]) => ({ currency, minor }));
  const some = all.filter(({ minor }) => minor !== 0);
  return some.length > 0 ? some : all.slice(0, 1);
}

/** The server's figure for everything, or null when it gives none. */
function everything(money: Liquidity): Minor[] | null {
  const rows = money?.cashAndBankTotals;
  if (!rows || rows.length === 0) return null;
  const all: Minor[] = [];
  for (const { currency, balanceMinor } of told(rows)) {
    if (balanceMinor === null) return null;
    all.push({ currency, minor: balanceMinor });
  }
  return all;
}

/** Where most of one currency is. Said only when neither side is below zero, and the two differ. */
function whereMost(money: Liquidity, { currency, minor }: Minor): string {
  const own = (rows: readonly { currency: string; balanceMinor: number | null }[] | null | undefined) =>
    rows?.find((row) => row.currency === currency)?.balanceMinor ?? null;
  const box = own(money?.cash);
  const bank = own(money?.bankTotals);
  if (box === null || bank === null || box < 0 || bank < 0 || box === bank || minor <= 0) return "CashPageHave";
  if (bank === 0) return "CashPageAllBox";
  if (box === 0) return "CashPageAllBank";
  return box > bank ? "CashPageMostBox" : "CashPageMostBank";
}

export function cashView(reads: CashReads, said: Said): CashView {
  const { books, money } = reads;
  if (books.state === "loading" || money.state === "loading") return { state: "loading" };
  const banks = bankPlaces(said, reads);
  const places = [...boxPlaces(said, money), ...banks];
  if (banks.length === 0) return { state: "empty", places };
  if (!places.some(({ amount }) => isKnown(amount))) return { state: "failed", places };

  const text = (amounts: readonly Minor[]) => listed(said.locale, amounts.map((amount) => minorMoney(said, amount)));
  const hidden = places.some(({ amount }) => amount === "hidden");
  // Banks whose balances did not come at all are named together.
  const nameOf = ({ name, bank }: Place) => (bank && !bank.book ? said.t("CashPageBanks") : name);
  const without = [...new Set(places.filter(({ amount }) => amount === null).map((place) => `\u2068${nameOf(place)}\u2069`))];
  const names = listed(said.locale, without);
  const several = places.length > 1;
  const rowsOf = (amounts: readonly Minor[], small: string): Total[] =>
    amounts.map((amount) => ({ key: amount.currency, small, amount }));

  if (hidden || without.length > 0) {
    const amounts = sums(places);
    const known = places.filter(({ amount }) => isKnown(amount)).length;
    const sentence = hidden
      ? without.length > 0 ? "CashPageBanksWithout" : "CashPageBanksOnly"
      : "CashPageWithout";
    const small = without.length > 0 ? interpolate(said.t("CashPageTotalWithout"), { names }) : said.t("CashPageTotalBanks");
    return {
      state: "ready",
      sentence,
      values: { amount: text(amounts), names },
      note: hidden ? "CashPageBanksOnlyNote" : null,
      places,
      totals: known > 1 ? rowsOf(amounts, small) : [],
    };
  }

  const all = everything(money.state === "ready" ? money.data : null);
  if (!all) return { state: "ready", sentence: "CashPageNoSum", values: {}, note: "CashPageNoSumNote", places, totals: [] };
  const below = all.some(({ minor }) => minor < 0);
  const [only, ...others] = all;
  const sentence = below || others.length > 0
    ? below ? "CashPageBooks" : "CashPageHave"
    : whereMost(money.state === "ready" ? money.data : null, only);
  return {
    state: "ready",
    sentence,
    values: { amount: text(all) },
    note: null,
    places,
    totals: several ? rowsOf(all, said.t("CashPageTotalAll")) : [],
  };
}

/** What the count of the box says, or null when nothing can be said. `today` is null when it is not known which day it is. */
export function boxState({ boxes }: CashReads, today: Today | null): string | null {
  if (boxes.state === "loading" || boxes.state === "off") return null;
  if (boxes.state === "failed") return "CashPageUnsure";
  const stands = (state: string) => boxes.data.some(({ status }) => status === state);
  if (stands("CLOSED")) return "CashPageBoxWaiting";
  if (stands("COUNTING")) return "BoxStateCounting";
  if (today) {
    const day = todayKey(today);
    if (boxes.data.some(({ closedAt }) => closedAt !== undefined && todayKey({ ...today, asOf: closedAt }) === day)) return "CashPageBoxToday";
    if (isWholeList(boxes.data)) return "CashPageBoxNotToday";
  }
  return stands("OPEN") ? "BoxStateOpen" : null;
}
