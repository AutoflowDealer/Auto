/** A payment's day is shown as it was recorded: a calendar day as that day, an instant on the reader's own clock. */
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { CollectionsTab } from "./CollectionsTab";

const stubs = vi.hoisted(() => ({ paginated: new Map<string, unknown[]>() }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: true, locale: "ar" }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/use-permissions", () => ({ usePermissions: () => ({ hasPermission: () => true }) }));
vi.mock("@/hooks/useCurrencyFormatter", () => ({ useCurrencyFormatter: () => (n: number) => `${n} JOD` }));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: () => undefined,
    usePaginatedQuery: (reference: never) => ({
      results: stubs.paginated.get(getFunctionName(reference)) ?? [], status: "Exhausted", loadMore: () => {},
    }),
    useMutation: () => vi.fn(),
  };
});

afterEach(cleanup);

test("Arabic payments retain calendar days and display event instants locally", async () => {
  const date = Date.UTC(2026, 9, 12);
  const payment = { paymentDate: date, createdAt: date, direction: "IN", method: "CASH", status: "POSTED", amount: 50 };
  stubs.paginated.set("collections:listPayments", [
    { ...payment, _id: "p1", customerName: "Calendar payment", paymentDateKind: "calendarKey" },
    { ...payment, _id: "p2", customerName: "Event payment", paymentDateKind: "instant" },
  ]);
  render(<CollectionsTab tab="payments" />);
  const calendar = await screen.findByRole("row", { name: /Calendar payment/ });
  const event = screen.getByRole("row", { name: /Event payment/ });
  expect(within(calendar).getByText("12 أكتوبر 2026")).toBeTruthy();
  expect(within(event).getByText(`${new Date(date).getDate()} أكتوبر 2026`)).toBeTruthy();
});
