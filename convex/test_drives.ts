import { v, ConvexError } from "convex/values";
import { query } from "./_generated/server";
import { mutation } from "./functions";
import { createOrgUserReader, requireOwnedRow, requireTenantAuth, requireOrgMember, sameOrgOrNull } from "./utils/tenancy";
import { actualReturn, requireDriveAvailability, requireUnlinkedDrive } from "./utils/testDriveAvailability";
import { assertActiveRole, canAssignDrive } from "./utils/testDriveRoles";
import { PERMISSIONS } from "./utils/permissions";
import { advanceLeadStageForCustomerVehicle } from "./utils/leadStageHelpers";
import { notifyUser, getActorName } from "./utils/notifications";

export const list = query({
  args: {
    orgId: v.id("organizations"),
    vehicleId: v.optional(v.id("vehicles")),
    customerId: v.optional(v.id("customers")),
  },
  handler: async (ctx, args) => {
    const { role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_SALES]);
    assertActiveRole(role, args.orgId);

    if (args.vehicleId) await requireOwnedRow(ctx, args.orgId, "vehicles", args.vehicleId);
    if (args.customerId) await requireOwnedRow(ctx, args.orgId, "customers", args.customerId);
    const readUser = createOrgUserReader(ctx, args.orgId);
    let testDrives = [];
    if (args.vehicleId) {
      testDrives = await ctx.db
        .query("test_drives")
        .withIndex("by_org_vehicle", (q) => q.eq("orgId", args.orgId).eq("vehicleId", args.vehicleId!))
        .filter((q) => q.neq(q.field("isDeleted"), true)).collect();
    } else if (args.customerId) {
      testDrives = await ctx.db
        .query("test_drives")
        .withIndex("by_org_customer", (q) => q.eq("orgId", args.orgId).eq("customerId", args.customerId!))
        .filter((q) => q.neq(q.field("isDeleted"), true)).collect();
    } else {
      testDrives = await ctx.db
        .query("test_drives")
        .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
        .filter((q) => q.neq(q.field("isDeleted"), true)).collect();
    }

    // Hydrate
    return await Promise.all(
      testDrives.map(async (td) => {
        const vehicle = sameOrgOrNull(await ctx.db.get(td.vehicleId), args.orgId);
        const customer = sameOrgOrNull(await ctx.db.get(td.customerId), args.orgId);
        const salesperson = await readUser(td.salespersonId);
        
        return {
          ...td,
          endTime: actualReturn(td.endTime),
          vehicleSummary: vehicle ? `${vehicle.year} ${vehicle.make} ${vehicle.model}` : "Unknown",
          customerName: customer ? `${customer.firstName} ${customer.lastName}` : "Unknown",
          salespersonName: salesperson?.name ?? salesperson?.email ?? "Unknown",
        };
      })
    );
  },
});

export const create = mutation({
  args: {
    orgId: v.id("organizations"),
    vehicleId: v.id("vehicles"),
    customerId: v.id("customers"),
    salespersonId: v.id("users"),
    startTime: v.optional(v.number()),
    demoPlateNumber: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.MANAGE_TEST_DRIVES]);
    assertActiveRole(role, args.orgId);
    
    const startTime = args.startTime ?? Date.now();
    if (!Number.isFinite(startTime) || startTime > Date.now()) throw new ConvexError("Choose a valid start time.");
    const vehicle = await requireOwnedRow(ctx, args.orgId, "vehicles", args.vehicleId);
    if (vehicle.isDeleted) throw new ConvexError("Vehicle not found");
    
    const customer = await requireOwnedRow(ctx, args.orgId, "customers", args.customerId);
    if (customer.isDeleted) throw new ConvexError("Customer not found");

    // Notifications may only go to an active colleague in this dealership.
    const seller = await requireOrgMember(ctx, args.orgId, args.salespersonId);
    if (!await canAssignDrive(ctx, seller)) throw new ConvexError("Salesperson is not a member of this organization.");

    await requireDriveAvailability(ctx, args);
    const testDriveId = await ctx.db.insert("test_drives", {
      orgId: args.orgId,
      vehicleId: args.vehicleId,
      customerId: args.customerId,
      salespersonId: args.salespersonId,
      startTime,
      demoPlateNumber: args.demoPlateNumber,
      notes: args.notes,
    });

    await advanceLeadStageForCustomerVehicle(ctx, {
      orgId: args.orgId,
      customerId: args.customerId,
      vehicleId: args.vehicleId,
      targetStage: "TEST_DRIVE",
    });

    const actorName = await getActorName(ctx);
    await notifyUser(
      ctx,
      args.orgId,
      args.salespersonId,
      "test_drive.scheduled",
      { actorName, vehicleLabel: `${vehicle.year} ${vehicle.make} ${vehicle.model}` },
      { link: `/${args.orgId}/vehicles?highlightId=${args.vehicleId}` }
    );

    return testDriveId;
  },
});

export const complete = mutation({
  args: {
    orgId: v.id("organizations"),
    testDriveId: v.id("test_drives"),
    endTime: v.optional(v.number()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.MANAGE_TEST_DRIVES]);
    assertActiveRole(role, args.orgId);
    
    const td = await requireOwnedRow(ctx, args.orgId, "test_drives", args.testDriveId);
    if (td.isDeleted) throw new ConvexError("Test drive not found");

    // A legacy future timestamp is not a return. Permit recording the actual return once.
    if (actualReturn(td.endTime) !== undefined) {
      if ((args.endTime === undefined || args.endTime === td.endTime) && (args.notes === undefined || args.notes === td.notes)) return;
      throw new ConvexError("This test drive has already been completed.");
    }
    const endTime = args.endTime ?? Date.now();
    if (!Number.isFinite(endTime) || endTime < td.startTime || endTime > Date.now()) {
      throw new ConvexError("Choose a valid return time.");
    }
    await ctx.db.patch(args.testDriveId, {
      endTime,
      notes: args.notes !== undefined ? args.notes : td.notes,
    });

    const vehicle = sameOrgOrNull(await ctx.db.get(td.vehicleId), args.orgId);
    // `create` now validates the salesperson, but rows written before it did may
    // still carry a foreign user id — and this notifies whoever is stored. Skip
    // the notification rather than throw: the completion itself is legitimate and
    // must not be blocked by bad historical data.
    const salespersonMembership = await ctx.db
      .query("memberships")
      .withIndex("by_org_user", (q) => q.eq("orgId", args.orgId).eq("userId", td.salespersonId))
      .unique();
    if (!vehicle || vehicle.isDeleted || !await canAssignDrive(ctx, salespersonMembership)) return;
    await notifyUser(
      ctx,
      args.orgId,
      td.salespersonId,
      "test_drive.completed",
      { vehicleLabel: `${vehicle.year} ${vehicle.make} ${vehicle.model}` },
      { link: `/${args.orgId}/vehicles?highlightId=${td.vehicleId}` }
    );
  },
});

// TODO: Add admin recovery endpoint if needed
export const remove = mutation({
  args: {
    orgId: v.id("organizations"),
    testDriveId: v.id("test_drives"),
  },
  handler: async (ctx, args) => {
    const { role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.DELETE_SALES]);
    assertActiveRole(role, args.orgId);
    
    const td = await requireOwnedRow(ctx, args.orgId, "test_drives", args.testDriveId);
    if (td.isDeleted) throw new ConvexError("Test drive not found");

    await requireUnlinkedDrive(ctx, args.orgId, args.testDriveId);
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Unauthenticated");
    await ctx.db.patch(args.testDriveId, {
      isDeleted: true,
      deletedAt: Date.now(),
      deletedBy: identity.subject
    });
  },
});
