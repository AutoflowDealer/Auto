// @vitest-environment node
/** Lead agent shadow mode: the per-dealership switch, org deletion, and that nothing can send. */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { convexTestWithComponents, registerRateLimiter } from "../test-utils/convexTest";
import { expectAppError } from "../test-utils/expectAppError";
import { seedDealership } from "../test-utils/aiDraftsFixture";
import type { AiTest } from "../test-utils/aiDraftsFixture";
import schema from "./schema";
import { api, internal } from "./_generated/api";

const ORIGINAL_ALLOWLIST = process.env.SUPER_ADMIN_EMAILS;

beforeEach(() => {
  process.env.CLERK_JWT_ISSUER_DOMAIN ??= "https://test.clerk.accounts.dev";
  process.env.NEXT_PUBLIC_APP_URL ??= "https://test.example.com";
});

afterEach(() => {
  if (ORIGINAL_ALLOWLIST === undefined) delete process.env.SUPER_ADMIN_EMAILS;
  else process.env.SUPER_ADMIN_EMAILS = ORIGINAL_ALLOWLIST;
});

async function admin() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  registerRateLimiter(t);
  const d = await seedDealership(t);
  process.env.SUPER_ADMIN_EMAILS = `admin_${d.subject}@autoflow.dev`;
  return { t, d, asAdmin: t.withIdentity({ subject: `admin_${d.subject}` }) };
}

const settingsRows = (t: AiTest) => t.run((ctx) => ctx.db.query("aiOrgSettings").take(10));
const audits = (t: AiTest) => t.run((ctx) => ctx.db.query("adminAuditLog").take(10));
const shadowRows = (t: AiTest) => t.run((ctx) => ctx.db.query("leadAgentShadowReplies").take(10));

describe("the per-dealership switch", () => {
  test("only a super admin may change it", async () => {
    const { t, d } = await admin();
    await expectAppError(
      t.mutation(api.aiAdmin.setOrgLeadAgentShadow, { orgId: d.orgId, enabled: true }),
      "UNAUTHENTICATED",
      "Unauthenticated: You must be logged in."
    );
    await expectAppError(
      t.withIdentity({ subject: d.subject }).mutation(api.aiAdmin.setOrgLeadAgentShadow, { orgId: d.orgId, enabled: true }),
      "FORBIDDEN",
      "Forbidden: Super-admin access only."
    );
    expect(await settingsRows(t)).toHaveLength(0);
  });

  test("writes an audit row and leaves the other switch alone, in both directions", async () => {
    const { t, d, asAdmin } = await admin();
    await asAdmin.mutation(api.aiAdmin.setOrgLeadAgentShadow, { orgId: d.orgId, enabled: true });
    expect(await settingsRows(t)).toEqual([expect.objectContaining({ draftsEnabled: false, leadAgentShadowEnabled: true })]);
    await asAdmin.mutation(api.aiAdmin.setOrgAiDraftsEnabled, { orgId: d.orgId, enabled: true });
    expect(await settingsRows(t)).toEqual([expect.objectContaining({ draftsEnabled: true, leadAgentShadowEnabled: true })]);
    await asAdmin.mutation(api.aiAdmin.setOrgLeadAgentShadow, { orgId: d.orgId, enabled: false });
    expect(await settingsRows(t)).toEqual([expect.objectContaining({ draftsEnabled: true, leadAgentShadowEnabled: false })]);
    expect((await audits(t)).filter((row) => row.action === "lead_agent.shadow_switch")).toEqual([
      expect.objectContaining({ orgId: d.orgId, targetTable: "aiOrgSettings" }),
      expect.objectContaining({ orgId: d.orgId, targetTable: "aiOrgSettings" }),
    ]);
  });

  test("turning it off where there is no row writes nothing", async () => {
    const { t, d, asAdmin } = await admin();
    await asAdmin.mutation(api.aiAdmin.setOrgLeadAgentShadow, { orgId: d.orgId, enabled: false });
    expect(await settingsRows(t)).toHaveLength(0);
    expect(await audits(t)).toHaveLength(0);
  });

  test.each(["deletionRequestedAt", "destructivePurgeStartedAt"] as const)("refused while %s is set", async (field) => {
    const { t, d, asAdmin } = await admin();
    await t.run((ctx) => ctx.db.patch(d.orgId, { [field]: Date.now() }));
    await expectAppError(
      asAdmin.mutation(api.aiAdmin.setOrgLeadAgentShadow, { orgId: d.orgId, enabled: true }),
      "VALIDATION_FAILED",
      "This organization is being deleted."
    );
    expect(await settingsRows(t)).toHaveLength(0);
  });
});

describe("organization deletion", () => {
  test("removes the dealership's shadow rows and keeps another's", async () => {
    const { t, d, asAdmin } = await admin();
    const otherRowId = await t.run(async (ctx) => {
      const row = {
        customerId: d.customerId,
        platform: "instagram" as const,
        externalId: "mid_1",
        status: "recorded" as const,
        model: "test",
      };
      await ctx.db.insert("leadAgentShadowReplies", { ...row, orgId: d.orgId });
      const otherOrg = await ctx.db.insert("organizations", { name: "Other", createdAt: 1 });
      return await ctx.db.insert("leadAgentShadowReplies", { ...row, orgId: otherOrg });
    });
    const request = await asAdmin.mutation(api.adminOrgs.hardDeleteOrg, { orgId: d.orgId, confirmName: "Acme Motors" });
    let status: string | undefined = "RUNNING";
    for (let attempt = 0; attempt < 200 && status === "RUNNING"; attempt += 1) {
      await t.mutation(internal.adminOrgs.runDeletionRequestBatch, { requestId: request.requestId });
      status = (await t.run((ctx) => ctx.db.get(request.requestId)))?.status;
    }
    expect(status).toBe("COMPLETED");
    expect((await shadowRows(t)).map((row) => row._id)).toEqual([otherRowId]);
  });
});

describe("shadow never sends", () => {
  test("the lead agent files reference no send function and no other network path", () => {
    const folder = path.resolve(__dirname, "domains/ai/leadAgent");
    const files = [
      path.resolve(__dirname, "leadAgent.ts"),
      ...readdirSync(folder)
        .filter((name) => !name.endsWith(".test.ts"))
        .map((name) => path.join(folder, name)),
    ];
    expect(files.length).toBeGreaterThan(5);
    const forbidden =
      /sendDirectMessage|sendCommentReply|postDirectMessage|postCommentReply|send(Instagram|Facebook)DirectMessage|instagramApi|facebookApi|whatsappSend|\bfetch\(/;
    for (const file of files) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(forbidden);
    }
  });
});
