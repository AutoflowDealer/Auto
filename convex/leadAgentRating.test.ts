// @vitest-environment node
/** A super admin lists and rates the lead agent's shadow replies (ADR 2026-12-23-scrum1181). */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import { expectAppError } from "../test-utils/expectAppError";
import { seedDealership } from "../test-utils/aiDraftsFixture";
import type { AiTest } from "../test-utils/aiDraftsFixture";
import schema from "./schema";
import type { PaginationOptions } from "convex/server";
import type { Infer } from "convex/values";
import { leadShadowVerdictValidator } from "./schema/ai.schema";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";

const ORIGINAL_ALLOWLIST = process.env.SUPER_ADMIN_EMAILS;
const NOW = new Date("2026-12-23T09:00:00Z");

beforeEach(() => {
  process.env.CLERK_JWT_ISSUER_DOMAIN ??= "https://test.clerk.accounts.dev";
  process.env.NEXT_PUBLIC_APP_URL ??= "https://test.example.com";
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  if (ORIGINAL_ALLOWLIST === undefined) delete process.env.SUPER_ADMIN_EMAILS;
  else process.env.SUPER_ADMIN_EMAILS = ORIGINAL_ALLOWLIST;
});

async function admin() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  const d = await seedDealership(t);
  process.env.SUPER_ADMIN_EMAILS = `admin_${d.subject}@autoflow.dev`;
  return { t, d, asAdmin: t.withIdentity({ subject: `admin_${d.subject}` }) };
}

type Ctx = Awaited<ReturnType<typeof admin>>;
type ReplyFields = Partial<Omit<Doc<"leadAgentShadowReplies">, "_id" | "_creationTime">>;
type Verdict = Infer<typeof leadShadowVerdictValidator>;

async function insertReply({ t, d }: Pick<Ctx, "t" | "d">, over: ReplyFields = {}) {
  return await t.run((ctx) =>
    ctx.db.insert("leadAgentShadowReplies", {
      orgId: d.orgId,
      customerId: d.customerId,
      platform: "instagram",
      externalId: "mid_secret",
      status: "recorded",
      locale: "en",
      intents: ["availability"],
      sentenceKeys: ["available"],
      replyText: "Still available.",
      handover: false,
      model: "claude-test-model",
      inputTokens: 100,
      outputTokens: 20,
      ...over,
    })
  );
}

const insertFailed = (c: Pick<Ctx, "t" | "d">) =>
  insertReply(c, {
    status: "failed",
    failureReason: "provider_error",
    locale: undefined,
    intents: undefined,
    sentenceKeys: undefined,
    replyText: undefined,
    handover: undefined,
  });

const firstPage = { numItems: 50, cursor: null };
const otherOrg = (t: AiTest) => t.run((ctx) => ctx.db.insert("organizations", { name: "Other", createdAt: 1 }));
const stored = (t: AiTest, id: Id<"leadAgentShadowReplies">) => t.run((ctx) => ctx.db.get(id));
const ratingAudits = async (t: AiTest) =>
  (await t.run((ctx) => ctx.db.query("adminAuditLog").take(20))).filter((row) => row.action === "lead_agent.shadow_rating");

async function list(c: Ctx, filter?: "unrated" | Verdict, paginationOpts: PaginationOptions = firstPage) {
  return await c.asAdmin.query(api.aiAdmin.listLeadAgentShadowReplies, { orgId: c.d.orgId, filter, paginationOpts });
}

const rate = (c: Ctx, replyId: Id<"leadAgentShadowReplies">, verdict: Verdict) =>
  c.asAdmin.mutation(api.aiAdmin.rateLeadAgentShadowReply, { replyId, verdict });

describe("only a super admin", () => {
  test("may list or rate; a signed-out caller and a dealership member are refused", async () => {
    const c = await admin();
    const replyId = await insertReply(c);
    const callers = [
      [c.t, "UNAUTHENTICATED", "Unauthenticated: You must be logged in."],
      [c.t.withIdentity({ subject: c.d.subject }), "FORBIDDEN", "Forbidden: Super-admin access only."],
    ] as const;
    for (const [caller, code, message] of callers) {
      await expectAppError(
        caller.query(api.aiAdmin.listLeadAgentShadowReplies, { orgId: c.d.orgId, paginationOpts: firstPage }),
        code,
        message
      );
      await expectAppError(
        caller.mutation(api.aiAdmin.rateLeadAgentShadowReply, { replyId, verdict: "correct" }),
        code,
        message
      );
    }
    expect((await stored(c.t, replyId))?.verdict).toBeUndefined();
    expect(await ratingAudits(c.t)).toHaveLength(0);
  });
});

describe("the list", () => {
  test("holds one dealership's rows only", async () => {
    const c = await admin();
    const mine = await insertReply(c);
    await insertReply(c, { orgId: await otherOrg(c.t) });
    expect((await list(c)).page.map((row) => row._id)).toEqual([mine]);
  });

  test("a filtered list holds one dealership's rows only", async () => {
    const c = await admin();
    const orgId = await otherOrg(c.t);
    const unrated = await insertReply(c);
    const correct = await insertReply(c, { verdict: "correct" });
    await insertReply(c, { orgId });
    await insertReply(c, { orgId, verdict: "correct" });
    expect((await list(c, "unrated")).page.map((row) => row._id)).toEqual([unrated]);
    expect((await list(c, "correct")).page.map((row) => row._id)).toEqual([correct]);
  });

  test("returns exactly the allowed fields, never the message, phone, external id, model or token counts", async () => {
    const c = await admin();
    await c.t.run((ctx) => ctx.db.patch(c.d.customerId, { phone: "+962790000000" }));
    const replyId = await insertReply(c, {
      vehicleLabel: "2025 BYD Qin L",
      visitRequest: { date: "2026-12-24", time: "10:00" },
    });
    await rate(c, replyId, "correct");
    const [row] = (await list(c)).page;
    expect(row).toEqual({
      _id: replyId,
      _creationTime: expect.any(Number),
      platform: "instagram",
      customerName: "Cust Omer",
      vehicleLabel: "2025 BYD Qin L",
      status: "recorded",
      locale: "en",
      intents: ["availability"],
      replyText: "Still available.",
      handover: false,
      visitRequest: { date: "2026-12-24", time: "10:00" },
      verdict: "correct",
      ratedAt: NOW.getTime(),
    });
  });

  test("a failed row carries its reason and no reply", async () => {
    const c = await admin();
    const replyId = await insertFailed(c);
    expect((await list(c)).page).toEqual([
      {
        _id: replyId,
        _creationTime: expect.any(Number),
        platform: "instagram",
        customerName: "Cust Omer",
        status: "failed",
        failureReason: "provider_error",
      },
    ]);
  });

  test.each<[string, (c: Ctx) => Promise<unknown>]>([
    ["belongs to another dealership", async (c) => {
      const orgId = await otherOrg(c.t);
      await c.t.run((ctx) => ctx.db.patch(c.d.customerId, { orgId }));
    }],
    ["was deleted", (c) => c.t.run((ctx) => ctx.db.delete(c.d.customerId))],
    ["was soft-deleted", (c) => c.t.run((ctx) => ctx.db.patch(c.d.customerId, { isDeleted: true }))],
  ])("gives no name when the customer %s", async (_label, change) => {
    const c = await admin();
    await insertReply(c);
    await change(c);
    expect((await list(c)).page.map((row) => row.customerName)).toEqual([null]);
  });

  test("each filter returns its own rows, newest first; unrated leaves out failed rows", async () => {
    const c = await admin();
    const ids = {
      correct: await insertReply(c),
      wrong_fact: await insertReply(c),
      wrong_reply: await insertReply(c),
      older: await insertReply(c),
      newer: await insertReply(c),
    };
    const failed = await insertFailed(c);
    for (const verdict of ["correct", "wrong_fact", "wrong_reply"] as const) await rate(c, ids[verdict], verdict);
    const found = async (filter?: "unrated" | Verdict) => (await list(c, filter)).page.map((row) => row._id);
    expect(await found("unrated")).toEqual([ids.newer, ids.older]);
    expect(await found("correct")).toEqual([ids.correct]);
    expect(await found("wrong_fact")).toEqual([ids.wrong_fact]);
    expect(await found("wrong_reply")).toEqual([ids.wrong_reply]);
    expect(await found()).toEqual([failed, ids.newer, ids.older, ids.wrong_reply, ids.wrong_fact, ids.correct]);
  });

  test.each([undefined, "unrated"] as const)("pages newest first without gaps (filter %s)", async (filter) => {
    const c = await admin();
    const inserted: Id<"leadAgentShadowReplies">[] = [];
    for (let index = 0; index < 5; index += 1) inserted.push(await insertReply(c));
    const seen: Id<"leadAgentShadowReplies">[] = [];
    let cursor: string | null = null;
    for (let pass = 0; pass < 5; pass += 1) {
      const result: Awaited<ReturnType<typeof list>> = await list(c, filter, { numItems: 2, cursor });
      expect(result.page.length).toBeLessThanOrEqual(2);
      seen.push(...result.page.map((row) => row._id));
      cursor = result.continueCursor;
      if (result.isDone) break;
    }
    expect(seen).toEqual([...inserted].reverse());
  });

  test("the server caps a page at 50 rows", async () => {
    const c = await admin();
    const inserted: Id<"leadAgentShadowReplies">[] = [];
    for (let index = 0; index < 51; index += 1) inserted.push(await insertReply(c));
    const result = await list(c, undefined, { numItems: 500, cursor: null });
    // Everything but the oldest, newest first.
    expect(result.page.map((row) => row._id)).toEqual(inserted.slice(1).reverse());
    expect(result.isDone).toBe(false);
  });

  // endCursor overrides numItems, so only the server's row limit bounds this read.
  test("a distant endCursor and a caller's own row limit cannot widen a page past 100 rows", async () => {
    const c = await admin();
    for (let index = 0; index < 160; index += 1) await insertReply(c);
    let cursor: string | null = null;
    for (let pass = 0; pass < 3; pass += 1) {
      const result: Awaited<ReturnType<typeof list>> = await list(c, undefined, { numItems: 50, cursor });
      expect(result.page).toHaveLength(50);
      expect(result.pageStatus).not.toBe("SplitRequired");
      cursor = result.continueCursor;
    }
    const wide = await list(c, undefined, { numItems: 1, cursor: null, endCursor: cursor, maximumRowsRead: 1000000 });
    expect(wide.page).toHaveLength(100);
    expect(wide.pageStatus).toBe("SplitRequired");
  });
});

describe("rating", () => {
  test("changes only the rating fields and writes an audit row", async () => {
    const c = await admin();
    const replyId = await insertReply(c);
    const before = await stored(c.t, replyId);
    await rate(c, replyId, "wrong_fact");
    expect(await stored(c.t, replyId)).toEqual({
      ...before,
      verdict: "wrong_fact",
      ratedAt: NOW.getTime(),
      ratedBy: c.d.adminId,
    });
    expect(await ratingAudits(c.t)).toEqual([
      expect.objectContaining({
        actorUserId: c.d.adminId,
        orgId: c.d.orgId,
        targetTable: "leadAgentShadowReplies",
        targetId: replyId,
        before: { verdict: null },
        after: { verdict: "wrong_fact" },
      }),
    ]);
  });

  test("the same verdict again changes nothing; a new one replaces it and is audited", async () => {
    const c = await admin();
    const replyId = await insertReply(c);
    await rate(c, replyId, "correct");
    vi.setSystemTime(NOW.getTime() + 60_000);
    await rate(c, replyId, "correct");
    expect((await stored(c.t, replyId))?.ratedAt).toBe(NOW.getTime());
    expect(await ratingAudits(c.t)).toHaveLength(1);
    await rate(c, replyId, "wrong_reply");
    expect(await stored(c.t, replyId)).toMatchObject({ verdict: "wrong_reply", ratedAt: NOW.getTime() + 60_000 });
    expect((await ratingAudits(c.t))[1]).toMatchObject({
      before: { verdict: "correct" },
      after: { verdict: "wrong_reply" },
    });
  });

  test("refuses a reply that does not exist", async () => {
    const c = await admin();
    const replyId = await insertReply(c);
    await c.t.run((ctx) => ctx.db.delete(replyId));
    await expectAppError(rate(c, replyId, "correct"), "VALIDATION_FAILED", "Shadow reply not found.");
    expect(await ratingAudits(c.t)).toHaveLength(0);
  });

  test("refuses a failed row", async () => {
    const c = await admin();
    const replyId = await insertFailed(c);
    await expectAppError(rate(c, replyId, "correct"), "VALIDATION_FAILED", "Only a recorded reply can be rated.");
    expect((await stored(c.t, replyId))?.verdict).toBeUndefined();
    expect(await ratingAudits(c.t)).toHaveLength(0);
  });

  test.each(["deletionRequestedAt", "destructivePurgeStartedAt"] as const)("refused while %s is set", async (field) => {
    const c = await admin();
    const replyId = await insertReply(c);
    await c.t.run((ctx) => ctx.db.patch(c.d.orgId, { [field]: Date.now() }));
    await expectAppError(rate(c, replyId, "correct"), "VALIDATION_FAILED", "This organization is being deleted.");
    expect((await stored(c.t, replyId))?.verdict).toBeUndefined();
    expect(await ratingAudits(c.t)).toHaveLength(0);
  });
});

describe("the dealership's AI settings", () => {
  test.each<[string, boolean | undefined | "no row", boolean]>([
    ["there is no row", "no row", false],
    ["the switch was never set", undefined, false],
    ["the switch is on", true, true],
  ])("shadow reads correctly when %s", async (_label, value, expected) => {
    const c = await admin();
    if (value !== "no row") {
      await c.t.run((ctx) =>
        ctx.db.insert("aiOrgSettings", {
          orgId: c.d.orgId,
          draftsEnabled: true,
          leadAgentShadowEnabled: value,
          updatedAt: Date.now(),
          updatedBy: c.d.adminId,
        })
      );
    }
    expect(await c.asAdmin.query(api.aiAdmin.getOrgAiSettings, { orgId: c.d.orgId })).toEqual({
      draftsEnabled: value !== "no row",
      leadAgentShadowEnabled: expected,
    });
  });
});
