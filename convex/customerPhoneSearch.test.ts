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

  test("adds nothing for another country's number, a number with no prefix, or text", () => {
    for (const typed of ["+44 20 7946 0000", "+791112233", "791112233", "Sara 0791112233", ""]) {
      expect(phoneForms(typed)).toEqual([]);
    }
  });
});

describe("what the search found before still comes first", () => {
  test("an older customer is still found when the number is typed with words or dots", async () => {
    const s = await seed();
    const id = await s.t.run(async (ctx) => {
      const older = await ctx.db.insert("customers", { orgId: s.orgId, firstName: "Old", lastName: "K", phone: "+962791112233" });
      for (let i = 0; i < 200; i++) await ctx.db.insert("customers", { orgId: s.orgId, firstName: "N", lastName: "K" });
      return older;
    });
    for (const typed of ["Call 0791112233", "079.111.2233"]) {
      const found = await s.alice.query(api.customers.search, { orgId: s.orgId, search: typed });
      expect(found.map((c) => c._id), typed).toEqual([id]);
    }
  });

  test("a match already found does not spend the last place on itself", async () => {
    const s = await seed();
    const second = await s.t.run(async (ctx) => {
      const base = { orgId: s.orgId, firstName: "A", lastName: "K" };
      const typed = "0791112233";
      await ctx.db.insert("customers", { ...base, phone: "00962791112233", nationalId: typed });
      const other = await ctx.db.insert("customers", { ...base, phone: "00962791112233" });
      for (let i = 0; i < 48; i++) await ctx.db.insert("customers", { ...base, nationalId: typed });
      return other;
    });
    const found = await s.alice.query(api.customers.search, { orgId: s.orgId, search: "0791112233" });
    expect(found.map((c) => c._id)).toContain(second);
    expect(found).toHaveLength(50); // guardrail-4-fixture: the picker's cap, filled by the fixture
  });

  test("the extra spellings never push out an exact match at the cap", async () => {
    const s = await seed();
    const extra = await s.t.run(async (ctx) => {
      const base = { orgId: s.orgId, firstName: "A", lastName: "K" };
      const other = await ctx.db.insert("customers", { ...base, phone: "00962791112233" });
      for (let i = 0; i < 50; i++) await ctx.db.insert("customers", { ...base, phone: "0791112233" });
      for (let i = 0; i < 200; i++) await ctx.db.insert("customers", base);
      return other;
    });
    const found = await s.alice.query(api.customers.search, { orgId: s.orgId, search: "0791112233" });
    expect(found).toHaveLength(50); // guardrail-4-fixture: the picker's cap, filled by the fixture
expect(found.map((c) => c._id)).not.toContain(extra);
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
