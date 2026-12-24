import { convexTestWithComponents } from "../test-utils/convexTest";
import { describe, expect, test } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { readMemberConversations } from "./utils/messageMembership";

const MODULES = import.meta.glob("./**/*.ts");

// SCRUM-1207: the chat list follows membership, and a read mark stops at the message the person saw.

async function setup() {
  const t = convexTestWithComponents(schema, MODULES);
  const seedOrg = (name: string) =>
    t.run(async (ctx) => {
      const orgId = await ctx.db.insert("organizations", { name, createdAt: Date.now() });
      const roleId = await ctx.db.insert("roles", { orgId, name: "OWNER", permissions: [], isSystemOwnerRole: true });
      return { orgId, roleId };
    });
  const seedUser = (clerkId: string) =>
    t.run((ctx) => ctx.db.insert("users", { clerkId, email: `${clerkId}@test.com`, name: clerkId }));
  const join = (org: { orgId: Id<"organizations">; roleId: Id<"roles"> }, userId: Id<"users">) =>
    t.run((ctx) => ctx.db.insert("memberships", { orgId: org.orgId, userId, roleId: org.roleId }));

  const org = await seedOrg("Message Dealer");
  const otherOrg = await seedOrg("Other Dealer");
  const aliceId = await seedUser("alice");
  const bobId = await seedUser("bob");
  const carolId = await seedUser("carol");
  for (const userId of [aliceId, bobId, carolId]) await join(org, userId);
  await join(otherOrg, bobId);
  await join(otherOrg, carolId);

  /** A conversation as production writes it: one participant row for every member. */
  const conversation = (
    orgId: Id<"organizations">,
    memberIds: Id<"users">[],
    lastMessageAt: number,
  ) =>
    t.run(async (ctx) => {
      const conversationId = await ctx.db.insert("dmConversations", {
        orgId,
        type: "DM",
        memberIds,
        createdBy: memberIds[0],
        lastMessageAt,
        lastMessageSenderId: memberIds[0],
      });
      for (const userId of memberIds) await ctx.db.insert("dmParticipantState", { conversationId, userId });
      return conversationId;
    });

  const asAlice = t.withIdentity({ subject: "alice", clerkId: "alice" });
  const asBob = t.withIdentity({ subject: "bob", clerkId: "bob" });
  const asCarol = t.withIdentity({ subject: "carol", clerkId: "carol" });
  return { t, org, otherOrg, aliceId, bobId, carolId, conversation, asAlice, asBob, asCarol };
}

const NOW = Date.now();

describe("chat list by membership", () => {
  test("a member keeps their unread chat when the dealership has 100 newer ones of other people", async () => {
    const { org, aliceId, bobId, carolId, conversation, asBob } = await setup();
    const mine = await conversation(org.orgId, [aliceId, bobId], NOW - 10_000);
    for (let i = 0; i < 100; i++) await conversation(org.orgId, [aliceId, carolId], NOW + i);

    const list = await asBob.query(api.directMessages.listConversations, { orgId: org.orgId });

    expect(list.map((c) => c._id)).toEqual([mine]);
    expect(list[0]?.hasUnread).toBe(true);
    expect(await asBob.query(api.directMessages.getUnreadCount, { orgId: org.orgId })).toBe(1);
  });

  test("newest activity comes first, other dealerships and rows without membership stay out", async () => {
    const { t, org, otherOrg, aliceId, bobId, carolId, conversation, asBob } = await setup();
    const older = await conversation(org.orgId, [aliceId, bobId], NOW - 2000);
    const newer = await conversation(org.orgId, [carolId, bobId], NOW - 1000);
    await conversation(otherOrg.orgId, [carolId, bobId], NOW);
    const notMine = await conversation(org.orgId, [aliceId, carolId], NOW);
    await t.run((ctx) => ctx.db.insert("dmParticipantState", { conversationId: notMine, userId: bobId }));

    const list = await asBob.query(api.directMessages.listConversations, { orgId: org.orgId });

    expect(list.map((c) => c._id)).toEqual([newer, older]);
  });

  test("the paged list says when more exist and counts every unread chat", async () => {
    const { org, aliceId, bobId, carolId, conversation, asBob } = await setup();
    const read = (limit?: number) => asBob.query(api.directMessages.listMyConversations, { orgId: org.orgId, limit });

    expect(await read()).toEqual({ conversations: [], hasMore: false, unreadCount: 0, unreadIsExact: true });

    await conversation(org.orgId, [aliceId, bobId], NOW - 3000);
    const middle = await conversation(org.orgId, [carolId, bobId], NOW - 2000);
    const newest = await conversation(org.orgId, [aliceId, carolId, bobId], NOW - 1000);

    const two = await read(2);
    expect(two.conversations.map((c) => c._id)).toEqual([newest, middle]);
    expect(two.conversations[0]?.members.map((m) => m?.name)).toEqual(["alice", "carol", "bob"]);
    expect(two).toMatchObject({ hasMore: true, unreadCount: 3, unreadIsExact: true });

    expect((await read(3)).hasMore).toBe(false);
    expect((await read(-1)).conversations.map((c) => c._id)).toEqual([newest]);
    // Zero and not-a-number mean "no number asked for".
    expect((await read(0)).conversations).toEqual((await read()).conversations);
    expect((await read(Number.NaN)).conversations).toEqual((await read()).conversations);
  });

  test("past the read limit the count is not called exact and the newest activity is still first", async () => {
    const { org, aliceId, bobId, carolId, conversation, asBob } = await setup();
    // Joined first, so it falls outside the newest 300 participant rows, but it is Bob's newest activity.
    const oldButActive = await conversation(org.orgId, [aliceId, bobId], NOW + 1_000_000);
    for (let i = 0; i < 300; i++) await conversation(org.orgId, [aliceId, bobId], NOW - 1_000_000 + i);
    // Newer still, and between two colleagues only.
    const notMine = await conversation(org.orgId, [aliceId, carolId], NOW + 2_000_000);

    const result = await asBob.query(api.directMessages.listMyConversations, { orgId: org.orgId, limit: 300 });

    expect(result.conversations[0]?._id).toBe(oldButActive);
    expect(result.conversations.map((c) => c._id)).not.toContain(notMine);
    expect(result).toMatchObject({ hasMore: true, unreadCount: 301, unreadIsExact: false });
  });

  test("a new group is in the list of every member", async () => {
    const { org, bobId, carolId, asAlice, asBob, asCarol } = await setup();
    const { createGroup, listConversations } = api.directMessages;
    const group = await asAlice.mutation(createGroup, { orgId: org.orgId, name: "Sales", memberIds: [bobId, carolId] });

    for (const member of [asAlice, asBob, asCarol]) {
      const list = await member.query(listConversations, { orgId: org.orgId });
      expect(list.map((c) => c._id)).toEqual([group]);
    }
  });

  test("with no read headroom left the list is not called complete and still has the newest chats", async () => {
    const { t, org, aliceId, bobId, conversation } = await setup();
    const older = await conversation(org.orgId, [aliceId, bobId], NOW - 2000);
    const newer = await conversation(org.orgId, [aliceId, bobId], NOW - 1000);
    const none = { used: 0, remaining: 0 };

    const result = await t.run((ctx) => {
      const meta = {
        ...ctx.meta,
        getTransactionMetrics: async () => ({ bytesRead: none, documentsRead: none, databaseQueries: none }),
      };
      return readMemberConversations({ ...ctx, meta } as unknown as QueryCtx, org.orgId, bobId);
    });

    expect(result.complete).toBe(false);
    expect(result.items.map((item) => item.conversation._id)).toEqual([newer, older]);
  });

  test("at exactly the read limit every unread chat is counted and the number is exact", async () => {
    const { org, aliceId, bobId, conversation, asBob } = await setup();
    for (let i = 0; i < 300; i++) await conversation(org.orgId, [aliceId, bobId], NOW - i);

    const result = await asBob.query(api.directMessages.listMyConversations, { orgId: org.orgId, limit: 300 });

    expect(result).toMatchObject({ hasMore: false, unreadCount: 300, unreadIsExact: true });
  });

  test("a person whose membership ended lists and marks nothing", async () => {
    const { t, org, bobId, asBob, conversationId, second, statuses } = await setupThread();
    await t.run(async (ctx) => {
      const rows = await ctx.db.query("memberships").withIndex("by_org", (q) => q.eq("orgId", org.orgId)).collect();
      for (const row of rows) if (row.userId === bobId) await ctx.db.delete(row._id);
    });
    const { listConversations, listMyConversations, getUnreadCount, markRead, markDelivered } = api.directMessages;

    for (const list of [listConversations, listMyConversations, getUnreadCount]) {
      await expect(asBob.query(list, { orgId: org.orgId })).rejects.toThrow();
    }
    for (const mark of [markRead, markDelivered]) {
      await expect(asBob.mutation(mark, { conversationId, seenMessageId: second })).rejects.toThrow();
    }
    expect(await statuses()).toEqual(["sent", "sent"]);
  });

  test("someone outside the dealership is refused", async () => {
    const { org, t } = await setup();
    await t.run((ctx) => ctx.db.insert("users", { clerkId: "eve", email: "eve@test.com" }));
    const asEve = t.withIdentity({ subject: "eve", clerkId: "eve" });

    const { listMyConversations, listConversations, getUnreadCount } = api.directMessages;
    for (const list of [listMyConversations, listConversations, getUnreadCount]) {
      await expect(asEve.query(list, { orgId: org.orgId })).rejects.toThrow();
    }
  });
});

async function setupThread() {
  const base = await setup();
  const { org, bobId, asAlice } = base;
  const conversationId = await asAlice.mutation(api.directMessages.getOrCreateDm, {
    orgId: org.orgId,
    otherUserId: bobId,
  });
  const send = (body: string) => asAlice.mutation(api.directMessages.sendMessage, { conversationId, body });
  const first = await send("first");
  // Two sends in one millisecond would give the second preview time no later than the first message's own time.
  await new Promise((resolve) => setTimeout(resolve, 2));
  const second = await send("second");
  /** Alice's receipts, newest first. */
  const statuses = async () => {
    const page = await asAlice.query(api.directMessages.listMessages, {
      conversationId,
      paginationOpts: { numItems: 10, cursor: null },
    });
    return page.page.map((m) => m.status);
  };
  const unread = () => base.asBob.query(api.directMessages.getUnreadCount, { orgId: org.orgId });
  return { ...base, conversationId, first, second, statuses, unread };
}

describe("marks stop at the message the person saw", () => {
  test("read: a later message stays unread, and the mark never moves back", async () => {
    const { asBob, conversationId, first, second, statuses, unread } = await setupThread();
    const markRead = (seenMessageId: Id<"dmMessages">) =>
      asBob.mutation(api.directMessages.markRead, { conversationId, seenMessageId });

    await markRead(first);
    expect(await statuses()).toEqual(["sent", "seen"]);
    expect(await unread()).toBe(1);

    await markRead(second);
    expect(await statuses()).toEqual(["seen", "seen"]);
    expect(await unread()).toBe(0);

    await markRead(first);
    expect(await statuses()).toEqual(["seen", "seen"]);
    expect(await unread()).toBe(0);
  });

  test("delivered: a later message stays sent, and the mark never moves back", async () => {
    const { asBob, conversationId, first, second, statuses, unread } = await setupThread();
    const markDelivered = (seenMessageId: Id<"dmMessages">) =>
      asBob.mutation(api.directMessages.markDelivered, { conversationId, seenMessageId });

    await markDelivered(first);
    expect(await statuses()).toEqual(["sent", "delivered"]);

    await markDelivered(second);
    await markDelivered(first);
    expect(await statuses()).toEqual(["delivered", "delivered"]);
    expect(await unread()).toBe(1);
  });

  test("reading an earlier message leaves a later delivered one delivered", async () => {
    const { asBob, conversationId, first, second, statuses } = await setupThread();

    await asBob.mutation(api.directMessages.markDelivered, { conversationId, seenMessageId: second });
    await asBob.mutation(api.directMessages.markRead, { conversationId, seenMessageId: first });

    expect(await statuses()).toEqual(["delivered", "seen"]);
  });

  test("seeing the newest message clears the unread badge even if the preview time is later", async () => {
    const { t, asBob, conversationId, second, unread } = await setupThread();
    await t.run(async (ctx) => {
      const message = await ctx.db.get(second);
      await ctx.db.patch(conversationId, { lastMessageAt: (message?._creationTime ?? 0) + 5 });
    });

    await asBob.mutation(api.directMessages.markRead, { conversationId, seenMessageId: second });

    expect(await unread()).toBe(0);
  });

  test("a message of another conversation is refused and changes nothing", async () => {
    const { org, carolId, asAlice, asBob, conversationId, statuses, unread } = await setupThread();
    const elsewhereId = await asAlice.mutation(api.directMessages.getOrCreateDm, {
      orgId: org.orgId,
      otherUserId: carolId,
    });
    const foreign = await asAlice.mutation(api.directMessages.sendMessage, {
      conversationId: elsewhereId,
      body: "for carol",
    });

    for (const mark of [api.directMessages.markRead, api.directMessages.markDelivered]) {
      await expect(asBob.mutation(mark, { conversationId, seenMessageId: foreign })).rejects.toThrow(
        "Message not found.",
      );
    }
    expect(await statuses()).toEqual(["sent", "sent"]);
    expect(await unread()).toBe(1);
  });

  test("a removed message is refused and changes nothing", async () => {
    const { t, asBob, conversationId, first, statuses, unread } = await setupThread();
    await t.run((ctx) => ctx.db.delete(first));

    for (const mark of [api.directMessages.markRead, api.directMessages.markDelivered]) {
      await expect(asBob.mutation(mark, { conversationId, seenMessageId: first })).rejects.toThrow("Message not found.");
    }
    expect(await statuses()).toEqual(["sent"]);
    expect(await unread()).toBe(1);
  });

  test("a caller that sends no seen message still marks up to the newest one", async () => {
    const { asBob, conversationId, statuses, unread } = await setupThread();

    await asBob.mutation(api.directMessages.markDelivered, { conversationId });
    expect(await statuses()).toEqual(["delivered", "delivered"]);

    await asBob.mutation(api.directMessages.markRead, { conversationId });
    expect(await statuses()).toEqual(["seen", "seen"]);
    expect(await unread()).toBe(0);
  });

  test("someone outside the conversation marks nothing", async () => {
    const { asCarol, conversationId, second, statuses } = await setupThread();

    await asCarol.mutation(api.directMessages.markRead, { conversationId, seenMessageId: second });
    await asCarol.mutation(api.directMessages.markDelivered, { conversationId, seenMessageId: second });

    expect(await statuses()).toEqual(["sent", "sent"]);
  });
});
