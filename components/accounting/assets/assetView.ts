/** What the books say about an item, from the fields that `fixedAssets.list` sends. */
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { formatExactMinorAmount } from "@/lib/moneyDisplay";
import type { Minor } from "../page/minorMoney";

export type Asset = FunctionReturnType<typeof api.fixedAssets.list>["page"][number];
/** The value of an item: its cost less what has come off. All three in whole minor units of its own currency. */
export type Book = Readonly<{ cost: Minor; gone: Minor; worth: Minor }>;

/** An amount in a currency whose decimals the app does not know is written as a dash. */
const isKnown = (currency: string) => formatExactMinorAmount(0, currency) !== "—";

/** Null for an old record, which has no cost in the books, and where the currency is missing or not known. */
export function costOf({ costMinor, currency }: Asset): Minor | null {
  return costMinor === undefined || !currency || !isKnown(currency) ? null : { minor: costMinor, currency };
}

/**
 * Null as well where nobody recorded what came off: `backfillFixedAssetMinorUnits` gives an old record a cost and a
 * currency only. An item that was bought through the books carries a zero.
 */
export function bookOf(asset: Asset): Book | null {
  const cost = costOf(asset);
  const goneMinor = asset.accumulatedDepreciationMinor;
  if (!cost || goneMinor === undefined) return null;
  const { minor, currency } = cost;
  return { cost, gone: { minor: goneMinor, currency }, worth: { minor: minor - goneMinor, currency } };
}

/** The server keeps the cost of an item that left the books on its record, so it has to be told apart. */
export const leftTheBooks = (asset: Asset) => asset.status === "DISPOSED";

/**
 * The months that the books still have to write off, as `depreciateAssetForMonth` counts them. Null when none will be:
 * the server writes off nothing more once the value was lowered or the item left the books. It rounds the monthly amount
 * up and stops when nothing is left to write off, which can be before the item's life ends. The last month of that life
 * takes whatever is left.
 */
export function monthsOf(asset: Asset): { left: number; life: number } | null {
  const { status, usefulLifeMonths: life, monthsDepreciated = 0, salvageValueMinor = 0 } = asset;
  const book = bookOf(asset);
  if (!book || status !== "ACTIVE" || !life) return null;
  const base = book.cost.minor - salvageValueMinor;
  const remaining = base - book.gone.minor;
  if (remaining <= 0) return { left: 0, life };
  return { left: Math.min(Math.max(1, life - monthsDepreciated), Math.ceil(remaining / Math.ceil(base / life))), life };
}

type WorthOfAll = Readonly<{
  /** One sum for each currency. */
  books: Book[];
  ours: number;
  /** Items that the books hold no cost for. */
  noValue: number;
  /** Items with a cost, but in a currency that cannot be read, or without a record of what came off. */
  unknown: number;
}>;

/** What the items still in the books are worth, and how many the sums leave out. */
export function worthOf(assets: readonly Asset[]): WorthOfAll {
  const sums = new Map<string, { cost: number; gone: number }>();
  const ours = assets.filter((asset) => !leftTheBooks(asset));
  const noValue = ours.filter((asset) => asset.costMinor === undefined).length;
  let unknown = 0;
  for (const asset of ours) {
    const book = bookOf(asset);
    if (!book) {
      if (asset.costMinor !== undefined) unknown += 1;
      continue;
    }
    const sum = sums.get(book.cost.currency) ?? { cost: 0, gone: 0 };
    sums.set(book.cost.currency, { cost: sum.cost + book.cost.minor, gone: sum.gone + book.gone.minor });
  }
  const books = [...sums].map(([currency, { cost, gone }]) => ({
    cost: { minor: cost, currency },
    gone: { minor: gone, currency },
    worth: { minor: cost - gone, currency },
  }));
  return { books, ours: ours.length, noValue, unknown };
}

/** What can be done to an item. The server refuses both for an old record, and lowers only an active one. */
export function changesOf({ costMinor, status }: Asset): { lower: boolean; takeOff: boolean } {
  const inBooks = costMinor !== undefined;
  return { lower: inBooks && status === "ACTIVE", takeOff: inBooks && status !== "DISPOSED" };
}
