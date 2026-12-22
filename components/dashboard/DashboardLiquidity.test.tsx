import { act, cleanup, render, screen } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { afterEach, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { DashboardLiquidity } from "./DashboardLiquidity";

const hooks = vi.hoisted(() => ({ query: vi.fn(), paginated: vi.fn(), permissions: vi.fn(), locale: "en" }));

vi.mock("convex/react", () => ({
  useQuery: hooks.query,
  usePaginatedQuery: hooks.paginated,
  // The transfer dialog's own hooks; DashboardTransfer.test.tsx exercises them.
  useQueries: () => ({}),
  useMutation: () => vi.fn(),
}));

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: hooks.locale, t: (key: string) => key }),
}));

vi.mock("@/hooks/use-permissions", () => ({ usePermissions: hooks.permissions }));

afterEach(() => { cleanup(); vi.useRealTimers(); hooks.locale = "en"; });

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
  const groups = [banks.slice(1, 12), banks.slice(12)].map(group => group.map(bank => bank.id));
  // As in Convex, the same request keeps its answer object from one render to the next.
  const answers = new Map(groups.map(ids => [ids.join(), ids.filter(id => id !== banks[14].id)
    .map(id => ({ id, balanceMinor: Number(id.slice(5)) * 1000 + 321 }))]));
  const requestedGroups = new Map<string, Id<"bankAccounts">[]>();
  hooks.query.mockImplementation((ref: FunctionReference<"query">, args: { bankIds: Id<"bankAccounts">[] } | "skip") => {
    if (getFunctionName(ref) === "dashboardLiquidity:liquidity") {
      return { cash: [], banks: [{ id: banks[0].id, balanceMinor: 0 }] };
    }
    if (getFunctionName(ref) !== "dashboardLiquidity:bankBalancesForPage" || args === "skip") {
      throw new Error("Unexpected Dashboard query");
    }
    requestedGroups.set(args.bankIds.join(), args.bankIds);
    return answers.get(args.bankIds.join());
  });

  render(<DashboardLiquidity orgId={dealer} canViewTransfers />);

  expect([...requestedGroups.values()]).toEqual(groups);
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

test("moving money, only seeing the transfers and no finance access each get their own action", () => {
  hooks.permissions.mockReturnValue({ canManageFinance: false });
  hooks.paginated.mockReturnValue({ results: [], status: "Exhausted" });
  hooks.query.mockReturnValue({ cash: [], banks: null, bankTotals: null, cashAndBankTotals: null });
  const view = render(<DashboardLiquidity orgId={dealer} canViewTransfers />);
  expect(screen.getByRole("link", { name: "ShowViewTransfers" }).getAttribute("href")).toBe("/dealer/accounting?section=cash#bank-transfers");
  expect(screen.queryByRole("button")).toBeNull();
  hooks.permissions.mockReturnValue({ canManageFinance: true });
  view.rerender(<DashboardLiquidity orgId={dealer} canViewTransfers />);
  expect(screen.getByRole("button", { name: "ShowTransfer" })).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
  view.rerender(<DashboardLiquidity orgId={dealer} canViewTransfers={false} />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});

test("time passing asks for nothing again, so the card never goes back to its loading shape", () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 9) });
  hooks.permissions.mockReturnValue({ canManageFinance: false });
  hooks.paginated.mockReturnValue({
    results: [{ id: "bank-1", name: "Bank 1", currency: "JOD", active: true }], status: "Exhausted",
  });
  const answers: Record<string, unknown> = {
    "dashboardLiquidity:liquidity": { cash: [], banks: [], bankTotals: null, cashAndBankTotals: null },
    "dashboardLiquidity:bankBalancesForPage": [{ id: "bank-1", balanceMinor: 5000 }],
  };
  // As in Convex, a request with other arguments has no answer yet.
  const answered = new Map<string, string>();
  hooks.query.mockImplementation((ref: FunctionReference<"query">, args: object) => {
    const name = getFunctionName(ref);
    const request = JSON.stringify(args);
    if (!answered.has(name)) answered.set(name, request);
    return answered.get(name) === request ? answers[name] : undefined;
  });
  const { container } = render(<DashboardLiquidity orgId={dealer} canViewTransfers />);
  act(() => { vi.advanceTimersByTime(10 * 60_000); });
  expect(screen.queryByRole("heading", { name: "ShowCash" })).not.toBeNull();
  expect(container.querySelector(".animate-pulse")).toBeNull();
  expect(Object.fromEntries(answered)).toEqual({
    "dashboardLiquidity:liquidity": '{"orgId":"dealer"}',
    "dashboardLiquidity:bankBalancesForPage": '{"orgId":"dealer","bankIds":["bank-1"]}',
  });
});

test("a bank keeps its own last figure while the group of banks asked about changes", () => {
  hooks.permissions.mockReturnValue({ canManageFinance: false });
  hooks.paginated.mockReturnValue({
    results: ["bank-1", "bank-2"].map(id => ({ id, name: id, currency: "JOD", active: true })), status: "Exhausted",
  });
  const show = (verified: object[], group: object[] | undefined) => {
    hooks.query.mockImplementation((ref: FunctionReference<"query">) =>
      getFunctionName(ref) === "dashboardLiquidity:liquidity"
        ? { cash: [], banks: verified, bankTotals: null, cashAndBankTotals: null }
        : group);
    return <DashboardLiquidity orgId={dealer} canViewTransfers />;
  };
  const row = (name: string) => screen.getByText(name).closest("li");
  const view = render(show([{ id: "bank-2", balanceMinor: 2000 }], [{ id: "bank-1", balanceMinor: 1000 }]));
  view.rerender(show([], undefined));
  expect(row("bank-1")?.textContent).toContain("1.000");
  // This group never answered for the second bank, so no figure is claimed for it.
  expect(row("bank-2")?.textContent).toBe("bank-2");
  view.rerender(show([], [{ id: "bank-2", balanceMinor: 2500 }]));
  expect(row("bank-1")?.textContent).toContain("FigureUnavailable");
  expect(row("bank-2")?.textContent).toContain("2.500");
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
