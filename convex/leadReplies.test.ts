import { convexTestWithComponents } from "../test-utils/convexTest";
import { describe, expect, test } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { MAX_EVENTS_PER_PLATFORM } from "./leadReplies";

async function setup(permissions: string[] = ["view:leads"]) {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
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
  extra: { kind?: "dm" | "comment"; postId?: string; manualRepliedAt?: number; autoRepliedAt?: number; customerId?: Id<"customers">; text?: string } = {}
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
    expect(lead.unansweredCount).toBe(0);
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

  test("says it is incomplete past the message limit", async () => {
    const seeded = await setup();
    const { t, orgId, customerId } = seeded;
    const fill = (count: number, from: number) =>
      t.run(async (ctx) => {
        for (let index = from; index < from + count; index++) {
          await ctx.db.insert("facebookEvents", {
            orgId, customerId, kind: "comment", externalId: `f${index}`, text: "x", senderFacebookId: "s",
          });
        }
      });

    await fill(MAX_EVENTS_PER_PLATFORM, 0);
    expect((await waiting(seeded)).complete).toBe(true);
    await fill(1, MAX_EVENTS_PER_PLATFORM);
    const over = await waiting(seeded);
    expect(over.complete).toBe(false);
    expect(over.leads[0].unansweredCount).toBe(MAX_EVENTS_PER_PLATFORM);
  }, 60_000);
});
