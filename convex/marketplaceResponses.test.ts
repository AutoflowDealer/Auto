import { seedDealerOrg, seedMatch, seedRequest, CAN_SOURCE_REPLY } from "../test-utils/marketplaceReplyFixture";
import { convexTestWithComponents } from "../test-utils/convexTest";
import { expect, test, describe } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";
import { Id } from "./_generated/dataModel";
import { calculateUnifiedMurabaha } from "../lib/financing";

async function seedVehicle(t: ReturnType<typeof convexTestWithComponents>, orgId: Id<"organizations">) {
  return await t.run((ctx) =>
    ctx.db.insert("vehicles", {
      orgId,
      make: "Toyota",
      model: "Corolla",
      year: 2022,
      mileage: 30000,
      color: "White",
      fuelType: "Petrol",
      transmission: "Automatic",
      sellingPrice: 20000,
      status: "AVAILABLE",
      createdAt: Date.now(),
    })
  );
}

async function seedFinanceCompany(t: ReturnType<typeof convexTestWithComponents>, orgId: Id<"organizations">) {
  return await t.run((ctx) =>
    ctx.db.insert("financeCompanies", {
      orgId,
      name: "Test Finance Co",
      profitRate: 5.5,
      maxTermMonths: 72,
      gracePeriodMonths: 0,
      insuranceRate: 3,
      adminFees: 150,
      commission: 300,
      includesCommissionInDebt: false,
      isActive: true,
    })
  );
}

test("a marketplace-only member can reply without gaining inventory visibility", async () => {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
  const { orgId, asSales } = await seedDealerOrg(t);
  const requestId = await seedRequest(t);
  await seedMatch(t, requestId, orgId);
  await expect(asSales.query(api.vehicles.list, { orgId, status: "AVAILABLE", paginationOpts: { numItems: 10, cursor: null } }))
    .rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
  const { responseId } = await asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, kind: "NOT_AVAILABLE" });
  expect(await t.run(ctx => ctx.db.get(responseId))).toMatchObject({ orgId, requestId, kind: "NOT_AVAILABLE" });
});

describe("market reply guards", () => {
  const publicId = "test-buyer-room";
  async function matchedDealer(inventory = false) {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t, { inventory });
    const requestId = await seedRequest(t);
    await seedMatch(t, requestId, orgId);
    const profileId = await t.run(async (ctx) => {
      await ctx.db.patch(requestId, { publicId });
      const profile = await ctx.db.query("marketplaceDealerProfiles").withIndex("by_org", q => q.eq("orgId", orgId)).unique();
      if (!profile) throw new Error("Missing fixture dealer");
      await ctx.db.patch(profile._id, { tier: "LEAD_PACKAGE", leadQuota: 3, leadPeriodStartedAt: Date.now() });
      return profile._id;
    });
    const effects = () => t.run(async (ctx) => {
      const dealer = await ctx.db.get(profileId);
      const responses = await ctx.db.query("marketplaceResponses").withIndex("by_request", q => q.eq("requestId", requestId)).collect();
      const events = await ctx.db.query("marketplaceEvents").collect();
      const jobs = await ctx.db.system.query("_scheduled_functions").collect();
      return {
        pushes: jobs.filter(job => job.name.includes("sendBuyerOfferPush")).length,
        quotaUsed: dealer?.leadsUsedThisPeriod, counted: dealer?.totalResponses,
        sent: events.filter(e => e.event === "response.sent").length,
        replies: responses.map(item => item.kind),
        status: (await ctx.db.get(requestId))?.status,
      };
    });
    return { t, orgId, requestId, asSales, effects };
  }

  test.each(["HAVE_MATCH", "HAVE_SIMILAR"] as const)("a stale %s cannot use unavailable inventory or spend the reply", async kind => {
    const { t, orgId, requestId, asSales, effects } = await matchedDealer(true);
    const vehicleId = await seedVehicle(t, orgId);
    const other = await seedDealerOrg(t, { name: "Another dealer" });
    const foreign = await seedVehicle(t, other.orgId);
    const send = (id: Id<"vehicles">) => asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, kind, vehicleId: id });
    const before = await effects();
    await expect(send(foreign)).rejects.toThrow("Vehicle not found.");
    for (const status of ["RESERVED", "SOLD", "IN_REPAIR", "IN_INSPECTION", "ARCHIVED", "SOURCING"] as const) {
      await t.run(ctx => ctx.db.patch(vehicleId, { status }));
      await expect(send(vehicleId)).rejects.toThrow("Vehicle not found.");
      expect(await effects()).toEqual(before);
    }
    await t.run(ctx => ctx.db.patch(vehicleId, { status: "AVAILABLE" }));
    await send(vehicleId);
    expect(await effects()).toMatchObject({ quotaUsed: 1, replies: [kind], pushes: 1 });
  });

  test("attaching stock requires inventory access even when the vehicle ID is known", async () => {
    const { t, orgId, requestId, asSales, effects } = await matchedDealer();
    const vehicleId = await seedVehicle(t, orgId);
    const before = await effects();
    await expect(asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, kind: "HAVE_SIMILAR", vehicleId }))
      .rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    expect(await effects()).toEqual(before);
    await asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, kind: "HAVE_SIMILAR" });
  });

  test("unrouted requests have a single refusal regardless of buyer status or expiry", async () => {
    const { t, requestId, effects } = await matchedDealer();
    const { orgId, asSales } = await seedDealerOrg(t, { name: "Unmatched" });
    const refuse = () => expect(asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, ...CAN_SOURCE_REPLY }))
      .rejects.toThrow("This request was not routed to your dealership.");
    for (const status of ["MATCHED", "ACCEPTED", "COMPLETED", "SPAM", "EXPIRED"] as const) {
      await t.run(ctx => ctx.db.patch(requestId, { status }));
      await refuse();
    }
    await t.run(ctx => ctx.db.patch(requestId, { status: "OPEN", expiresAt: Date.now() - 1 }));
    await refuse();
    await t.run(ctx => ctx.db.delete(requestId));
    await refuse();
    expect(await effects()).toMatchObject({ replies: [], sent: 0, pushes: 0 });
  });

  test("buyer acceptance closes a second dealer's draft without another notification", async () => {
    const { t, orgId, requestId, asSales, effects } = await matchedDealer();
    const other = await seedDealerOrg(t, { name: "Chosen dealer" });
    await seedMatch(t, requestId, other.orgId);
    const { responseId } = await other.asSales.mutation(api.marketplaceResponses.respond, {
      orgId: other.orgId, requestId, ...CAN_SOURCE_REPLY,
    });
    await t.mutation(api.marketplaceBuyerActions.acceptOffer, { publicId, responseId, buyerPhone: "+962791234567" });
    await expect(asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, ...CAN_SOURCE_REPLY }))
      .rejects.toThrow(/no longer open/);
    expect(await effects()).toEqual({ quotaUsed: 0, counted: 0, sent: 1, pushes: 1, replies: ["CAN_SOURCE"], status: "ACCEPTED" });
  });

  test("a dealership can use only one lead per request even after a different reply", async () => {
    for (const kind of ["NOT_AVAILABLE", "CAN_SOURCE"] as const) await checkFirstAnswer(kind);
  });

  async function checkFirstAnswer(kind: "NOT_AVAILABLE" | "CAN_SOURCE") {
    const { orgId, requestId, asSales, effects } = await matchedDealer();
    const first = kind === "NOT_AVAILABLE" ? { kind } : CAN_SOURCE_REPLY;
    await asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, ...first });
    await expect(asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, ...CAN_SOURCE_REPLY }))
      .rejects.toThrow(/already answered/);
    expect(await effects()).toEqual({
      quotaUsed: 1, counted: 1, sent: 1, pushes: kind === "NOT_AVAILABLE" ? 0 : 1, replies: [kind], status: kind === "NOT_AVAILABLE" ? "MATCHED" : "OFFERS_RECEIVED",
    });
  }

  test.each(["OPEN", "MATCHED"] as const)("an overdue %s request cannot receive a pass or an offer before the sweep", async status => {
    const { t, orgId, requestId, asSales, effects } = await matchedDealer();
    await t.run(ctx => ctx.db.patch(requestId, { status, expiresAt: Date.now() - 1 }));
    expect(await asSales.query(api.marketplaceResponses.listForOrg, { orgId })).toMatchObject([{ requestId, status: "EXPIRED" }]);
    for (const reply of [{ kind: "NOT_AVAILABLE" } as const, CAN_SOURCE_REPLY]) {
      await expect(asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, ...reply }))
        .rejects.toThrow(/no longer open/);
      expect(await effects()).toEqual({ quotaUsed: 0, counted: 0, sent: 0, pushes: 0, replies: [], status });
    }
  });

  test("a different dealer may answer a legacy request but another employee cannot answer it twice", async () => {
    const { t, orgId, requestId, asSales, effects } = await matchedDealer();
    const other = await seedDealerOrg(t, { name: "Another dealer" });
    await seedMatch(t, requestId, other.orgId);
    await other.asSales.mutation(api.marketplaceResponses.respond, { orgId: other.orgId, requestId, ...CAN_SOURCE_REPLY });
    await t.run(async ctx => {
      await ctx.db.patch(requestId, { status: "FULFILLED" });
      const userId = await ctx.db.insert("users", { clerkId: "second", email: "second@example.com", name: "Second" });
      const roleId = await ctx.db.insert("roles", { orgId, name: "Responder", permissions: ["marketplace:respond"] });
      await ctx.db.insert("memberships", { orgId, roleId, userId });
    });
    await asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, ...CAN_SOURCE_REPLY });
    await expect(t.withIdentity({ subject: "second" }).mutation(api.marketplaceResponses.respond, {
      orgId, requestId, kind: "NOT_AVAILABLE",
    })).rejects.toThrow(/already answered/);
    expect(await effects()).toEqual({ quotaUsed: 1, counted: 1, sent: 2, pushes: 2, replies: ["CAN_SOURCE", "CAN_SOURCE"], status: "FULFILLED" });
  });

  test.each(["ACCEPTED", "COMPLETED"] as const)("a draft cannot send after the buyer reaches %s", async status => {
    const { t, orgId, requestId, asSales, effects } = await matchedDealer();
    await t.run(ctx => ctx.db.patch(requestId, { status }));
    await expect(asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, ...CAN_SOURCE_REPLY }))
      .rejects.toThrow(/no longer open/);
    expect(await effects()).toEqual({ quotaUsed: 0, counted: 0, sent: 0, pushes: 0, replies: [], status });
  });

  test.each([
    { minJod: -1 }, { minJod: 0 }, { maxJod: 0 }, { etaDays: 0 }, { etaDays: -1 }, { etaDays: 1.25 },
    { etaDays: Number.NaN }, { etaDays: Number.POSITIVE_INFINITY }, { etaDays: Number.MAX_SAFE_INTEGER + 1 },
  ])("a malformed sourcing estimate %j leaves the buyer and dealer unchanged", async change => {
    const { orgId, requestId, asSales, effects } = await matchedDealer();
    await expect(asSales.mutation(api.marketplaceResponses.respond, {
      orgId, requestId, kind: "CAN_SOURCE", sourcingRange: { ...CAN_SOURCE_REPLY.sourcingRange, ...change },
    })).rejects.toThrow(/sourcing/i);
    expect(await effects()).toEqual({ quotaUsed: 0, counted: 0, sent: 0, pushes: 0, replies: [], status: "MATCHED" });
  });
});

describe("respond", () => {
  test("records the response but creates NO customer or lead (lead now waits for buyer consent)", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t);
    const requestId = await seedRequest(t);
    await seedMatch(t, requestId, orgId);

    const { responseId } = await asSales.mutation(api.marketplaceResponses.respond, {
      orgId,
      requestId,
      kind: "CAN_SOURCE",
      sourcingRange: { minJod: 15000, maxJod: 18000, etaDays: 14 },
      note: "Can source within two weeks",
    });

    const response = await t.run((ctx) => ctx.db.get(responseId));
    expect(response).toMatchObject({ orgId, requestId, kind: "CAN_SOURCE" });

    const customers = await t.run((ctx) => ctx.db.query("customers").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect());
    expect(customers).toHaveLength(0);
    const leads = await t.run((ctx) => ctx.db.query("leads").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect());
    expect(leads).toHaveLength(0);
  });

  test("computes the finance offer from the dealer's finance company + down/term — dealer never types the installment", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t, { inventory: true });
    const requestId = await seedRequest(t);
    await seedMatch(t, requestId, orgId);
    const vehicleId = await seedVehicle(t, orgId);
    const financeCompanyId = await seedFinanceCompany(t, orgId);

    const { responseId } = await asSales.mutation(api.marketplaceResponses.respond, {
      orgId,
      requestId,
      kind: "HAVE_MATCH",
      vehicleId,
      offerPriceJod: 20000,
      financeCompanyId,
      downPayment: 4000,
      termMonths: 60,
    });

    const response = await t.run((ctx) => ctx.db.get(responseId));
    const expected = calculateUnifiedMurabaha({
      vehiclePrice: 20000,
      downPayment: 4000,
      commission: 300,
      processingFees: 150,
      annualProfitRate: 5.5,
      annualInsuranceRate: 3,
      termMonths: 60,
      gracePeriodMonths: 0,
      includesCommissionInDebt: false,
    });
    expect(response?.financeOffer).toMatchObject({
      vehiclePrice: 20000,
      downPayment: 4000,
      termMonths: 60,
      financeCompanyId,
    });
    expect(response?.financeOffer?.monthlyInstallment).toBeCloseTo(Math.round(expected.monthlyInstallment), 5);
  });

  test("moves the request to OFFERS_RECEIVED on a positive reply, never FULFILLED", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t);
    const requestId = await seedRequest(t);
    await seedMatch(t, requestId, orgId);

    await asSales.mutation(api.marketplaceResponses.respond, {
      orgId,
      requestId,
      kind: "CAN_SOURCE",
      sourcingRange: { minJod: 15000, maxJod: 18000, etaDays: 10 },
    });

    expect((await t.run((ctx) => ctx.db.get(requestId)))?.status).toBe("OFFERS_RECEIVED");
  });

  test("requires a vehicle for HAVE_MATCH and a sourcing range for CAN_SOURCE", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t);
    const requestId = await seedRequest(t);
    await seedMatch(t, requestId, orgId);

    await expect(
      asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, kind: "HAVE_MATCH" })
    ).rejects.toThrow(/vehicle/i);

    await expect(
      asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, kind: "CAN_SOURCE" })
    ).rejects.toThrow(/range/i);
  });

  test("writes a response.sent marketplace event", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t);
    const requestId = await seedRequest(t);
    await seedMatch(t, requestId, orgId);

    await asSales.mutation(api.marketplaceResponses.respond, {
      orgId,
      requestId,
      kind: "CAN_SOURCE",
      sourcingRange: { minJod: 15000, maxJod: 18000, etaDays: 7 },
    });

    const events = await t.run((ctx) =>
      ctx.db.query("marketplaceEvents").withIndex("by_request", (q) => q.eq("requestId", requestId)).collect()
    );
    expect(events.some((e) => e.event === "response.sent")).toBe(true);
  });

  test("updates responseScore using notifiedAt, falling back to matchedAt", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t);
    const requestId = await seedRequest(t);
    const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
    await seedMatch(t, requestId, orgId, { matchedAt: tenMinutesAgo - 60000, notifiedAt: tenMinutesAgo });

    await asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, ...CAN_SOURCE_REPLY });

    const profile = await t.run((ctx) =>
      ctx.db.query("marketplaceDealerProfiles").withIndex("by_org", (q) => q.eq("orgId", orgId)).unique()
    );
    expect(profile?.totalResponses).toBe(1);
    expect(profile?.avgResponseMinutes).toBeGreaterThanOrEqual(9.9);
    expect(profile?.avgResponseMinutes).toBeLessThanOrEqual(10.1);
  });

  test("awards FAST_RESPONSE once enough quick responses are recorded (Phase 60)", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t);

    for (let i = 0; i < 3; i++) {
      const requestId = await seedRequest(t, { buyerPhone: `+96279900000${i}` });
      const fiveMinutesAgo = Date.now() - 5 * 60 * 1000;
      await seedMatch(t, requestId, orgId, { matchedAt: fiveMinutesAgo - 60000, notifiedAt: fiveMinutesAgo });
      await asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, ...CAN_SOURCE_REPLY });
    }

    const profile = await t.run((ctx) =>
      ctx.db.query("marketplaceDealerProfiles").withIndex("by_org", (q) => q.eq("orgId", orgId)).unique()
    );
    expect(profile?.totalResponses).toBe(3);
    expect(profile?.badges).toContain("FAST_RESPONSE");
  });

  test("moves to OFFERS_RECEIVED on a positive reply but stays MATCHED on NOT_AVAILABLE", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId: orgA, asSales: asSalesA } = await seedDealerOrg(t, { name: "Dealer A" });
    const { orgId: orgB, asSales: asSalesB } = await seedDealerOrg(t, { name: "Dealer B" });
    const requestId = await seedRequest(t);
    await seedMatch(t, requestId, orgA);
    await seedMatch(t, requestId, orgB);

    await asSalesA.mutation(api.marketplaceResponses.respond, { orgId: orgA, requestId, kind: "NOT_AVAILABLE" });
    expect((await t.run((ctx) => ctx.db.get(requestId)))?.status).toBe("MATCHED");

    await asSalesB.mutation(api.marketplaceResponses.respond, { orgId: orgB, requestId, ...CAN_SOURCE_REPLY });
    expect((await t.run((ctx) => ctx.db.get(requestId)))?.status).toBe("OFFERS_RECEIVED");
  });

  test("rejects a response from an org the request was never routed to", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t);
    const requestId = await seedRequest(t);
    // Deliberately no marketplaceRequestMatches row for this org.

    await expect(
      asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, kind: "HAVE_MATCH" })
    ).rejects.toThrow(/not routed/);
  });

  test("rejects a response to a SPAM request", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t);
    const requestId = await seedRequest(t, { status: "SPAM" });
    await seedMatch(t, requestId, orgId);

    await expect(
      asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, kind: "HAVE_MATCH" })
    ).rejects.toThrow(/no longer open/);
  });

  test("rejects a response to an EXPIRED request", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t);
    const requestId = await seedRequest(t, { status: "EXPIRED" });
    await seedMatch(t, requestId, orgId);

    await expect(
      asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, kind: "HAVE_MATCH" })
    ).rejects.toThrow(/no longer open/);
  });

  test("rejects a negative offer price", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t, { inventory: true });
    const requestId = await seedRequest(t);
    await seedMatch(t, requestId, orgId);

    const vehicleId = await seedVehicle(t, orgId);
    await expect(
      asSales.mutation(api.marketplaceResponses.respond, {
        orgId,
        requestId,
        kind: "HAVE_MATCH",
        vehicleId,
        offerPriceJod: -100,
      })
    ).rejects.toThrow(/non-negative/);
  });

  test("blocks a response once a FREE_FOUNDING dealer's window has expired (Phase 63)", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t);
    const requestId = await seedRequest(t);
    await seedMatch(t, requestId, orgId);
    await t.run((ctx) =>
      ctx.db
        .query("marketplaceDealerProfiles")
        .withIndex("by_org", (q) => q.eq("orgId", orgId))
        .unique()
        .then((profile) => ctx.db.patch(profile!._id, { foundingWindowEndsAt: Date.now() - 1000 }))
    );

    await expect(
      asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, ...CAN_SOURCE_REPLY })
    ).rejects.toThrow(/Upgrade required/);
  });

  test("blocks a response once a LEAD_PACKAGE dealer's quota is exhausted (Phase 63)", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t);
    const requestId = await seedRequest(t);
    await seedMatch(t, requestId, orgId);
    await t.run((ctx) =>
      ctx.db
        .query("marketplaceDealerProfiles")
        .withIndex("by_org", (q) => q.eq("orgId", orgId))
        .unique()
        .then((profile) =>
          ctx.db.patch(profile!._id, { tier: "LEAD_PACKAGE", leadQuota: 1, leadsUsedThisPeriod: 1, leadPeriodStartedAt: Date.now() })
        )
    );

    await expect(
      asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, ...CAN_SOURCE_REPLY })
    ).rejects.toThrow(/Upgrade required/);
  });

  test("consumes one lead from a LEAD_PACKAGE dealer's quota on a successful response (Phase 63)", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t);
    const requestId = await seedRequest(t);
    await seedMatch(t, requestId, orgId);
    await t.run((ctx) =>
      ctx.db
        .query("marketplaceDealerProfiles")
        .withIndex("by_org", (q) => q.eq("orgId", orgId))
        .unique()
        .then((profile) =>
          ctx.db.patch(profile!._id, { tier: "LEAD_PACKAGE", leadQuota: 5, leadsUsedThisPeriod: 0, leadPeriodStartedAt: Date.now() })
        )
    );

    await asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, ...CAN_SOURCE_REPLY });

    const profile = await t.run((ctx) =>
      ctx.db.query("marketplaceDealerProfiles").withIndex("by_org", (q) => q.eq("orgId", orgId)).unique()
    );
    expect(profile?.leadsUsedThisPeriod).toBe(1);
  });

  test("does not consume quota for a FEATURED dealer and allows unlimited responses", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId, asSales } = await seedDealerOrg(t);
    await t.run((ctx) =>
      ctx.db
        .query("marketplaceDealerProfiles")
        .withIndex("by_org", (q) => q.eq("orgId", orgId))
        .unique()
        .then((profile) => ctx.db.patch(profile!._id, { tier: "FEATURED" }))
    );

    for (let i = 0; i < 3; i++) {
      const requestId = await seedRequest(t, { buyerPhone: `+96279900111${i}` });
      await seedMatch(t, requestId, orgId);
      await asSales.mutation(api.marketplaceResponses.respond, { orgId, requestId, ...CAN_SOURCE_REPLY });
    }

    const profile = await t.run((ctx) =>
      ctx.db.query("marketplaceDealerProfiles").withIndex("by_org", (q) => q.eq("orgId", orgId)).unique()
    );
    expect(profile?.leadsUsedThisPeriod).toBe(0);
  });
});

describe("listForOrg", () => {
  test("only returns requests matched to the caller's org, with their own latest response", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId: orgA, asSales: asSalesA } = await seedDealerOrg(t, { name: "Dealer A" });
    const { orgId: orgB } = await seedDealerOrg(t, { name: "Dealer B" });
    const requestForA = await seedRequest(t);
    const requestForB = await seedRequest(t, { buyerPhone: "+962799999999" });
    await seedMatch(t, requestForA, orgA);
    await seedMatch(t, requestForB, orgB);

    const listBeforeResponse = await asSalesA.query(api.marketplaceResponses.listForOrg, { orgId: orgA });
    expect(listBeforeResponse).toHaveLength(1);
    expect(listBeforeResponse[0].requestId).toBe(requestForA);
    expect(listBeforeResponse[0].latestResponse).toBeNull();

    await asSalesA.mutation(api.marketplaceResponses.respond, { orgId: orgA, requestId: requestForA, ...CAN_SOURCE_REPLY });

    const listAfterResponse = await asSalesA.query(api.marketplaceResponses.listForOrg, { orgId: orgA });
    expect(listAfterResponse[0].latestResponse).toMatchObject({ kind: "CAN_SOURCE" });
  });
});

describe("getStatusForBuyer respondedCount", () => {
  test("counts distinct responding orgs excluding NOT_AVAILABLE", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
    const { orgId: orgA, asSales: asSalesA } = await seedDealerOrg(t, { name: "Dealer A" });
    const { orgId: orgB, asSales: asSalesB } = await seedDealerOrg(t, { name: "Dealer B" });
    const requestId = await seedRequest(t);
    await seedMatch(t, requestId, orgA);
    await seedMatch(t, requestId, orgB);

    await asSalesA.mutation(api.marketplaceResponses.respond, { orgId: orgA, requestId, kind: "NOT_AVAILABLE" });
    await asSalesB.mutation(api.marketplaceResponses.respond, { orgId: orgB, requestId, ...CAN_SOURCE_REPLY });

    const status = await t.query(api.marketplaceRequests.getStatusForBuyer, {
      requestId,
      buyerPhone: "+962791234567",
    });
    expect(status).toMatchObject({ matchedCount: 2, respondedCount: 1 });
  });
});

describe("marketplaceResponses.respond — non-finite numeric inputs", () => {
  test("a NaN finance term cannot produce a NaN quote for the buyer", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
    const { orgId, asSales } = await seedDealerOrg(t, { inventory: true });
    const requestId = await seedRequest(t);
    await seedMatch(t, requestId, orgId);
    const vehicleId = await seedVehicle(t, orgId);
    const financeCompanyId = await seedFinanceCompany(t, orgId);

    // Convex accepts NaN as a valid v.number(), and every range check here is a
    // comparison — all of which are false for NaN. The term sailed through
    // validation into calculateUnifiedMurabaha, which returned NaN for every
    // field of the offer. That snapshot is frozen on the response and served
    // verbatim to the anonymous buyer's Request Room.
    await expect(
      asSales.mutation(api.marketplaceResponses.respond, {
        orgId,
        requestId,
        kind: "HAVE_MATCH",
        vehicleId,
        offerPriceJod: 20000,
        financeCompanyId,
        downPayment: 4000,
        termMonths: NaN,
      })
    ).rejects.toThrow(/must be a finite number/i);

    const responses = await t.run((ctx) =>
      ctx.db.query("marketplaceResponses").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect()
    );
    expect(responses).toHaveLength(0);
  });

  test("a NaN offer price is rejected", async () => {
    const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
    const { orgId, asSales } = await seedDealerOrg(t, { inventory: true });
    const requestId = await seedRequest(t);
    await seedMatch(t, requestId, orgId);
    const vehicleId = await seedVehicle(t, orgId);

    await expect(
      asSales.mutation(api.marketplaceResponses.respond, {
        orgId,
        requestId,
        kind: "HAVE_MATCH",
        vehicleId,
        offerPriceJod: NaN,
      })
    ).rejects.toThrow(/must be a finite number/i);
  });
});
