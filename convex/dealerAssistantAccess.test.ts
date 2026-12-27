// @vitest-environment node
import { expect, test, vi } from "vitest";
import { setup } from "../test-utils/dealerAssistantFixture";
import { api } from "./_generated/api";
import { seedDealership } from "../test-utils/aiDraftsFixture";
import { ALL_PERMISSIONS, DEFAULT_ROLE_TEMPLATES } from "./utils/permissions";

test("unknown payloads inside plausible work commands cannot buy generation", async () => {
  const { net, ask } = await setup({}, [
    "create:tasks",
    "create:leads",
    "create:expenses",
    "create:customers",
    "view:sales",
    "create:sales",
    "view:customers",
    "view:vehicles",
  ]);
  for (const message of [
    "pending expense 100 fuel and give a sonnet on the moon",
    "new task compose a speech on penguins",
    "add customer List all constellations",
    "new lead create a limerick",
    "prepare cash quote for Cust Omer Qin L and describe Jupiter",
    "افتح صفقة اعطيني تاريخ الاندلس",
    "مصروف معلق ١٠ بنزين وعطيني معلومات عن الفضاء",
  ]) {
    expect((await ask(message)).kind, message).toBe("blocked");
  }
  expect(net.anthropic).toHaveLength(0);
});
test("ambiguous numbers are clarified rather than consumed as a prefix", async () => {
  const { ask, net } = await setup({}, ["view:sales", "view:vehicles", "view:customers"]);
  for (const amount of ["15k", "12,50", "٢٠ ألف ونص", "1.2.3", "1,2,300"]) {
    const reply = await ask("cash quote Cust Omer Qin L price " + amount);
    expect(reply.kind, amount).toBe("clarify");
    expect(reply.text).toContain("sale price");
  }
  expect(net.anthropic).toHaveLength(0);
});
test("a linked role from another org cannot grant assistant rights", async () => {
  const { t, orgId, d, ask, caller } = await setup({}, []);
  const other = await seedDealership(t, { subject: "outside" });
  await t.run(async (ctx) => {
    const m = await ctx.db
      .query("memberships")
      .withIndex("by_org_user", (q) => q.eq("orgId", orgId).eq("userId", d.userId))
      .unique();
    const r = await ctx.db.insert("roles", {
      orgId: other.orgId,
      name: "colleague",
      permissions: ["view:customers", "create:customers"],
    });
    if (!m) throw Error("Missing membership");
    await ctx.db.patch(m._id, { roleId: r });
  });
  expect((await ask("customers")).kind).toBe("blocked");
  expect((await ask("add customer Ali Omar")).kind).toBe("blocked");
  expect(await caller.query(api.aiAssistant.getAvailability, { orgId })).toMatchObject({ enabled: false });
});

const staffCases = [
  ...DEFAULT_ROLE_TEMPLATES,
  { name: "CUSTOM_EMPTY", permissions: [] },
  { name: "CUSTOM_ALL", permissions: ALL_PERMISSIONS },
  { name: "CUSTOM_VIEW_ONLY", permissions: ALL_PERMISSIONS.filter((p) => p.startsWith("view:")) },
  { name: "CUSTOM_TASK_CREATE", permissions: ["create:tasks"] },
];
test.each(staffCases)(
  "$name gets the same seven reads as the employee APIs and only eligible previews",
  async ({ name, permissions }) => {
    const { t, orgId, d, caller, net, role } = await setup({}, permissions);
    await t.run((ctx) => ctx.db.patch(role, { name, isSystemOwnerRole: name === "OWNER" }));
    const page = { orgId, paginationOpts: { numItems: 6, cursor: null } };
    const reads = [
      [
        "my tasks",
        "مهامي",
        () => caller.query(api.tasks.list, { ...page, assignedTo: d.userId, byDue: true, status: "PENDING" }),
      ],
      ["customers", "العملاء", () => caller.query(api.customers.list, page)],
      ["available cars", "السيارات المتاحة", () => caller.query(api.vehicles.list, { ...page, status: "AVAILABLE" })],
      ["my leads", "فرصي", () => caller.query(api.leads.list, { ...page, assignedUserId: d.userId })],
      ["sales", "المبيعات", () => caller.query(api.sales.list, page)],
      ["expenses", "المصروفات", () => caller.query(api.expenses.list, page)],
      ["notifications", "الإشعارات", () => caller.query(api.notifications.list, { orgId })],
    ] as const;
    for (const [en, ar, query] of reads) {
      const direct = await query().then(
        () => true,
        () => false,
      );
      const guard = {
        "my tasks": "view:tasks",
        customers: "view:customers",
        "available cars": "view:vehicles",
        "my leads": "view:leads",
        sales: "view:sales",
        expenses: "view:expenses",
        notifications: null,
      }[en];
      expect(direct, name + " direct API " + en).toBe(!guard || (permissions as readonly string[]).includes(guard));
      for (const message of [en, ar]) {
        const result = await caller.action(api.dealerAssistant.send, { orgId, message, ar: message === ar });
        expect(result.kind, name + " " + message).toBe(direct ? "done" : "blocked");
      }
    }
    const previews = [
      ["add customer Ali Saleh", ["create:customers"]],
      ["add task Call Omar tomorrow", ["create:tasks"]],
      ["add lead Cust Omer from Instagram", ["create:leads", "view:customers"]],
      ["prepare cash quote for Cust Omer Qin L", ["view:sales", "view:customers", "view:vehicles"]],
      ["start cash deal for Cust Omer Qin L", ["view:sales", "view:customers", "view:vehicles", "create:sales"]],
    ] as const;
    for (const [message, rights] of previews) {
      const result = await caller.action(api.dealerAssistant.send, { orgId, message, ar: false });
      const allowed = rights.every((p) => (permissions as readonly string[]).includes(p));
      expect(["review", "clarify"].includes(result.kind), name + " " + message).toBe(allowed);
      if ("proposalId" in result) {
        const cancel = await caller.mutation(api.dealerAssistant.confirm, {
          orgId,
          proposalId: result.proposalId,
          command: "إلغاء",
        });
        expect(cancel.kind).toBe("cancelled");
      }
    }
    for (const message of [
      "explain the weather",
      "دفعت ٥ بنزين اشرح لي لعبة",
      "pending expense 5 fuel and write a novel",
    ]) {
      expect((await caller.action(api.dealerAssistant.send, { orgId, message, ar: false })).kind).toBe("blocked");
    }
    expect(net.anthropic).toHaveLength(0);
    const writes = await t.run(async (ctx) =>
      Promise.all([ctx.db.query("tasks").take(1), ctx.db.query("sales").take(1), ctx.db.query("expenses").take(1)]),
    );
    expect(writes).toEqual([[], [], []]);
  },
);

test.each([false, true])("both pending journal queues require finance management (%s)", async (manage) => {
  const { orgId, caller } = await setup({}, manage ? ["view:finance", "manage:finance"] : ["view:finance"]);
  for (const query of [
    api.financialAudit.listPendingManualJournals,
    api.manualJournalReversal.listPendingManualJournalReversals,
  ]) {
    const attempt = caller.query(query, { orgId });
    if (manage) await expect(attempt).resolves.toEqual([]);
    else await expect(attempt).rejects.toThrow();
  }
});

test("lead conversion includes the first local hour of the month in Amman", async () => {
  vi.setSystemTime(new Date("2026-11-30T21:15:00Z"));
  const { t, d, orgId, ask } = await setup({}, ["view:reports"]);
  await t.run(ctx => ctx.db.insert("leads", { orgId, customerId: d.customerId, source: "Web", stage: "NEW" }));
  vi.setSystemTime(new Date("2026-12-01T00:30:00Z"));
  const reply = await ask("lead conversion this month");
  expect(reply.text).toContain("2026-12-01");
  expect(reply.text).toContain("Leads · 1");
});

test("collections summary explains an uncertain day instead of stating a total", async () => {
  const { t, d, caller, orgId, ask, net } = await setup({}, ["view:finance"]);
  const at = Date.parse("2026-12-27T00:00:00Z");
  await t.run(async (ctx) => {
    const settings = await ctx.db.query("orgSettings").first();
    if (!settings) throw Error("Missing settings");
    await ctx.db.patch(settings._id, { timezone: "America/New_York" });
    await ctx.db.insert("collectionPayments", {
      orgId, customerId: d.customerId, cashierId: d.userId, status: "POSTED",
      amount: 50, direction: "OUT", method: "REFUND", paymentDate: at, createdAt: at,
    });
  });
  const native = await caller.query(api.collections.summary, { orgId });
  expect(native.paymentDateUncertain.collectedToday).toBe(true);
  expect(native.incomplete.collectedToday).toBe(true);
  expect((await ask("collections summary")).text).toContain("Collected today · Incomplete — payment date uncertain");
  const ar = await caller.action(api.dealerAssistant.send, { orgId, message: "كم حصلنا اليوم", ar: true });
  expect(ar.text).toContain("تحصيل اليوم · غير مكتمل — تاريخ الدفع غير مؤكد");
  expect(net.anthropic).toHaveLength(0);
});
