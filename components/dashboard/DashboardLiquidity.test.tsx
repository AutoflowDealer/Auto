import { cleanup, render, screen } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { afterEach, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { DashboardLiquidity } from "./DashboardLiquidity";

const hooks = vi.hoisted(() => ({ query: vi.fn(), paginated: vi.fn(), permissions: vi.fn(), locale: "en" }));

vi.mock("convex/react", () => ({
  useQuery: hooks.query,
  usePaginatedQuery: hooks.paginated,
}));

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: hooks.locale, t: (key: string) => key }),
}));

vi.mock("@/hooks/use-permissions", () => ({ usePermissions: hooks.permissions }));

afterEach(() => { cleanup(); hooks.locale = "en"; });

const dealer = "dealer" as Id<"organizations">;

test("the Dashboard resolves missing bank figures in bounded groups and preserves a verified zero", () => {
  hooks.permissions.mockReturnValue({ canManageFinance: false });
  const banks = Array.from({ length: 15 }, (_, index) => ({
    id: `bank-${index + 1}` as Id<"bankAccounts">,
    name: `Bank ${index + 1}`,
    currency: "JOD",
    active: true,
  }));
  hooks.paginated.mockReturnValue({ results: banks, status: "Exhausted" });
  const requestedGroups: Id<"bankAccounts">[][] = [];
  hooks.query.mockImplementation((ref: FunctionReference<"query">, args: { bankIds: Id<"bankAccounts">[] } | "skip") => {
    if (getFunctionName(ref) === "dashboardLiquidity:liquidity") {
      return { cash: [], banks: [{ id: banks[0].id, balanceMinor: 0 }] };
    }
    if (getFunctionName(ref) !== "dashboardLiquidity:bankBalancesForPage" || args === "skip") {
      throw new Error("Unexpected Dashboard query");
    }
    requestedGroups.push(args.bankIds);
    return args.bankIds.filter(id => id !== banks[14].id)
      .map(id => ({ id, balanceMinor: Number(id.slice(5)) * 1000 + 321 }));
  });

  render(<DashboardLiquidity orgId={dealer} canViewTransfers />);

  expect(requestedGroups).toEqual([
    banks.slice(1, 12).map(bank => bank.id),
    banks.slice(12).map(bank => bank.id),
  ]);
  expect(screen.getByText("Bank 1").closest("li")?.textContent).toMatch(/0\.000\u00a0JOD$/);
  expect(screen.getByText("Bank 14").closest("li")?.textContent).toContain("14.321");
  expect(screen.getByText("Bank 15").closest("li")?.textContent).toContain("FigureUnavailable");
});

test("displays server totals for separate currencies when the rendered bank page is incomplete", () => {
  hooks.permissions.mockReturnValue({ canManageFinance: true });
  hooks.paginated.mockReturnValue({ results: [], status: "LoadingFirstPage" });
  hooks.query.mockReturnValue({
    cash: [{ currency: "JOD", balanceMinor: -4_396_550 }],
    banks: [],
    bankTotals: [{ currency: "JOD", balanceMinor: 5_112_000 }, { currency: "USD", balanceMinor: 0 }],
    cashAndBankTotals: [{ currency: "JOD", balanceMinor: 715_450 }, { currency: "USD", balanceMinor: 0 }],
  });
  render(<DashboardLiquidity orgId={dealer} canViewTransfers />);
  expect(screen.getByRole("link", { name: "ShowTransfer" }).getAttribute("href")).toBe("/dealer/accounting?section=cash#bank-transfers");
  expect(screen.getByText("ShowBanks").closest("dl")?.textContent).toMatch(/5,112\.000\u00a0JOD/);
  expect(screen.getByText("ShowCashBox").closest("dl")?.textContent).toMatch(/4,396\.550\u00a0JOD/);
  const combined = screen.getByRole("heading", { name: "ShowCash" }).closest("section");
  expect(combined?.textContent).toMatch(/715\.450\s+JOD/);
  expect(combined?.textContent).toMatch(/0\.00\u00a0USD/);
});

test("no amount sits in a scrolling box, and a longer total is set in smaller type", () => {
  hooks.permissions.mockReturnValue({ canManageFinance: false });
  hooks.paginated.mockReturnValue({ results: [], status: "Exhausted" });
  const total = (balanceMinor: number) => {
    const rows = [{ currency: "JOD", balanceMinor }];
    hooks.query.mockReturnValue({ cash: rows, banks: [], bankTotals: rows, cashAndBankTotals: rows });
    const { container } = render(<DashboardLiquidity orgId={dealer} canViewTransfers />);
    // On Windows a scrolling box draws scroll bars as soon as Arabic letters are taller than its line.
    expect(container.querySelector("[class*='overflow-']")).toBeNull();
    const width = container.querySelector("ul")?.style.getPropertyValue("--total-width");
    cleanup();
    return width;
  };
  expect(total(9_230_924)).toBe("5.22");
  expect(total(Number.MAX_SAFE_INTEGER)).toBe("12.18");
});

test("uses the Arabic currency label when the bank amount is unavailable", () => {
  hooks.locale = "ar";
  hooks.permissions.mockReturnValue({ canManageFinance: false });
  hooks.paginated.mockReturnValue({ results: [], status: "Exhausted" });
  hooks.query.mockReturnValue({
    cash: [{ currency: "JOD", balanceMinor: 0 }],
    banks: [],
    bankTotals: [{ currency: "JOD", balanceMinor: null }],
    cashAndBankTotals: [{ currency: "JOD", balanceMinor: null }],
  });
  render(<DashboardLiquidity orgId={dealer} canViewTransfers />);
  const combined = screen.getByRole("heading", { name: "ShowCash" }).closest("section");
  expect(combined?.textContent).toContain("FigureUnavailable · د.أ");
});

test("someone who cannot move money is shown the transfers, and someone without finance access gets no link", () => {
  hooks.permissions.mockReturnValue({ canManageFinance: false });
  hooks.paginated.mockReturnValue({ results: [], status: "Exhausted" });
  hooks.query.mockReturnValue({ cash: [], banks: null, bankTotals: null, cashAndBankTotals: null });
  const view = render(<DashboardLiquidity orgId={dealer} canViewTransfers />);
  expect(screen.getByRole("link", { name: "ShowViewTransfers" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "ShowTransfer" })).toBeNull();
  view.rerender(<DashboardLiquidity orgId={dealer} canViewTransfers={false} />);
  expect(screen.queryByRole("link")).toBeNull();
});

test.each([
  ["both sides verified", 8_885_524, 345_400, true],
  ["an unavailable side", 8_885_524, null, false],
  ["an overdrawn side", -4_396_550, 5_112_000, false],
  ["nothing held", 0, 0, false],
])("the split bar is drawn only when it is true: %s", (_case, box, bank, drawn) => {
  hooks.permissions.mockReturnValue({ canManageFinance: false });
  hooks.paginated.mockReturnValue({ results: [], status: "Exhausted" });
  hooks.query.mockReturnValue({
    cash: [{ currency: "JOD", balanceMinor: box }],
    banks: [],
    bankTotals: [{ currency: "JOD", balanceMinor: bank }],
    cashAndBankTotals: [{ currency: "JOD", balanceMinor: bank === null ? null : box + bank }],
  });
  const { container } = render(<DashboardLiquidity orgId={dealer} canViewTransfers />);
  expect(container.querySelector("[data-split-bar]") !== null).toBe(drawn);
});
