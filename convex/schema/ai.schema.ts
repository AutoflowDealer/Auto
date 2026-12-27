import { defineTable } from "convex/server";
import { v } from "convex/values";
import { literals } from "convex-helpers/validators";
import { expenseCategoryValidator } from "../utils/expenseCategories";
import { LEAD_INTENTS, REPLY_KEYS } from "../utils/leadAgentVocabulary";
import { paymentMethodValidator } from "../utils/paymentMethods";

/**
 * SCRUM-980: platform-level AI control and the provider key store.
 *
 * None of these tables is browsable in the admin Data Browser. `aiProviderKeys`
 * holds ciphertext only; the plaintext key is never written to any table.
 */
export const aiProviderValidator = v.union(v.literal("anthropic"), v.literal("openai"));

export const aiDraftPlatformValidator = v.union(v.literal("instagram"), v.literal("facebook"));

export const aiDraftStatusValidator = v.union(
  v.literal("pending"),
  v.literal("ready"),
  v.literal("needs_person"),
  v.literal("failed"),
);

/** Fixed list. Never an error message, never provider text. */
export const aiDraftFailureReasonValidator = v.union(
  v.literal("timeout"),
  v.literal("provider_error"),
  v.literal("provider_auth"),
  v.literal("provider_rate_limited"),
  v.literal("refusal"),
  v.literal("truncated"),
  v.literal("invalid_output"),
  v.literal("key_unavailable"),
  v.literal("egress_sunk"),
  v.literal("not_enabled"),
);

/** A super admin's judgment of one shadow reply. Any `wrong_fact` blocks live sending. */
export const leadShadowVerdictValidator = literals("correct", "wrong_fact", "wrong_reply");

/** SCRUM-1039: where an expense assistant request stands. */
export const aiExpenseProposalStatusValidator = v.union(
  v.literal("pending"),
  v.literal("ready"),
  v.literal("not_expense"),
  v.literal("not_understood"),
  v.literal("failed"),
);

/**
 * The fields the assistant proposes for the normal expense form. `date` is a calendar day,
 * `YYYY-MM-DD`, in the dealership time zone (no instant, no zone). Nothing here is an expense.
 */
export const expenseProposalValidator = v.object({
  amount: v.number(),
  taxAmount: v.optional(v.number()),
  category: expenseCategoryValidator,
  date: v.string(),
  title: v.string(),
  notes: v.optional(v.string()),
  vendorName: v.optional(v.string()),
  paymentMethod: v.optional(paymentMethodValidator),
});

export const aiTables = {
  // One row per draft request. Holds the staff-facing draft text, never the
  // prompt, the provider response or any key material.
  aiDrafts: defineTable({
    orgId: v.id("organizations"),
    customerId: v.id("customers"),
    platform: aiDraftPlatformValidator,
    requestedBy: v.id("users"),
    requestedAt: v.number(),
    status: aiDraftStatusValidator,
    failureReason: v.optional(aiDraftFailureReasonValidator),
    draftText: v.optional(v.string()),
    handoverFallback: v.optional(v.boolean()),
    model: v.string(),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    sentAt: v.optional(v.number()),
    sentBy: v.optional(v.id("users")),
    sentText: v.optional(v.string()),
  })
    .index("by_org", ["orgId"])
    .index("by_org_customer_platform", ["orgId", "customerId", "platform"]),

  // SCRUM-1039: one row per assistant request. The user's own message, and the proposal the
  // validated model answer produced. Never the prompt, the provider response or any key material.
  // Private to `requestedBy`; not an expense and not a ledger row.
  aiAssistantProposals: defineTable({
    orgId: v.id("organizations"),
    requestedBy: v.id("users"),
    requestedAt: v.number(),
    status: aiExpenseProposalStatusValidator,
    message: v.string(),
    failureReason: v.optional(aiDraftFailureReasonValidator),
    proposal: v.optional(expenseProposalValidator),
    requestId: v.optional(v.string()),
    replayOf: v.optional(v.id("aiAssistantProposals")),
    requestCurrency: v.optional(v.string()),
    // Versioned, employee-private review. Historical proposals have no conversation.
    conversation: v.optional(v.object({
      state: literals("reading","review","clarify","cancelled","done"),
      businessDay: v.optional(v.string()),
      batchKey: v.optional(v.string()), revision: v.optional(v.number()), ar: v.boolean(), fields: v.string(), snapshot: v.string(), result: v.optional(v.string()),
    })),
    model: v.string(),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    completedAt: v.optional(v.number()),
  }).index("by_org", ["orgId"])
    .index("by_assistant_request", ["orgId", "requestedBy", "requestId"])
    .index("by_requester_batch", ["orgId", "requestedBy", "model", "requestedAt"]),

  // Lead agent shadow mode: what the agent would have replied to one private message. Nothing was
  // sent. Holds no customer message, name or phone number.
  leadAgentShadowReplies: defineTable({
    orgId: v.id("organizations"),
    customerId: v.id("customers"),
    platform: aiDraftPlatformValidator,
    /** The inbound event's message id. */
    externalId: v.string(),
    /** Length of the verified sender-text prefix in the event's stored text. */
    senderTextLength: v.optional(v.number()),
    // The car the reply was about, as text at that moment, for the person rating it.
    // Text and not an id because the financial reset deletes vehicles.
    vehicleLabel: v.optional(v.string()),
    // What the reply decision saw, plus the VIN. `status` is a plain string so that old rows stay
    // valid when the vehicle status list changes.
    vehicleFacts: v.optional(
      v.object({
        vin: v.optional(v.string()),
        status: v.string(),
        mileage: v.number(),
        color: v.string(),
        transmission: v.string(),
        inspectionPassed: v.boolean(),
      })
    ),
    status: v.union(v.literal("recorded"), v.literal("failed")),
    failureReason: v.optional(aiDraftFailureReasonValidator),
    // Set together on a recorded row.
    locale: v.optional(literals("en", "ar")),
    intents: v.optional(v.array(literals(...LEAD_INTENTS))),
    sentenceKeys: v.optional(v.array(literals(...REPLY_KEYS))),
    /** Empty when nothing would have been sent. */
    replyText: v.optional(v.string()),
    handover: v.optional(v.boolean()),
    visitRequest: v.optional(v.object({ date: v.string(), time: v.string() })),
    model: v.string(),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    // Set together when a super admin rates a recorded reply.
    verdict: v.optional(leadShadowVerdictValidator),
    ratedAt: v.optional(v.number()),
    ratedBy: v.optional(v.id("users")),
    correctionText: v.optional(v.string()),
  })
    .index("by_org", ["orgId"])
    .index("by_org_customer_platform", ["orgId", "customerId", "platform"])
    .index("by_org_status_verdict", ["orgId", "status", "verdict"]),

  // Platform singleton: the master switch for AI drafts. No row reads as off.
  aiSettings: defineTable({
    draftsEnabled: v.boolean(),
    updatedAt: v.number(),
    updatedBy: v.id("users"),
  }),

  // Per-dealership switches. No row, or no field, reads as off.
  aiOrgSettings: defineTable({
    orgId: v.id("organizations"),
    draftsEnabled: v.boolean(),
    leadAgentShadowEnabled: v.optional(v.boolean()),
    updatedAt: v.number(),
    updatedBy: v.id("users"),
  })
    .index("by_org", ["orgId"])
    .index("by_draftsEnabled", ["draftsEnabled"]),

  // One row per provider. `ciphertext` and `iv` are base64 (AES-256-GCM, fresh
  // 96-bit IV per save, provider name as additional authenticated data).
  aiProviderKeys: defineTable({
    provider: aiProviderValidator,
    ciphertext: v.string(),
    iv: v.string(),
    keyVersion: v.number(),
    last4: v.string(),
    setAt: v.number(),
    setBy: v.id("users"),
  }).index("by_provider", ["provider"]),
};
