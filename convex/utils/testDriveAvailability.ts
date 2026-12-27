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
export async function requireDriveAvailability(ctx: QueryCtx, { orgId, vehicleId, salespersonId }: Assignment, visitId?: Id<"showroomVisits">) {
  // A standalone start or restore must not displace a reserved car or employee.
  // Booking times are integral milliseconds, so [now, now + 1) tests this instant.
  const now = Date.now();
  await checkSlot(ctx, { orgId, vehicleId, salespersonId, previousId: visitId, endAt: now + 1 }, now);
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

// Each write maintains disjoint half-open intervals on BOTH timelines. Only the last
// start before the requested end can overlap. Read two to skip the slot being moved.
export async function checkSlot(ctx: QueryCtx, args: Assignment & { previousId?: Id<"showroomVisits">; endAt: number }, start: number) {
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

export function validateTime(start: number, end: number) {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < Date.now() ||
      end <= start || !Number.isFinite(new Date(end).getTime())) {
    throw new ConvexError("Choose a valid time range.");
  }
}

export function actualReturn(endTime?: number) {
  return endTime !== undefined && endTime <= Date.now() ? endTime : undefined;
}
