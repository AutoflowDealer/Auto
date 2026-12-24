/** The papers that are saved as a file (SCRUM-1207): quote, quick price sheet and receipt. */
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const stubs = vi.hoisted(() => ({
  locale: "en" as "en" | "ar",
  voucher: null as unknown,
  settings: { dealershipName: "Test Motors", currency: "JOD", currencySymbol: "JD" } as Record<string, unknown>,
  download: vi.fn(async () => true),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (reference: never, args: unknown) => {
      if (args === "skip") return undefined;
      const name = getFunctionName(reference);
      if (name === "paymentVouchers:getByDeposit") return stubs.voucher;
      return name === "orgSettings:getLogoUrl" ? null : undefined;
    },
  };
});
vi.mock("@/components/providers/LanguageProvider", async () => {
  const { dictionaries } = await import("@/lib/i18n/dictionaries");
  return {
    useLanguage: () => ({
      t: (key: string) => (dictionaries[stubs.locale] as Record<string, string>)[key] ?? key,
      isRtl: stubs.locale === "ar",
      locale: stubs.locale,
    }),
  };
});
vi.mock("@/hooks/useOrgSettings", () => ({ useOrgSettings: () => stubs.settings }));
vi.mock("@/lib/htmlToPdf", () => ({ downloadElementAsPdf: stubs.download }));

import { DepositReceiptVouchers } from "@/components/deposits/DepositReceiptVouchers";
import { LeadPriceSheet } from "@/components/leads/LeadPriceSheet";
import { QuotePrintTemplate } from "@/components/sales/QuotePrintTemplate";
import type { Id } from "@/convex/_generated/dataModel";

type QuoteProps = ComponentProps<typeof QuotePrintTemplate>;

beforeEach(() => {
  stubs.locale = "en";
  stubs.voucher = null;
  stubs.download.mockClear();
});
afterEach(cleanup);

const textOf = (selector: string) => (document.querySelector(selector)?.textContent ?? "").replace(/\u00a0/g, " ");

describe("the quote", () => {
  /** A car as the sales wizard holds it: with what the dealer paid, which no customer may read. */
  const car = {
    _id: "v1", make: "Toyota", model: "Camry", year: 2024, trim: "GLE", vin: "JTNB11HK103456789", mileage: 0,
    fuelType: "Hybrid", purchasePrice: 17_777, totalCost: 18_888, minimumPrice: 19_999, notes: "",
  };
  const quote = (over: Record<string, unknown> = {}) =>
    render(
      <QuotePrintTemplate
        {...({
          paymentType: "CASH", wizardData: {}, selectedVehicle: car,
          selectedCustomer: { firstName: "Omar", lastName: "Haddad" },
          selectedResult: { totalFinancedAmount: 24_500 }, dateStr: "24 Dec 2026",
          orgBranding: { name: "Test Motors" }, ...over,
        } as unknown as QuoteProps)}
      />,
    );
  const text = () => textOf("#pdf-quote-content");

  test("says whose it is, for whom, which car and the total, and nothing the dealer keeps to themselves", () => {
    quote();
    for (const words of ["Test Motors", "To: Omar Haddad", "24 Dec 2026", "Toyota Camry GLE", "JTNB11HK103456789", "Total price", "24,500"]) {
      expect(text()).toContain(words);
    }
    expect(text()).not.toMatch(/17,?777|18,?888|19,?999/);
  });

  test("goes to the name written for it, when there is one", () => {
    quote({ selectedResult: { recipientName: "Petra Trading", totalFinancedAmount: 24_500 } });
    expect(text()).toContain("To: Petra Trading");
    expect(text()).not.toContain("Omar");
  });

  test("an instalment quote names its amount as what is financed, not as the price", () => {
    quote({ paymentType: "INSTALLMENT" });
    expect(text()).toContain("Amount financed");
    expect(text()).not.toContain("Total price");
  });

  test("an amount that is not known is said to be so, never zero", () => {
    quote({ selectedResult: null });
    expect(text()).toContain("Not stated");
    expect(text()).not.toMatch(/\b0(\.0+)? JOD/);
  });

  test("several cars are a row each with its own price, and no cost", () => {
    quote({
      selectedVehicles: [
        { vehicle: car, unitPrice: 14_000 },
        { vehicle: { ...car, _id: "v2", model: "Yaris", vin: "" }, unitPrice: 10_500 },
      ],
    });
    const rows = within(document.querySelector<HTMLElement>("#pdf-quote-content tbody")!).getAllByRole("row", { hidden: true });
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/Camry.*JTNB11HK103456789.*14,000/),
      expect.stringMatching(/Yaris.*Not recorded yet.*10,500/),
    ]);
    expect(text()).not.toMatch(/17,?777|18,?888|19,?999/);
  });

  test("additions are printed only when some are written", () => {
    quote();
    expect(text()).not.toContain("Additions and features");
    cleanup();
    quote({ selectedVehicle: { ...car, notes: "Sunroof" } });
    expect(text()).toContain("Additions and featuresSunroof");
  });
});

describe("the receipt of a deposit", () => {
  const voucher = {
    _id: "pv1", voucherNumber: "RV-2026-1A2B3C4D", customerNameSnapshot: "Omar Haddad", descriptionAr: "عربون مركبة",
    amount: 500, currency: "JOD", issuedAt: Date.UTC(2026, 11, 24),
  };
  const receipts = (status: "HELD" | "APPLIED" | "REFUNDED" | "FORFEITED" | "VOIDED") => {
    stubs.voucher = voucher;
    render(
      <DepositReceiptVouchers
        orgId={"org1" as Id<"organizations">}
        receipts={[{ _id: "d1" as Id<"deposits">, amount: 500, currency: "JOD", status }]}
      />,
    );
  };
  const text = () => textOf("#receipt-voucher-pdf-content");

  test("states the server's number, name and amount, and the amount in words", () => {
    receipts("HELD");
    for (const words of ["RV-2026-1A2B3C4D", "Omar Haddad", "500", "عربون مركبة"]) expect(text()).toContain(words);
    expect(text()).toMatch(/five hundred .*only/i);
  });

  test("in Arabic the words are Arabic", () => {
    stubs.locale = "ar";
    receipts("HELD");
    expect(text()).toMatch(/فقط خمسمئة .*لا غير/);
  });

  // Money that went back must not read as money the dealer still has.
  test.each([
    ["HELD", null],
    ["APPLIED", null],
    ["FORFEITED", null],
    ["REFUNDED", "Returned"],
    ["VOIDED", "Cancelled"],
  ] as const)("a deposit that is %s is marked: %s", (status, mark) => {
    receipts(status);
    expect(["Returned", "Cancelled"].filter((word) => text().includes(word))).toEqual(mark ? [mark] : []);
  });
});

describe("the quick price sheet of a lead", () => {
  const sheet = (price: number | null) => {
    const props = {
      page: {
        orgId: "org1",
        said: { t: (key: string) => key, locale: "en", now: Date.UTC(2026, 11, 24) },
      },
      lead: { name: "Omar Haddad", car: { name: "Toyota Camry 2024" } },
      price,
    } as unknown as ComponentProps<typeof LeadPriceSheet>;
    render(<LeadPriceSheet {...props} />);
  };

  test("without a price there is no sheet to save, and it says what is missing", () => {
    sheet(null);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("PriceSheetNeedsPrice")).toBeTruthy();
  });

  test("the paper is on the page while it is being saved, with the asking price, and gone after", async () => {
    let drawn = "";
    stubs.download.mockImplementationOnce(async () => {
      drawn = textOf("#lead-quote-pdf-content");
      return true;
    });
    sheet(24_500);
    fireEvent.click(screen.getByRole("button", { name: "ProspectSheet" }));
    await waitFor(() => expect(stubs.download).toHaveBeenCalledWith("lead-quote-pdf-content", "Quote_Omar Haddad.pdf"));
    for (const words of ["Omar Haddad", "Toyota Camry 2024", "24,500.00", "not a formal quote"]) expect(drawn).toContain(words);
    await waitFor(() => expect(document.querySelector("#lead-quote-pdf-content")).toBeNull());
  });
});
