/**
 * SCRUM-1255 bridge: the REAL new sale wizard, brought to each state by a
 * person's own clicks, as static markup for
 * `playwright/visual/sales-wizard.visual.spec.ts`. Invented data only.
 *
 * Gated on `SALES_WIZARD_PAGES_VISUAL_FIXTURE=1`; writes only into the run
 * directory named by `SALES_WIZARD_PAGES_VISUAL_FIXTURE_DIR`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { getDictionary, type TranslationKey } from "@/lib/i18n/dictionaries";
import {
  availability,
  CAR_CHOICE as CAR,
  CARS,
  FINANCE_CHOICE as FINANCED,
  saleServer,
  storedDraft as stored,
  verdict,
} from "@/test-utils/saleWizardServer";

const stubs = vi.hoisted(() => ({ locale: "en" as "en" | "ar" }));

vi.mock("convex/react", async () => (await import("@/test-utils/saleWizardServer")).convexReact);
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: TranslationKey) => getDictionary(stubs.locale)[key] ?? key,
    isRtl: stubs.locale === "ar",
    locale: stubs.locale,
  }),
}));
// Panels of the ready page with their own server reads: unchanged by this work, so not painted here.
vi.mock("@/components/deposits/QuoteDepositManager", () => ({ QuoteDepositManager: () => null }));
vi.mock("@/components/deposits/DepositRequests", () => ({ QuoteDepositRequests: () => null }));
vi.mock("@/components/sales/ConsignedSettlementSection", () => ({ ConsignedSettlementSection: () => null }));
vi.mock("@/components/sales/QuotePrintTemplate", () => ({ QuotePrintTemplate: () => null }));
vi.mock("@/components/sales/ReceiptVoucherPrintTemplate", () => ({ ReceiptVoucherPrintTemplate: () => null }));
vi.mock("@/components/suppliers/SupplierSelect", () => ({
  SupplierSelect: ({ ariaLabel }: { ariaLabel: string }) => (
    <button type="button" aria-label={ariaLabel} className="flex h-11 w-full items-center rounded-[12px] border px-3.5">
      Tariq Motors
    </button>
  ),
}));

import { SalesWizard } from "./SalesWizard";

const GENERATE = process.env.SALES_WIZARD_PAGES_VISUAL_FIXTURE === "1";
const OUT_DIR = process.env.SALES_WIZARD_PAGES_VISUAL_FIXTURE_DIR;

const words = (key: TranslationKey) => getDictionary(stubs.locale)[key];
const press = (key: TranslationKey) => {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${words(key)}`) }));
};
const search = (value: string) => {
  fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
};

type Props = Partial<ComponentProps<typeof SalesWizard>>;
const linked = (initialDraft: Props["initialDraft"]): Props => ({ initialDraft });
/** A link names the car; its asking price is taken in step 1. */
const LINK: Props["initialDraft"] = { vehicleId: "car_1" };
const TWO_CARS = { vehicleItems: [{ vehicleId: "car_1", unitPrice: 15_000 }, { vehicleId: "car_2", unitPrice: 21_500 }] };
const answer = (name: string, given: unknown) => { saleServer.answers[name] = () => given; };

type State = { props: Props; before?: () => void; then?: () => void | Promise<void> };
const STATES: Record<string, State> = {
  loading: { props: {}, before: () => answer("wizardDrafts:getMyDraft", undefined) },
  draft: { props: {}, before: () => answer("wizardDrafts:getMyDraft", stored(FINANCED)) },
  choose: { props: {} },
  "choose-source": { props: {}, then: () => search("CX-5") },
  source: { props: {}, then: () => press("WizSourceCar") },
  main: { props: linked(LINK) },
  missing: {
    props: linked(LINK),
    then: () => {
      fireEvent.change(document.querySelector('input[name="vehiclePrice"]')!, { target: { value: "" } });
      press("WizContinue");
    },
  },
  low: { props: linked(LINK), before: () => answer("approvals:profitApprovalStatus", verdict("REQUIRED")) },
  held: { props: linked(LINK), before: () => { saleServer.answers["vehicleAvailability:pickerAvailability"] = availability({ car_1: "HELD" }); } },
  several: { props: { resumeDraft: stored(TWO_CARS, { paymentType: "CASH", currentStep: 1 }) }, then: () => press("WizStepCar") },
  pay: { props: linked(LINK), then: () => press("WizContinue") },
  "pay-several": { props: { resumeDraft: stored(TWO_CARS, { paymentType: "CASH", currentStep: 1 }) } },
  finance: { props: { resumeDraft: stored(FINANCED) }, then: () => press("WizStepPayment") },
  "finance-manual": {
    props: { resumeDraft: stored(FINANCED) },
    then: () => {
      press("WizStepPayment");
      fireEvent.click(screen.getByText(words("WizManualTerms")));
      expect(screen.getByLabelText(words("ExecutionFees"))).toBeTruthy();
    },
  },
  "finance-low": {
    props: { resumeDraft: stored(FINANCED) },
    before: () => answer("approvals:profitApprovalStatus", verdict("REQUIRED")),
  },
  customer: { props: { resumeDraft: stored(FINANCED, { selectedCustomerId: null }) }, then: () => search("a") },
  "customer-new": { props: { resumeDraft: stored(FINANCED, { selectedCustomerId: null }) }, then: () => press("CreateNewCustomerBtn") },
  "customer-chosen": { props: { resumeDraft: stored(FINANCED) }, then: () => press("WizStepCustomer") },
  review: { props: { resumeDraft: stored(FINANCED) } },
  "review-cash": { props: { resumeDraft: stored(CAR, { paymentType: "CASH" }) } },
  ready: {
    props: { resumeDraft: stored(CAR, { paymentType: "CASH" }) },
    before: () => {
      answer("orgSettings:getLogoUrl", null);
      answer("paymentVouchers:listQuoteReceipts", { receipts: [] });
      answer("paymentVouchers:cashQuoteReceiptBalance", null);
      answer("financingEconomics:previewCreationQuotation", { available: false });
      answer("quotes:get", null);
      answer("users:getMe", null);
      saleServer.mutations["quotes:saveQuote"] = () => Promise.resolve("quote_1");
    },
    then: async () => { await act(async () => press("GenerateQuote")); },
  },
  "ready-receipts": {
    props: { resumeDraft: stored(CAR, { paymentType: "CASH" }) },
    before: () => {
      STATES.ready!.before?.();
      answer("users:getMe", { _id: "user_1" });
      answer("quotes:get", { _id: "quote_1", mode: "CASH", vehicleId: "car_1", vehiclePrice: 15000 });
      answer("paymentVouchers:listQuoteReceipts", { receipts: [
        { _id: "deposit_1", status: "HELD", currency: "JOD", amount: 1000 },
        { _id: "deposit_2", status: "VOIDED", currency: "JOD", amount: 500 },
      ] });
      answer("paymentVouchers:getByDeposit", { _id: "v2", voucherNumber: "R-0002", currency: "JOD", amount: 500 });
    },
    then: async () => {
      await act(async () => press("GenerateQuote"));
      expect(screen.getByText("R-0002")).toBeTruthy();
      expect(screen.getByRole<HTMLButtonElement>("button", { name: words("SubmitSale") }).disabled).toBe(false);
    },
  },
  "ready-finance": {
    props: { resumeDraft: stored(FINANCED) },
    before: () => {
      STATES.ready!.before?.();
      answer("financingEconomics:previewCreationQuotation", {
        available: true, currency: "JOD", submittedQuotationMinor: 12500000,
      });
    },
    then: async () => { await act(async () => press("GenerateQuote")); },
  },
};

beforeEach(() => {
  saleServer.reset();
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  // A long name, so the pictures show what a real one does.
  saleServer.answers["vehicles:listAll"] = ({ status }) =>
    status === "SOURCING" ? [] : status === "AVAILABLE" ? CARS : [...CARS, { ...CARS[0], _id: "car_9", make: "Mazda", model: "CX-5", trim: "Signature Premium", status: "SOLD" }];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe.skipIf(!GENERATE)("the new sale wizard, painted", () => {
  test.each((["en", "ar"] as const).flatMap((locale) => Object.keys(STATES).map((name) => [name, locale] as const)))(
    "writes %s in %s",
    async (name, locale) => {
      expect(OUT_DIR, "SALES_WIZARD_PAGES_VISUAL_FIXTURE_DIR must name this run's fresh directory").toBeTruthy();
      stubs.locale = locale;
      const { props, before, then } = STATES[name]!;
      before?.();
      const { container } = render(<SalesWizard paymentType={null} onClose={vi.fn()} {...props} />);
      await then?.();
      mkdirSync(resolve(OUT_DIR!), { recursive: true });
      writeFileSync(resolve(OUT_DIR!, `${name}-${locale}.html`), container.innerHTML);
    },
  );
});
