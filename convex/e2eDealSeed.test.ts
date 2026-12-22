import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { FunctionArgs, FunctionReference } from "convex/server";
import { convexTestWithComponents, registerRateLimiter } from "../test-utils/convexTest";
import schema from "./schema";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { DEFAULT_ROLE_TEMPLATES } from "./utils/permissions";
import { seedE2EDeals } from "../scripts/e2eDealSeed.mjs";

/** SCRUM-1178: the real seed sequence through the real public handlers on a marked, bootstrapped organization. */
const CLOUD_URL = "https://the-one-preview.convex.cloud";
const PRIMARY = { clerkUserId: "user_seed_primary", email: "seed-primary@example.com", name: "Seed Primary" };
const APPROVER = { clerkUserId: "user_seed_approver", email: "seed-approver@example.com", name: "Seed Approver" };
const NOW = Date.UTC(2026, 11, 15, 12);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("CONVEX_CLOUD_URL", CLOUD_URL);
  vi.stubEnv("AUTOFLOW_DEPLOYMENT_CLASS", "preview");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

type Call = (kind: "query" | "mutation", name: string, args: Record<string, unknown>) => Promise<unknown>;

async function deployment() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.ts"));
  registerRateLimiter(t);
  await t.mutation(internal.e2eBootstrap.markPreviewDeployment, {});
  const { orgId } = await t.mutation(internal.e2eBootstrap.bootstrapE2EOrganization, {
    primary: PRIMARY, approver: APPROVER, expectedCloudUrl: CLOUD_URL,
  });
  const refs = api as unknown as Record<string, Record<string, FunctionReference<"query" | "mutation">>>;
  const as = (clerkUserId: string): Call => {
    const actor = t.withIdentity({ subject: clerkUserId });
    return async (kind, name, args) => {
      const [module, method] = name.split(":");
      const ref = refs[module][method];
      return kind === "mutation"
        ? await actor.mutation(ref as FunctionReference<"mutation">, args as FunctionArgs<FunctionReference<"mutation">>)
        : await actor.query(ref as FunctionReference<"query">, args as FunctionArgs<FunctionReference<"query">>);
    };
  };
  return {
    t, orgId, primary: as(PRIMARY.clerkUserId), approver: as(APPROVER.clerkUserId),
    // The generated client, for the reads this file asserts itself.
    asPrimary: t.withIdentity({ subject: PRIMARY.clerkUserId }),
    asApprover: t.withIdentity({ subject: APPROVER.clerkUserId }),
  };
}

/** What a failed part-way or refused run has left behind. */
async function left(t: Awaited<ReturnType<typeof deployment>>["t"]) {
  return await t.run(async (ctx) => ({
    vehicles: (await ctx.db.query("vehicles").collect()).length,
    sales: (await ctx.db.query("sales").collect()).length,
    applications: (await ctx.db.query("financeApplications").collect()).map((row) => row.status),
    journalEntries: (await ctx.db.query("journalEntries").collect()).length,
  }));
}

test("seeds one cash and one financed deal whose public read-backs are the ADR figures", async () => {
  const { orgId, primary, approver, asPrimary } = await deployment();
  const seeded = await seedE2EDeals({ primary, approver, orgId, now: () => Date.now() });

  expect(seeded.cash.path).toBe(`/${orgId}/sales/${seeded.cash.saleId}/deal`);
  // A finalized application only redirects, so the page is the sale's.
  expect(seeded.financed.path).toBe(`/${orgId}/sales/${seeded.financed.saleId}/deal`);
  expect(seeded.confirmed).toEqual({
    currency: "JOD",
    cash: { salePriceMinor: 12500000, netProfitMinor: 2400000, customerOutstandingMinor: 0 },
    financed: { salePriceMinor: 15000000, netProfitMinor: 3750000, financeCompanyOutstandingMinor: 15000000 },
  });

  // Read the ledger independently of the script's own expectations: [account code, debit, credit].
  const report = await asPrimary.query(api.accountingReports.trialBalance, { orgId, toDate: Date.UTC(2026, 11, 31, 23, 59, 59, 999) });
  expect(report.rows.map((row) => [row.code, row.debitMinor, row.creditMinor]).sort()).toEqual([
    ["1100", 12500000, 21000000],
    ["1200", 12500000, 12500000],
    ["1210", 15000000, 0],
    ["1400", 21000000, 21000000],
    ["2100", 12500000, 12500000],
    ["2300", 0, 350000],
    ["4100", 0, 27500000],
    ["5100", 21000000, 0],
    ["6100", 350000, 0],
  ]);
  expect(await asPrimary.query(api.accountingLedger.listJournalEntries, { orgId, paginationOpts: { numItems: 100, cursor: null } }))
    .toMatchObject({ isDone: true, page: { length: 8 } });

  // A second run finds the seeded rows and writes nothing.
  const mutations: string[] = [];
  const recording = tap(primary, (kind, name) => { if (kind === "mutation") mutations.push(name); });
  await expect(seedE2EDeals({ primary: recording, approver, orgId, now: () => Date.now() }))
    .rejects.toThrow("The organization is not empty (customers:list)");
  expect(mutations).toEqual([]);
}, 60000);

/** Runs every call through the real handler, then lets `after` see (or replace) what came back. */
function tap(call: Call, after: (kind: string, name: string, result: unknown) => unknown): Call {
  return async (kind, name, args) => {
    const result = await call(kind, name, args);
    const replaced = after(kind, name, result);
    return replaced === undefined ? result : replaced;
  };
}

test("without a recorded commission the deal page withholds net profit and the seed fails", async () => {
  const { orgId, primary, approver } = await deployment();
  const skipCommission: Call = async (kind, name, args) =>
    name === "sales:setCommissionAmount" ? null : primary(kind, name, args);
  await expect(seedE2EDeals({ primary: skipCommission, approver, orgId, now: () => Date.now() }))
    .rejects.toThrow("cash deal page net profit [available, amountMinor, reason] is not as expected");
}, 60000);

test("a mismatch names the check and prints nothing the backend returned", async () => {
  const { orgId, primary, approver } = await deployment();
  const corrupted = tap(primary, (_kind, name, result) => name === "sales:dealCockpit"
    ? { ...(result as object), money: { managementNetProfit: { available: false, reason: "canary-backend-text" } } }
    : undefined);
  const error = await seedE2EDeals({ primary: corrupted, approver, orgId, now: () => Date.now() })
    .then(() => new Error("the run did not fail"), (reason: Error) => reason);
  expect(error.message).toBe("cash deal page net profit [available, amountMinor, reason] is not as expected");
}, 60000);

/**
 * Each case corrupts one public read-back; every command underneath really ran.
 * The reply is `any` on purpose: it is picked by name at run time, and each case rewrites a different shape.
 */
test.each<[string, string, (result: any) => unknown, string]>([
  ["one journal line", "accountingLedger:getJournalEntry",
    (result) => ({ ...result, lines: result.lines.map((line: { debitMinor: number }, i: number) => i === 0 ? { ...line, debitMinor: line.debitMinor + 1 } : line) }),
    "VEHICLE_ACQUIRED journal lines"],
  ["an extra journal entry", "accountingLedger:listJournalEntries",
    (result) => result.page.length === 0 ? undefined : { ...result, page: [...result.page, { _id: "extra-entry" }] },
    "journal entries is not as expected"],
  ["a trial balance row", "accountingReports:trialBalance",
    (result) => ({ ...result, rows: result.rows.slice(1) }),
    "trial balance rows"],
  ["gross profit instead of net", "sales:dealCockpit",
    (result) => ({ ...result, money: { ...result.money, managementNetProfit: { available: true, amountMinor: 2500000 } } }),
    "cash deal page net profit [available, amountMinor, reason] is not as expected"],
  ["cross-wired deal profits", "dealOverview:financedDealOverview",
    (result) => ({ ...result, financialSummary: { ...result.financialSummary, profit: { available: true, amountMinor: 2400000 } } }),
    "financed deal page net profit [available, amountMinor, reason] is not as expected"],
  ["a missing financed profit", "dealOverview:financedDealOverview",
    (result) => ({ ...result, financialSummary: null }),
    "financed deal page net profit [available, amountMinor, reason] is not as expected"],
  ["an extra accounting event", "accountingLedger:listAccountingEvents",
    (result) => [...result, { eventType: "EXTRA", sourceId: "x" }], "accounting events is not as expected"],
  ["an unposted accounting event", "accountingLedger:listAccountingEvents",
    (result) => result.map((event: object) => ({ ...event, status: "PENDING" })),
    "VEHICLE_ACQUIRED status is not as expected"],
  ["a truncated journal listing", "accountingLedger:listJournalEntries",
    (result) => result.page.length === 0 ? undefined : { ...result, isDone: false },
    "journal entry listing completeness is not as expected"],
  ["an unbalanced trial balance", "accountingReports:trialBalance",
    (result) => ({ ...result, isBalanced: false }), "trial balance balanced flag is not as expected"],
  ["wrong total debits", "accountingReports:trialBalance",
    (result) => ({ ...result, totalDebits: 1 }), "trial balance total debits is not as expected"],
  ["wrong total credits", "accountingReports:trialBalance",
    (result) => ({ ...result, totalCredits: 1 }), "trial balance total credits is not as expected"],
  ["a wrong outstanding balance", "subledger:getReceivableBalance",
    (result) => ({ ...result, outstandingMinor: 1 }), "receivable documents"],
  ["an application that is not closed", "applications:get",
    (result) => ({ ...result, status: "APPROVED" }), "financed application status is not as expected"],
  ["an application linked to another sale", "applications:get",
    (result) => ({ ...result, finalizedSaleId: "other-sale" }), "financed application sale"],
  ["an unreadable journal entry","accountingLedger:getJournalEntry", () => null, "VEHICLE_ACQUIRED journal lines"],
  ["an unreadable currency", "orgSettings:get", () => null, "organization currency is not JOD"],
  ["a seat with no user id", "users:getMe", () => ({}), "The primary seat has no user id."],
  ["no active eligibility status", "orgCustomerStatuses:list", () => [], "No active customer eligibility status exists."],
  ["an unrecorded zero fee", "financeDealCosts:listDealCosts", () => ({ fees: [] }), "The recorded zero fee was not read back."],
])("refuses %s", async (_label, target, corrupt, message) => {
  const { orgId, primary, approver } = await deployment();
  const corrupted = tap(primary, (_kind, name, result) => name === target ? corrupt(result) : undefined);
  await expect(seedE2EDeals({ primary: corrupted, approver, orgId, now: () => Date.now() })).rejects.toThrow(message);
}, 60000);

test("the primary seat cannot give the approver's approval", async () => {
  const { orgId, primary } = await deployment();
  await expect(seedE2EDeals({ primary, approver: primary, orgId, now: () => Date.now() }))
    .rejects.toThrow("You cannot approve your own application");
}, 60000);

test("a run that crosses the UTC month is refused", async () => {
  const { orgId, primary, approver } = await deployment();
  const crossing = tap(primary, (_kind, name) => {
    if (name === "dealOverview:financedDealOverview") vi.setSystemTime(Date.UTC(2027, 0, 1));
  });
  await expect(seedE2EDeals({ primary: crossing, approver, orgId, now: () => Date.now() }))
    .rejects.toThrow("UTC accounting month at the end of the run is not as expected");
}, 60000);

test("a command that fails at financed settlement leaves a partial deal, and a rerun refuses", async () => {
  const { t, orgId, primary, approver } = await deployment();
  const failing: Call = async (kind, name, args) => {
    if (name === "applications:finalizeDeal") throw new Error("applications:finalizeDeal failed: settlement refused");
    return primary(kind, name, args);
  };
  await expect(seedE2EDeals({ primary: failing, approver, orgId, now: () => Date.now() }))
    .rejects.toThrow("settlement refused");
  const partial = { vehicles: 2, sales: 1, applications: ["APPROVED"], journalEntries: 5 };
  expect(await left(t)).toEqual(partial);

  await expect(seedE2EDeals({ primary, approver, orgId, now: () => Date.now() }))
    .rejects.toThrow("The organization is not empty (customers:list)");
  expect(await left(t)).toEqual(partial);
}, 60000);

test("an approver seat without the approval permission stops the seed at the first approval", async () => {
  const { t, orgId, primary, approver } = await deployment();
  await t.mutation(internal.e2eBootstrap.setHuntSeatRole, {
    seat: "approver", clerkUserId: APPROVER.clerkUserId, role: "SALES", expectedCloudUrl: CLOUD_URL,
  });
  await expect(seedE2EDeals({ primary, approver, orgId, now: () => Date.now() }))
    .rejects.toThrow("Missing required permissions: approve:finance_application");
  // The cash deal is already written; the financed one stops under review.
  expect(await left(t)).toEqual({ vehicles: 2, sales: 1, applications: ["UNDER_REVIEW"], journalEntries: 5 });
}, 60000);

const NOT_EMPTY = "The organization is not empty";

/** Records every mutation name a run attempts, then runs it through the real handler. */
function recordingMutations(call: Call, mutations: string[]): Call {
  return tap(call, (kind, name) => { if (kind === "mutation") mutations.push(name); });
}

test("a run that stops after the customer is written cannot be run again", async () => {
  const { t, orgId, primary, approver, asPrimary } = await deployment();
  const paginationOpts = { numItems: 1, cursor: null };
  expect(await asPrimary.query(api.customers.list, { orgId, paginationOpts })).toMatchObject({ page: [], isDone: true });
  const vehicleRefused: Call = async (kind, name, args) => {
    if (name === "vehicles:create") throw new Error("vehicles:create failed: refused");
    return primary(kind, name, args);
  };
  await expect(seedE2EDeals({ primary: vehicleRefused, approver, orgId, now: () => Date.now() })).rejects.toThrow("refused");
  const customers = () => t.run(async (ctx) => (await ctx.db.query("customers").collect()).length);
  expect(await customers()).toBe(1);

  const mutations: string[] = [];
  await expect(seedE2EDeals({ primary: recordingMutations(primary, mutations), approver, orgId, now: () => Date.now() }))
    .rejects.toThrow(`${NOT_EMPTY} (customers:list)`);
  expect(mutations).toEqual([]);
  expect(await customers()).toBe(1);
}, 60000);

test.each<[string, { page: unknown[]; isDone: boolean }]>([
  ["customers:list", { page: [{ _id: "x" }], isDone: true }],
  ["vehicles:list", { page: [{ _id: "x" }], isDone: true }],
  ["sales:list", { page: [{ _id: "x" }], isDone: true }],
  ["applications:list", { page: [{ _id: "x" }], isDone: true }],
  ["accountingLedger:listJournalEntries", { page: [{ _id: "x" }], isDone: true }],
  // An empty first page that is not the last one does not prove the table is empty.
  ["vehicles:list", { page: [], isDone: false }],
])("writes nothing when %s answers %j", async (target, reply) => {
  const { orgId, primary, approver } = await deployment();
  const mutations: string[] = [];
  const answering = tap(recordingMutations(primary, mutations), (_kind, name) => name === target ? reply : undefined);
  await expect(seedE2EDeals({ primary: answering, approver, orgId, now: () => Date.now() }))
    .rejects.toThrow(`${NOT_EMPTY} (${target})`);
  expect(mutations).toEqual([]);
}, 60000);

/** What each default role receives from the two deal page queries. Deal money needs VIEW_FINANCE, cost VIEW_COST_PRICE. */
const SEES_ALL = { cashProfit: 2400000, financedProfit: 3750000, financedCostBasis: true };
const ROLE_BASELINE: Record<string, { cashProfit: number | string | null; financedProfit: number | string | null; financedCostBasis: boolean | string }> = {
  OWNER: SEES_ALL,
  MANAGER: { cashProfit: null, financedProfit: null, financedCostBasis: true },
  SALES: { cashProfit: null, financedProfit: null, financedCostBasis: false },
  RECEPTION: { cashProfit: "refused", financedProfit: "refused", financedCostBasis: "refused" },
  ACCOUNTANT: SEES_ALL,
  SENIOR_ACCOUNTANT: SEES_ALL,
};

test("role baseline: what every default role receives from the two deal page queries", async () => {
  expect(DEFAULT_ROLE_TEMPLATES.map((template) => template.name).sort()).toEqual(Object.keys(ROLE_BASELINE).sort());
  const { t, orgId, primary, approver, asApprover } = await deployment();
  // An already open period is used as it is.
  await primary("mutation", "accountingPeriods:create", {
    orgId, fiscalYear: 2026, periodNumber: 12, startDate: Date.UTC(2026, 11, 1),
    endDate: Date.UTC(2026, 11, 31, 23, 59, 59, 999), openImmediately: true,
  });
  const seeded = await seedE2EDeals({ primary, approver, orgId, now: () => Date.now() });

  // The queries take the typed ids; the seed returns them as plain strings.
  const sale = { orgId, saleId: seeded.cash.saleId as Id<"sales"> };
  const application = { orgId, applicationId: seeded.financed.applicationId as Id<"financeApplications"> };
  const amount = (profit: { available: boolean; amountMinor?: number; reason?: string } | undefined) =>
    profit === undefined ? null : profit.available ? profit.amountMinor ?? null : profit.reason ?? null;
  const refused = (error: unknown) => {
    expect(String(error)).toContain("Missing required permissions: view:sales");
    return "refused" as const;
  };

  for (const { name } of DEFAULT_ROLE_TEMPLATES) {
    await t.mutation(internal.e2eBootstrap.setHuntSeatRole, {
      seat: "approver", clerkUserId: APPROVER.clerkUserId, role: name, expectedCloudUrl: CLOUD_URL,
    });
    const cash = await asApprover.query(api.sales.dealCockpit, sale)
      .then((page) => amount(page?.money?.managementNetProfit), refused);
    const financed = await asApprover.query(api.dealOverview.financedDealOverview, application).then(
      (page) => ({ profit: amount(page?.financialSummary?.profit), basis: page !== null && page.vehicleCostBasis !== null }),
      (error: unknown) => ({ profit: refused(error), basis: "refused" as const }),
    );
    expect({ name, cashProfit: cash, financedProfit: financed.profit, financedCostBasis: financed.basis })
      .toEqual({ name, ...ROLE_BASELINE[name] });
  }
}, 60000);
