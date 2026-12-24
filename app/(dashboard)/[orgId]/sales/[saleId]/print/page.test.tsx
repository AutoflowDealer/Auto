/**
 * SCRUM-258: the contract's totals come ONLY from `sales.getBillOfSaleEconomics`. The sale row
 * here carries deliberately wrong `loanAmount` / `downPayment` / `apr` / `termMonths` /
 * `tradeInValue`; none of them may reach the page. When the query has nothing authoritative (or
 * throws) there is no paper, the page says why, and the print button is disabled.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ConvexError } from "convex/values";

const stubs = vi.hoisted(() => ({
  sale: undefined as unknown,
  saleThrows: null as unknown,
  economics: undefined as unknown,
  economicsThrows: false,
  membership: undefined as unknown,
  settings: undefined as unknown,
  logoUrl: undefined as unknown,
  orgs: undefined as unknown,
  asked: [] as string[],
  router: { back: vi.fn(), push: vi.fn() },
  /** When set, `t` resolves against the REAL dictionaries for `locale`; otherwise it echoes the key. */
  real: false,
  locale: "en" as "en" | "ar",
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (reference: never, args: unknown) => {
      if (args === "skip") return undefined;
      const name = getFunctionName(reference);
      stubs.asked.push(name);
      if (name === "memberships:getMyMembership") return stubs.membership;
      if (name === "orgSettings:getLogoUrl") return stubs.logoUrl;
      if (name === "organizations:listMine") return stubs.orgs;
      if (name === "sales:get") {
        if (stubs.saleThrows) throw stubs.saleThrows;
        return stubs.sale;
      }
      if (name === "sales:getBillOfSaleEconomics") {
        if (stubs.economicsThrows) throw new Error("Could not find public function");
        return stubs.economics;
      }
      return undefined;
    },
  };
});
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org1", saleId: "sale1" }),
  useRouter: () => stubs.router,
}));
vi.mock("@/components/providers/LanguageProvider", async () => {
  const { dictionaries } = await import("@/lib/i18n/dictionaries");
  return {
    useLanguage: () => ({
      t: (key: string) => {
        if (!stubs.real) return key;
        const table = dictionaries[stubs.locale] as Record<string, string>;
        return table[key] || (dictionaries.en as Record<string, string>)[key] || key;
      },
      isRtl: stubs.locale === "ar",
      locale: stubs.locale,
    }),
  };
});
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/hooks/useOrgSettings", () => ({ useOrgSettings: () => stubs.settings }));

import { withSign } from "@/components/sales/SaleContractPaper";
import { dictionaries } from "@/lib/i18n/dictionaries";
import SaleContractPage from "./page";

const sale = (financingType: "CASH" | "FINANCED") => ({
  _id: "sale1",
  status: "COMPLETED",
  financingType,
  saleDate: 1_700_000_000_000,
  salePrice: 13_000,
  dealerFees: 100,
  taxAmount: 50,
  warrantySold: 0,
  gapSold: 0,
  // Caller-supplied values that must never be printed.
  loanAmount: 111_111,
  downPayment: 222_222,
  apr: 77,
  termMonths: 99,
  tradeInValue: 333_333,
  vehicle: {
    make: "Kia", model: "Sportage", year: 2024, trim: "", vin: "VIN1", color: "Blue", mileage: 10, fuelType: "Gas",
  },
  customer: { firstName: "Buyer", lastName: "One" },
  salesperson: { name: "Rep" },
});

const cash = (over: Record<string, unknown>) => ({
  kind: "CASH", currency: "JOD", vehicle: 13_000, taxes: 50, dealerFees: 100, warranty: 0, gap: 0,
  vehicleSettledWithSupplier: false, totalBilled: 13_150, tradeInCredit: 0, depositsApplied: 0, balanceDue: 13_150, ...over,
});

const financedEconomics = {
  kind: "FINANCED", currency: "JOD", vehiclePrice: 20_000, downPayment: 5_000, executionFees: 150,
  capitalisedCommission: 400, amountFinanced: 15_550, termMonths: 48, flatAnnualProfitRatePercent: 6.5,
};

beforeEach(() => {
  stubs.sale = undefined;
  stubs.saleThrows = null;
  stubs.economics = undefined;
  stubs.economicsThrows = false;
  stubs.membership = { permissions: ["view:sales"] };
  stubs.settings = { dealershipName: "Test Motors", currencySymbol: "JD" };
  stubs.logoUrl = null;
  stubs.orgs = undefined;
  stubs.asked = [];
  stubs.real = false;
  stubs.locale = "en";
  stubs.router.back.mockClear();
  stubs.router.push.mockClear();
});
afterEach(cleanup);

/** Intl separates the currency code with a no-break space; compare with a plain one. */
const textOf = (container: HTMLElement) => (container.textContent ?? "").replace(/\u00a0/g, " ");
const printButton = () => screen.getByRole("button", { name: /ContractPrint/ }) as HTMLButtonElement;
const paper = (container: HTMLElement) => container.querySelector("#printable-area");
const paymentNote = (container: HTMLElement) => container.querySelector("[data-payment-note]")?.textContent ?? "";

/** No contract, no figure of the sale, and nothing to print. */
function expectNoPaper(container: HTMLElement) {
  expect(paper(container)).toBeNull();
  expect(textOf(container)).not.toMatch(/13,000|13,150|111,111|222,222|333,333/);
  expect(printButton().disabled).toBe(true);
}

describe("sale contract: the amounts", () => {
  test("CASH: a consigned direct-to-supplier sale labels the car as paid to the supplier and bills 0 for it", () => {
    stubs.sale = sale("CASH");
    stubs.economics = cash({ vehicle: 0, vehicleSettledWithSupplier: true, totalBilled: 150, balanceDue: 150 });
    const { container } = render(<SaleContractPage />);
    expect(screen.getByText("VehiclePaidToSupplier")).toBeTruthy();
    expect(screen.queryByText("SalePrice")).toBeNull();
    const text = textOf(container);
    expect(text).toContain("JOD 0.000");
    // The sale row's own salePrice (13,000) is not a billed figure here and must not appear.
    expect(text).not.toContain("13,000");
  });

  test("CASH: warranty and GAP rows appear only when billed", () => {
    stubs.sale = sale("CASH");
    stubs.economics = cash({ warranty: 400, gap: 0, totalBilled: 13_550, balanceDue: 13_550 });
    render(<SaleContractPage />);
    expect(screen.getByText("ExtendedWarranty")).toBeTruthy();
    expect(screen.queryByText("GAPInsurance")).toBeNull();
  });

  test("a currency whose decimal scale is unknown is never printed at a guessed scale", () => {
    stubs.sale = sale("CASH");
    stubs.economics = cash({ currency: "XXX" });
    const { container } = render(<SaleContractPage />);
    expect(screen.getByText("ContractFigures")).toBeTruthy();
    expectNoPaper(container);
  });

  test("CASH: states the ledger figures and never the sale row's caller-supplied ones", () => {
    stubs.sale = sale("CASH");
    stubs.economics = cash({ totalBilled: 13_150, tradeInCredit: 2_000, depositsApplied: 500, balanceDue: 10_650 });
    const { container } = render(<SaleContractPage />);
    const text = textOf(container);
    expect(screen.getByText("BalanceDue")).toBeTruthy();
    // Three decimals: JOD. Every amount is rendered in economics.currency, not the org symbol.
    expect(text).toContain("JOD 13,150.000");
    expect(text).toContain("\u2212JOD 2,000.000");
    expect(text).toContain("\u2212JOD 500.000");
    expect(text).toContain("JOD 10,650.000");
    expect(text).not.toContain("JD");
    for (const lie of ["111,111", "222,222", "333,333", "77"]) expect(text).not.toContain(lie);
    expect(text).not.toMatch(/APR/i);
    expect(printButton().disabled).toBe(false);
  });

  test("CASH: a zero trade-in and zero deposits print no credit rows", () => {
    stubs.sale = sale("CASH");
    stubs.economics = cash({});
    render(<SaleContractPage />);
    expect(screen.getByText("BalanceDue")).toBeTruthy();
    expect(screen.queryByText("TradeInCredit")).toBeNull();
    expect(screen.queryByText("DepositsApplied")).toBeNull();
  });

  test("FINANCED: states the priced snapshot arithmetic and the flat annual profit rate, never APR", () => {
    stubs.sale = sale("FINANCED");
    stubs.economics = {
      kind: "FINANCED", currency: "JOD", vehiclePrice: 12_000, downPayment: 1_000, executionFees: 120,
      capitalisedCommission: 30, amountFinanced: 11_150, termMonths: 48, flatAnnualProfitRatePercent: 5,
    };
    const { container } = render(<SaleContractPage />);
    const text = textOf(container);
    expect(screen.getByText("AmountFinanced")).toBeTruthy();
    for (const figure of ["JOD 12,000.000", "\u2212JOD 1,000.000", "+JOD 120.000", "+JOD 30.000", "JOD 11,150.000", "48", "5%"]) {
      expect(text).toContain(figure);
    }
    for (const lie of ["111,111", "222,222", "333,333", "99"]) expect(text).not.toContain(lie);
    expect(text).not.toMatch(/APR/i);
    expect(printButton().disabled).toBe(false);
  });

  test("FINANCED: a rate the quote never stated prints 'not stated', never 0%", () => {
    stubs.sale = sale("FINANCED");
    stubs.economics = {
      kind: "FINANCED", currency: "JOD", vehiclePrice: 12_000, downPayment: 0, executionFees: 0,
      capitalisedCommission: 0, amountFinanced: 12_000, termMonths: 48, flatAnnualProfitRatePercent: null,
    };
    const { container } = render(<SaleContractPage />);
    expect(container.textContent).toContain("RateNotStated");
    expect(container.textContent).not.toContain("0%");
    expect(screen.queryByText("CapitalisedCommission")).toBeNull();
  });

  test.each(["en", "ar"] as const)("the taxes label (%s) names no currency: the contract may be in another one", (locale) => {
    stubs.real = true;
    stubs.locale = locale;
    stubs.sale = sale("CASH");
    stubs.economics = cash({ currency: "USD" });
    const { container } = render(<SaleContractPage />);
    expect(paper(container)?.textContent).not.toMatch(/JOD|دينار/);
  });
});

describe("sale contract: when there is none", () => {
  test("figures the server will not state: says so, shows none, and printing is off", () => {
    stubs.sale = sale("FINANCED");
    stubs.economics = { kind: "UNAVAILABLE", reason: "NO_PRICING_SNAPSHOT" };
    const { container } = render(<SaleContractPage />);
    expect(screen.getByRole("alert").textContent).toContain("ContractFigures");
    expectNoPaper(container);
  });

  test("figures refused because the sale is not complete: that is the reason given", () => {
    stubs.sale = sale("CASH");
    stubs.economics = { kind: "UNAVAILABLE", reason: "NOT_COMPLETED" };
    const { container } = render(<SaleContractPage />);
    expect(screen.getByRole("alert").textContent).toContain("ContractPending");
    expectNoPaper(container);
  });

  test.each([
    ["PENDING", "ContractPending"],
    ["CANCELLED", "ContractCancelled"],
  ])("a %s sale has no contract, whatever the figures say", (status, words) => {
    stubs.sale = { ...sale("CASH"), status };
    stubs.economics = cash({});
    const { container } = render(<SaleContractPage />);
    expect(screen.getByRole("alert").textContent).toContain(words);
    expectNoPaper(container);
  });

  test.each(["vehicle", "customer"])("a sale whose %s is no longer on record has no contract", (missing) => {
    stubs.sale = { ...sale("CASH"), [missing]: null };
    stubs.economics = cash({});
    const { container } = render(<SaleContractPage />);
    expect(screen.getByRole("alert").textContent).toContain("ContractParties");
    expectNoPaper(container);
  });

  test("the economics query throwing says it failed, not a crash, and trying again asks again", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    stubs.sale = sale("CASH");
    stubs.economicsThrows = true;
    const { container } = render(<SaleContractPage />);
    expect(screen.getByRole("alert").textContent).toContain("ContractFailed");
    expectNoPaper(container);

    stubs.economicsThrows = false;
    stubs.economics = cash({});
    fireEvent.click(screen.getByRole("button", { name: "WorkRetry" }));
    expect(paper(container)).not.toBeNull();
    expect(printButton().disabled).toBe(false);
    consoleError.mockRestore();
  });

  test.each([
    ["SALE_NOT_FOUND", "ContractGone"],
    ["FORBIDDEN", "ContractNoAccess"],
  ])("a sale the server answers with %s is said as it is, with nothing to try again", (code, words) => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    stubs.saleThrows = new ConvexError({ code });
    const { container } = render(<SaleContractPage />);
    expect(screen.getByRole("alert").textContent).toContain(words);
    expect(screen.queryByRole("button", { name: "WorkRetry" })).toBeNull();
    expectNoPaper(container);
    consoleError.mockRestore();
  });

  test("a person who may not see sales: the sale and its figures are not even asked for", () => {
    stubs.membership = { permissions: ["view:vehicles"] };
    stubs.sale = sale("CASH");
    stubs.economics = cash({});
    const { container } = render(<SaleContractPage />);
    expect(screen.getByRole("alert").textContent).toContain("ContractNoAccess");
    expect(stubs.asked.filter((name) => name.startsWith("sales:"))).toEqual([]);
    expectNoPaper(container);
  });
});

describe("sale contract: while something is still on its way", () => {
  const PENDING: [string, () => void][] = [
    ["the person's permissions", () => { stubs.membership = undefined; }],
    ["the sale", () => { stubs.sale = undefined; }],
    ["the figures", () => { stubs.economics = undefined; }],
    ["the seller's settings", () => { stubs.settings = undefined; }],
    ["the logo", () => { stubs.logoUrl = undefined; }],
    ["the organisation's name, when settings have none", () => { stubs.settings = null; }],
  ];
  test.each(PENDING)("%s: getting ready, printing off, and no reason claimed", (_what, hold) => {
    stubs.sale = sale("CASH");
    stubs.economics = cash({});
    hold();
    const { container } = render(<SaleContractPage />);
    expect(screen.getByRole("status").textContent).toContain("ContractLoading");
    expect(screen.queryByRole("alert")).toBeNull();
    expectNoPaper(container);
  });
});

describe("sale contract: whose paper it is, and the bar over it", () => {
  test("a role that may not read settings gets the organisation's own name as the seller, never the app's", () => {
    stubs.settings = null;
    stubs.orgs = [{ _id: "org2", name: "Other Cars" }, { _id: "org1", name: "Petra Cars" }];
    stubs.sale = sale("CASH");
    stubs.economics = cash({});
    const { container } = render(<SaleContractPage />);
    expect(paper(container)?.textContent).toContain("Petra Cars");
    expect(paper(container)?.textContent).not.toMatch(/AutoFlow|Other Cars/);
  });

  test("the seller is the registered company when there is one, with the trade name under it", () => {
    stubs.settings = { dealershipName: "Test Motors", legalCompanyName: "Test Motors Trading LLC" };
    stubs.sale = sale("CASH");
    stubs.economics = cash({});
    const { container } = render(<SaleContractPage />);
    expect(paper(container)?.querySelector("dl")?.textContent).toContain("Test Motors Trading LLC");
    expect(paper(container)?.querySelector("header")?.textContent).toContain("Test Motors");
  });

  test("print prints; back goes back, or to the sales list in a tab opened for the contract", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const length = vi.spyOn(window.history, "length", "get").mockReturnValue(1);
    stubs.sale = sale("CASH");
    stubs.economics = cash({});
    render(<SaleContractPage />);
    fireEvent.click(printButton());
    expect(print).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(stubs.router.push).toHaveBeenCalledWith("/org1/sales/sales");
    expect(stubs.router.back).not.toHaveBeenCalled();
    length.mockReturnValue(2);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(stubs.router.back).toHaveBeenCalledTimes(1);
    length.mockRestore();
    print.mockRestore();
  });
});

describe("SCRUM-258 R2: bidi-safe, localised totals", () => {
  test("every totals amount is ONE left-to-right unit and a deduction leads with U+2212", () => {
    stubs.sale = sale("CASH");
    stubs.economics = cash({ totalBilled: 13_150, tradeInCredit: 2_000, depositsApplied: 500, balanceDue: 10_650 });
    const { container } = render(<SaleContractPage />);
    const cells = Array.from(container.querySelectorAll<HTMLElement>("#printable-area table td.text-end"));
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) {
      const unit = cell.querySelector('[dir="ltr"]');
      expect(unit, `amount "${cell.textContent}" is not isolated`).not.toBeNull();
      // The whole cell content is inside the isolate: no sign or digit left outside it.
      expect(unit!.textContent).toBe(cell.textContent);
    }
    const deductions = cells.map((c) => c.textContent ?? "").filter((x) => /2,000|500\.000/.test(x));
    expect(deductions.length).toBe(2);
    for (const text of deductions) {
      expect(text.startsWith("\u2212")).toBe(true);
      expect(text).not.toContain("-");
    }
    // The label column starts at the reading edge: logical alignment, no physical left/right.
    expect(container.querySelector("#printable-area table th.text-start")).not.toBeNull();
    const totalsTable = cells[0].closest("table")!;
    expect(totalsTable.className).toContain("text-start");
    expect(totalsTable.className).not.toContain("text-left");
    expect(totalsTable.querySelector(".text-right")).toBeNull();
  });

  // Arabic puts the currency left of the figure: a sign before the whole text sits beside the currency.
  test("in Arabic the sign is right before the digits, isolated with them so the currency keeps its side", () => {
    stubs.real = true;
    stubs.locale = "ar";
    stubs.sale = sale("CASH");
    stubs.economics = cash({ tradeInCredit: 2_000, balanceDue: 11_150 });
    const { container } = render(<SaleContractPage />);
    const amounts = Array.from(container.querySelectorAll("#printable-area table td")).map((cell) => cell.textContent ?? "");
    expect(amounts.filter((text) => text.includes("\u2212"))).toEqual([expect.stringContaining("\u2066\u22122,000.000\u2069")]);
  });

  test.each([
    ["en", "CASH", "Cash"],
    ["ar", "CASH", "نقدي"],
    ["en", "FINANCED", "Financed"],
    ["ar", "FINANCED", "تقسيط"],
  ] as const)("the payment note (%s, %s) shows the translated payment method, never the raw enum", (locale, type, label) => {
    stubs.real = true;
    stubs.locale = locale;
    stubs.sale = sale(type);
    stubs.economics = type === "CASH" ? cash({}) : financedEconomics;
    const { container } = render(<SaleContractPage />);
    expect(paymentNote(container)).toContain(label);
    expect(paymentNote(container)).not.toContain(type);
  });

  test("an unknown financing type prints a dash, never the raw value", () => {
    stubs.real = true;
    stubs.sale = { ...sale("CASH"), financingType: "BARTER" };
    stubs.economics = cash({});
    const { container } = render(<SaleContractPage />);
    expect(paymentNote(container)).toContain("—");
    expect(paymentNote(container)).not.toContain("BARTER");
  });

  test("the Arabic note states the term as label: value, with no plural-agreement noun", () => {
    stubs.real = true;
    stubs.locale = "ar";
    stubs.sale = sale("FINANCED");
    stubs.economics = financedEconomics;
    const { container } = render(<SaleContractPage />);
    expect(paymentNote(container)).toContain("مدة التمويل (بالأشهر)");
    expect(paymentNote(container)).not.toContain("أشهر •");
    expect(paymentNote(container)).not.toContain("48 أشهر");
  });

  test.each(["en", "ar"] as const)("FINANCED note (%s): the rate and the term sit inside dir=ltr", (locale) => {
    stubs.real = true;
    stubs.locale = locale;
    stubs.sale = sale("FINANCED");
    stubs.economics = financedEconomics;
    const { container } = render(<SaleContractPage />);
    const isolated = Array.from(container.querySelectorAll('[dir="ltr"]')).map((el) => el.textContent);
    expect(isolated).toContain("6.5%");
    expect(isolated).toContain("48");
  });
});

test("a browser that writes Arabic digits keeps the sign too", () => {
  expect(withSign("٦٬٠٠٠٫٠٠٠ د.أ", "-", true)).toBe("\u2066\u2212٦٬٠٠٠٫٠٠٠\u2069 د.أ");
  expect(withSign("٥ د.أ", "+", true)).toBe("\u2066+٥\u2069 د.أ");
});

test("the terms keep who says what: the buyer the receipt and the missing warranty, the seller the odometer", () => {
  expect(dictionaries.en.PaperTermBuyer).toMatch(/^The undersigned buyer acknowledges receipt of this contract and understands that there is no guarantee or warranty/);
  expect(dictionaries.en.PaperTermCondition).toContain('"AS IS"');
  expect(dictionaries.en.PaperTermOdometer).toMatch(/^The seller certifies .*unless indicated otherwise\.$/);
  expect(dictionaries.ar.PaperTermBuyer).toMatch(/^يُقرّ المشتري الموقّع أدناه باستلام هذا العقد، ويفهم أنه لا يوجد ضمان أو كفالة/);
  expect(dictionaries.ar.PaperTermCondition).toContain('"كما هي"');
  expect(dictionaries.ar.PaperTermOdometer).toMatch(/^يُقرّ البائع .*ما لم يُشر إلى خلاف ذلك\.$/);
});
