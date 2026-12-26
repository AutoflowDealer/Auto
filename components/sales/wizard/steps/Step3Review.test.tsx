/**
 * SCRUM-609 — the review step is the last look before a quote is saved.
 *
 * F-03: it must show the figures the salesperson is committing to — the sale
 * price and the down payment — not only what the financier derives from them.
 * F-25: a financed quote whose down payment covers the whole sale price has no
 * financing left; the review must say so and refuse to generate, instead of
 * rendering negative figures behind an enabled button.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import type { Doc, Id } from "@/convex/_generated/dataModel";

const ORG = "org_1" as Id<"organizations">;
const VEHICLE = "vehicle_1" as Id<"vehicles">;
const COMPANY = "company_1" as Id<"financeCompanies">;

const stubs = vi.hoisted(() => ({
  saveQuote: vi.fn(async () => "quote_1"),
  orgSettings: null as null | { currency: string },
  cars: undefined as unknown[] | undefined,
  rules: [] as unknown[] | undefined,
}));

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({
  useOrg: () => ({ activeOrgId: ORG }),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (reference: never, args: unknown) => {
      if (args === "skip") return undefined;
      const name = getFunctionName(reference);
      if (name === "vehicles:listAll") {
        // SCRUM-689: the car lives only in the unfiltered list (as a held/sold car would).
        return (args as { status?: string }).status === undefined
          ? stubs.cars
          : [];
      }
      if (name === "finance:listCompanies") {
        return [
          {
            _id: COMPANY,
            orgId: ORG,
            name: "Bindar",
            adminFees: 250,
            commission: 0,
            profitRate: 5,
            insuranceRate: 0,
            gracePeriodMonths: 0,
            maxTermMonths: 84,
            includesCommissionInDebt: true,
          },
        ];
      }
      if (name === "documents:listRules") return stubs.rules;
      if (name === "orgSettings:get") return stubs.orgSettings;
      return null;
    },
    useMutation: () => stubs.saveQuote,
  };
});
vi.mock("../components/ReviewVehicleCard", () => ({
  default: ({ vehicle }: { vehicle: { make: string } }) => <div data-testid="review-vehicle">{vehicle.make}</div>,
}));
vi.mock("../components/ReviewCustomerCard", () => ({ default: () => null }));

import { Step3Review } from "./Step3Review";
import { useQuoteCompletionLock } from "./quoteCompletionLock";
import { OTHER_COMPANY_ID } from "../types";
import { fromStored, toStored } from "../saleDraft";

const customer = { _id: "customer_1", firstName: "QA", lastName: "TEST" } as unknown as Doc<"customers">;

const onStep = vi.fn();
type Unfinished = ComponentProps<typeof Step3Review>["unfinished"];

function ReviewWithLock(props: Omit<ComponentProps<typeof Step3Review>, "submission">) {
  const submission = useQuoteCompletionLock<"QUOTE">();
  return <Step3Review {...props} submission={submission} />;
}

function renderReview(
  downPayment: number,
  selectedCompanyId: string = COMPANY,
  price = { vehiclePrice: 11_100, desiredProfit: 500 },
  unfinished: Unfinished = null
) {
  return render(
    <ReviewWithLock
      canChangePayment
      paymentType="INSTALLMENT"
      wizardData={{
        vehicleId: VEHICLE,
        ...price,
        downPayment,
        termMonths: 48,
        selectedCompanyId,
        manualProfitRate: 5,
        manualExecutionFees: 250,
        customerStatuses: [],
      }}
      selectedCustomer={customer}
      unfinished={unfinished}
      onStep={onStep}
      onBack={vi.fn()}
      onSuccess={vi.fn()}
    />
  );
}

const kia = { _id: VEHICLE, orgId: ORG, make: "Kia", model: "K5", year: 2022, sellingPrice: 11_100 };

beforeEach(() => {
  stubs.cars = [kia];
});

afterEach(() => {
  cleanup();
  onStep.mockClear();
  stubs.saveQuote.mockClear();
  stubs.orgSettings = null;
  stubs.rules = [];
});

describe("Step3Review — committed deal terms (SCRUM-609 F-03)", () => {
  test("each correction returns to its step without generating a quote", () => {
    renderReview(3_000);
    for (const name of ["WizReviewCar", "WizReviewPayment", "WizReviewCustomer"]) {
      fireEvent.click(screen.getByRole("button", { name }));
    }
    expect(onStep.mock.calls).toEqual([[1], [2], [3]]);
    expect(stubs.saveQuote).not.toHaveBeenCalled();
  });

  test("shows the sale price and the down payment of a financed quote", () => {
    renderReview(3_000);

    const terms = screen.getByTestId("review-deal-terms");
    expect(within(terms).getByText("SalePrice")).toBeTruthy();
    expect(within(terms).getByText(/^11,600\sJOD$/)).toBeTruthy();
    expect(within(terms).getByText("DownPayment")).toBeTruthy();
    expect(within(terms).getByText(/^3,000\sJOD$/)).toBeTruthy();
  });

  test("labels every amount with the organization's currency, not a hard-coded JOD", () => {
    stubs.orgSettings = { currency: "SAR" };
    renderReview(3_000);

    const terms = screen.getByTestId("review-deal-terms");
    expect(within(terms).getAllByText(/SAR/)).toHaveLength(2);
    expect(screen.queryByText(/JOD/)).toBeNull();
  });
});

describe("Step3Review — your profit (SCRUM-1255)", () => {
  test("a fresh quote shows the profit the salesperson typed", () => {
    renderReview(3_000, COMPANY, { vehiclePrice: 30_000, desiredProfit: 2_000 });
    expect(screen.getByText("YourProfit").nextElementSibling?.textContent).toMatch(/^2,000\sJOD$/);
  });

  test("a resumed draft, its profit already inside the price, claims no profit of zero", () => {
    const resumed = toStored(fromStored({ vehicleId: VEHICLE, vehiclePrice: 30_000, desiredProfit: 2_000, downPayment: 3_000, termMonths: 48 }));
    renderReview(3_000, COMPANY, { vehiclePrice: resumed.vehiclePrice, desiredProfit: resumed.desiredProfit });
    expect(within(screen.getByTestId("review-deal-terms")).getByText(/^32,000\sJOD$/)).toBeTruthy();
    expect(screen.getByText("FinanceCompanyProfit")).toBeTruthy();
    expect(screen.queryByText("YourProfit")).toBeNull();
  });
});

describe("Step3Review — vehicle lookup (SCRUM-689)", () => {
  test("a missing single car requires correction before saving", () => {
    stubs.cars = [];
    renderReview(3_000);
    expect(screen.getByRole("alert").textContent).toContain("WizReviewCarsMissing");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "GenerateQuote" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "WizReviewCar" }));
    expect(onStep).toHaveBeenCalledWith(1);
    expect(stubs.saveQuote).not.toHaveBeenCalled();
  });

  test("cash review needs every car, then retries with the same reviewed lines and total", async () => {
    const other = { ...kia, _id: "vehicle_2", model: "Rio" };
    const vehicleItems = [{ vehicleId: VEHICLE, unitPrice: 15_000 }, { vehicleId: other._id, unitPrice: 21_500 }];
    const onSuccess = vi.fn();
    const review = () => (
      <ReviewWithLock
        canChangePayment={false}
        paymentType="CASH"
        wizardData={{ vehicleId: VEHICLE, vehicleItems, vehiclePrice: 36_500, customerStatuses: [] }}
        selectedCustomer={customer}
        unfinished={null}
        onStep={onStep}
        onBack={vi.fn()}
        onSuccess={onSuccess}
      />
    );
    const generate = () => screen.getByRole<HTMLButtonElement>("button", { name: "GenerateQuote" });
    stubs.cars = undefined;
    const { rerender } = render(review());
    expect(generate().disabled).toBe(true);
    expect(screen.getByText("WizChecking")).toBeTruthy();
    expect(screen.queryByText(/^Vehicle \(/)).toBeNull();
    stubs.cars = [kia];
    rerender(review());
    expect(generate().disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("WizReviewCarsMissing");
    expect(screen.queryByText(/^15,000\sJOD$/)).toBeNull();
    expect(stubs.saveQuote).not.toHaveBeenCalled();

    stubs.cars = [other, kia];
    rerender(review());
    expect(screen.getByText(/^15,000\sJOD$/)).toBeTruthy();
    expect(screen.getByText(/^21,500\sJOD$/)).toBeTruthy();
    expect(screen.getByText(/^36,500\sJOD$/)).toBeTruthy();
    stubs.saveQuote.mockRejectedValueOnce(new Error("refused"));
    fireEvent.click(generate());
    await waitFor(() => expect(generate().disabled).toBe(false));
    expect(onSuccess).not.toHaveBeenCalled();
    fireEvent.click(generate());
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(stubs.saveQuote).toHaveBeenCalledTimes(2);
    expect(stubs.saveQuote).toHaveBeenNthCalledWith(2, expect.objectContaining({ vehicleItems, vehiclePrice: 36_500 }));
    expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({
      selectedVehicles: [{ vehicle: kia, unitPrice: 15_000 }, { vehicle: other, unitPrice: 21_500 }],
    }));
  });

  test("resolves the quoted car from the whole stock, not a per-status list", () => {
    renderReview(3_000);
    expect(screen.getByTestId("review-vehicle").textContent).toBe("Kia");
  });
});

describe("Step3Review — required documents (SCRUM-628 F-08)", () => {
  test("a finance company with no required documents says so instead of an empty box", () => {
    renderReview(3_000);

    expect(screen.getByText("RequiredDocuments")).toBeTruthy();
    expect(screen.getByText("NoRequiredDocuments")).toBeTruthy();
  });

  test("while the rules load it says so, never that nothing is required", () => {
    stubs.rules = undefined;
    renderReview(3_000);

    expect(screen.getByText("Loading")).toBeTruthy();
    expect(screen.queryByText("NoRequiredDocuments")).toBeNull();
  });

  const RULES = [
    { _id: "rule_org", documentName: "QA National ID", isRequired: true },
    { _id: "rule_co", companyId: COMPANY, documentName: "QA Bindar Form", isRequired: true },
    { _id: "rule_other_co", companyId: "company_2", documentName: "QA Rival Form", isRequired: true },
  ];

  test("a finance company lists its own and org-wide documents, each once", () => {
    stubs.rules = RULES;
    renderReview(3_000);

    expect(screen.getAllByText("QA National ID")).toHaveLength(1);
    expect(screen.getAllByText("QA Bindar Form")).toHaveLength(1);
    expect(screen.queryByText("QA Rival Form")).toBeNull();
    expect(screen.getAllByText("RequiredDocuments")).toHaveLength(1);
  });

  /**
   * Review (Codex, d6289db7): with the duplicate list gone, the one that remained
   * printed the raw Arabic name in an English review and no required marker.
   */
  test("an English review translates seeded names and marks only required documents", () => {
    stubs.rules = [
      { _id: "rule_id", documentName: "هوية/كفيل انثى", isRequired: true },
      { _id: "rule_opt", companyId: COMPANY, documentName: "QA Optional Form", isRequired: false },
    ];
    renderReview(3_000);

    expect(screen.getByText("ID / Female Guarantor")).toBeTruthy();
    expect(screen.queryByText("هوية/كفيل انثى")).toBeNull();
    const markers = screen.getAllByTestId("doc-required-marker");
    expect(markers).toHaveLength(1);
    expect(markers[0].parentElement?.textContent).toContain("ID / Female Guarantor");
  });

  test("the Other provider still lists the org-wide documents every deal needs", () => {
    stubs.rules = RULES;
    renderReview(3_000, OTHER_COMPANY_ID);

    expect(screen.getAllByText("QA National ID")).toHaveLength(1);
    expect(screen.queryByText("QA Bindar Form")).toBeNull();
    expect(screen.queryByText("NoRequiredDocuments")).toBeNull();
  });
});

describe("Step3Review — a sale that is not ready (SCRUM-1255 D4)", () => {
  const generate = () => screen.getByRole("button", { name: /GenerateQuote/ }) as HTMLButtonElement;

  test("names what is missing, leads to its step, and generates nothing", () => {
    renderReview(3_000, COMPANY, undefined, { step: 2, blocker: { kind: "blocked", reason: "APPROVAL_NEEDED" } });
    expect(screen.getByRole("alert").textContent).toContain("WizApprovalNeeded");
    expect(generate().disabled).toBe(true);
    fireEvent.click(generate());
    expect(stubs.saveQuote).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "WizGoToStep" }));
    expect(onStep).toHaveBeenCalledWith(2);
  });

  test("a check still running refuses too, without calling it a mistake", () => {
    renderReview(3_000, COMPANY, undefined, { step: 2, blocker: { kind: "pending" } });
    expect(generate().disabled).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Step3Review — down payment covering the price (SCRUM-609 F-25)", () => {
  test("refuses to generate and shows no negative financing", () => {
    renderReview(15_000);

    const generate = screen.getByRole("button", { name: /GenerateQuote/ });
    expect((generate as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("DownPaymentMustBeBelowPrice");
    expect(screen.queryByText(/-\d/)).toBeNull();

    fireEvent.click(generate);
    expect(stubs.saveQuote).not.toHaveBeenCalled();
  });

  test("a down payment equal to the price is refused the same way", () => {
    renderReview(11_600);

    expect((screen.getByRole("button", { name: /GenerateQuote/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  test("a down payment below the price still generates", async () => {
    renderReview(3_000);

    const generate = screen.getByRole("button", { name: /GenerateQuote/ });
    expect((generate as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(generate);
    await waitFor(() => expect(stubs.saveQuote).toHaveBeenCalledTimes(1));
  });
});
