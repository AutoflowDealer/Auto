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
export function bookOf({ costMinor, accumulatedDepreciationMinor, currency }: Asset): Book | null {
  if (costMinor === undefined || !currency || !isKnown(currency)) return null;
  const goneMinor = accumulatedDepreciationMinor ?? 0;
  return {
    cost: { minor: costMinor, currency },
    gone: { minor: goneMinor, currency },
    worth: { minor: costMinor - goneMinor, currency },
  };
}

/** The server keeps the cost of an item that left the books on its record, so it has to be told apart. */
export const leftTheBooks = (asset: Asset) => asset.status === "DISPOSED";

/**
 * The months that the books still have to write off, as `depreciateAssetForMonth` counts them. Null when none will be:
 * the server writes off nothing more once the value was lowered or the item left the books.
 */
export function monthsOf({ status, usefulLifeMonths, monthsDepreciated }: Asset): { left: number; life: number } | null {
  if (status === "IMPAIRED" || status === "DISPOSED" || !usefulLifeMonths) return null;
  return { left: Math.max(0, usefulLifeMonths - (monthsDepreciated ?? 0)), life: usefulLifeMonths };
}

/** What the items still in the books are worth, one sum for each currency, and how many have no book value. */
export function worthOf(assets: readonly Asset[]): { books: Book[]; ours: number; leftOut: number } {
  const sums = new Map<string, { cost: number; gone: number }>();
  const ours = assets.filter((asset) => !leftTheBooks(asset));
  let leftOut = 0;
  for (const asset of ours) {
    const book = bookOf(asset);
    if (!book) {
      leftOut += 1;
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
  return { books, ours: ours.length, leftOut };
}

/** What can be done to an item. The server refuses both for an old record, and lowers only an active one. */
export function changesOf({ costMinor, status }: Asset): { lower: boolean; takeOff: boolean } {
  const inBooks = costMinor !== undefined;
  return { lower: inBooks && status === "ACTIVE", takeOff: inBooks && status !== "DISPOSED" };
}
