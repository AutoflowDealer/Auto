/** Synthetic items and their history, in the shape that convex/fixedAssets.ts stores and sends. Test-only. */
import { fireEvent } from "@testing-library/react";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { pageOf, server, usualDay } from "../../journal/__fixtures__/booksServer";

export const ASSETS = "fixedAssets:list";
export const HISTORY = "fixedAssets:listEvents";
export const BANK_OPTIONS = "fixedAssets:listBankOptions";

type Asset = Doc<"fixedAssets">;
type Event = Doc<"fixedAssetEvents">;

/** As `capitalizeOne` inserts it, 24 of its 60 months later. */
export const asset = (more: Partial<Asset> = {}): Asset => ({
  _id: "asset-lift" as Id<"fixedAssets">, _creationTime: 0, orgId: "org-a" as Id<"organizations">, name: "Workshop lift",
  purchaseDate: Date.UTC(2024, 11, 5), costMinor: 5_000_000, currency: "JOD", salvageValueMinor: 1_500_000, usefulLifeMonths: 60,
  method: "STRAIGHT_LINE", depreciationStartDate: Date.UTC(2024, 11, 5), status: "ACTIVE", accumulatedDepreciationMinor: 1_400_000,
  monthsDepreciated: 24, lastDepreciatedYearMonth: "2026-11", ...more,
});
export const desk = (more: Partial<Asset> = {}) =>
  asset({
    _id: "asset-desk" as Id<"fixedAssets">, name: "Reception desk", purchaseDate: Date.UTC(2026, 10, 30), costMinor: 316_854,
    salvageValueMinor: 0, usefulLifeMonths: 36, accumulatedDepreciationMinor: 0, monthsDepreciated: undefined,
    lastDepreciatedYearMonth: undefined, notes: "By the front door", ...more,
  });
/** As `dispose` leaves it 22 months later: the cost and what came off stay on the row. */
export const sold = (more: Partial<Asset> = {}) =>
  asset({
    _id: "asset-van" as Id<"fixedAssets">, name: "Delivery van", costMinor: 9_000_000, accumulatedDepreciationMinor: 2_750_000,
    monthsDepreciated: 22, lastDepreciatedYearMonth: "2026-09",
    status: "DISPOSED", disposedAt: Date.UTC(2026, 9, 12), disposalProceedsMinor: 4_250_500, ...more,
  });
/** Written before the books kept the value of equipment. */
export const old = (more: Partial<Asset> = {}): Asset => ({
  _id: "asset-old" as Id<"fixedAssets">, _creationTime: 0, orgId: "org-a" as Id<"organizations">, name: "Old printer",
  purchaseDate: Date.UTC(2023, 0, 9), purchaseValue: 1250.5, ...more,
});

/** An old record after `backfillFixedAssetMinorUnits`: a cost and a currency, and nothing about what came off. */
export const migrated = (more: Partial<Asset> = {}) =>
  old({ _id: "asset-migrated" as Id<"fixedAssets">, name: "Tyre machine", costMinor: 1_250_500, currency: "JOD", ...more });

export const event = (type: Event["type"], amountMinor: number, occurredAt: number, more: Partial<Event> = {}): Event => ({
  _id: `${type}-${occurredAt}` as Id<"fixedAssetEvents">, _creationTime: 0, orgId: "org-a" as Id<"organizations">,
  assetId: "asset-lift" as Id<"fixedAssets">, type, amountMinor, currency: "JOD", occurredAt, actorId: "raw-user" as Id<"users">, createdAt: 0, ...more,
});
/** Newest first, as `listEvents` sends them. */
export const threeMonths = () => [
  event("DEPRECIATE", 58_333, Date.UTC(2026, 10, 30)),
  event("DEPRECIATE", 58_333, Date.UTC(2026, 9, 31)),
  event("CAPITALIZE", 5_000_000, Date.UTC(2024, 11, 5)),
];

/** The usual dealership with a lift and a desk, and the lift's history. */
export function usualEquipment() {
  usualDay();
  server.answers[ASSETS] = pageOf([desk(), asset()]);
  server.answers[HISTORY] = threeMonths();
  server.answers[BANK_OPTIONS] = { banks: [{ _id: "bank_jod", name: "Sample Bank", currency: "JOD" }], truncated: false };
}

export const assetRow = (id: string) => document.querySelector<HTMLElement>(`[data-asset-id="${id}"]`)!;
/** Opens an item. The browser says that a row was opened; jsdom does not do it by itself. */
export function openAsset(id: string): HTMLElement {
  const row = assetRow(id);
  const details = row.querySelector("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  return row;
}
