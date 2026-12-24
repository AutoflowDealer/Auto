/**
 * The approval-excess deal (SCRUM-613, SCRUM-1229): the finance company's approved financing F plus the
 * customer's first payment P is above the approved value A, so E = F + P - A is left with the dealership.
 * Shared by the excess suites so each states the same deal. The calling suite must mock `./rateLimit`.
 */
import { expect } from "vitest";
import { api } from "../convex/_generated/api";
import { type Id } from "../convex/_generated/dataModel";
import { insertReceiptBank, seedFinancedDealership } from "./financedDealFixture";
import { seedBank } from "./bankFixture";
import { registerHandover } from "./convexTest";

export const PERMS = [
  "create:sales", "view:sales", "edit:sales",
  "view:vehicles", "create:vehicles", "edit:vehicles",
  "view:customers", "create:customers",
  "approve:requests",
  "view:finance_applications", "create:finance_application",
  "review:finance_application", "approve:finance_application",
  "manage:supplier_settlement", "cancel:closed_deal", "confirm:finance_disbursement",
  "verify:finance_documents", "register:vehicle_handover",
  "register:expected_payment",
  "manage:finance", "view:finance",
  "view:commissions", "manage:commissions",
  "view:reports", "manage:settings", "view:cost_price",
];

export const A = 12_500_000;
export const F = 11_000_000;
export const P = 1_740_000;
export const E = 240_000;
export const COST = 9_000_000;
export const DAY = 24 * 60 * 60 * 1000;

export type Route = "THROUGH_DEALERSHIP" | "DIRECT_TO_SUPPLIER";

export interface DealOptions {
  modules: Parameters<typeof seedFinancedDealership>[1]["modules"];
  /** A, the approved value. The quotation is at the same figure unless `quotationMinor` says otherwise. */
  approvedMinor?: number;
  quotationMinor?: number;
  firstPaymentMinor?: number;
  heldMinor?: number;
  directMinor?: number;
  financingMinor?: number;
  sourced?: boolean;
  /** A consigned car's settlement route; a consigned deal cannot close without one. */
  route?: Route;
  shrinkHeldToMinor?: number;
  /** "none" stops after approval; "legacy" hands over past the SCRUM-1202 gate, as before the rule. */
  handover?: "none" | "legacy";
  actors?: Record<string, string[]>;
  /** Runs on the approved deal before the handover: record a gap split, or read the books as they stand. */
  beforeHandover?: (deal: ApprovedDeal) => Promise<void>;
}

export interface ApprovedDeal {
  s: Awaited<ReturnType<typeof seedFinancedDealership>>;
  applicationId: Id<"financeApplications">;
  quoteId: Id<"quotes">;
  depositId: Id<"deposits">;
}

export async function excessDeal(tag: string, o: DealOptions) {
  const firstPaymentMinor = o.firstPaymentMinor ?? P;
  const approvedMinor = o.approvedMinor ?? A;
  const quotationMinor = o.quotationMinor ?? approvedMinor;
  const s = await seedFinancedDealership(tag, {
    modules: o.modules, ownerPerms: PERMS, label: "S613L", vinPrefix: "VIN613L",
    actors: o.actors ?? {}, sourced: o.sourced ?? false, commissionMode: "AUTO_MEMBER",
  });
  const quoteId = await s.owner.as.mutation(api.quotes.saveQuote, {
    orgId: s.orgId, customerId: s.customerId, vehicleId: s.vehicleId, mode: "CONFIGURED_FINANCE_COMPANY",
    companyId: s.companyId, customerEligibilityStatusIds: [s.customerStatusId],
    vehiclePrice: quotationMinor / 1000, downPayment: firstPaymentMinor / 1000,
    totalFinancedAmount: (quotationMinor - firstPaymentMinor) / 1000, termMonths: 48,
  });
  const depositId = await s.owner.as.mutation(api.deposits.create, {
    orgId: s.orgId, quoteId, amount: (o.heldMinor ?? firstPaymentMinor) / 1000, method: "CASH",
    idempotencyKey: `s613-deposit-${tag}`,
  });
  const applicationId = await s.owner.as.mutation(api.applications.createFromQuote, { orgId: s.orgId, quoteId });
  await s.owner.as.mutation(api.financingEconomics.recordSubmittedQuotation, {
    orgId: s.orgId, applicationId, submittedQuotationMinor: quotationMinor, source: "MANUAL_ENTRY",
  });
  await s.approver.as.mutation(api.financingEconomics.approveDealerPurchaseAmount, {
    orgId: s.orgId, applicationId, approvedAmountMinor: approvedMinor,
    approvedFinancingAmountMinor: o.financingMinor ?? F, basis: "MANUAL",
    notes: "Approved with more financing than the purchase needs.",
  });
  await s.owner.as.mutation(api.applications.updateStatus, { orgId: s.orgId, applicationId, status: "UNDER_REVIEW" });
  await s.approver.as.mutation(api.applications.updateStatus, { orgId: s.orgId, applicationId, status: "APPROVED" });
  if (o.route) {
    await s.owner.as.mutation(api.applications.setSupplierSettlementRoute, { orgId: s.orgId, applicationId, route: o.route });
  }
  if (o.directMinor !== undefined && o.directMinor > 0) {
    await s.approver.as.mutation(api.customerFinanceCompanyPayments.confirmFirstPayment, {
      orgId: s.orgId, applicationId, amountMinor: o.directMinor, paidAt: Date.now(),
      reference: "Direct lender receipt", kind: "RECEIPT", idempotencyKey: `s613-direct-${tag}`,
    });
  }
  const deal = { s, applicationId, quoteId, depositId };
  await o.beforeHandover?.(deal);
  if (o.handover === "none") return deal;

  if (o.handover === "legacy") {
    // SCRUM-1202 refuses to hand over a deal whose approved figures cannot post. These deals are the ones
    // handed over before that rule, so the excess is hidden for the handover alone and the later doors
    // meet the same row they would have met.
    const excess = await s.t.run(async (ctx) => (await ctx.db.get(applicationId))?.approvalExcessMinor);
    await s.t.run((ctx) => ctx.db.patch(applicationId, { approvalExcessMinor: 0 }));
    await registerHandover(s.owner.as, api, s.orgId, applicationId);
    await s.t.run((ctx) => ctx.db.patch(applicationId, { approvalExcessMinor: excess }));
  } else {
    await registerHandover(s.owner.as, api, s.orgId, applicationId);
  }
  if (o.shrinkHeldToMinor !== undefined) {
    await s.t.run(async (ctx) => {
      await ctx.db.patch(depositId, { amount: o.shrinkHeldToMinor! / 1000, amountMinor: o.shrinkHeldToMinor! });
      await ctx.db.patch(applicationId, { firstPaymentEvidenceChecked: undefined });
    });
  }
  await readyToFinalize(s, applicationId, tag);
  return deal;
}

export type Seeded = Awaited<ReturnType<typeof excessDeal>>["s"];

/** What a handed-over deal still needs before it can be finalized: the expected payment and the fee check. */
export async function readyToFinalize(s: Seeded, applicationId: Id<"financeApplications">, tag: string) {
  await s.owner.as.mutation(api.applications.registerExpectedPayment, {
    orgId: s.orgId, applicationId, method: "BANK_TRANSFER", expectedDate: Date.now(),
  });
  const feeId = await s.owner.as.mutation(api.financeDealCosts.recordDealFee, {
    expectedCurrency: "JOD", idempotencyKey: `s613-fee-${tag}`, orgId: s.orgId, applicationId,
    feeType: "OTHER_CLOSING_EXPENSE", paidBy: "DEALER", paidTo: "OTHER", accountingTreatment: "SELLING_EXPENSE",
    deductedFromSettlement: false, actualAmountMinor: 0, description: "No closing costs.",
  });
  await s.owner.as.mutation(api.financeDealCosts.reconcileDealFee, {
    orgId: s.orgId, feeId, notes: "Matched.", expectedActualAmountMinor: 0, expectedActualEvidenceRevision: 0,
  });
}

export async function appOf(s: Seeded, applicationId: Id<"financeApplications">) {
  return await s.t.run((ctx) => ctx.db.get(applicationId));
}

export async function journalRows(s: Seeded) {
  return (await labelledRows(s)).map(({ label: _label, ...line }) => line);
}

/** The same rows with each line's own description. */
export async function labelledRows(s: Seeded) {
  return await s.t.run(async (ctx) => {
    const entries = await ctx.db.query("journalEntries").withIndex("by_org", (q) => q.eq("orgId", s.orgId)).collect();
    const lines = await ctx.db.query("journalLines").withIndex("by_org", (q) => q.eq("orgId", s.orgId)).collect();
    return Promise.all(
      lines.map(async (line) => ({
        account: (await ctx.db.get(line.accountId))!.code,
        currency: line.currency,
        debit: line.debitMinor ?? 0,
        credit: line.creditMinor ?? 0,
        entryStatus: entries.find((e) => e._id === line.journalEntryId)!.status,
        label: line.description,
      })),
    );
  });
}

export const row = (account: string, debit: number, credit: number) =>
  ({ account, currency: "JOD", debit, credit, entryStatus: "POSTED" as const });

/** The journal holds exactly these lines, and balances. */
export async function expectLiteralRows(s: Seeded, expected: ReturnType<typeof row>[]) {
  const rows = await journalRows(s);
  const sortKey = (r: (typeof rows)[number]) => `${r.account}:${r.debit}:${r.credit}`;
  expect([...rows].sort((a, b) => sortKey(a).localeCompare(sortKey(b)))).toEqual(
    [...expected].sort((a, b) => sortKey(a).localeCompare(sortKey(b))),
  );
  expect(rows.reduce((t, r) => t + r.debit, 0)).toBe(rows.reduce((t, r) => t + r.credit, 0));
}

/** Debit less credit by account code, zero balances left out. */
export async function balances(s: Seeded): Promise<Record<string, number>> {
  const net: Record<string, number> = {};
  for (const line of await journalRows(s)) net[line.account] = (net[line.account] ?? 0) + line.debit - line.credit;
  return Object.fromEntries(Object.entries(net).filter(([, value]) => value !== 0));
}

export async function writes(s: Seeded) {
  return await s.t.run(async (ctx) => ({
    forwards: (await ctx.db.query("financeCompanyForwards").collect()).length,
    events: (await ctx.db.query("accountingEvents").collect()).length,
    entries: (await ctx.db.query("journalEntries").collect()).length,
    sales: (await ctx.db.query("sales").collect()).length,
  }));
}

export async function forwardArgs(
  s: Seeded,
  applicationId: Id<"financeApplications">,
  expectedAmountMinor: number,
  key = "fwd",
) {
  return {
    orgId: s.orgId, applicationId, method: "BANK_TRANSFER" as const,
    bankAccountId: await seedBank(s.t, s.orgId), paidAt: Date.now(),
    expectedAmountMinor, reference: "S613-FORWARD", idempotencyKey: `s613-${key}-${applicationId}`,
  };
}

/** The four places a deal's money is read back from. */
export async function readAll(s: Seeded, applicationId: Id<"financeApplications">) {
  const range = { startDate: Date.now() - 30 * DAY, endDate: Date.now() + DAY };
  const report = await s.owner.as.query(api.reports.getSalesAndProfitReport, { orgId: s.orgId, ...range });
  const pnl = await s.owner.as.query(api.reports.getProfitAndLoss, { orgId: s.orgId, ...range });
  const dashboard = await s.owner.as.query(api.dashboard.stats, { orgId: s.orgId, timeRange: "ALL_TIME" });
  const overview = await s.owner.as.query(api.dealOverview.financedDealOverview, { orgId: s.orgId, applicationId });
  const income = await s.owner.as.query(api.accountingReports.incomeStatement, {
    orgId: s.orgId, fromDate: Date.UTC(s.fiscalYear, 0, 1), toDate: Date.UTC(s.fiscalYear, 11, 31, 23, 59, 59, 999),
  });
  const app = await appOf(s, applicationId);
  const sale = await s.t.run((ctx) => ctx.db.get(app!.finalizedSaleId!));
  return { report, pnl, dashboard, overview, income, app, sale };
}

export async function confirmDisbursement(s: Seeded, applicationId: Id<"financeApplications">, amountMinor: number) {
  await s.owner.as.mutation(api.applications.confirmDisbursement, {
    orgId: s.orgId, applicationId, disbursedAmountMinor: amountMinor, idempotencyKey: "s613-disbursed",
    bankAccountId: await insertReceiptBank(s),
  });
}
