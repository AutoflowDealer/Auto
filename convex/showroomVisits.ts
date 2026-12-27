import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { inventoryTables } from "./schema/inventory.schema";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { internal } from "./_generated/api";
import { query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internalMutation, mutation } from "./functions";
import { getOrgTimeZone } from "./utils/orgBusinessDay";
import { advanceLeadStage } from "./utils/leadStageHelpers";
import { dayStarts } from "./utils/taskRows";
import { isSystemOwnerRole, type Permission, PERMISSIONS } from "./utils/permissions";
import { requireDriveAvailability } from "./utils/testDriveAvailability";
import { assertActiveRole, canAssignDrive } from "./utils/testDriveRoles";
import { requireOrgMember, requireOwnedRow, requireTenantAuth } from "./utils/tenancy";

const access = [
  PERMISSIONS.MANAGE_TEST_DRIVES, PERMISSIONS.VIEW_VEHICLE_TEST_DRIVES,
  PERMISSIONS.VIEW_VEHICLES, PERMISSIONS.VIEW_CUSTOMERS, PERMISSIONS.VIEW_USERS, PERMISSIONS.VIEW_LEADS,
];

type Booking = Pick<Visit, "orgId" | "customerId" | "vehicleId" | "salespersonId" | "leadId" | "bookingKey"
  | "endAt" | "reminderAt" | "previousId"> & { startAt?: number };
type Visit = Doc<"showroomVisits">;

function matchesVisit(row: Visit, args: Booking, actor: Id<"users">) {
  return row.createdBy === actor && row.customerId === args.customerId && row.leadId === args.leadId &&
    row.vehicleId === args.vehicleId && row.salespersonId === args.salespersonId &&
    row.previousId === args.previousId && row.endAt === args.endAt && row.reminderAt === args.reminderAt &&
    (args.startAt === undefined ? row.walkIn : !row.walkIn && row.startAt === args.startAt);
}

async function checkPeopleAndCar(ctx: QueryCtx, args: Booking) {
  const { orgId, salespersonId } = args;
  const member = await requireOrgMember(ctx, orgId, salespersonId);
  if (!await canAssignDrive(ctx, member)) throw new ConvexError("Choose an active staff member.");
  if (args.reminderAt !== undefined) {
    const role = await ctx.db.get(member.roleId);
    if (!role || (!isSystemOwnerRole(role) && !access.every(p => role.permissions.includes(p)))) {
      throw new ConvexError("Choose a staff member who can receive visit reminders.");
    }
  }
  await checkReferences(ctx, args, true);
}

async function checkReferences(ctx: QueryCtx, { orgId, customerId, vehicleId, leadId }: Booking, forBooking = false) {
  const customer = await requireOwnedRow(ctx, orgId, "customers", customerId);
  const vehicle = await requireOwnedRow(ctx, orgId, "vehicles", vehicleId);
  if (customer.isDeleted || vehicle.isDeleted || (forBooking && vehicle.status !== "AVAILABLE")) {
    throw new ConvexError("Choose an active customer and an available vehicle.");
  }
  if (leadId) {
    const lead = await requireOwnedRow(ctx, orgId, "leads", leadId);
    if (lead.isDeleted || lead.customerId !== customerId || (lead.vehicleId && lead.vehicleId !== vehicleId)) {
      throw new ConvexError("Choose a matching lead.");
    }
  }
}

// Each write maintains disjoint half-open intervals on BOTH timelines. Only the last
// start before the requested end can overlap. Read two to skip the slot being moved.
async function checkSlot(ctx: QueryCtx, args: Booking, start: number) {
  const { orgId, vehicleId, salespersonId, previousId, endAt } = args;
  const [car, staff] = await Promise.all([
    ctx.db.query("showroomVisits").withIndex("by_org_car_slot", q => q.eq("orgId", orgId)
      .eq("vehicleId", vehicleId).gte("reservedFrom", 0).lt("reservedFrom", endAt)).order("desc").take(2),
    ctx.db.query("showroomVisits").withIndex("by_org_staff_slot", q => q.eq("orgId", orgId)
      .eq("salespersonId", salespersonId).gte("reservedFrom", 0).lt("reservedFrom", endAt)).order("desc").take(2),
  ]);
  if ([...car, ...staff].some(row => row._id !== previousId && row.endAt > start)) {
    throw new ConvexError("The car or staff member is already reserved at that time.");
  }
}

function validateTime(start: number, end: number) {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < Date.now() ||
      end <= start || !Number.isFinite(new Date(end).getTime())) {
    throw new ConvexError("Choose a valid time range.");
  }
}

export const book = mutation({
  args: {
    orgId: v.id("organizations"),
    bookingKey: v.string(),
    customerId: v.id("customers"),
    leadId: v.optional(v.id("leads")),
    vehicleId: v.id("vehicles"),
    salespersonId: v.id("users"),
    previousId: v.optional(v.id("showroomVisits")),
    startAt: v.optional(v.number()), // Walk-ins arrive at server time.
    endAt: v.number(),
    reminderAt: v.optional(v.number()),
  },
  returns: v.id("showroomVisits"),
  handler: async (ctx, args) => {
    const { orgId, bookingKey, previousId } = args;
    const { user, role } = await requireTenantAuth(ctx, orgId, access);
    assertActiveRole(role, orgId);
    if (!bookingKey.trim() || bookingKey.length > 128 || bookingKey !== bookingKey.trim()) {
      throw new ConvexError("Invalid confirmation key.");
    }
    const old = await ctx.db.query("showroomVisits").withIndex("by_org_key", q => q.eq("orgId", orgId)
      .eq("bookingKey", bookingKey)).unique();
    if (old) {
      if (!matchesVisit(old, args, user._id)) throw new ConvexError("Confirmation details changed.");
      return old._id;
    }
    const walkIn = args.startAt === undefined;
    const startAt = args.startAt ?? Date.now();
    validateTime(startAt, args.endAt);
    if (args.reminderAt !== undefined && (walkIn || !Number.isSafeInteger(args.reminderAt) ||
        args.reminderAt <= Date.now() || args.reminderAt >= startAt)) throw new ConvexError("Choose a valid reminder time.");
    await checkPeopleAndCar(ctx, args);
    const previous = previousId ? await requireOwnedRow(ctx, orgId, "showroomVisits", previousId) : null;
    if (previous && (previous.nextId || !["BOOKED", "MISSED"].includes(previous.status) ||
        previous.customerId !== args.customerId || previous.leadId !== args.leadId || walkIn)) {
      throw new ConvexError("This visit cannot be rescheduled.");
    }
    await checkSlot(ctx, args, startAt);
    const id = await ctx.db.insert("showroomVisits", {
      ...args, walkIn, startAt, reservedFrom: startAt, createdBy: user._id, status: walkIn ? "ARRIVED" : "BOOKED",
      arrivedAt: walkIn ? startAt : undefined, arrivedBy: walkIn ? user._id : undefined,
    });
    if (args.reminderAt !== undefined) {
      const reminderJob = await ctx.scheduler.runAt(args.reminderAt, internal.showroomVisits.remind, { visitId: id });
      await ctx.db.patch(id, { reminderJob });
    }
    if (previous) {
      await stopReminder(ctx, previous);
      await ctx.db.patch(previous._id, previous.status === "MISSED" ? { nextId: id } : {
        status: "RESCHEDULED", nextId: id, reservedFrom: undefined, closedBy: user._id, closedAt: Date.now(),
      });
    }
    return id;
  },
});

export const cancel = mutation({
  args: { orgId: v.id("organizations"), visitId: v.id("showroomVisits") },
  returns: v.null(),
  handler: async (ctx, { orgId, visitId }) => {
    const { user, role } = await requireTenantAuth(ctx, orgId, access);
    assertActiveRole(role, orgId);
    const row = await requireOwnedRow(ctx, orgId, "showroomVisits", visitId);
    if (row.status === "CANCELLED") return null;
    if (row.status !== "BOOKED") throw new ConvexError("Only a booking can be cancelled.");
    await stopReminder(ctx, row);
    await ctx.db.patch(visitId, {
      status: "CANCELLED", reservedFrom: undefined, closedAt: Date.now(), closedBy: user._id,
    });
    return null;
  },
});

async function stopReminder(ctx: MutationCtx, row: Visit) {
  const id = row.reminderJob;
  if (id && (await ctx.db.system.get(id))?.state.kind === "pending") await ctx.scheduler.cancel(id);
}

// The only scheduled argument is the server-created ID. A reset or purge may have removed it.
export const remind = internalMutation({
  args: { visitId: v.id("showroomVisits") },
  returns: v.null(),
  handler: async (ctx, { visitId }) => {
    const row = await ctx.db.get(visitId);
    if (!row || row.status !== "BOOKED" || !row.reminderAt || row.remindedAt ||
        Date.now() < row.reminderAt || Date.now() >= row.startAt) return null;
    const { orgId, salespersonId } = row;
    const [org, member, car, customer] = await Promise.all([
      ctx.db.get(orgId),
      ctx.db.query("memberships").withIndex("by_org_user", q => q.eq("orgId", orgId).eq("userId", salespersonId)).unique(),
      ctx.db.get(row.vehicleId),
      ctx.db.get(row.customerId),
    ]);
    if (!org || org.suspended || !member || car?.orgId !== orgId || car.isDeleted || car.status !== "AVAILABLE" ||
        customer?.orgId !== orgId || customer.isDeleted || !await canAssignDrive(ctx, member)) return null;
    const role = await ctx.db.get(member.roleId);
    if (!role || (!isSystemOwnerRole(role) && !access.every(p => role.permissions.includes(p)))) return null;
    // dispatch() fans out to external channels. No name, car or customer details in the bell.
    await ctx.db.insert("notifications", {
      orgId, userId: salespersonId, type: "showroom.reminder", category: "inventory", priority: "normal", isRead: false,
    });
    await ctx.db.patch(visitId, { remindedAt: Date.now() });
    return null;
  },
});

export const arrive = mutation({
  args: { orgId: v.id("organizations"), visitId: v.id("showroomVisits") },
  returns: v.null(),
  handler: async (ctx, { orgId, visitId }) => {
    const { user, role } = await requireTenantAuth(ctx, orgId, access);
    assertActiveRole(role, orgId);
    const row = await requireOwnedRow(ctx, orgId, "showroomVisits", visitId);
    if (row.status === "ARRIVED") return null;
    if (row.status !== "BOOKED" || Date.now() >= row.endAt) throw new ConvexError("Choose a current booking.");
    await checkPeopleAndCar(ctx, { ...row, reminderAt: undefined });
    if (Date.now() < row.startAt) await checkSlot(ctx, { ...row, previousId: visitId }, Date.now());
    await stopReminder(ctx, row);
    await ctx.db.patch(visitId, {
      status: "ARRIVED", arrivedAt: Date.now(), arrivedBy: user._id, reservedFrom: Math.min(row.startAt, Date.now()),
    });
    return null;
  },
});

export const miss = mutation({
  args: { orgId: v.id("organizations"), visitId: v.id("showroomVisits") },
  returns: v.null(),
  handler: async (ctx, { orgId, visitId }) => {
    const { user, role } = await requireTenantAuth(ctx, orgId, access);
    assertActiveRole(role, orgId);
    const row = await requireOwnedRow(ctx, orgId, "showroomVisits", visitId);
    if (row.status === "MISSED") return null;
    if (row.status !== "BOOKED" || Date.now() < row.endAt) throw new ConvexError("Choose a booking that has ended.");
    await stopReminder(ctx, row);
    await ctx.db.patch(visitId, { status: "MISSED", closedAt: Date.now(), closedBy: user._id, reservedFrom: undefined });
    return null;
  },
});

export const followUp = mutation({
  args: { orgId: v.id("organizations"), visitId: v.id("showroomVisits"), title: v.string(), dueDate: v.number() },
  returns: v.id("tasks"),
  handler: async (ctx, { orgId, visitId, title, dueDate }) => {
    const { user, role } = await requireTenantAuth(ctx, orgId, [...access, PERMISSIONS.CREATE_TASKS, PERMISSIONS.VIEW_TASKS]);
    assertActiveRole(role, orgId);
    const row = await requireOwnedRow(ctx, orgId, "showroomVisits", visitId);
    if (row.status !== "MISSED") throw new ConvexError("Choose a missed appointment.");
    if (row.taskId) {
      const task = await requireOwnedRow(ctx, orgId, "tasks", row.taskId);
      if (task.isDeleted) throw new ConvexError("The follow-up task is unavailable.");
      return row.taskId;
    }
    if (row.nextId || !title.trim() || title.length > 250 || !Number.isSafeInteger(dueDate) ||
        !Number.isFinite(new Date(dueDate).getTime()) || dueDate < Date.now()) {
      throw new ConvexError("Check this visit, task title and due date.");
    }
    const { customerId, vehicleId, leadId } = row;
    await checkReferences(ctx, row);
    const taskId = await ctx.db.insert("tasks", {
      orgId, customerId, vehicleId, leadId, assignedTo: user._id, title: title.trim(), dueDate, status: "PENDING",
    });
    await ctx.db.insert("taskHistory", { orgId, taskId, userId: user._id, action: "CREATE", details: "Created the task." });
    await ctx.db.patch(visitId, { taskId });
    return taskId;
  },
});

// A linked visit already identifies the lead. Do not advance unrelated enquiries
// by guessing from the same buyer and car. The existing drive return path stays authoritative.
export const startDrive = mutation({
  args: { orgId: v.id("organizations"), visitId: v.id("showroomVisits") },
  returns: v.id("test_drives"),
  handler: async (ctx, { orgId, visitId }) => {
    const { role } = await requireTenantAuth(ctx, orgId, access);
    assertActiveRole(role, orgId);
    const row = await requireOwnedRow(ctx, orgId, "showroomVisits", visitId);
    if (row.status !== "ARRIVED") throw new ConvexError("Choose an arrived visit.");
    if (row.testDriveId) {
      const drive = await requireOwnedRow(ctx, orgId, "test_drives", row.testDriveId);
      if (drive.isDeleted) throw new ConvexError("The drive was removed.");
      return drive._id;
    }
    if (Date.now() >= row.endAt) throw new ConvexError("The reserved time has ended.");
    await checkPeopleAndCar(ctx, { ...row, reminderAt: undefined });
    const { customerId, vehicleId, salespersonId, leadId } = row;
    await requireDriveAvailability(ctx, row);
    const testDriveId = await ctx.db.insert("test_drives", {
      orgId, customerId, vehicleId, salespersonId, startTime: Date.now(),
    });
    await ctx.db.patch(visitId, { testDriveId });
    if (leadId) await advanceLeadStage(ctx, { leadId, targetStage: "TEST_DRIVE", trigger: "Test drive logged" });
    return testDriveId;
  },
});

export const complete = mutation({
  args: { orgId: v.id("organizations"), visitId: v.id("showroomVisits"), outcome: v.string(), quoteId: v.optional(v.id("quotes")) },
  returns: v.null(),
  handler: async (ctx, { orgId, visitId, outcome, quoteId }) => {
    const { user, role } = await requireTenantAuth(ctx, orgId, quoteId ? [...access, PERMISSIONS.VIEW_SALES] : access);
    assertActiveRole(role, orgId);
    const row = await requireOwnedRow(ctx, orgId, "showroomVisits", visitId);
    if (row.status === "COMPLETED" && row.outcome === outcome.trim() && row.quoteId === quoteId) return null;
    if (row.status !== "ARRIVED") throw new ConvexError("Choose an arrived visit.");
    if (!outcome.trim() || outcome.length > 500) throw new ConvexError("Add a brief outcome.");
    if (row.testDriveId) {
      const drive = await requireOwnedRow(ctx, orgId, "test_drives", row.testDriveId);
      if (!drive.isDeleted && (drive.endTime === undefined || drive.endTime > Date.now())) {
        throw new ConvexError("Record the car's return first.");
      }
    }
    if (quoteId) {
      const quote = await requireOwnedRow(ctx, orgId, "quotes", quoteId);
      const sameCar = quote.vehicleItems?.length
        ? quote.vehicleItems.some(item => item.vehicleId === row.vehicleId)
        : quote.vehicleId === row.vehicleId;
      if (!sameCar || quote.customerId !== row.customerId || (quote.leadId && quote.leadId !== row.leadId)) {
        throw new ConvexError("Choose a matching quote.");
      }
      await checkReferences(ctx, row);
    }
    await ctx.db.patch(visitId, {
      status: "COMPLETED", closedAt: Date.now(), closedBy: user._id, outcome: outcome.trim(), quoteId, reservedFrom: undefined,
    });
    return null;
  },
});

const fields = inventoryTables.showroomVisits.validator.fields;

export const day = query({
  returns: paginationResultValidator(v.object({
    _id: v.id("showroomVisits"), startAt: fields.startAt, endAt: fields.endAt, status: fields.status,
    walkIn: fields.walkIn, customerId: fields.customerId, vehicleId: fields.vehicleId, leadId: fields.leadId,
    salespersonId: fields.salespersonId, testDriveId: fields.testDriveId, previousId: fields.previousId,
    nextId: fields.nextId, outcome: fields.outcome, arrivedAt: fields.arrivedAt, closedAt: fields.closedAt,
    quoteId: fields.quoteId, taskId: fields.taskId,
  })),
  args: { orgId: v.id("organizations"), asOf: v.number(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { orgId, asOf, paginationOpts }) => {
    const { role } = await requireTenantAuth(ctx, orgId, access);
    assertActiveRole(role, orgId);
    if (!Number.isSafeInteger(paginationOpts.numItems) || paginationOpts.numItems < 1) {
      throw new ConvexError("Invalid page size.");
    }
    const start = dayStarts(await getOrgTimeZone(ctx, orgId), asOf);
    const result = await ctx.db.query("showroomVisits").withIndex("by_org_start", q =>
      q.eq("orgId", orgId).gte("startAt", start(0)).lt("startAt", start(1)))
      .paginate({ ...paginationOpts, numItems: Math.min(paginationOpts.numItems, 100) });
    const may = (permission: Permission) => isSystemOwnerRole(role) || role.permissions.includes(permission);
    return {
      ...result,
      page: result.page.map(row => ({
        _id: row._id, startAt: row.startAt, endAt: row.endAt, status: row.status, walkIn: row.walkIn,
        customerId: row.customerId, vehicleId: row.vehicleId, leadId: row.leadId, salespersonId: row.salespersonId,
        testDriveId: row.testDriveId, previousId: row.previousId, nextId: row.nextId, outcome: row.outcome, arrivedAt: row.arrivedAt, closedAt: row.closedAt,
        quoteId: may(PERMISSIONS.VIEW_SALES) ? row.quoteId : undefined,
        taskId: may(PERMISSIONS.VIEW_TASKS) ? row.taskId : undefined,
      })),
    };
  },
});
