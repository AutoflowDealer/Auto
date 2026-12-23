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

/**
 * Adds the names a row shows. A linked record is named only for a role that may open it. Without
 * `withRecords`, cars and leads are not read: `vehicleName` is null and `canOpenLead` false.
 */
export async function describeTasks(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  role: Doc<"roles">,
  tasks: Doc<"tasks">[],
  withRecords: boolean,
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
      const vehicle = withRecords ? await linked(task.vehicleId, PERMISSIONS.VIEW_VEHICLES) : null;
      const lead = withRecords ? await linked(task.leadId, PERMISSIONS.VIEW_LEADS) : null;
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
 * Open tasks due in [from, before), counted up to `limit`. Live rows sit in two index ranges; the
 * second reads only what the first left, so one count never reads more than `limit + 1` rows.
 */
export async function countOpenDue(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  assignedTo: Id<"users"> | undefined,
  limit: number,
  from: number,
  before?: number,
) {
  const rows = (isDeleted: false | undefined, take: number) => {
    const range = assignedTo
      ? ctx.db.query("tasks").withIndex("by_org_assignedTo_status_deleted_due", (q) => {
          const due = q
            .eq("orgId", orgId)
            .eq("assignedTo", assignedTo)
            .eq("status", "PENDING")
            .eq("isDeleted", isDeleted)
            .gte("dueDate", from);
          return before === undefined ? due : due.lt("dueDate", before);
        })
      : ctx.db.query("tasks").withIndex("by_org_status_deleted_due", (q) => {
          const due = q.eq("orgId", orgId).eq("status", "PENDING").eq("isDeleted", isDeleted).gte("dueDate", from);
          return before === undefined ? due : due.lt("dueDate", before);
        });
    return range.take(take);
  };
  const unmarked = await rows(undefined, limit + 1);
  const left = limit + 1 - unmarked.length;
  const restored = left > 0 ? await rows(false, left) : [];
  const live = unmarked.length + restored.length;
  return { count: Math.min(live, limit), capped: live > limit };
}

/**
 * The newest `limit` live tasks closed in [since, before): by `closedAt`, then creation. The two
 * ranges are read one row ahead, so they are not each read up to the limit.
 */
export async function newestClosed(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  assignedTo: Id<"users"> | undefined,
  since: number,
  before: number,
  limit: number,
) {
  const range = (isDeleted: false | undefined) => {
    const closed = assignedTo
      ? ctx.db.query("tasks").withIndex("by_org_assignedTo_deleted_closedAt", (q) =>
          q
            .eq("orgId", orgId)
            .eq("assignedTo", assignedTo)
            .eq("isDeleted", isDeleted)
            .gte("closedAt", since)
            .lt("closedAt", before)
        )
      : ctx.db.query("tasks").withIndex("by_org_deleted_closedAt", (q) =>
          q.eq("orgId", orgId).eq("isDeleted", isDeleted).gte("closedAt", since).lt("closedAt", before)
        );
    return closed.order("desc")[Symbol.asyncIterator]();
  };
  const left = range(undefined);
  const right = range(false);
  let a = await left.next();
  let b = await right.next();
  const rows: Doc<"tasks">[] = [];
  for (;;) {
    const ahead = a.done ? -1 : b.done ? 1
      : (a.value.closedAt ?? 0) - (b.value.closedAt ?? 0) || a.value._creationTime - b.value._creationTime;
    const newer = ahead > 0 ? a : b;
    if (newer.done || rows.push(newer.value) === limit) break;
    if (ahead > 0) a = await left.next();
    else b = await right.next();
  }
  await left.return?.();
  await right.return?.();
  return rows;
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
