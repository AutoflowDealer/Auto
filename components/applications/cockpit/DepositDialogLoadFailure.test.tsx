/**
 * SCRUM-1199 - the real deposit dialog on the deal page makes its own reads. One of them
 * failing may take down the deposit form only, from whichever button opened it, and the
 * form must be reachable again.
 */
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import type { Id } from "@/convex/_generated/dataModel";
import type { DealCockpitData, FinanceDecisionWiring } from "./DealCockpit";

const reads = vi.hoisted(() => ({ bankOptionsFail: true }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/hooks/useCurrency", () => ({
  useCurrency: () => ({ code: "JOD", symbol: "JOD", displayLabel: "JOD", format: String, formatCompact: String }),
}));
vi.mock("@/components/accounting/AccountingTabShared", () => ({ scaleForCurrency: () => 3 }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("convex/react", async (importOriginal) => ({
  ...await importOriginal<typeof import("convex/react")>(),
  useQuery: (reference: FunctionReference<"query">, args: unknown) => {
    if (args === "skip") return undefined;
    const name = getFunctionName(reference);
    if (name === "customerFinanceCompanyPayments:firstPayment") {
      return {
        proof: { status: "BLOCKED", requiredMinor: 550_000, heldMinor: 200_000, directMinor: 0 },
        agreement: "agreement-1", canConfirm: true, canVoid: true, closed: false, records: [],
      };
    }
    if (name === "deposits:listReceiptBankOptions") {
      if (reads.bankOptionsFail) throw new Error("Server Error: token expired");
      return { banks: [{ _id: "bank1", name: "Operating", currency: "JOD" }], truncated: false };
    }
    if (name === "memberships:getMyMembership") return { permissions: ["confirm:finance_disbursement"] };
    if (name === "orgSettings:get") return { currency: "JOD" };
    if (name === "paymentVouchers:listQuoteReceipts") return { receipts: [] };
    if (name.startsWith("delivered")) return null;
    return undefined;
  },
  useMutation: () => vi.fn(),
}));
// A native select: Radix's portal-driven Select is not what is under test.
vi.mock("@/components/payments/PaymentMethodSelect", () => ({
  PaymentMethodSelect: ({ value, onValueChange }: { value: string | undefined; onValueChange: (method: string) => void }) => (
    <select data-testid="method-select" value={value ?? ""} onChange={(event) => onValueChange(event.target.value)}>
      <option value="" />
      <option value="BANK_TRANSFER">BANK_TRANSFER</option>
    </select>
  ),
}));

import { DealCockpitView } from "./DealCockpit";

const orgId = "org_1" as Id<"organizations">;
const applicationId = "app_2048" as Id<"financeApplications">;
const quoteId = "quote_1" as Id<"quotes">;

function deal(): DealCockpitData {
  return {
    dealKind: "FINANCED", economicsStamp: "v2|7", denomination: { code: "JOD", scale: 3 }, economicsRecorded: true,
    dealRef: "app_2048", applicationId: "app_2048", saleId: null, canonicalSaleId: null, status: "APPROVED",
    createdAt: Date.UTC(2026, 6, 28), updatedAt: Date.UTC(2026, 7, 9),
    customer: { id: "c1", name: "Customer", phone: "0790112233" },
    vehicle: { id: "v1", label: "Vehicle", vin: "VIN", consigned: false, supplierName: "" },
    salespersonName: "Sales", financeCompanyName: "Lender",
    settlementAdviceRequiresReconciliation: false, settlementAdviceDiscrepancy: null,
    stages: [
      { key: "APPLICATION", state: "COMPLETE" },
      { key: "APPROVED_PURCHASE", state: "BLOCKED", blocker: "NoApprovedPurchaseAmount" },
      { key: "SETTLEMENT", state: "PENDING" },
    ],
    documents: [], timeline: [], money: null,
  } as unknown as DealCockpitData;
}

const noop = async () => {};
const financeDecision = {
  currency: "JOD", canRecordQuotation: true, canRecordApproval: true, canEstablishLtvPercent: true, isOwnDeal: false,
  calculation: { state: "UNAVAILABLE" }, appraisal: null, canRecordAppraisal: true,
  onRecordQuotation: noop, onRecordApproved: noop, onReopenApproved: noop, onRecordAppraisal: noop,
  firstPaymentEvidence: { orgId, applicationId },
  facts: {
    approvedPurchaseRecorded: false, submittedQuotationMinor: null, approvedPurchaseAmountMinor: null,
    financeCompanyFundedPortionMinor: null, unfinancedPortionMinor: null, dealerContributionMinor: null,
    appliedLtvPercent: null, closed: false, ltvMissing: false, handedOver: false, appraisalAmountMinor: null,
  },
} as unknown as FinanceDecisionWiring;

const entryPoints: Array<[string, () => void]> = [
  ["the record button", () => {
    fireEvent.click(screen.getByRole("button", { name: "RecordDeposit" }));
  }],
  ["Paid at the showroom", () => {
    fireEvent.click(screen.getByRole("button", { name: "CustFcPayConfirmAction" }));
    fireEvent.click(screen.getByRole("button", { name: "FirstPaymentPaidShowroom" }));
  }],
];

const chooseBankTransfer = () =>
  fireEvent.change(screen.getByTestId("method-select"), { target: { value: "BANK_TRANSFER" } });

afterEach(() => { cleanup(); reads.bankOptionsFail = true; vi.restoreAllMocks(); });

describe("a read of the deposit dialog fails", () => {
  test.each(entryPoints)("only the deposit form fails, and it can be opened again (%s)", (_entry, open) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <MoneySurfaceErrorBoundary fallback={<p>page-fallback</p>}>
        <DealCockpitView
          deal={deal()}
          financeDecision={financeDecision}
          onRecordSupplierReceipt={noop}
          quoteDepositReceipts={{ orgId, quoteId, receiptQuoteId: quoteId, canRecord: true, hasPendingRequest: false }}
        />
      </MoneySurfaceErrorBoundary>,
    );
    open();
    chooseBankTransfer();
    expect(screen.queryByText("page-fallback")).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe("DealDepositFormLoadFailed");
    expect(screen.getByText("DepositReceiptHistory")).toBeTruthy();

    // Still failing: closing and opening again reads again and says so again.
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
    expect(screen.queryByRole("dialog")).toBeNull();
    open();
    chooseBankTransfer();
    expect(screen.getByRole("alert").textContent).toBe("DealDepositFormLoadFailed");

    // The cause is gone: the next open gives a working form.
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    reads.bankOptionsFail = false;
    open();
    chooseBankTransfer();
    expect(screen.getByRole("combobox", { name: "DepositBankLabel" })).toBeTruthy();
    expect(screen.queryByText("DealDepositFormLoadFailed")).toBeNull();
  });
});
