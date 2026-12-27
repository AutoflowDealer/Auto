import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

type Assignment = {
  orgId: Id<"organizations">;
  vehicleId: Id<"vehicles">;
  salespersonId: Id<"users">;
};

// A reservation can end without a car returning. Both issuers read these ranges in
// the same transaction as the insert. Include older rows with a future return time.
export async function requireDriveAvailability(ctx: QueryCtx, { orgId, vehicleId, salespersonId }: Assignment) {
  for (const deleted of [undefined, false] as const) {
    const car = () => ctx.db.query("test_drives").withIndex("by_org_car_return", q =>
      q.eq("orgId", orgId).eq("vehicleId", vehicleId).eq("isDeleted", deleted));
    const staff = () => ctx.db.query("test_drives").withIndex("by_org_staff_return", q =>
      q.eq("orgId", orgId).eq("salespersonId", salespersonId).eq("isDeleted", deleted));
    // Missing end times sort first, and any future end times sort last.
    const bounds = await Promise.all([car().first(), staff().first(), car().order("desc").first(), staff().order("desc").first()]);
    if (bounds.some(drive => drive && (drive.endTime === undefined || drive.endTime > Date.now()))) {
      throw new ConvexError("This car or staff member has an outstanding drive. Record the return first.");
    }
  }
}

export async function requireUnlinkedDrive(ctx: QueryCtx, orgId: Id<"organizations">, testDriveId: Id<"test_drives">) {
  const visit = await ctx.db.query("showroomVisits").withIndex("by_org_drive", q =>
    q.eq("orgId", orgId).eq("testDriveId", testDriveId)).first();
  if (visit) throw new ConvexError("This drive is part of a showroom visit and cannot be removed.");
}
