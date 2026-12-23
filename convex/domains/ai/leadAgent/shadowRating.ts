/**
 * A super admin reads and rates what the lead agent would have replied. The list never carries the
 * customer's message, so it is not a second way to read one. Rating changes the verdict only.
 */
import type { PaginationOptions } from "convex/server";
import { v, type Infer } from "convex/values";
import { pick } from "convex-helpers";
import type { Doc, Id } from "../../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../../_generated/server";
import { aiTables, leadShadowVerdictValidator } from "../../../schema/ai.schema";
import { writeAuditLog } from "../../../utils/auditLog";
import { AppErrorCode, throwAppError } from "../../../utils/errors";
import { boundedCount } from "../../../utils/paginationBounds";
import { assertOrgAcceptsAiWrites } from "../settings";

const MAX_PAGE_SIZE = 50;
/** `endCursor` overrides `numItems`, so this bounds the read. Above the page size, so a refreshed page can grow. */
const MAX_ROWS_READ = 2 * MAX_PAGE_SIZE;

/** `unrated` is a recorded reply with no verdict yet. */
export const leadShadowFilterValidator = v.union(v.literal("unrated"), ...leadShadowVerdictValidator.members);

/** An allowlist of the table's own field types, so the two cannot drift. */
export const leadShadowReplyViewValidator = v.object({
  _id: v.id("leadAgentShadowReplies"),
  _creationTime: v.number(),
  customerName: v.union(v.string(), v.null()),
  ...pick(aiTables.leadAgentShadowReplies.validator.fields, [
    "platform",
    "vehicleLabel",
    "status",
    "failureReason",
    "locale",
    "intents",
    "replyText",
    "handover",
    "visitRequest",
    "verdict",
    "ratedAt",
  ]),
});

async function customerNameInOrg(ctx: QueryCtx, row: Doc<"leadAgentShadowReplies">): Promise<string | null> {
  const customer = await ctx.db.get(row.customerId);
  if (!customer || customer.orgId !== row.orgId || customer.isDeleted) return null;
  return `${customer.firstName} ${customer.lastName}`.trim() || null;
}

/** Field by field: a new column on the table must not reach the client by itself. */
async function toView(ctx: QueryCtx, row: Doc<"leadAgentShadowReplies">): Promise<Infer<typeof leadShadowReplyViewValidator>> {
  return {
    _id: row._id,
    _creationTime: row._creationTime,
    platform: row.platform,
    customerName: await customerNameInOrg(ctx, row),
    vehicleLabel: row.vehicleLabel,
    status: row.status,
    failureReason: row.failureReason,
    locale: row.locale,
    intents: row.intents,
    replyText: row.replyText,
    handover: row.handover,
    visitRequest: row.visitRequest,
    verdict: row.verdict,
    ratedAt: row.ratedAt,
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
  }
) {
  const numItems = boundedCount(args.paginationOpts.numItems, MAX_PAGE_SIZE);
  const result = await shadowReplies(ctx, args.orgId, args.filter)
    .order("desc")
    .paginate({ ...args.paginationOpts, numItems, maximumRowsRead: MAX_ROWS_READ });
  return { ...result, page: await Promise.all(result.page.map((row) => toView(ctx, row))) };
}

export async function rateLeadShadowReply(
  ctx: MutationCtx,
  actor: Doc<"users">,
  { replyId, verdict }: { replyId: Id<"leadAgentShadowReplies">; verdict: Infer<typeof leadShadowVerdictValidator> }
): Promise<void> {
  const row = await ctx.db.get(replyId);
  if (!row) throwAppError(AppErrorCode.VALIDATION_FAILED, "Shadow reply not found.");
  if (row.status !== "recorded") throwAppError(AppErrorCode.VALIDATION_FAILED, "Only a recorded reply can be rated.");
  await assertOrgAcceptsAiWrites(ctx, row.orgId);
  if (row.verdict === verdict) return;
  await ctx.db.patch(replyId, { verdict, ratedAt: Date.now(), ratedBy: actor._id });
  await writeAuditLog(ctx, actor, {
    action: "lead_agent.shadow_rating",
    targetTable: "leadAgentShadowReplies",
    targetId: replyId,
    orgId: row.orgId,
    before: { verdict: row.verdict ?? null },
    after: { verdict },
  });
}
