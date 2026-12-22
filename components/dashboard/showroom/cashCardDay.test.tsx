import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { ShowroomDashboard } from "./ShowroomDashboard";

/** What the cash card asked for, in order, and the figures of each request that was answered. */
const cash = vi.hoisted(() => ({ asked: [] as string[], answered: new Map<string, object>() }));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: never, args: { orgId: string; asOf?: number }) => {
      if (getFunctionName(ref) !== "dashboardLiquidity:liquidity") return undefined;
      const request = `${args.orgId} ${args.asOf && new Date(args.asOf).toISOString()}`;
      if (cash.asked.at(-1) !== request) cash.asked.push(request);
      return cash.answered.get(request);
    },
    useQueries: () => ({}),
    usePaginatedQuery: () => ({ results: [], status: "Exhausted", loadMore: vi.fn() }),
  };
});
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: "en", t: (key: string) => key }),
}));
vi.mock("@/hooks/useOrgSettings", () => ({ useOrgSettings: () => null }));
vi.mock("@/hooks/use-permissions", () => ({ usePermissions: () => ({ canManageFinance: false }) }));

const owner = { roleName: "OWNER", isSystemOwnerRole: true, permissions: [] };
const page = (orgId: string) =>
  <ShowroomDashboard orgId={orgId as Id<"organizations">} member={owner as never} />;
const hours = (count: number) => act(() => { vi.advanceTimersByTime(count * 3_600_000); });

beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 9) }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

test("the page's clock takes the cash card to the next UTC day, and no figure crosses to another dealership", () => {
  cash.answered.set("org 2026-12-25T00:00:00.000Z", {
    cash: [{ currency: "JOD", balanceMinor: 7_654_321 }], banks: [], bankTotals: null, cashAndBankTotals: null,
  });
  const view = render(page("org"));
  hours(15);
  expect(cash.asked).toEqual(["org 2026-12-25T00:00:00.000Z"]);
  hours(2);
  expect(cash.asked).toEqual(["org 2026-12-25T00:00:00.000Z", "org 2026-12-26T00:00:00.000Z"]);
  expect(screen.getByText("7,654.321")).toBeTruthy();
  view.rerender(page("other"));
  expect(cash.asked.at(-1)).toBe("other 2026-12-26T00:00:00.000Z");
  expect(screen.queryByText("7,654.321")).toBeNull();
});
