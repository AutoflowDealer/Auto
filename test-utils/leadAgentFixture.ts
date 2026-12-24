/** How a customer's message reaches the lead agent in `convex/leadAgent.test.ts`. */
import { vi } from "vitest";
import { internal } from "../convex/_generated/api";
import { anthropicMessage } from "./aiDraftsFixture";
import type { AiTest, Dealership } from "./aiDraftsFixture";

export const IG_SENDER = "ig_sender_1";
export const FB_SENDER = "fb_sender_1";

let messageCounter = 0;
/** The number inside the external id of the message sent last. */
export const lastMessageNumber = (): number => messageCounter;

export const answer = (over: Record<string, unknown> = {}): Response =>
  anthropicMessage(
    JSON.stringify({
      intents: ["availability"],
      customerName: null,
      phone: null,
      preferredDate: null,
      preferredTime: null,
      ...over,
    })
  );

export interface SendOptions {
  kind?: "dm" | "comment";
  senderText?: string | null;
  suffix?: string;
  mediaId?: string;
}

export function send(t: AiTest, d: Dealership, text: string, opts: SendOptions = {}) {
  messageCounter += 1;
  const senderText = opts.senderText === undefined ? text : (opts.senderText ?? undefined);
  return t.mutation(internal.instagramEngagement.handleIncomingInstagramEvent, {
    orgId: d.orgId,
    kind: opts.kind ?? "dm",
    externalId: `mid_${messageCounter}`,
    senderInstagramId: `${IG_SENDER}${opts.suffix ?? ""}`,
    text,
    mediaId: opts.mediaId,
    ...(senderText === undefined ? {} : { senderText }),
  });
}

export function sendFacebook(t: AiTest, d: Dealership, text: string, opts: SendOptions = {}) {
  messageCounter += 1;
  const senderText = opts.senderText === undefined ? text : (opts.senderText ?? undefined);
  return t.mutation(internal.facebookEngagement.handleIncomingFacebookEvent, {
    orgId: d.orgId,
    kind: opts.kind ?? "dm",
    externalId: `fbmid_${messageCounter}`,
    senderFacebookId: `${FB_SENDER}${opts.suffix ?? ""}`,
    text,
    ...(senderText === undefined ? {} : { senderText }),
  });
}

/** Runs the delayed shadow jobs to completion. */
export async function runJobs(t: AiTest): Promise<void> {
  for (let pass = 0; pass < 3; pass += 1) {
    vi.advanceTimersByTime(15_000);
    await t.finishInProgressScheduledFunctions();
  }
}
