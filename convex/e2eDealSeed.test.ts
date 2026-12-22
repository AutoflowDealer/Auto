import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { FunctionArgs, FunctionReference } from "convex/server";
import { convexTestWithComponents, registerRateLimiter } from "../test-utils/convexTest";
import schema from "./schema";
import { api, internal } from "./_generated/api";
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

type Call = (kind: "query" | "mutation", name: string, args: Record<string, unknown>) => Promise<any>;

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
  return { t, orgId: orgId as string, primary: as(PRIMARY.clerkUserId), approver: as(APPROVER.clerkUserId) };
}

test("seeds one cash and one financed deal whose public read-backs are the ADR figures", async () => {
  const { orgId, primary, approver } = await deployment();
  const seeded = await seedE2EDeals({ primary, approver, orgId, now: () => Date.now() });

  expect(seeded.cash.path).toBe(`/${orgId}/sales/${seeded.cash.saleId}/deal`);
  expect(seeded.financed.path).toBe(`/${orgId}/applications/${seeded.financed.applicationId}/deal`);
  expect(seeded.confirmed).toEqual({
    currency: "JOD",
    cash: { salePriceMinor: 12500000, netProfitMinor: 2400000, customerOutstandingMinor: 0 },
    financed: { salePriceMinor: 15000000, netProfitMinor: 3750000, financeCompanyOutstandingMinor: 15000000 },
  });

  // Read the ledger independently of the script's own expectations: [account code, debit, credit].
  const report = await primary("query", "accountingReports:trialBalance", { orgId, toDate: Date.UTC(2026, 11, 31, 23, 59, 59, 999) });
  expect(report.rows.map((row: any) => [row.code, row.debitMinor, row.creditMinor]).sort()).toEqual([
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
  expect(await primary("query", "accountingLedger:listJournalEntries", { orgId, paginationOpts: { numItems: 100, cursor: null } }))
    .toMatchObject({ isDone: true, page: { length: 8 } });

  // A second run finds the seeded rows and writes nothing.
  const mutations: string[] = [];
  const recording = tap(primary, (kind, name) => { if (kind === "mutation") mutations.push(name); });
  await expect(seedE2EDeals({ primary: recording, approver, orgId, now: () => Date.now() }))
    .rejects.toThrow("The organization is not empty (vehicles:list)");
  expect(mutations).toEqual([]);
}, 60000);

/** Runs every call through the real handler, then lets `after` see (or replace) what came back. */
function tap(call: Call, after: (kind: string, name: string, result: any) => unknown): Call {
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
    .rejects.toThrow('cash deal page net profit [available, amountMinor, reason]: expected [true,2400000,null], got [false,null,"CommissionsPending"]');
}, 60000);

/** Each case corrupts one public read-back; every command underneath really ran. */
test.each<[string, string, (result: any) => unknown, string]>([
  ["one journal line", "accountingLedger:getJournalEntry",
    (result) => ({ ...result, lines: result.lines.map((line: any, i: number) => i === 0 ? { ...line, debitMinor: line.debitMinor + 1 } : line) }),
    "VEHICLE_ACQUIRED journal lines"],
  ["an extra journal entry", "accountingLedger:listJournalEntries",
    (result) => result.page.length === 0 ? undefined : { ...result, page: [...result.page, { _id: "extra-entry" }] },
    "journal entries: expected"],
  ["a trial balance row", "accountingReports:trialBalance",
    (result) => ({ ...result, rows: result.rows.slice(1) }),
    "trial balance rows"],
  ["gross profit instead of net", "sales:dealCockpit",
    (result) => ({ ...result, money: { ...result.money, managementNetProfit: { available: true, amountMinor: 2500000 } } }),
    "expected [true,2400000,null], got [true,2500000,null]"],
  ["cross-wired deal profits", "dealOverview:financedDealOverview",
    (result) => ({ ...result, financialSummary: { ...result.financialSummary, profit: { available: true, amountMinor: 2400000 } } }),
    "financed deal page net profit [available, amountMinor, reason]: expected [true,3750000,null], got [true,2400000,null]"],
  ["a missing financed profit", "dealOverview:financedDealOverview",
    (result) => ({ ...result, financialSummary: null }),
    "expected [true,3750000,null], got [null,null,null]"],
  ["an unreadable journal entry", "accountingLedger:getJournalEntry", () => null, "VEHICLE_ACQUIRED journal lines"],
  ["an unreadable currency", "orgSettings:get", () => null, 'organization currency: expected "JOD", got undefined'],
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
    .rejects.toThrow("UTC accounting month changed during the run");
}, 60000);

test("role baseline: what each template role receives from the two deal page queries", async () => {
  const { t, orgId, primary, approver } = await deployment();
  // An already open period is used as it is.
  await primary("mutation", "accountingPeriods:create", {
    orgId, fiscalYear: 2026, periodNumber: 12, startDate: Date.UTC(2026, 11, 1),
    endDate: Date.UTC(2026, 11, 31, 23, 59, 59, 999), openImmediately: true,
  });
  const seeded = await seedE2EDeals({ primary, approver, orgId, now: () => Date.now() });

  const received = async (role: string) => {
    await t.mutation(internal.e2eBootstrap.setHuntSeatRole, {
      seat: "approver", clerkUserId: APPROVER.clerkUserId, role, expectedCloudUrl: CLOUD_URL,
    });
    const cash = await approver("query", "sales:dealCockpit", { orgId, saleId: seeded.cash.saleId });
    const financed = await approver("query", "dealOverview:financedDealOverview", {
      orgId, applicationId: seeded.financed.applicationId,
    });
    return {
      cashProfit: cash.money === null ? null : cash.money.managementNetProfit.amountMinor,
      financedProfit: financed.financialSummary?.profit.amountMinor ?? null,
      financedCostBasis: financed.vehicleCostBasis !== null,
    };
  };

  // Deal money needs VIEW_FINANCE (ACCOUNTANT only); the cost basis needs VIEW_COST_PRICE.
  expect(await received("MANAGER")).toEqual({ cashProfit: null, financedProfit: null, financedCostBasis: true });
  expect(await received("SALES")).toEqual({ cashProfit: null, financedProfit: null, financedCostBasis: false });
  expect(await received("ACCOUNTANT")).toEqual({ cashProfit: 2400000, financedProfit: 3750000, financedCostBasis: true });
}, 60000);
