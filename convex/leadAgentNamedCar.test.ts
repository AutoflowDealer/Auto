// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTestWithComponents, registerRateLimiter } from "../test-utils/convexTest";
import { MASTER_KEY, seedDealership, stubNetwork, switchOnAi } from "../test-utils/aiDraftsFixture";
import type { AiTest, Dealership } from "../test-utils/aiDraftsFixture";
import { FB_SENDER, IG_SENDER, answer, runJobs, send } from "../test-utils/leadAgentFixture";
import schema from "./schema";

const ORIGINAL_MASTER = process.env.AI_KEY_ENCRYPTION_KEY;
const ORIGINAL_CLASS = process.env.AUTOFLOW_DEPLOYMENT_CLASS;

beforeEach(() => {
  process.env.AI_KEY_ENCRYPTION_KEY = MASTER_KEY;
  process.env.CLERK_JWT_ISSUER_DOMAIN ??= "https://test.clerk.accounts.dev";
  process.env.NEXT_PUBLIC_APP_URL ??= "https://test.example.com";
  delete process.env.AUTOFLOW_DEPLOYMENT_CLASS;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  if (ORIGINAL_MASTER === undefined) delete process.env.AI_KEY_ENCRYPTION_KEY;
  else process.env.AI_KEY_ENCRYPTION_KEY = ORIGINAL_MASTER;
  if (ORIGINAL_CLASS === undefined) delete process.env.AUTOFLOW_DEPLOYMENT_CLASS;
  else process.env.AUTOFLOW_DEPLOYMENT_CLASS = ORIGINAL_CLASS;
});

/** A dealership in shadow mode whose customer's conversation is linked to a 2025 BYD Qin L. */
async function ready(): Promise<{ t: AiTest; d: Dealership }> {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  registerRateLimiter(t);
  const d = await seedDealership(t);
  await t.run((ctx) => ctx.db.patch(d.customerId, { instagramUserId: IG_SENDER, facebookUserId: FB_SENDER }));
  await switchOnAi(t, d, { org: false });
  await t.run((ctx) =>
    ctx.db.insert("aiOrgSettings", {
      orgId: d.orgId,
      draftsEnabled: false,
      leadAgentShadowEnabled: true,
      updatedAt: Date.now(),
      updatedBy: d.adminId,
    })
  );
  return { t, d };
}

const rows = (t: AiTest) => t.run((ctx) => ctx.db.query("leadAgentShadowReplies").take(10));

describe("SCRUM-1051: the older linked car and a newer unlinked message", () => {
  test.each([
    ["another model in Arabic", "طيب والنانو بوكس متوفر؟"],
    ["another make", "عندكم تويوتا متوفرة؟"],
    ["another year", "في منها موديل 2021؟"],
  ])("an unlinked message naming %s leaves the conversation's car unknown", async (_label, text) => {
    const { t, d } = await ready();
    stubNetwork(() => answer());
    await send(t, d, text);
    await runJobs(t);
    const [row] = await rows(t);
    expect(row.vehicleLabel).toBeUndefined();
    expect(row.vehicleFacts).toBeUndefined();
    expect(row.replyText).not.toContain("BYD");
  });

  test.each(["هل Qin L لسّا متوفرة؟", "BYD متوفرة؟", "كيف أقدر أشوفها؟"])("%s keeps the older linked car", async (text) => {
    const { t, d } = await ready();
    stubNetwork(() => answer());
    await send(t, d, text);
    await runJobs(t);
    expect((await rows(t))[0].vehicleLabel).toBe("2025 BYD Qin L");
  });
});
