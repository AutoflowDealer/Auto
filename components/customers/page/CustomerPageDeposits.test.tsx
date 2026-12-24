/**
 * SCRUM-858 (c23884): the customer's deposits on their page, and SCRUM-1098: a deal made from a quote. The real
 * LanguageProvider is used, so every string is the shipped text in that language.
 */
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { asked, ORG, resetServer, server, written } from "@/components/customers/__fixtures__/customersServer";
import {
  deposit, FACTS, hasRow, openCustomer, openRow, quote, relations, RELATIONS, text, textOf, usualCustomer, type Deposit,
} from "@/components/customers/__fixtures__/openCustomer";
import { settle } from "@/components/customers/__fixtures__/openCustomers";
import { dictionaries } from "@/lib/i18n/dictionaries";

vi.mock("convex/react", async () => (await import("@/components/customers/__fixtures__/customersServer")).convexReact);
vi.mock("next/navigation", async () => (await import("@/components/customers/__fixtures__/customersServer")).nextNavigation);
vi.mock("@/components/deposits/QuoteDepositManager", () => ({
  QuoteDepositManager: ({ quoteId }: { quoteId: string }) => <p>{`deposit manager of ${quoteId}`}</p>,
}));
vi.mock("@/components/sales/QuotePrintTemplate", () => ({
  QuotePrintTemplate: (paper: { selectedResult: unknown; selectedVehicle: unknown; selectedVehicles: unknown; orgBranding: { logoUrl: unknown } }) => (
    <p>{`printed ${JSON.stringify([paper.selectedResult, paper.selectedVehicle, paper.selectedVehicles])} ${String(paper.orgBranding.logoUrl)}`}</p>
  ),
}));
const file = vi.hoisted(() => ({ make: vi.fn() }));
vi.mock("@/lib/htmlToPdf", () => ({ downloadElementAsPdf: file.make }));
const said = vi.hoisted(() => ({ good: [] as unknown[], bad: [] as unknown[] }));
vi.mock("@/components/ui/sonner", () => ({
  toast: { success: (words: unknown) => said.good.push(words), error: (words: unknown) => said.bad.push(words) },
}));

type Locale = "en" | "ar";
const speak = (locale: Locale) => vi.stubGlobal("localStorage", { getItem: () => locale, setItem: () => {}, removeItem: () => {} });
const depId = (value: string) => value as Id<"deposits">;
const CREATE = "applications:createFromQuote";

beforeEach(() => {
  resetServer();
  said.good = [];
  said.bad = [];
  file.make.mockReset();
  speak("en");
  vi.spyOn(console, "error").mockImplementation(() => {});
  server.permissions = ["view:customers", "view:finance", "view:sales", "view:settings", "create:sales"];
  usualCustomer();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const has = (deposits: Deposit[], depositsTruncated = false) => { server.answers[RELATIONS] = () => relations({ deposits, depositsTruncated }); };
const SAMPLE = [
  deposit({ _id: depId("old"), openingDepositKind: "SECURITY", origin: "OPENING", createdAt: 1_700_000_000_000 }),
  deposit({
    _id: depId("new"), openingDepositKind: "RESERVATION", origin: "OPENING", vehicleId: "veh_1" as Id<"vehicles">,
    vehicleDesc: "2024 Synthetic Opening reservation car", createdAt: 1_800_000_000_000, amountMinor: 123_457, status: "APPLIED",
  }),
];
const EXPECTED = {
  en: {
    row: "Money and deposits", title: "Deposits", security: "Security deposit (refundable guarantee)", reservation: "Reservation deposit",
    held: "Held", applied: "Applied", badge: "Opening", amountSecurity: "100.000 JOD", amountReservation: "123.457 JOD",
    empty: "This customer has no deposits.", truncated: "Showing only the newest 100 deposits. Older deposits are not listed here.",
    linked: /Complete a cash sale of this vehicle/, unlinked: /Complete a cash sale for this customer/, automatic: /The deposit applies automatically/,
  },
  ar: {
    row: "المبالغ والعربون", title: "العربونات", security: "تأمين (ضمان قابل للاسترداد)", reservation: "عربون حجز",
    held: "معلقة", applied: "مطبقة", badge: "افتتاحي", amountSecurity: "100.000 د.أ", amountReservation: "123.457 د.أ",
    empty: "لا توجد عربونات لهذا العميل.", truncated: "تُعرض أحدث 100 عربونًا فقط. العربونات الأقدم غير مدرجة هنا.",
    linked: /أكمل البيع النقدي لهذه المركبة/, unlinked: /أكمل بيعًا نقديًا لهذا العميل/, automatic: /يُحتسب العربون تلقائيًا/,
  },
} as const;

describe.each(["en", "ar"] as const)("the deposits in %s", (locale) => {
  const words = EXPECTED[locale];
  const depositsIn = (row: HTMLElement) => within(row).getByRole("heading", { name: words.title }).closest("section")!;
  beforeEach(() => speak(locale));

  test("classification, three-decimal amount, currency, status, linked vehicle and the opening badge, newest first", () => {
    has(SAMPLE);
    openCustomer();
    const section = depositsIn(openRow(words.row));
    const [first, second] = within(section).getAllByRole("listitem");
    for (const word of [words.reservation, words.amountReservation, words.applied, "2024 Synthetic Opening reservation car"]) expect(textOf(first)).toContain(word);
    for (const word of [words.security, words.amountSecurity, words.held]) expect(textOf(second)).toContain(word);
    expect(within(section).getAllByText(words.badge)).toHaveLength(2);
    expect(section.textContent).not.toMatch(/[٠-٩]/);
    // This person may not approve refunds.
    expect(within(section).queryByRole("button")).toBeNull();
  });

  test("no deposits is said in plain words", () => {
    openCustomer();
    expect(textOf(depositsIn(openRow(words.row)))).toBe(`${words.title}${words.empty}`);
  });

  test("only held opening reservations show cash-sale instructions with the right vehicle scope", () => {
    has([
      ...SAMPLE,
      deposit({ _id: depId("linked"), openingDepositKind: "RESERVATION", origin: "OPENING", vehicleId: "veh_2" as Id<"vehicles"> }),
      deposit({ _id: depId("unlinked"), openingDepositKind: "RESERVATION", origin: "OPENING" }),
      deposit({ _id: depId("ordinary") }),
    ]);
    openCustomer();
    openRow(words.row);
    expect(screen.getAllByText(words.linked)).toHaveLength(1);
    expect(screen.getAllByText(words.unlinked)).toHaveLength(1);
    expect(screen.getAllByText(words.automatic)).toHaveLength(2);
  });

  test("the date is in the page's language with Western digits, in the direction of the page", () => {
    has([deposit({ createdAt: Date.UTC(2026, 0, 13, 12) })]);
    openCustomer();
    const item = within(depositsIn(openRow(words.row))).getByRole("listitem");
    const date = within(item).getByText(/13/);
    expect(textOf(date)).toMatch(locale === "ar" ? /^13 يناير|^13 كانون الثاني/ : /^13 Jan/);
    expect(date.closest("[dir=ltr]")?.tagName).not.toBe("BDI");
  });

  test("a cut list says it is only the newest 100, and only then", () => {
    has(SAMPLE, true);
    const page = openCustomer();
    expect(textOf(openRow(words.row))).toContain(words.truncated);
    page.changed(() => has([], true));
    expect(text()).toContain(words.truncated);
    expect(text()).not.toContain(words.empty);
    page.changed(() => has(SAMPLE));
    expect(text()).not.toContain(words.truncated);
  });
});

test("while the deposits are read there is a status, never an empty claim", () => {
  server.answers[RELATIONS] = () => undefined;
  openCustomer();
  const row = openRow("Money and deposits");
  expect(within(row).getAllByRole("status").length).toBeGreaterThan(0);
  expect(text()).not.toContain("no deposits");
});

test("a customer reader WITHOUT the sales permission sees no deposit section and no amount, even if the payload carried rows", () => {
  has(SAMPLE, true);
  server.permissions = ["view:customers"];
  const page = openCustomer();
  expect(hasRow("Money and deposits")).toBe(false);
  expect(text()).not.toMatch(/deposit|100\.000|123\.457/i);
  // Seeing what they owe is another permission. It brings back their debts and no word about deposits.
  page.changed(() => { server.permissions = ["view:customers", "view:finance"]; });
  openRow("What they owe");
  expect(asked(FACTS)).not.toEqual([]);
  expect(text()).not.toMatch(/deposit|100\.000|123\.457/i);
});

describe("a quote", () => {
  beforeEach(() => { server.answers[RELATIONS] = () => relations({ quotes: [quote()] }); });
  const pressIn = (row: HTMLElement, name: string) => fireEvent.click(within(row).getByRole("button", { name }));

  test("ar: a consigned-car cash refusal from createFromQuote is toasted in Arabic, not as the English server text", async () => {
    speak("ar");
    server.writes[CREATE] = () =>
      Promise.reject(new ConvexError({
        code: "CASH_DEAL_SOURCED_VEHICLE_REFUSED",
        message: "A consigned car cannot be sold through a cash deal. Use Submit Sale for this car. Nothing has been changed.",
      }));
    openCustomer();
    pressIn(openRow("عروض السعر"), dictionaries.ar.SubmitApplication);
    await settle();
    expect(said.bad).toEqual([dictionaries.ar.ServerError_CASH_DEAL_SOURCED_VEHICLE_REFUSED]);
    expect(said.good).toEqual([]);
  });

  test("becomes a deal once, however often the button is pressed while it is sent", async () => {
    let finish = (_: unknown) => {};
    server.writes[CREATE] = () => new Promise((resolve) => { finish = resolve; });
    openCustomer();
    const row = openRow("Quotes");
    pressIn(row, "Submit Application");
    expect(within(row).queryByRole("button", { name: "Submit Application" })).toBeNull();
    for (const button of within(row).getAllByRole("button")) fireEvent.click(button);
    finish("app-1");
    await settle();
    expect(written(CREATE)).toEqual([{ orgId: ORG, quoteId: "quote-1" }]);
    expect(said.good).toEqual([dictionaries.en.ApplicationCreatedSuccess]);
  });

  test("cannot become a deal without the permission for deals", () => {
    server.permissions = server.permissions.filter((one) => one !== "create:sales");
    openCustomer();
    expect(within(openRow("Quotes")).queryByRole("button", { name: "Submit Application" })).toBeNull();
  });

  test("shows the figures of its kind, and its own deposit", () => {
    const page = openCustomer();
    const row = openRow("Quotes");
    expect(textOf(row)).toContain("Kia Sportage");
    expect(textOf(row)).toContain("Cash · Made by Dana Seller");
    expect(textOf(row)).toContain("12,500 JOD");
    expect(textOf(row)).toContain("deposit manager of quote-1");
    expect(textOf(row)).not.toContain(dictionaries.en.MonthlyInstallment);
    page.changed(() => {
      server.answers[RELATIONS] = () =>
        relations({ quotes: [quote({ mode: "CONFIGURED_FINANCE_COMPANY",companyName: "Synthetic Finance", downPayment: 2_500, termMonths: 48, profitRateApplied: 4.5, totalProfit: 1_800, monthlyInstallment: 245.833 })] });
    });
    for (const word of ["Synthetic Finance", "2,500 JOD", `48 ${dictionaries.en.Months}`, "4.5%", "1,800 JOD", "245.833 JOD", dictionaries.en.TotalAmountDueFinanced]) {
      expect(textOf(row)).toContain(word);
    }
  });

  test("is printed with every car and the logo only while its file is made, and says when no file came", async () => {
    let logoCame = (_: string) => {};
    server.answers["orgSettings:getLogoUrl"] = () => new Promise<string>((resolve) => { logoCame = resolve; });
    server.answers["quotes:get"] = () => ({
      ...quote(),
      vehicleId: "car-1",
      vehicleItems: [{ vehicleId: "car-1", unitPrice: 5_000 }, { vehicleId: "car-2", unitPrice: 7_500 }],
    });
    server.answers["vehicles:get"] = ({ vehicleId }) => ({ _id: vehicleId, make: `Make of ${String(vehicleId)}` });
    let finish = (_: boolean) => {};
    file.make.mockImplementation(() => new Promise<boolean>((resolve) => { finish = resolve; }));
    openCustomer();
    const row = openRow("Quotes");
    expect(asked("orgSettings:getLogoUrl")).toEqual([]);
    pressIn(row, "Download PDF");
    await vi.waitFor(() => expect(asked("orgSettings:getLogoUrl")).toHaveLength(1));
    await settle();
    expect(file.make).not.toHaveBeenCalled();
    await act(async () => logoCame("https://example.test/logo.png"));
    await vi.waitFor(() => expect(file.make).toHaveBeenCalledWith("pdf-quote-content", "Quote_Aida.pdf"));
    expect(text()).toMatch(/printed .*Aida Synthetic.*Make of car-1.*Make of car-2.*logo\.png/);
    await act(async () => finish(true));
    await settle();
    expect(said.good).toEqual([dictionaries.en.QuotePDFGenerated]);
    expect(text()).not.toContain("printed");

    file.make.mockResolvedValue(false);
    pressIn(row, "Download PDF");
    await vi.waitFor(() => expect(said.bad).toEqual([dictionaries.en.QuoPrintFailed]));
  });

  test("is printed with the car it came with, so a car that was removed, or that this person may not open, is still on the paper", async () => {
    const car = { _id: "car-1", make: "Removed Make" };
    server.answers[RELATIONS] = () => relations({ quotes: [quote({ vehicle: car as never })] });
    server.answers["orgSettings:getLogoUrl"] = () => null;
    server.answers["quotes:get"] = () => ({ ...quote(), vehicleId: "car-1" });
    server.answers["vehicles:get"] = () => Promise.reject(new ConvexError("Vehicle not found in this organization."));
    file.make.mockImplementation(async () => { expect(text()).toContain("Removed Make"); return true; });
    openCustomer();
    pressIn(openRow("Quotes"), "Download PDF");
    await vi.waitFor(() => expect([...said.good, ...said.bad]).toEqual([dictionaries.en.QuotePDFGenerated]));
    expect(asked("vehicles:get")).toEqual([]);
  });

  test("makes no file when the page was left while it was read: the paper there now may be another customer's", async () => {
    let logoCame = (_: null) => {};
    server.answers["orgSettings:getLogoUrl"] = () => new Promise<null>((resolve) => { logoCame = resolve; });
    server.answers["quotes:get"] = () => ({ ...quote(), vehicleId: "car-1" });
    server.answers["vehicles:get"] = () => ({ _id: "car-1", make: "Kia" });
    file.make.mockResolvedValue(true);
    openCustomer();
    pressIn(openRow("Quotes"), "Download PDF");
    await vi.waitFor(() => expect(asked("orgSettings:getLogoUrl")).toHaveLength(1));
    cleanup();
    await act(async () => logoCame(null));
    await act(async () => { await new Promise((done) => setTimeout(done, 150)); });
    expect(file.make).not.toHaveBeenCalled();
    expect([...said.good, ...said.bad]).toEqual([]);
  });
});
