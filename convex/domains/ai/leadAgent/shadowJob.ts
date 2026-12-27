/**
 * The shadow job: one provider call reads a customer's private message, code decides the reply,
 * and one row records what would have been sent. Nothing here sends anything.
 */
import { v, type Infer } from "convex/values";
import { literals } from "convex-helpers/validators";
import type { Doc } from "../../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../../_generated/server";
import { aiDraftFailureReasonValidator } from "../../../schema/ai.schema";
import { rateLimiter } from "../../../rateLimit";
import { sinkEgress } from "../../../utils/egressSink";
import { getValidatedEnv } from "../../../utils/env";
import { detectLocale } from "../../../utils/smartReplyIntent";
import { newestDmEvents, readOrgSettings } from "../../../utils/socialDmAccess";
import { supplierVehicleLabel } from "../../../utils/supplierNavigation";
import { anthropicLeadReadingProvider, ANTHROPIC_LEAD_READING_MODEL } from "../anthropicAdapter";
import { openSealedKey } from "../draftLifecycle";
import { dealershipToday } from "../expenseProposalRequest";
import { readSealedProviderKey, sealedProviderKeyValidator } from "../keyStore";
import type { LeadReadingProvider } from "../provider";
import { isBeingDeleted, isLeadShadowEnabledForOrg } from "../settings";
import { decideLeadReply, type LeadVehicleFacts } from "./decideLeadReply";
import { LEAD_INTENTS, parseLeadReading } from "./leadReading";
import { buildLeadReadingSystemPrompt } from "./leadReadingPrompt";

const RECENT_DM_LIMIT = 10;
const EARLIER_REPLY_LIMIT = 50;

// The car's name is stored once, as `vehicleLabel`. Every other fact the decision sees is stored.
type StoredFactKey = Exclude<keyof LeadVehicleFacts, "make" | "model" | "year"> | "vin";

export const leadShadowEventValidator = v.union(
  v.object({ platform: v.literal("instagram"), eventId: v.id("instagramEvents"), senderTextLength: v.optional(v.number()) }),
  v.object({ platform: v.literal("facebook"), eventId: v.id("facebookEvents"), senderTextLength: v.optional(v.number()) })
);
export type LeadShadowEvent = Infer<typeof leadShadowEventValidator>;

export const leadShadowJobValidator = v.union(
  v.object({ ok: v.literal(false) }),
  v.object({ ok: v.literal(true), sealedKey: sealedProviderKeyValidator, today: v.string() })
);
export type LeadShadowJob = Infer<typeof leadShadowJobValidator>;

const nullableString = v.union(v.string(), v.null());
const usageFields = { model: v.string(), inputTokens: v.number(), outputTokens: v.number() };

export const leadShadowOutcomeValidator = v.union(
  v.object({
    status: v.literal("read"),
    locale: literals("en", "ar"),
    reading: v.object({
      intents: v.array(literals(...LEAD_INTENTS)),
      customerName: nullableString,
      phone: nullableString,
      preferredDate: nullableString,
      preferredTime: nullableString,
    }),
    usage: v.object(usageFields),
  }),
  v.object({
    status: v.literal("failed"),
    failureReason: aiDraftFailureReasonValidator,
    usage: v.optional(v.object(usageFields)),
  })
);
export type LeadShadowOutcome = Infer<typeof leadShadowOutcomeValidator>;

async function readDmEvent(ctx: QueryCtx, event: LeadShadowEvent) {
  const row = await ctx.db.get(event.eventId);
  if (row?.kind !== "dm" || !row.customerId) return null;
  const customer = await ctx.db.get(row.customerId);
  if (customer?.orgId !== row.orgId) return null;
  return { orgId: row.orgId, customerId: row.customerId, externalId: row.externalId, vehicleId: row.vehicleId };
}

/**
 * Re-checks everything at job time; a refusal writes nothing and the action makes no provider
 * call. The daily cap is consumed last, so only a job that will call counts against it.
 * Returns the ENCRYPTED key: only an internal function may expose this.
 */
export async function beginLeadShadowJob(ctx: MutationCtx, event: LeadShadowEvent): Promise<LeadShadowJob> {
  const message = await readDmEvent(ctx, event);
  if (!message) return { ok: false };
  const org = await ctx.db.get(message.orgId);
  if (!org || org.suspended || isBeingDeleted(org)) return { ok: false };
  if (!(await isLeadShadowEnabledForOrg(ctx, message.orgId))) return { ok: false };
  const sealedKey = await readSealedProviderKey(ctx, "anthropic");
  if (!sealedKey) return { ok: false };
  const cap = await rateLimiter.limit(ctx, "leadAgentShadowDaily", { key: message.orgId });
  if (!cap.ok) return { ok: false };
  return { ok: true, sealedKey, today: await dealershipToday(ctx, message.orgId, Date.now()) };
}

function logErrorClass(label: string, error: unknown): void {
  console.error(label, error instanceof Error ? error.name : "unknown");
}

/** Opens the sealed key and makes the one provider call. Never throws. */
export async function readCustomerMessage(args: {
  job: Extract<LeadShadowJob, { ok: true }>;
  text: string;
    provider?: LeadReadingProvider;
}): Promise<LeadShadowOutcome> {
  // The sink is checked first: a sunk deployment never opens the stored key.
  if (sinkEgress("ai", "leadAgent.runShadowReply")) return { status: "failed", failureReason: "egress_sunk" };
  let apiKey: string;
  try {
    apiKey = await openSealedKey(args.job.sealedKey, getValidatedEnv().AI_KEY_ENCRYPTION_KEY);
  } catch (error) {
    logErrorClass("[leadShadow] key decryption failed", error);
    return { status: "failed", failureReason: "key_unavailable" };
  }
  try {
    const result = await (args.provider ?? anthropicLeadReadingProvider)({
      apiKey,
      system: buildLeadReadingSystemPrompt(args.job.today),
      // Untrusted text goes in the user turn only.
      user: args.text,
    });
    if (!result.ok) return { status: "failed", failureReason: result.reason };
    const usage = { model: result.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens };
    const reading = parseLeadReading(result.text, { today: args.job.today });
    if (!reading) return { status: "failed", failureReason: "invalid_output", usage };
    return { status: "read", reading, locale: detectLocale(args.text) ?? "ar", usage };
  } catch (error) {
    logErrorClass("[leadShadow] provider call failed", error);
    return { status: "failed", failureReason: "provider_error" };
  }
}

/**
 * Orchestrates one scheduled job; there is no retry. A validator failure message carries the
 * whole argument, so only a label and the error class are ever logged.
 */
export async function runLeadShadowJob(args: {
  text: string;
  begin: () => Promise<LeadShadowJob>;
  record: (outcome: LeadShadowOutcome) => Promise<unknown>;
  provider?: LeadReadingProvider;
}): Promise<void> {
  try {
    const job = await args.begin();
    if (!job.ok) return;
    const provider = args.provider ?? anthropicLeadReadingProvider;
    await args.record(await readCustomerMessage({ job, text: args.text, provider }));
  } catch (error) {
    logErrorClass("[leadShadow] job failed", error);
  }
}

/** The event's own vehicle, else the newest one linked among the customer's recent private messages. */
async function conversationVehicle(
  ctx: QueryCtx,
  message: NonNullable<Awaited<ReturnType<typeof readDmEvent>>>,
  platform: LeadShadowEvent["platform"]
): Promise<Doc<"vehicles"> | null> {
  const { orgId, customerId } = message;
  const vehicleId =
    message.vehicleId ??
    (await newestDmEvents(ctx, { orgId, customerId, platform }, RECENT_DM_LIMIT)).find((row) => row.vehicleId)?.vehicleId;
  if (!vehicleId) return null;
  const vehicle = await ctx.db.get(vehicleId);
  return vehicle && vehicle.orgId === orgId && !vehicle.isDeleted ? vehicle : null;
}

export function vehicleFacts(vehicle: Doc<"vehicles">): LeadVehicleFacts {
  const { make, model, year, status, mileage, color, transmission, inspectionStatus } = vehicle;
  // A self-reported inspection is the seller's own claim, never repeated as a pass.
  return { make, model, year, status, mileage, color, transmission, inspectionPassed: inspectionStatus === "PARTNER_VERIFIED" };
}

/** Writes the one row for this message, unless the organization or the event has gone meanwhile. */
export async function recordLeadShadowReply(
  ctx: MutationCtx,
  event: LeadShadowEvent,
  outcome: LeadShadowOutcome
): Promise<void> {
  const message = await readDmEvent(ctx, event);
  if (!message) return;
  const org = await ctx.db.get(message.orgId);
  if (!org || isBeingDeleted(org)) return;

  const { orgId, customerId, externalId } = message;
  const { platform } = event;
  const base = { orgId, customerId, platform, externalId, senderTextLength: event.senderTextLength };
  if (outcome.status === "failed") {
    await ctx.db.insert("leadAgentShadowReplies", {
      ...base,
      status: "failed",
      failureReason: outcome.failureReason,
      model: ANTHROPIC_LEAD_READING_MODEL,
      ...outcome.usage,
    });
    return;
  }

  const vehicle = await conversationVehicle(ctx, message, platform);
  const settings = await readOrgSettings(ctx, orgId);
  const earlier = await ctx.db
    .query("leadAgentShadowReplies")
    .withIndex("by_org_customer_platform", (q) =>
      q.eq("orgId", orgId).eq("customerId", customerId).eq("platform", platform)
    )
    .order("desc")
    .take(EARLIER_REPLY_LIMIT);
  const facts = vehicle ? vehicleFacts(vehicle) : null;
  const decision = decideLeadReply({
    reading: outcome.reading,
    locale: outcome.locale,
    vehicle: facts,
    dealership: { name: settings?.dealershipName ?? "", address: settings?.dealershipAddress ?? null, hours: null },
    // No opening hours are stored, so the reply uses the in-hours wording, which promises no time.
    withinHours: true,
    isFirstReply: !earlier.some((row) => row.status === "recorded" && row.replyText),
  });
  await ctx.db.insert("leadAgentShadowReplies", {
    ...base,
    vehicleLabel: vehicle ? supplierVehicleLabel(vehicle) : undefined,
    // `Record` requires optional facts too, so a new one cannot be left out without a compile error.
    vehicleFacts: facts
      ? ({
          vin: vehicle?.vin,
          status: facts.status,
          mileage: facts.mileage,
          color: facts.color,
          transmission: facts.transmission,
          inspectionPassed: facts.inspectionPassed,
        } satisfies Record<StoredFactKey, unknown>)
      : undefined,
    status: "recorded",
    locale: outcome.locale,
    intents: outcome.reading.intents,
    sentenceKeys: decision.keys,
    replyText: decision.text,
    handover: decision.handover,
    visitRequest: decision.visitRequest ?? undefined,
    ...outcome.usage,
  });
}
