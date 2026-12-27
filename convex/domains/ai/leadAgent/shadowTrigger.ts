import { internal } from "../../../_generated/api";
import type { Id } from "../../../_generated/dataModel";
import type { MutationCtx } from "../../../_generated/server";
import { isLeadShadowSwitchOn } from "../settings";
import { normalizeLeadMessage } from "./leadReading";
import type { LeadShadowEvent } from "./shadowJob";

// The webhook links the post's vehicle to the event only after the inbound mutation returns.
const SHADOW_DELAY_MS = 15_000;

/**
 * Called by the inbound message handlers. For a dealership with the shadow switch off it costs
 * one indexed read. It never throws: a failure here must not fail or change the handler.
 */
export async function scheduleLeadShadow(
  ctx: MutationCtx,
  inbound: { orgId: Id<"organizations">; kind: "dm" | "comment"; senderText?: string; text?: string },
  event: LeadShadowEvent
): Promise<void> {
  const text = inbound.senderText?.trim();
  if (inbound.kind !== "dm" || !text) return;
  try {
    if (!(await isLeadShadowSwitchOn(ctx, inbound.orgId))) return;
    // The webhook joins the typed text and any referral or reply context with a space.
    const senderTextLength = inbound.text === text || inbound.text?.startsWith(`${text} `) ? text.length : undefined;
    await ctx.scheduler.runAfter(SHADOW_DELAY_MS, internal.leadAgent.runShadowReply, {
      event: { ...event, senderTextLength },
      text: normalizeLeadMessage(text),
    });
  } catch (error) {
    console.error("[leadShadow] scheduling failed", error instanceof Error ? error.name : "unknown");
  }
}
