/**
 * SCRUM-728 and SCRUM-31: finance amounts and raw outbox rows stay with finance roles.
 * Design record: docs/adr/2026-12-22-scrum526-role-limited-reads.md
 *
 * Evidence boundary: convex-test only (no OCC, no production data).
 */
import { describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { ALL_PERMISSIONS, DEFAULT_ROLE_TEMPLATES } from "./utils/permissions";
import { dispatch } from "./utils/notifications";
import { NOTIFICATION_AMOUNT_READERS, notificationDataForRole } from "./utils/roleLimitedFields";
import { notificationsAr, notificationsEn } from "../lib/i18n/domains/notifications";
import { renderNotification } from "../lib/notifications/render";
import { NOTIFICATION_TYPES, type NotificationType } from "../lib/notifications/types";
import { registerHandover, recordReconciledZeroCost } from "../test-utils/convexTest";
import {
  approved, finalizeAsOwner, G, insertReceiptBank, legacyFinancingMinor, readyDeal, SCALE, seedFinancedDealership,
} from "../test-utils/financedDealFixture";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }), check: vi.fn().mockResolvedValue({ ok: true }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const MODULES = import.meta.glob("./**/*.ts");
const byText = (a: unknown, b: unknown) => String(a).localeCompare(String(b));
const templatePerms = (name: string) => DEFAULT_ROLE_TEMPLATES.find((role) => role.name === name)!.permissions as string[];

async function seed(tag: string) {
  return await seedFinancedDealership(tag, {
    modules: MODULES, ownerPerms: ALL_PERMISSIONS, label: "Finance read limits", vinPrefix: "FRL",
    actors: {
      officeadmin: ["view:org", "view:users", "manage:users"],
      manager: templatePerms("MANAGER"),
      accountant: templatePerms("ACCOUNTANT"),
      financeonly: ["view:finance"],
      requestapprover: ["approve:requests"],
      salesonly: ["view:sales"],
      vehiclesonly: ["view:vehicles"],
      expensesonly: ["view:expenses"],
      outboxviewer: ["view:finance", "view:cost_price"],
    },
  });
}
type Seed = Awaited<ReturnType<typeof seed>>;
type Actor = keyof Seed["actors"] | "owner";

const identity = (s: Seed, actor: Actor) => (actor === "owner" ? s.owner : s.actors[actor]);

const storedRows = (s: Seed, actor: Actor) =>
  s.t.run(async (ctx) =>
    await ctx.db.query("notifications")
      .withIndex("by_org_user", (q) => q.eq("orgId", s.orgId).eq("userId", identity(s, actor).userId))
      .collect()
  );

const list = (s: Seed, actor: Actor) => identity(s, actor).as.query(api.notifications.list, { orgId: s.orgId });
const listPage = async (s: Seed, actor: Actor, category?: string) =>
  (await identity(s, actor).as.query(api.notifications.listPage, {
    orgId: s.orgId, paginationOpts: { numItems: 50, cursor: null }, ...(category ? { category } : {}),
  })).page;

async function confirmedDisbursement(tag: string) {
  const s = await seed(tag);
  const { applicationId } = await readyDeal(s, { deposit: false, contributionMinor: 0 });
  await finalizeAsOwner(s, applicationId);
  await s.owner.as.mutation(api.applications.confirmDisbursement, {
    orgId: s.orgId, applicationId, disbursedAmountMinor: G, idempotencyKey: crypto.randomUUID(),
    bankAccountId: await insertReceiptBank(s),
  });
  return s;
}

describe("SCRUM-31: the disbursement notice", () => {
  test.each(["owner", "officeadmin", "manager"] as const)("%s is still told, and no amount is stored or served", async (actor) => {
    const s = await confirmedDisbursement(`n31${actor}`);
    const link = `/${s.orgId}/accounting`;
    for (const rows of [await storedRows(s, actor), await list(s, actor)]) {
      const notice = rows.filter((row) => row.link === link);
      expect(notice.map((row) => row.type)).toEqual(["application.created"]);
      expect(notice[0].data).toEqual({ actorName: "owner" });
    }
  });
});

/** A row as the old writer stored it. */
async function legacyRow(s: Seed, actor: Actor, type: NotificationType) {
  await s.t.run((ctx) =>
    ctx.db.insert("notifications", {
      orgId: s.orgId, userId: identity(s, actor).userId, type, category: NOTIFICATION_TYPES[type].category,
      priority: "normal", isRead: false, data: { actorName: "A", amount: "12500000" },
    })
  );
}

describe("SCRUM-31: rows stored before the rule are cut on read", () => {
  test.each(["owner", "officeadmin", "accountant"] as const)("application.created keeps no amount for %s", async (actor) => {
    const s = await seed(`legacy${actor}`);
    await legacyRow(s, actor, "application.created");
    const category = NOTIFICATION_TYPES["application.created"].category;
    for (const rows of [await list(s, actor), await listPage(s, actor), await listPage(s, actor, category)]) {
      expect(rows.map((row) => row.data)).toEqual([{ actorName: "A" }]);
    }
    expect((await storedRows(s, actor))[0].data).toEqual({ actorName: "A", amount: "12500000" });
  });

  test("a finance cheque notice is cut for a manager and served to a finance role", async () => {
    const s = await seed("legacycheque");
    for (const actor of ["manager", "accountant", "owner"] as const) await legacyRow(s, actor, "collection.cheque_returned");
    for (const read of [list, listPage]) {
      expect((await read(s, "manager"))[0].data).toEqual({ actorName: "A" });
      expect((await read(s, "accountant"))[0].data).toEqual({ actorName: "A", amount: "12500000" });
      expect((await read(s, "owner"))[0].data).toEqual({ actorName: "A", amount: "12500000" });
    }
  });
});

describe("the cheque-returned notice written by financeReturn.ts", () => {
  test("carries the amount only to a manager who holds view:finance", async () => {
    const s = await seed("return");
    const applicationId = await approved(s);
    await s.owner.as.mutation(api.financingEconomics.recordSubmittedQuotation, {
      orgId: s.orgId, applicationId, submittedQuotationMinor: G, source: "MANUAL_ENTRY",
    });
    await s.approver.as.mutation(api.financingEconomics.approveDealerPurchaseAmount, {
      orgId: s.orgId, applicationId, approvedAmountMinor: G, approvedFinancingAmountMinor: legacyFinancingMinor(G, 100),
      basis: "MANUAL", notes: "Approved at the quotation.",
    });
    await registerHandover(s.owner.as, api, s.orgId, applicationId);
    await s.t.run(async (ctx) => {
      const settings = (await ctx.db.query("orgSettings").first())!;
      await ctx.db.patch(settings._id, { enabledPaymentTypes: ["CASH", "BANK_TRANSFER", "CHEQUE"] });
    });
    await s.owner.as.mutation(api.applications.registerExpectedPayment, {
      orgId: s.orgId, applicationId, method: "CHEQUE", expectedDate: Date.now(),
      chequeDetails: { bank: "QA Bank", chequeNumber: "CHQ-31" }, faceAmount: (G / SCALE).toFixed(3),
    });
    await s.owner.as.mutation(api.financeDealCosts.recordLegalInvoice, {
      orgId: s.orgId, applicationId, legalInvoiceAmountMinor: G, legalInvoiceNumber: "INV-31",
      legalInvoiceDate: Date.now(), issuedTo: "FINANCE_COMPANY",
    });
    await recordReconciledZeroCost(s.owner.as, api, s.orgId, applicationId);
    await s.t.run((ctx) => ctx.db.patch(applicationId, { customerFirstPaymentMinor: 0 }));
    await finalizeAsOwner(s, applicationId);
    await s.owner.as.mutation(api.applications.confirmDisbursement, {
      orgId: s.orgId, applicationId, disbursedAmountMinor: G, idempotencyKey: crypto.randomUUID(),
      bankAccountId: await insertReceiptBank(s),
    });
    const cheque = await s.t.run(async (ctx) => (await ctx.db.query("postDatedCheques").first())!);
    await s.owner.as.mutation(api.applications.returnFinanceDisbursementCheque, {
      orgId: s.orgId, applicationId, chequeId: cheque._id, returnReason: "Bank returned it", idempotencyKey: crypto.randomUUID(),
    });

    const returned = async (actor: Actor) =>
      (await storedRows(s, actor)).filter((row) => row.type === "collection.cheque_returned").map((row) => row.data);
    expect(await returned("manager")).toEqual([{ actorName: "owner" }]);
    expect(await returned("officeadmin")).toEqual([{ actorName: "owner" }]);
    expect(await returned("owner")).toEqual([{ actorName: "owner", amount: String(cheque.amount) }]);
  });
});

/** Every role-limited type, with who keeps the amount. Written out so a change to the map is seen here. */
const HOLDERS: ReadonlyArray<readonly [NotificationType, readonly Actor[]]> = [
  ["application.created", []],
  ["collection.approval_requested", ["owner", "accountant", "financeonly", "outboxviewer", "manager", "requestapprover"]],
  ["collection.reconciliation_submitted", ["owner", "accountant", "financeonly", "outboxviewer"]],
  ["collection.cheque_returned", ["owner", "accountant", "financeonly", "outboxviewer"]],
  ["collection.payment_recorded", ["owner", "accountant", "financeonly", "outboxviewer"]],
  ["collection.receivable_created", ["owner", "accountant", "financeonly", "outboxviewer"]],
  ["collection.plan_created", ["owner", "accountant", "financeonly", "outboxviewer"]],
  ["transaction.recorded", ["owner", "accountant", "financeonly", "outboxviewer"]],
  ["deposit.created", ["owner", "accountant", "manager", "salesonly", "vehiclesonly"]],
  ["deposit.released", ["owner", "accountant", "manager", "salesonly", "vehiclesonly"]],
  ["deposit.expired", ["owner", "accountant", "manager", "salesonly", "vehiclesonly"]],
  ["expense.created", ["owner", "accountant", "manager", "expensesonly"]],
];
const EVERYONE: readonly Actor[] = [
  "owner", "officeadmin", "manager", "accountant", "financeonly", "salesonly", "vehiclesonly", "expensesonly", "outboxviewer", "requestapprover",
];
const AUDIENCE_TYPES: readonly NotificationType[] = [
  "collection.approval_responded", "depositRequest.created", "depositRequest.confirmed", "depositRequest.rejected",
  "accounting.prepaidCorrectionRequested", "accounting.supplierObligationDue", "accounting.supplierObligationOverdue",
];

const send = (s: Seed, userId: Id<"users">, type: NotificationType) =>
  s.t.run((ctx) => dispatch(ctx, s.orgId, userId, type, { actorName: "A", amount: "77" }));

describe("the amount rule on write", () => {
  test.each(HOLDERS)("%s", async (type, holders) => {
    const s = await seed(type);
    const served: Actor[] = [];
    for (const actor of EVERYONE) {
      await send(s, identity(s, actor).userId, type);
      const [row] = await storedRows(s, actor);
      expect(row.data.actorName).toBe("A");
      if (row.data.amount !== undefined) served.push(actor);
    }
    expect(served.sort(byText)).toEqual([...holders].sort(byText));
  });

  test.each(AUDIENCE_TYPES)("%s keeps the amount its writer addressed", async (type) => {
    const s = await seed(type);
    await send(s, s.actors.officeadmin.userId, type);
    expect((await storedRows(s, "officeadmin"))[0].data.amount).toBe("77");
  });

  test("a type that is not classified loses its amount, for the owner too", async () => {
    const s = await seed("unclassified");
    await send(s, s.owner.userId, "membership.added");
    expect((await storedRows(s, "owner"))[0].data).toEqual({ actorName: "A" });
  });

  test("a system owner role reads a finance amount without listing the permission", () => {
    const role = { isSystemOwnerRole: true, permissions: [] as string[] } as unknown as Doc<"roles">;
    expect(notificationDataForRole("collection.payment_recorded", { amount: "77" }, role)).toEqual({ amount: "77" });
  });

  test("email, WhatsApp, web push and mobile push are handed the same data as the row", async () => {
    const s = await seed("channels");
    const userId = s.actors.officeadmin.userId;
    await s.t.run(async (ctx) => {
      await ctx.db.patch(userId, { email: "o@example.com", whatsappPhone: "+962790000000" });
      await ctx.db.insert("notificationPreferences", {
        orgId: s.orgId, userId, category: NOTIFICATION_TYPES["deposit.created"].category,
        emailEnabled: true, whatsappEnabled: true, pushEnabled: true,
      });
      await ctx.db.insert("mobilePushTokens", { userId, token: "ExponentPushToken[x]", platform: "IOS", createdAt: 1, lastSeenAt: 1 });
    });
    await send(s, userId, "deposit.created");
    const jobs = await s.t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());
    const handed = jobs
      .filter((job) => (job.args[0] as { type?: string }).type === "deposit.created")
      .map((job) => [job.name.split(":")[0], (job.args[0] as { data: unknown }).data]);
    expect(handed.sort(byText)).toEqual(
      ["email", "expoPush", "pushSend", "whatsappSend"].map((name) => [name, { actorName: "A" }])
    );
  });
});

describe("the approval request notice reaches its approver with the amount", () => {
  test("a manager with approve:requests and no view:finance is served it; manage:users alone is not", async () => {
    const s = await seed("approver");
    expect(templatePerms("MANAGER")).toContain("approve:requests");
    expect(templatePerms("MANAGER")).not.toContain("view:finance");
    for (const actor of ["manager", "officeadmin"] as const) await send(s, identity(s, actor).userId, "collection.approval_requested");
    for (const rows of [await storedRows(s, "manager"), await list(s, "manager")]) {
      expect(rows.map((row) => row.data)).toEqual([{ actorName: "A", amount: "77" }]);
    }
    for (const rows of [await storedRows(s, "officeadmin"), await list(s, "officeadmin")]) {
      expect(rows.map((row) => row.data)).toEqual([{ actorName: "A" }]);
    }
  });
});

describe("a withheld amount still reads as a sentence", () => {
  const limited = HOLDERS.map(([type]) => type);

  test("every stored type whose sentence prints an amount is classified", () => {
    const sentences: Record<string, string> = notificationsEn;
    const pascal = (type: string) => type.split(/[._]/).map((part) => part[0].toUpperCase() + part.slice(1)).join("");
    const printing = (Object.keys(NOTIFICATION_TYPES) as NotificationType[]).filter((type) =>
      sentences[`Notif_${pascal(type)}_Message`]?.includes("{amount}")
    );
    // These four go to the customer by WhatsApp or email and are never stored for a member.
    expect(printing.filter((type) => !(type in NOTIFICATION_AMOUNT_READERS)).sort(byText)).toEqual([
      "collection.cheque_returned_customer", "collection.cheque_upcoming", "collection.receivable_due_soon", "collection.receivable_overdue",
    ]);
  });

  test.each(limited)("%s renders in both languages with no placeholder", (type) => {
    for (const locale of ["en", "ar"] as const) {
      const { message } = renderNotification(locale, type, {
        actorName: "A", customerName: "C", customerLabel: "C", vehicleLabel: "V", expenseTitle: "E",
      });
      expect(message).not.toBe("");
      expect(message).not.toMatch(/\{\w+\}/);
    }
    expect(Object.keys(notificationsAr)).toEqual(expect.arrayContaining(Object.keys(notificationsEn)));
  });
});

const PAYLOAD = { memo: "payload-728" };

async function outboxRow(tag: string, status: "PENDING" | "FAILED") {
  const s = await seed(tag);
  await s.t.run((ctx) =>
    ctx.db.insert("pendingAccountingEvents", {
      orgId: s.orgId, kind: "POST", status, idempotencyKey: "frl-728", accountingDate: 5, actorId: s.owner.userId,
      attempts: 10, createdAt: 6, eventType: "SALE_COMPLETED", sourceType: "sales", sourceId: "frl-source",
      reason: "queued", lastError: "lastError-728", payload: PAYLOAD, currency: "JOD",
    })
  );
  return s;
}

const listPending = (s: Seed, actor: Actor, status?: "PENDING" | "FAILED") =>
  identity(s, actor).as.query(api.accountingOutbox.listPending, { orgId: s.orgId, ...(status ? { status } : {}) });

describe("SCRUM-728: listPending", () => {
  test.each([undefined, "PENDING", "FAILED"] as const)("status=%s is refused without manage:finance", async (status) => {
    const s = await outboxRow(`refused${status}`, status ?? "FAILED");
    await expect(listPending(s, "outboxviewer", status)).rejects.toThrow(/manage:finance/);
    await expect(listPending(s, "manager", status)).rejects.toThrow(/view:finance|manage:finance/);
  });

  test.each(["owner", "accountant"] as const)("%s is served the named fields and nothing else", async (actor) => {
    const s = await outboxRow(`served${actor}`, "FAILED");
    for (const status of [undefined, "FAILED"] as const) {
      expect(await listPending(s, actor, status)).toEqual([{
        _id: expect.any(String), _creationTime: expect.any(Number), kind: "POST", status: "FAILED",
        eventType: "SALE_COMPLETED", sourceType: "sales", sourceId: "frl-source", accountingDate: 5, attempts: 10,
        createdAt: 6, idempotencyKey: "frl-728", reason: "queued", lastError: "lastError-728", payload: PAYLOAD,
      }]);
    }
    expect(await listPending(s, actor, "PENDING")).toEqual([]);
  });
});
