/** Step 2 of the new sale: how they pay, and with finance today's companies (SCRUM-1255). */
import { useReducer } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Id } from "@/convex/_generated/dataModel";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";
import { getDictionary, type TranslationKey } from "@/lib/i18n/dictionaries";
import { saleServer, verdict } from "@/test-utils/saleWizardServer";

const stubs = vi.hoisted(() => ({ locale: "en" as "en" | "ar" }));

vi.mock("convex/react", async () => (await import("@/test-utils/saleWizardServer")).convexReact);
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: TranslationKey) => getDictionary(stubs.locale)[key] ?? key,
    isRtl: stubs.locale === "ar",
    locale: stubs.locale,
  }),
}));

import { useSaleFacts } from "../hooks/useSaleFacts";
import { readiness, type LiveFacts } from "../readiness";
import { fromStored, saleDraftReducer } from "../saleDraft";
import { OTHER_COMPANY_ID, type WizardData } from "../types";
import { FinanceStep, PaymentChoice } from "./PaymentStep";

const onNext = vi.fn();
const onChoose = vi.fn();
const words = (key: TranslationKey) => getDictionary(stubs.locale)[key];
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const goOn = () => button(words("WizContinue"));
const write = (name: string, value: string) =>
  fireEvent.change(document.querySelector(`input[name="${name}"]`)!, { target: { value } });

const START = {
  vehicleId: "car_1", vehiclePrice: 15_000, desiredProfit: 0, downPayment: 3_000, termMonths: 60,
  selectedCompanyId: "company_1", customerStatuses: ["status_1"],
} satisfies WizardData;

function Finance({ start }: { start: WizardData }) {
  const [draft, dispatch] = useReducer(saleDraftReducer, start, fromStored);
  const sale = { draft, payment: "INSTALLMENT" as const, customerId: null };
  const facts = useSaleFacts("org_1" as Id<"organizations">, sale, "none");
  return (
    <FinanceStep
      draft={draft}
      dispatch={dispatch}
      verdicts={facts.verdicts}
      blocker={readiness(sale, facts).blockers[2]}
      onNext={onNext}
      onBack={vi.fn()}
    />
  );
}
const finance = (over: Partial<WizardData> = {}) => <Finance start={{ ...START, ...over }} />;

beforeEach(() => saleServer.reset());
afterEach(() => {
  cleanup();
  stubs.locale = "en";
  vi.clearAllMocks();
});

describe("the question", () => {
  const cars = (count: number) => fromStored({
    ...START,
    vehicleItems: count > 1 ? [{ vehicleId: "car_1", unitPrice: 15_000 }, { vehicleId: "car_2", unitPrice: 20_000 }] : undefined,
  });
  const ask = (types: LiveFacts["types"], { payment = null as "CASH" | "INSTALLMENT" | null, count = 1 } = {}) =>
    render(<PaymentChoice draft={cars(count)} payment={payment} types={types} blocker={null} onChoose={onChoose} onNext={onNext} onBack={vi.fn()} />);

  test("two ways, each a choice; cash names the full price", () => {
    ask(["CASH", "INSTALLMENT"]);
    expect(button(/^Cash/).textContent).toMatch(/15,000/);
    fireEvent.click(button(/^Through a finance company/));
    expect(onChoose).toHaveBeenCalledExactlyOnceWith("INSTALLMENT");
    // Choosing is the way on, so there is no second main button.
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  });

  test("a way that is switched off is not shown, and none at all is said", () => {
    ask(["CASH"]);
    expect(screen.queryByRole("button", { name: /^Through a finance company/ })).toBeNull();
    cleanup();
    ask([]);
    expect(screen.getByRole("alert").textContent).toBe(words("WizNoPayment"));
  });

  test("while the settings load no way is offered", () => {
    ask(undefined);
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByTestId("payment-choice")).toBeNull();
  });

  test("several cars: finance is closed, with the reason", () => {
    ask(["CASH", "INSTALLMENT"], { count: 2 });
    const choice = button(/^Through a finance company/);
    expect(choice.disabled).toBe(true);
    expect(choice.textContent).toContain(words("WizFinanceOneCar"));
    expect(button(/^Cash/).textContent).toMatch(/35,000/);
  });

  test("cash chosen before can simply go on", () => {
    ask(["CASH", "INSTALLMENT"], { payment: "CASH" });
    expect(button(/^Cash/).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(goOn());
    expect(onNext).toHaveBeenCalledOnce();
  });
});

describe("finance", () => {
  test("everything chosen and approved goes on", () => {
    render(finance());
    expect(screen.getByText(words("CompanySelected"))).toBeTruthy();
    fireEvent.click(goOn());
    expect(onNext).toHaveBeenCalledOnce();
  });

  test("the statuses come from the reader sales and accounting may use, not from the settings", () => {
    // SCRUM-841: an accountant makes quotes and may not open the settings.
    const accountant = DEFAULT_ROLE_TEMPLATES.find((role) => role.name === "ACCOUNTANT")?.permissions;
    expect(accountant).toContain("view:sales");
    expect(accountant).not.toContain("view:settings");
    saleServer.answers["orgCustomerStatuses:listForQuotes"] = () => [{ _id: "status_9", label: "Synthetic eligibility" }];
    render(finance());
    expect(screen.getByRole("checkbox", { name: "Synthetic eligibility" })).toBeTruthy();
  });

  test.each(["REQUIRED", "PENDING", "REJECTED"])("a price that is %s is refused here, not only warned about", (status) => {
    saleServer.answers["approvals:profitApprovalStatus"] = () => verdict(status);
    render(finance());
    expect(goOn().disabled).toBe(true);
    expect(screen.getByTestId("price-approval")).toBeTruthy();
  });

  test.each([
    ["the price verdict", "approvals:profitApprovalStatus"],
    ["the companies", "finance:listCompanies"],
    ["the valuations", "finance:listValuations"],
  ])("while %s loads it says it is checking and stays closed", (_case, name) => {
    saleServer.answers[name] = () => undefined;
    render(finance());
    expect(goOn().disabled).toBe(true);
    expect(screen.getAllByRole("status").some((one) => one.textContent === "Checking…")).toBe(true);
  });

  test.each(["15000", "16000"])("a first payment of %s covers the price: no company, no way on", (payment) => {
    render(finance());
    write("downPayment", payment);
    expect(screen.getByRole("alert").textContent).toBe(words("DownPaymentMustBeBelowPrice"));
    expect(screen.getByTestId("finance-panel-blocked")).toBeTruthy();
    expect(goOn().disabled).toBe(true);
  });

  test.each(["en", "ar"] as const)("a first payment below zero is refused next to the field after Continue (%s)", (locale) => {
    stubs.locale = locale;
    render(finance());
    write("downPayment", "-5");
    const field = document.querySelector('input[name="downPayment"]')!;
    expect(field.getAttribute("aria-invalid")).toBeNull();
    fireEvent.click(goOn());
    expect(onNext).not.toHaveBeenCalled();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    const said = document.getElementById(field.getAttribute("aria-describedby")!)!;
    expect(said.textContent).toBe(words("DownPaymentCannotBeNegative"));
    expect(screen.queryByText(words("DownPaymentMustBeBelowPrice"))).toBeNull();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  test("a first payment of zero is not below zero", () => {
    render(finance({ downPayment: 0 }));
    fireEvent.click(goOn());
    expect(document.querySelector('input[name="downPayment"]')!.getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByText(words("DownPaymentCannotBeNegative"))).toBeNull();
  });

  test.each([
    ["first payment", () => write("downPayment", "4000")],
    ["length", () => write("termMonths", "48")],
    ["status", () => fireEvent.click(screen.getByRole("checkbox", { name: "Public sector employee" }))],
  ])("a changed %s clears the company and says so; choosing again goes on", (_case, change) => {
    render(finance());
    change();
    expect(screen.getByTestId("finance-company-reset-notice")).toBeTruthy();
    fireEvent.click(goOn());
    expect(onNext).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(words("PleaseSelectFinanceCompany"));
    fireEvent.click(button(/Amana Finance/));
    expect(screen.queryByTestId("finance-company-reset-notice")).toBeNull();
    fireEvent.click(goOn());
    expect(onNext).toHaveBeenCalledOnce();
  });

  test("a length the company does not allow is said next to the length", () => {
    render(finance({ termMonths: 96 }));
    fireEvent.click(goOn());
    expect(screen.getByRole("alert").textContent).toContain("84 months");
    expect(document.querySelector('input[name="termMonths"]')?.getAttribute("aria-invalid")).toBe("true");
    expect(onNext).not.toHaveBeenCalled();
  });

  test("an amount above what the company finances for this car is refused with the reason", () => {
    render(finance({ selectedCompanyId: "company_2", downPayment: 0 }));
    fireEvent.click(goOn());
    expect(screen.getByRole("alert").textContent).toBe(words("WizLimitExceeded"));
    expect(onNext).not.toHaveBeenCalled();
  });

  test("another company's own terms can be used once their fees are written", () => {
    render(finance({ selectedCompanyId: OTHER_COMPANY_ID }));
    fireEvent.click(goOn());
    expect(screen.getByRole("alert").textContent).toBe(words("ExecutionFeesRequired"));
    cleanup();
    render(finance({ selectedCompanyId: OTHER_COMPANY_ID, manualExecutionFees: 0, manualProfitRate: 5 }));
    fireEvent.click(goOn());
    expect(onNext).toHaveBeenCalledOnce();
  });
});
