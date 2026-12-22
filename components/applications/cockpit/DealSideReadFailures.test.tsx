/**
 * SCRUM-1199: the deal page's own side reads fail inside their own card, not across the page.
 */
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const failing = vi.hoisted(() => ({ name: "" }));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: never) => {
      if (getFunctionName(ref) === failing.name) throw new Error("Server Error: token expired");
      return undefined;
    },
    useMutation: () => vi.fn(),
    usePaginatedQuery: () => ({ results: [], status: "Exhausted", loadMore: vi.fn() }),
  };
});
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, locale: "en", isRtl: false }),
}));

import { DealQuoteDepositReceipts } from "./DealQuoteDepositReceipts";
import { FirstPaymentEvidenceCard } from "./FirstPaymentEvidenceCard";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const ids = { orgId: "org1" as never, applicationId: "app1" as never };

test("a failed deposit receipts read leaves the rest of the deal", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  failing.name = "paymentVouchers:listQuoteReceipts";
  render(<div><p>rest of the deal</p>
    <DealQuoteDepositReceipts orgId={ids.orgId} quoteId={"q1" as never} canRecord={false} hasPendingRequest={false}
      dialogQuoteId={undefined} onDialogQuoteIdChange={() => {}} />
  </div>);
  expect(screen.getByText("rest of the deal")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toBe("DealDepositReceiptsLoadFailed");
});

test.each([
  ["customerFinanceCompanyPayments:firstPayment", "DealFirstPaymentLoadFailed"],
  ["deliveredLenderCorrections:detail", "DealLenderCorrectionLoadFailed"],
  ["deliveredDealIdentityCorrections:detail", "DealIdentityCorrectionLoadFailed"],
])("a failed %s read leaves the rest of the deal", (name, message) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  failing.name = name;
  render(<div><p>rest of the deal</p>
    <FirstPaymentEvidenceCard {...ids} factor={1000} money={String} t={(key) => key} />
  </div>);
  expect(screen.getByText("rest of the deal")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toBe(message);
});
