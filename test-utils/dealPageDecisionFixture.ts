/**
 * SCRUM-1206: the deals and people the `dealPage.decision` suite judges. `modules` is the calling suite's own
 * `import.meta.glob("./**\/*.ts")`.
 */
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { economicsStamp } from "../convex/domains/deal";
import { seedCashApplicationDeal } from "./cashApplicationDealFixture";
import type { convexTestWithComponents } from "./convexTest";
import {
  finalizeAsOwner, G, insertReceiptBank, newApplication, readyDeal, seedFinancedDealership,
} from "./financedDealFixture";
import { recordFirstPaymentForHandover } from "./firstPaymentEvidenceFixture";
import { legacyFinancingMinor } from "./legacyFinancing";

export const PERMS = [
  "create:sales", "view:sales", "edit:sales", "view:vehicles", "create:vehicles", "edit:vehicles",
  "view:customers", "create:customers", "approve:requests", "view:finance_applications",
  "create:finance_application", "review:finance_application", "approve:finance_application",
  "manage:supplier_settlement", "cancel:closed_deal", "confirm:finance_disbursement", "verify:finance_documents",
  "register:vehicle_handover", "register:expected_payment", "manage:finance", "view:finance", "view:commissions",
  "manage:commissions", "view:reports", "manage:settings", "view:cost_price",
];
/** The approval-excess fixture of SCRUM-613: F + P exceeds A by 240,000. */
const A = 12_500_000;
const F = 11_000_000;
const P = 1_740_000;
/** Held by the dealership: below the excess, the rest of P confirmed as paid to the finance company. */
const HELD = 100_000;

type T = ReturnType<typeof convexTestWithComponents>;
export type Actor = ReturnType<T["withIdentity"]>;
/** `user` rows carry no org, so each deal names its own org and application and who may approve it. */
export interface Deal {
  t: T;
  orgId: Id<"organizations">;
  applicationId: Id<"financeApplications">;
  owner: Actor;
}

let actorCounter = 0;
export async function addActor(t: T, orgId: Id<"organizations">, permissions: string[]) {
  const name = `actor${++actorCounter}`;
  const userId = await t.run((ctx) => ctx.db.insert("users", { clerkId: name, email: `${name}@example.com`, name }));
  const roleId = await t.run((ctx) => ctx.db.insert("roles", { orgId, name: name.toUpperCase(), permissions }));
  await t.run((ctx) => ctx.db.insert("memberships", { orgId, userId, roleId }));
  return { userId, as: t.withIdentity({ subject: name, clerkId: name }) };
}

export const patch = (d: Deal, fields: Record<string, unknown>) =>
  d.t.run((ctx) => ctx.db.patch(d.applicationId, fields));
export const appOf = async (d: Deal) => (await d.t.run((ctx) => ctx.db.get(d.applicationId)))!;

export const addDepositRequest = (d: Deal) =>
  d.t.run(async (ctx) => {
    const app = (await ctx.db.get(d.applicationId))!;
    await ctx.db.insert("depositRequests", {
      orgId: d.orgId, quoteId: app.quoteId, customerId: app.customerId, vehicleId: app.vehicleId, amount: 1,
      amountMinor: 1_000, currency: "JOD", status: "PENDING", requestedBy: app.salespersonId,
      requestedAt: Date.now(), idempotencyKey: "s1206q-request",
    });
  });

type CarsOf = Pick<Deal, "t" | "orgId" | "applicationId">;

/** The deal's quote made to cover a second car of the same organisation. */
export const addQuoteVehicle = (d: CarsOf) =>
  d.t.run(async (ctx) => {
    const app = (await ctx.db.get(d.applicationId))!;
    const { _id, _creationTime, ...first } = (await ctx.db.get(app.vehicleId))!;
    const second = await ctx.db.insert("vehicles", { ...first, vin: `${first.vin}-2` });
    await ctx.db.patch(app.quoteId, {
      vehicleItems: [{ vehicleId: app.vehicleId, unitPrice: 1 }, { vehicleId: second, unitPrice: 1 }],
    });
    return second;
  });

/** Leaves the car with exactly `count` OPEN commitment roots. Two or more is corrupt: nobody can say who holds it. */
export const setOpenRoots = (d: CarsOf, vehicle: "first" | "second", count: number) =>
  d.t.run(async (ctx) => {
    const app = (await ctx.db.get(d.applicationId))!;
    const items = (await ctx.db.get(app.quoteId))!.vehicleItems;
    const vehicleId = vehicle === "first" ? app.vehicleId : items![1].vehicleId;
    for (const root of await ctx.db.query("commitmentRoots").collect()) {
      if (root.vehicleId === vehicleId) await ctx.db.delete(root._id);
    }
    for (let i = 0; i < count; i += 1) {
      await ctx.db.insert("commitmentRoots", {
        orgId: d.orgId, vehicleId, customerId: app.customerId, status: "OPEN", headQuoteId: app.quoteId,
        openedAt: Date.now(), openedBy: app.salespersonId,
      });
    }
  });

export const decide = (d: Deal, as: Actor = d.owner) =>
  as.query(api.dealPage.decision, { orgId: d.orgId, applicationId: d.applicationId, asOfDay: "2026-12-22" });

/** The error data the command refuses with for this person, or `"ACCEPTED"`. */
export async function commandOutcome(d: Deal, as: Actor): Promise<unknown> {
  try {
    await as.mutation(api.applications.registerVehicleHandover, {
      orgId: d.orgId, applicationId: d.applicationId, economicsStamp: economicsStamp(await appOf(d)),
    });
  } catch (error) {
    return (error as { data?: unknown }).data;
  }
  return "ACCEPTED";
}

export function dealBuilders(modules: Record<string, () => Promise<unknown>>) {
  const seed = (tag: string, sourced = false) =>
    seedFinancedDealership(tag, { modules, ownerPerms: PERMS, label: "S1206Q", vinPrefix: "VIN1206Q", actors: {}, sourced });
  const dealOf = (s: Awaited<ReturnType<typeof seed>>, applicationId: Id<"financeApplications">): Deal => ({
    t: s.t as unknown as T, orgId: s.orgId, applicationId, owner: s.owner.as as unknown as Actor,
  });

  async function approvedDeal(tag: string, o: { firstPaymentMinor?: number; directToSupplier?: boolean } = {}) {
    const s = await seed(tag, o.directToSupplier);
    const { applicationId } = await newApplication(s, { firstPaymentMinor: o.firstPaymentMinor });
    const ids = { orgId: s.orgId, applicationId };
    await s.owner.as.mutation(api.applications.updateStatus, { ...ids, status: "UNDER_REVIEW" });
    await s.approver.as.mutation(api.applications.updateStatus, { ...ids, status: "APPROVED" });
    if (o.directToSupplier) {
      await s.owner.as.mutation(api.applications.setSupplierSettlementRoute, { ...ids, route: "DIRECT_TO_SUPPLIER" });
    }
    await s.owner.as.mutation(api.financingEconomics.recordSubmittedQuotation, {
      ...ids, submittedQuotationMinor: G, source: "MANUAL_ENTRY",
    });
    await s.approver.as.mutation(api.financingEconomics.approveDealerPurchaseAmount, {
      ...ids, approvedAmountMinor: G, approvedFinancingAmountMinor: legacyFinancingMinor(G, 100), basis: "MANUAL",
      notes: "Approved at the quotation.",
    });
    return dealOf(s, applicationId);
  }

  /** An approval above the approved value by more than the deposit held, which the close cannot post. */
  async function unpostableExcessDeal(tag: string) {
    const s = await seed(tag);
    const quoteId = await s.owner.as.mutation(api.quotes.saveQuote, {
      orgId: s.orgId, customerId: s.customerId, vehicleId: s.vehicleId, mode: "CONFIGURED_FINANCE_COMPANY",
      companyId: s.companyId, customerEligibilityStatusIds: [s.customerStatusId],
      vehiclePrice: A / 1000, downPayment: P / 1000, totalFinancedAmount: (A - P) / 1000, termMonths: 48,
    });
    await s.owner.as.mutation(api.deposits.create, {
      orgId: s.orgId, quoteId, amount: HELD / 1000, method: "CASH", idempotencyKey: `s1206q-deposit-${tag}`,
    });
    const applicationId = await s.owner.as.mutation(api.applications.createFromQuote, { orgId: s.orgId, quoteId });
    const ids = { orgId: s.orgId, applicationId };
    await s.owner.as.mutation(api.financingEconomics.recordSubmittedQuotation, {
      ...ids, submittedQuotationMinor: A, source: "MANUAL_ENTRY",
    });
    await s.approver.as.mutation(api.financingEconomics.approveDealerPurchaseAmount, {
      ...ids, approvedAmountMinor: A, approvedFinancingAmountMinor: F, basis: "MANUAL",
      notes: "Above the approved value.",
    });
    await s.owner.as.mutation(api.applications.updateStatus, { ...ids, status: "UNDER_REVIEW" });
    await s.approver.as.mutation(api.applications.updateStatus, { ...ids, status: "APPROVED" });
    await recordFirstPaymentForHandover({ verifier: s.approver.as, api, ...ids });
    return dealOf(s, applicationId);
  }

  async function cashDeal(tag: string, depositJod?: number): Promise<Deal> {
    const s = await seedCashApplicationDeal(tag, modules, { depositJod });
    return { t: s.t, orgId: s.orgId, applicationId: s.applicationId, owner: s.owner.as };
  }

  /** A cash deal made through the real commands, stopped before approval. `approve` finishes it. */
  async function cashDealBeforeApproval(tag: string, status: "PENDING_DOCS" | "UNDER_REVIEW") {
    const s = await seedCashApplicationDeal(tag, modules, { depositJod: 0 });
    const vehicleId = await s.t.run(async (ctx) => {
      const { _id, _creationTime, ...row } = (await ctx.db.get(s.vehicleId))!;
      return await ctx.db.insert("vehicles", { ...row, vin: `VIN1206${tag}`, status: "AVAILABLE" });
    });
    const quoteId = await s.owner.as.mutation(api.quotes.saveQuote, {
      orgId: s.orgId, customerId: s.customerId, vehicleId, mode: "CASH", vehiclePrice: 20_000, downPayment: 0,
      termMonths: 0,
    });
    const applicationId = await s.owner.as.mutation(api.applications.createFromQuote, { orgId: s.orgId, quoteId });
    const ids = { orgId: s.orgId, applicationId };
    const review = () => s.owner.as.mutation(api.applications.updateStatus, { ...ids, status: "UNDER_REVIEW" });
    if (status === "UNDER_REVIEW") await review();
    const approve = async () => {
      if (status === "PENDING_DOCS") await review();
      const approver = await addActor(s.t, s.orgId, PERMS);
      await approver.as.mutation(api.applications.updateStatus, { ...ids, status: "APPROVED" });
    };
    const deal: Deal = { t: s.t, orgId: s.orgId, applicationId, owner: s.owner.as };
    return { deal, approve };
  }

  async function handedOverDeal(tag: string) {
    const s = await seed(tag);
    const { applicationId } = await readyDeal(s);
    return { s, deal: dealOf(s, applicationId) };
  }
  async function closedDeal(tag: string) {
    const { s, deal } = await handedOverDeal(tag);
    await finalizeAsOwner(s, deal.applicationId);
    return { s, deal };
  }
  async function disbursedDeal(tag: string) {
    const { s, deal } = await closedDeal(tag);
    await s.owner.as.mutation(api.applications.confirmDisbursement, {
      orgId: s.orgId, applicationId: deal.applicationId, disbursedAmountMinor: G,
      idempotencyKey: `s1206q-disburse-${tag}`, bankAccountId: await insertReceiptBank(s),
    });
    return { s, deal };
  }

  return {
    seed, dealOf, approvedDeal, unpostableExcessDeal, cashDeal, cashDealBeforeApproval, handedOverDeal, closedDeal,
    disbursedDeal,
  };
}
