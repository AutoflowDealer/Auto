import { v, ConvexError } from "convex/values";
import { mutation } from "./functions";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireOrgMember, requireOwnedRow, requireTenantAuth } from "./utils/tenancy";
import { PERMISSIONS } from "./utils/permissions";
import { notifyManagers, notifyUser, getActorName } from "./utils/notifications";
import { checkTenantWriteLimit } from "./rateLimit";
import { recordLeadActivity, recordLeadFieldChanges } from "./utils/leadActivity";
import { leadLostReason } from "./schema/customerPipeline.schema";

/**
 * Closing a lead as lost, and bringing a lost or removed lead back.
 * Who may do what: docs/adr/2026-12-22-scrum1207-lead-waiting-lost-and-return.md
 */

const NOT_FOUND = "Lead not found in this organization.";

async function loadLeadForChange(ctx: MutationCtx, orgId: Id<"organizations">, leadId: Id<"leads">) {
  const { user } = await requireTenantAuth(ctx, orgId, [PERMISSIONS.EDIT_LEADS]);
  const limit = await checkTenantWriteLimit(ctx, "create", orgId);
  if (!limit.ok) {
    throw new ConvexError(`Rate limit exceeded. Try again in ${Math.ceil(limit.retryAfter / 1000)}s`);
  }
  const lead = await requireOwnedRow(ctx, orgId, "leads", leadId, NOT_FOUND);
  return { user, lead };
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

/** A sale that is not cancelled: the lead's own, or one of its customer and car that names no lead. */
async function hasSale(ctx: MutationCtx, lead: Doc<"leads">) {
  const own = await ctx.db
    .query("sales")
    .withIndex("by_lead", (q) => q.eq("leadId", lead._id))
    .filter((q) =>
      q.and(
        q.eq(q.field("orgId"), lead.orgId),
        q.neq(q.field("isDeleted"), true),
        q.neq(q.field("status"), "CANCELLED")
      )
    )
    .first();
  if (own) return true;
  if (!lead.vehicleId) return false;

  // Same fallback as `leads.getLinkedSale`, for sales recorded without a lead.
  const unlinked = await ctx.db
    .query("sales")
    .withIndex("by_org_customer", (q) => q.eq("orgId", lead.orgId).eq("customerId", lead.customerId))
    .filter((q) =>
      q.and(
        q.eq(q.field("leadId"), undefined),
        q.eq(q.field("vehicleId"), lead.vehicleId),
        q.neq(q.field("isDeleted"), true),
        q.neq(q.field("status"), "CANCELLED")
      )
    )
    .first();
  return unlinked !== null;
}

async function isMember(ctx: MutationCtx, orgId: Id<"organizations">, userId: Id<"users">) {
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_org_user", (q) => q.eq("orgId", orgId).eq("userId", userId))
    .unique();
  return membership !== null && !membership.offboardingStatus;
}

export const markLost = mutation({
  args: { orgId: v.id("organizations"), leadId: v.id("leads"), reason: leadLostReason },
  handler: async (ctx, args) => {
    const { user, lead } = await loadLeadForChange(ctx, args.orgId, args.leadId);
    if (lead.isDeleted) throw new ConvexError(NOT_FOUND);
    if (lead.stage === "WON") throw new ConvexError("This lead already bought.");

    const now = Date.now();
    const alreadyLost = lead.stage === "LOST";
    if (alreadyLost && lead.lostReason === args.reason) return;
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
  },
});

export const bringBack = mutation({
  args: {
    orgId: v.id("organizations"),
    leadId: v.id("leads"),
    assignedUserId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const { user, lead } = await loadLeadForChange(ctx, args.orgId, args.leadId);
    const lost = lead.stage === "LOST";
    if (!lead.isDeleted && !lost) throw new ConvexError("This lead is already on the list.");
    // Undoing a removal takes the same authority as removing.
    if (lead.isDeleted) await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.DELETE_LEADS]);

    const customer = await ctx.db.get(lead.customerId);
    if (!customer || customer.orgId !== args.orgId || customer.isDeleted) {
      throw new ConvexError("The customer of this lead was removed.");
    }
    if (lost && (await hasSale(ctx, lead))) {
      throw new ConvexError("This lead already has a sale recorded.");
    }

    const { assignedUserId } = args;
    if (assignedUserId) await requireOrgMember(ctx, args.orgId, assignedUserId);
    const newAssigneeId = assignedUserId !== lead.assignedUserId ? assignedUserId : undefined;
    // A lead must not come back pointing at someone who left or a car that was removed.
    const assigneeLeft =
      !assignedUserId && lead.assignedUserId !== undefined && !(await isMember(ctx, args.orgId, lead.assignedUserId));
    const car = lead.vehicleId ? await ctx.db.get(lead.vehicleId) : null;
    const carRemoved = lead.vehicleId !== undefined && (!car || car.orgId !== args.orgId || car.isDeleted);

    const patch = {
      ...(lost ? { stage: "CONTACTED" as const, lostReason: undefined, lostAt: undefined } : {}),
      ...(newAssigneeId ? { assignedUserId: newAssigneeId } : {}),
      ...(assigneeLeft ? { assignedUserId: undefined } : {}),
      ...(carRemoved ? { vehicleId: undefined } : {}),
    };
    await recordLeadActivity(ctx, {
      orgId: args.orgId,
      leadId: lead._id,
      action: "RESTORED",
      actorUserId: user._id,
    });
    await recordLeadFieldChanges(ctx, {
      orgId: args.orgId,
      leadId: lead._id,
      before: lead,
      patch,
      actorUserId: user._id,
    });
    await ctx.db.patch(lead._id, {
      ...patch,
      isDeleted: undefined,
      deletedAt: undefined,
      deletedBy: undefined,
      updatedAt: Date.now(),
      updatedBy: user._id,
    });
    await notifyLeadChanged(ctx, lead, newAssigneeId);
  },
});
