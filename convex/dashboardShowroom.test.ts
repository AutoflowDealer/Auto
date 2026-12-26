import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import { approved, readyDeal, seedFinancedDealership } from "../test-utils/financedDealFixture";
import { api } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { ACTIVE_LEADS_CAP } from "./utils/leadStageHelpers";
import { quietLeads, AVAILABLE_VEHICLES_CAP, SOLD_CARS_PER_MONTH_CAP, WAITING_APPLICATIONS_CAP, WAITING_ITEMS_CAP } from "./dashboardShowroom";
import schema from "./schema";
import { PERMISSIONS } from "./utils/permissions";

const modules = import.meta.glob("./**/*.*s");

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-12-15T09:00:00.000Z");
/** Amman is UTC+3, so its December starts while UTC still reads 30 November. */
const DECEMBER = Date.parse("2026-11-30T21:00:00.000Z");
const NOVEMBER = Date.parse("2026-10-31T21:00:00.000Z");
const JANUARY = Date.parse("2026-12-31T21:00:00.000Z");
const HEAVY = 120_000;
type Dealership = Awaited<ReturnType<typeof seedFinancedDealership>>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

async function setup(timezone?: string) {
  const t = convexTestWithComponents(schema, modules);
  const dealer = async (name: string) => {
    const ids = await t.run(async (ctx) => {
      const orgId = await ctx.db.insert("organizations", { name, createdAt: 0 });
      await ctx.db.insert("orgSettings", { orgId, currency: "JOD", currencySymbol: "JD", enabledPaymentTypes: ["CASH"], timezone });
      const userId = await ctx.db.insert("users", { clerkId: `${name}_seller`, email: `${name}@example.test`, name: `${name} seller` });
      const sellerRoleId = await ctx.db.insert("roles", { orgId, name: "seller", permissions: [] });
      await ctx.db.insert("memberships", { orgId, userId, roleId: sellerRoleId });
      const customerId = await ctx.db.insert("customers", { orgId, firstName: "Private", lastName: "Buyer" });
      const companyId = await ctx.db.insert("financeCompanies", {
        orgId, name: `${name} Finance`, profitRate: 5, maxTermMonths: 60,
        gracePeriodMonths: 0, isActive: true, defaultLtvPercent: 100, adminFees: 0,
      });
      return { orgId, userId, customerId, companyId };
    });

    const vehicle = (over: Partial<Doc<"vehicles">> = {}) =>
      t.run((ctx) => ctx.db.insert("vehicles", {
        orgId: ids.orgId, make: "Kia", model: "Sportage", year: 2024, mileage: 1, color: "Blue",
        fuelType: "Gasoline", transmission: "Automatic", sellingPrice: 10_000, status: "AVAILABLE",
        createdAt: Date.now(), ...over,
      }));

    const sale = async (over: Partial<Doc<"sales">> = {}) => {
      const vehicleId = over.vehicleId ?? (await vehicle({ status: "SOLD" }));
      return t.run((ctx) => ctx.db.insert("sales", {
        orgId: ids.orgId, customerId: ids.customerId, salespersonId: ids.userId, salePrice: 12_000,
        saleDate: NOW, status: "COMPLETED", ...over, vehicleId,
      }));
    };

    const application = async (
      over: Partial<Doc<"financeApplications">> = {},
      quoteOver: Partial<Doc<"quotes">> = {},
    ) => {
      const vehicleId = over.vehicleId ?? (await vehicle({ status: "SOLD" }));
      return t.run(async (ctx) => {
        const quoteId = await ctx.db.insert("quotes", {
          orgId: ids.orgId, customerId: ids.customerId, vehicleId, vehiclePrice: 12_000, downPayment: 0,
          termMonths: 48, mode: "CONFIGURED_FINANCE_COMPANY", createdBy: ids.userId,
          totalFinancedAmount: 12_000, status: "ACCEPTED", createdAt: Date.now(), ...quoteOver,
        });
        return ctx.db.insert("financeApplications", {
          orgId: ids.orgId, quoteId, customerId: ids.customerId, salespersonId: ids.userId,
          companyId: ids.companyId, status: "CLOSED", createdAt: Date.now(), updatedAt: Date.now(),
          ...over, vehicleId,
        });
      });
    };

    const lead = (over: Partial<Doc<"leads">> = {}) =>
      t.run((ctx) => ctx.db.insert("leads", {
        orgId: ids.orgId, customerId: ids.customerId, source: "walk-in", stage: "NEW", ...over,
      }));

    const member = async (suffix: string, permissions: string[], owner = false) => {
      const clerkId = `${name}_${suffix}`;
      await t.run(async (ctx) => {
        const userId = await ctx.db.insert("users", { clerkId, email: `${clerkId}@example.test`, name: suffix });
        const roleId = await ctx.db.insert("roles", {
          orgId: ids.orgId, name: suffix, permissions, ...(owner ? { isSystemOwnerRole: true } : {}),
        });
        await ctx.db.insert("memberships", { orgId: ids.orgId, userId, roleId });
      });
      return t.withIdentity({ subject: clerkId, clerkId });
    };

    const owner = await member("owner", [], true);
    return { ...ids, vehicle, sale, application, lead, member, owner };
  };
  return { t, dealer, mine: await dealer("mine"), other: await dealer("other") };
}

describe("soldCars", () => {
  test("splits months at the organization's midnight, not UTC's", async () => {
    const { mine } = await setup();
    const firstOfDecember = await mine.sale({ saleDate: DECEMBER });
    const lastOfNovember = await mine.sale({ saleDate: DECEMBER - 1 });
    const firstOfNovember = await mine.sale({ saleDate: NOVEMBER });
    await mine.sale({ saleDate: NOVEMBER - 1 });

    const result = await mine.owner.query(api.dashboardShowroom.soldCars, { orgId: mine.orgId });

    expect(result.current).toMatchObject({ year: 2026, month: 12, start: DECEMBER, end: JANUARY - 1, complete: true });
    expect(result.previous).toMatchObject({ year: 2026, month: 11, start: NOVEMBER, end: DECEMBER - 1 });
    expect(result.current.cars.map((car) => car.saleId)).toEqual([firstOfDecember]);
    expect(result.previous.cars.map((car) => car.saleId)).toEqual([firstOfNovember, lastOfNovember]);
    expect(result).toMatchObject({ today: 15, daysLeft: 16 });
  });

  test("in January the previous month is the previous year's December", async () => {
    vi.setSystemTime(Date.parse("2026-12-31T22:00:00.000Z"));
    const { mine } = await setup();
    const december = await mine.sale({ saleDate: JANUARY - 1 });

    const result = await mine.owner.query(api.dashboardShowroom.soldCars, { orgId: mine.orgId });

    expect(result.current).toMatchObject({ year: 2027, month: 1, start: JANUARY, cars: [] });
    expect(result.previous).toMatchObject({ year: 2026, month: 12, start: DECEMBER, end: JANUARY - 1 });
    expect(result.previous.cars.map((car) => car.saleId)).toEqual([december]);
    expect(result).toMatchObject({ today: 1, daysLeft: 30 });
  });

  test("lists only live completed sales of this org, without prices or another org's car", async () => {
    const { mine, other } = await setup();
    const foreignVehicle = await other.vehicle();
    const live = await mine.sale({ dealNumber: 7 });
    const foreignCar = await mine.sale({ vehicleId: foreignVehicle, saleDate: NOW + 1 });
    await mine.sale({ isDeleted: true });
    await mine.sale({ status: "PENDING" });
    await mine.sale({ status: "CANCELLED" });
    await other.sale();

    const { current } = await mine.owner.query(api.dashboardShowroom.soldCars, { orgId: mine.orgId });

    expect(current.cars).toEqual([
      {
        saleId: live, applicationId: null, saleDate: NOW, dealNumber: 7, payoutPending: false,
        vehicle: { make: "Kia", model: "Sportage", year: 2024 },
      },
      { saleId: foreignCar, applicationId: null, saleDate: NOW + 1, dealNumber: null, payoutPending: false, vehicle: null },
    ]);
  });

  test("marks a sale whose finance money is not yet received, never through another org's application", async () => {
    const { mine, other } = await setup();
    const unpaid = await mine.application();
    const paid = await mine.application({ disbursedAt: NOW });
    const foreign = await other.application();
    await mine.sale({ applicationId: unpaid, saleDate: NOW });
    await mine.sale({ applicationId: paid, saleDate: NOW + 1 });
    await mine.sale({ applicationId: foreign, saleDate: NOW + 2 });

    const { current } = await mine.owner.query(api.dashboardShowroom.soldCars, { orgId: mine.orgId });

    expect(current.cars.map((car) => [car.applicationId, car.payoutPending])).toEqual([
      [unpaid, true], [paid, false], [null, false],
    ]);
  });

  test("says a month past the cap is incomplete", async () => {
    const { mine } = await setup();
    const vehicleId = await mine.vehicle({ status: "SOLD" });
    for (let index = 0; index <= SOLD_CARS_PER_MONTH_CAP; index++) await mine.sale({ vehicleId });

    const result = await mine.owner.query(api.dashboardShowroom.soldCars, { orgId: mine.orgId });

    expect(result.current.complete).toBe(false);
    expect(result.current.cars).toHaveLength(SOLD_CARS_PER_MONTH_CAP);
    expect(result.previous.complete).toBe(true);
  }, HEAVY);
});

describe("waitingDeals", () => {
  test("lists payouts by the Deals page rule, dated from the completed sale", async () => {
    const { t, mine, other } = await setup();
    const unsold = await mine.application({ dealNumber: 1 });
    const sold = await mine.application({ dealNumber: 2 });
    const saleId = await mine.sale({ applicationId: sold, saleDate: NOW - DAY });
    await mine.application({ supplierSettlementRoute: "DIRECT_TO_SUPPLIER" });
    await mine.application({ disbursedAt: NOW });
    await mine.application({ companyId: undefined });
    await other.application();
    await mine.sale({ applicationId: sold, status: "CANCELLED" });
    await mine.sale({ applicationId: unsold });
    await t.run((ctx) => ctx.db.patch(sold, { finalizedSaleId: saleId }));

    const { payouts } = await mine.owner.query(api.dashboardShowroom.waitingDeals, { orgId: mine.orgId });

    expect(payouts.complete).toBe(true);
    expect(payouts.items.map((item) => [item.applicationId, item.saleId, item.since])).toEqual([
      [sold, saleId, NOW - DAY],
      [unsold, null, null],
    ]);
    expect(payouts.items[0]).toMatchObject({
      dealNumber: 2, companyName: "mine Finance", companyLabelKey: null,
      vehicle: { make: "Kia", model: "Sportage", year: 2024 },
    });
    expect(JSON.stringify(payouts)).not.toContain("Private");
  });

  test("never dates or links a payout from a sale that is not this org's live completed one", async () => {
    const { mine, other } = await setup();
    for (const finalizedSaleId of [
      await mine.sale({ status: "CANCELLED" }),
      await mine.sale({ isDeleted: true }),
      await other.sale(),
    ]) {
      await mine.application({ finalizedSaleId });
    }

    const { payouts } = await mine.owner.query(api.dashboardShowroom.waitingDeals, { orgId: mine.orgId });

    expect(payouts.items.map((item) => [item.saleId, item.since])).toEqual([[null, null], [null, null], [null, null]]);
  });

  test("lists approved deals as deliveries, dated from the approval only", async () => {
    const { mine, other } = await setup();
    const unstamped = await mine.application({ status: "APPROVED", updatedAt: NOW });
    const stamped = await mine.application({ status: "APPROVED", approvedAt: NOW - 2 * DAY, companyId: other.companyId });
    await mine.application({ status: "UNDER_REVIEW" });
    await mine.application({ status: "CANCELLED" });
    await other.application({ status: "APPROVED" });

    const { deliveries } = await mine.owner.query(api.dashboardShowroom.waitingDeals, { orgId: mine.orgId });

    expect(deliveries.items.map((item) => [item.applicationId, item.since])).toEqual([
      [stamped, NOW - 2 * DAY],
      [unstamped, null],
    ]);
    expect(deliveries.items[0].salespersonName).toBe("mine seller");
    // Another org's company never lends its name.
    expect(deliveries.items[0].companyName).not.toContain("other");
    expect(deliveries.items[1].companyName).toBe("mine Finance");
  });

  test("names a salesperson only while a membership still ties them to this org", async () => {
    const { t, mine } = await setup();
    const userOf = (name: string, member: boolean) =>
      t.run(async (ctx) => {
        const userId = await ctx.db.insert("users", { clerkId: name, email: `${name}@example.test`, name });
        const roleId = await ctx.db.insert("roles", { orgId: mine.orgId, name, permissions: [] });
        const membershipId = member ? await ctx.db.insert("memberships", { orgId: mine.orgId, userId, roleId }) : null;
        return { userId, membershipId };
      });
    const removed = await userOf("removed", true);
    const never = await userOf("never", false);
    await t.run((ctx) => ctx.db.delete(removed.membershipId!));
    for (const salespersonId of [mine.userId, removed.userId, never.userId]) {
      await mine.application({ status: "APPROVED", salespersonId });
    }

    const { deliveries } = await mine.owner.query(api.dashboardShowroom.waitingDeals, { orgId: mine.orgId });

    expect(deliveries.items.map((item) => item.salespersonName)).toEqual([null, null, "mine seller"]);
  });

  test("reads the lease label from the deal's own quote and ignores another org's quote", async () => {
    const { t, mine, other } = await setup();
    const lease = { mode: "LEASE" as const };
    const foreignApp = await other.application({}, lease);
    const foreignQuoteId = (await t.run((ctx) => ctx.db.get(foreignApp)))!.quoteId;
    const noCompany = { status: "APPROVED" as const, companyId: undefined };
    await mine.application(noCompany, lease);
    await mine.application({ ...noCompany, quoteId: foreignQuoteId });

    const { deliveries } = await mine.owner.query(api.dashboardShowroom.waitingDeals, { orgId: mine.orgId });

    expect(deliveries.items.map((item) => [item.companyName, item.companyLabelKey])).toEqual([
      ["Cash / Direct", "CashOrDirect"],
      ["Lease", "LeaseFinancing"],
    ]);
  });

  test("says the deliveries list past the cap is incomplete", async () => {
    const { mine } = await setup();
    const vehicleId = await mine.vehicle({ status: "SOLD" });
    for (let index = 0; index <= WAITING_APPLICATIONS_CAP; index++) {
      await mine.application({ vehicleId, status: "APPROVED" });
    }

    const result = await mine.owner.query(api.dashboardShowroom.waitingDeals, { orgId: mine.orgId });

    expect(result.deliveries.complete).toBe(false);
    expect(result.deliveries.items).toHaveLength(WAITING_ITEMS_CAP);
    expect(result.payouts.complete).toBe(true);
  }, HEAVY);

  test.each([
    { name: "approved only", seedDeal: (s: Dealership) => approved(s), handedOver: false },
    { name: "handover registered", seedDeal: async (s: Dealership) => (await readyDeal(s)).applicationId, handedOver: true },
  ])("keeps a delivery listed and says whether the car left: $name", async ({ seedDeal, handedOver }) => {
    // The real doors run on the real clock here; the fixture opens this year's accounting period.
    vi.useRealTimers();
    const seed = await seedFinancedDealership("showroom", {
      modules, ownerPerms: [], actors: {}, label: "Showroom handover", vinPrefix: "SH",
    });
    const applicationId = await seedDeal(seed);

    const { deliveries } = await seed.owner.as.query(api.dashboardShowroom.waitingDeals, { orgId: seed.orgId });

    expect(deliveries.items.map((item) => [item.applicationId, item.handedOver])).toEqual([[applicationId, handedOver]]);
  });

  test.each([
    { matches: WAITING_ITEMS_CAP, complete: true },
    { matches: WAITING_ITEMS_CAP + 1, complete: false },
  ])("serves the oldest items of each list, newest first: $matches match", async ({ matches, complete }) => {
    const { mine } = await setup();
    const vehicleId = await mine.vehicle({ status: "SOLD" });
    const payoutIds = [];
    const deliveryIds = [];
    for (let index = 0; index < matches; index++) {
      payoutIds.push(await mine.application({ vehicleId }));
      deliveryIds.push(await mine.application({ vehicleId, status: "APPROVED" }));
    }

    const result = await mine.owner.query(api.dashboardShowroom.waitingDeals, { orgId: mine.orgId });

    for (const [list, seeded] of [[result.payouts, payoutIds], [result.deliveries, deliveryIds]] as const) {
      expect(list.complete).toBe(complete);
      expect(list.items.map((item) => item.applicationId)).toEqual(seeded.slice(0, WAITING_ITEMS_CAP).reverse());
    }
  }, HEAVY);

  test("says a list past the cap is incomplete", async () => {
    const { mine } = await setup();
    const vehicleId = await mine.vehicle({ status: "SOLD" });
    for (let index = 0; index <= WAITING_APPLICATIONS_CAP; index++) {
      await mine.application({ vehicleId, disbursedAt: NOW });
    }

    const result = await mine.owner.query(api.dashboardShowroom.waitingDeals, { orgId: mine.orgId });

    expect(result.payouts.complete).toBe(false);
    expect(result.deliveries.complete).toBe(true);
  }, HEAVY);
});

describe("quietLeads", () => {
  test("one linked DM changes only one of 2,000 leads without a per-lead history read", async () => {
    vi.setSystemTime(NOW - 9 * DAY - HOUR);
    const { t, mine } = await setup();
    const { orgId, customerId, owner } = mine;
    await t.runUnwrapped(async ctx => {
      for (let index = 0; index < ACTIVE_LEADS_CAP; index++) {
        await ctx.db.insert("leads", { orgId, customerId, source: "Messenger", stage: "NEW",
          ...(index === 0 ? { lastDmContact: { customerId, at: NOW } } : {}) });
      }
    });
    vi.setSystemTime(NOW);
    if (!("_handler" in quietLeads) || typeof quietLeads._handler !== "function") throw new Error("Missing handler");
    const read = quietLeads._handler;
    const baseline = await owner.query(api.dashboardShowroom.quietLeads, { orgId });
    expect(baseline).toMatchObject({ activeCount: ACTIVE_LEADS_CAP, quietCount: ACTIVE_LEADS_CAP - 1,
      longestQuietDays: 9, nextQuietAt: NOW + 7 * DAY, complete: true });
    const usage = await owner.query(async ctx => {
      const before = await ctx.meta.getTransactionMetrics();
      const result: unknown = await read(ctx, { orgId });
      const after = await ctx.meta.getTransactionMetrics();
      return { result, reads: after.documentsRead.used - before.documentsRead.used,
        queries: after.databaseQueries.used - before.databaseQueries.used,
        bytes: after.bytesRead.used - before.bytesRead.used };
    });
    expect(usage.result).toEqual(baseline);
    expect(usage.reads).toBeGreaterThanOrEqual(ACTIVE_LEADS_CAP);
    expect(usage.reads).toBeLessThanOrEqual(ACTIVE_LEADS_CAP + 10);
    expect(usage.queries).toBeGreaterThan(0);
    expect(usage.queries).toBeLessThanOrEqual(16);
    expect(usage.bytes).toBeGreaterThan(0);
  }, HEAVY);

  test("counts from seven whole days since the last activity, on active leads only", async () => {
    // convex-test never moves `_creationTime` backwards, so the whole seed runs in the past.
    vi.setSystemTime(NOW - 30 * DAY - HOUR);
    const { mine, other } = await setup();
    await mine.lead({ updatedAt: NOW - 7 * DAY + HOUR }); // 6 d 23 h: not quiet
    await mine.lead({ updatedAt: NOW - 7 * DAY });
    await mine.lead({ stage: "RESERVED", assignedUserId: mine.userId, updatedAt: NOW - 9 * DAY });
    await mine.lead({ stage: "CONTACTED" }); // never updated: 30 days from creation
    await mine.lead({ updatedAt: NOW });
    await mine.lead({ stage: "WON" });
    await mine.lead({ stage: "LOST" });
    await mine.lead({ isDeleted: true });
    await other.lead();
    vi.setSystemTime(NOW);

    await expect(mine.owner.query(api.dashboardShowroom.quietLeads, { orgId: mine.orgId })).resolves.toEqual({
      activeCount: 5, quietCount: 3, unassignedQuietCount: 2, longestQuietDays: 30, nextQuietAt: NOW + HOUR, complete: true,
    });
  });

  test("says a pipeline past the cap is incomplete", async () => {
    const { t, mine } = await setup();
    await t.run(async (ctx) => {
      for (let index = 0; index <= ACTIVE_LEADS_CAP; index++) {
        await ctx.db.insert("leads", { orgId: mine.orgId, customerId: mine.customerId, source: "walk-in", stage: "NEW" });
      }
    });

    const result = await mine.owner.query(api.dashboardShowroom.quietLeads, { orgId: mine.orgId });

    expect(result).toMatchObject({ activeCount: ACTIVE_LEADS_CAP, longestQuietDays: null, complete: false });
  }, HEAVY);

  test("counts a soft-deleted row against the cap, so the read is still incomplete", async () => {
    const { t, mine } = await setup();
    await t.run(async (ctx) => {
      const lead = { orgId: mine.orgId, customerId: mine.customerId, source: "walk-in", stage: "NEW" as const };
      await ctx.db.insert("leads", { ...lead, isDeleted: true });
      for (let index = 0; index < ACTIVE_LEADS_CAP; index++) await ctx.db.insert("leads", lead);
    });

    const result = await mine.owner.query(api.dashboardShowroom.quietLeads, { orgId: mine.orgId });

    expect(result).toMatchObject({ activeCount: ACTIVE_LEADS_CAP - 1, complete: false });
  }, HEAVY);
});

describe("agingStock", () => {
  const aged = (days: number) => ({ createdAt: NOW - days * DAY });

  test.each([
    ["Asia/Amman", NOW, 12, Date.UTC(2027, 0, 5)],
    ["UTC", NOW, 15, Date.UTC(2027, 0, 5)],
    ["America/New_York", Date.parse("2026-10-31T04:30Z"), 23.5, Date.UTC(2026, 10, 21)], // clocks go back
  ] as const)("uses arrival and dealership days in %s", async (zone, now, hours, thresholdDateUtc) => {
    vi.setSystemTime(now);
    const { mine } = await setup(zone);
    const sourced = { createdAt: now - 75 * DAY, sourceType: "SOURCED" as const };
    await mine.vehicle({ ...sourced, arrivedAt: now - 3 * DAY });
    // An arrival one millisecond before local midnight qualifies a day earlier.
    const midnight = now - 39 * DAY + hours * HOUR;
    await mine.vehicle({ ...sourced, arrivedAt: midnight });
    const soon = await mine.vehicle({ ...sourced, arrivedAt: midnight - 1 });
    const old = await mine.vehicle({ ...sourced, arrivedAt: now - 60 * DAY + HOUR });
    const result = await mine.owner.query(api.dashboardShowroom.agingStock, { orgId: mine.orgId });
    expect(result).toMatchObject({
      availableCount: 4, agedCount: 1, pricedCount: 2, askingTotal: 20_000, thresholdDateUtc,
      cars: [{ vehicleId: old, ageDays: 60 }, { vehicleId: soon, ageDays: 39 }],
    });
  });

  test("lists cars reaching 60 days within 21 and sums their asking prices exactly", async () => {
    const { mine, other } = await setup();
    await mine.vehicle({ ...aged(38), sellingPrice: 999 });
    const soon = await mine.vehicle({ ...aged(39), sellingPrice: 0.2 });
    const old = await mine.vehicle({ ...aged(60), sellingPrice: 0.1 });
    await mine.vehicle({ ...aged(90), status: "RESERVED" });
    await mine.vehicle({ ...aged(90), isDeleted: true });
    await other.vehicle(aged(90));

    const result = await mine.owner.query(api.dashboardShowroom.agingStock, { orgId: mine.orgId });

    expect(result).toEqual({
      availableCount: 3,
      cars: [
        { vehicleId: old, make: "Kia", model: "Sportage", year: 2024, ageDays: 60 },
        { vehicleId: soon, make: "Kia", model: "Sportage", year: 2024, ageDays: 39 },
      ],
      agedCount: 1, thresholdDateUtc: Date.UTC(2027, 0, 5),
      // Float addition would give 0.30000000000000004.
      askingTotal: 0.3,
      pricedCount: 2,
      currency: "JOD",
      complete: true,
    });
  });

  test("withholds the total when a listed car has no asking price", async () => {
    const { mine } = await setup();
    await mine.vehicle(aged(70));
    await mine.vehicle({ ...aged(70), sellingPrice: 0 });

    const result = await mine.owner.query(api.dashboardShowroom.agingStock, { orgId: mine.orgId });

    expect(result).toMatchObject({ askingTotal: null, pricedCount: 1 });
    expect(result.cars).toHaveLength(2);
  });

  test("withholds the total and says so past the cap", async () => {
    const { t, mine } = await setup();
    await t.run(async (ctx) => {
      for (let index = 0; index <= AVAILABLE_VEHICLES_CAP; index++) {
        await ctx.db.insert("vehicles", {
          orgId: mine.orgId, make: "Kia", model: "Rio", year: 2024, mileage: 1, color: "Blue",
          fuelType: "Gasoline", transmission: "Automatic", sellingPrice: 1, status: "AVAILABLE", ...aged(70),
        });
      }
    });

    const result = await mine.owner.query(api.dashboardShowroom.agingStock, { orgId: mine.orgId });

    expect(result).toMatchObject({ complete: false, askingTotal: null, pricedCount: AVAILABLE_VEHICLES_CAP });
  }, HEAVY);

  test("counts a soft-deleted row against the cap, so the read is still incomplete", async () => {
    const { t, mine } = await setup();
    await t.run(async (ctx) => {
      const car = {
        orgId: mine.orgId, make: "Kia", model: "Rio", year: 2024, mileage: 1, color: "Blue",
        fuelType: "Gasoline", transmission: "Automatic", sellingPrice: 1, status: "AVAILABLE" as const, ...aged(70),
      };
      await ctx.db.insert("vehicles", { ...car, isDeleted: true });
      for (let index = 0; index < AVAILABLE_VEHICLES_CAP; index++) await ctx.db.insert("vehicles", car);
    });

    const result = await mine.owner.query(api.dashboardShowroom.agingStock, { orgId: mine.orgId });

    expect(result).toMatchObject({ availableCount: AVAILABLE_VEHICLES_CAP - 1, complete: false, askingTotal: null });
  }, HEAVY);

  test.each([
    { name: "a three-decimal sum is exact", prices: [1234.567, 0.005], total: 1234.572 },
    { name: "a price finer than a thousandth withholds it", prices: [0.0001, 0.0002], total: null },
    { name: "a safe sum that prints a different amount withholds it", prices: [8_796_093_022_208, 0.001], total: null },
    { name: "a sum past exact integers withholds it", prices: [9_000_000_000_000, 9_000_000_000_000], total: null },
  ])("asking total: $name", async ({ prices, total }) => {
    const { mine } = await setup();
    for (const sellingPrice of prices) await mine.vehicle({ ...aged(70), sellingPrice });

    const result = await mine.owner.query(api.dashboardShowroom.agingStock, { orgId: mine.orgId });

    expect(result).toMatchObject({ askingTotal: total, pricedCount: 2 });
  });
});

describe("clock freshness", () => {
  const NONSENSE_KEY = Date.parse("1999-01-01T00:00:00.000Z");

  test.each(["soldCars", "quietLeads", "agingStock"] as const)(
    "%s answers from the server clock whatever refreshKey says",
    async (name) => {
      const { mine } = await setup();
      await mine.sale();
      await mine.lead();
      await mine.vehicle({ createdAt: NOW - 70 * DAY });
      const read = api.dashboardShowroom[name];

      const plain = await mine.owner.query(read, { orgId: mine.orgId });

      await expect(mine.owner.query(read, { orgId: mine.orgId, refreshKey: NONSENSE_KEY })).resolves.toEqual(plain);
    },
  );

  test("a new key after the organization's month-end midnight returns the new month", async () => {
    vi.setSystemTime(JANUARY - 60_000);
    const { mine } = await setup();
    const before = await mine.owner.query(api.dashboardShowroom.soldCars, { orgId: mine.orgId, refreshKey: 1 });
    vi.setSystemTime(JANUARY + 60_000);

    const after = await mine.owner.query(api.dashboardShowroom.soldCars, { orgId: mine.orgId, refreshKey: 2 });

    expect(before.current).toMatchObject({ year: 2026, month: 12 });
    expect(after.current).toMatchObject({ year: 2027, month: 1 });
  });
});

describe("organization time zone", () => {
  test("uses the saved zone for the day and the month edges", async () => {
    // 1 December in Amman, still 30 November in New York.
    vi.setSystemTime(Date.parse("2026-12-01T03:00:00.000Z"));
    const { t, mine } = await setup();
    await t.run(async (ctx) => {
      const settings = await ctx.db.query("orgSettings").withIndex("by_org", (q) => q.eq("orgId", mine.orgId)).unique();
      await ctx.db.patch(settings!._id, { timezone: "America/New_York" });
    });
    const novemberStart = Date.parse("2026-11-01T04:00:00.000Z");
    const firstInstant = await mine.sale({ saleDate: novemberStart });
    await mine.sale({ saleDate: novemberStart - 1 });

    const result = await mine.owner.query(api.dashboardShowroom.soldCars, { orgId: mine.orgId });

    expect(result).toMatchObject({ today: 30, daysLeft: 0 });
    expect(result.current).toMatchObject({ month: 11, start: novemberStart });
    expect(result.current.cars.map((car) => car.saleId)).toEqual([firstInstant]);
  });
});

describe("permissions", () => {
  const gates = [
    ["soldCars", PERMISSIONS.VIEW_SALES],
    ["waitingDeals", PERMISSIONS.VIEW_SALES],
    ["quietLeads", PERMISSIONS.VIEW_LEADS],
    ["agingStock", PERMISSIONS.VIEW_VEHICLES],
  ] as const;

  const served = {
    soldCars: { current: { cars: [{ vehicle: { model: "Sportage" } }] } },
    waitingDeals: {
      payouts: { items: [{ companyName: "mine Finance" }] },
      deliveries: { items: [{ salespersonName: "mine seller" }] },
    },
    quietLeads: { activeCount: 1 },
    agingStock: { availableCount: 1, cars: [{ ageDays: 70 }], askingTotal: 10_000 },
  };

  test.each(gates)("%s serves the seeded rows to a holder of only %s", async (name, permission) => {
    const { mine } = await setup();
    await mine.sale();
    await mine.application();
    await mine.application({ status: "APPROVED" });
    await mine.lead();
    await mine.vehicle({ createdAt: NOW - 70 * DAY });
    const holder = await mine.member("holder", [permission]);

    await expect(holder.query(api.dashboardShowroom[name], { orgId: mine.orgId })).resolves.toMatchObject(served[name]);
  });

  test.each(gates)("%s needs %s", async (name, permission) => {
    const { mine, other } = await setup();
    const everythingElse = Object.values(PERMISSIONS).filter((value) => value !== permission);
    const without = await mine.member("without", everythingElse);
    const holder = await mine.member("holder", [permission]);
    const read = api.dashboardShowroom[name];

    await expect(without.query(read, { orgId: mine.orgId })).rejects.toThrow(`Missing required permissions: ${permission}`);
    await expect(holder.query(read, { orgId: mine.orgId })).resolves.toBeDefined();
    await expect(mine.owner.query(read, { orgId: mine.orgId })).resolves.toBeDefined();
    await expect(other.owner.query(read, { orgId: mine.orgId })).rejects.toThrow("not a member");
  });
});
