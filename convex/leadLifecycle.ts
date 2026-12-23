import { v, ConvexError } from "convex/values";
import { mutation } from "./functions";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireOrgMember, requireOwnedRow, requireTenantAuth } from "./utils/tenancy";
import { PERMISSIONS } from "./utils/permissions";
import { notifyManagers, notifyUser, getActorName } from "./utils/notifications";
import { checkTenantWriteLimit } from "./rateLimit";
import { describeLeadFieldValue, recordLeadActivity, recordLeadFieldChanges } from "./utils/leadActivity";
import { leadLostReason } from "./schema/customerPipeline.schema";

/**
 * Closing a lead as lost, and bringing a lost or removed lead back.
 * Who may do what: docs/adr/2026-12-22-scrum1207-lead-waiting-lost-and-return.md
 */

const NOT_FOUND = "Lead not found in this organization.";

/** Call after the handler's own permission check. */
async function loadLeadForChange(ctx: MutationCtx, orgId: Id<"organizations">, leadId: Id<"leads">) {
  const limit = await checkTenantWriteLimit(ctx, "create", orgId);
  if (!limit.ok) {
    throw new ConvexError(`Rate limit exceeded. Try again in ${Math.ceil(limit.retryAfter / 1000)}s`);
  }
  return requireOwnedRow(ctx, orgId, "leads", leadId, NOT_FOUND);
}

async function notifyLeadChanged(
  ctx: MutationCtx,
  lead: Doc<"leads">,
  newAssigneeId?: Id<"users">
) {
  const actorName = await getActorName(ctx);
  const link = `/${lead.orgId}/leads?highlightId=${lead._id}`;
  await notifyManagers(ctx, lead.orgId, "lead.updated", { actorName }, { link });
  if (newAssigneeId) {
    await notifyUser(ctx, lead.orgId, newAssigneeId, "lead.assigned", { actorName }, { link });
  }
}

const stands = (sale: Doc<"sales">) => !sale.isDeleted && sale.status !== "CANCELLED";

/** A sale that is not cancelled: the lead's own, or one of its customer and car that names no lead. */
async function hasSale(ctx: MutationCtx, lead: Doc<"leads">) {
  // Read one at a time, stopping at the first that counts: one lead's or one customer's sales.
  const own = ctx.db.query("sales").withIndex("by_lead", (q) => q.eq("leadId", lead._id));
  for await (const sale of own) {
    if (sale.orgId === lead.orgId && stands(sale)) return true;
  }
  if (!lead.vehicleId) return false;

  // Same fallback as `leads.getLinkedSale`, for sales recorded without a lead.
  const unlinked = ctx.db
    .query("sales")
    .withIndex("by_org_customer", (q) => q.eq("orgId", lead.orgId).eq("customerId", lead.customerId));
  for await (const sale of unlinked) {
    if (sale.leadId === undefined && sale.vehicleId === lead.vehicleId && stands(sale)) return true;
  }
  return false;
}

function membershipOf(ctx: MutationCtx, orgId: Id<"organizations">, userId: Id<"users">) {
  return ctx.db
    .query("memberships")
    .withIndex("by_org_user", (q) => q.eq("orgId", orgId).eq("userId", userId))
    .unique();
}

/** For someone with no membership here: a membership anywhere means another organisation's person. */
async function worksElsewhere(ctx: MutationCtx, userId: Id<"users">) {
  const any = await ctx.db
    .query("memberships")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .first();
  return any !== null;
}

/** False for a deleted or disabled account, whose memberships are kept (users.deleteUser). */
async function canSignIn(ctx: MutationCtx, userId: Id<"users">) {
  const account = await ctx.db.get(userId);
  return account !== null && !account.disabled;
}

export const markLost = mutation({
  args: { orgId: v.id("organizations"), leadId: v.id("leads"), reason: leadLostReason },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { user } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.EDIT_LEADS]);
    const lead = await loadLeadForChange(ctx, args.orgId, args.leadId);
    if (lead.isDeleted) throw new ConvexError(NOT_FOUND);
    if (lead.stage === "WON") throw new ConvexError("This lead already bought.");

    const now = Date.now();
    const alreadyLost = lead.stage === "LOST";
    if (alreadyLost && lead.lostReason === args.reason) return null;
    await ctx.db.patch(lead._id, {
      stage: "LOST",
      lostReason: args.reason,
      // A reason added to an already lost lead does not re-date the loss.
      lostAt: alreadyLost ? lead.lostAt : now,
      updatedAt: now,
      updatedBy: user._id,
    });
    await recordLeadActivity(ctx, {
      orgId: args.orgId,
      leadId: lead._id,
      actorUserId: user._id,
      ...(alreadyLost
        ? { action: "UPDATED" as const, field: "lostReason", fromValue: lead.lostReason, toValue: args.reason }
        : {
            action: "STAGE_CHANGED" as const,
            field: "stage",
            fromValue: lead.stage,
            toValue: "LOST",
            note: args.reason,
          }),
    });
    await notifyLeadChanged(ctx, lead);
    return null;
  },
});

export const bringBack = mutation({
  args: {
    orgId: v.id("organizations"),
    leadId: v.id("leads"),
    /** What the caller saw: a removed lead to restore, or a lost lead to reopen. */
    action: v.union(v.literal("restore"), v.literal("reopen")),
    assignedUserId: v.optional(v.id("users")),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { user } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.EDIT_LEADS]);
    const lead = await loadLeadForChange(ctx, args.orgId, args.leadId);
    // The caller names the step, so a repeat from a stale screen cannot go on to the next one:
    // a removed lost lead is restored as lost, and reopening it is its own call.
    const reopen = args.action === "reopen";
    if (reopen) {
      if (lead.isDeleted) throw new ConvexError("This lead was removed. Restore it first.");
      if (lead.stage !== "LOST") throw new ConvexError("This lead is not lost.");
    } else {
      // Undoing a removal takes the same authority as removing.
      await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.DELETE_LEADS]);
      if (!lead.isDeleted) throw new ConvexError("This lead is already on the list.");
    }
    // A closed lead keeps its salesperson and car, for the reports.
    const open = reopen || (lead.stage !== "WON" && lead.stage !== "LOST");

    const customer = await ctx.db.get(lead.customerId);
    if (!customer || customer.orgId !== args.orgId || customer.isDeleted) {
      throw new ConvexError("The customer of this lead was removed.");
    }
    if (reopen && (await hasSale(ctx, lead))) {
      throw new ConvexError("This lead already has a sale recorded.");
    }

    const { assignedUserId } = args;
    if (!open && assignedUserId && assignedUserId !== lead.assignedUserId) {
      throw new ConvexError("A closed lead keeps its salesperson.");
    }
    if (assignedUserId) {
      await requireOrgMember(ctx, args.orgId, assignedUserId);
      if (!(await canSignIn(ctx, assignedUserId))) {
        throw new ConvexError("Salesperson is not a member of this organization.");
      }
    }
    const newAssigneeId = assignedUserId !== lead.assignedUserId ? assignedUserId : undefined;

    // Another organisation's salesperson or car never comes back. An open lead also
    // drops someone who left and a car that was removed.
    const previousId = lead.assignedUserId;
    const previous = previousId ? await membershipOf(ctx, args.orgId, previousId) : null;
    let assigneeGone = false;
    if (!assignedUserId && previousId) {
      assigneeGone =
        (!previous && (await worksElsewhere(ctx, previousId))) ||
        (open && (!previous || Boolean(previous.offboardingStatus) || !(await canSignIn(ctx, previousId))));
    }
    const car = lead.vehicleId ? await ctx.db.get(lead.vehicleId) : null;
    const ownCar = car?.orgId === args.orgId ? car : null;
    const carRemoved = lead.vehicleId !== undefined && (!ownCar || (open && ownCar.isDeleted));

    const patch = {
      ...(reopen ? { stage: "CONTACTED" as const, lostReason: undefined, lostAt: undefined } : {}),
      ...(newAssigneeId ? { assignedUserId: newAssigneeId } : {}),
      ...(assigneeGone ? { assignedUserId: undefined } : {}),
      ...(carRemoved ? { vehicleId: undefined } : {}),
    };
    await recordLeadActivity(ctx, {
      orgId: args.orgId,
      leadId: lead._id,
      action: "RESTORED",
      actorUserId: user._id,
    });
    // The salesperson and car rows are written here: a name is shown only when it is this organisation's.
    await recordLeadFieldChanges(ctx, {
      orgId: args.orgId,
      leadId: lead._id,
      before: lead,
      patch: reopen ? { stage: "CONTACTED" } : {},
      actorUserId: user._id,
    });
    const row = { orgId: args.orgId, leadId: lead._id, actorUserId: user._id };
    if (newAssigneeId || assigneeGone) {
      const previousName = previous
        ? await describeLeadFieldValue(ctx, "assignedUserId", previousId)
        : previousId && "Unknown user";
      await recordLeadActivity(ctx, {
        ...row,
        action: newAssigneeId ? "ASSIGNED" : "UNASSIGNED",
        field: "assignedUserId",
        fromValue: previousName,
        toValue: await describeLeadFieldValue(ctx, "assignedUserId", newAssigneeId),
      });
    }
    if (carRemoved) {
      await recordLeadActivity(ctx, {
        ...row,
        action: "UPDATED",
        field: "vehicleId",
        fromValue: ownCar ? await describeLeadFieldValue(ctx, "vehicleId", ownCar._id) : "Unknown vehicle",
      });
    }
    await ctx.db.patch(lead._id, {
      ...patch,
      isDeleted: undefined,
      deletedAt: undefined,
      deletedBy: undefined,
      updatedAt: Date.now(),
      updatedBy: user._id,
    });
    await notifyLeadChanged(ctx, lead, newAssigneeId);
    return null;
  },
});
