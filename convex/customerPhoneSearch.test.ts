import { describe, expect, test, vi } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import schema from "./schema";
import { api } from "./_generated/api";
import { phoneForms } from "./utils/phoneForms";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const FORMS = ["0791112233", "+962791112233", "00962791112233", "962791112233"];

async function seed() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  return await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Ours", createdAt: 1 });
    const otherOrgId = await ctx.db.insert("organizations", { name: "Theirs", createdAt: 1 });
    const userId = await ctx.db.insert("users", { clerkId: "alice", email: "a@example.com", name: "Alice" });
    const roleId = await ctx.db.insert("roles", { orgId, name: "R", permissions: ["view:customers"] });
    await ctx.db.insert("memberships", { orgId, userId, roleId });
    return { orgId, otherOrgId };
  }).then((ids) => ({ ...ids, t, alice: t.withIdentity({ subject: "alice" }) }));
}

describe("phoneForms", () => {
  test("gives every way a Jordanian mobile number is written", () => {
    for (const typed of [...FORMS, "079 111 2233", "+962 79-111-2233"]) {
      expect(phoneForms(typed)).toEqual(expect.arrayContaining(FORMS));
    }
  });

  test("leaves other numbers as typed and ignores text", () => {
    expect(phoneForms("+44 20 7946 0000")).toEqual(["+442079460000"]);
    expect(phoneForms("Sara 0791112233")).toEqual([]);
    expect(phoneForms("")).toEqual([]);
  });
});

describe("customer search by phone", () => {
  test.each(FORMS)("finds a number stored as %s however it is typed", async (stored) => {
    const s = await seed();
    const ids = await s.t.run(async (ctx) => {
      const base = { firstName: "Sara", lastName: "K", phone: stored };
      const ours = await ctx.db.insert("customers", { ...base, orgId: s.orgId });
      await ctx.db.insert("customers", { ...base, orgId: s.orgId, isDeleted: true });
      await ctx.db.insert("customers", { ...base, orgId: s.otherOrgId });
      return [ours];
    });
    for (const typed of [...FORMS, "079 111 2233"]) {
      for (const query of [api.customers.search, api.customers.selectorOptions]) {
        const found = await s.alice.query(query, { orgId: s.orgId, search: typed });
        expect(found.map((c) => c._id), `${query === api.customers.search ? "search" : "selector"} ${typed}`).toEqual(ids);
      }
    }
  });
});
