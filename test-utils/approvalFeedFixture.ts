/**
 * SCRUM-1207: the dealership and the rows the approvals feed suites share. `modules` is the calling suite's own
 * `import.meta.glob("./**\/*.*s")`, because a glob resolves relative to the file that writes it.
 *
 * Schema validation is off so a row can point at a parent that no suite reads (a receipt movement needs three money
 * tables behind it). Field names are still the schema's: every row is typed as its table's document.
 */
import type { WithoutSystemFields } from "convex/server";
import { convexTestWithComponents } from "./convexTest";
import type { Doc, Id, TableNames } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { ALL_PERMISSIONS, PERMISSIONS as P, type Permission } from "../convex/utils/permissions";

const LOOSE = Object.assign(Object.create(Object.getPrototypeOf(schema)), schema, { schemaValidation: false }) as typeof schema;
export const nowhere = <T extends TableNames>(table: T) => `10000;${table}` as Id<T>;

export type Row<T extends TableNames> = WithoutSystemFields<Doc<T>>;

export const testBackend = (modules: Record<string, () => Promise<unknown>>) =>
  convexTestWithComponents(LOOSE, modules as never);

export async function seedDealership(tag: string, t: ReturnType<typeof testBackend>) {
  const put = <T extends TableNames>(table: T, row: Row<T>) => t.run((ctx) => ctx.db.insert(table, row as never)) as Promise<Id<T>>;
  const orgId = await put("organizations", { name: `Org ${tag}`, createdAt: 1 });
  await put("subscriptions", { orgId, plan: "professional", status: "active", createdAt: 1, updatedAt: 1 });
  await put("orgSettings", { orgId, currency: "JOD", currencySymbol: "JD" } as Row<"orgSettings">);
  const actor = async (name: string, permissions: Permission[], extra: Partial<Row<"roles">> = {}, member: Partial<Row<"memberships">> = {}) => {
    const userId = await put("users", { clerkId: `${tag}_${name}`, email: `${tag}.${name}@example.com`, name });
    const roleId = await put("roles", { orgId, name, permissions, ...extra });
    await put("memberships", { orgId, userId, roleId, ...member });
    return { userId, as: t.withIdentity({ subject: `${tag}_${name}`, clerkId: `${tag}_${name}` }) };
  };
  const owner = await actor("OWNER", ALL_PERMISSIONS, { isSystemOwnerRole: true });
  const asker = await actor("Asker", [P.VIEW_SALES]);
  const vehicleId = await put("vehicles", { orgId, vin: `VIN${tag}`, make: "Kia", model: "Cerato", year: 2019, status: "AVAILABLE", sellingPrice: 10_400 } as Row<"vehicles">);
  const customerId = await put("customers", { orgId, firstName: "Cust", lastName: "D" } as Row<"customers">);
  return { t, put, actor, orgId, owner, asker, vehicleId, customerId };
}
export type World = Awaited<ReturnType<typeof seedDealership>>;
export type Actor = World["owner"];
export type Kind =
  | "PROFIT" | "DEPOSIT" | "VEHICLE_EDIT" | "VEHICLE_STATUS" | "REFUND" | "COLLECTION"
  | "CASH_BALANCE" | "NO_COSTS" | "CASH_DRAWER" | "MANUAL_JOURNAL" | "PAYROLL";

/** One waiting row of each kind. `at` is the time it was asked. */
export type Opts = { by?: Id<"users">; at?: number };
const ADD: Record<Kind, (w: World, o: Required<Opts>) => Promise<unknown>> = {
  PROFIT: (w, o) => w.put("profitApprovalRequests", {
    orgId: w.orgId, vehicleId: w.vehicleId, salespersonId: o.by, requestedProfit: 200, minimumProfit: 500,
    salePriceMinor: 9_900_000, listPriceMinor: 10_400_000, currency: "JOD", createdAt: o.at, status: "PENDING",
  } as Row<"profitApprovalRequests">),
  DEPOSIT: (w, o) => w.put("depositRequests", {
    orgId: w.orgId, quoteId: nowhere("quotes"), customerId: w.customerId, vehicleId: w.vehicleId, amount: 300,
    amountMinor: 300_000, currency: "JOD", note: "transfer", requestedBy: o.by, requestedAt: o.at, idempotencyKey: `d${o.at}`,
    status: "PENDING",
  }),
  VEHICLE_EDIT: (w, o) => w.put("vehicleEdits", {
    orgId: w.orgId, vehicleId: w.vehicleId, requestedBy: o.by, type: "UPDATE",
    payload: { mileage: 148_000, sellingPrice: 10_000, purchasePrice: 9_000, notes: "typed wrong" }, createdAt: o.at,
    status: "PENDING",
  }),
  VEHICLE_STATUS: (w, o) => w.put("vehicleStatusRequests", {
    orgId: w.orgId, vehicleId: w.vehicleId, requestedBy: o.by, requestedStatus: "ARCHIVED", notes: "old", createdAt: o.at,
    status: "PENDING",
  }),
  REFUND: (w, o) => w.put("retainedCreditRefundRequests", {
    orgId: w.orgId, receiptMovementId: nowhere("receiptMovements"), positionId: nowhere("receiptRetainedPositions"),
    customerId: w.customerId, currency: "JOD", amountMinor: 200_000, method: "CASH", reason: "paid too much",
    requestedBy: o.by, createdAt: o.at, updatedAt: o.at, status: "PENDING",
  }),
  COLLECTION: async (w, o) => w.put("collectionApprovalRequests", {
    orgId: w.orgId, receivableId: await w.put("receivables", { orgId: w.orgId } as Row<"receivables">),
    customerId: w.customerId, requestedBy: o.by, requestType: "RESCHEDULE",
    requestedDueDate: 5_000, reason: "salary day", createdAt: o.at, updatedAt: o.at, status: "PENDING",
  }),
  CASH_BALANCE: async (w, o) => w.put("cashSaleBalanceApprovals", {
    // A real application of this dealership. CANCELLED keeps it out of the "no costs" kind.
    orgId: w.orgId, subjectKind: "APPLICATION",
    applicationId: await w.put("financeApplications", { orgId: w.orgId, salespersonId: o.by, status: "CANCELLED" } as Row<"financeApplications">),
    quoteId: nowhere("quotes"),
    customerId: w.customerId, vehicleId: w.vehicleId, currency: "JOD", invoiceMinor: 8_000_000, quoteDepositMinor: 0,
    openingDepositMinor: 0, appliedMinor: 1_000_000, balanceMinor: 7_000_000, promisedDate: 9_000, termsFingerprint: "f",
    reason: "travelling", requestedBy: o.by, requestedAt: o.at, status: "PENDING",
  } as Row<"cashSaleBalanceApprovals">),
  NO_COSTS: (w, o) => w.put("financeApplications", {
    orgId: w.orgId, quoteId: nowhere("quotes"), customerId: w.customerId, vehicleId: w.vehicleId, salespersonId: o.by,
    status: "APPROVED", quoteModeAtSubmission: "CASH", createdAt: o.at, updatedAt: o.at,
    cashNoCostCloseout: { version: 3, declaredBy: o.by, declaredAt: o.at },
  } as Row<"financeApplications">),
  CASH_DRAWER: (w, o) => w.put("cashierReconciliations", {
    orgId: w.orgId, cashierId: o.by, businessDate: 1_000, expectedCash: 100, countedCash: 90, difference: -10,
    notes: "ten short", createdAt: o.at, updatedAt: o.at, status: "SUBMITTED",
  }),
  MANUAL_JOURNAL: (w, o) => w.put("manualJournalDrafts", {
    orgId: w.orgId, memo: "correction", currency: "JOD", idempotencyKey: `j${o.at}`, createdBy: o.by, createdAt: o.at,
    lines: [
      { accountId: nowhere("chartOfAccounts"), debitMinor: 5_000, creditMinor: 0 },
      { accountId: nowhere("chartOfAccounts"), debitMinor: 0, creditMinor: 5_000 },
    ],
    status: "PENDING_APPROVAL",
  }),
  PAYROLL: (w, o) => w.put("payrollRuns", {
    orgId: w.orgId, periodYear: 2026, periodMonth: 12, currency: "JOD", totalGrossMinor: 2_000_000, totalNetMinor: 1_800_000,
    createdBy: o.by, createdAt: o.at, updatedAt: o.at, status: "DRAFT",
  } as Row<"payrollRuns">),
};
export const add = (w: World, kind: Kind, o: Opts = {}) => ADD[kind](w, { by: o.by ?? w.asker.userId, at: o.at ?? 1_000 });

export const KINDS = Object.keys(ADD) as Kind[];
export const DECIDER: Record<Kind, Permission> = {
  PROFIT: P.APPROVE_REQUESTS, DEPOSIT: P.CONFIRM_FINANCE_DISBURSEMENT, VEHICLE_EDIT: P.EDIT_VEHICLES,
  VEHICLE_STATUS: P.EDIT_VEHICLES, REFUND: P.APPROVE_REQUESTS, COLLECTION: P.APPROVE_REQUESTS,
  CASH_BALANCE: P.APPROVE_REQUESTS, NO_COSTS: P.APPROVE_REQUESTS, CASH_DRAWER: P.APPROVE_REQUESTS,
  MANUAL_JOURNAL: P.MANAGE_FINANCE, PAYROLL: P.MANAGE_PAYROLL,
};

/** What a decider who holds nothing but the deciding permission is shown, and what is kept from them. */
export const PLAIN: Record<Kind, { shows: Record<string, unknown>; absent: string[]; withheld?: string[] }> = {
  PROFIT: { shows: { amount: 9_900 }, absent: ["requestedProfit", "minimumProfit"], withheld: ["PROFIT"] },
  DEPOSIT: { shows: { amount: 300, reason: "transfer" }, absent: [] },
  VEHICLE_EDIT: { shows: { amount: 10_000, reason: "typed wrong" }, absent: ["purchaseCost"], withheld: ["COST"] },
  VEHICLE_STATUS: { shows: { requestType: "ARCHIVED", reason: "old" }, absent: ["amount"] },
  REFUND: { shows: { amount: 200, reason: "paid too much", approvalBlocked: true }, absent: [] },
  COLLECTION: { shows: { newDueDate: 5_000, reason: "salary day", requestType: "RESCHEDULE" }, absent: [] },
  CASH_BALANCE: { shows: { amount: 7_000, invoiceAmount: 8_000, paidAmount: 1_000, reason: "travelling" }, absent: [] },
  NO_COSTS: { shows: { declarationVersion: 3 }, absent: ["amount", "vehicleLabel", "customerName"] },
  CASH_DRAWER: { shows: {}, absent: ["amount", "expectedCash", "countedCash", "difference", "reason"], withheld: ["FIGURES"] },
  MANUAL_JOURNAL: { shows: { amount: 5, reason: "correction" }, absent: [] },
  PAYROLL: { shows: {}, absent: ["amount"], withheld: ["FIGURES"] },
};
