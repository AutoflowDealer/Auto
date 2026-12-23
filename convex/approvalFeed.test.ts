/**
 * SCRUM-1207 approvals page, server part. One feed and one count, read-only.
 * ADR: docs/adr/2026-12-23-scrum1207-approval-feed.md.
 *
 * Schema validation is off here only so a row can point at a parent that this suite never reads
 * (a receipt movement needs three money tables behind it). Field names are still the schema's: every
 * row is typed as its table's document.
 */
import type { WithoutSystemFields } from "convex/server";
import { describe, expect, test, vi } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import { api } from "./_generated/api";
import type { Doc, Id, TableNames } from "./_generated/dataModel";
import schema from "./schema";
import { ALL_PERMISSIONS, PERMISSIONS as P, type Permission } from "./utils/permissions";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }), check: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));
/** An amount of 666 minor units cannot be shown, to make one item's details fail. */
vi.mock("./utils/money", async (importOriginal) => {
  const real = await importOriginal<typeof import("./utils/money")>();
  return {
    ...real,
    fromMinorUnits: (minor: number, currency: string) => {
      if (minor === 666) throw new Error("unreadable amount");
      return real.fromMinorUnits(minor, currency);
    },
  };
});

const MODULES = import.meta.glob("./**/*.*s");
const LOOSE = Object.assign(Object.create(Object.getPrototypeOf(schema)), schema, { schemaValidation: false }) as typeof schema;
const nowhere = <T extends TableNames>(table: T) => `10000;${table}` as Id<T>;

type Row<T extends TableNames> = WithoutSystemFields<Doc<T>>;

async function seed(tag = "a", t = convexTestWithComponents(LOOSE, MODULES as never)) {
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
type World = Awaited<ReturnType<typeof seed>>;
type Actor = World["owner"];
type Kind =
  | "PROFIT" | "DEPOSIT" | "VEHICLE_EDIT" | "VEHICLE_STATUS" | "REFUND" | "COLLECTION"
  | "CASH_BALANCE" | "NO_COSTS" | "CASH_DRAWER" | "MANUAL_JOURNAL" | "PAYROLL";

/** One waiting row of each kind. `at` is the time it was asked. */
type Opts = { by?: Id<"users">; at?: number };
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
const add = (w: World, kind: Kind, o: Opts = {}) => ADD[kind](w, { by: o.by ?? w.asker.userId, at: o.at ?? 1_000 });

const KINDS = Object.keys(ADD) as Kind[];
const DECIDER: Record<Kind, Permission> = {
  PROFIT: P.APPROVE_REQUESTS, DEPOSIT: P.CONFIRM_FINANCE_DISBURSEMENT, VEHICLE_EDIT: P.EDIT_VEHICLES,
  VEHICLE_STATUS: P.EDIT_VEHICLES, REFUND: P.APPROVE_REQUESTS, COLLECTION: P.APPROVE_REQUESTS,
  CASH_BALANCE: P.APPROVE_REQUESTS, NO_COSTS: P.APPROVE_REQUESTS, CASH_DRAWER: P.APPROVE_REQUESTS,
  MANUAL_JOURNAL: P.MANAGE_FINANCE, PAYROLL: P.MANAGE_PAYROLL,
};

const waiting = (w: World, as: Actor) => as.as.query(api.approvalFeed.waiting, { orgId: w.orgId });
const count = (w: World, as: Actor) => as.as.query(api.approvalFeed.waitingCount, { orgId: w.orgId });

/** What a decider who holds nothing but the deciding permission is shown, and what is kept from them. */
const PLAIN: Record<Kind, { shows: Record<string, unknown>; absent: string[]; withheld?: string[] }> = {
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

describe("who sees which kind", () => {
  test.each(KINDS)("%s: the holder of its deciding permission sees it, without what that permission does not open", async (kind) => {
    const w = await seed();
    await add(w, kind);
    const decider = await w.actor("Decider", [DECIDER[kind]]);
    const { items } = await waiting(w, decider);
    const item = items.find((i) => i.kind === kind)!;
    expect(item).toMatchObject({ waitsForOther: false, askedAt: 1_000, askedByName: "Asker" });
    expect(item).toMatchObject(PLAIN[kind].shows);
    for (const field of PLAIN[kind].absent) expect(item).not.toHaveProperty(field);
    expect(item.withheld).toEqual(PLAIN[kind].withheld);
    expect((await count(w, decider)).count).toBe(items.length);
  });

  test.each(KINDS)("%s: a role without that permission gets no item and no count", async (kind) => {
    const w = await seed();
    await add(w, kind);
    const others = ALL_PERMISSIONS.filter((p) => p !== DECIDER[kind]);
    const other = await w.actor("Other", others);
    expect((await waiting(w, other)).items.map((i) => i.kind)).not.toContain(kind);
    expect((await count(w, other)).count).toBe(0);
  });

  test("view permissions open what they open", async () => {
    const w = await seed();
    for (const kind of ["PROFIT", "VEHICLE_EDIT", "CASH_DRAWER", "PAYROLL"] as const) await add(w, kind);
    const { items } = await waiting(w, w.owner);
    const by = Object.fromEntries(items.map((i) => [i.kind, i]));
    expect(by.PROFIT).toMatchObject({ requestedProfit: 200, minimumProfit: 500 });
    expect(by.VEHICLE_EDIT).toMatchObject({ purchaseCost: 9_000 });
    expect(by.CASH_DRAWER).toMatchObject({ expectedCash: 100, countedCash: 90, difference: -10, reason: "ten short" });
    expect(items.every((i) => i.withheld === undefined)).toBe(true);
  });

  test.each(["DRAFT", "NEEDS_REAPPROVAL"] as const)("a %s payroll run shows no total, since approval works it out again", async (status) => {
    const w = await seed();
    const runId = (await add(w, "PAYROLL")) as Id<"payrollRuns">;
    await w.t.run((ctx) => ctx.db.patch(runId, { status, reapprovalReason: "an advance was paid" }));
    const [item] = (await waiting(w, w.owner)).items;
    expect(item).toMatchObject({ subject: "12/2026", requestType: status, reason: "an advance was paid" });
    expect(item).not.toHaveProperty("amount");
  });

  test("another dealership's rows never appear, and its members are refused", async () => {
    const w = await seed("a");
    const other = await seed("b", w.t);
    for (const kind of KINDS) await add(w, kind);
    expect((await waiting(other, other.owner)).items).toEqual([]);
    await expect(other.owner.as.query(api.approvalFeed.waiting, { orgId: w.orgId })).rejects.toThrow();
  });

  test("an impersonated session is not offered what its mutation refuses; no accounting plan hides manual entries", async () => {
    const w = await seed();
    for (const kind of ["CASH_BALANCE", "NO_COSTS", "MANUAL_JOURNAL", "PROFIT"] as const) await add(w, kind);
    const grantId = await w.put("impersonationGrants", { expiresAt: Date.now() + 60_000 } as Row<"impersonationGrants">);
    const support = await w.actor("Support", ALL_PERMISSIONS, {}, { impersonationGrantId: grantId });
    expect((await waiting(w, support)).items.map((i) => i.kind)).toEqual(["PROFIT"]);

    await w.t.run(async (ctx) => {
      for (const sub of await ctx.db.query("subscriptions").collect()) await ctx.db.delete(sub._id);
    });
    expect((await waiting(w, w.owner)).items.map((i) => i.kind).sort()).not.toContain("MANUAL_JOURNAL");
  });
});

describe("names and ids stay inside the dealership", () => {
  test("a requester with no membership here is not named, and an email is never shown", async () => {
    const w = await seed("a");
    const other = await seed("b", w.t);
    await add(w, "DEPOSIT", { by: other.asker.userId, at: 1 });
    const nameless = await w.put("users", { clerkId: "n", email: "nameless@example.com" } as Row<"users">);
    await w.put("memberships", { orgId: w.orgId, userId: nameless, roleId: nowhere("roles") });
    await add(w, "DEPOSIT", { by: nameless, at: 2 });
    const { items } = await waiting(w, w.owner);
    expect(items).toHaveLength(2);
    for (const item of items) expect(item).not.toHaveProperty("askedByName");
  });

  test.each(["PENDING_EXTERNAL_REMOVAL", "EXTERNAL_REMOVAL_RETRYING"] as const)(
    "a requester whose membership is being removed (%s) is not named",
    async (offboardingStatus) => {
      const w = await seed();
      const leaver = await w.actor("Leaver", [P.VIEW_SALES], {}, { offboardingStatus });
      await add(w, "DEPOSIT", { by: leaver.userId });
      const [item] = (await waiting(w, w.owner)).items;
      expect(item).not.toHaveProperty("askedByName");
    },
  );

  test("a customer of another dealership gives no name and no id", async () => {
    const w = await seed("a");
    const other = await seed("b", w.t);
    const theirs = { ...w, customerId: other.customerId };
    for (const kind of ["DEPOSIT", "REFUND", "COLLECTION", "CASH_BALANCE"] as const) await add(theirs, kind);
    const { items } = await waiting(w, w.owner);
    expect(items).toHaveLength(4);
    for (const item of items) {
      expect(item).not.toHaveProperty("customerId");
      expect(item).not.toHaveProperty("customerName");
    }
  });
});

describe("only what the mutation would take", () => {
  test.each(["missing", "of another dealership"])("a cash balance whose application is %s is not offered or counted", async (how) => {
    const w = await seed("a");
    const other = await seed("b", w.t);
    await add(w, "CASH_BALANCE");
    await w.t.run(async (ctx) => {
      const app = (await ctx.db.query("financeApplications").first())!;
      if (how === "missing") await ctx.db.delete(app._id);
      else await ctx.db.patch(app._id, { orgId: other.orgId });
    });
    expect((await waiting(w, w.owner)).items).toEqual([]);
    expect((await count(w, w.owner)).count).toBe(0);
  });

  test("the owner decides his own cash balance", async () => {
    const w = await seed();
    await add(w, "CASH_BALANCE", { by: w.owner.userId });
    expect((await waiting(w, w.owner)).items).toMatchObject([{ waitsForOther: false }]);
  });

  test.each([
    ["no custody", false],
    ["custody planned for him", true],
  ])("the owner's own no-cost closeout with %s matches what confirming does", async (_name, holdsIt) => {
    const w = await seed();
    const applicationId = (await add(w, "NO_COSTS", { by: w.owner.userId })) as Id<"financeApplications">;
    if (holdsIt) {
      await w.t.run((ctx) => ctx.db.patch(applicationId, { plannedCustody: { userId: w.owner.userId } as never }));
      // Planning custody voids an earlier declaration, so he declares again with the plan in place.
      await w.t.run((ctx) => ctx.db.patch(applicationId, {
        cashNoCostCloseout: { version: 3, declaredBy: w.owner.userId, declaredAt: 1_000 },
      }));
    }
    expect((await waiting(w, w.owner)).items).toMatchObject([{ waitsForOther: holdsIt }]);
    expect((await count(w, w.owner)).count).toBe(holdsIt ? 0 : 1);
    const confirm = w.owner.as.mutation(api.cashDealCloseout.confirmNoCosts, { orgId: w.orgId, applicationId, expectedVersion: 3 });
    if (holdsIt) await expect(confirm).rejects.toThrow("independent approver");
    else await expect(confirm).resolves.toBe(3);
  });

  test("a declaration older than a hundred undeclared deals is still found, with nothing said to be cut", async () => {
    const w = await seed();
    await add(w, "NO_COSTS");
    await w.t.run(async (ctx) => {
      for (let n = 0; n < 101; n++) {
        await ctx.db.insert("financeApplications", { orgId: w.orgId, status: "APPROVED", createdAt: n } as never);
      }
    });
    const answer = await waiting(w, w.owner);
    expect(answer.items.map((i) => i.kind)).toEqual(["NO_COSTS"]);
    expect(answer.cappedKinds).toEqual([]);
  });

  test("a payslip far down a large run still makes it someone else's", async () => {
    const w = await seed();
    const decider = await w.actor("Payroll", [P.MANAGE_PAYROLL]);
    const runId = (await add(w, "PAYROLL")) as Id<"payrollRuns">;
    await w.t.run(async (ctx) => {
      for (let n = 0; n < 600; n++) {
        await ctx.db.insert("payrollItems", { orgId: w.orgId, runId, userId: w.asker.userId } as never);
      }
      await ctx.db.insert("payrollItems", { orgId: w.orgId, runId, userId: decider.userId } as never);
    });
    expect((await waiting(w, decider)).items).toMatchObject([{ waitsForOther: true }]);
    expect((await count(w, decider)).count).toBe(0);
  });

  test.each([undefined, "jod", "XXX"])("a manual entry saved with currency %s shows no amount", async (currency) => {
    const w = await seed();
    const draftId = (await add(w, "MANUAL_JOURNAL")) as Id<"manualJournalDrafts">;
    await w.t.run((ctx) => ctx.db.patch(draftId, { currency }));
    const [item] = (await waiting(w, w.owner)).items;
    expect(item).toMatchObject({ withheld: ["FIGURES"], approvalBlocked: true, reason: "correction" });
    expect(item).not.toHaveProperty("amount");
    expect(item).not.toHaveProperty("currency");
  });
});

/** The cost shown is the one `vehicleEdits.resolve` records: the supplier's for a consignment car. */
describe("a vehicle request's cost", () => {
  const both = { purchasePrice: 9_000, sourceCost: 8_000 };
  const consigned = { sourceType: "SOURCED", sourceCost: 9_500, purchasePrice: 9_500 } as const;
  const owned = { sourceType: "STOCK", purchasePrice: 9_500 } as const;
  const ask = (w: World, type: "CREATE" | "UPDATE", payload: Partial<Row<"vehicleEdits">["payload"]>) => w.put("vehicleEdits", {
    orgId: w.orgId, ...(type === "UPDATE" ? { vehicleId: w.vehicleId } : {}), requestedBy: w.asker.userId, type, payload,
    createdAt: 1_000, status: "PENDING",
  } as Row<"vehicleEdits">);

  test.each([
    ["a new consignment car", { sourceType: "SOURCED", ...both }, 8_000],
    ["a new owned car", { sourceType: "STOCK", ...both }, 9_000],
  ] as const)("%s", async (_name, payload, expected) => {
    const w = await seed();
    await ask(w, "CREATE", payload);
    expect((await waiting(w, w.owner)).items[0].purchaseCost).toBe(expected);
  });

  test.each([
    ["a consignment car's new supplier cost", consigned, { sourceCost: 8_000 }, 8_000],
    ["the same cost in both fields", consigned, { sourceCost: 8_000, purchasePrice: 8_000 }, 8_000],
    ["an owned car's new price", owned, { purchasePrice: 9_000 }, 9_000],
    ["a consignment car's unchanged cost", consigned, { sourceType: "SOURCED", sourceCost: 9_500, notes: "n" }, undefined],
    ["an owned car's unchanged price", owned, { purchasePrice: 9_500, notes: "n" }, undefined],
  ] as const)("an edit: %s", async (_name, stored, payload, expected) => {
    const w = await seed();
    await w.t.run((ctx) => ctx.db.patch(w.vehicleId, stored));
    await ask(w, "UPDATE", payload);
    const [item] = (await waiting(w, w.owner)).items;
    expect(item.purchaseCost).toBe(expected);
    expect(item).not.toHaveProperty("approvalBlocked");
  });

  test.each([
    ["whose two costs disagree", consigned, both],
    ["that changes who owns the car, which approval refuses", owned, { sourceType: "SOURCED", sourceCost: 8_000 }],
  ] as const)("an edit %s shows no cost and cannot be approved", async (_name, stored, payload) => {
    const w = await seed();
    await w.t.run((ctx) => ctx.db.patch(w.vehicleId, stored));
    await ask(w, "UPDATE", payload);
    const [item] = (await waiting(w, w.owner)).items;
    expect(item).toMatchObject({ approvalBlocked: true });
    expect(item).not.toHaveProperty("purchaseCost");
  });

  test("a role that may not see costs learns neither the cost nor that two costs disagree", async () => {
    const w = await seed();
    const editor = await w.actor("Editor", [P.EDIT_VEHICLES]);
    await w.t.run((ctx) => ctx.db.patch(w.vehicleId, consigned));
    await ask(w, "UPDATE", { purchasePrice: 9_000 });
    const [item] = (await waiting(w, editor)).items;
    expect(item).toMatchObject({ kind: "VEHICLE_EDIT", withheld: ["COST"] });
    expect(item).not.toHaveProperty("purchaseCost");
    expect(item).not.toHaveProperty("approvalBlocked");
  });
});

describe("the person's own request", () => {
  const OWN: Kind[] = ["REFUND", "COLLECTION", "CASH_BALANCE", "NO_COSTS", "CASH_DRAWER", "MANUAL_JOURNAL"];
  test.each(OWN)("%s: shown as waiting for someone else and not counted", async (kind) => {
    const w = await seed();
    const decider = await w.actor("Decider", [DECIDER[kind]]);
    await add(w, kind, { by: decider.userId });
    expect((await waiting(w, decider)).items).toMatchObject([{ kind, waitsForOther: true }]);
    expect((await count(w, decider)).count).toBe(0);
  });

  test("where the mutation has no own-request rule the request counts", async () => {
    const w = await seed();
    const decider = await w.actor("Decider", [P.APPROVE_REQUESTS, P.EDIT_VEHICLES, P.CONFIRM_FINANCE_DISBURSEMENT]);
    for (const kind of ["PROFIT", "DEPOSIT", "VEHICLE_EDIT", "VEHICLE_STATUS"] as const) await add(w, kind, { by: decider.userId });
    expect((await count(w, decider)).count).toBe(4);
  });
});

describe("one list, one count", () => {
  test("empty", async () => {
    const w = await seed();
    expect(await waiting(w, w.owner)).toMatchObject({ items: [], cappedKinds: [], unreadKinds: [] });
    expect(await count(w, w.owner)).toEqual({ count: 0, more: false, unread: false });
  });

  test("oldest first across kinds, and the count is the length of the decidable list", async () => {
    const w = await seed();
    await add(w, "DEPOSIT", { at: 3_000 });
    await add(w, "PROFIT", { at: 1_000 });
    await add(w, "PAYROLL", { at: 2_000 });
    const { items } = await waiting(w, w.owner);
    expect(items.map((i) => i.kind)).toEqual(["PROFIT", "PAYROLL", "DEPOSIT"]);
    expect((await count(w, w.owner)).count).toBe(3);
  });

  test("a kind past its share is cut at the oldest and said to be cut", async () => {
    const w = await seed();
    const accountant = await w.actor("Cashier", [P.CONFIRM_FINANCE_DISBURSEMENT]);
    for (let n = 1; n <= 101; n++) await add(w, "DEPOSIT", { at: n });
    const answer = await waiting(w, accountant);
    expect(answer.items).toHaveLength(100); // guardrail-4-fixture: 101 rows seeded above, one past the share
    expect(answer.items[0].askedAt).toBe(1);
    expect(answer.cappedKinds).toEqual(["DEPOSIT"]);
    expect(await count(w, accountant)).toEqual({ count: 100, more: true, unread: false });
  });

  test("details that cannot be loaded make their kind unread; the rest still answer, and the count needs none", async () => {
    const w = await seed();
    await add(w, "DEPOSIT");
    const refundId = (await add(w, "REFUND")) as Id<"retainedCreditRefundRequests">;
    await w.t.run((ctx) => ctx.db.patch(refundId, { amountMinor: 666 }));
    const answer = await waiting(w, w.owner);
    expect(answer.items.map((i) => i.kind)).toEqual(["DEPOSIT"]);
    expect(answer.unreadKinds).toEqual(["REFUND"]);
    expect(await count(w, w.owner)).toEqual({ count: 2, more: false, unread: false });
  });
});
