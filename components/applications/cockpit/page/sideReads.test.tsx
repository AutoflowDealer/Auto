/** SCRUM-1206: only the deal's own read may replace the page. Any other read that fails says so in its own place. */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, renderHook, screen, within } from "@testing-library/react";
import * as Sentry from "@sentry/nextjs";
import { getFunctionName } from "convex/server";
import { dictionaries } from "@/lib/i18n/dictionaries";
import type { Id } from "@/convex/_generated/dataModel";

type Asked = Readonly<{ query: Parameters<typeof getFunctionName>[0]; args: unknown }>;
const server = vi.hoisted(() => ({ answers: new Map<string, unknown>(), failed: new Set<string>() }));
const t = (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key;

vi.mock("convex/react", () => {
  /** A read the test gave no answer is one the server failed. */
  const answer = (query: Asked["query"]) => {
    const name = getFunctionName(query);
    if (server.answers.has(name)) return server.answers.get(name);
    server.failed.add(name);
    return new Error(`[CONVEX Q(${name})] Server Error`);
  };
  return {
    useQuery: (query: Asked["query"], args: unknown) => {
      if (args === "skip") return undefined;
      const value = answer(query);
      if (value instanceof Error) throw value; // as the real hook does
      return value;
    },
    useQueries: (queries: Record<string, Asked>) =>
      Object.fromEntries(Object.entries(queries).map(([key, { query }]) => [key, answer(query)])),
    usePaginatedQuery: () => ({ results: [], status: "Exhausted", loadMore: vi.fn() }),
    useMutation: () => vi.fn(),
    useAction: () => vi.fn(),
  };
});
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => ({ t, isRtl: false, locale: "en" }) }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({ hasPermission: () => true, isLoading: false, isOwner: false, membership: { userId: "user_1" } }),
}));
vi.mock("@/hooks/useCurrency", () => ({
  useCurrency: () => ({ code: "JOD", symbol: "JOD", displayLabel: "JOD", format: (n: number) => `${n} JOD`, formatCompact: String }),
}));

import { DealCockpit, DealCockpitView } from "../DealCockpit";
import { SupplierSettlementDialog } from "../SupplierSettlementDialog";
import { banksOf, useSideReadResult } from "../useSideReadResult";
import { basePageProps, costsOf, financedDeal, NOW, stagesAt } from "./__fixtures__/testDeals";

const ORG = "org_1" as Id<"organizations">;
const OWN_READ = "dealWorkspace:financedDealCockpit";
const cockpit = () => render(<DealCockpit orgId={ORG} applicationId={"app_1" as Id<"financeApplications">} canonicalizeUrl={false} />);

beforeEach(() => {
  server.answers.clear();
  server.failed.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(Sentry.captureException).mockClear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("every other read fails: the deal is still there, says what is missing, and offers no main button", () => {
  server.answers.set(OWN_READ, financedDeal({ status: "UNDER_REVIEW", stages: stagesAt("CREDIT_DECISION") }));
  cockpit();
  expect(screen.getByTestId("deal-next-step").textContent).toContain(t("DealPageButtonsOff"));
  expect(screen.queryByTestId("deal-next-step-action")).toBeNull();
  // Several reads really failed, the application among them.
  expect([...server.failed]).toEqual(expect.arrayContaining(["applications:get", "financingEconomics:getEconomics"]));
});

test("the deal's own read failing is the page's failure", () => {
  expect(cockpit).toThrow(OWN_READ);
});

test("names that failed leave the costs readable; a finance read that failed says so in its section", () => {
  render(
    <DealCockpitView
      {...basePageProps}
      deal={financedDeal()}
      handoverCosts={costsOf("PAID")}
      failedReads={{ costNames: true, finance: true }}
    />,
  );
  const costs = screen.getByTestId("deal-handover-costs");
  expect(within(costs).queryAllByRole("listitem", { hidden: true }).length).toBeGreaterThan(0);
  const said = screen.getAllByRole("alert", { hidden: true }).map((alert) => alert.textContent);
  expect(said).toEqual(expect.arrayContaining([t("DealPageButtonsOff"), t("DealPagePartFailed")]));
});

test("a bank list that failed is neither still loading nor an empty one, and nothing can be confirmed", () => {
  const error = new Error("Server Error");
  const { result, rerender } = renderHook(() => useSideReadResult<never>(error));
  expect(result.current).toEqual({ data: undefined, failed: true });
  rerender();
  expect(vi.mocked(Sentry.captureException).mock.calls).toEqual([[error]]);

  render(
    <SupplierSettlementDialog
      open submitting={false} supplierName="Supplier" outstandingMajor={100} outstandingLabel="100 JOD"
      bankOptions={banksOf(result.current)} t={t} onOpenChange={vi.fn()} onConfirm={vi.fn()}
    />,
  );
  expect(screen.getByRole("alert").textContent).toBe(t("DealPageBanksFailed"));
  expect(screen.queryByText(t("CashDrawerLoadingBanks"))).toBeNull();
});

test("a skipped read is not a failed one", () => {
  const { result } = renderHook(() => useSideReadResult<never>(undefined));
  expect(result.current).toEqual({ data: undefined, failed: false });
  expect(Sentry.captureException).not.toHaveBeenCalled();
});

test.each([
  ["DELIVERY_ACTIONS", true],
  ["HANDOVER", true],
  ["CREDIT_DECISION", false],
] as const)("at %s the server is asked for its decision: %s", (stage, asked) => {
  server.answers.set(OWN_READ, financedDeal({ stages: stagesAt(stage) }));
  cockpit();
  // Every read this test leaves unanswered is recorded, so the list is what the page asked for.
  expect(server.failed.has("dealPage:decision")).toBe(asked);
});
