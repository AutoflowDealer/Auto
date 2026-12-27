import { MutationCtx, type QueryCtx } from "../_generated/server";
import { type Doc, Id } from "../_generated/dataModel";
import { LEAD_STAGES, LeadStage } from "../constants";
import { describeLeadFieldValue, recordLeadActivity } from "./leadActivity";
import { requireAuth } from "./tenancy";
import { inTurn, readBoundedStream } from "./transactionReadHeadroom";

const stageIndex = (stage: LeadStage) => LEAD_STAGES.indexOf(stage);

/** Rows read across all active stages, soft-deleted ones included. */
export const ACTIVE_LEADS_CAP = 2000;

const OPEN_STAGES = LEAD_STAGES.filter((stage) => stage !== "WON" && stage !== "LOST");

/** Open leads within the caller's remaining transaction read budget. */
export async function readOpenLeads(ctx: QueryCtx, orgId: Id<"organizations">) {
  const rows: Doc<"leads">[] = [];
  let complete = true;
  await inTurn(OPEN_STAGES, async (stage) => {
    if (!complete) return;
    const remaining = ACTIVE_LEADS_CAP - rows.length;
    const read = await readBoundedStream(
      ctx,
      ctx.db.query("leads").withIndex("by_org_stage", (q) => q.eq("orgId", orgId).eq("stage", stage)),
      remaining
    );
    rows.push(...read.docs.slice(0, remaining));
    complete = !read.outOfHeadroom && read.docs.length <= remaining;
  });
  return { rows: rows.filter((lead) => !lead.isDeleted), complete };
}

/** Pins the car a social conversation was matched to on a lead that has none. The caller checks permission. */
export async function attachVehicleToLead(ctx: MutationCtx, leadId: Id<"leads">, vehicleId: Id<"vehicles">) {
  const lead = await ctx.db.get(leadId);
  if (!lead || lead.vehicleId) return;
  const user = await requireAuth(ctx);
  await ctx.db.patch(leadId, { vehicleId, updatedAt: Date.now(), updatedBy: user._id });
  await recordLeadActivity(ctx, {
    orgId: lead.orgId,
    leadId,
    action: "UPDATED",
    actorLabel: "Social inbox vehicle match",
    field: "vehicleId",
    toValue: await describeLeadFieldValue(ctx, "vehicleId", vehicleId),
  });
}

/** The fields a manual stage edit writes: only a lost lead keeps a lost reason and time. */
export function stageChangePatch(from: LeadStage, to: LeadStage) {
  if (from === to) return { stage: to };
  return { stage: to, lostReason: undefined, lostAt: to === "LOST" ? Date.now() : undefined };
}

/**
 * Moves a lead forward to `targetStage`, never backward and never once it's
 * WON/LOST — those are terminal and shouldn't be disturbed by automation.
 *
 * `trigger` names what caused the move on the audit trail. It matters more
 * here than on a human edit: a stage that changes on its own is exactly the
 * kind of thing a salesperson gets blamed for, so the trail has to say
 * "Test drive logged" rather than an anonymous "System".
 */
export async function advanceLeadStage(
  ctx: MutationCtx,
  args: { leadId: Id<"leads">; targetStage: LeadStage; trigger?: string }
): Promise<void> {
  const lead = await ctx.db.get(args.leadId);
  if (!lead) return;
  if (lead.stage === "WON" || lead.stage === "LOST") return;
  if (stageIndex(lead.stage) >= stageIndex(args.targetStage)) return;

  // No person made this change, so the last editor is not shown beside its time.
  await ctx.db.patch(args.leadId, { stage: args.targetStage, updatedAt: Date.now(), updatedBy: undefined });

  await recordLeadActivity(ctx, {
    orgId: lead.orgId,
    leadId: args.leadId,
    action: "STAGE_CHANGED",
    actorLabel: args.trigger ?? "Automation",
    field: "stage",
    fromValue: lead.stage,
    toValue: args.targetStage,
  });
}

/**
 * Fuzzy fallback for events that don't carry an explicit leadId (e.g. test
 * drives, which are logged from the vehicle detail page with no lead
 * context). Matches open leads for the customer that either have no vehicle
 * pinned yet or are pinned to this exact vehicle.
 */
export async function advanceLeadStageForCustomerVehicle(
  ctx: MutationCtx,
  args: {
    orgId: Id<"organizations">;
    customerId: Id<"customers">;
    vehicleId: Id<"vehicles">;
    targetStage: LeadStage;
    trigger?: string;
  }
): Promise<void> {
  const leads = await ctx.db
    .query("leads")
    .withIndex("by_org_customer", (q) => q.eq("orgId", args.orgId).eq("customerId", args.customerId))
    .collect();

  for (const lead of leads) {
    if (lead.isDeleted) continue;
    if (lead.stage === "WON" || lead.stage === "LOST") continue;
    if (lead.vehicleId && lead.vehicleId !== args.vehicleId) continue;
    await advanceLeadStage(ctx, {
      leadId: lead._id,
      targetStage: args.targetStage,
      trigger: args.trigger,
    });
  }
}
