/** What a task read returns, and the dealership days it is grouped by. */
import { v, ConvexError } from "convex/values";
import type { QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { PERMISSIONS, Permission, isSystemOwnerRole } from "./permissions";
import { calendarDateInTimeZone, startOfCalendarDateInZone } from "./orgBusinessDay";
import { workManagementTables } from "../schema/workManagement.schema";

export const taskRow = v.object({
  ...workManagementTables.tasks.validator.fields,
  _id: v.id("tasks"),
  _creationTime: v.number(),
  assigneeName: v.string(),
  customerName: v.union(v.string(), v.null()),
  vehicleName: v.union(v.string(), v.null()),
  canOpenLead: v.boolean(),
});

/** Adds the names a row shows. A linked record is named only for a role that may open it. */
export async function describeTasks(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  role: Doc<"roles">,
  tasks: Doc<"tasks">[],
) {
  const may = (permission: Permission) => isSystemOwnerRole(role) || role.permissions.includes(permission);
  // Many rows point at the same person or record, so each is read once.
  const reads = new Map<string, Promise<unknown>>();
  function read<T extends "users" | "customers" | "vehicles" | "leads">(id: Id<T>): Promise<Doc<T> | null> {
    let row = reads.get(id);
    if (!row) {
      row = ctx.db.get(id);
      reads.set(id, row);
    }
    return row as Promise<Doc<T> | null>;
  }
  async function linked<T extends "customers" | "vehicles" | "leads">(id: Id<T> | undefined, permission: Permission) {
    if (!id || !may(permission)) return null;
    const row = await read(id);
    return row && row.orgId === orgId && !row.isDeleted ? row : null;
  }

  return Promise.all(
    tasks.map(async (task) => {
      const assignee = await read(task.assignedTo);
      const customer = await linked(task.customerId, PERMISSIONS.VIEW_CUSTOMERS);
      const vehicle = await linked(task.vehicleId, PERMISSIONS.VIEW_VEHICLES);
      const lead = await linked(task.leadId, PERMISSIONS.VIEW_LEADS);
      return {
        ...task,
        assigneeName: assignee ? assignee.name || assignee.email : "Unknown",
        customerName: customer ? `${customer.firstName} ${customer.lastName}` : null,
        vehicleName: vehicle ? `${vehicle.year} ${vehicle.make} ${vehicle.model}` : null,
        canOpenLead: lead !== null,
      };
    })
  );
}

/**
 * The first `limit` rows of an ordered query that are not deleted. A deleted row is read and passed
 * over, so it never uses up a cap.
 */
export async function takeLive(range: AsyncIterable<Doc<"tasks">>, limit: number) {
  const live: Doc<"tasks">[] = [];
  for await (const task of range) {
    if (!task.isDeleted && live.push(task) === limit) break;
  }
  return live;
}

/** The first instant of the dealership's day that is `offset` days from the day holding `asOf`. */
export function dayStarts(timeZone: string, asOf: number) {
  if (!Number.isFinite(new Date(asOf).getTime())) throw new ConvexError("Invalid date.");
  const { year, month, day } = calendarDateInTimeZone(timeZone, asOf);
  return (offset: number) => {
    const date = new Date(Date.UTC(year, month - 1, day + offset));
    return startOfCalendarDateInZone(timeZone, {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
    });
  };
}
