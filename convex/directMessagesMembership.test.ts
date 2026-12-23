// SCRUM-1238: a conversation is open only to a current member of its organization who is listed in it.
// docs/adr/2026-12-23-scrum1238-conversation-membership.md
import { describe, expect, test } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

const MODULES = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTestWithComponents(schema, MODULES);
  const ids = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Org", createdAt: 1 });
    const roleId = await ctx.db.insert("roles", { orgId, name: "OWNER", permissions: [], isSystemOwnerRole: true });
    const person = async (clerkId: string) => {
      const userId = await ctx.db.insert("users", { clerkId, email: `${clerkId}@test.com` });
      const membershipId = await ctx.db.insert("memberships", { orgId, userId, roleId });
      return { userId, membershipId };
    };
    const [alice, bob, carol, erin] = [await person("alice"), await person("bob"), await person("carol"), await person("erin")];
    return { orgId, roleId, alice, bob, carol, erin };
  });
  const asAlice = t.withIdentity({ subject: "alice" });
  const asBob = t.withIdentity({ subject: "bob" });
  const asErin = t.withIdentity({ subject: "erin" });
  const conversationId = await asAlice.mutation(api.directMessages.createGroup, {
    orgId: ids.orgId,
    name: "Team",
    memberIds: [ids.bob.userId, ids.carol.userId],
  });
  // Something for Bob to receive, so that marking it would write.
  await asAlice.mutation(api.directMessages.sendMessage, { conversationId, body: "first" });
  const written = () =>
    t.run(async (ctx) => ({
      conversations: await ctx.db.query("dmConversations").collect(),
      messages: await ctx.db.query("dmMessages").collect(),
      states: await ctx.db.query("dmParticipantState").collect(),
      notifications: await ctx.db.query("notifications").collect(),
    }));
  return { t, asAlice, asBob, asErin, conversationId, written, ...ids };
}

type Setup = Awaited<ReturnType<typeof setup>>;
type Actor = Setup["asBob"];

const PAGE = { numItems: 10, cursor: null };

/** The seven functions that take a conversation id, and what a signed-in person outside the conversation gets. */
const CALLS: Array<{
  name: string;
  call: (as: Actor, conversationId: Id<"dmConversations">) => Promise<unknown>;
  outside: { refused: boolean };
}> = [
  {
    name: "listMessages",
    call: (as, conversationId) => as.query(api.directMessages.listMessages, { conversationId, paginationOpts: PAGE }),
    outside: { refused: true },
  },
  {
    name: "getConversation",
    call: (as, conversationId) => as.query(api.directMessages.getConversation, { conversationId }),
    outside: { refused: false },
  },
  {
    name: "sendMessage",
    call: (as, conversationId) => as.mutation(api.directMessages.sendMessage, { conversationId, body: "hi" }),
    outside: { refused: true },
  },
  {
    name: "markDelivered",
    call: (as, conversationId) => as.mutation(api.directMessages.markDelivered, { conversationId }),
    outside: { refused: false },
  },
  {
    name: "markRead",
    call: (as, conversationId) => as.mutation(api.directMessages.markRead, { conversationId }),
    outside: { refused: false },
  },
  {
    name: "setTyping",
    call: (as, conversationId) => as.mutation(api.directMessages.setTyping, { conversationId, isTyping: true }),
    outside: { refused: false },
  },
  {
    name: "setMuted",
    call: (as, conversationId) => as.mutation(api.directMessages.setMuted, { conversationId, isMuted: true }),
    outside: { refused: false },
  },
];

const removed = (s: Setup) => s.t.run((ctx) => ctx.db.delete(s.bob.membershipId));
const offboarding = (s: Setup) =>
  s.t.run((ctx) => ctx.db.patch(s.bob.membershipId, { offboardingStatus: "PENDING_EXTERNAL_REMOVAL" }));

describe.each([
  { who: "whose membership was removed", change: removed, refusal: /not a member of this organization/ },
  { who: "who is being offboarded", change: offboarding, refusal: /no longer active/ },
  {
    who: "who belongs only to another organization",
    change: (s: Setup) =>
      s.t.run(async (ctx) => {
        const orgId = await ctx.db.insert("organizations", { name: "Other", createdAt: 1 });
        await ctx.db.patch(s.bob.membershipId, { orgId });
      }),
    refusal: /not a member of this organization/,
  },
  {
    who: "whose organization is suspended",
    change: (s: Setup) => s.t.run((ctx) => ctx.db.patch(s.orgId, { suspended: true })),
    refusal: /suspended/,
  },
])("a person listed in the conversation $who", ({ change, refusal }) => {
  test.each(CALLS)("is refused by $name, and nothing is written", async ({ call }) => {
    const s = await setup();
    await change(s);
    const before = await s.written();
    await expect(call(s.asBob, s.conversationId)).rejects.toThrow(refusal);
    expect(await s.written()).toEqual(before);
  });
});

describe("a current member who is not in the conversation", () => {
  test.each(CALLS)("gets the same answer from $name, and nothing is written", async ({ call, outside }) => {
    const s = await setup();
    const before = await s.written();
    const answer = call(s.asErin, s.conversationId);
    if (outside.refused) await expect(answer).rejects.toThrow("Not a member of this conversation.");
    else expect(await answer).toBeNull();
    expect(await s.written()).toEqual(before);
  });
});

describe("a conversation that no longer exists", () => {
  test.each(CALLS)("is answered by $name as not there, and only to someone signed in", async ({ call, outside }) => {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.delete(s.conversationId));
    const answer = call(s.asBob, s.conversationId);
    if (outside.refused) await expect(answer).rejects.toThrow("Conversation not found.");
    else expect(await answer).toBeNull();
    await expect(call(s.t, s.conversationId)).rejects.toThrow(/logged in/);
  });
});

describe("message notifications", () => {
  test.each([
    { who: "whose membership was removed", change: removed },
    { who: "who is being offboarded", change: offboarding },
  ])("skip a member of the group $who and reach the others", async ({ change }) => {
    const s = await setup();
    await change(s);
    const before = (await s.written()).notifications.length;
    await s.asAlice.mutation(api.directMessages.sendMessage, { conversationId: s.conversationId, body: "second" });
    const added = (await s.written()).notifications.slice(before);
    expect(added.map((n) => n.userId)).toEqual([s.carol.userId]);
  });

  test.each([
    { grant: "still open", ends: { expiresAt: Date.now() + 3_600_000 }, notified: true },
    { grant: "expired", ends: { expiresAt: 2 }, notified: false },
    { grant: "revoked", ends: { expiresAt: Date.now() + 3_600_000, revokedAt: 2 }, notified: false },
  ])("reach a support session only while its grant is open: $grant", async ({ ends, notified }) => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      const impersonationGrantId = await ctx.db.insert("impersonationGrants", {
        actorUserId: s.bob.userId, targetUserId: s.alice.userId, orgId: s.orgId,
        membershipId: s.bob.membershipId, reason: "support", grantedAt: 1, ...ends,
      });
      await ctx.db.patch(s.bob.membershipId, { impersonationGrantId });
    });
    const before = (await s.written()).notifications.length;
    await s.asAlice.mutation(api.directMessages.sendMessage, { conversationId: s.conversationId, body: "second" });
    const added = (await s.written()).notifications.slice(before);
    expect(added.some((n) => n.userId === s.bob.userId)).toBe(notified);
  });
});

describe("a new conversation", () => {
  const starts = (s: Setup) => ({
    getOrCreateDm: () => s.asErin.mutation(api.directMessages.getOrCreateDm, { orgId: s.orgId, otherUserId: s.bob.userId }),
    createGroup: () =>
      s.asErin.mutation(api.directMessages.createGroup, {
        orgId: s.orgId, name: "New", memberIds: [s.carol.userId, s.bob.userId],
      }),
  });

  test.each([
    { start: "getOrCreateDm" as const, who: "whose membership was removed", change: removed },
    { start: "getOrCreateDm" as const, who: "who is being offboarded", change: offboarding },
    { start: "createGroup" as const, who: "whose membership was removed", change: removed },
    { start: "createGroup" as const, who: "who is being offboarded", change: offboarding },
  ])("is not started by $start with a person $who, and nothing is written", async ({ start, change }) => {
    const s = await setup();
    await change(s);
    const before = await s.written();
    await expect(starts(s)[start]()).rejects.toThrow(/not (a )?members? of this org/);
    expect(await s.written()).toEqual(before);
  });

  test("offers everybody else in the organization except a person who is being offboarded", async () => {
    const s = await setup();
    const offered = async () => (await s.asErin.query(api.directMessages.getOrgMembers, { orgId: s.orgId })).map((m) => m?._id);
    expect(await offered()).toEqual([s.alice.userId, s.bob.userId, s.carol.userId]);
    await offboarding(s);
    expect(await offered()).toEqual([s.alice.userId, s.carol.userId]);
  });
});

test("a member who is added again reads the conversation again", async () => {
  const s = await setup();
  const read = () => s.asBob.query(api.directMessages.listMessages, { conversationId: s.conversationId, paginationOpts: PAGE });
  await removed(s);
  await expect(read()).rejects.toThrow(/not a member of this organization/);
  await s.t.run((ctx) => ctx.db.insert("memberships", { orgId: s.orgId, userId: s.bob.userId, roleId: s.roleId }));
  expect((await read()).page.map((m) => m.body)).toEqual(["first"]);
});
