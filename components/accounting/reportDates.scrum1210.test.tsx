/**
 * SCRUM-1210: an accounting report is not asked for with an emptied date or a start after the end. The screen says
 * why beside the date fields and shows no figures until the dates are right again. These reports have no length limit.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const stubs = vi.hoisted(() => ({
  locale: "en" as "en" | "ar",
  calls: [] as Array<{ name: string; args: unknown }>,
  results: new Map<string, unknown>(),
}));

vi.mock("@/components/providers/LanguageProvider", async () => {
  const { dictionaries } = await import("@/lib/i18n/dictionaries");
  return {
    useLanguage: () => ({
      // English runs read the keys; the Arabic cases read the real dictionary.
      t: (key: string) => (stubs.locale === "ar" ? (dictionaries.ar as Record<string, string>)[key] || key : key),
      isRtl: stubs.locale === "ar",
      locale: stubs.locale,
    }),
  };
});
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({
    isLoading: false,
    isOwner: false,
    hasPermission: () => true,
    hasAllPermissions: () => true,
  }),
}));
vi.mock("@/hooks/useCurrencyFormatter", () => ({
  useCurrencyFormatter: () => (n: number) => `${n} JOD`,
  useCurrencyFormatterInCurrency: () => (n: number) => `${n} JOD`,
}));
vi.mock("@/hooks/useCommandIdentity", () => ({ useCommandIdentity: () => ({ for: () => "key1", retire: () => {} }) }));
vi.mock("@/components/accounting/collections/CashDrawerPanel", () => ({ CashDrawerPanel: () => null }));
vi.mock("@/components/accounting/collections/PaymentLinksPanel", () => ({ PaymentLinksPanel: () => null }));
vi.mock("@/components/accounting/collections/InstallmentCalendar", () => ({ InstallmentCalendar: () => null }));
vi.mock("./reports/TrialBalanceReport", () => ({ TrialBalanceReport: () => <div>trial-balance-body</div> }));
vi.mock("./reports/IncomeStatementReport", () => ({ IncomeStatementReport: () => <div>income-statement-body</div> }));
vi.mock("./reports/BalanceSheetReport", () => ({ BalanceSheetReport: () => <div>balance-sheet-body</div> }));
vi.mock("./reports/VatReturnReport", () => ({ VatReturnReport: () => <div>vat-return-body</div> }));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const answer = (reference: never, args: unknown) => {
    const name = getFunctionName(reference);
    stubs.calls.push({ name, args });
    return args === "skip" ? undefined : stubs.results.get(name);
  };
  return {
    useQuery: answer,
    usePaginatedQuery: (reference: never, args: unknown) => ({
      results: (answer(reference, args) as unknown[] | undefined) ?? [],
      status: args === "skip" ? "LoadingFirstPage" : "Exhausted",
      loadMore: () => {},
    }),
    useMutation: () => vi.fn(),
  };
});

import { CollectionsTab } from "./CollectionsTab";
import { FinancialReportsTab } from "./FinancialReportsTab";
import { GeneralLedgerTab } from "./GeneralLedgerTab";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  stubs.locale = "en";
  stubs.calls.length = 0;
  stubs.results.clear();
});
afterEach(cleanup);

const dayStart = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
const dayEnd = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 23, 59, 59, 999);
const lastArgs = (name: string) => stubs.calls.filter((call) => call.name === name).at(-1)?.args;
const alertText = () => screen.queryByRole("alert")?.textContent ?? null;

function setDate(index: number, value: string) {
  const input = document.querySelectorAll<HTMLInputElement>('input[type="date"]')[index];
  fireEvent.change(input, { target: { value } });
}

function openTab(name: string) {
  const tab = screen.getByRole("tab", { name });
  fireEvent.mouseDown(tab, { button: 0, ctrlKey: false });
  fireEvent.focus(tab);
}

describe("Financial reports dates (SCRUM-1210)", () => {
  const RANGE_REPORTS = [
    ["IncomeStatement", "accountingReports:incomeStatement", "income-statement-body"],
    ["VatReturn", "vatReport:generateVatSummary", "vat-return-body"],
  ] as const;
  const AS_OF_REPORTS = [
    ["TrialBalance", "accountingReports:trialBalance", "trial-balance-body", "toDate"],
    ["BalanceSheet", "accountingReports:balanceSheet", "balance-sheet-body", "asOfDate"],
  ] as const;

  function open(tab: string) {
    render(<FinancialReportsTab />);
    openTab(tab);
    setDate(0, "2026-10-01");
    setDate(1, "2026-10-31");
  }

  const EMPTIED = RANGE_REPORTS.flatMap(([tab, query, body]) => [
    [tab, "start", 0, "2026-10-01", query, body] as const,
    [tab, "end", 1, "2026-10-31", query, body] as const,
  ]);

  test.each(EMPTIED)("%s: an emptied %s is explained and not asked, then comes back", (tab, _end, field, value, query, body) => {
    open(tab);
    setDate(field, "");
    expect(lastArgs(query)).toBe("skip");
    expect(alertText()).toBe("ReportRangeNotValid");
    expect(screen.queryByText(body)).toBeNull();
    setDate(field, value);
    expect(lastArgs(query)).toEqual({ orgId: "org1", fromDate: dayStart(2026, 10, 1), toDate: dayEnd(2026, 10, 31) });
    expect(alertText()).toBeNull();
    expect(screen.getByText(body)).toBeTruthy();
  });

  test.each(RANGE_REPORTS)("%s: a start after the end is explained and not asked", (tab, query, body) => {
    open(tab);
    setDate(0, "2026-11-01");
    expect(lastArgs(query)).toBe("skip");
    expect(alertText()).toBe("ReportRangeReversed");
    expect(screen.queryByText(body)).toBeNull();
  });

  test.each(RANGE_REPORTS)("%s: a range over 366 days is still asked", (tab, query) => {
    open(tab);
    setDate(0, "2024-01-01");
    expect(lastArgs(query)).toEqual({ orgId: "org1", fromDate: dayStart(2024, 1, 1), toDate: dayEnd(2026, 10, 31) });
    expect(alertText()).toBeNull();
  });

  test.each(AS_OF_REPORTS)("%s: only its own date matters", (tab, query, body, argument) => {
    open(tab);
    setDate(1, "");
    expect(lastArgs(query)).toBe("skip");
    expect(alertText()).toBe("ReportDateNotValid");
    expect(screen.queryByText(body)).toBeNull();
    setDate(1, "2026-10-31");
    setDate(0, "");
    expect(lastArgs(query)).toEqual({ orgId: "org1", [argument]: dayEnd(2026, 10, 31) });
    expect(alertText()).toBeNull();
    expect(screen.getByText(body)).toBeTruthy();
  });

  test("Arabic: the reason is read in Arabic", () => {
    stubs.locale = "ar";
    render(<FinancialReportsTab />);
    setDate(1, "");
    expect(alertText()).toBe("أدخل تاريخاً صحيحاً.");
  });
});

describe("Collections report dates (SCRUM-1210)", () => {
  const DAILY = "collections:dailyCollectionList";
  const CHEQUES = "collections:upcomingChequeReport";

  function open(tab = "Reports") {
    stubs.results.set(DAILY, { total: 500, totalsByMethod: {}, incomplete: true });
    stubs.results.set(CHEQUES, {
      total: 700,
      rows: [{ _id: "c1", customerName: "Layla Haddad", bank: "Arab Bank", chequeNumber: "004512", amount: 700 }],
      incomplete: true,
    });
    render(<CollectionsTab />);
    openTab(tab);
    setDate(0, "2026-10-05");
    setDate(1, "2026-10-01");
    setDate(2, "2026-10-31");
  }

  /** What a person reads in one report panel; other cards on the page carry their own figures. */
  const panel = (title: string) => screen.getByText(title).parentElement!.textContent;

  test("daily list: an emptied day shows the reason and no total, note or empty text, then comes back", () => {
    open();
    setDate(0, "");
    expect(lastArgs(DAILY)).toBe("skip");
    expect(panel("DailyCollectionList")).toBe("DailyCollectionListReportDateNotValid");
    expect(panel("UpcomingChequeReport")).toContain("700 JOD");
    setDate(0, "2026-10-05");
    expect(lastArgs(DAILY)).toEqual({ orgId: "org1", businessDate: dayStart(2026, 10, 5) });
    expect(panel("DailyCollectionList")).toContain("500 JOD");
    expect(panel("DailyCollectionList")).toContain("CollectionReportIncompleteNet");
    expect(screen.queryByText("ReportDateNotValid")).toBeNull();
  });

  test.each([
    ["an emptied start", 1, "", "2026-10-01", "ReportRangeNotValid"],
    ["an emptied end", 2, "", "2026-10-31", "ReportRangeNotValid"],
    ["a start after the end", 2, "2026-09-30", "2026-10-31", "ReportRangeReversed"],
  ])("cheque report: %s shows the reason and no total or rows, then comes back", (_label, field, broken, value, reason) => {
    open();
    setDate(field, broken);
    expect(lastArgs(CHEQUES)).toBe("skip");
    expect(screen.getAllByRole("alert").map((node) => node.textContent)).toContain(reason);
    expect(panel("UpcomingChequeReport")).toBe(`UpcomingChequeReport${reason}`);
    setDate(field, value);
    expect(lastArgs(CHEQUES)).toEqual({ orgId: "org1", startDate: dayStart(2026, 10, 1), endDate: dayStart(2026, 10, 31) });
    expect(screen.getByText(/Layla Haddad/)).toBeTruthy();
    expect(screen.queryByText(reason)).toBeNull();
  });

  test("cheque report: a range over 366 days is still asked", () => {
    open();
    setDate(2, "2028-01-01");
    expect(lastArgs(CHEQUES)).toEqual({ orgId: "org1", startDate: dayStart(2026, 10, 1), endDate: dayStart(2028, 1, 1) });
    expect(screen.queryByText("ReportRangeReversed")).toBeNull();
  });

  test("Arabic: the cheque range reason is read in Arabic", () => {
    stubs.locale = "ar";
    open("التقارير");
    setDate(2, "2026-09-30");
    expect(screen.getAllByRole("alert").map((node) => node.textContent)).toContain(
      "يجب ألا يكون تاريخ البداية بعد تاريخ النهاية.",
    );
  });
});

describe("Transaction register dates (SCRUM-1210)", () => {
  const LIST = "transactions:list";

  function open(filter = true) {
    stubs.results.set(LIST, [
      { _id: "t1", type: "IN", amount: 900, date: dayStart(2026, 10, 5), category: "OTHER", description: "Walk-in receipt" },
    ]);
    render(<GeneralLedgerTab />);
    fireEvent.click(screen.getByRole("button", { name: "TransactionRegister" }));
    setDate(0, "2026-10-01");
    setDate(1, "2026-10-31");
    if (filter) fireEvent.click(screen.getByRole("button", { name: "ApplyFilter" }));
  }

  test.each([
    ["an emptied start", 0, "", "2026-10-01", "ReportRangeNotValid"],
    ["an emptied end", 1, "", "2026-10-31", "ReportRangeNotValid"],
    ["a start after the end", 0, "2026-11-01", "2026-10-01", "ReportRangeReversed"],
  ])("%s shows the reason and no rows, totals or empty text, then comes back", (_label, field, broken, value, reason) => {
    open();
    setDate(field, broken);
    expect(lastArgs(LIST)).toBe("skip");
    expect(alertText()).toBe(reason);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText(/TxNet/)).toBeNull();
    expect(screen.queryByText("NoTransactionsFound")).toBeNull();
    expect(screen.queryByText("Loading")).toBeNull();
    setDate(field, value);
    expect(lastArgs(LIST)).toEqual({ orgId: "org1", startDate: dayStart(2026, 10, 1), endDate: dayEnd(2026, 10, 31) });
    expect(screen.getByText("Walk-in receipt")).toBeTruthy();
    expect(alertText()).toBeNull();
  });

  test("a range over 366 days is still asked", () => {
    open();
    setDate(0, "2020-01-01");
    expect(lastArgs(LIST)).toEqual({ orgId: "org1", startDate: dayStart(2020, 1, 1), endDate: dayEnd(2026, 10, 31) });
    expect(alertText()).toBeNull();
  });

  test("with no date filter, emptied fields do not matter, and clearing the filter brings the rows back", () => {
    open(false);
    setDate(0, "");
    expect(lastArgs(LIST)).toEqual({ orgId: "org1", startDate: undefined, endDate: undefined });
    expect(alertText()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ApplyFilter" }));
    expect(lastArgs(LIST)).toBe("skip");
    fireEvent.click(screen.getByRole("button", { name: "ClearFilter" }));
    expect(lastArgs(LIST)).toEqual({ orgId: "org1", startDate: undefined, endDate: undefined });
    expect(screen.getByText("Walk-in receipt")).toBeTruthy();
  });

  test("Arabic: the reason is read in Arabic", () => {
    stubs.locale = "ar";
    render(<GeneralLedgerTab />);
    fireEvent.click(screen.getByRole("button", { name: "سجل الحركات" }));
    setDate(0, "");
    fireEvent.click(screen.getByRole("button", { name: "تطبيق الفلتر" }));
    expect(alertText()).toBe("أدخل تاريخ بداية وتاريخ نهاية صحيحين.");
  });
});
