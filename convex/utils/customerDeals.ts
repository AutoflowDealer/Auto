/** One customer's deals, read with a cap. A deal is one commercial deal, however many sales it holds. */
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { IN_FLIGHT_FINANCE_STATUSES } from "./financeStatuses";
import { sameOrgOrNull } from "./tenancy";
import { hasReadHeadroom, readBoundedStream } from "./transactionReadHeadroom";

/** A car's name, only if it is this organisation's. `read` is false when there was no room to look it up. */
export async function readVehicleName(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  vehicleId: Id<"vehicles"> | undefined
) {
  if (!vehicleId) return { vehicle: null, read: true };
  if (!(await hasReadHeadroom(ctx))) return { vehicle: null, read: false };
  const car = sameOrgOrNull(await ctx.db.get(vehicleId), orgId);
  return { vehicle: car ? `${car.year} ${car.make} ${car.model}` : null, read: true };
}

export async function describeDeal(ctx: QueryCtx, orgId: Id<"organizations">, deal: Deal) {
  const { kind, row, open, vehicleIds } = deal;
  const { vehicle, read } = await readVehicleName(ctx, orgId, row.vehicleId);
  const moreVehicles = vehicleIds.size - 1;
  return {
    read,
    shown: { kind, id: row._id, status: row.status, open, vehicle, moreVehicles, dealNumber: row.dealNumber },
  };
}

/** The customer's newest sales, deleted ones included: an invoice can outlive its sale row's listing. */
export async function readCustomerSales(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  customerId: Id<"customers">,
  limit: number
) {
  const source = ctx.db
    .query("sales")
    .withIndex("by_org_customer", (q) => q.eq("orgId", orgId).eq("customerId", customerId))
    .order("desc");
  const read = await readBoundedStream(ctx, source, limit);
  return { sales: read.docs.slice(0, limit), complete: !read.outOfHeadroom && read.docs.length <= limit };
}

export type Deal = (
  | { kind: "APPLICATION"; row: Doc<"financeApplications"> }
  | { kind: "SALE"; row: Doc<"sales"> }
) & { open: boolean; vehicleIds: Set<Id<"vehicles">> };

export async function readCustomerDeals(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  customerId: Id<"customers">,
  limit: number,
  sales: { sales: Doc<"sales">[]; complete: boolean }
) {
  const source = ctx.db
    .query("financeApplications")
    .withIndex("by_customer", (q) => q.eq("customerId", customerId))
    .order("desc");
  const read = await readBoundedStream(ctx, source, limit);

  const deals = new Map<string, Deal>();
  const keyByApplication = new Map<string, string>();
  for (const row of read.docs.slice(0, limit)) {
    if (row.orgId !== orgId) continue;
    const key = row.dealId ?? row._id;
    keyByApplication.set(row._id, key);
    if (deals.has(key)) continue;
    const open = IN_FLIGHT_FINANCE_STATUSES.includes(row.status);
    // `vehicleItems` is absent on a one-car application.
    const cars = row.vehicleItems?.map((item) => item.vehicleId) ?? [row.vehicleId];
    deals.set(key, { kind: "APPLICATION", row, open, vehicleIds: new Set(cars) });
  }
  for (const row of sales.sales) {
    if (row.isDeleted) continue;
    const linked = row.applicationId;
    const key = (linked && keyByApplication.get(linked)) ?? row.dealId ?? linked ?? row._id;
    const open = row.status === "PENDING";
    const deal = deals.get(key);
    if (!deal) {
      deals.set(key, { kind: "SALE", row, open, vehicleIds: new Set([row.vehicleId]) });
      continue;
    }
    deal.vehicleIds.add(row.vehicleId);
    // An application speaks for its deal; a deal of several sales is open while any of them is.
    if (deal.kind === "SALE" && open && !deal.open) deals.set(key, { ...deal, row, open });
  }
  return {
    deals: [...deals.values()].sort((a, b) => b.row._creationTime - a.row._creationTime),
    complete: sales.complete && !read.outOfHeadroom && read.docs.length <= limit,
  };
}
