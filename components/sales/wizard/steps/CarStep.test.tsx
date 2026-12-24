/**
 * Step 1 of the new sale: the car, its price, and what the server says about both
 * (SCRUM-1255). It keeps the checks of the page it replaces: SCRUM-609, 656, 682, 862, 1132.
 */
import { useEffect, useReducer } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { Id } from "@/convex/_generated/dataModel";
import { getDictionary, type TranslationKey } from "@/lib/i18n/dictionaries";
import { availability, CARS, saleServer, verdict } from "@/test-utils/saleWizardServer";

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
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/suppliers/SupplierSelect", () => ({
  SupplierSelect: ({ onChange }: { onChange: (supplier: { id: string; displayName: string }) => void }) => (
    <button type="button" onClick={() => onChange({ id: "supplier_1", displayName: "Tariq Motors" })}>
      pick supplier
    </button>
  ),
}));

import { toast } from "@/components/ui/sonner";
import { SourceCarForm } from "../components/SourceCarForm";
import { useSaleFacts } from "../hooks/useSaleFacts";
import { readiness } from "../readiness";
import { fromStored, saleDraftReducer, toStored } from "../saleDraft";
import type { PaymentType, WizardData, WizardLaunchSeed } from "../types";
import { CarStep } from "./CarStep";

const onNext = vi.fn();
/** What would be saved, after every change. */
let held: WizardData;

function Step({ start, payment, seed }: {
  start: WizardData;
  payment: PaymentType | null;
  seed?: WizardLaunchSeed["sourceLikeVehicle"];
}) {
  const [draft, dispatch] = useReducer(saleDraftReducer, start, fromStored);
  const sale = { draft, payment, customerId: null };
  const facts = useSaleFacts("org_1" as Id<"organizations">, sale, "none");
  useEffect(() => {
    held = toStored(draft);
  }, [draft]);
  return (
    <CarStep
      draft={draft}
      dispatch={dispatch}
      onAskingPrice={dispatch}
      payment={payment}
      verdicts={facts.verdicts}
      blocker={readiness(sale, facts).blockers[1]}
      seed={seed}
      onSeedUsed={vi.fn()}
      onNext={onNext}
      onLater={vi.fn()}
    />
  );
}
type Options = { payment?: PaymentType | null; seed?: WizardLaunchSeed["sourceLikeVehicle"] };
const step = (start: Partial<WizardData>, { payment = "INSTALLMENT", seed }: Options = {}) => (
  <Step start={{ ...EMPTY, ...start }} payment={payment} seed={seed} />
);

const EMPTY: WizardData = { vehicleId: "", vehiclePrice: 0, desiredProfit: 0, downPayment: 0, termMonths: 84 };
const PRICED = { vehicleId: "car_1", vehiclePrice: 15_000 };
const words = (key: TranslationKey) => getDictionary(stubs.locale)[key];
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const goOn = () => button(words("WizContinue"));
const price = (index = 0) => document.querySelector<HTMLInputElement>(`input[name="vehiclePrice${index ? `-${index}` : ""}"]`)!;
const answer = (given: unknown) => { saleServer.answers["approvals:profitApprovalStatus"] = () => given; };

beforeEach(() => {
  saleServer.reset();
  vi.stubGlobal("CSS", { escape: (value: string) => value });
});
afterEach(() => {
  cleanup();
  stubs.locale = "en";
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the car and its price", () => {
  test("Continue says what is missing next to it, and goes on once it is there", () => {
    render(step({}));
    fireEvent.click(goOn());
    expect(screen.getByRole("alert").textContent).toBe("Choose the car first.");
    press(/Changan Eado EV/);
    fireEvent.change(price(), { target: { value: "" } });
    expect(screen.getByRole("alert").textContent).toBe("Write the price.");
    expect(price().getAttribute("aria-invalid")).toBe("true");
    expect(onNext).not.toHaveBeenCalled();
    fireEvent.change(price(), { target: { value: "14900" } });
    fireEvent.click(goOn());
    expect(onNext).toHaveBeenCalledOnce();
  });

  test("a car a link named takes its asking price once, and a price written since stays", () => {
    const view = render(step({ vehicleId: "car_1" }));
    expect(price().value).toBe("15000");
    fireEvent.change(price(), { target: { value: "14900" } });
    saleServer.answers["vehicles:listAll"] = () => [{ ...CARS[0], sellingPrice: 16_000 }];
    view.rerender(step({ vehicleId: "car_1" }));
    expect(price().value).toBe("14900");
  });

  test("a change that is cancelled keeps the price and the company; the car itself is not offered again", () => {
    render(step({ ...PRICED, vehiclePrice: 14_000, selectedCompanyId: "company_1", customerStatuses: ["status_1"] }));
    press(/^Change: /);
    expect(screen.queryByRole("button", { name: /Changan Eado EV/ })).toBeNull();
    press("Cancel");
    expect(held).toMatchObject({ vehiclePrice: 14_000, selectedCompanyId: "company_1" });
  });

  test("another car brings its own asking price and clears the company", () => {
    render(step({ ...PRICED, selectedCompanyId: "company_1", customerStatuses: ["status_1"] }));
    press(/^Change: /);
    press(/Kia EV3/);
    expect(held).toMatchObject({ vehicleId: "car_2", vehiclePrice: 21_500 });
    expect(held.selectedCompanyId).toBeUndefined();
  });

  test("the first car keeps its price while a second is added and removed", () => {
    render(step({ ...PRICED, vehiclePrice: 14_000 }));
    press("Add another car");
    press(/Kia EV3/);
    expect([price(0).value, price(1).value]).toEqual(["14000", "21500"]);
    press(/^Remove: .*Kia EV3/);
    expect(price().value).toBe("14000");
    expect(held).toMatchObject({ vehicleId: "car_1", vehiclePrice: 14_000 });
    expect(held.vehicleItems).toBeUndefined();
  });

  test("a lead and both cars of a saved sale are kept (SCRUM-862)", () => {
    render(step({ leadId: "lead_fixture", vehicleItems: [
      { vehicleId: "car_1" as Id<"vehicles">, unitPrice: 14_000 },
      { vehicleId: "car_2" as Id<"vehicles">, unitPrice: 20_000 },
    ] }));
    fireEvent.change(price(1), { target: { value: "20500" } });
    expect(held.leadId).toBe("lead_fixture");
    expect(held.vehicleItems?.map((line) => line.unitPrice)).toEqual([14_000, 20_500]);
  });

  test("the cost is shown only to those who may see it", () => {
    render(step(PRICED));
    press(words("ShowCostBreakdown"));
    expect(document.body.textContent).toMatch(/12,400/);
    cleanup();
    saleServer.answers["memberships:getMyMembership"] = () => ({ roleName: "Sales", isSystemOwnerRole: false, permissions: ["view:sales"] });
    render(step(PRICED));
    expect(screen.queryByText(words("RecordedCostInputs"))).toBeNull();
    expect(screen.queryByRole("button", { name: words("ShowCostBreakdown") })).toBeNull();
  });
});

describe("a deleted car (SCRUM-609 F-13)", () => {
  test.each([
    ["en", "INSTALLMENT", "This vehicle has been deleted and can no longer be quoted, reserved, sold or take a deposit."],
    ["ar", "CASH", "تم حذف هذه السيارة ولم يعد بالإمكان تسعيرها أو حجزها أو بيعها أو استلام عربون عليها."],
  ] as const)("%s, %s: it says so at once and Continue is closed", (locale, payment, text) => {
    stubs.locale = locale;
    answer({ status: "VEHICLE_DELETED" });
    render(step(PRICED, { payment }));
    expect(screen.getByRole("alert").textContent).toBe(text);
    expect(goOn().disabled).toBe(true);
  });

  test("control: a live car goes on", () => {
    render(step(PRICED));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(goOn().disabled).toBe(false);
  });

  test("a check that failed is its own state, not a deletion", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    saleServer.answers["approvals:profitApprovalStatus"] = () => { throw new Error("Synthetic outage"); };
    render(step(PRICED));
    expect(screen.getByRole("alert").textContent).toBe(words("WizCheckFailed"));
    expect(goOn().disabled).toBe(true);
  });
});

const COPY = {
  en: {
    REQUIRED: ["Approval Required", "At this price the uplift over the list price (100 JOD) is below this vehicle's Minimum Price Uplift (5,000 JOD). This check does not prevent a loss-making sale."],
    PENDING: ["Approval request is currently pending. Please wait for a manager."],
    REJECTED: ["Your request for this price was rejected. Please raise the price or request again."],
    APPROVED: ["Price Uplift Approved", "Management approved this sale price (uplift over the list price: 100 JOD). You may proceed."],
    request: "Request Price Uplift Approval",
    requesting: "Requesting...",
    failed: "Could not send the approval request. Please try again.",
  },
  ar: {
    REQUIRED: ["مطلوب اعتماد", "عند هذا السعر، الزيادة فوق سعر القائمة (100 د.أ) أقل من الحد الأدنى للزيادة فوق سعر القائمة لهذه المركبة (5,000 د.أ). هذا الفحص لا يمنع بيعاً بخسارة."],
    PENDING: ["طلب الاعتماد قيد الانتظار. يرجى انتظار قرار المدير."],
    REJECTED: ["رُفض طلبك لهذا السعر. يرجى رفع السعر أو إعادة الطلب."],
    APPROVED: ["تم اعتماد الزيادة فوق سعر القائمة", "اعتمدت الإدارة سعر البيع هذا (الزيادة فوق سعر القائمة: 100 د.أ). يمكنك المتابعة."],
    request: "طلب اعتماد الزيادة فوق سعر القائمة",
    requesting: "جارٍ الإرسال…",
    failed: "تعذّر إرسال طلب الاعتماد. يرجى المحاولة مرة أخرى.",
  },
} as const;

describe.each(["en", "ar"] as const)("a price below the lowest allowed, in %s (SCRUM-656, 682)", (locale) => {
  const copy = COPY[locale];
  const shown = () => document.body.textContent?.replace(/[\u2066-\u2069\u00a0]/g, (mark) => (mark === "\u00a0" ? " " : "")) ?? "";

  test.each(["REQUIRED", "PENDING", "REJECTED", "APPROVED"] as const)("%s is said, and step 1 only warns", (status) => {
    stubs.locale = locale;
    answer(verdict(status));
    render(step(PRICED));
    for (const text of copy[status]) expect(shown()).toContain(text);
    if (locale === "ar") expect(shown()).not.toMatch(/Approval|Approved|Requesting|Management|pending|rejected/);
    expect(goOn().disabled).toBe(false);
  });

  test("the request carries the car, the price and the sale, and a refusal is told", async () => {
    stubs.locale = locale;
    answer(verdict("REQUIRED"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    let refuse: (error: Error) => void = () => {};
    saleServer.mutations["approvals:requestProfitApproval"] = () => new Promise((_resolve, reject) => { refuse = reject; });
    render(step({ ...PRICED, downPayment: 2_000, termMonths: 48 }));
    press(copy.request);
    expect(button(copy.requesting).disabled).toBe(true);
    expect(saleServer.to("approvals:requestProfitApproval")[0]).toMatchObject({
      orgId: "org_1", vehicleId: "car_1", salePrice: 15_000,
      wizardSnapshot: { paymentType: "INSTALLMENT", vehiclePrice: 15_000, desiredProfit: 0, downPayment: 2_000, termMonths: 48 },
    });
    await act(async () => { refuse(new Error("[CONVEX M(approvals:requestProfitApproval)] ArgumentValidationError: field vehicleId")); });
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(copy.failed);
    expect(button(copy.request).disabled).toBe(false);
  });
});

test("before the way to pay is chosen, the warning says only finance needs it", () => {
  answer(verdict("REQUIRED"));
  render(step(PRICED, { payment: null }));
  expect(screen.getByText(words("WizLowPriceFinance"))).toBeTruthy();
});

describe("whether the car is free (SCRUM-1132)", () => {
  const row = (name: RegExp) => button(name).textContent;
  const note = () => screen.queryByTestId("vehicle-picker-availability-note");

  test("the list follows the server's verdict, not the car's status", () => {
    saleServer.answers["vehicleAvailability:pickerAvailability"] = availability({ car_1: "HELD", car_3: "FREE" });
    render(step({}));
    expect(row(/Changan Eado EV/)).toContain("Held for a deal");
    expect(row(/Honda/)).not.toMatch(/Held|unverified/);
  });

  test.each([
    ["en", "HELD", "Held for a deal", "WizHeldNote"],
    ["ar", "HELD", "محجوزة لصفقة", "WizHeldNote"],
    ["en", "UNCERTAIN", "Availability unverified", "PickerAvailabilityNote"],
    ["ar", "UNCERTAIN", "تعذّر التحقق من إتاحتها", "PickerAvailabilityNote"],
  ] as const)("%s %s: it can be quoted, with the limit said", (locale, state, badge, text) => {
    stubs.locale = locale;
    saleServer.answers["vehicleAvailability:pickerAvailability"] = availability({ car_1: state });
    render(step({}));
    expect(row(/Changan Eado EV/)).toContain(badge);
    press(/Changan Eado EV/);
    expect(note()?.getAttribute("data-availability")).toBe(state);
    expect(note()?.textContent).toContain(words(text));
    expect(goOn().disabled).toBe(false);
  });

  test("an answer that is missing is unverified, a free car says nothing", () => {
    saleServer.answers["vehicleAvailability:pickerAvailability"] = () => undefined;
    render(step(PRICED));
    expect(note()?.getAttribute("data-availability")).toBe("UNCERTAIN");
    cleanup();
    saleServer.answers["vehicleAvailability:pickerAvailability"] = availability({});
    render(step(PRICED));
    expect(note()).toBeNull();
  });
});

describe("a car we do not have", () => {
  const SEED = { make: "Kia", model: "K5", year: 2022, color: "White", fuelType: "PETROL", transmission: "AUTOMATIC" };
  const form = () => screen.queryByTestId("source-car-form");
  const create = () => button(words("CreateAndSelectVehicle"));
  const fill = (label: TranslationKey, value: string) =>
    fireEvent.change(within(form()!).getByLabelText(new RegExp(`^${words(label)}`)), { target: { value } });
  function complete() {
    press("pick supplier");
    fill("SupplierCostLabel", "10000");
    fill("SellingPriceLabel", "12500");
  }
  function pending() {
    let done: (id: string) => void = () => {};
    saleServer.mutations["vehicles:createSourced"] = () => new Promise((resolve) => { done = resolve; });
    return (id: string) => act(async () => { done(id); });
  }

  test("a sold car can be sourced again: its details fill the form (SCRUM-746)", () => {
    render(step({}));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "CX-5" } });
    press(/Mazda/);
    expect(within(form()!).getByDisplayValue("Mazda")).toBeTruthy();
    expect(within(form()!).getByDisplayValue("2021")).toBeTruthy();
  });

  test("it needs a supplier, a cost and a price, and is then on the sale at that price", async () => {
    const done = pending();
    render(step({}, { seed: SEED }));
    expect(create().disabled).toBe(true);
    fill("SupplierCostLabel", "10000");
    fill("SellingPriceLabel", "12500");
    expect(create().disabled).toBe(true);
    press("pick supplier");
    expect(create().disabled).toBe(false);
    fireEvent.click(create());
    await done("car_new");
    expect(saleServer.to("vehicles:createSourced")).toEqual([
      expect.objectContaining({ orgId: "org_1", make: "Kia", model: "K5", sourcedSupplierId: "supplier_1", sourceCost: 10_000, sellingPrice: 12_500 }),
    ]);
    expect(held).toMatchObject({ vehicleId: "car_new", vehiclePrice: 12_500 });
  });

  test("several cars can be sourced, each with its own price", async () => {
    render(step({}, { seed: SEED }));
    for (const id of ["car_new_1", "car_new_2"]) {
      const done = pending();
      if (!form()) press(words("WizSourceCar"));
      if (!form()) press(words("WizAddCar"));
      fill("Make", "Kia");
      fill("Model", "K5");
      fill("Color", "White");
      complete();
      fireEvent.click(create());
      await done(id);
      if (id === "car_new_1") {
        press(words("WizAddCar"));
        press(words("WizSourceCar"));
      }
    }
    expect(held.vehicleItems).toEqual([
      expect.objectContaining({ vehicleId: "car_new_1", unitPrice: 12_500 }),
      expect.objectContaining({ vehicleId: "car_new_2", unitPrice: 12_500 }),
    ]);
  });

  test("a reply that comes after the form was closed adds nothing", async () => {
    const done = pending();
    render(step({}, { seed: SEED }));
    complete();
    fireEvent.click(create());
    press(words("BackToList"));
    await done("car_new");
    expect(held).toMatchObject({ vehicleId: "", vehiclePrice: 0 });
    expect(held.vehicleItems).toBeUndefined();
  });

  const TWO = [
    { vehicleId: "car_1" as Id<"vehicles">, unitPrice: 30_000 },
    { vehicleId: "car_2" as Id<"vehicles">, unitPrice: 10_000 },
  ];
  const removers = () => screen.getAllByRole<HTMLButtonElement>("button", { name: /^Remove: / });
  const sumOfCars = () => held.vehicleItems?.reduce((sum, line) => sum + line.unitPrice, 0);
  /** Fills and submits one open source form; the reply stays pending. */
  function send(open: HTMLElement, sellingPrice: string) {
    const scope = within(open);
    const write = (label: TranslationKey, value: string) =>
      fireEvent.change(scope.getByLabelText(new RegExp(`^${words(label)}`)), { target: { value } });
    write("Make", "Kia");
    write("Model", "K5");
    write("Color", "White");
    write("SupplierCostLabel", "8000");
    write("SellingPriceLabel", sellingPrice);
    fireEvent.click(scope.getByRole("button", { name: "pick supplier" }));
    fireEvent.click(scope.getByRole("button", { name: words("CreateAndSelectVehicle") }));
  }
  function addBySourcing(sellingPrice: string) {
    press(words("WizSourceCar"));
    send(form()!, sellingPrice);
  }

  test("rows cannot be added or removed while the request is in flight, the screen says why, and can afterwards", async () => {
    const done = pending();
    render(step({ vehicleItems: TWO }));
    expect(screen.queryByText(words("CreatingSourcingVehicle"))).toBeNull();
    addBySourcing("12000");
    expect(removers().map((remover) => remover.disabled)).toEqual([true, true]);
    fireEvent.click(removers()[1]);
    expect(removers()).toHaveLength(2);

    // Closing the form does not end the request: the list is back, and picking from it would add a row.
    press(words("BackToList"));
    press(/Honda/);
    expect(held.vehicleItems).toHaveLength(2);
    press("Cancel");
    expect(button(words("WizAddCar")).disabled).toBe(true);
    expect(button(words("WizSourceCar")).disabled).toBe(true);
    expect(removers().map((remover) => remover.disabled)).toEqual([true, true]);
    expect(screen.getByRole("status").textContent).toBe(words("CreatingSourcingVehicle"));

    await done("car_new");
    expect(button(words("WizAddCar")).disabled).toBe(false);
    expect(button(words("WizSourceCar")).disabled).toBe(false);
    expect(removers().map((remover) => remover.disabled)).toEqual([false, false]);
    expect(screen.queryByText(words("CreatingSourcingVehicle"))).toBeNull();
  });

  test("an empty row cannot be removed while a car is being sourced for it", async () => {
    const done = pending();
    render(step({ vehicleItems: [TWO[0], { vehicleId: "" as Id<"vehicles">, unitPrice: 0 }] }));
    addBySourcing("12000");
    press(words("BackToList"));
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    await done("car_new");
    expect(button("Cancel")).toBeTruthy();
    // Its form was closed: the car is in stock, not on this sale.
    expect(held.vehicleItems?.map((line) => line.vehicleId)).toEqual(["car_1", ""]);
  });

  test("after an attempted row removal and a price change, the shown and saved total is the sum of the cars", async () => {
    const done = pending();
    render(step({ vehicleItems: TWO }));
    addBySourcing("12000");
    fireEvent.click(removers()[0]);
    fireEvent.change(price(), { target: { value: "32000" } });
    await done("car_new");

    expect([price(0).value, price(1).value, price(2).value]).toEqual(["32000", "10000", "12000"]);
    expect(held.vehiclePrice).toBe(54_000);
    expect(sumOfCars()).toBe(54_000);
    expect(screen.getByTestId("cars-total").textContent).toContain("54,000");
  });

  test.each([[[0, 1]], [[1, 0]]])("two replies before one commit (order %j) both stay on their rows", async (order) => {
    const resolvers: ((id: string) => void)[] = [];
    saleServer.mutations["vehicles:createSourced"] = () => new Promise<string>((resolve) => { resolvers.push(resolve); });
    render(step({ vehicleItems: [TWO[0], { vehicleId: "" as Id<"vehicles">, unitPrice: 0 }] }));
    press(/^Change: /);
    const rows = () => screen.getAllByRole("region", { name: words("WizChooseCar") });
    fireEvent.click(within(rows()[0]).getByRole("button", { name: words("WizSourceCar") }));
    fireEvent.click(within(rows()[1]).getByRole("button", { name: words("WizSourceCar") }));
    send(within(rows()[0]).getByTestId("source-car-form"), "32000");
    send(within(rows()[1]).getByTestId("source-car-form"), "12000");
    expect(resolvers).toHaveLength(2);

    await act(async () => { for (const row of order) resolvers[row](`car_new_${row}`); });

    expect(held.vehicleItems).toEqual([
      expect.objectContaining({ vehicleId: "car_new_0", unitPrice: 32_000 }),
      expect.objectContaining({ vehicleId: "car_new_1", unitPrice: 12_000 }),
    ]);
    expect(held).toMatchObject({ vehicleId: "car_new_0", vehiclePrice: 44_000 });
  });

  test("the saved price is the sum of the cars even when the stored total disagrees", () => {
    render(step({ vehiclePrice: 1, vehicleItems: TWO }));
    expect(screen.getByTestId("cars-total").textContent).toContain("40,000");
    expect(held).toMatchObject({ vehicleId: "car_1", vehiclePrice: 40_000 });
  });

  describe("the form's late reply", () => {
    function submitted(onCreated: (line: unknown) => void) {
      const done = pending();
      const onPending = vi.fn();
      const element = (created: (line: unknown) => void) => (
        <SourceCarForm seed={SEED} onCreated={created} onPending={onPending} onCancel={vi.fn()} />
      );
      const view = render(element(onCreated));
      send(form()!, "10000");
      return { ...view, done, element, onPending };
    }

    test("goes to the callback of the latest render, not the one captured at submit", async () => {
      const atSubmit = vi.fn();
      const latest = vi.fn();
      const { rerender, element, done, onPending } = submitted(atSubmit);
      rerender(element(latest));
      await done("car_new");
      expect(atSubmit).not.toHaveBeenCalled();
      expect(latest).toHaveBeenCalledExactlyOnceWith({ vehicleId: "car_new", unitPrice: 10_000 });
      expect(onPending.mock.calls).toEqual([[1], [-1]]);
    });

    test("is ignored once the form has unmounted, and the request is still counted as over", async () => {
      const onCreated = vi.fn();
      const { unmount, done, onPending } = submitted(onCreated);
      unmount();
      await done("car_new");
      expect(onCreated).not.toHaveBeenCalled();
      expect(onPending.mock.calls).toEqual([[1], [-1]]);
    });
  });

  test("a refusal is told in the form, which keeps what was written", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    saleServer.mutations["vehicles:createSourced"] = () => Promise.reject(new Error("[CONVEX M(vehicles:createSourced)] ArgumentValidationError: field sourceCost"));
    render(step({}, { seed: SEED }));
    complete();
    await act(async () => fireEvent.click(create()));
    expect(screen.getByRole("alert").textContent).toBe(words("WizSourceFailed"));
    expect(within(form()!).getByDisplayValue("12500")).toBeTruthy();
  });
});
