/**
 * SCRUM-1298: the opening amount of a cash drawer is stored only in the currency it was written in.
 * Decision: docs/adr/2026-12-28-scrum1298-drawer-currency-as-written.md.
 *
 * Every switch of the currency goes through `orgSettings.upsert`, the door a person uses.
 */
import { describe, expect, test } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import { dbSnapshot } from "../test-utils/dbSnapshot";
import { api } from "./_generated/api";
import schema from "./schema";

const MODULE_GLOB = import.meta.glob("./**/*.ts");
const ALL_TABLES = Object.keys(schema.tables);
const LOCKED = /The organization currency cannot be changed after financial records exist/;

type Harness = ReturnType<typeof convexTestWithComponents>;

/** One dealership with its settings, an owner and a second person who may approve, and no financial record of any kind. */
async function freshDealer(t: Harness, tag: string, currency: string) {
  const clerkIds = { owner: `scrum1298_${tag}_owner`, approver: `scrum1298_${tag}_approver` };
  const orgId = await t.run(async (ctx) => {
    const now = Date.now();
    const orgId = await ctx.db.insert("organizations", { name: `Drawer ${tag}`, createdAt: now });
    await ctx.db.insert("subscriptions", { orgId, plan: "professional", status: "active", createdAt: now, updatedAt: now });
    const roleId = await ctx.db.insert("roles", {
      orgId, name: "Owner", permissions: ["view:finance", "manage:finance", "approve:requests"], isSystemOwnerRole: true,
    });
    for (const clerkId of Object.values(clerkIds)) {
      const userId = await ctx.db.insert("users", { clerkId, email: `${clerkId}@example.com`, name: clerkId });
      await ctx.db.insert("memberships", { orgId, userId, roleId });
    }
    await ctx.db.insert("orgSettings", { orgId, currency, currencySymbol: currency, enabledPaymentTypes: ["CASH"] });
    return orgId;
  });
  const as = (clerkId: string) => t.withIdentity({ subject: clerkId, clerkId });
  const owner = as(clerkIds.owner);
  return {
    orgId,
    owner,
    approver: as(clerkIds.approver),
    open: (openingFloatMinor: number, expectedCurrency?: string) =>
      owner.mutation(api.cashDrawer.open, {
        orgId, openingFloatMinor, ...(expectedCurrency === undefined ? {} : { expectedCurrency }),
      }),
    switchTo: (next: string) => owner.mutation(api.orgSettings.upsert, { orgId, currency: next }),
    storedCurrency: () => t.run(async (ctx) =>
      (await ctx.db.query("orgSettings").withIndex("by_org", (q) => q.eq("orgId", orgId)).unique())?.currency),
    sessions: () => t.run((ctx) =>
      ctx.db.query("cashDrawerSessions").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect()),
  };
}

const newHarness = () => convexTestWithComponents(schema, MODULE_GLOB);

/** What a refused call carried, or `null` when it was not refused. */
async function refusalOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
    return null;
  } catch (error) {
    return (error as { data?: unknown }).data ?? String(error);
  }
}

describe("SCRUM-1298 a drawer opens only in the currency its amount was written in", () => {
  test.each([
    { shown: "JOD", now: "USD", writtenMinor: 12_340 },
    { shown: "USD", now: "JOD", writtenMinor: 1_234 },
  ])("12.34 written in $shown is refused after a switch to $now, and nothing is written", async ({ shown, now, writtenMinor }) => {
    const t = newHarness();
    const dealer = await freshDealer(t, `${shown}_${now}`, shown);
    await dealer.switchTo(now);
    const before = await dbSnapshot(t, ALL_TABLES);

    expect(await refusalOf(dealer.open(writtenMinor, shown))).toEqual({
      code: "CASH_DRAWER_CURRENCY_NOT_AS_ENTERED",
      message: `This amount was written in ${shown}, but the cash drawer would open in ${now}. Nothing was saved. Check the currency, then write the amount again.`,
      enteredCurrency: shown,
      currentCurrency: now,
    });
    expect(await dbSnapshot(t, ALL_TABLES)).toEqual(before);
  });

  test.each(["XYZ", "", "   "])("%j is not a currency, so it is refused and nothing is written", async (sent) => {
    const t = newHarness();
    const dealer = await freshDealer(t, "unknown", "JOD");
    const before = await dbSnapshot(t, ALL_TABLES);

    expect(await refusalOf(dealer.open(12_340, sent))).toMatchObject({ code: "CASH_DRAWER_CURRENCY_NOT_AS_ENTERED" });
    expect(await dbSnapshot(t, ALL_TABLES)).toEqual(before);
  });

  test("a currency the product does not support is not confirmed by sending the same one", async () => {
    const t = newHarness();
    const dealer = await freshDealer(t, "unsupported", "XYZ");

    expect(await refusalOf(dealer.open(12_340, "XYZ"))).toMatchObject({ code: "CASH_DRAWER_CURRENCY_NOT_AS_ENTERED" });
    expect(await dealer.sessions()).toEqual([]);
  });

  test.each(["JOD", " jod "])("the dealership's own currency, sent as %j, opens the drawer", async (sent) => {
    const dealer = await freshDealer(newHarness(), "same", "JOD");
    await dealer.open(12_340, sent);
    expect(await dealer.sessions()).toMatchObject([{ currency: "JOD", openingFloatMinor: 12_340, status: "OPEN" }]);
  });

  test("an older client that sends no currency opens a drawer in the dealership's currency of now", async () => {
    const dealer = await freshDealer(newHarness(), "older", "JOD");
    await dealer.switchTo("USD");
    await dealer.open(1_234);
    expect(await dealer.sessions()).toMatchObject([{ currency: "USD", openingFloatMinor: 1_234, status: "OPEN" }]);
  });
});

describe("SCRUM-1298 a drawer session locks the dealership's currency", () => {
  // An empty drawer: its approval deposits nothing, so no other record can be what locks the currency.
  test.each(["OPEN", "COUNTING", "CLOSED", "APPROVED"] as const)("a session that is %s", async (status) => {
    const dealer = await freshDealer(newHarness(), `lock_${status}`, "JOD");
    const session = { orgId: dealer.orgId, sessionId: await dealer.open(0) };
    const steps = [
      () => dealer.owner.mutation(api.cashDrawer.beginCount, session),
      () => dealer.owner.mutation(api.cashDrawer.close, { ...session, closingCountMinor: 0 }),
      () => dealer.approver.mutation(api.cashDrawer.approveVariance, session),
    ];
    for (const step of steps.slice(0, ["OPEN", "COUNTING", "CLOSED", "APPROVED"].indexOf(status))) await step();
    expect(await dealer.sessions()).toMatchObject([{ status }]);

    await expect(dealer.switchTo("USD")).rejects.toThrow(LOCKED);
    expect(await dealer.storedCurrency()).toBe("JOD");
  });

  test("another dealership's session does not", async () => {
    const t = newHarness();
    const withDrawer = await freshDealer(t, "neighbour", "JOD");
    const without = await freshDealer(t, "own", "JOD");
    await withDrawer.open(12_340);

    await without.switchTo("USD");
    expect(await without.storedCurrency()).toBe("USD");
  });
});
