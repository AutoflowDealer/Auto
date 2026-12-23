import { v, ConvexError } from "convex/values";
import { MutationCtx, query } from "./_generated/server";
import { mutation } from "./functions";
import { paginationOptsValidator } from "convex/server";
import { Doc, Id } from "./_generated/dataModel";
import { requireTenantAuth, requireOwnedRow } from "./utils/tenancy";
import { PERMISSIONS } from "./utils/permissions";
import { notifyUser, getActorName } from "./utils/notifications";
import { getOrgTimeZone } from "./utils/orgBusinessDay";
import { dayStarts, describeTasks, taskRow } from "./utils/taskRows";

async function requireTaskAssignee(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  userId: Id<"users">,
) {
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_org_user", (q) =>
      q.eq("orgId", orgId).eq("userId", userId)
    )
    .unique();

  if (!membership) {
    throw new ConvexError("Assigned user is not a member of this organization.");
  }
}

async function validateTaskReferences(
  ctx: MutationCtx,
  args: {
    orgId: Id<"organizations">;
    customerId?: Id<"customers"> | null;
    leadId?: Id<"leads"> | null;
    vehicleId?: Id<"vehicles"> | null;
  },
) {
  const customerId = args.customerId ?? undefined;
  const leadId = args.leadId ?? undefined;
  const vehicleId = args.vehicleId ?? undefined;

  let customer: Doc<"customers"> | null = null;
  if (customerId) {
    customer = await ctx.db.get(customerId);
    if (!customer || customer.orgId !== args.orgId || customer.isDeleted) {
      throw new ConvexError("Customer not found.");
    }
  }

  let vehicle: Doc<"vehicles"> | null = null;
  if (vehicleId) {
    vehicle = await ctx.db.get(vehicleId);
    if (!vehicle || vehicle.orgId !== args.orgId || vehicle.isDeleted) {
      throw new ConvexError("Vehicle not found.");
    }
  }

  if (leadId) {
    const lead = await ctx.db.get(leadId);
    if (!lead || lead.orgId !== args.orgId || lead.isDeleted) {
      throw new ConvexError("Lead not found.");
    }
    if (customer && lead.customerId !== customer._id) {
      throw new ConvexError("Lead does not belong to the selected customer.");
    }
    if (vehicle && lead.vehicleId && lead.vehicleId !== vehicle._id) {
      throw new ConvexError("Lead does not belong to the selected vehicle.");
    }
  }
}

function failGenerically(name: string, error: unknown): never {
  if (error instanceof ConvexError) throw error;
  console.error(`${name} failed`, error);
  throw new ConvexError("An unexpected error occurred. Please try again later.");
}

// ─── Queries ─────────────────────────────────────────────────────────────────

/**
 * Lists all tasks for an organization.
 * Optionally filters by assigned user or status.
 * `byDue` pages one status (open tasks unless said) by due date, earliest first.
 */
export const list = query({
  args: {
    orgId: v.id("organizations"),
    assignedTo: v.optional(v.id("users")),
    status: v.optional(v.union(v.literal("PENDING"), v.literal("COMPLETED"))),
    byDue: v.optional(v.boolean()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const { role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_TASKS]);
    const { orgId, assignedTo } = args;

    const inOrder = () => {
      const status = args.status ?? "PENDING";
      return assignedTo
        ? ctx.db.query("tasks").withIndex("by_org_assignedTo_status_due", (q) =>
            q.eq("orgId", orgId).eq("assignedTo", assignedTo).eq("status", status)
          )
        : ctx.db.query("tasks").withIndex("by_org_status_due", (q) => q.eq("orgId", orgId).eq("status", status));
    };
    const asCreated = () => {
      const q = assignedTo
        ? ctx.db.query("tasks").withIndex("by_org_assignedTo", (q2) =>
            q2.eq("orgId", orgId).eq("assignedTo", assignedTo)
          )
        : ctx.db.query("tasks").withIndex("by_org", (q2) => q2.eq("orgId", orgId));
      return args.status ? q.filter((q2) => q2.eq(q2.field("status"), args.status)) : q;
    };

    const pageResult = await (args.byDue ? inOrder() : asCreated())
      .filter((q) => q.neq(q.field("isDeleted"), true))
      .paginate(args.paginationOpts);

    // Today's screen shows no car or lead, so the list without byDue does not read them.
    const page = await describeTasks(ctx, orgId, role, pageResult.page, args.byDue === true);
    return { ...pageResult, page };
  },
});

/** Each due bucket is counted up to this many; above it the bucket says it is capped. */
const COUNT_LIMIT = 500;

const bucketCount = { count: v.number(), capped: v.boolean() };

/**
 * How many open tasks are late, due on each of seven days from today, and due after them.
 * Days are the dealership's, in its saved time zone. `asOf` is the caller's current time.
 */
export const dueSummary = query({
  args: {
    orgId: v.id("organizations"),
    assignedTo: v.optional(v.id("users")),
    asOf: v.number(),
  },
  returns: v.object({
    late: v.object(bucketCount),
    days: v.array(v.object({ start: v.number(), ...bucketCount })),
    later: v.object(bucketCount),
    laterStart: v.number(),
  }),
  handler: async (ctx, args) => {
    try {
      await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_TASKS]);
      const { orgId, assignedTo } = args;
      const startOf = dayStarts(await getOrgTimeZone(ctx, orgId), args.asOf);
      const starts = [0, 1, 2, 3, 4, 5, 6, 7].map(startOf);

      const rowsDue = (isDeleted: false | undefined, limit: number, from: number, before?: number) => {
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
        return range.take(limit);
      };
      // The second range reads only what the first left, so one count never reads more than 501 rows.
      const count = async (from: number, before?: number) => {
        const unmarked = await rowsDue(undefined, COUNT_LIMIT + 1, from, before);
        const left = COUNT_LIMIT + 1 - unmarked.length;
        const restored = left > 0 ? await rowsDue(false, left, from, before) : [];
        const live = unmarked.length + restored.length;
        return { count: Math.min(live, COUNT_LIMIT), capped: live > COUNT_LIMIT };
      };

      const [late, later, ...days] = await Promise.all([
        count(Number.MIN_SAFE_INTEGER, starts[0]),
        count(starts[7]),
        ...starts.slice(0, 7).map((start, i) => count(start, starts[i + 1])),
      ]);
      return { late, days: days.map((day, i) => ({ start: starts[i], ...day })), later, laterStart: starts[7] };
    } catch (error) {
      failGenerically("tasks.dueSummary", error);
    }
  },
});

const FINISHED_LIMIT = 100;

/**
 * The newest `limit` rows of two ranges that are each newest first: by `closedAt`, then creation.
 * Holds one row ahead per range, so the two are not each read up to the limit.
 */
async function newestClosed(one: AsyncIterable<Doc<"tasks">>, other: AsyncIterable<Doc<"tasks">>, limit: number) {
  const left = one[Symbol.asyncIterator]();
  const right = other[Symbol.asyncIterator]();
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

/** Tasks completed or cancelled in the last seven days of the dealership's calendar, newest first. */
export const finished = query({
  args: {
    orgId: v.id("organizations"),
    assignedTo: v.optional(v.id("users")),
    asOf: v.number(),
  },
  returns: v.object({ rows: v.array(taskRow), capped: v.boolean() }),
  handler: async (ctx, args) => {
    try {
      const { role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_TASKS]);
      const startOf = dayStarts(await getOrgTimeZone(ctx, args.orgId), args.asOf);
      const since = startOf(-6);
      const before = startOf(1);

      const { orgId, assignedTo } = args;
      const closed = (isDeleted: false | undefined) => {
        const range = assignedTo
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
        return range.order("desc");
      };
      const live = await newestClosed(closed(undefined), closed(false), FINISHED_LIMIT + 1);

      return {
        rows: await describeTasks(ctx, orgId, role, live.slice(0, FINISHED_LIMIT), true),
        capped: live.length > FINISHED_LIMIT,
      };
    } catch (error) {
      failGenerically("tasks.finished", error);
    }
  },
});

// ─── Mutations ───────────────────────────────────────────────────────────────

export const create = mutation({
  args: {
    orgId: v.id("organizations"),
    assignedTo: v.id("users"),
    title: v.string(),
    description: v.optional(v.string()),
    dueDate: v.number(),
    status: v.union(v.literal("PENDING"), v.literal("COMPLETED"), v.literal("CANCELLED")),
    priority: v.optional(v.union(v.literal("HIGH"), v.literal("MEDIUM"), v.literal("LOW"))),
    communicationMethod: v.optional(v.union(v.literal("PHONE"), v.literal("EMAIL"), v.literal("FAX"))),
    customerId: v.optional(v.id("customers")),
    leadId: v.optional(v.id("leads")),
    vehicleId: v.optional(v.id("vehicles")),
  },
  handler: async (ctx, args) => {
    const { user } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.CREATE_TASKS]);

    await requireTaskAssignee(ctx, args.orgId, args.assignedTo);
    await validateTaskReferences(ctx, {
      orgId: args.orgId,
      customerId: args.customerId,
      leadId: args.leadId,
      vehicleId: args.vehicleId,
    });

    const taskId = await ctx.db.insert("tasks", {
      orgId: args.orgId,
      assignedTo: args.assignedTo,
      title: args.title,
      description: args.description,
      dueDate: args.dueDate,
      status: args.status,
      closedAt: args.status === "PENDING" ? undefined : Date.now(),
      priority: args.priority,
      communicationMethod: args.communicationMethod,
      customerId: args.customerId,
      leadId: args.leadId,
      vehicleId: args.vehicleId,
    });

    await ctx.db.insert("taskHistory", {
      orgId: args.orgId,
      taskId: taskId,
      userId: user._id,
      action: "CREATE",
      details: "Created the task.",
    });

    if (args.assignedTo !== user._id) {
      const actorName = await getActorName(ctx);
      await notifyUser(
        ctx,
        args.orgId,
        args.assignedTo,
        "task.assigned",
        { actorName, taskTitle: args.title },
        { link: `/${args.orgId}/tasks`, relatedTaskId: taskId }
      );
    }

    return taskId;
  },
});

export const update = mutation({
  args: {
    orgId: v.id("organizations"),
    taskId: v.id("tasks"),
    assignedTo: v.optional(v.id("users")),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    dueDate: v.optional(v.number()),
    status: v.optional(v.union(v.literal("PENDING"), v.literal("COMPLETED"), v.literal("CANCELLED"))),
    priority: v.optional(v.union(v.literal("HIGH"), v.literal("MEDIUM"), v.literal("LOW"))),
    statusNote: v.optional(v.string()),
    communicationMethod: v.optional(v.union(v.literal("PHONE"), v.literal("EMAIL"), v.literal("FAX"))),
    customerId: v.optional(v.union(v.id("customers"), v.null())),
    vehicleId: v.optional(v.union(v.id("vehicles"), v.null())),
  },
  handler: async (ctx, args) => {
    const { user } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.EDIT_TASKS]);

    const task = await ctx.db.get(args.taskId);
    if (!task || task.isDeleted || task.orgId !== args.orgId) {
      throw new ConvexError("Task not found.");
    }

    if (args.assignedTo !== undefined) {
      await requireTaskAssignee(ctx, args.orgId, args.assignedTo);
    }
    await validateTaskReferences(ctx, {
      orgId: args.orgId,
      customerId: args.customerId === undefined ? undefined : args.customerId,
      leadId: task.leadId,
      vehicleId: args.vehicleId === undefined ? undefined : args.vehicleId,
    });

    const patch: Partial<Doc<"tasks">> = {};
    let action: "UPDATE" | "RESCHEDULE" | "CANCEL" | "STATUS_CHANGE" = "UPDATE";
    let details = "Updated task details.";
    const changes: string[] = [];

    if (args.assignedTo !== undefined && args.assignedTo !== task.assignedTo) {
      patch.assignedTo = args.assignedTo;
      changes.push("Reassigned the task.");
    }
    if (args.title !== undefined && args.title !== task.title) {
      patch.title = args.title;
      changes.push("Changed title.");
    }
    if (args.description !== undefined && args.description !== task.description) {
      patch.description = args.description;
      changes.push("Updated description.");
    }
    if (args.dueDate !== undefined && args.dueDate !== task.dueDate) {
      patch.dueDate = args.dueDate;
      patch.alarmTriggered = false;
      action = "RESCHEDULE";
      details = "Rescheduled the task.";
    }
    if (args.status !== undefined && args.status !== task.status) {
      patch.status = args.status;
      patch.closedAt = args.status === "PENDING" ? undefined : Date.now();
      if (args.status === "CANCELLED") {
        action = "CANCEL";
        details = "Cancelled the task.";
      } else {
        action = "STATUS_CHANGE";
        details = `Marked task as ${args.status.toLowerCase()}.`;
        if (args.status === "PENDING") {
          patch.alarmTriggered = false;
        }
      }
    }
    if (args.statusNote !== undefined) {
      patch.statusNote = args.statusNote;
    }
    if (args.communicationMethod !== undefined && args.communicationMethod !== task.communicationMethod) {
      patch.communicationMethod = args.communicationMethod;
      changes.push(`Updated communication method to ${args.communicationMethod}.`);
    }

    if (args.customerId !== undefined) {
      patch.customerId = args.customerId === null ? undefined : args.customerId;
      changes.push(args.customerId ? "Linked customer." : "Removed customer link.");
    }

    if (args.vehicleId !== undefined) {
      patch.vehicleId = args.vehicleId === null ? undefined : args.vehicleId;
      changes.push(args.vehicleId ? "Linked vehicle." : "Removed vehicle link.");
    }

    if (Object.keys(patch).length > 0) {
      await ctx.db.patch(args.taskId, patch);

      if (action === "UPDATE" && changes.length > 0) {
        details = changes.join(" ");
      }

      await ctx.db.insert("taskHistory", {
        orgId: args.orgId,
        taskId: args.taskId,
        userId: user._id,
        action,
        details,
        note: args.statusNote,
      });

      if (args.assignedTo !== undefined && args.assignedTo !== task.assignedTo && args.assignedTo !== user._id) {
        const actorName = await getActorName(ctx);
        await notifyUser(
          ctx,
          args.orgId,
          args.assignedTo,
          "task.assigned",
          { actorName, taskTitle: patch.title ?? task.title },
          { link: `/${args.orgId}/tasks`, relatedTaskId: args.taskId }
        );
      }
    }
  },
});

/**
 * Soft deletes a task.
 *
 * Mirrors `leads.softDelete`: the row stays, `list`/`update`/`getHistory`
 * already filter it out, and an admin can restore it. The taskHistory entry is
 * appended rather than cleared so the deletion is itself answerable for.
 */
export const softDelete = mutation({
  args: {
    orgId: v.id("organizations"),
    taskId: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    try {
      const { user } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.DELETE_TASKS]);
      const identity = await ctx.auth.getUserIdentity();
      if (!identity) throw new ConvexError("Unauthenticated");

      // requireTenantAuth only proves the caller may act inside the org they
      // named — never that this row belongs to it. Without this line a member
      // of org B can delete org A's task by naming org B honestly.
      const task = await requireOwnedRow(ctx, args.orgId, "tasks", args.taskId, "Task not found.");
      if (task.isDeleted) {
        throw new ConvexError("Task not found.");
      }

      await ctx.db.patch(args.taskId, {
        isDeleted: true,
        deletedAt: Date.now(),
        deletedBy: identity.subject,
      });

      await ctx.db.insert("taskHistory", {
        orgId: args.orgId,
        taskId: args.taskId,
        userId: user._id,
        action: "DELETE",
        details: "Deleted the task.",
      });

      return null;
    } catch (error) {
      if (error instanceof ConvexError) throw error;
      console.error("tasks.softDelete failed", error);
      throw new ConvexError("An unexpected error occurred. Please try again later.");
    }
  },
});

export const getHistory = query({
  args: {
    orgId: v.id("organizations"),
    taskId: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_TASKS]);
    const task = await ctx.db.get(args.taskId);
    if (!task || task.isDeleted || task.orgId !== args.orgId) {
      throw new ConvexError("Task not found.");
    }

    const history = (await ctx.db
      .query("taskHistory")
      .withIndex("by_task", (q) => q.eq("taskId", args.taskId))
      .order("desc")
      .collect()).filter((entry) => entry.orgId === args.orgId);

    // Resolve user names
    return Promise.all(
      history.map(async (entry) => {
        const user = await ctx.db.get(entry.userId);
        return {
          ...entry,
          userName: user ? user.name : "Unknown User",
        };
      })
    );
  },
});
