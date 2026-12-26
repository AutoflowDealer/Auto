import { convexTestWithComponents } from "../test-utils/convexTest";
import { describe, expect, test, vi } from "vitest";
import * as headroom from "./utils/transactionReadHeadroom";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

async function setup(permissions: string[] = ["view:leads"], options: { transactionLimits?: boolean } = {}) {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"), options);
  const seeded = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Dealer", createdAt: 1 });
    const userId = await ctx.db.insert("users", { clerkId: "reply_user", email: "r@test.com", name: "R" });
    const roleId = await ctx.db.insert("roles", { orgId, name: "SALES", permissions });
    await ctx.db.insert("memberships", { orgId, userId, roleId });
    const customerId = await ctx.db.insert("customers", { orgId, firstName: "Waiting", lastName: "Buyer" });
    const leadId = await ctx.db.insert("leads", { orgId, customerId, source: "Instagram DM", stage: "NEW" });
    return { orgId, customerId, leadId };
  });
  return { t, ...seeded, asUser: t.withIdentity({ subject: "reply_user" }) };
}

type Seeded = Awaited<ReturnType<typeof setup>>;

function message(
  { t, orgId, customerId }: Seeded,
  id: string,
  extra: { kind?: "dm" | "comment"; postId?: string; manualRepliedAt?: number; autoRepliedAt?: number; customerId?: Id<"customers">; text?: string; senderInstagramId?: string } = {}
) {
  return t.run((ctx) =>
    ctx.db.insert("instagramEvents", {
      orgId, customerId, kind: "dm", externalId: id, text: id, senderInstagramId: "s", ...extra,
    })
  );
}

const waiting = ({ asUser, orgId }: Seeded) => asUser.query(api.leadReplies.waiting, { orgId });

describe("leadReplies.waiting", () => {
  test("is empty and complete when nobody has written", async () => {
    const seeded = await setup();

    expect(await waiting(seeded)).toEqual({ leads: [], complete: true });
  });

  test("gives the last message time, the unanswered count and since when, with no message text", async () => {
    const seeded = await setup();
    await message(seeded, "first");
    await message(seeded, "second", { autoRepliedAt: Date.now() });

    const { leads } = await waiting(seeded);
    const events = await seeded.t.run((ctx) => ctx.db.query("instagramEvents").collect());

    expect(leads).toEqual([
      {
        leadId: seeded.leadId,
        assignedUserId: null,
        lastMessageAt: events[1]._creationTime,
        unansweredCount: 2,
        waitingSince: events[0]._creationTime,
        capped: false,
      },
    ]);
  });

  test("a reply to the latest direct message answers the earlier ones", async () => {
    const seeded = await setup();
    await message(seeded, "first");
    await message(seeded, "second", { manualRepliedAt: Date.now() + 1_000 });

    const [row] = (await waiting(seeded)).leads;

    expect(row.unansweredCount).toBe(0);
    expect(row.waitingSince).toBeNull();
    const lead = await seeded.asUser.query(api.leads.customerMessages, { orgId: seeded.orgId, leadId: seeded.leadId });
    expect(lead.waitingCount).toBe(0);
  });

  test("a reply to one comment does not answer another", async () => {
    const seeded = await setup();
    await message(seeded, "price?", { kind: "comment", postId: "p1" });
    await message(seeded, "finance?", { kind: "comment", postId: "p1", manualRepliedAt: Date.now() + 1_000 });

    expect((await waiting(seeded)).leads[0].unansweredCount).toBe(1);
  });

  test("leaves out closed, removed and other organisations' leads", async () => {
    const seeded = await setup();
    const { t, orgId, customerId, leadId } = seeded;
    await message(seeded, "hello");
    await t.run(async (ctx) => {
      await ctx.db.patch(leadId, { stage: "LOST" });
      await ctx.db.insert("leads", { orgId, customerId, source: "x", stage: "WON" });
      await ctx.db.insert("leads", { orgId, customerId, source: "x", stage: "NEW", isDeleted: true });
      const rival = await ctx.db.insert("organizations", { name: "Rival", createdAt: 1 });
      await ctx.db.insert("leads", { orgId: rival, customerId, source: "x", stage: "NEW" });
      await ctx.db.insert("instagramEvents", {
        orgId: rival, customerId, kind: "dm", externalId: "r", text: "r", senderInstagramId: "s",
      });
    });

    expect((await waiting(seeded)).leads).toEqual([]);
  });

  test("refuses a role without view:leads and another organisation", async () => {
    const noView = await setup(["view:customers"]);
    await expect(waiting(noView)).rejects.toThrow();

    const seeded = await setup();
    const rival = await seeded.t.run((ctx) => ctx.db.insert("organizations", { name: "Rival", createdAt: 1 }));
    await expect(seeded.asUser.query(api.leadReplies.waiting, { orgId: rival })).rejects.toThrow();
  });

  test("a reply in one sender's chat does not answer another sender's chat", async () => {
    const seeded = await setup();
    await message(seeded, "from the other account", { senderInstagramId: "other" });
    await message(seeded, "replied to", { manualRepliedAt: Date.now() });

    expect((await waiting(seeded)).leads[0].unansweredCount).toBe(1);
  });

  test("a message that arrived while the reply was being sent still waits", async () => {
    const seeded = await setup();
    // The reply is stamped on the newest message at send time, with a later clock.
    await message(seeded, "asked", { manualRepliedAt: Date.now() + 60_000 });
    await message(seeded, "arrived during the send");

    const events = await seeded.t.run((ctx) => ctx.db.query("instagramEvents").collect());
    const [row] = (await waiting(seeded)).leads;

    expect(row.unansweredCount).toBe(1);
    expect(row.waitingSince).toBe(events[1]._creationTime);
  });

  test("a reply on a message without text answers the chat, and only text is counted", async () => {
    const seeded = await setup();
    await message(seeded, "price?");
    await message(seeded, "photo", { text: "", manualRepliedAt: Date.now() });

    const events = await seeded.t.run((ctx) => ctx.db.query("instagramEvents").collect());

    expect((await waiting(seeded)).leads).toEqual([
      expect.objectContaining({ unansweredCount: 0, waitingSince: null, lastMessageAt: events[0]._creationTime }),
    ]);
  });

  test("a customer who only sent messages without text is not listed", async () => {
    const seeded = await setup();
    await message(seeded, "photo", { text: "" });

    expect((await waiting(seeded)).leads).toEqual([]);
  });

  test("a reply on Instagram does not answer Facebook", async () => {
    const seeded = await setup();
    const { t, orgId, customerId } = seeded;
    await t.run((ctx) =>
      ctx.db.insert("facebookEvents", {
        orgId, customerId, kind: "dm", externalId: "fb", text: "on facebook", senderFacebookId: "s",
      })
    );
    await message(seeded, "on instagram", { manualRepliedAt: Date.now() });

    expect((await waiting(seeded)).leads[0].unansweredCount).toBe(1);
  });

  test("another organisation's messages do not touch an open lead of one's own", async () => {
    const seeded = await setup();
    const { t, customerId } = seeded;
    await message(seeded, "mine");
    await t.run(async (ctx) => {
      const rival = await ctx.db.insert("organizations", { name: "Rival", createdAt: 1 });
      await ctx.db.insert("instagramEvents", {
        orgId: rival, customerId, kind: "dm", externalId: "r", text: "theirs",
        senderInstagramId: "s", manualRepliedAt: Date.now(),
      });
    });

    expect((await waiting(seeded)).leads).toEqual([expect.objectContaining({ unansweredCount: 1 })]);
  });

  test("lists both leads of one customer", async () => {
    const seeded = await setup();
    const { t, orgId, customerId, leadId } = seeded;
    const second = await t.run((ctx) =>
      ctx.db.insert("leads", { orgId, customerId, source: "x", stage: "CONTACTED" })
    );
    await message(seeded, "hello");

    const { leads } = await waiting(seeded);

    expect(leads.map((row) => row.leadId).sort()).toEqual([leadId, second].sort());
    expect(leads.map((row) => row.unansweredCount)).toEqual([1, 1]);
  });

  test("an older chat is still found behind many newer messages of others", async () => {
    const seeded = await setup();
    const { t, orgId } = seeded;
    await message(seeded, "old question");
    await t.run(async (ctx) => {
      const other = await ctx.db.insert("customers", { orgId, firstName: "Busy", lastName: "Buyer" });
      for (let index = 0; index < 1001; index++) {
        await ctx.db.insert("instagramEvents", {
          orgId, customerId: other, kind: "comment", externalId: `n${index}`, text: "x", senderInstagramId: "n",
        });
      }
    });

    const result = await waiting(seeded);

    expect(result.leads).toEqual([expect.objectContaining({ leadId: seeded.leadId, unansweredCount: 1 })]);
    expect(result.complete).toBe(true);
  }, 60_000);

  test("says a lead is capped past 20 messages of one platform", async () => {
    const seeded = await setup();
    for (let index = 0; index < 20; index++) await message(seeded, `m${index}`);
    expect((await waiting(seeded)).leads[0]).toMatchObject({ unansweredCount: 20, capped: false });

    await message(seeded, "one more");

    const result = await waiting(seeded);
    expect(result.leads[0]).toMatchObject({ unansweredCount: 20, capped: true });
    expect(result.complete).toBe(true);
  });

  test("is incomplete when the capped messages hold no text", async () => {
    const seeded = await setup();
    await message(seeded, "old question");
    for (let index = 0; index < 20; index++) await message(seeded, `photo${index}`, { text: "" });

    expect(await waiting(seeded)).toEqual({ leads: [], complete: false });
  });

  test("stops before the read limit on large messages and says it is incomplete", async () => {
    const seeded = await setup(["view:leads"], { transactionLimits: true });
    const { t, orgId, leadId } = seeded;
    const second = await t.run(async (ctx) => {
      await ctx.db.patch(leadId, { updatedAt: 2000 });
      const customerId = await ctx.db.insert("customers", { orgId, firstName: "Big", lastName: "Chat" });
      await ctx.db.insert("leads", { orgId, customerId, source: "x", stage: "NEW", updatedAt: 1000 });
      return customerId;
    });
    // 16 MB in all, more than one query may read.
    const large = "x".repeat(800_000);
    for (let index = 0; index < 10; index++) {
      await message(seeded, `a${index}`, { text: large });
      await message(seeded, `b${index}`, { text: large, customerId: second });
    }

    const result = await waiting(seeded);

    expect(result.complete).toBe(false);
    expect(result.leads.map((row) => row.leadId)).toEqual([leadId]);
  }, 60_000);

  test("stops before the read limit on large leads and says it is incomplete", async () => {
    const seeded = await setup(["view:leads"], { transactionLimits: true });
    const { t, orgId, customerId } = seeded;
    // 16 MB of leads, more than one query may read.
    const notes = "x".repeat(800_000);
    for (let index = 0; index < 20; index++) {
      await t.run((ctx) => ctx.db.insert("leads", { orgId, customerId, source: "x", stage: "NEW", notes }));
    }

    const spy = vi.spyOn(headroom, "readBoundedStream");
    try {
      expect((await waiting(seeded)).complete).toBe(false);
      // The leads themselves are read under the budget: some are taken, not all.
      const leadRead = await spy.mock.results[0].value;
      expect(leadRead.outOfHeadroom).toBe(true);
      expect(leadRead.docs.length).toBeGreaterThan(0);
      expect(leadRead.docs.length).toBeLessThan(21);
    } finally {
      spy.mockRestore();
    }
  }, 60_000);

  test("reads 200 customers,the most recently worked first, and says when there are more", async () => {
    const seeded = await setup();
    const { t, orgId, leadId } = seeded;
    await message(seeded, "least recently worked");
    await t.run(async (ctx) => {
      await ctx.db.patch(leadId, { updatedAt: 1 });
      for (let index = 0; index < 200; index++) {
        const customerId = await ctx.db.insert("customers", { orgId, firstName: "C", lastName: `${index}` });
        await ctx.db.insert("leads", { orgId, customerId, source: "x", stage: "NEW", updatedAt: 1000 + index });
        await ctx.db.insert("instagramEvents", {
          orgId, customerId, kind: "dm", externalId: `c${index}`, text: "x", senderInstagramId: `c${index}`,
        });
      }
    });

    const result = await waiting(seeded);

    expect(result.complete).toBe(false);
    expect(result.leads).toHaveLength(200); // guardrail-4-fixture: the read cap on customers this test seeds past
    expect(result.leads.map((row) => row.leadId)).not.toContain(leadId);

    // A confirmed contact moves the customer inside the read budget without answering their chat.
    await t.run((ctx) => ctx.db.patch(leadId, { adFollowUp: { customerId: seeded.customerId, contactedAt: Date.now() } }));
    const refreshed = await waiting(seeded);
    expect(refreshed.complete).toBe(false);
    expect(refreshed.leads).toContainEqual(expect.objectContaining({ leadId, unansweredCount: 1 }));
  }, 60_000);
});
