import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { fromMinorUnits } from "./money";

/**
 * The price a request asks approval for. `salePrice` is the SCRUM-260 argument.
 * Clients released before it send only the profit they computed, which both the
 * web and mobile wizards derive as `price − base`, with the base carried in the
 * snapshot — so `base + profit` reconstructs the price they will later quote.
 * Without a snapshot the base can only have been the list price.
 */
export function requestedSalePrice(
  args: { salePrice?: number; requestedProfit?: number; wizardSnapshot?: { vehiclePrice: number } },
  listPrice: number
): number {
  if (args.salePrice !== undefined) return args.salePrice;
  if (args.requestedProfit === undefined) {
    throw new ConvexError("Enter the sale price you want approved.");
  }
  return (args.wizardSnapshot?.vehiclePrice ?? listPrice) + args.requestedProfit;
}

/** Key-order-independent comparison of two resume snapshots. */
export function sameSnapshot(a: object | undefined, b: object | undefined): boolean {
  const canonical = (value: object | undefined) =>
    value === undefined ? "" : JSON.stringify(Object.entries(value).sort(([x], [y]) => x.localeCompare(y)));
  return canonical(a) === canonical(b);
}

/** Mirror the feed on the detail read. Never spread a buyer, draft or line key. */
export function pendingPriceDetails(row: Doc<"profitApprovalRequests">, disclose: boolean) {
  const { cash, ...req } = row;
  const salePrice = row.salePriceMinor !== undefined && row.currency
    ? fromMinorUnits(row.salePriceMinor, row.currency) : undefined;
  if (cash && !disclose) {
    const { requestedProfit: _profit, minimumProfit: _minimum, listPriceMinor: _list,
      minimumProfitMinor: _limit, wizardSnapshot: _draft, ...shown } = req;
    return { ...shown, salePrice, listPrice: undefined, cashPrice: true };
  }
  const listPrice = row.listPriceMinor !== undefined && row.currency
    ? fromMinorUnits(row.listPriceMinor, row.currency) : undefined;
  return { ...req, salePrice, listPrice, ...(cash ? { cashPrice: true } : {}) };
}
