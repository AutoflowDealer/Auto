/** Data, provider responses and inbound messages for the lead agent tests. */
import { vi } from "vitest";
import { internal } from "../convex/_generated/api";
import { anthropicMessage, seedDealership, switchOnAi } from "./aiDraftsFixture";
import type { AiTest, Dealership, Network } from "./aiDraftsFixture";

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

export const EN_INTRO =
  'Hi, welcome! This is the automated assistant for Acme Motors. Ask me about any car, and if you\'d like to talk to someone from our team, just write "I want a person".';
export const AR_INTRO =
  'أهلاً وسهلاً فيك! معك المساعد الآلي لـAcme Motors. اسألني عن أي سيارة، وإذا حابب تحكي مع حدا من الموظفين اكتبلي "بدي موظف".';
export const EN_AVAILABLE = "The 2025 BYD Qin L is still with us and ready to view.";
export const AR_AVAILABLE = "BYD Qin L 2025 لسّا موجودة عنا وجاهزة للمعاينة.";
export const EN_INVITE = "Would you like to come and see it and take a test drive? Tell me which day and time suit you.";
export const AR_INVITE = "شو رأيك تيجي تشوفها وتجربها؟ احكيلي أي يوم وأي ساعة بناسبوك.";

export async function linkSenders(t: AiTest, d: Dealership, suffix = ""): Promise<void> {
  await t.run((ctx) =>
    ctx.db.patch(d.customerId, { instagramUserId: `${IG_SENDER}${suffix}`, facebookUserId: `${FB_SENDER}${suffix}` })
  );
}

export async function setShadowRow(t: AiTest, d: Dealership, enabled: boolean): Promise<void> {
  await t.run(async (ctx) => {
    await ctx.db.insert("aiOrgSettings", {
      orgId: d.orgId,
      draftsEnabled: false,
      leadAgentShadowEnabled: enabled,
      updatedAt: Date.now(),
      updatedBy: d.adminId,
    });
  });
}

export interface LeadAgentFixtureOptions {
  master?: boolean;
  key?: boolean;
  shadow?: boolean;
  orgSettings?: Record<string, unknown>;
  vehicle?: Record<string, unknown>;
}

export async function seedLeadAgentDealership(t: AiTest, parts: LeadAgentFixtureOptions) {
  const d = await seedDealership(t, { orgSettings: parts.orgSettings, vehicle: parts.vehicle });
  await linkSenders(t, d);
  await switchOnAi(t, d, { org: false, master: parts.master, key: parts.key });
  await setShadowRow(t, d, parts.shadow ?? true);
  return { t, d };
}

export const shadowReplyRows = (t: AiTest) => t.run((ctx) => ctx.db.query("leadAgentShadowReplies").take(500));
export const shadowJobs = (t: AiTest) =>
  t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").take(100)).filter((job) => job.name.includes("leadAgent"))
  );

export const leadReadingRequestBody = (network: Network, index = 0): Record<string, unknown> =>
  JSON.parse(network.anthropic[index].body) as Record<string, unknown>;
