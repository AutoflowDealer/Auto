import { cleanup, render, screen } from "@testing-library/react";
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

afterEach(() => { cleanup(); hooks.locale = "en"; });

const dealer = "dealer" as Id<"organizations">;
const MINUTE = 60_000;
const NOW = Date.UTC(2026, 11, 22, 9);
const MIDNIGHT = Date.UTC(2026, 11, 23);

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
  const liquidity = { cash: [], banks: [{ id: banks[0].id, balanceMinor: 0 }] };
  const requestedGroups = new Map<string, Id<"bankAccounts">[]>();
  hooks.query.mockImplementation((ref: FunctionReference<"query">, args: { bankIds: Id<"bankAccounts">[] } | "skip") => {
    if (getFunctionName(ref) === "dashboardLiquidity:liquidity") return liquidity;
    if (getFunctionName(ref) !== "dashboardLiquidity:bankBalancesForPage" || args === "skip") {
      throw new Error("Unexpected Dashboard query");
    }
    requestedGroups.set(args.bankIds.join(), args.bankIds);
    return answers.get(args.bankIds.join());
  });

  render(<DashboardLiquidity orgId={dealer} now={NOW} canViewTransfers />);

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
  render(<DashboardLiquidity orgId={dealer} now={NOW} canViewTransfers />);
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
    const { container } = render(<DashboardLiquidity orgId={dealer} now={NOW} canViewTransfers />);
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
  render(<DashboardLiquidity orgId={dealer} now={NOW} canViewTransfers />);
  const combined = screen.getByRole("heading", { name: "ShowCash" }).closest("section");
  expect(combined?.textContent).toContain("FigureUnavailable · د.أ");
});

test("moving money, only seeing the transfers and no finance access each get their own action", () => {
  hooks.permissions.mockReturnValue({ canManageFinance: false });
  hooks.paginated.mockReturnValue({ results: [], status: "Exhausted" });
  hooks.query.mockReturnValue({ cash: [], banks: null, bankTotals: null, cashAndBankTotals: null });
  const view = render(<DashboardLiquidity orgId={dealer} now={NOW} canViewTransfers />);
  expect(screen.getByRole("link", { name: "ShowViewTransfers" }).getAttribute("href")).toBe("/dealer/accounting?section=cash#bank-transfers");
  expect(screen.queryByRole("button")).toBeNull();
  hooks.permissions.mockReturnValue({ canManageFinance: true });
  view.rerender(<DashboardLiquidity orgId={dealer} now={NOW} canViewTransfers />);
  expect(screen.getByRole("button", { name: "ShowTransfer" })).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
  view.rerender(<DashboardLiquidity orgId={dealer} now={NOW} canViewTransfers={false} />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});

test("the card asks once more on each new UTC day, and shows its last figures until that answer comes", () => {
  hooks.permissions.mockReturnValue({ canManageFinance: false });
  hooks.paginated.mockReturnValue({
    results: [{ id: "bank-1", name: "Bank 1", currency: "JOD", active: true }], status: "Exhausted",
  });
  const cashOf = (balanceMinor: number) =>
    ({ cash: [{ currency: "JOD", balanceMinor }], banks: [], bankTotals: null, cashAndBankTotals: null });
  // As in Convex, a request with other arguments has no answer yet.
  const answers = new Map<unknown, Record<string, unknown>>();
  const asked = new Map<string, Set<unknown>>();
  hooks.query.mockImplementation((ref: FunctionReference<"query">, { asOf }: { asOf?: number }) => {
    const name = getFunctionName(ref);
    asked.set(name, (asked.get(name) ?? new Set()).add(asOf));
    return answers.get(asOf)?.[name];
  });
  const answer = (asOf: number, cashMinor: number, bankMinor: number) => answers.set(asOf, {
    "dashboardLiquidity:liquidity": cashOf(cashMinor),
    "dashboardLiquidity:bankBalancesForPage": [{ id: "bank-1", balanceMinor: bankMinor }],
  });
  const at = (now: number) => <DashboardLiquidity orgId={dealer} now={now} canViewTransfers />;
  // Far enough after the present that the server answers as of its own clock, even for a slow browser clock.
  const asOf = Date.UTC(2026, 11, 25), nextAsOf = Date.UTC(2026, 11, 26);
  answer(asOf, 1000, 5000);
  const view = render(at(NOW));
  const card = screen.getByRole("region");
  for (const now of [NOW + MINUTE, MIDNIGHT - 1, MIDNIGHT, MIDNIGHT + 60 * MINUTE - 1]) view.rerender(at(now));
  expect(Object.fromEntries(asked)).toEqual({
    "dashboardLiquidity:liquidity": new Set([asOf]),
    "dashboardLiquidity:bankBalancesForPage": new Set([asOf]),
  });

  view.rerender(at(MIDNIGHT + 60 * MINUTE));
  expect(Object.fromEntries(asked)).toEqual({
    "dashboardLiquidity:liquidity": new Set([asOf, nextAsOf]),
    "dashboardLiquidity:bankBalancesForPage": new Set([asOf, nextAsOf]),
  });
  expect(screen.getByRole("region")).toBe(card);
  expect(view.container.querySelector(".animate-pulse")).toBeNull();
  expect(card.textContent).toContain("1.000");
  expect(screen.getByText("Bank 1").closest("li")?.textContent).toContain("5.000");

  answer(nextAsOf, 1500, 6000);
  view.rerender(at(MIDNIGHT + 61 * MINUTE));
  expect(screen.getByRole("region")).toBe(card);
  expect(card.textContent).toContain("1.500");
  expect(screen.getByText("Bank 1").closest("li")?.textContent).toContain("6.000");
});

test("an answer that access is refused empties the card, also while the next day is asked for", () => {
  hooks.permissions.mockReturnValue({ canManageFinance: false });
  hooks.paginated.mockReturnValue({ results: [], status: "Exhausted" });
  hooks.query.mockReturnValue({ cash: [], banks: [], bankTotals: null, cashAndBankTotals: null });
  const view = render(<DashboardLiquidity orgId={dealer} now={NOW} canViewTransfers />);
  expect(screen.getByRole("region")).toBeTruthy();
  hooks.query.mockReturnValue(null);
  view.rerender(<DashboardLiquidity orgId={dealer} now={NOW + MINUTE} canViewTransfers />);
  expect(view.container.innerHTML).toBe("");
  hooks.query.mockReturnValue(undefined);
  view.rerender(<DashboardLiquidity orgId={dealer} now={MIDNIGHT + 61 * MINUTE} canViewTransfers />);
  expect(view.container.innerHTML).toBe("");
});

test("figures answered for one group of banks never stand in for another group", () => {
  hooks.permissions.mockReturnValue({ canManageFinance: false });
  hooks.paginated.mockReturnValue({
    results: ["bank-1", "bank-2"].map(id => ({ id, name: id, currency: "JOD", active: true })), status: "Exhausted",
  });
  const show = (verified: object[], group: object[] | undefined) => {
    const liquidity = { cash: [], banks: verified, bankTotals: null, cashAndBankTotals: null };
    hooks.query.mockImplementation((ref: FunctionReference<"query">) =>
      getFunctionName(ref) === "dashboardLiquidity:liquidity" ? liquidity : group);
    return <DashboardLiquidity orgId={dealer} now={NOW} canViewTransfers />;
  };
  const row = (name: string) => screen.getByText(name).closest("li");
  const verified = [{ id: "bank-2", balanceMinor: 2000 }];
  const view = render(show(verified, [{ id: "bank-1", balanceMinor: 1000 }]));
  expect(row("bank-1")?.textContent).toContain("1.000");
  // The server withholds its figures, so both banks are asked about: nothing old may look current.
  view.rerender(show([], undefined));
  expect([row("bank-1")?.textContent, row("bank-2")?.textContent]).toEqual(["bank-1", "bank-2"]);
  expect(view.container.querySelectorAll("li .animate-pulse")).toHaveLength(2);
  // Nor when the first group is asked about again.
  view.rerender(show(verified, undefined));
  expect(row("bank-1")?.textContent).toBe("bank-1");
  view.rerender(show(verified, [{ id: "bank-1", balanceMinor: 2500 }]));
  expect(row("bank-1")?.textContent).toContain("2.500");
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
  const { container } = render(<DashboardLiquidity orgId={dealer} now={NOW} canViewTransfers />);
  expect(container.querySelector("[data-split-bar]") !== null).toBe(drawn);
});
