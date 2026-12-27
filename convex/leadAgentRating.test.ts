// @vitest-environment node
/** A super admin lists and rates the lead agent's shadow replies (ADR 2026-12-23-scrum1181). */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import { expectAppError } from "../test-utils/expectAppError";
import { seedDealership } from "../test-utils/aiDraftsFixture";
import type { AiTest } from "../test-utils/aiDraftsFixture";
import schema from "./schema";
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

async function list(c: Ctx, filter?: "unrated" | Verdict, paginationOpts: { numItems: number; cursor: string | null } = firstPage) {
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
    const vehicleFacts = {
      vin: "LC0C14DA5S0000001",
      status: "AVAILABLE",
      mileage: 1200,
      color: "Black",
      transmission: "Automatic",
      inspectionPassed: false,
    };
    const replyId = await insertReply(c, {
      vehicleLabel: "2025 BYD Qin L",
      vehicleFacts,
      visitRequest: { date: "2026-12-24", time: "10:00" },
    });
    await rate(c, replyId, "correct");
    const [row] = (await list(c)).page;
    expect(row).toEqual({
      _id: replyId,
      _creationTime: expect.any(Number),
      platform: "instagram",
      customerName: "Cust Omer",
      customerKey: c.d.customerId,
      vehicleLabel: "2025 BYD Qin L",
      vehicleFacts,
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
        customerKey: c.d.customerId,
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

  test("shows only the matched original DM under live audited access for the same dealership", async () => {
    const c = await admin();
    const externalId = `ig_dm_${c.d.subject}`;
    const instagramText = "Is this car still available? 🚗";
    const facebookText = "Where can I see it?";
    await c.t.run(async (ctx) => {
      const event = await ctx.db.query("instagramEvents").filter((q) => q.eq(q.field("externalId"), externalId)).first();
      if (!event) throw new Error("Missing Instagram event");
      await ctx.db.patch(event._id, { text: `${instagramText} ad context` });
    });
    const replyId = await insertReply(c, { externalId, senderTextLength: instagramText.length });
    const legacyReply = await insertReply(c, { externalId });
    const otherCustomer = await c.t.run((ctx) => ctx.db.insert("customers", {
      orgId: c.d.orgId, firstName: "Cust", lastName: "Omer",
    }));
    await c.t.run((ctx) => ctx.db.insert("facebookEvents", {
      orgId: c.d.orgId, externalId, customerId: c.d.customerId,
      senderFacebookId: "same-platform-independent-id", kind: "dm", text: `${facebookText} copied conversation context`,
    }));
    const messengerReply = await insertReply(c, { externalId, platform: "facebook", senderTextLength: facebookText.length });
    const mismatched = await insertReply(c, { externalId, customerId: otherCustomer });
    const missing = await insertReply(c);
    const listOriginals = async () => (await c.asAdmin.query(api.aiAdmin.listLeadAgentShadowReplies, {
      orgId: c.d.orgId, paginationOpts: firstPage, includeOriginalMessages: true,
    })).page;

    expect((await listOriginals()).every((row) => row.originalMessage === undefined)).toBe(true);
    const grant = await c.asAdmin.mutation(api.adminImpersonation.startImpersonation, {
      orgId: c.d.orgId, targetUserId: c.d.userId, reason: "Compare replies",
    });
    const rows = await listOriginals();
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ _id: replyId, customerKey: c.d.customerId, originalMessage: instagramText, originalMessageExact: true }),
      expect.objectContaining({ _id: messengerReply, customerKey: c.d.customerId, originalMessage: facebookText, originalMessageExact: true }),
      expect.objectContaining({ _id: legacyReply, originalMessage: `${instagramText} ad context`, originalMessageExact: false }),
      expect.objectContaining({ _id: mismatched, customerKey: otherCustomer, originalMessage: null }),
      expect.objectContaining({ _id: missing, customerKey: c.d.customerId, originalMessage: null }),
    ]));
    expect((await list(c)).page.every((row) => row.originalMessage === undefined)).toBe(true);
    await c.t.run((ctx) => ctx.db.insert("instagramEvents", {
      orgId: c.d.orgId, externalId, kind: "dm", senderInstagramId: "duplicate",
      customerId: c.d.customerId, text: "Ambiguous event",
    }));
    expect((await listOriginals()).find((row) => row._id === replyId)?.originalMessage).toBeNull();
    vi.setSystemTime(grant.expiresAt + 1);
    expect((await listOriginals()).every((row) => row.originalMessage === undefined)).toBe(true);
  });

  test("an impersonated member without lead-view permission cannot reveal messages", async () => {
    const c = await admin();
    await insertReply(c, { externalId: `ig_dm_${c.d.subject}` });
    await c.t.run(async (ctx) => {
      const role = await ctx.db.query("roles").filter((q) => q.eq(q.field("orgId"), c.d.orgId)).first();
      if (!role) throw new Error("Missing staff role");
      await ctx.db.patch(role._id, { permissions: [] });
    });
    await c.asAdmin.mutation(api.adminImpersonation.startImpersonation, {
      orgId: c.d.orgId, targetUserId: c.d.userId, reason: "Check restricted roles",
    });
    const result = await c.asAdmin.query(api.aiAdmin.listLeadAgentShadowReplies, {
      orgId: c.d.orgId, paginationOpts: firstPage, includeOriginalMessages: true,
    });
    expect(result.page).toHaveLength(1);
    expect(result.page[0].originalMessage).toBeUndefined();
  });

  test.each(["grant revoked", "Social Inbox entitlement removed"] as const)(
    "hides the original when access changes with the %s",
    async (change) => {
      const c = await admin();
      await insertReply(c, { externalId: `ig_dm_${c.d.subject}` });
      await c.asAdmin.mutation(api.adminImpersonation.startImpersonation, {
        orgId: c.d.orgId, targetUserId: c.d.userId, reason: "Verify review access",
      });
      const read = () => c.asAdmin.query(api.aiAdmin.listLeadAgentShadowReplies, {
        orgId: c.d.orgId, paginationOpts: firstPage, includeOriginalMessages: true,
      });
      expect((await read()).page[0].originalMessage).toBe("Is this car still available?");
      if (change === "grant revoked") {
        await c.asAdmin.mutation(api.adminImpersonation.endImpersonation, {});
      } else {
        await c.t.run(async (ctx) => {
          const subscription = await ctx.db.query("subscriptions").filter((q) => q.eq(q.field("orgId"), c.d.orgId)).first();
          if (!subscription) throw new Error("Missing subscription");
          await ctx.db.patch(subscription._id, { plan: "free" });
        });
      }
      expect((await read()).page[0].originalMessage).toBeUndefined();
    },
  );

  test("the review member picker shows authorized active staff only to a super admin", async () => {
    const c = await admin();
    const other = await seedDealership(c.t, { subject: "different-org" });
    await c.t.run(async (ctx) => {
      const validRole = await ctx.db.query("roles").filter((q) => q.eq(q.field("orgId"), c.d.orgId)).first();
      if (!validRole) throw new Error("Missing staff role");
      const noViewRole = await ctx.db.insert("roles", { orgId: c.d.orgId, name: "No leads", permissions: [] });
      const noView = await ctx.db.insert("users", { clerkId: "no-view", email: "no-view@example.test" });
      const offboarding = await ctx.db.insert("users", { clerkId: "offboarding", email: "offboarding@example.test" });
      await ctx.db.insert("memberships", { orgId: c.d.orgId, roleId: noViewRole, userId: noView });
      await ctx.db.insert("memberships", {
        orgId: c.d.orgId, roleId: validRole._id, userId: offboarding, offboardingStatus: "PENDING_EXTERNAL_REMOVAL",
      });
    });
    const args = { orgId: c.d.orgId, paginationOpts: firstPage };
    expect((await c.asAdmin.query(api.aiAdmin.listLeadReviewMembers, args)).page).toEqual([
      { userId: c.d.userId, name: "Sales" },
    ]);
    expect((await c.asAdmin.query(api.aiAdmin.listLeadReviewMembers, { ...args, orgId: other.orgId })).page)
      .toEqual([{ userId: other.userId, name: "Sales" }]);
    await expectAppError(
      c.t.withIdentity({ subject: c.d.subject }).query(api.aiAdmin.listLeadReviewMembers, args),
      "FORBIDDEN",
      "Forbidden: Super-admin access only.",
    );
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
});

describe("rating", () => {
  test.each(["offboarding", "foreign role", "deleted role"] as const)(
    "refuses to start a review session for a target with %s",
    async (change) => {
      const c = await admin();
      const other = await seedDealership(c.t, { subject: "foreign-role" });
      await c.t.run(async (ctx) => {
        const membership = await ctx.db.query("memberships")
          .withIndex("by_org_user", (q) => q.eq("orgId", c.d.orgId).eq("userId", c.d.userId)).unique();
        const otherRole = await ctx.db.query("roles").withIndex("by_org", (q) => q.eq("orgId", other.orgId)).first();
        if (!membership || !otherRole) throw new Error("Missing test membership or role");
        if (change === "offboarding") {
          await ctx.db.patch(membership._id, { offboardingStatus: "PENDING_EXTERNAL_REMOVAL" });
        } else if (change === "foreign role") {
          await ctx.db.patch(membership._id, { roleId: otherRole._id });
        } else {
          await ctx.db.patch(membership.roleId, { isDeleted: true });
        }
      });
      await expectAppError(c.asAdmin.mutation(api.adminImpersonation.startImpersonation, {
        orgId: c.d.orgId, targetUserId: c.d.userId, reason: "Review eligibility",
      }), "FORBIDDEN", "The target membership is unavailable.");
    },
  );

  test.each(["expiry", "target offboarding", "wrong grant org", "wrong grant actor", "wrong grant membership"] as const)(
    "hides private review data and refuses correction changes after %s",
    async (change) => {
      const c = await admin();
      const other = await otherOrg(c.t);
      const replyId = await insertReply(c, {
        externalId: `ig_dm_${c.d.subject}`, verdict: "wrong_reply", correctionText: "Saved correction.",
      });
      const session = await c.asAdmin.mutation(api.adminImpersonation.startImpersonation, {
        orgId: c.d.orgId, targetUserId: c.d.userId, reason: "Review data access",
      });
      const read = () => c.asAdmin.query(api.aiAdmin.listLeadAgentShadowReplies, {
        orgId: c.d.orgId, paginationOpts: firstPage, includeOriginalMessages: true,
      });
      expect((await read()).page[0]).toMatchObject({
        originalMessage: "Is this car still available?", correctionText: "Saved correction.",
      });
      if (change === "expiry") {
        vi.setSystemTime(session.expiresAt);
      } else {
        await c.t.run(async (ctx) => {
          const grant = await ctx.db.query("impersonationGrants")
            .withIndex("by_actorUserId", (q) => q.eq("actorUserId", c.d.adminId)).unique();
          const target = await ctx.db.query("memberships")
            .withIndex("by_org_user", (q) => q.eq("orgId", c.d.orgId).eq("userId", c.d.userId)).unique();
          if (!grant || !target) throw new Error("Missing test grant or membership");
          if (change === "target offboarding") {
            await ctx.db.patch(target._id, { offboardingStatus: "PENDING_EXTERNAL_REMOVAL" });
          } else if (change === "wrong grant org") {
            await ctx.db.patch(grant._id, { orgId: other });
          } else if (change === "wrong grant actor") {
            await ctx.db.patch(grant._id, { actorUserId: c.d.userId });
          } else {
            await ctx.db.patch(grant._id, { membershipId: target._id });
          }
        });
      }
      const [row] = (await read()).page;
      expect(row.originalMessage).toBeUndefined();
      expect(row.correctionText).toBeUndefined();
      await expectAppError(c.asAdmin.mutation(api.aiAdmin.rateLeadAgentShadowReply, {
        replyId, verdict: "wrong_reply", correctionText: "Changed.",
      }), "FORBIDDEN", "Start a review session to change a correction.");
      await expectAppError(rate(c, replyId, "correct"), "FORBIDDEN", "Start a review session to change a correction.");
      expect((await stored(c.t, replyId))?.correctionText).toBe("Saved correction.");
      expect(await ratingAudits(c.t)).toHaveLength(0);
    },
  );

  test("a review session cannot read or change another dealership's correction", async () => {
    const c = await admin();
    const other = await seedDealership(c.t, { subject: "other-correction" });
    const replyId = await insertReply({ t: c.t, d: other }, {
      verdict: "wrong_reply", correctionText: "Other dealership correction.",
    });
    await c.asAdmin.mutation(api.adminImpersonation.startImpersonation, {
      orgId: c.d.orgId, targetUserId: c.d.userId, reason: "Review my dealership",
    });
    const { page } = await c.asAdmin.query(api.aiAdmin.listLeadAgentShadowReplies, {
      orgId: other.orgId, includeOriginalMessages: true, paginationOpts: firstPage,
    });
    expect(page[0]).toMatchObject({ _id: replyId });
    expect(page[0].correctionText).toBeUndefined();
    await expectAppError(c.asAdmin.mutation(api.aiAdmin.rateLeadAgentShadowReply, {
      replyId, verdict: "wrong_reply", correctionText: "Changed.",
    }), "FORBIDDEN", "Start a review session to change a correction.");
    await expectAppError(rate(c, replyId, "correct"), "FORBIDDEN", "Start a review session to change a correction.");
    expect((await stored(c.t, replyId))?.correctionText).toBe("Other dealership correction.");
    expect(await ratingAudits(c.t)).toHaveLength(0);
  });

  test("keeps an editable correction beside the unchanged generated response", async () => {
    const c = await admin();
    const replyId = await insertReply(c);
    const correct = (correctionText: string) => c.asAdmin.mutation(api.aiAdmin.rateLeadAgentShadowReply, {
      replyId, verdict: "wrong_reply", correctionText,
    });
    await expectAppError(correct("A private correction."), "FORBIDDEN", "Start a review session to change a correction.");
    await c.asAdmin.mutation(api.adminImpersonation.startImpersonation, {
      orgId: c.d.orgId, targetUserId: c.d.userId, reason: "Correct the proposed reply",
    });
    await correct("  Send a more helpful reply.  ");
    await correct("Here's the corrected response.");
    const listWithAccess = () => c.asAdmin.query(api.aiAdmin.listLeadAgentShadowReplies, {
      orgId: c.d.orgId, filter: "wrong_reply", paginationOpts: firstPage, includeOriginalMessages: true,
    });
    expect((await listWithAccess()).page[0]).toMatchObject({
      replyText: "Still available.", correctionText: "Here's the corrected response.",
    });
    await expectAppError(correct("   "), "VALIDATION_FAILED", "Enter a corrected reply of up to 2000 characters.");
    await c.asAdmin.mutation(api.adminImpersonation.endImpersonation, {});
    expect((await listWithAccess()).page[0].correctionText).toBeUndefined();
    await expectAppError(correct("A new correction."), "FORBIDDEN", "Start a review session to change a correction.");
    await expectAppError(rate(c, replyId, "correct"), "FORBIDDEN", "Start a review session to change a correction.");
    expect((await stored(c.t, replyId))?.correctionText).toBe("Here's the corrected response.");
    expect((await ratingAudits(c.t)).map((row) => row.after)).toEqual([
      { verdict: "wrong_reply", correctionChange: "added" },
      { verdict: "wrong_reply", correctionChange: "updated" },
    ]);
    await c.asAdmin.mutation(api.adminImpersonation.startImpersonation, {
      orgId: c.d.orgId, targetUserId: c.d.userId, reason: "Review the verdict",
    });
    await rate(c, replyId, "correct");
    expect((await stored(c.t, replyId))?.correctionText).toBeUndefined();
    expect((await ratingAudits(c.t)).at(-1)?.after).toEqual({ verdict: "correct", correctionChange: "removed" });
  });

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
