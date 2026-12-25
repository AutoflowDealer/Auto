import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * SCRUM-1171 S1: storage for the ads dashboard (docs/adr/2026-12-21-scrum1171-*).
 *
 * Meta is read-only here: these tables hold what Meta reported, never an instruction to Meta.
 * No token is stored in this slice. S2 adds the encrypted connection secret, in the
 * `domains/ai/keyCrypto.ts` AES-GCM pattern, never in plaintext on these rows.
 *
 * Money is stored as integer minor units in the account's own currency (`spendMinor` and
 * `currency` always travel together). Convex `v.number()` is a float64, so the writer (S3) must
 * reject anything that is not `Number.isSafeInteger` before it inserts; the schema cannot.
 * Dates are ISO calendar dates (`YYYY-MM-DD`) in the ad account's reporting day, as Meta
 * reports them, so a day is never shifted by the server's timezone.
 */

/** D11: the connection state of one Meta ad account. `lost` = access revoked; `failed` = Meta errored. */
export const metaAdAccountStatusValidator = v.union(
  v.literal("healthy"),
  v.literal("lost"),
  v.literal("failed"),
);

/** Where a lead's first ad touch was captured (ADR: first-touch credit). */
export const adAttributionSourceValidator = v.union(
  v.literal("leadgen"),
  v.literal("messenger"),
  v.literal("instagram"),
);

/** Stored on `leads.adAttribution`. Optional on the lead, so no migration is needed. */
export const adAttributionValidator = v.object({
  adId: v.string(),
  adsetId: v.optional(v.string()),
  campaignId: v.optional(v.id("adCampaigns")),
  metaCampaignId: v.optional(v.string()),
  source: adAttributionSourceValidator,
  capturedAt: v.number(),
});

/**
 * Stored on `orgSettings.ads`. `usdRate` is a decimal string so no float is stored; the
 * reader applies the 0.709 default when it is absent. `targetMaximumMinor` is an integer
 * in `targetCurrency` minor units.
 */
export const orgAdsSettingsValidator = v.object({
  targetMaximumMinor: v.optional(v.number()),
  targetCurrency: v.optional(v.string()),
  usdRate: v.optional(v.string()),
  aiSummaryEnabled: v.optional(v.boolean()),
});

/** S2: the state of one org's Meta ads connection. `disconnected` is a row with no secret. */
export const metaAdConnectionStatusValidator = v.union(
  v.literal("healthy"),
  v.literal("lost"),
  v.literal("failed"),
  v.literal("disconnected"),
);

/** An ad account discovered with the token and waiting for the owner to pick it (no secret, no money). */
export const pendingAdAccountValidator = v.object({
  accountId: v.string(),
  name: v.string(),
  currency: v.string(),
});

export const adsTables = {
  // S2: one row per org. `ciphertext`/`iv` are the AES-GCM sealed token (domain-separated key and
  // AAD, convex/ads/metaAdsCrypto.ts); no plaintext is ever stored. `generation` fences every async
  // result: connect and disconnect bump it, and a result carrying an older number is dropped.
  metaAdConnections: defineTable({
    orgId: v.id("organizations"),
    generation: v.number(),
    status: metaAdConnectionStatusValidator,
    reasonCode: v.optional(v.string()),
    ciphertext: v.optional(v.string()),
    iv: v.optional(v.string()),
    keyVersion: v.optional(v.number()),
    pendingAccounts: v.array(pendingAdAccountValidator),
    connectedAt: v.optional(v.number()),
    lastCheckedAt: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_org", ["orgId"]),

  metaAdAccounts: defineTable({
    orgId: v.id("organizations"),
    metaAccountId: v.string(),
    name: v.string(),
    currency: v.string(),
    status: metaAdAccountStatusValidator,
    // S2: why the account is `lost` or `failed` (a fixed code), and Meta's own `account_status`,
    // kept apart from our connection status. Both optional so S1 rows stay valid.
    reasonCode: v.optional(v.string()),
    metaAccountStatus: v.optional(v.number()),
    // D9: spend and leads keep separate freshness clocks; each moves only on a successful sync.
    lastSpendSyncAt: v.optional(v.number()),
    lastLeadsSyncAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_org_metaAccount", ["orgId", "metaAccountId"]),

  adCampaigns: defineTable({
    orgId: v.id("organizations"),
    accountId: v.id("metaAdAccounts"),
    metaCampaignId: v.string(),
    name: v.string(),
    // Meta's own status text (ACTIVE, PAUSED, ...); kept loose because Meta adds values.
    status: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_account", ["accountId"])
    .index("by_org_account_metaCampaign", ["orgId", "accountId", "metaCampaignId"]),

  // One row per campaign per day. The S3 cron re-fetches the last 28 days because Meta
  // restates figures inside that window, so rows are upserted by (campaignId, date).
  adInsightsDaily: defineTable({
    orgId: v.id("organizations"),
    accountId: v.id("metaAdAccounts"),
    campaignId: v.id("adCampaigns"),
    date: v.string(),
    spendMinor: v.number(),
    currency: v.string(),
    metaLeads: v.number(),
    fetchedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_org_account_date", ["orgId", "accountId", "date"])
    .index("by_campaign_date", ["campaignId", "date"]),
};
