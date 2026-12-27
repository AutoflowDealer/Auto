/**
 * The new sale wizard over a stand-in server, with its real steps (SCRUM-1255).
 * `readiness.test.ts` and `saleDraft.test.ts` hold the rules one by one; here the
 * person's way through the pages is what is checked. `SalesWizardOpening.test.tsx`
 * holds what it opens with.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ComponentProps } from "react";
import { Toaster, toast } from "@/components/ui/sonner";
import { getDictionary, type TranslationKey } from "@/lib/i18n/dictionaries";
import {
  CAR_CHOICE as CAR,
  FINANCE_CHOICE as FINANCED,
  saleServer,
  storedDraft as stored,
  verdict,
} from "@/test-utils/saleWizardServer";
import type { WizardData } from "./wizard/types";

const stubs = vi.hoisted(() => ({ cash: false, locale: "en" as "en" | "ar" }));

vi.mock("@/lib/cashPricePolicy", () => ({ cashPriceEnabled: () => stubs.cash }));
vi.mock("convex/react", async () => (await import("@/test-utils/saleWizardServer")).convexReact);
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: TranslationKey) => getDictionary(stubs.locale)[key] ?? key,
    isRtl: stubs.locale === "ar",
    locale: stubs.locale,
  }),
}));
vi.mock("@/components/suppliers/SupplierSelect", () => ({ SupplierSelect: () => null }));
vi.mock("@/components/sales/wizard/steps/Step4QuoteSuccess", () => ({
  Step4QuoteSuccess: (props: { quoteId: string; paymentType: string; selectedCustomer: { firstName: string } }) => (
    <p>
      ready {props.quoteId} {props.paymentType} {props.selectedCustomer.firstName}
    </p>
  ),
}));

import { SalesWizard } from "./SalesWizard";

const SAVE = "wizardDrafts:saveDraft";
const words = (key: TranslationKey) => getDictionary(stubs.locale)[key];
const saved = () => saleServer.to(SAVE);
const lastSaved = () => saved().at(-1) as { currentStep: number; paymentType: string; wizardData: WizardData; selectedCustomerId?: string };
const title = () => screen.getByRole("heading", { level: 1 }).textContent?.trim();
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const goOn = () => button(words("WizContinue"));
const field = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
const write = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

type Props = ComponentProps<typeof SalesWizard>;
const wizard = (props: Partial<Props> = {}) => <SalesWizard paymentType={null} onClose={vi.fn()} {...props} />;
const open = (props: Partial<Props> = {}) => render(wizard(props));

function chooseCustomer() {
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "a" } });
  press(/Nour Saleh/);
}
const employee = () => screen.getByRole("checkbox", { name: "Private sector employee" });
function chooseFinance() {
  write("downPayment", "3000");
  fireEvent.click(employee());
  press(/Amana Finance/);
}

beforeEach(() => {
  saleServer.reset();
  vi.stubGlobal("CSS", { escape: (value: string) => value });
});
afterEach(() => {
  toast.dismiss();
  cleanup();
  stubs.locale = "en";
  stubs.cash = false;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.dir = "ltr";
});

describe("the four steps", () => {
  test("a resumed two-car cash sale keeps the decision on each car and can withdraw one", async () => {
    stubs.cash = true;
    const vehicleItems = [{ vehicleId: "car_2", unitPrice: 20000 }, { vehicleId: "car_1", unitPrice: 15000 }];
    const cashLines = [{ vehicleId: "car_1", lineKey: "one" }, { vehicleId: "car_2", lineKey: "two" }];
    saleServer.mutations["approvals:cancelMyApproval"] = async () => undefined;
    saleServer.answers["approvals:profitApprovalStatus"] = ({ vehicleId, cashIntent }) => {
      if (!cashIntent) return verdict("NOT_REQUIRED");
      const line = cashLines.find(row => row.vehicleId === vehicleId);
      if (!line || (cashIntent as { lineKey: string }).lineKey !== line.lineKey) return { status: "REQUIRED" };
      return { status: line.lineKey === "one" ? "APPROVED" : "PENDING", requestId: line.lineKey };
    };
    open({ resumeDraft: stored({ ...CAR, vehicleId: "car_2", vehicleItems, cashLines }, { paymentType: "CASH" }) });
    press(/^Cash/);
    expect(goOn().disabled).toBe(true);
    expect(screen.getByText(words("WizardProfitApprovedTitle"))).toBeTruthy();
    await act(async () => press(words("QuoWithdraw")));
    expect(saleServer.to("approvals:cancelMyApproval")).toEqual([{ orgId: "org_1", requestId: "two" }]);
  });

  test.each(["en", "ar"] as const)("cash approval in %s stays with its buyer and is included on issue", async locale => {
    stubs.locale = locale;
    stubs.cash = true;
    let answer: { status: string; requestId?: string } = { status: "REQUIRED" };
    saleServer.answers["approvals:profitApprovalStatus"] = ({ cashIntent }) => cashIntent ? answer : verdict("NOT_REQUIRED");
    saleServer.mutations["quotes:saveQuote"] = async () => "quote_1";
    saleServer.mutations["approvals:requestProfitApproval"] = async () => "grant_1";
    const props = { resumeDraft: stored({ ...CAR, cashLines: [{ vehicleId: CAR.vehicleId, lineKey: "line_1" }] }, { paymentType: "CASH" }) };
    const view = open(props);
    expect(goOn().disabled).toBe(true);
    expect(screen.getByTestId("price-approval").textContent).toContain(words("WizardCashPriceReview"));
    await act(async () => press(words("WizardProfitApprovalRequestAction")));
    const [request] = saleServer.to("approvals:requestProfitApproval");
    expect(request).toMatchObject({ cashIntent: { customerId: props.resumeDraft.selectedCustomerId, lineKey: "line_1" } });
    expect(request).not.toHaveProperty("wizardSnapshot");
    answer = { status: "PENDING", requestId: "grant_1" };
    view.rerender(wizard(props));
    expect(goOn().disabled).toBe(true);
    expect(screen.getByText(words("WizardProfitApprovalPending"))).toBeTruthy();
    answer = { status: "APPROVED", requestId: "grant_1" };
    view.rerender(wizard(props));
    expect(goOn().disabled).toBe(false);
    fireEvent.click(goOn());
    await act(async () => press(words("GenerateQuote")));
    expect(saleServer.to("quotes:saveQuote")).toMatchObject([{ cashPriceRequests: ["grant_1"] }]);
  });

  test("a cash review can switch to finance and return to review without saving a quote", () => {
    open({ resumeDraft: stored(CAR, { paymentType: "CASH" }) });
    press(words("WizReviewPayment"));
    press(/^Through a finance company/);
    chooseFinance();
    fireEvent.click(goOn());
    fireEvent.click(goOn());
    expect(title()).toBe(words("WizTitleReview"));
    expect(screen.getByTestId("review-deal-terms")).toBeTruthy();
    expect(saleServer.to("quotes:saveQuote")).toEqual([]);
  });

  test("cash-only review offers no unavailable payment correction", () => {
    saleServer.answers["orgSettings:get"] = () => ({ currency: "JOD", enabledPaymentTypes: ["CASH"] });
    open({ resumeDraft: stored(CAR, { paymentType: "CASH" }) });
    expect(title()).toBe(words("WizTitleReview"));
    expect(screen.queryByRole("button", { name: words("WizReviewPayment") })).toBeNull();
  });

  test.each(["finance:listCompanies", "finance:listValuations"] as const)(
    "a refused %s read keeps the financed draft on its own step",
    (query) => {
      const answer = saleServer.answers[query];
      saleServer.answers[query] = () => { throw new Error("synthetic read refusal"); };
      const props = { resumeDraft: stored(FINANCED) };
      const view = open(props);
      expect(title()).toBe("Which finance company fits?");
      expect(screen.getByRole("alert").textContent).toBe("Financing options could not be loaded.");
      expect(screen.queryByRole("button", { name: "Generate Quote" })).toBeNull();
      saleServer.answers[query] = answer;
      view.rerender(wizard(props));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(field("downPayment").value).toBe(String(FINANCED.downPayment));
    },
  );

  test("a finance read refusal does not take down a cash quote", async () => {
    saleServer.answers["finance:listCompanies"] = () => { throw new Error("synthetic read refusal"); };
    saleServer.mutations["quotes:saveQuote"] = async () => "quote_1";
    open({ resumeDraft: stored(CAR, { paymentType: "CASH" }) });
    await act(async () => press("Generate Quote"));
    expect(screen.getByText("ready quote_1 CASH Nour")).toBeTruthy();
  });

  test("a saved quote remains ready when draft cleanup fails and can retry without a second quote", async () => {
    saleServer.mutations["quotes:saveQuote"] = async () => "quote_1";
    saleServer.mutations["wizardDrafts:clearDraft"] = async () => { throw new Error("synthetic refusal"); };
    open({ resumeDraft: stored(CAR, { paymentType: "CASH" }) });
    await act(async () => press("Generate Quote"));
    expect(screen.getByText("ready quote_1 CASH Nour")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("The quote was created, but its draft could not be cleared.");
    expect(button(words("QuoTitle")).disabled).toBe(true);
    saleServer.mutations["wizardDrafts:clearDraft"] = async () => "changed";
    await act(async () => press(words("WorkRetry")));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(words("WizNewerDraftKept"))).toBeTruthy();
    expect(button(words("QuoTitle")).disabled).toBe(false);
    expect(saleServer.to("quotes:saveQuote")).toHaveLength(1);
    expect(saleServer.to("wizardDrafts:clearDraft")).toEqual([
      { orgId: "org_1", expected: { id: "draft_1", savedAt: 1 } },
      { orgId: "org_1", expected: { id: "draft_1", savedAt: 1 } },
    ]);
  });

  test("Review keeps its navigation locked until quote generation answers", async () => {
    let complete: (id: string) => void = () => undefined;
    saleServer.mutations["quotes:saveQuote"] = () => new Promise((resolve) => { complete = resolve; });
    const onClose = vi.fn();
    open({ onClose, resumeDraft: stored(CAR, { paymentType: "CASH" }) });
    press("Generate Quote");
    fireEvent.click(button(/^Customer/));
    fireEvent.click(button(words("QuoTitle")));
    expect(title()).toBe("Review the quote before you send it");
    expect(onClose).not.toHaveBeenCalled();
    expect(button(/^Generating/).disabled).toBe(true);
    expect(saleServer.to("quotes:saveQuote")).toHaveLength(1);
    await act(async () => complete("quote_1"));
    expect(screen.getByText("ready quote_1 CASH Nour")).toBeTruthy();
  });

  test("a recovered Review cannot submit again while its first quote is pending", async () => {
    let complete: (id: string) => void = () => undefined;
    saleServer.mutations["quotes:saveQuote"] = () => new Promise((resolve) => { complete = resolve; });
    const props = { resumeDraft: stored(FINANCED) };
    const view = open(props);
    press("Generate Quote");
    const valuations = saleServer.answers["finance:listValuations"];
    saleServer.answers["finance:listValuations"] = () => { throw new Error("synthetic read refusal"); };
    view.rerender(wizard(props));
    expect(screen.getByRole("alert").textContent).toBe("Financing options could not be loaded.");
    saleServer.answers["finance:listValuations"] = valuations;
    view.rerender(wizard(props));
    fireEvent.click(button(/Generate Quote|Generating/));
    expect(saleServer.to("quotes:saveQuote")).toHaveLength(1);
    expect(button(/^Generating/).disabled).toBe(true);
    await act(async () => complete("quote_1"));
    expect(screen.getByText("ready quote_1 INSTALLMENT Nour")).toBeTruthy();
  });

  test("a cash sale: car, cash, customer, review, ready", async () => {
    saleServer.mutations["quotes:saveQuote"] = async () => "quote_1";
    open();
    expect(title()).toBe("Which car, and for how much?");
    press(/Changan Eado EV/);
    expect(field("vehiclePrice").value).toBe("15000");
    fireEvent.click(goOn());
    expect(title()).toBe("How will they pay?");
    press(/^Cash/);
    expect(title()).toBe("Who is it for?");
    chooseCustomer();
    fireEvent.click(goOn());
    expect(title()).toBe("Review the quote before you send it");
    await act(async () => press("Generate Quote"));
    expect(title()).toBe("The quote is ready");
    expect(screen.getByText("ready quote_1 CASH Nour")).toBeTruthy();
    expect(saleServer.to("wizardDrafts:clearDraft")).toEqual([]);
    const [quote] = saleServer.to("quotes:saveQuote");
    expect(quote).toMatchObject({ vehicleId: "car_1", vehiclePrice: 15_000, customerId: "customer_1" });
    for (const figure of ["financeCompanyId", "monthlyPayment", "termMonths", "totalProfit"]) {
      expect(quote?.[figure] ?? 0, figure).toBe(0);
    }
  });

  test("a financed sale compares the companies inside step 2, and any finished step can be reopened", () => {
    open();
    press(/Changan Eado EV/);
    fireEvent.click(goOn());
    press(/^Through a finance company/);
    expect(title()).toBe("Which finance company fits?");
    fireEvent.click(goOn());
    expect(screen.getByText(words("PleaseSelectFinanceCompany"))).toBeTruthy();
    chooseFinance();
    fireEvent.click(goOn());
    expect(title()).toBe("Who is it for?");
    press(/^Car and price/);
    expect(title()).toBe("Which car, and for how much?");
    expect(screen.queryByRole("button", { name: /^Customer/ })).toBeNull();
  });

  test("Back from the companies returns to the question with the answer kept", () => {
    open({ paymentType: "INSTALLMENT", resumeDraft: stored(FINANCED) });
    press(/^How they pay/);
    expect(title()).toBe("Which finance company fits?");
    press("Back");
    expect(title()).toBe("How will they pay?");
    expect(button(/^Through a finance company/).getAttribute("aria-pressed")).toBe("true");
  });

  test("a link that names finance skips the question", () => {
    open({ paymentType: "INSTALLMENT", initialDraft: CAR });
    expect(title()).toBe("Which finance company fits?");
  });

  test.each([
    ["CASH", "Who is it for?"],
    ["INSTALLMENT", "Which finance company fits?"],
  ])("only %s allowed: there is no question", (type, next) => {
    saleServer.answers["orgSettings:get"] = () => ({ currency: "JOD", enabledPaymentTypes: [type] });
    open();
    press(/Changan Eado EV/);
    fireEvent.click(goOn());
    expect(title()).toBe(next);
    press("Back");
    expect(title()).toBe("Which car, and for how much?");
  });

  test("several cars: one price each, a total, and no finance", async () => {
    vi.useFakeTimers();
    open();
    press(/Changan Eado EV/);
    press("Add another car");
    press(/Kia EV3/);
    write("vehiclePrice-1", "20000");
    expect(screen.getByTestId("cars-total").textContent).toMatch(/35,000/);
    await wait(1500);
    // Phones open step 2 of a stored finance draft with one car, so several cars stay cash at step 1 (D5).
    expect(lastSaved()).toMatchObject({ paymentType: "CASH", currentStep: 1 });
    expect(lastSaved().wizardData.vehicleItems).toHaveLength(2);
    fireEvent.click(goOn());
    expect(button(/^Through a finance company/).disabled).toBe(true);
    expect(screen.getByText(words("WizFinanceOneCar"))).toBeTruthy();
  });
});

describe("the money rules", () => {
  test("finance, then cash, then finance: no finance figure comes back or is saved", async () => {
    vi.useFakeTimers();
    open({ resumeDraft: stored(FINANCED, { selectedCustomerId: null }) });
    press(/^How they pay/);
    expect(field("downPayment").value).toBe("3000");
    press("Back");
    press(/^Cash/);
    await wait(1500);
    expect(lastSaved()).toMatchObject({ paymentType: "CASH", wizardData: { downPayment: 0 } });
    expect(lastSaved().wizardData.selectedCompanyId).toBeUndefined();
    expect(lastSaved().wizardData.customerStatuses ?? []).toEqual([]);
    press(/^How they pay/);
    press(/^Through a finance company/);
    expect(field("downPayment").value).toBe("");
    expect(employee().getAttribute("aria-checked")).toBe("false");
    fireEvent.click(goOn());
    expect(screen.getByText(words("PleaseSelectFinanceCompany"))).toBeTruthy();
  });

  test("an approval for the old price opens nothing at the new one", () => {
    const answers: Record<number, unknown> = { 15_000: verdict("APPROVED"), 14_000: verdict("REQUIRED") };
    saleServer.answers["approvals:profitApprovalStatus"] = ({ salePrice }) => answers[salePrice as number];
    const view = open({ resumeDraft: stored(FINANCED) });
    expect(title()).toBe("Review the quote before you send it");
    expect(button("Generate Quote").disabled).toBe(false);

    press(/^Car and price/);
    write("vehiclePrice", "14500");
    // The new price has no answer yet: checking, never "allowed".
    expect(goOn().disabled).toBe(true);
    expect(screen.getByText("Checking…")).toBeTruthy();

    write("vehiclePrice", "14000");
    expect(goOn().disabled).toBe(false); // Step 1 only warns.
    fireEvent.click(goOn());
    press(/Amana Finance/); // The changed price cleared the company.
    expect(goOn().disabled).toBe(true);
    expect(screen.getByTestId("price-approval")).toBeTruthy();

    answers[14_000] = verdict("APPROVED");
    view.rerender(wizard({ resumeDraft: stored(FINANCED) }));
    expect(goOn().disabled).toBe(false);
  });

  test("a changed price clears the chosen company, and says so", () => {
    open({ resumeDraft: stored(FINANCED) });
    press(/^Car and price/);
    write("vehiclePrice", "14000");
    fireEvent.click(goOn());
    expect(screen.getByTestId("finance-company-reset-notice")).toBeTruthy();
    expect(screen.queryByText(words("CompanySelected"))).toBeNull();
  });

  test("a check still running keeps Generate closed", () => {
    let types: unknown = { currency: "JOD", enabledPaymentTypes: ["CASH", "INSTALLMENT"] };
    let valuations: unknown = [{ companyId: "company_1", valuationAmount: 14_000 }];
    saleServer.answers["orgSettings:get"] = () => types;
    saleServer.answers["finance:listValuations"] = () => valuations;
    const props = { resumeDraft: stored(FINANCED) };
    const view = open(props);
    const generate = () => button("Generate Quote").disabled;
    expect(generate()).toBe(false);
    const was = [types, valuations];
    valuations = undefined;
    view.rerender(wizard(props));
    expect(generate()).toBe(true);
    [types, valuations] = [undefined, was[1]];
    view.rerender(wizard(props));
    expect(generate()).toBe(true);
    types = was[0];
    view.rerender(wizard(props));
    expect(generate()).toBe(false);
  });
});

describe("autosave", () => {
  const start = async () => {
    vi.useFakeTimers();
    const view = open({ initialDraft: CAR });
    press(new RegExp(`^${words("WizStepCar")}`));
    await wait(1500);
    return view;
  };
  const refuse = () => {
    const rejected = Promise.reject(new Error("Synthetic internal backend detail"));
    void rejected.catch(() => {});
    saleServer.mutations[SAVE] = () => rejected;
  };

  test.each(["en", "ar"] as const)("a refused save says so in %s and keeps the sale", async (locale) => {
    stubs.locale = locale;
    refuse();
    const failure = vi.spyOn(toast, "error").mockReturnValue("fixture-toast");
    await start();
    expect(saved()).toHaveLength(1);
    expect(lastSaved()).toMatchObject({ orgId: "org_1", currentStep: 2, wizardData: CAR });
    expect(failure).toHaveBeenCalledExactlyOnceWith(words("FailedToSave"));
    expect(field("vehiclePrice").value).toBe("15000");
  });

  test("a save that worked says nothing", async () => {
    const failure = vi.spyOn(toast, "error").mockReturnValue("fixture-toast");
    await start();
    expect(saved()).toHaveLength(1);
    expect(failure).not.toHaveBeenCalled();
  });

  test("following a link writes nothing until something is done", async () => {
    vi.useFakeTimers();
    open({ paymentType: "CASH", initialDraft: { vehicleId: "car_1" }, initialCustomerId: "customer_1" });
    await wait(5000);
    expect(saved()).toEqual([]);
    // The car's asking price was taken without counting as an edit.
    expect(field("vehiclePrice").value).toBe("15000");
    write("vehiclePrice", "14900");
    await wait(1500);
    expect(lastSaved()).toMatchObject({ paymentType: "CASH", selectedCustomerId: "customer_1", wizardData: { vehiclePrice: 14_900 } });
  });

  test("closing keeps the last edit", async () => {
    const onClose = vi.fn();
    open({ initialDraft: CAR, onClose });
    press(/^Car and price/);
    write("vehiclePrice", "14900");
    await act(async () => press("Close and finish later"));
    expect(onClose).toHaveBeenCalledOnce();
    expect(lastSaved().wizardData.vehiclePrice).toBe(14_900);
  });

  function pendingSave() {
    let reject: (error: Error) => void = () => { throw new Error("Pending save not initialized"); };
    const promise = new Promise<null>((_resolve, rejectPromise) => { reject = rejectPromise; });
    saleServer.mutations[SAVE] = () => promise;
    return (message: string) => act(async () => { reject(new Error(message)); });
  }

  test.each(["unmount", "another edit"])("a late refusal after %s says nothing stale", async (after) => {
    const reject = pendingSave();
    const failure = vi.spyOn(toast, "error").mockReturnValue("fixture-toast");
    const view = await start();
    if (after === "unmount") view.unmount();
    else write("vehiclePrice", "14900");
    await reject("Synthetic obsolete response");
    expect(failure).not.toHaveBeenCalled();
  });

  test("a late refusal speaks the language chosen since, and saves no second time", async () => {
    const reject = pendingSave();
    const failure = vi.spyOn(toast, "error").mockReturnValue("fixture-toast");
    const view = await start();
    stubs.locale = "ar";
    view.rerender(wizard({ initialDraft: CAR }));
    await reject("Synthetic delayed response");
    await wait(5000);
    expect(failure).toHaveBeenCalledExactlyOnceWith(getDictionary("ar").FailedToSave);
    expect(saved()).toHaveLength(1);
  });

  test.each(["en", "ar"] as const)("the real %s toaster shows the refusal", async (locale) => {
    vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: false, onchange: null,
      addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {},
      dispatchEvent: () => false }));
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "autoflow-locale" ? locale : null,
      setItem: () => {}, removeItem: () => {} });
    stubs.locale = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
    refuse();
    vi.useFakeTimers();
    render(<>{wizard({ initialDraft: CAR })}<Toaster duration={Infinity} /></>);
    press(new RegExp(`^${words("WizStepCar")}`));
    await wait(1600);
    expect(screen.getByText(words("FailedToSave"))).toBeTruthy();
    expect(screen.queryByText("Synthetic internal backend detail")).toBeNull();
    // For playwright/visual/sales-wizard-autosave.visual.spec.ts
    const directory = process.env.SALES_WIZARD_VISUAL_FIXTURE_DIR;
    if (directory) {
      mkdirSync(directory, { recursive: true });
      writeFileSync(resolve(directory, `autosave-${locale}.html`),
        `<head>${document.head.innerHTML}</head><body>${document.body.innerHTML}</body>`);
    }
  });
});
