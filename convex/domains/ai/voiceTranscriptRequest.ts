import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { rateLimiter } from "../../rateLimit";
import { AppErrorCode, throwAppError } from "../../utils/errors";
import { isAiDraftEnabledForOrg } from "./settings";
import { isTranscriberConfigured } from "./voiceTranscriptHttpAdapter";

/**
 * The checks that come before any audio is read. The door has already required tenant access for the employee and passes the signed-in member in; this function does not authenticate. Order: the
 * AI gate (platform switch, dealership switch, stored key), the transcriber being configured, then
 * the two rate limits. It writes nothing but the rate-limit counters.
 */
export async function authorizeVoiceNoteForStaff(
  ctx: MutationCtx,
  args: { orgId: Id<"organizations"> },
  userId: Id<"users">
): Promise<null> {
  if (!(await isAiDraftEnabledForOrg(ctx, args.orgId)) || !isTranscriberConfigured()) {
    throwAppError(AppErrorCode.AI_ASSISTANT_NOT_ENABLED, "The assistant is not turned on for this dealership.");
  }
  const userLimit = await rateLimiter.limit(ctx, "aiAssistantVoiceUser", { key: `${args.orgId}:${userId}` });
  const orgLimit = await rateLimiter.limit(ctx, "aiAssistantVoice", { key: args.orgId });
  if (!userLimit.ok || !orgLimit.ok) {
    throwAppError(AppErrorCode.AI_ASSISTANT_RATE_LIMITED, "Too many assistant requests. Please wait and try again.");
  }
  return null;
}
