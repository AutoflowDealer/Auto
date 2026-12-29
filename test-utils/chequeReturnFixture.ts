import { SYSTEM_KEYS } from "../convex/utils/defaultChart";
import type { convexTestWithComponents } from "./convexTest";
import type schema from "../convex/schema";
import type { Id } from "../convex/_generated/dataModel";
import { api } from "../convex/_generated/api";

type TestHarness = ReturnType<typeof convexTestWithComponents<typeof schema>>;
type IdentityHarness = ReturnType<TestHarness["withIdentity"]>;

export async function makeReceivable(
  asAdmin: IdentityHarness,
  orgId: Id<"organizations">,
  customerId: Id<"customers">,
  amount: number,
  title = "Balance due",
  // Defaults to TOMORROW. Every receivable in this suite is therefore NOT yet
  // due, which is exactly why the reopened-status defect Codex found (CX-3)
  // could hide here: an assertion of `OVERDUE` on a debt due tomorrow looks
  // like a lifecycle assertion and is really an assertion of a hardcode.
  dueDate: number = Date.now() + 86_400_000
) {
  return (await asAdmin.mutation(api.collections.createReceivable, {
      idempotencyKey: crypto.randomUUID(),
    orgId, customerId, sourceType: "OTHER",
    creditSystemKey: "MISCELLANEOUS_INCOME",
    title, amount, dueDate,
  })) as Id<"receivables">;
}

/** The canonical `receivableDocuments` row mirroring a legacy receivable. */
export async function canonicalFor(
  t: TestHarness,
  orgId: Id<"organizations">,
  receivableId: Id<"receivables">
) {
  return await t.run(async (ctx) =>
    (await ctx.db.query("receivableDocuments").collect()).find(
      (d) =>
        d.orgId === orgId &&
        d.sourceType === "legacy_receivable" &&
        d.sourceId === receivableId
    )
  );
}

export async function movementFor(t: TestHarness, orgId: Id<"organizations">, paymentId: Id<"collectionPayments">) {
  return await t.run((ctx) =>
    ctx.db
      .query("receiptMovements")
      .withIndex("by_org_payment", (q) => q.eq("orgId", orgId).eq("collectionPaymentId", paymentId))
      .unique()
  );
}

/** Register + clear a cheque, returning the payment and its sealed movement. */
export async function clearedCheque(
  seeded: { t: TestHarness; asAdmin: IdentityHarness; orgId: Id<"organizations">; customerId: Id<"customers">; bankAccountId: Id<"bankAccounts"> },
  suffix: string,
  amount: number,
  receivableId?: Id<"receivables">
) {
  const chequeId = (await seeded.asAdmin.mutation(api.collections.registerCheque, {
    orgId: seeded.orgId, customerId: seeded.customerId, receivableId,
    bank: "Bank", chequeNumber: `C-${suffix}`, chequeDate: Date.now(), amount,
  })) as Id<"postDatedCheques">;
  const paymentId = (await seeded.asAdmin.mutation(api.collections.clearCheque, {
      idempotencyKey: crypto.randomUUID(),
    orgId: seeded.orgId, chequeId, bankAccountId: seeded.bankAccountId,
  })) as Id<"collectionPayments">;
  const movement = (await movementFor(seeded.t, seeded.orgId, paymentId))!;
  return { chequeId, paymentId, movement };
}

export async function positionFor(t: TestHarness, orgId: Id<"organizations">, movementId: Id<"receiptMovements">) {
  return await t.run((ctx) =>
    ctx.db
      .query("receiptRetainedPositions")
      .withIndex("by_org_movement", (q) => q.eq("orgId", orgId).eq("receiptMovementId", movementId))
      .unique()
  );
}

export async function applicationsFor(t: TestHarness, orgId: Id<"organizations">, movementId: Id<"receiptMovements">) {
  return await t.run((ctx) =>
    ctx.db
      .query("receiptApplications")
      .withIndex("by_org_movement", (q) => q.eq("orgId", orgId).eq("receiptMovementId", movementId))
      .collect()
  );
}

export async function events(t: TestHarness, orgId: Id<"organizations">) {
  return await t.run((ctx) =>
    ctx.db.query("accountingEvents").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect()
  );
}

export async function pendingRows(t: TestHarness, orgId: Id<"organizations">) {
  return await t.run((ctx) =>
    ctx.db.query("pendingAccountingEvents").collect()
  ).then((rows) => rows.filter((r) => r.orgId === orgId));
}

/** Net movement on one system account across EVERY journal line in the org. */
export async function netOn(t: TestHarness, orgId: Id<"organizations">, systemKey: string) {
  return await t.run(async (ctx) => {
    const entries = await ctx.db
      .query("journalEntries")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .collect();
    let debit = 0;
    let credit = 0;
    for (const entry of entries) {
      const lines = await ctx.db
        .query("journalLines")
        .withIndex("by_journal_entry", (q) => q.eq("journalEntryId", entry._id))
        .collect();
      for (const l of lines) {
        const account = await ctx.db.get(l.accountId);
        if (account?.systemKey === systemKey) {
          debit += l.debitMinor;
          credit += l.creditMinor;
        }
      }
    }
    return { debitMinor: debit, creditMinor: credit, netCreditMinor: credit - debit };
  });
}

/**
 * An org with a chart, an open period for the CURRENT calendar year, and 2110.
 *
 * The open period covers this year only, so a date in a PREVIOUS year has no
 * open period and any event dated there routes to the durable outbox instead of
 * posting. That is how the tests below obtain a genuinely PENDING occurrence
 * without hand-writing an outbox row.
 */
export async function seedReturnOrg(t: TestHarness, suffix: string) {
  const orgId = (await t.run((ctx) =>
    ctx.db.insert("organizations", { name: `Return ${suffix}`, createdAt: Date.now() })
  )) as Id<"organizations">;
  await t.run((ctx) =>
    ctx.db.insert("subscriptions", {
      orgId, plan: "professional", status: "active",
      createdAt: Date.now(), updatedAt: Date.now(),
    })
  );
  const userId = (await t.run((ctx) =>
    ctx.db.insert("users", { clerkId: `cr_${suffix}`, email: `${suffix}@cr.com`, name: "Owner" })
  )) as Id<"users">;
  const roleId = await t.run((ctx) =>
    ctx.db.insert("roles", {
      orgId, name: "OWNER", isSystemOwnerRole: true,
      permissions: ["view:finance", "manage:finance"],
    })
  );
  await t.run((ctx) => ctx.db.insert("memberships", { orgId, userId, roleId }));
  await t.run((ctx) =>
    ctx.db.insert("orgSettings", {
      orgId, currency: "USD", currencySymbol: "$",
      enabledPaymentTypes: ["CASH", "CHEQUE", "BANK_TRANSFER"],
    })
  );
  const asAdmin = t.withIdentity({ subject: `cr_${suffix}`, clerkId: `cr_${suffix}` });
  await asAdmin.mutation(api.chartOfAccounts.initialize, { orgId });

  const year = new Date().getUTCFullYear();
  await asAdmin.mutation(api.accountingPeriods.create, {
    orgId,
    startDate: Date.UTC(year, 0, 1),
    endDate: Date.UTC(year, 11, 31, 23, 59, 59, 999),
    fiscalYear: year,
    periodNumber: 1,
  });
  const period = (await asAdmin.query(api.accountingPeriods.list, { orgId }))[0];
  await asAdmin.mutation(api.accountingPeriods.open, { orgId, periodId: period._id });

  // 2110 exactly as SCRUM-231's cutover must define it. LIABILITY / CREDIT is
  // the point: 1220 is ASSET / DEBIT and would make every assertion below pass
  // while the books said the opposite thing.
  await t.run((ctx) =>
    ctx.db.insert("chartOfAccounts", {
      orgId,
      code: "2110",
      name: "Unapplied Customer Receipts",
      type: "LIABILITY",
      normalBalance: "CREDIT",
      isControlAccount: true,
      allowManualPosting: false,
      active: true,
      systemKey: SYSTEM_KEYS.UNAPPLIED_CUSTOMER_RECEIPTS_LIABILITY,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    })
  );

  // A SECOND member who can approve: `respondToApproval` refuses to let the
  // requester approve their own request, so a one-user org cannot drive the
  // real refund path at all.
  const approverId = (await t.run((ctx) =>
    ctx.db.insert("users", { clerkId: `ap_${suffix}`, email: `ap_${suffix}@cr.com`, name: "Approver" })
  )) as Id<"users">;
  const approverRoleId = await t.run((ctx) =>
    ctx.db.insert("roles", {
      orgId, name: "MANAGER",
      permissions: ["view:finance", "manage:finance", "approve:requests"],
    })
  );
  await t.run((ctx) => ctx.db.insert("memberships", { orgId, userId: approverId, roleId: approverRoleId }));
  const asApprover = t.withIdentity({ subject: `ap_${suffix}`, clerkId: `ap_${suffix}` });

  const customerId = (await t.run((ctx) =>
    ctx.db.insert("customers", { orgId, firstName: "Cust", lastName: suffix, createdAt: Date.now() })
  )) as Id<"customers">;
  const bankAccountId = await t.run((ctx) => ctx.db.insert("bankAccounts", {
    orgId, name: "Receipt bank", currency: "USD", openingBalanceMinor: 0,
    openingBalanceDate: Date.now(), isActive: true, isReconciliationTarget: false,
    createdBy: userId, createdAt: Date.now(), updatedAt: Date.now(),
  }));
  return { t, asAdmin, asApprover, orgId, userId, customerId, bankAccountId };
}
