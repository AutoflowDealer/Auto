import { ConvexError, v, type Infer } from "convex/values";
import type { Change } from "convex-helpers/server/triggers";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getOrgCurrency } from "./orgCurrency";
import { requireOwnedRow } from "./tenancy";
import { cashPriceEnabled } from "./cashPricePolicy";
import { saleRequiresMinimumProfit, assertProfitApproved, priceApproved, profitDecision, requestMatchesTerms, type ProfitDecision } from "./profitApproval";
import { assertVehicleNotDeleted, assertQuotableVehicle } from "./vehicleLiveness";
import type { AppErrorData } from "./errors";
import { assertMajorAmountRepresentable, toMinorUnits, fromMinorUnits } from "./money";

type Ctx = QueryCtx | MutationCtx;
type Vehicle = Doc<"vehicles">;
type Request = Doc<"profitApprovalRequests">;
type Cash = NonNullable<Request["cash"]>;
type GrantId = Request["_id"];

export const cashIntent = v.object({
  customerId: v.id("customers"),
  lineKey: v.string(),
  draftId: v.optional(v.id("sales")),
});
type Intent = Infer<typeof cashIntent>;

function refuse(): never {
  throw new ConvexError<AppErrorData<"CASH_PRICE_REVIEW">>({
    code: "CASH_PRICE_REVIEW",
    message: "Check the minimum profit approval for this customer and vehicle.",
  });
}

export async function trackVehiclePrice(ctx: MutationCtx, change: Change<DataModel, "vehicles">) {
  if (!cashPriceEnabled() || change.operation !== "update") return;
  const { oldDoc, newDoc } = change;
  const fields = ["sellingPrice", "minimumProfit", "purchasePrice", "sourceCost", "landedCostTotal",
    "sourceType", "isDeleted"] as const;
  if (!fields.some(field => oldDoc[field] !== newDoc[field])) return;
  const priceRevision = (oldDoc.priceRevision ?? 0) + 1;
  if (!Number.isSafeInteger(priceRevision)) refuse();
  // The revision-only patch changes none of the watched inputs.
  await ctx.db.patch(change.id, { priceRevision });
}

async function currentBuyer(ctx: Ctx, orgId: Id<"organizations">, customerId: Id<"customers">) {
  const buyer = await requireOwnedRow(ctx, orgId, "customers", customerId);
  if (buyer.isDeleted) refuse();
  return buyer;
}

export async function cashTerms(ctx: Ctx, vehicle: Vehicle, intent: Intent, decision: ProfitDecision): Promise<Cash> {
  if (!cashPriceEnabled() || !intent.lineKey.trim() || intent.lineKey.length > 100 || decision.salePriceMinor <= 0) refuse();
  const { orgId } = vehicle;
  const buyer = await currentBuyer(ctx, orgId, intent.customerId);
  const cash: Cash = { customerId: buyer._id, lineKey: intent.lineKey, revision: vehicle.priceRevision ?? 0 };
  if (intent.draftId) {
    const sale = await requireOwnedRow(ctx, orgId, "sales", intent.draftId);
    if (sale.status !== "PENDING" || sale.isDeleted || sale.quoteId || sale.customerId !== buyer._id ||
      sale.vehicleId !== vehicle._id || (sale.financingType ?? "CASH") !== "CASH" ||
      sale.salePrice !== fromMinorUnits(decision.salePriceMinor, decision.currency)) refuse();
    cash.draftId = sale._id;
    cash.draftRevision = sale.cashPriceRevision ?? 0;
  }
  return cash;
}

export function sameCashTerms(a: Cash | undefined, b: Cash | undefined) {
  if (!a || !b) return a === b;
  return a.customerId === b.customerId && a.lineKey === b.lineKey && a.revision === b.revision &&
    a.draftId === b.draftId && a.draftRevision === b.draftRevision && !a.quoteId && !a.saleId;
}

export async function checkCashDecision(ctx: Ctx, request: Request, vehicle: Vehicle) {
  if (!request.cash) return;
  const currency = await getOrgCurrency(ctx, vehicle.orgId);
  if (request.salePriceMinor === undefined || currency !== request.currency) refuse();
  const decision = profitDecision(vehicle, fromMinorUnits(request.salePriceMinor, currency), currency);
  const current = await cashTerms(ctx, vehicle, request.cash, decision);
  if (!decision.required || !requestMatchesTerms(request, decision) || !sameCashTerms(request.cash, current)) refuse();
}

type Line = { vehicle: Vehicle; price: number };

async function verifyLine(
  ctx: Ctx, line: Line, customerId: Id<"customers">, currency: string, request: Request | undefined,
  scope: { quoteId?: Id<"quotes">; draftId?: Id<"sales">; actorId?: Id<"users"> },
) {
  const vehicle = line.vehicle;
  assertVehicleNotDeleted(vehicle);
  const decision = profitDecision(vehicle, line.price, currency);
  if (!decision.required && !request) return;
  const cash = request?.cash;
  if (!request || !cash || cash.saleId || !priceApproved(request) || request.orgId !== vehicle.orgId ||
    request.vehicleId !== vehicle._id || cash.customerId !== customerId || cash.quoteId !== scope.quoteId ||
    cash.draftId !== scope.draftId || cash.revision !== (vehicle.priceRevision ?? 0) ||
    (!scope.quoteId && request.salespersonId !== scope.actorId) ||
    !requestMatchesTerms(request, decision)) refuse();
  if (cash.draftId) await checkCashDecision(ctx, request, vehicle);
  return { requestId: request._id, cash };
}

export async function prepareCashQuote(ctx: Ctx, args: {
  orgId: Id<"organizations">; customerId: Id<"customers">; actorId: Id<"users">; currency: string;
  lines: Line[]; requests?: GrantId[];
}) {
  await currentBuyer(ctx, args.orgId, args.customerId);
  const grants = new Map<Vehicle["_id"], Request>();
  if ((args.requests?.length ?? 0) > args.lines.length) refuse();
  for (const id of args.requests ?? []) {
    const request = await requireOwnedRow(ctx, args.orgId, "profitApprovalRequests", id);
    if (grants.has(request.vehicleId)) refuse();
    grants.set(request.vehicleId, request);
  }
  const verified = [];
  for (const line of args.lines) {
    if (line.vehicle.orgId !== args.orgId) refuse();
    const grant = await verifyLine(ctx, line, args.customerId, args.currency, grants.get(line.vehicle._id), args);
    if (grant) verified.push(grant);
    grants.delete(line.vehicle._id);
  }
  if (grants.size) refuse();
  return verified;
}

export async function checkCashLine(ctx: Ctx, args: {
  vehicle: Vehicle; price: number; currency: string; customerId: Id<"customers">; actorId: Id<"users">;
  quoteId?: Id<"quotes">; draftId?: Id<"sales">; requestId?: GrantId; application?: Application | null;
}) {
  let request: Request | undefined;
  if (args.quoteId) {
    if (args.requestId) refuse();
    const rows = await ctx.db.query("profitApprovalRequests")
      .withIndex("by_cash_quote", q => q.eq("orgId", args.vehicle.orgId)
        .eq("cash.quoteId", args.quoteId).eq("vehicleId", args.vehicle._id))
      .take(2);
    if (rows.length > 1) refuse();
    request = rows[0];
  } else if (args.requestId) {
    request = await requireOwnedRow(ctx, args.vehicle.orgId, "profitApprovalRequests", args.requestId);
  }
  const app = args.application;
  if (app && (app.vehicleHandoverAt !== undefined || app.handoverStatus === "HANDED_OVER" || app.cashPriceProof)) {
    return frozenGrant(app, args.vehicle, args.price, args.currency, args.customerId, args.quoteId, request);
  }
  await currentBuyer(ctx, args.vehicle.orgId, args.customerId);
  return await verifyLine(ctx, args, args.customerId, args.currency, request, args);
}


type Application = Doc<"financeApplications">;
type Proof = NonNullable<Application["cashPriceProof"]>;

// Both standard and deferred writers pass through the same cash closeout triggers.
// A failed check throws out of the mutation, so intake and handover remain atomic.
export async function trackCashHandover(ctx: MutationCtx, change: Change<DataModel, "financeApplications">) {
  if (!cashPriceEnabled() || !change.newDoc) return;
  const { oldDoc, newDoc } = change;
  if (!oldDoc) {
    const quote = await requireOwnedRow(ctx, newDoc.orgId, "quotes", newDoc.quoteId);
    await checkCashQuote(ctx, quote);
  }
  if (newDoc.vehicleHandoverAt === undefined || oldDoc?.vehicleHandoverAt !== undefined) return;
  const cashPriceProof = await freezeCashPrice(ctx, newDoc);
  if (cashPriceProof) await ctx.db.patch(newDoc._id, { cashPriceProof });
}

export async function freezeCashPrice(ctx: Ctx, app: Application): Promise<Proof | undefined> {
  if (!cashPriceEnabled()) return;
  const { orgId, quoteId, customerId } = app;
  const quote = await requireOwnedRow(ctx, orgId, "quotes", quoteId);
  if (quote.mode !== "CASH") return;
  const currency = await getOrgCurrency(ctx, orgId);
  if (quote.customerId !== customerId || quote.vehicleId !== app.vehicleId ||
    (app.economicsCurrency && app.economicsCurrency !== currency)) refuse();
  const lines = quote.vehicleItems ?? [{ vehicleId: quote.vehicleId, unitPrice: quote.vehiclePrice }];
  const actual = app.vehicleItems ?? [{ vehicleId: app.vehicleId, unitPrice: quote.vehiclePrice }];
  if (!lines.length || actual.length !== lines.length || new Set(actual.map(l => l.vehicleId)).size !== lines.length) refuse();
  const proof: Proof = { currency, quoteId, customerId, lines: [] };
  for (const line of lines) {
    if (!actual.some(l => l.vehicleId === line.vehicleId && l.unitPrice === line.unitPrice) ||
      proof.lines.some(l => l.vehicleId === line.vehicleId)) refuse();
    const vehicle = await requireOwnedRow(ctx, orgId, "vehicles", line.vehicleId);
    assertQuotableVehicle(vehicle);
    const grant = await checkCashLine(ctx, { vehicle, price: line.unitPrice, currency, customerId, quoteId, actorId: quote.createdBy });
    proof.lines.push({
      vehicleId: line.vehicleId, priceMinor: toMinorUnits(line.unitPrice, currency),
      revision: vehicle.priceRevision ?? 0, requestId: grant?.requestId,
    });
  }
  return proof;
}

function frozenGrant(
  app: Application, vehicle: Vehicle, price: number, currency: string, customerId: Id<"customers">,
  quoteId: Id<"quotes"> | undefined, request: Request | undefined,
) {
  const proof = app.cashPriceProof;
  if (!proof || !quoteId || app.orgId !== vehicle.orgId || app.quoteId !== quoteId || proof.quoteId !== quoteId ||
    app.customerId !== customerId || proof.customerId !== customerId || proof.currency !== currency) refuse();
  const lines = proof.lines.filter(l => l.vehicleId === vehicle._id);
  const line = lines[0];
  assertMajorAmountRepresentable(price, currency, "Sale price");
  if (lines.length !== 1 || !line || line.priceMinor !== toMinorUnits(price, currency) || line.requestId !== request?._id) refuse();
  if (!request) return;
  const cash = request.cash;
  if (!cash || cash.saleId || cash.draftId || cash.quoteId !== quoteId || cash.customerId !== customerId ||
    cash.revision !== line.revision || request.orgId !== app.orgId || request.vehicleId !== vehicle._id ||
    request.currency !== currency || request.salePriceMinor !== line.priceMinor || !priceApproved(request)) refuse();
  return { requestId: request._id, cash };
}

export async function checkCashQuote(ctx: Ctx, quote: Doc<"quotes">) {
  if (quote.mode !== "CASH" || !cashPriceEnabled()) return;
  const { orgId, customerId } = quote;
  const currency = await getOrgCurrency(ctx, orgId);
  const lines = quote.vehicleItems ?? [{ vehicleId: quote.vehicleId, unitPrice: quote.vehiclePrice }];
  if (!lines.length) refuse();
  for (const line of lines) {
    const vehicle = await requireOwnedRow(ctx, orgId, "vehicles", line.vehicleId);
    assertQuotableVehicle(vehicle);
    await checkCashLine(ctx, {
      quoteId: quote._id, vehicle, price: line.unitPrice, customerId, actorId: quote.createdBy, currency,
    });
  }
}

export async function verifyCompletionPrice(
  ctx: MutationCtx,
  args: {
    orgId: Id<"organizations">; customerId: Id<"customers">; actorId: Id<"users">;
    financingType?: "CASH" | "FINANCED" | "LEASE"; salePrice: number; quoteId?: Id<"quotes">;
    cashPriceRequestId?: GrantId; cashDraftId?: Id<"sales">;
  },
  vehicle: Vehicle, quote: Doc<"quotes"> | null, financeApplication: Application | null, currency: string,
) {
  // Judge each actual line after commitment checks. Uncommitted drafts can still be saved.
  if (saleRequiresMinimumProfit({ financingType: args.financingType, quote })) {
    if (args.cashPriceRequestId) throw new ConvexError("Use a financing approval for this sale.");
    await assertProfitApproved(ctx, { orgId: args.orgId, vehicle, salePrice: args.salePrice, currency, subject: "sale" });
  } else if (cashPriceEnabled()) {
    return await checkCashLine(ctx, {
      vehicle, price: args.salePrice, currency, customerId: args.customerId, actorId: args.actorId,
      application: financeApplication, quoteId: args.quoteId, draftId: args.cashDraftId, requestId: args.cashPriceRequestId,
    });
  } else if (args.cashPriceRequestId) throw new ConvexError("Cash price approval is not available.");
}
