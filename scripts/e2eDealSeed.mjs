/**
 * SCRUM-1178: seeds one CASH and one FINANCED deal on the disposable runner-local E2E backend.
 * Design: docs/adr/2026-12-22-scrum1178-e2e-deal-seed.md.
 *
 * Every economic row is written by a public product command run as one of the two seeded people.
 * Success is reported only after the public accounting and deal queries return the literal figures below.
 */
import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";
import {
  assertRehearsalEnv, mintConvexToken, mustCall, resolveIdentity, runPreviewFunction,
} from "./accountingPreviewRehearsal.mjs";
import { createVehicleForRehearsal } from "./accountingRehearsalCases.mjs";

/**
 * One public Convex call made as a fixed authenticated person. It returns the value or throws.
 * @typedef {(kind: "query" | "mutation", path: string, args: Record<string, unknown>) => Promise<any>} Caller
 */

export class SeedError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = "SeedError";
  }
}

/** JOD minor units (three decimals) for the figures in the ADR. */
const CASH = { priceMinor: 12_500_000, costMinor: 10_000_000, commissionMinor: 100_000, netProfitMinor: 2_400_000 };
const FINANCED = { priceMinor: 15_000_000, costMinor: 11_000_000, commissionMinor: 250_000, netProfitMinor: 3_750_000 };

/** Account system key -> [debit, credit] after both deals, from an empty ledger. */
const TRIAL_BALANCE = {
  CASH_ON_HAND: [12_500_000, 21_000_000],
  ACCOUNTS_RECEIVABLE_CUSTOMERS: [12_500_000, 12_500_000],
  ACCOUNTS_RECEIVABLE_FINANCE_COMPANIES: [15_000_000, 0],
  VEHICLE_INVENTORY: [21_000_000, 21_000_000],
  CUSTOMER_DEPOSITS_LIABILITY: [12_500_000, 12_500_000],
  SALES_REVENUE: [0, 27_500_000],
  COST_OF_VEHICLES_SOLD: [21_000_000, 0],
  COMMISSION_EXPENSE: [350_000, 0],
  COMMISSION_PAYABLE: [0, 350_000],
};

/**
 * The job log is public and `actual` is whatever the backend returned, so a mismatch prints the
 * check's label and no value.
 * @param {unknown} actual
 * @param {unknown} expected
 * @param {string} what our own fixed label, never text read from the backend
 */
function expectEqual(actual, expected, what) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new SeedError(`${what} is not as expected`);
  }
}

/** A stable order for set comparisons. @param {string[]} values */
const sorted = (values) => [...values].sort((a, b) => a.localeCompare(b));

/** @param {number} at */
function utcMonth(at) {
  const date = new Date(at);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  return { year, month, start: Date.UTC(year, month, 1), end: Date.UTC(year, month + 1, 0, 23, 59, 59, 999) };
}

/** @param {Caller} primary @param {string} orgId */
async function assertEmptyOrganization(primary, orgId) {
  const paginationOpts = { numItems: 1, cursor: null };
  // customers:list too: a run that stops before its first vehicle has already written a customer.
  for (const path of [
    "customers:list", "vehicles:list", "sales:list", "applications:list", "accountingLedger:listJournalEntries",
  ]) {
    const result = await primary("query", path, { orgId, paginationOpts });
    if (result?.page?.length !== 0 || result.isDone !== true) {
      throw new SeedError(`The organization is not empty (${path}). The seed runs once, on a fresh backend.`);
    }
  }
}

/** @param {Caller} primary @param {string} orgId @param {number} now */
async function openPeriodForNow(primary, orgId, now) {
  if (await primary("query", "accountingPeriods:currentOpenPeriod", { orgId })) return;
  const { year, month, start, end } = utcMonth(now);
  await primary("mutation", "accountingPeriods:create", {
    orgId, fiscalYear: year, periodNumber: month + 1, startDate: start, endDate: end, openImmediately: true,
  });
}

/**
 * @param {Caller} primary
 * @param {string} orgId
 * @param {{tag: string, vin: string, purchasePrice: number, sellingPrice: number}} car
 */
async function createCustomerAndVehicle(primary, orgId, { tag, vin, purchasePrice, sellingPrice }) {
  const customerId = await primary("mutation", "customers:create", { orgId, firstName: "E2E Seed", lastName: tag });
  const vehicleId = await createVehicleForRehearsal(primary, {
    orgId, vin, make: "Toyota", model: `Camry ${tag}`,
    year: 2022, mileage: 800, color: "Blue", fuelType: "Gasoline", transmission: "Automatic",
    sellingPrice, sourceType: "STOCK", status: "AVAILABLE", purchasePrice, purchasePaymentMethod: "CASH",
    idempotencyKey: `e2e-deal-seed-${tag}-vehicle`,
  });
  return { customerId, vehicleId };
}

/** SCRUM-802: the full price is held as a deposit before the cash sale is completed. */
async function seedCashDeal(/** @type {Caller} */ primary, /** @type {string} */ orgId, /** @type {number} */ now) {
  const { customerId, vehicleId } = await createCustomerAndVehicle(primary, orgId, {
    tag: "Cash", vin: "E2ESEEDCASH000001", purchasePrice: 10_000, sellingPrice: 12_500,
  });
  const quoteId = await primary("mutation", "quotes:saveQuote", {
    orgId, customerId, vehicleId, mode: "CASH", vehiclePrice: 12_500, downPayment: 0, termMonths: 0,
  });
  const depositId = await primary("mutation", "deposits:create", {
    orgId, quoteId, amount: 12_500, method: "CASH", idempotencyKey: "e2e-deal-seed-cash-deposit",
  });
  const me = await primary("query", "users:getMe", {});
  if (!me?._id) throw new SeedError("The primary seat has no user id.");
  const saleId = await primary("mutation", "sales:create", {
    orgId, quoteId, vehicleId, customerId, salespersonId: me._id, salePrice: 12_500, saleDate: now,
    status: "COMPLETED", idempotencyKey: "e2e-deal-seed-cash-sale",
  });
  return { vehicleId, depositId, saleId };
}

/** The primary seat (OWNER) prepares the deal; the approver gives the two financed approvals. */
async function seedFinancedDeal(
  /** @type {Caller} */ primary, /** @type {Caller} */ approver, /** @type {string} */ orgId, /** @type {number} */ now,
) {
  const { customerId, vehicleId } = await createCustomerAndVehicle(primary, orgId, {
    tag: "Financed", vin: "E2ESEEDFNCE000002", purchasePrice: 11_000, sellingPrice: 15_000,
  });
  await primary("mutation", "orgCustomerStatuses:seed", { orgId });
  const statuses = await primary("query", "orgCustomerStatuses:list", { orgId });
  const customerStatusId = statuses?.find((/** @type {{isActive?: boolean}} */ status) => status.isActive)?._id;
  if (!customerStatusId) throw new SeedError("No active customer eligibility status exists.");
  const companyId = await primary("mutation", "finance:createCompany", {
    orgId, name: "E2E Seed Finance", profitRate: 5, maxTermMonths: 60, gracePeriodMonths: 0,
    defaultLtvPercent: 100, adminFees: 0, acceptedStatuses: [customerStatusId], isActive: true,
  });
  const quoteId = await primary("mutation", "quotes:saveQuote", {
    orgId, customerId, vehicleId, vehiclePrice: 15_000, downPayment: 0, termMonths: 48,
    mode: "CONFIGURED_FINANCE_COMPANY", companyId, customerEligibilityStatusIds: [customerStatusId],
    totalFinancedAmount: 15_000,
  });
  const applicationId = await primary("mutation", "applications:createFromQuote", { orgId, quoteId });
  await primary("mutation", "applications:updateStatus", { orgId, applicationId, status: "UNDER_REVIEW" });
  await approver("mutation", "applications:updateStatus", { orgId, applicationId, status: "APPROVED" });
  await primary("mutation", "financingEconomics:recordSubmittedQuotation", {
    orgId, applicationId, submittedQuotationMinor: FINANCED.priceMinor, source: "MANUAL_ENTRY",
  });
  await approver("mutation", "financingEconomics:approveDealerPurchaseAmount", {
    orgId, applicationId, approvedAmountMinor: FINANCED.priceMinor,
    approvedFinancingAmountMinor: FINANCED.priceMinor, basis: "MANUAL", notes: "E2E seed approval.",
  });
  const economicsStamp = await primary("query", "applications:handoverStamp", { orgId, applicationId });
  await primary("mutation", "applications:registerVehicleHandover", { orgId, applicationId, economicsStamp });
  await primary("mutation", "applications:registerExpectedPayment", {
    orgId, applicationId, method: "BANK_TRANSFER", expectedDate: now,
  });
  await primary("mutation", "financeDealCosts:recordLegalInvoice", {
    orgId, applicationId, legalInvoiceAmountMinor: FINANCED.priceMinor,
    legalInvoiceNumber: "E2E-SEED-1", legalInvoiceDate: now, issuedTo: "FINANCE_COMPANY",
  });
  const feeId = await primary("mutation", "financeDealCosts:recordDealFee", {
    orgId, applicationId, expectedCurrency: "JOD", idempotencyKey: "e2e-deal-seed-zero-fee",
    feeType: "OTHER_CLOSING_EXPENSE", paidBy: "DEALER", paidTo: "OTHER",
    accountingTreatment: "SELLING_EXPENSE", deductedFromSettlement: false, actualAmountMinor: 0,
    description: "No closing costs.",
  });
  const costs = await primary("query", "financeDealCosts:listDealCosts", { orgId, applicationId });
  const fee = costs?.fees?.find((/** @type {{_id: string}} */ row) => row._id === feeId);
  if (!fee) throw new SeedError("The recorded zero fee was not read back.");
  await primary("mutation", "financeDealCosts:reconcileDealFee", {
    orgId, feeId, notes: "No fee to settle.", expectedActualAmountMinor: 0,
    expectedActualEvidenceRevision: fee.actualEvidenceRevision,
  });
  const saleId = await primary("mutation", "applications:finalizeDeal", {
    orgId, applicationId, idempotencyKey: "e2e-deal-seed-finalize",
  });
  return { vehicleId, applicationId, saleId };
}

/**
 * The exact set of accounting events and journal entries, each with its exact lines.
 * @param {Caller} primary
 * @param {string} orgId
 * @param {Map<string, string>} keyOf account id -> system key
 * @param {Array<{eventType: string, sourceId: string, lines: Array<[string, number, number]>}>} expected
 */
async function assertLedger(primary, orgId, keyOf, expected) {
  const events = await primary("query", "accountingLedger:listAccountingEvents", { orgId, limit: 200 });
  const label = (/** @type {{eventType: string, sourceId: string}} */ row) => `${row.eventType} ${row.sourceId}`;
  expectEqual(sorted(events.map(label)), sorted(expected.map(label)), "accounting events");
  const journalIds = [];
  for (const want of expected) {
    const event = events.find((/** @type {any} */ row) => label(row) === label(want));
    expectEqual(event.status, "POSTED", `${want.eventType} status`);
    const detail = await primary("query", "accountingLedger:getJournalEntry", { orgId, journalEntryId: event.journalEntryId });
    const lines = detail?.lines ?? [];
    expectEqual(
      sorted(lines.map((/** @type {any} */ line) =>
        `${keyOf.get(line.accountId)} ${line.debitMinor} ${line.creditMinor} ${line.currency} ${line.scale}`)),
      sorted(want.lines.map(([key, debit, credit]) => `${key} ${debit} ${credit} JOD 3`)),
      `${want.eventType} journal lines`,
    );
    journalIds.push(event.journalEntryId);
  }
  const entries = await primary("query", "accountingLedger:listJournalEntries", {
    orgId, paginationOpts: { numItems: 100, cursor: null },
  });
  expectEqual(entries.isDone, true, "journal entry listing completeness");
  expectEqual(sorted(entries.page.map((/** @type {{_id: string}} */ row) => row._id)), sorted(journalIds), "journal entries");
}

/** @param {Caller} primary @param {string} orgId @param {Map<string, string>} keyOf @param {number} toDate */
async function assertTrialBalance(primary, orgId, keyOf, toDate) {
  const report = await primary("query", "accountingReports:trialBalance", { orgId, toDate });
  expectEqual(report.isBalanced, true, "trial balance balanced flag");
  expectEqual(report.totalDebits, 94_850_000, "trial balance total debits");
  expectEqual(report.totalCredits, 94_850_000, "trial balance total credits");
  expectEqual(
    sorted(report.rows.map((/** @type {any} */ row) =>
      `${keyOf.get(row.accountId)} ${row.currency} ${row.debitMinor} ${row.creditMinor}`)),
    sorted(Object.entries(TRIAL_BALANCE).map(([key, [debit, credit]]) => `${key} JOD ${debit} ${credit}`)),
    "trial balance rows",
  );
}

/**
 * Exactly three receivable documents: the paid cash invoice, the open finance-company invoice and
 * the zero customer document the financed sale records.
 * @param {Caller} primary
 * @param {string} orgId
 * @param {{saleId: string}} cash
 * @param {{saleId: string, applicationId: string}} financed
 */
async function assertInvoices(primary, orgId, cash, financed) {
  const documents = await primary("query", "subledger:listReceivables", { orgId, limit: 200 });
  const found = [];
  for (const document of documents) {
    const balance = await primary("query", "subledger:getReceivableBalance", { orgId, receivableDocumentId: document._id });
    found.push(`${document.sourceType} ${document.sourceId} ${document.payerType} ${document.status} ` +
      `${document.originalAmountMinor} ${balance?.outstandingMinor}`);
  }
  expectEqual(sorted(found), sorted([
    `sales ${cash.saleId} CUSTOMER PAID 12500000 0`,
    `sales ${financed.saleId} CUSTOMER PAID 0 0`,
    `finance_application ${financed.applicationId} FINANCE_COMPANY OPEN 15000000 15000000`,
  ]), "receivable documents");
}

/** The profit each deal page shows. A withheld or missing figure is a failure, never zero. */
async function assertDealPages(
  /** @type {Caller} */ primary, /** @type {string} */ orgId,
  /** @type {{saleId: string}} */ cash, /** @type {{saleId: string, applicationId: string}} */ financed,
) {
  const application = await primary("query", "applications:get", { orgId, applicationId: financed.applicationId });
  expectEqual(application?.status, "CLOSED", "financed application status");
  expectEqual(application?.finalizedSaleId, financed.saleId, "financed application sale");
  const cashPage = await primary("query", "sales:dealCockpit", { orgId, saleId: cash.saleId });
  const cashProfit = cashPage?.money?.managementNetProfit;
  expectEqual(
    [cashProfit?.available, cashProfit?.amountMinor, cashProfit?.reason],
    [true, CASH.netProfitMinor, undefined],
    "cash deal page net profit [available, amountMinor, reason]",
  );
  const overview = await primary("query", "dealOverview:financedDealOverview", { orgId, applicationId: financed.applicationId });
  const financedProfit = overview?.financialSummary?.profit;
  expectEqual(
    [financedProfit?.available, financedProfit?.amountMinor, financedProfit?.reason],
    [true, FINANCED.netProfitMinor, undefined],
    "financed deal page net profit [available, amountMinor, reason]",
  );
  return { cashNetProfitMinor: cashProfit.amountMinor, financedNetProfitMinor: financedProfit.amountMinor };
}

/**
 * Creates both deals through public commands and reads them back.
 * @param {{primary: Caller, approver: Caller, orgId: string, now: () => number}} input
 */
export async function seedE2EDeals({ primary, approver, orgId, now }) {
  const startedAt = now();
  const settings = await primary("query", "orgSettings:get", { orgId });
  // The value is whatever the backend holds, so it is not printed.
  if (settings?.currency !== "JOD") throw new SeedError("organization currency is not JOD");
  await assertEmptyOrganization(primary, orgId);
  await openPeriodForNow(primary, orgId, startedAt);

  const cash = await seedCashDeal(primary, orgId, startedAt);
  const financed = await seedFinancedDeal(primary, approver, orgId, now());
  // Without a recorded commission the manual-mode sale has its net profit withheld (CommissionsPending).
  for (const [saleId, figures] of /** @type {const} */ ([[cash.saleId, CASH], [financed.saleId, FINANCED]])) {
    await primary("mutation", "sales:setCommissionAmount", {
      orgId, saleId, commissionAmount: figures.commissionMinor / 1000,
    });
  }

  const profits = await assertDealPages(primary, orgId, cash, financed);
  const chart = await primary("query", "chartOfAccounts:list", { orgId });
  /** @type {Map<string, string>} */
  const keyOf = new Map(chart.map((/** @type {any} */ account) => [account._id, account.systemKey]));
  await assertLedger(primary, orgId, keyOf, [
    { eventType: "VEHICLE_ACQUIRED", sourceId: cash.vehicleId,
      lines: [["VEHICLE_INVENTORY", CASH.costMinor, 0], ["CASH_ON_HAND", 0, CASH.costMinor]] },
    { eventType: "DEPOSIT_RECEIVED", sourceId: cash.depositId,
      lines: [["CASH_ON_HAND", CASH.priceMinor, 0], ["CUSTOMER_DEPOSITS_LIABILITY", 0, CASH.priceMinor]] },
    { eventType: "SALE_COMPLETED", sourceId: cash.saleId, lines: [
      ["ACCOUNTS_RECEIVABLE_CUSTOMERS", CASH.priceMinor, 0], ["SALES_REVENUE", 0, CASH.priceMinor],
      ["COST_OF_VEHICLES_SOLD", CASH.costMinor, 0], ["VEHICLE_INVENTORY", 0, CASH.costMinor],
    ] },
    { eventType: "DEPOSIT_APPLIED", sourceId: `${cash.depositId}:${cash.vehicleId}`, lines: [
      ["CUSTOMER_DEPOSITS_LIABILITY", CASH.priceMinor, 0], ["ACCOUNTS_RECEIVABLE_CUSTOMERS", 0, CASH.priceMinor],
    ] },
    { eventType: "VEHICLE_ACQUIRED", sourceId: financed.vehicleId,
      lines: [["VEHICLE_INVENTORY", FINANCED.costMinor, 0], ["CASH_ON_HAND", 0, FINANCED.costMinor]] },
    { eventType: "SALE_COMPLETED", sourceId: financed.saleId, lines: [
      ["ACCOUNTS_RECEIVABLE_FINANCE_COMPANIES", FINANCED.priceMinor, 0], ["SALES_REVENUE", 0, FINANCED.priceMinor],
      ["COST_OF_VEHICLES_SOLD", FINANCED.costMinor, 0], ["VEHICLE_INVENTORY", 0, FINANCED.costMinor],
    ] },
    ...[[cash, CASH], [financed, FINANCED]].map(([deal, figures]) => ({
      eventType: "COMMISSION_ACCRUED", sourceId: `commission_${deal.saleId}`,
      lines: /** @type {Array<[string, number, number]>} */ ([
        ["COMMISSION_EXPENSE", figures.commissionMinor, 0], ["COMMISSION_PAYABLE", 0, figures.commissionMinor],
      ]),
    })),
  ]);
  await assertTrialBalance(primary, orgId, keyOf, utcMonth(startedAt).end);
  await assertInvoices(primary, orgId, cash, financed);

  const started = utcMonth(startedAt);
  expectEqual(utcMonth(now()).start, started.start, "UTC accounting month at the end of the run");
  return {
    orgId,
    cash: { saleId: cash.saleId, path: `/${orgId}/sales/${cash.saleId}/deal` },
    financed: {
      applicationId: financed.applicationId, saleId: financed.saleId,
      // The sale's page: a finalized application's own page only redirects here.
      path: `/${orgId}/sales/${financed.saleId}/deal`,
    },
    confirmed: {
      currency: "JOD",
      cash: { salePriceMinor: CASH.priceMinor, netProfitMinor: profits.cashNetProfitMinor, customerOutstandingMinor: 0 },
      financed: {
        salePriceMinor: FINANCED.priceMinor, netProfitMinor: profits.financedNetProfitMinor,
        financeCompanyOutstandingMinor: FINANCED.priceMinor,
      },
    },
  };
}

/**
 * `convex run` prints the assertion's return value on stdout; this keeps the organization id from it.
 * @param {string | Uint8Array | null | undefined} stdout
 */
function assertedOrgId(stdout) {
  let orgId;
  try {
    orgId = JSON.parse(stripVTControlCharacters(String(stdout ?? ""))).orgId;
  } catch {
    orgId = undefined;
  }
  if (typeof orgId !== "string" || !orgId) throw new SeedError("The E2E bootstrap assertion returned no organization id.");
  return orgId;
}

/**
 * This repository's job logs are public, so a failure from Clerk, the Convex CLI or a product command
 * is replaced by its stage and a number. Nothing those systems said is kept, not even as a cause.
 * @param {string} stage
 * @param {{status?: number | string, exitCode?: number | null}} [number]
 */
function stageFailure(stage, { status, exitCode } = {}) {
  let shown = "";
  if (typeof exitCode === "number") shown = ` (exit code ${exitCode})`;
  else if (status) shown = ` (HTTP ${status})`;
  return new SeedError(`${stage} failed${shown}.`);
}

/**
 * @template T
 * @param {string} stage
 * @param {() => T | Promise<T>} step
 * @param {(error: unknown) => {status?: number | string, exitCode?: number | null}} [numberOf]
 * @returns {Promise<T>}
 */
async function redacted(stage, step, numberOf) {
  try {
    return await step();
  } catch (error) {
    throw stageFailure(stage, numberOf?.(error));
  }
}

/**
 * The status of a refusal is taken from the response itself. An error text can quote the server,
 * and digits in it are not the status.
 * @param {typeof fetch} fetchImpl
 */
function watchStatus(fetchImpl) {
  /** @type {number | undefined} */
  let status;
  return {
    fetch: /** @type {typeof fetch} */ (async (input, init) => {
      // An attempt that gets no response has no status, whatever the one before it got.
      status = undefined;
      const response = await fetchImpl(input, init);
      status = response.ok ? undefined : response.status;
      return response;
    }),
    refused: () => ({ status }),
  };
}

/**
 * The user lookup takes no fetch seam. The status is read only from its own refusal, which quotes
 * nothing the server said; another error (a reply that is not JSON) can quote the server.
 * @param {unknown} error
 */
const lookupStatus = (error) => ({
  status: /^Clerk rejected the user lookup for [^\n]* \(HTTP (\d{3})\)\./.exec(
    error instanceof Error ? error.message : "",
  )?.[1],
});

/** Everything a local run needs. Only the NAMES of the missing ones are ever printed. */
const REQUIRED_ENV = [
  "CONVEX_SELF_HOSTED_URL", "CONVEX_SELF_HOSTED_ADMIN_KEY", "NEXT_PUBLIC_CONVEX_URL",
  "CLERK_SECRET_KEY", "E2E_LOGIN_USER", "E2E_APPROVER_USER",
];

/** @param {Record<string, string | undefined>} env */
function checkedEnvironment(env) {
  try {
    return assertRehearsalEnv(env);
  } catch {
    // Its refusals can quote the target URL, so nothing it said is kept.
    const missing = REQUIRED_ENV.filter((name) => !env[name]?.trim());
    const names = missing.length > 0 ? `: missing ${missing.join(", ")}` : "";
    throw new SeedError(`The environment check failed${names}.`);
  }
}

/** @param {string[]} argv */
function outputPath(argv) {
  const at = argv.indexOf("--out");
  const file = at < 0 ? undefined : argv[at + 1];
  if (!file || file.startsWith("-")) throw new SeedError("Usage: e2eDealSeed.mjs --out <path>");
  return file;
}

/** Both people must belong to exactly the organization the assertion vouched for. */
async function assertSoleOrganization(/** @type {Caller[]} */ people, /** @type {string} */ orgId) {
  for (const person of people) {
    const orgs = await person("query", "organizations:listMine", {});
    // No values here: another organization's id has no place in a public log.
    if (!Array.isArray(orgs) || orgs.length !== 1 || orgs[0]?._id !== orgId) {
      throw new SeedError("organizations of an E2E seat: not exactly the asserted organization");
    }
  }
}

/**
 * Refuses anything but the runner-local backend in GitHub Actions, then seeds and writes the ids.
 * @param {Record<string, string | undefined>} [env]
 * @param {{
 *   argv?: string[], fetchImpl?: typeof fetch, sleepImpl?: (ms: number) => Promise<unknown>,
 *   resolveId?: typeof resolveIdentity, runFunction?: typeof runPreviewFunction,
 *   spawnCli?: (command: string, args: string[], options: object) => {status: number | null, error?: Error, stdout?: string | Uint8Array | null},
 *   mintToken?: typeof mintConvexToken, seed?: (input: Parameters<typeof seedE2EDeals>[0]) => Promise<unknown>,
 *   writeFile?: (file: string, text: string) => void, removeFile?: (file: string) => void,
 *   now?: () => number, log?: (line: string) => void,
 * }} [deps]
 */
export async function main(env = process.env, {
  argv = process.argv.slice(2), fetchImpl = fetch, sleepImpl, resolveId = resolveIdentity,
  runFunction = runPreviewFunction, spawnCli = spawnSync, mintToken = mintConvexToken, seed = seedE2EDeals,
  writeFile = writeFileSync, removeFile = (file) => rmSync(file, { force: true }), now = Date.now, log = console.log,
} = {}) {
  // Stops an accidental local run. The deployment assertion below is the real protection.
  if (env.GITHUB_ACTIONS !== "true") throw new SeedError("The E2E deal seed runs only inside GitHub Actions.");
  const file = outputPath(argv);
  // A failed run must leave no output, not even an earlier run's ids. Only a missing file is ignored.
  removeFile(file);
  const config = checkedEnvironment(env);
  if (config.mode !== "local") throw new SeedError("The E2E deal seed runs only against the runner-local backend.");

  const lookUp = (/** @type {string} */ seat, /** @type {string} */ email) =>
    redacted(`The identity lookup of the ${seat} seat`, () => resolveId(email, config.clerkSecret), lookupStatus);
  const primaryClerkUserId = await lookUp("primary", config.salesEmail);
  const approverClerkUserId = await lookUp("approver", config.approverEmail);

  // Marker, deployment class, recorded URL and both seats, BEFORE any token or write.
  /** @type {{status: number | null, stdout?: string | Uint8Array | null} | undefined} */
  let child;
  await redacted("The bootstrap assertion", () => runFunction({
    functionName: "e2eBootstrap:assertE2EBootstrap",
    args: { primaryClerkUserId, approverClerkUserId, expectedCloudUrl: config.convexUrl },
    local: config.local,
    env,
    // Both streams are captured and never printed: the backend's refusals name Clerk users.
    spawnCli: (command, commandArgs, options) => {
      const result = spawnCli(command, commandArgs, { ...options, stdio: ["ignore", "pipe", "pipe"] });
      child = result;
      return result;
    },
  }), () => ({ exitCode: child?.status }));
  const orgId = assertedOrgId(child?.stdout);

  /** The command each failure came from. The error itself stays intact for the rate-limit retries. */
  const commandOf = new Map();

  /** @param {string} userId @returns {Promise<Caller>} */
  const callerFor = async (userId) => {
    const clerk = watchStatus(fetchImpl);
    const { jwt } = await redacted(
      "The token mint", () => mintToken({ userId, secretKey: config.clerkSecret }, clerk.fetch), clerk.refused,
    );
    return async (kind, path, args) => {
      const convex = watchStatus(fetchImpl);
      try {
        return await mustCall({ convexUrl: config.convexUrl, token: jwt, kind, path, args }, convex.fetch, sleepImpl);
      } catch (error) {
        commandOf.set(error, { path, ...convex.refused() });
        throw error;
      }
    };
  };
  const primary = await callerFor(primaryClerkUserId);
  const approver = await callerFor(approverClerkUserId);

  let seeded;
  try {
    await assertSoleOrganization([primary, approver], orgId);
    seeded = await seed({ primary, approver, orgId, now });
  } catch (error) {
    const command = commandOf.get(error);
    if (command) throw stageFailure(`The product command ${command.path}`, command);
    throw error;
  }
  writeFile(file, `${JSON.stringify(seeded, null, 2)}\n`);
  log(`E2E deal seed written to ${file}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await main();
  } catch (error) {
    // Only the seed's own messages are known to be safe for a public log.
    console.error(`E2E deal seed failed: ${error instanceof SeedError ? error.message : "unexpected error"}`);
    process.exit(1);
  }
}
