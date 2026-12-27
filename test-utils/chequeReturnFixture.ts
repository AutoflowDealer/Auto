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
