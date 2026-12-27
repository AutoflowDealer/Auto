/**
 * What the new sale opens with: an unfinished sale, a car to source, a customer held
 * by id (SCRUM-1255). `SalesWizard.test.tsx` holds the way through the steps.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { getDictionary, type TranslationKey } from "@/lib/i18n/dictionaries";
import {
  CAR_CHOICE as CAR,
  CUSTOMERS,
  FINANCE_CHOICE as FINANCED,
  saleServer,
  storedDraft as stored,
  verdict,
} from "@/test-utils/saleWizardServer";
import type { WizardData } from "./wizard/types";

const SEED = { make: "Kia", model: "K5", year: 2022, color: "White", fuelType: "PETROL", transmission: "AUTOMATIC" };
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
vi.mock("@/components/suppliers/SupplierSelect", () => ({ SupplierSelect: () => null }));
vi.mock("@/components/sales/wizard/steps/Step4QuoteSuccess", () => ({ Step4QuoteSuccess: () => null }));

import { SalesWizard } from "./SalesWizard";

const words = (key: TranslationKey) => getDictionary(stubs.locale)[key];
const lastSaved = () =>
  saleServer.to("wizardDrafts:saveDraft").at(-1) as { wizardData: WizardData; selectedCustomerId?: string };
const title = () => screen.getByRole("heading", { level: 1 }).textContent?.trim();
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const goOn = () => press(words("WizContinue"));
const price = () => document.querySelector<HTMLInputElement>('input[name="vehiclePrice"]')!.value;
const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

type Props = ComponentProps<typeof SalesWizard>;
const wizard = (props: Partial<Props> = {}) => <SalesWizard paymentType={null} onClose={vi.fn()} {...props} />;
const open = (props: Partial<Props> = {}) => render(wizard(props));
function pickCustomer(name: string) {
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "a" } });
  press(new RegExp(name));
}

beforeEach(() => {
  saleServer.reset();
  vi.stubGlobal("CSS", { escape: (value: string) => value });
});
afterEach(() => {
  cleanup();
  stubs.locale = "en";
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("an unfinished sale", () => {
  const TWO_CARS = {
    vehicleItems: [
      { vehicleId: "car_1", unitPrice: 15_000 },
      { vehicleId: "car_2", unitPrice: 20_000 },
    ],
  };
  test.each([
    ["an old order stopped at review without a way to pay", stored(CAR, { currentStep: 3 }), "How will they pay?"],
    ["a phone's finance draft without a company", stored({ ...FINANCED, selectedCompanyId: undefined }), "How will they pay?"],
    ["a finance draft without a customer", stored(FINANCED, { selectedCustomerId: null }), "Who is it for?"],
    ["everything chosen", stored(FINANCED), "Review the quote before you send it"],
    ["a customer and no car", stored({}, { currentStep: 1 }), "Which car, and for how much?"],
    ["several cars", stored(TWO_CARS, { paymentType: "CASH", currentStep: 1 }), "How will they pay?"],
  ])("%s opens at the first unfinished step", (_case, resumeDraft, expected) => {
    open({ resumeDraft });
    expect(title()).toBe(expected);
  });

  test("no page is chosen while the facts load", () => {
    saleServer.answers["approvals:profitApprovalStatus"] = () => undefined;
    const props = { resumeDraft: stored(FINANCED) };
    const view = open(props);
    expect(title()).toBe("New sale");
    saleServer.answers["approvals:profitApprovalStatus"] = () => verdict("NOT_REQUIRED");
    view.rerender(wizard(props));
    expect(title()).toBe("Review the quote before you send it");
  });

  test.each([
    ["a plain start", {}],
    ["a link", { paymentType: "CASH" as const, initialDraft: { vehicleId: "car_2" }, initialCustomerId: "customer_2" }],
  ])("%s asks first and saves nothing until answered", async (_case, props) => {
    vi.useFakeTimers();
    const draft = stored(FINANCED);
    saleServer.answers["wizardDrafts:getMyDraft"] = () => draft;
    open(props);
    expect(title()).toBe("You have an unfinished quote");
    expect(screen.getByTestId("unfinished-sale").textContent).toMatch(
      /One car · 15,000.* · Through a finance company · Customer chosen/
    );
    await wait(5000);
    expect(saleServer.sent).toEqual([]);
    press("Carry on");
    expect(title()).toBe("Review the quote before you send it");
    // The customer of the unfinished sale, not the link's.
    expect(document.body.textContent).toContain("Nour");
    expect(document.body.textContent).not.toContain("Rami");
  });

  test("Start again deletes it and opens what the link asked for", async () => {
    const draft = stored(FINANCED);
    saleServer.answers["wizardDrafts:getMyDraft"] = () => draft;
    open({ paymentType: "CASH", initialDraft: { vehicleId: "car_2" }, initialCustomerId: "customer_2" });
    await act(async () => press("Start again"));
    expect(saleServer.to("wizardDrafts:clearDraft")).toEqual([{ orgId: "org_1", expected: { id: "draft_1", savedAt: 1 } }]);
    // A cash sale of the linked car at its asking price, for the linked customer.
    expect(title()).toBe("Which car, and for how much?");
    expect(price()).toBe("21500");
  });

  test("Start again keeps the old draft available until discard succeeds", async () => {
    saleServer.answers["wizardDrafts:getMyDraft"] = () => stored(FINANCED);
    saleServer.mutations["wizardDrafts:clearDraft"] = async () => { throw new Error("synthetic refusal"); };
    open();
    await act(async () => press("Start again"));
    expect(title()).toBe("You have an unfinished quote");
    expect(screen.getByRole("alert").textContent).toBe("The unfinished quote could not be discarded. Try again.");
    saleServer.mutations["wizardDrafts:clearDraft"] = async () => "cleared";
    await act(async () => press("Start again"));
    expect(title()).toBe("Which car, and for how much?");
  });

  test("retrying a failed discard does not target a newer draft", async () => {
    const first = stored(FINANCED);
    saleServer.answers["wizardDrafts:getMyDraft"] = () => first;
    saleServer.mutations["wizardDrafts:clearDraft"] = async () => { throw new Error("synthetic refusal"); };
    const view = open();
    await act(async () => press("Start again"));
    saleServer.answers["wizardDrafts:getMyDraft"] = () => ({ ...first, savedAt: 8 });
    view.rerender(wizard());
    saleServer.mutations["wizardDrafts:clearDraft"] = async () => "changed";
    await act(async () => press("Start again"));
    expect(title()).toBe("You have an unfinished quote");
    expect(saleServer.to("wizardDrafts:clearDraft")).toEqual([
      { orgId: "org_1", expected: { id: "draft_1", savedAt: 1 } },
      { orgId: "org_1", expected: { id: "draft_1", savedAt: 1 } },
    ]);
    saleServer.mutations["wizardDrafts:clearDraft"] = async () => "cleared";
    await act(async () => press("Start again"));
    expect(saleServer.to("wizardDrafts:clearDraft").at(-1)).toEqual({ orgId: "org_1", expected: { id: "draft_1", savedAt: 8 } });
    expect(title()).toBe("Which car, and for how much?");
  });

  test("an empty draft is not asked about", () => {
    const draft = stored({}, { selectedCustomerId: undefined });
    saleServer.answers["wizardDrafts:getMyDraft"] = () => draft;
    open();
    expect(title()).toBe("Which car, and for how much?");
  });

  test("a stored price and desired profit come back as one price", () => {
    open({ resumeDraft: stored({ ...CAR, vehiclePrice: 20_000, desiredProfit: 500 }, { selectedCustomerId: null }) });
    press(/^Car and price/);
    expect(price()).toBe("20500");
  });

  test("a saved zero price remains blank when the draft is resumed", () => {
    open({ resumeDraft: stored({ ...CAR, vehiclePrice: 0 }, { selectedCustomerId: null }) });
    expect(price()).toBe("");
    goOn();
    expect(screen.getByText(words("WizPriceMissing"))).toBeTruthy();
  });

  test("a new inventory link waits for its car before taking the asking price", () => {
    const list = saleServer.answers["vehicles:listAll"];
    const props = { paymentType: "CASH" as const, initialDraft: { vehicleId: "car_1" } };
    saleServer.answers["vehicles:listAll"] = () => [];
    const view = open(props);
    expect(price()).toBe("");
    saleServer.answers["vehicles:listAll"] = list;
    view.rerender(wizard(props));
    expect(price()).toBe("15000");
  });

  test("the finished steps lead back, the others are not buttons", () => {
    open({ resumeDraft: stored(CAR, { paymentType: "CASH", selectedCustomerId: null }) });
    const steps = within(screen.getByTestId("wizard-steps"));
    expect(steps.getAllByRole("button").map((step) => step.textContent)).toEqual(["Car and price Done", "How they pay Done"]);
    expect(steps.getByText("Customer").closest("li")?.getAttribute("aria-current")).toBe("step");
  });
});

describe("source another like this (SCRUM-746)", () => {
  const make = () => screen.queryByDisplayValue("Kia");

  test("the form opens filled in once, and nothing of it is saved before the car is made", async () => {
    vi.useFakeTimers();
    open({ initialDraft: { sourceLikeVehicle: SEED } });
    expect(make()).toBeTruthy();
    press(words("BackToList"));
    press(/Changan Eado EV/);
    await wait(1500);
    expect(lastSaved().wizardData).not.toHaveProperty("sourceLikeVehicle");
    press(/^Change: /);
    expect(make()).toBeNull();
  });

  test("control: without it the list of cars opens", () => {
    open();
    expect(make()).toBeNull();
    expect(button(/Changan Eado EV/)).toBeTruthy();
  });

  test("an unfinished sale that is carried on does not take it", () => {
    const draft = stored({}, { selectedCustomerId: "customer_1" });
    saleServer.answers["wizardDrafts:getMyDraft"] = () => draft;
    open({ initialDraft: { sourceLikeVehicle: SEED } });
    press("Carry on");
    expect(title()).toBe("Which car, and for how much?");
    expect(make()).toBeNull();
  });
});

describe("the customer is held by id", () => {
  const cash = stored(CAR, { paymentType: "CASH", currentStep: 2 });
  const chosen = () => screen.queryByTestId("chosen-customer")?.textContent ?? "";

  test("an approved request starts with nobody", () => {
    open({ paymentType: "INSTALLMENT", initialDraft: FINANCED });
    // Statuses are not part of an approval, so finance is answered first.
    fireEvent.click(screen.getByRole("checkbox", { name: "Private sector employee" }));
    press(/Amana Finance/);
    goOn();
    expect(title()).toBe("Who is it for?");
    expect(chosen()).toBe("");
  });

  test("a refreshed record never replaces a customer picked since", () => {
    const view = open({ resumeDraft: cash });
    press(/^Customer/);
    expect(chosen()).toContain("Nour Saleh");
    press("Change: Nour Saleh");
    pickCustomer("Rami Odeh");
    saleServer.answers["customers:get"] = ({ customerId }) =>
      customerId === "customer_1" ? { ...CUSTOMERS[0], firstName: "Renamed" } : CUSTOMERS[1];
    view.rerender(wizard({ resumeDraft: cash }));
    expect(chosen()).toContain("Rami Odeh");
  });

  test("changing the customer clears the old recipient and requires eligibility again", async () => {
    vi.useFakeTimers();
    open({ resumeDraft: stored({ ...FINANCED, recipientName: "Old recipient" }) });
    press(/^Customer/);
    press("Change: Nour Saleh");
    pickCustomer("Rami Odeh");
    expect(screen.queryByDisplayValue("Old recipient")).toBeNull();
    goOn();
    expect(screen.queryByRole("button", { name: "Generate Quote" })).toBeNull();
    await wait(1500);
    const saved = lastSaved();
    expect(saved.selectedCustomerId).toBe("customer_2");
    expect(saved.wizardData.selectedCompanyId).toBeUndefined();
    expect(saved.wizardData.customerStatuses ?? []).toEqual([]);
  });

  test("a picker result does not enable review before the selected customer is read", () => {
    saleServer.answers["customers:get"] = () => undefined;
    open({ resumeDraft: stored(CAR, { paymentType: "CASH", selectedCustomerId: null }) });
    pickCustomer("Nour Saleh");
    expect(button(words("WizContinue")).disabled).toBe(true);
    expect(chosen()).toBe("");
  });

  test("a customer read that returns null leaves the step recoverable", () => {
    saleServer.answers["customers:get"] = () => null;
    open({ resumeDraft: cash });
    expect(title()).toBe(words("WizTitleCustomer"));
    expect(screen.getByRole("alert").textContent).toBe(words("WizardCustomerUnavailable"));
  });

  test.each(["en", "ar"] as const)("a customer that cannot be read leads to the customer step, in %s", (locale) => {
    stubs.locale = locale;
    saleServer.answers["customers:get"] = () => {
      throw new Error("Customer not found in this organization.");
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
    open({ resumeDraft: cash });
    expect(title()).toBe(words("WizTitleCustomer"));
    expect(screen.getByRole("alert").textContent).toBe(words("WizardCustomerUnavailable"));
    expect(chosen()).toBe("");
  });

  test("the id stays in the saved draft until another customer is picked, and is not read again", async () => {
    vi.useFakeTimers();
    let reads = 0;
    saleServer.answers["customers:get"] = () => {
      reads += 1;
      throw new Error("Synthetic read refusal");
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
    open({ resumeDraft: cash });
    const readsAfterRefusal = reads;
    press(/^Car and price/);
    await wait(5000);
    expect(lastSaved()).toMatchObject({ selectedCustomerId: "customer_1" });
    expect(reads).toBe(readsAfterRefusal);
    goOn();
    goOn();
    saleServer.answers["customers:get"] = () => CUSTOMERS[1];
    pickCustomer("Rami Odeh");
    await wait(1500);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(lastSaved()).toMatchObject({ selectedCustomerId: "customer_2" });
  });

  test.each([["en", /delet/i], ["ar", /حذف|محذوف/]] as const)("the %s message does not claim a deletion", (locale, claim) => {
    expect(getDictionary(locale).WizardCustomerUnavailable).not.toMatch(claim);
  });
});
