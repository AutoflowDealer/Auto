/** Synthetic answers for the accounting front page: one for each read, whole and with work waiting. Test-only. */
export const NOW = Date.UTC(2026, 11, 24, 9);
const DAY = 86_400_000;

export const bank = (over: Record<string, unknown> = {}) => ({
  bankAccountId: "bank-a",
  name: "First Example Bank",
  currency: "JOD",
  asOf: NOW,
  status: "OK",
  balanceMinor: 6_100_500,
  unmatchedMinor: 0,
  unattributedLineCount: 0,
  isDeleted: false,
  ...over,
});

const period = { _id: "period-a", fiscalYear: 2027, periodNumber: 3, startDate: NOW - 23 * DAY, endDate: NOW + 7 * DAY, status: "OPEN" };

export const pendingEntry = (id: number) => ({
  _id: `pending-${id}`,
  kind: "POST",
  status: "PENDING",
  eventType: "SALE_COMPLETED",
  sourceType: "SALE",
  sourceId: `sale-${id}`,
  accountingDate: NOW,
  attempts: 1,
  createdAt: NOW,
});

export const owing = (over: Record<string, unknown> = {}) => ({
  amount: 25_800,
  late: 0,
  count: 9,
  collections: 25_800,
  invoices: 0,
  complete: true,
  customers: 6,
  top: [],
  ...over,
});

export const setup = (over: Record<string, unknown> = {}) => ({
  chartInitialized: true,
  systemAccountsValid: true,
  missingSystemAccountKeys: [],
  currentOpenPeriod: period,
  recentPeriods: [period],
  pendingEvents: [],
  hasMorePendingEvents: false,
  ...over,
});

export const collected = (over: Record<string, unknown> = {}) => ({
  totalOutstanding: 25_800,
  overdueOutstanding: 0,
  dueToday: 0,
  collectedToday: 0,
  upcomingChequeTotal: 0,
  upcomingChequeCount: 0,
  incomplete: { receivables: false, collectedToday: false, upcomingCheques: false },
  paymentDateUncertain: { collectedToday: false },
  retainedCreditPayoutAvailable: false,
  ...over,
});

export type Answers = Record<string, unknown>;

/** Every read whole, and nothing waiting. */
export const quietDay = (): Answers => ({
  "customerFacts:totals": { currency: "JOD", customers: 40, owing: owing() },
  "claims:financeCompanyReceivableTotals": {
    count: 2,
    byCurrency: { JOD: { scale: 3, count: 2, originalMinor: 11_100_000, outstandingMinor: 11_100_000 } },
    byStatus: { OPEN: 2 },
  },
  "bankAccounts:listBookBalances": [bank(), bank({ bankAccountId: "bank-b", name: "Second Example Bank", balanceMinor: 3_004_024 })],
  "approvalFeed:waitingCount": { count: 0, more: false, unread: false },
  "collections:summary": collected(),
  "accountingSetup:status": setup(),
  "accountingSetup:listFailedEvents": { page: [], isDone: true, continueCursor: "" },
});

/** The same day with something in every kind of row. */
export const busyDay = (): Answers => ({
  ...quietDay(),
  "customerFacts:totals": { currency: "JOD", customers: 40, owing: owing({ late: 1_850 }) },
  "approvalFeed:waitingCount": { count: 3, more: false, unread: false },
  "collections:summary": collected({ upcomingChequeCount: 4, upcomingChequeTotal: 2_600 }),
  "accountingSetup:status": setup({ pendingEvents: Array.from({ length: 10 }, (_, id) => pendingEntry(id)), hasMorePendingEvents: true }),
  "accountingSetup:listFailedEvents": { page: [{ ...pendingEntry(99), status: "FAILED", retryable: true }], isDone: true, continueCursor: "" },
});

/** No accounts, no months, no banks and no debts. */
export const firstDay = (): Answers => ({
  ...quietDay(),
  "customerFacts:totals": { currency: "JOD", customers: 0, owing: owing({ amount: 0, count: 0, collections: 0, customers: 0 }) },
  "claims:financeCompanyReceivableTotals": { count: 0, byCurrency: {}, byStatus: {} },
  "bankAccounts:listBookBalances": [],
  "collections:summary": collected({ totalOutstanding: 0 }),
  "accountingSetup:status": setup({
    chartInitialized: false,
    systemAccountsValid: false,
    missingSystemAccountKeys: ["CASH_ON_HAND"],
    currentOpenPeriod: null,
    recentPeriods: [],
  }),
});
