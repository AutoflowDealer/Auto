// SCRUM-1207: which notifications still ask their reader for something, and clearing away what was read.
import { describe, expect, test, vi } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { PERMISSIONS } from "./utils/permissions";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

type Row = { type?: string; isRead?: boolean; isArchived?: boolean; relatedRequestId?: Id<"vehicleStatusRequests">; relatedTaskId?: Id<"tasks"> };

async function setup(permissions: string[] = ["edit:vehicles", "view:tasks", "edit:tasks"]) {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  const ids = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Org", createdAt: 1 });
    const otherOrgId = await ctx.db.insert("organizations", { name: "Other", createdAt: 1 });
    const userId = await ctx.db.insert("users", { clerkId: "me", email: "me@test.com" });
    const otherUserId = await ctx.db.insert("users", { clerkId: "them", email: "them@test.com" });
    const roleId = await ctx.db.insert("roles", { orgId, name: "R", permissions });
    await ctx.db.insert("memberships", { orgId, userId, roleId });
    const vehicleId = await ctx.db.insert("vehicles", {
      orgId, vin: "V1", make: "Kia", model: "Rio", year: 2020, color: "w", mileage: 1,
      sellingPrice: 1, fuelType: "Gasoline", transmission: "Automatic", status: "AVAILABLE", createdAt: 1,
    });
    return { orgId, otherOrgId, userId, otherUserId, roleId, vehicleId };
  });
  const request = (status: "PENDING" | "APPROVED", orgId = ids.orgId) =>
    t.run((ctx) => ctx.db.insert("vehicleStatusRequests", {
      orgId, vehicleId: ids.vehicleId, requestedBy: ids.otherUserId, requestedStatus: "SOLD", status, createdAt: 1,
    }));
  const task = (patch: { status?: "PENDING" | "COMPLETED"; assignedTo?: Id<"users">; isDeleted?: boolean } = {}) =>
    t.run((ctx) => ctx.db.insert("tasks", {
      orgId: ids.orgId, assignedTo: ids.userId, title: "Call", dueDate: 1, status: "PENDING", ...patch,
    }));
  const notify = (row: Row) =>
    t.run((ctx) => ctx.db.insert("notifications", { orgId: ids.orgId, userId: ids.userId, isRead: false, ...row }));
  const as = t.withIdentity({ subject: "me" });
  const page = async (showArchived = false) =>
    (await as.query(api.notifications.listPage, { orgId: ids.orgId, showArchived, paginationOpts: { numItems: 50, cursor: null } })).page;
  return { t, as, ...ids, request, task, notify, page };
}

const ASK = "vehicle.status_request_created";

describe("needsAction", () => {
  test("is true while the request waits and false once anyone has settled it", async () => {
    const s = await setup();
    const requestId = await s.request("PENDING");
    await s.notify({ type: ASK, relatedRequestId: requestId });
    expect((await s.page())[0].needsAction).toBe(true);
    await s.t.run((ctx) => ctx.db.patch(requestId, { status: "APPROVED" }));
    expect((await s.page())[0].needsAction).toBe(false);
  });

  test("is absent for a reader who may not act, even while the request waits", async () => {
    const s = await setup(["view:vehicles"]);
    await s.notify({ type: ASK, relatedRequestId: await s.request("PENDING") });
    expect(await s.page()).toEqual([expect.not.objectContaining({ needsAction: expect.anything() })]);
  });

  test("is absent for another organization's request", async () => {
    const s = await setup();
    await s.notify({ type: ASK, relatedRequestId: await s.request("PENDING", s.otherOrgId) });
    expect((await s.page())[0]).not.toHaveProperty("needsAction");
  });

  test("is false when the request no longer exists", async () => {
    const s = await setup();
    const requestId = await s.request("PENDING");
    await s.notify({ type: ASK, relatedRequestId: requestId });
    await s.t.run((ctx) => ctx.db.delete(requestId));
    expect((await s.page())[0].needsAction).toBe(false);
  });

  test("is absent on old rows without a reference and on rows that only inform", async () => {
    const s = await setup();
    await s.notify({ type: ASK });
    await s.notify({ type: "lead.created", relatedRequestId: await s.request("PENDING") });
    await s.notify({});
    for (const row of await s.page()) expect(row).not.toHaveProperty("needsAction");
  });

  test("a requester is not asked to decide their own collection approval", async () => {
    const s = await setup(["approve:requests"]);
    const requestId = await s.t.run(async (ctx) => {
      const customerId = await ctx.db.insert("customers", { orgId: s.orgId, firstName: "A", lastName: "B", createdAt: 1 });
      const receivableId = await ctx.db.insert("receivables", {
        orgId: s.orgId, customerId, sourceType: "RESERVATION_PAYMENT", title: "R", originalAmount: 1,
        outstandingAmount: 1, status: "OPEN", dueDate: 1, createdBy: s.userId, createdAt: 1, updatedAt: 1,
      } as never);
      return await ctx.db.insert("collectionApprovalRequests", {
        orgId: s.orgId, receivableId, customerId, requestedBy: s.userId, requestType: "RESCHEDULE",
        status: "PENDING", reason: "x", createdAt: 1, updatedAt: 1,
      });
    });
    await s.notify({ type: "collection.approval_requested", relatedRequestId: requestId as never });
    expect((await s.page())[0].needsAction).toBe(false);
    await s.t.run((ctx) => ctx.db.patch(requestId, { requestedBy: s.otherUserId }));
    expect((await s.page())[0].needsAction).toBe(true);
  });

  test.each([
    ["my waiting task", {}, true],
    ["a finished task", { status: "COMPLETED" as const }, false],
    ["a removed task", { isDeleted: true }, false],
  ])("a task notification for %s, old rows included", async (_name, patch, expected) => {
    const s = await setup();
    await s.notify({ type: "task.assigned", relatedTaskId: await s.task(patch) });
    expect((await s.page())[0].needsAction).toBe(expected);
  });

  test("a task since given to someone else asks nothing of the old assignee", async () => {
    const s = await setup();
    await s.notify({ type: "task.due_soon", relatedTaskId: await s.task({ assignedTo: s.otherUserId }) });
    expect((await s.page())[0].needsAction).toBe(false);
  });
});

describe("what the reader is handed", () => {
  test("someone who may see tasks but not edit them is not asked to act on one", async () => {
    const s = await setup(["view:tasks"]);
    await s.notify({ type: "task.assigned", relatedTaskId: await s.task() });
    expect((await s.page())[0]).not.toHaveProperty("needsAction");
  });

  test("neither the bell nor the page carries the request id", async () => {
    const s = await setup();
    await s.notify({ type: ASK, relatedRequestId: await s.request("PENDING") });
    const [fromPage] = await s.page();
    const [fromBell] = await s.as.query(api.notifications.list, { orgId: s.orgId });
    expect(fromPage).toMatchObject({ type: ASK, needsAction: true });
    for (const row of [fromPage, fromBell]) expect(row).not.toHaveProperty("relatedRequestId");
  });

  test("archived rows ask nothing", async () => {
    const s = await setup();
    await s.notify({ type: ASK, relatedRequestId: await s.request("PENDING"), isArchived: true });
    const [row] = await s.page(true);
    expect(row).not.toHaveProperty("needsAction");
    expect(row).not.toHaveProperty("relatedRequestId");
  });
});

type Setup = Awaited<ReturnType<typeof setup>>;

/** A waiting record of the given table, raised by somebody else. */
function waiting(s: Setup, table: "profitApprovalRequests" | "collectionApprovalRequests" | "depositRequests" | "vehicleEdits") {
  return s.t.run(async (ctx) => {
    const base = { orgId: s.orgId, status: "PENDING" as const };
    const customerId = await ctx.db.insert("customers", { orgId: s.orgId, firstName: "A", lastName: "B", createdAt: 1 });
    if (table === "vehicleEdits") {
      return await ctx.db.insert(table, { ...base, requestedBy: s.otherUserId, type: "UPDATE", payload: {}, createdAt: 1 });
    }
    if (table === "profitApprovalRequests") {
      return await ctx.db.insert(table, {
        ...base, vehicleId: s.vehicleId, requestedProfit: 1, minimumProfit: 2, salespersonId: s.otherUserId, createdAt: 1,
      });
    }
    if (table === "collectionApprovalRequests") {
      const receivableId = await ctx.db.insert("receivables", {
        orgId: s.orgId, customerId, sourceType: "RESERVATION_PAYMENT", title: "R", originalAmount: 1,
        outstandingAmount: 1, status: "OPEN", dueDate: 1, createdBy: s.userId, createdAt: 1, updatedAt: 1,
      } as never);
      return await ctx.db.insert(table, {
        ...base, receivableId, customerId, requestedBy: s.otherUserId, requestType: "RESCHEDULE",
        reason: "x", createdAt: 1, updatedAt: 1,
      });
    }
    const quoteId = await ctx.db.insert("quotes", {
      orgId: s.orgId, customerId, vehicleId: s.vehicleId, vehiclePrice: 1, downPayment: 0, termMonths: 0,
      status: "ACCEPTED", createdBy: s.otherUserId, createdAt: 1,
    });
    return await ctx.db.insert("depositRequests", {
      ...base, quoteId, customerId, vehicleId: s.vehicleId, amount: 1, amountMinor: 1000, currency: "JOD",
      requestedBy: s.otherUserId, requestedAt: 1, idempotencyKey: "k",
    });
  });
}

const asks = (s: Setup, type: string): Promise<Row> => {
  if (type.startsWith("task.")) return s.task().then((relatedTaskId) => ({ type, relatedTaskId }));
  const record = type === ASK ? s.request("PENDING")
    : type === "approval.requested" ? waiting(s, "profitApprovalRequests")
    : type === "collection.approval_requested" ? waiting(s, "collectionApprovalRequests")
    : type === "depositRequest.created" ? waiting(s, "depositRequests")
    : waiting(s, "vehicleEdits");
  return record.then((id) => ({ type, relatedRequestId: id as Row["relatedRequestId"] }));
};

// The financial reset keeps notifications and deletes these records (ACCEPTED_SURVIVING_POINTERS).
describe("a notification that outlives its record", () => {
  test.each(["approval.requested", "collection.approval_requested", "depositRequest.created", ASK, "vehicle.update_requested"])(
    "%s asks nothing once the record is gone",
    async (type) => {
      const s = await setup(["approve:requests", "confirm:finance_disbursement", "edit:vehicles"]);
      const row = await asks(s, type);
      await s.notify(row);
      expect((await s.page())[0].needsAction).toBe(true);
      await s.t.run((ctx) => ctx.db.delete(row.relatedRequestId!));
      expect((await s.page())[0]).toMatchObject({ type, needsAction: false });
    }
  );
});

describe("each asking type needs its own permission", () => {
  test.each([
    ["approval.requested", ["approve:requests"]],
    ["collection.approval_requested", ["approve:requests"]],
    ["depositRequest.created", ["confirm:finance_disbursement"]],
    [ASK, ["edit:vehicles"]],
    ["vehicle.create_requested", ["edit:vehicles"]],
    ["vehicle.update_requested", ["edit:vehicles"]],
    ["task.assigned", ["view:tasks", "edit:tasks"]],
    ["task.due_soon", ["view:tasks", "edit:tasks"]],
  ])("%s is asked with %j and with nothing short of it", async (type, needed) => {
    const readWith = async (permissions: string[]) => {
      const s = await setup(permissions);
      await s.notify(await asks(s, type));
      return (await s.page())[0];
    };
    expect(await readWith(needed)).toMatchObject({ type, needsAction: true });
    for (const missing of needed) {
      const others = Object.values(PERMISSIONS).filter((permission) => permission !== missing);
      expect(await readWith(others), `without ${missing}`).not.toHaveProperty("needsAction");
    }
  });
});

describe("the request mutations record which request they ask about", () => {
  test("a manager is asked to act on each one", async () => {
    const s = await setup(["manage:users", "approve:requests", "edit:vehicles", "manage:finance"]);
    const receivableId = await s.t.run(async (ctx) => {
      await ctx.db.insert("subscriptions", { orgId: s.orgId, plan: "professional", status: "active", createdAt: 1, updatedAt: 1 });
      const salesRole = await ctx.db.insert("roles", {
        orgId: s.orgId, name: "S", permissions: ["view:vehicles", "edit:vehicles:request", "create:vehicles:request", "manage:finance"],
      });
      await ctx.db.insert("memberships", { orgId: s.orgId, userId: s.otherUserId, roleId: salesRole });
      await ctx.db.patch(s.vehicleId, { minimumProfit: 5000, sellingPrice: 15000 });
      const customerId = await ctx.db.insert("customers", { orgId: s.orgId, firstName: "A", lastName: "B", createdAt: 1 });
      return await ctx.db.insert("receivables", {
        orgId: s.orgId, customerId, sourceType: "RESERVATION_PAYMENT", title: "R", originalAmount: 100,
        outstandingAmount: 100, status: "OPEN", dueDate: 1, createdBy: s.userId, createdAt: 1, updatedAt: 1,
      } as never);
    });
    const sales = s.t.withIdentity({ subject: "them" });
    const { orgId, vehicleId } = s;
    await sales.mutation(api.vehicleRequests.create, { orgId, vehicleId, requestedStatus: "IN_REPAIR" });
    await sales.mutation(api.vehicleEdits.requestCreate, { orgId, payload: { vin: "NEW1", make: "Kia", model: "Rio", sourceType: "STOCK" } });
    await sales.mutation(api.vehicleEdits.requestUpdate, { orgId, vehicleId, payload: { color: "Red" } });
    await sales.mutation(api.approvals.requestProfitApproval, { orgId, vehicleId, salePrice: 15000 });
    await sales.mutation(api.collections.requestApproval, {
      orgId, receivableId, requestType: "RESCHEDULE", requestedDueDate: Date.now() + 1000, reason: "later",
    });
    const rows = await s.page();
    expect(rows.map((row) => [row.type, row.needsAction]).sort()).toEqual([
      ["approval.requested", true],
      ["collection.approval_requested", true],
      ["vehicle.create_requested", true],
      ["vehicle.status_request_created", true],
      ["vehicle.update_requested", true],
    ]);
  });
});

describe("archiveRead", () => {
  test("archives what was read and leaves the unread, other people's and other organizations' rows", async () => {
    const s = await setup();
    const read = await s.notify({ isRead: true });
    const unread = await s.notify({});
    const [theirs, elsewhere] = await s.t.run(async (ctx) => [
      await ctx.db.insert("notifications", { orgId: s.orgId, userId: s.otherUserId, isRead: true }),
      await ctx.db.insert("notifications", { orgId: s.otherOrgId, userId: s.userId, isRead: true }),
    ]);
    expect(await s.as.mutation(api.notifications.archiveRead, { orgId: s.orgId })).toEqual({ archived: 1, hasMore: false });
    await s.t.run(async (ctx) => {
      expect(await ctx.db.get(read)).toMatchObject({ isArchived: true, archivedAt: expect.any(Number) });
      for (const id of [unread, theirs, elsewhere]) expect((await ctx.db.get(id))?.isArchived).toBeUndefined();
    });
  });

  test("an empty list is fine", async () => {
    const s = await setup();
    expect(await s.as.mutation(api.notifications.archiveRead, { orgId: s.orgId })).toEqual({ archived: 0, hasMore: false });
  });

  test("over one batch it says more remain and finishes by itself", async () => {
    vi.useFakeTimers();
    const s = await setup();
    for (let i = 0; i < 501; i++) await s.notify({ isRead: true });
    expect(await s.as.mutation(api.notifications.archiveRead, { orgId: s.orgId })).toEqual({ archived: 500, hasMore: true });
    await s.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await s.page()).toHaveLength(0);
    expect(await s.page(true)).not.toHaveLength(0);
    vi.useRealTimers();
  });

  test("an unread row beyond the first batch stays where it is", async () => {
    vi.useFakeTimers();
    const s = await setup();
    for (let i = 0; i < 500; i++) await s.notify({ isRead: true });
    const unread = await s.notify({});
    await s.notify({ isRead: true });
    await s.as.mutation(api.notifications.archiveRead, { orgId: s.orgId });
    await s.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await s.page()).map((row) => row._id)).toEqual([unread]);
    vi.useRealTimers();
  });

  test("a non-member is refused", async () => {
    const s = await setup();
    await expect(s.as.mutation(api.notifications.archiveRead, { orgId: s.otherOrgId })).rejects.toThrow();
  });
});
