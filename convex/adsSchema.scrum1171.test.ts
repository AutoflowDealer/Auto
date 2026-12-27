import { describe, expect, test } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import schema from "./schema";

// SCRUM-1171 S1: the schema accepts what the later slices will write, rejects what they must not,
// and the three read paths named in the plan (by org, by org+account+date, by campaign+date) exist.
// No token field exists in this slice (S2 adds encrypted storage).

async function seed() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  const base = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Ads schema dealer", createdAt: 1 });
    const otherOrgId = await ctx.db.insert("organizations", { name: "Other dealer", createdAt: 1 });
    return { orgId, otherOrgId };
  });
  return { t, ...base };
}

describe("ads schema (SCRUM-1171 S1)", () => {
  test("accounts, campaigns and daily insights store integer minor-unit spend and read back by the planned indexes", async () => {
    const { t, orgId, otherOrgId } = await seed();
    const { accountId, campaignId } = await t.run(async (ctx) => {
      const accountId = await ctx.db.insert("metaAdAccounts", {
        orgId, metaAccountId: "act_1", name: "Bloom Cars", currency: "AED", status: "healthy",
        lastSpendSyncAt: 10, lastLeadsSyncAt: 5, createdAt: 1, updatedAt: 1,
      });
      await ctx.db.insert("metaAdAccounts", {
        orgId: otherOrgId, metaAccountId: "act_2", name: "Other", currency: "USD", status: "lost", createdAt: 1, updatedAt: 1,
      });
      const campaignId = await ctx.db.insert("adCampaigns", {
        orgId, accountId, metaCampaignId: "c_1", name: "Spring", status: "ACTIVE", createdAt: 1, updatedAt: 1,
      });
      for (const [date, spendMinor] of [["2026-12-01", 12_345], ["2026-12-02", 0], ["2026-12-03", 500]] as const) {
        await ctx.db.insert("adInsightsDaily", {
          orgId, accountId, campaignId, date, spendMinor, currency: "AED", metaLeads: 2, fetchedAt: 99,
        });
      }
      return { accountId, campaignId };
    });

    await t.run(async (ctx) => {
      const accounts = await ctx.db.query("metaAdAccounts").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect();
      expect(accounts.map((a) => a.metaAccountId)).toEqual(["act_1"]);
      const byMeta = await ctx.db.query("metaAdAccounts").withIndex("by_org_metaAccount", (q) => q.eq("orgId", orgId).eq("metaAccountId", "act_1")).unique();
      expect(byMeta?.status).toBe("healthy");

      const campaign = await ctx.db.query("adCampaigns")
        .withIndex("by_org_account_metaCampaign", (q) => q.eq("orgId", orgId).eq("accountId", accountId).eq("metaCampaignId", "c_1")).unique();
      expect(campaign?._id).toBe(campaignId);
      expect(await ctx.db.query("adCampaigns").withIndex("by_account", (q) => q.eq("accountId", accountId)).collect()).toHaveLength(1);

      const window = await ctx.db.query("adInsightsDaily")
        .withIndex("by_org_account_date", (q) => q.eq("orgId", orgId).eq("accountId", accountId).gte("date", "2026-12-02").lte("date", "2026-12-03"))
        .collect();
      expect(window.map((r) => r.date)).toEqual(["2026-12-02", "2026-12-03"]);
      const byCampaign = await ctx.db.query("adInsightsDaily").withIndex("by_campaign_date", (q) => q.eq("campaignId", campaignId)).collect();
      expect(byCampaign.map((r) => r.spendMinor)).toEqual([12_345, 0, 500]);
      expect(byCampaign.every((r) => Number.isSafeInteger(r.spendMinor))).toBe(true);
      expect(await ctx.db.query("adInsightsDaily").withIndex("by_org", (q) => q.eq("orgId", otherOrgId)).collect()).toEqual([]);
    });
  });

  test("an account status outside healthy, lost and failed is refused", async () => {
    const { t, orgId } = await seed();
    await expect(
      t.run((ctx) =>
        ctx.db.insert("metaAdAccounts", {
          orgId, metaAccountId: "act_x", name: "x", currency: "AED", status: "connected" as never, createdAt: 1, updatedAt: 1,
        }),
      ),
    ).rejects.toThrow();
  });

  test("the account row has no token field in this slice", async () => {
    const { t, orgId } = await seed();
    await expect(
      t.run((ctx) =>
        ctx.db.insert("metaAdAccounts", {
          orgId, metaAccountId: "act_t", name: "t", currency: "AED", status: "healthy", createdAt: 1, updatedAt: 1,
          accessToken: "secret",
        } as never),
      ),
    ).rejects.toThrow();
  });

  test("leads take an optional adAttribution and orgSettings an optional ads block; both stay optional", async () => {
    const { t, orgId } = await seed();
    await t.run(async (ctx) => {
      const customerId = await ctx.db.insert("customers", { orgId, firstName: "A", lastName: "B" } as never);
      const plain = await ctx.db.insert("leads", { orgId, customerId, source: "walk-in", stage: "NEW" });
      expect((await ctx.db.get(plain))?.adAttribution).toBeUndefined();

      const accountId = await ctx.db.insert("metaAdAccounts", {
        orgId, metaAccountId: "act_1", name: "n", currency: "AED", status: "healthy", createdAt: 1, updatedAt: 1,
      });
      const campaignId = await ctx.db.insert("adCampaigns", {
        orgId, accountId, metaCampaignId: "c_1", name: "c", status: "ACTIVE", createdAt: 1, updatedAt: 1,
      });
      const attributed = await ctx.db.insert("leads", {
        orgId, customerId, source: "facebook", stage: "NEW",
        adAttribution: { adId: "ad_1", adsetId: "as_1", campaignId, metaCampaignId: "c_1", source: "leadgen", capturedAt: 5 },
      });
      expect((await ctx.db.get(attributed))?.adAttribution?.source).toBe("leadgen");
      const minimal = await ctx.db.insert("leads", {
        orgId, customerId, source: "instagram", stage: "NEW", adAttribution: { adId: "ad_2", source: "instagram", capturedAt: 6 },
      });
      expect((await ctx.db.get(minimal))?.adAttribution?.adsetId).toBeUndefined();

      const settings = await ctx.db.insert("orgSettings", {
        orgId, currency: "AED", currencySymbol: "AED", enabledPaymentTypes: [],
        ads: { targetMaximumMinor: 250_000, targetCurrency: "AED", usdRate: "0.709", aiSummaryEnabled: true },
      });
      expect((await ctx.db.get(settings))?.ads?.usdRate).toBe("0.709");
      const emptyAds = await ctx.db.insert("orgSettings", {
        orgId, currency: "AED", currencySymbol: "AED", enabledPaymentTypes: [], ads: {},
      });
      expect((await ctx.db.get(emptyAds))?.ads).toEqual({});
    });
  });

  test("WhatsApp attribution is accepted, organic attribution is refused, and the USD rate is a string", async () => {
    const { t, orgId } = await seed();
    await t.run(async (ctx) => {
      const customerId = await ctx.db.insert("customers", { orgId, firstName: "A", lastName: "B" } as never);
      await expect(ctx.db.insert("leads", {
        orgId, customerId, source: "WhatsApp", stage: "NEW",
        adAttribution: { adId: "1234", source: "whatsapp", capturedAt: 1 },
      })).resolves.toBeDefined();
      await expect(
        ctx.db.insert("leads", {
          orgId, customerId, source: "facebook", stage: "NEW",
          adAttribution: { adId: "ad_1", source: "organic" as never, capturedAt: 1 },
        }),
      ).rejects.toThrow();
      await expect(
        ctx.db.insert("orgSettings", {
          orgId, currency: "AED", currencySymbol: "AED", enabledPaymentTypes: [], ads: { usdRate: 0.709 as never },
        }),
      ).rejects.toThrow();
    });
  });
});
