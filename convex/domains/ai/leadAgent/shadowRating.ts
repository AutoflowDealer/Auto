/**
 * A super admin reads and rates what the lead agent would have replied.
 */
import type { PaginationOptions } from "convex/server";
import { v, type Infer } from "convex/values";
import { pick } from "convex-helpers";
import type { Doc, Id } from "../../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../../_generated/server";
import { aiTables, leadShadowVerdictValidator } from "../../../schema/ai.schema";
import { writeAuditLog } from "../../../utils/auditLog";
import { AppErrorCode, throwAppError } from "../../../utils/errors";
import { hasCurrentTenantRole } from "../../../utils/impersonationEligibility";
import { boundedCount } from "../../../utils/paginationBounds";
import { PERMISSIONS } from "../../../utils/permissions";
import { requirePlanFeature } from "../../../utils/subscriptionFeatures";
import { requireTenantAuth } from "../../../utils/tenancy";
import { assertOrgAcceptsAiWrites } from "../settings";

/** Caps a fresh page. Convex reads a range pinned by `endCursor` whole, which reactive paging needs. */
const MAX_PAGE_SIZE = 50;

/** `unrated` is a recorded reply with no verdict yet. */
export const leadShadowFilterValidator = v.union(v.literal("unrated"), ...leadShadowVerdictValidator.members);

export async function canReadReviewMessages(ctx: QueryCtx | MutationCtx, orgId: Id<"organizations">): Promise<boolean> {
  try {
    const auth = await requireTenantAuth(ctx, orgId, [PERMISSIONS.VIEW_LEADS]);
    if (!auth.membership.impersonationGrantId || !await hasCurrentTenantRole(ctx, auth)) return false;
    await requirePlanFeature(ctx, orgId, "socialInbox");
    return true;
  } catch {
    return false;
  }
}

/** An allowlist of the table's own field types, so the two cannot drift. */
export const leadShadowReplyViewValidator = v.object({
  _id: v.id("leadAgentShadowReplies"),
  _creationTime: v.number(),
  customerName: v.union(v.string(), v.null()),
  customerKey: v.string(),
  originalMessage: v.optional(v.union(v.string(), v.null())),
  originalMessageExact: v.optional(v.boolean()),
  ...pick(aiTables.leadAgentShadowReplies.validator.fields, [
    "platform",
    "vehicleLabel",
    "vehicleFacts",
    "status",
    "failureReason",
    "locale",
    "intents",
    "replyText",
    "handover",
    "visitRequest",
    "verdict",
    "ratedAt",
    "correctionText",
  ]),
});

async function originalMessage(ctx: QueryCtx, row: Doc<"leadAgentShadowReplies">): Promise<{ text: string; exact: boolean } | null> {
  const matches = row.platform === "instagram"
    ? await ctx.db.query("instagramEvents").withIndex("by_org_external", (q) =>
        q.eq("orgId", row.orgId).eq("externalId", row.externalId)).take(2)
    : await ctx.db.query("facebookEvents").withIndex("by_org_external", (q) =>
        q.eq("orgId", row.orgId).eq("externalId", row.externalId)).take(2);
  const event = matches.length === 1 ? matches[0] : null;
  if (event?.kind !== "dm" || event.customerId !== row.customerId || !event.text) return null;
  const length = row.senderTextLength;
  if (length === undefined || !Number.isSafeInteger(length) || length <= 0 ||
      (length !== event.text.length && event.text[length] !== " ")) {
    return { text: event.text, exact: false };
  }
  return { text: event.text.slice(0, length), exact: true };
}

/** Field by field: a new column on the table must not reach the client by itself. */
async function toView(ctx: QueryCtx, row: Doc<"leadAgentShadowReplies">, showOriginal: boolean): Promise<Infer<typeof leadShadowReplyViewValidator>> {
  const linked = await ctx.db.get(row.customerId);
  const customer = linked?.orgId === row.orgId && !linked.isDeleted ? linked : null;
  const message = showOriginal && customer ? await originalMessage(ctx, row) : null;
  return {
    _id: row._id,
    _creationTime: row._creationTime,
    platform: row.platform,
    customerKey: customer?._id ?? row._id,
    customerName: customer ? `${customer.firstName} ${customer.lastName}`.trim() || null : null,
    originalMessage: showOriginal ? message?.text ?? null : undefined,
    originalMessageExact: message?.exact,
    vehicleLabel: row.vehicleLabel,
    vehicleFacts: row.vehicleFacts,
    status: row.status,
    failureReason: row.failureReason,
    locale: row.locale,
    intents: row.intents,
    replyText: row.replyText,
    handover: row.handover,
    visitRequest: row.visitRequest,
    verdict: row.verdict,
    ratedAt: row.ratedAt,
    correctionText: showOriginal ? row.correctionText : undefined,
  };
}

function shadowReplies(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  filter: Infer<typeof leadShadowFilterValidator> | undefined
) {
  const table = ctx.db.query("leadAgentShadowReplies");
  if (!filter) return table.withIndex("by_org", (q) => q.eq("orgId", orgId));
  const verdict = filter === "unrated" ? undefined : filter;
  return table.withIndex("by_org_status_verdict", (q) =>
    q.eq("orgId", orgId).eq("status", "recorded").eq("verdict", verdict)
  );
}

export async function readLeadShadowReplies(
  ctx: QueryCtx,
  args: {
    orgId: Id<"organizations">;
    filter?: Infer<typeof leadShadowFilterValidator>;
    paginationOpts: PaginationOptions;
  },
  showOriginal = false,
) {
  const numItems = boundedCount(args.paginationOpts.numItems, MAX_PAGE_SIZE);
  const result = await shadowReplies(ctx, args.orgId, args.filter)
    .order("desc")
    .paginate({ ...args.paginationOpts, numItems });
  return { ...result, page: await Promise.all(result.page.map((row) => toView(ctx, row, showOriginal))) };
}

export async function rateLeadShadowReply(
  ctx: MutationCtx,
  actor: Doc<"users">,
  { replyId, verdict, correctionText }: {
    replyId: Id<"leadAgentShadowReplies">;
    verdict: Infer<typeof leadShadowVerdictValidator>;
    correctionText?: string;
  },
): Promise<void> {
  const row = await ctx.db.get(replyId);
  if (!row) throwAppError(AppErrorCode.VALIDATION_FAILED, "Shadow reply not found.");
  if (row.status !== "recorded") throwAppError(AppErrorCode.VALIDATION_FAILED, "Only a recorded reply can be rated.");
  await assertOrgAcceptsAiWrites(ctx, row.orgId);
  const removesCorrection = row.correctionText !== undefined && verdict !== "wrong_reply";
  if ((correctionText !== undefined || removesCorrection) && !await canReadReviewMessages(ctx, row.orgId)) {
    throwAppError(AppErrorCode.FORBIDDEN, "Start a review session to change a correction.");
  }
  const correction = correctionText?.trim();
  if (correctionText !== undefined && (verdict !== "wrong_reply" || !correction || correction.length > 2000)) {
    throwAppError(AppErrorCode.VALIDATION_FAILED, "Enter a corrected reply of up to 2000 characters.");
  }
  const nextCorrection = verdict === "wrong_reply" ? correction ?? row.correctionText : undefined;
  if (row.verdict === verdict && row.correctionText === nextCorrection) return;
  const correctionChange = row.correctionText === nextCorrection ? undefined
    : nextCorrection === undefined ? "removed"
      : row.correctionText === undefined ? "added" : "updated";
  await ctx.db.patch(replyId, { verdict, ratedAt: Date.now(), ratedBy: actor._id, correctionText: nextCorrection });
  await writeAuditLog(ctx, actor, {
    action: "lead_agent.shadow_rating",
    targetTable: "leadAgentShadowReplies",
    targetId: replyId,
    orgId: row.orgId,
    before: { verdict: row.verdict ?? null },
    after: { verdict, ...(correctionChange && { correctionChange }) },
  });
}
