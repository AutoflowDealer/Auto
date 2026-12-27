import { afterEach, beforeEach, vi } from "vitest";
import { convexTestWithComponents, registerRateLimiter } from "./convexTest";
import {
  MASTER_KEY,
  anthropicMessage,
  pauseScheduler,
  seedDealership,
  stubNetwork,
  switchOnAi,
} from "./aiDraftsFixture";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

beforeEach(() => {
  vi.stubEnv("AI_KEY_ENCRYPTION_KEY", MASTER_KEY);
  vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", "https://test.clerk.accounts.dev");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://test.example.com");
  vi.stubEnv("AUTOFLOW_DEPLOYMENT_CLASS", undefined);
  pauseScheduler();
  vi.setSystemTime(new Date("2026-12-27T09:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

export async function setup(output: object, permissions: string[] = ["create:tasks", "view:tasks"]) {
  const t = convexTestWithComponents(schema, import.meta.glob("../convex/**/*.*s"));
  registerRateLimiter(t);
  const d = await seedDealership(t);
  const { orgId } = d;
  const role = await t.run(async (ctx) => {
    const r = await ctx.db.query("roles").first();
    if (!r) throw Error("missing fixture");
    await ctx.db.patch(r._id, { permissions });
    return r._id;
  });
  await switchOnAi(t, d);
  const net = stubNetwork(() => anthropicMessage(JSON.stringify(output)));
  const caller = t.withIdentity({ subject: d.subject });
  const ask = (message: string, listing?: string) =>
    caller.action(api.dealerAssistant.send, {
      orgId,
      message,
      ar: false,
      listing,
    });
  return { t, d, orgId, role, net, caller, ask };
}
