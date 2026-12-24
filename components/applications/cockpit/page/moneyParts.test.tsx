/** SCRUM-1206: every figure on the deal page is one the server sent, and nobody reads one they may not see. */
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { DealNetProfitFact } from "../DealNetProfitFact";
import type { FinancialSummaryData } from "../DealFinancialOverview";
import { wordsIn, type Language } from "./__fixtures__/renderNowPanel";
import {
  costsOf, financedDeal, inJod, loaded, overviewOf, paper, postedProfit, profitOf, stagesAt, type Costs, type FinancedDeal,
} from "./__fixtures__/testDeals";
import { DealMoneyCells } from "./DealMoneyCells";
import { DealWithheldProfit } from "./DealWithheldProfit";
import { dealMoneyView, dealProfit } from "./dealPageMoney";
import {
  carSummary, costsSummary, financeSummary, papersSummary, profitSummary, saleCostsSummary,
} from "./dealSectionSummaries";

afterEach(cleanup);

const en = wordsIn("en");
const ar = wordsIn("ar");
type Overview = Parameters<typeof dealProfit>[1];
type Parties = NonNullable<FinancedDeal["money"]>["parties"];
const NO_COST_ACCESS: FinancialSummaryData["profit"] = { available: false, reason: "CostAccessRequired" };

/** The figures and, under them, the line that says why a profit is not among them. */
function renderMoney({ deal = financedDeal(), overview = loaded(overviewOf()), language = "ar", ...flags }: {
  deal?: FinancedDeal;
  overview?: Overview;
  language?: Language;
  overviewFailed?: boolean;
  denominationUnusable?: boolean;
  finished?: boolean;
} = {}) {
  const t = wordsIn(language);
  const view = dealMoneyView({
    deal, overview, overviewFailed: false, denominationUnusable: false, finished: false, money: inJod, t, ...flags,
  });
  return render(
    <>
      <DealMoneyCells view={view} t={t} />
      <DealWithheldProfit deal={deal} overview={overview} t={t} />
    </>,
  );
}
const cell = (id: string) => screen.getByTestId(`deal-money-${id}`).textContent;

describe("the figures", () => {
  test.each([
    ["en", "Where is the money?", /We hold from the customer1,500 د\.أThe whole first payment/, /Finance company15,000 د\.أPaid after closing/, /Our profitNot known yet/],
    ["ar", "وين الفلوس؟", /معنا من العميل1,500 د\.أالدفعة الأولى كاملة/, /شركة التمويل15,000 د\.أبتدفعها بعد الإغلاق/, /ربحنالسا ما بينحسب/],
  ] as const)("an approved deal: what we hold, what the company pays, and no profit yet (%s)", (language, heading, held, financier, profit) => {
    renderMoney({ language });
    expect(screen.getByRole("heading", { level: 2, name: heading })).toBeTruthy();
    expect(cell("customer-held")).toMatch(held);
    expect(cell("financier")).toMatch(financier);
    expect(cell("profit")).toMatch(profit);
  });

  test("before the close, the finance company's figure is the value it approved", () => {
    renderMoney({
      overview: loaded(overviewOf({
        approvedPurchaseAmountMinor: 9_000_000,
        financier: { receivedMinor: null, fundedPortionMinor: 8_100_000, outstanding: { state: "NOT_YET_RECEIVABLE", amountMinor: null, basis: null } },
      })),
    });
    expect(cell("financier")).toMatch(/9,000.*القيمة اللي وافقت عليها/);
  });

  test("a figure the server could not read is unknown, never zero", () => {
    renderMoney({
      overview: loaded(overviewOf({
        customerPaidToDealer: null,
        approvedPurchaseAmountMinor: null,
        financier: { receivedMinor: null, fundedPortionMinor: null, outstanding: { state: "UNKNOWN", amountMinor: null, basis: null } },
      })),
    });
    for (const id of ["customer-held", "financier"]) {
      expect(cell(id)).toContain("مش معروف");
      expect(cell(id)).not.toMatch(/(^|\D)0(\D|$)/);
    }
  });

  test.each([
    ["posted to the books", postedProfit(1_350_000), /Our profit1,350 د\.أFinal/],
    ["not posted to the books", profitOf({ classification: "ACTUAL_UNPOSTABLE" }), /Our profit1,350 د\.أActual — not posted to the books/],
    ["still an estimate", profitOf(), /Our profit1,350 د\.أEstimate until collected/],
    ["a loss", postedProfit(-200_000), /Our loss200 د\.أFinal/],
  ])("a finished deal's profit says what it stands on: %s", (_name, profit, words) => {
    renderMoney({ finished: true, overview: loaded(overviewOf({ profit })), language: "en" });
    expect(cell("profit")).toMatch(words);
  });

  test("a stopped deal promises no profit", () => {
    renderMoney({
      deal: financedDeal({ status: "REJECTED", stages: stagesAt("CREDIT_DECISION", "STOPPED") }),
      overview: loaded(overviewOf({ profit: { available: false, reason: "DealCancelled" } as FinancialSummaryData["profit"] })),
    });
    expect(cell("customer-held")).toMatch(/عربون العميل1,500.*لسا عنا/);
    expect(screen.queryByTestId("deal-money-profit")).toBeNull();
  });
});

describe("no figures", () => {
  test("while they load it says so, and shows no number", () => {
    renderMoney({ overview: { data: undefined, loading: true }, language: "en" });
    expect(screen.getByTestId("deal-money-cells").textContent).toBe("Where is the money?Loading");
  });

  test.each([
    ["en", "We could not load the figures."],
    ["ar", "ما قدرنا نجيب الأرقام."],
  ] as const)("a failed read says so, and does not call it a missing permission (%s)", (language, words) => {
    const { container } = renderMoney({ overview: { data: undefined, loading: false }, overviewFailed: true, language });
    expect(screen.getByRole("alert").textContent).toBe(words);
    expect(container.textContent).not.toContain(wordsIn(language)("ProfitOverviewWithheld"));
  });

  test("amounts in a currency nobody can vouch for are explained to everyone, with no figure", () => {
    renderMoney({ deal: financedDeal({ denomination: null, money: null }), denominationUnusable: true });
    expect(screen.getByRole("alert").textContent).toContain(ar("EconomicsCurrencyUnusable"));
    expect(screen.getByRole("alert").textContent).not.toMatch(/\d/);
  });
});

describe("someone who may not see them", () => {
  test.each([
    ["en", "You do not have permission to view this deal's figures.", "The customer's invoice is still open"],
    ["ar", "لا تملك صلاحية عرض أرقام هذه الصفقة.", "فاتورة العميل لا تزال مفتوحة"],
  ] as const)("without the deal's money there is one line, and that an invoice is still open (%s)", (language, words, open) => {
    const { container } = renderMoney({
      deal: financedDeal({ money: null, customerInvoiceState: "OPEN" }),
      overview: { data: undefined, loading: false },
      language,
    });
    expect(screen.getAllByText(words, { exact: false })).toHaveLength(1);
    expect(screen.getByTestId("deal-customer-invoice-state").textContent).toContain(open);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(container.textContent).not.toMatch(/\d/);
  });

  test("an invoice that is not open is not mentioned", () => {
    renderMoney({ deal: financedDeal({ money: null }), language: "en" });
    expect(screen.getByText("You do not have permission to view this deal's figures.")).toBeTruthy();
    expect(screen.queryByTestId("deal-customer-invoice-state")).toBeNull();
  });

  test.each([
    ["en", "Viewing net profit requires permission to view vehicle cost."],
    ["ar", "عرض صافي الربح يتطلب صلاحية عرض تكلفة السيارة."],
  ] as const)("without cost permission: no supplier cost and no profit anywhere in the page's code, and one line saying why (%s)", (language, words) => {
    const parties = [
      { party: "SUPPLIER", name: "أبو محمود", position: "DEALERSHIP_OWES", amountMinor: null, currency: "JOD", reference: undefined },
    ] as unknown as Parties;
    const { container } = renderMoney({
      // The server withholds the figure. One that slipped through on the deal is still not drawn from there.
      deal: financedDeal({ money: { parties, profit: profitOf({ amountMinor: 7_777_000 }) } }),
      overview: loaded(overviewOf({ profit: NO_COST_ACCESS })),
      language,
    });
    expect(cell("customer-held")).toContain("1,500");
    expect(screen.queryByTestId("deal-money-profit")).toBeNull();
    expect(screen.queryByTestId("deal-money-supplier")).toBeNull();
    expect(screen.getByText(words).textContent).not.toMatch(/\d/);
    // Text, title and aria-label alike.
    expect(container.innerHTML).not.toMatch(/7,?777|13,?200|أبو محمود/);
  });

  test("an overview that serves no figures at all is said in its own line", () => {
    renderMoney({ overview: loaded({ ...overviewOf(), financialSummary: null }), language: "en" });
    expect(screen.getByTestId("deal-financial-overview-withheld").textContent).toBe(en("ProfitOverviewWithheld"));
  });

  test("nobody is told that a profit is withheld while they can read it, or while it loads", () => {
    renderMoney({ overview: loaded(overviewOf({ profit: profitOf() })), language: "en" });
    expect(cell("profit")).toContain("1,350");
    expect(screen.queryByText(/requires permission|did not serve/)).toBeNull();
    cleanup();
    renderMoney({ overview: { data: undefined, loading: true }, language: "en" });
    expect(screen.queryByText(/requires permission|did not serve/)).toBeNull();
  });
});

describe("what the deal earns, among all the figures", () => {
  test.each([
    ["a profit", postedProfit(1_350_000), "Net dealer profit", "1,350 د.أ", undefined],
    ["an actual loss", postedProfit(-200_000), "Actual loss", "-200 د.أ", undefined],
    ["an unpostable loss", profitOf({ amountMinor: -200_000, classification: "ACTUAL_UNPOSTABLE" }), "Actual loss", "-200 د.أ", undefined],
    ["an estimated loss", profitOf({ amountMinor: -200_000 }), "Estimated loss", "-200 د.أ", undefined],
    // A figure that cannot be calculated is a dash, never a number, and says why it is missing.
    ["nothing yet", { available: false, reason: "ExpensesAwaitingActual" } as const, "Net dealer profit", "—", "Cannot be calculated yet"],
  ])("%s", (_name, profit, label, value, note) => {
    render(<dl><DealNetProfitFact profit={profit} money={inJod} t={en} /></dl>);
    const fact = within(screen.getByTestId("overview-net-profit"));
    expect(fact.getByText(label)).toBeTruthy();
    // The number and its currency are isolated apart, so the figure is read as the cell's whole text.
    expect(screen.getByTestId("overview-net-profit").querySelector("dd")?.textContent).toBe(value);
    if (note) expect(fact.getByText(note)).toBeTruthy();
  });
});

describe("the line beside each closed section", () => {
  const unread = (changes: Partial<Costs>): Costs => ({ ...costsOf("NONE"), costs: undefined, ...changes });

  test.each<[string, Costs, string, boolean | undefined]>([
    ["paid", costsOf("PAID"), "300 د.أ، كلها مدفوعة", undefined],
    ["none", costsOf("NONE"), "ما في مصاريف لسا", undefined],
    ["one not recorded", costsOf("FEE_MISSING"), "رسوم التنفيذ ناقصة", true],
    ["loading", unread({ loading: true }), "جاري التحميل", undefined],
    ["unread", unread({}), "ما قدرنا نجيب هالجزء. باقي الصفحة شغّال.", undefined],
  ])("costs: %s", (_name, panel, text, missing) => {
    expect(costsSummary(panel, ar, "ar")).toEqual(missing === undefined ? { text } : { text, missing });
  });

  test("a cash sale's own costs", () => {
    const expenses = (awaitingActuals: number) => ({ lines: [], actualTotalMinor: 0, awaitingActuals });
    expect(saleCostsSummary(expenses(2), inJod, en, "en")).toEqual({ text: "2 costs not recorded", missing: true });
    expect(saleCostsSummary(expenses(2), inJod, ar, "ar")).toEqual({ text: "ناقص مصروفين", missing: true });
    expect(saleCostsSummary(expenses(0), inJod, en, "en")).toEqual({ text: "No costs yet" });
  });

  test.each([
    ["a profit the books hold on a finished deal", postedProfit(1_350_000), true, "1,350 د.أ after everything"],
    ["a loss the books hold, still with its sign", postedProfit(-200_000), true, "-200 د.أ after everything"],
    ["a posted figure on a deal not finished", postedProfit(1_350_000), false, "Profit: 1,350 د.أ (Estimate until collected)"],
    ["an estimate", profitOf(), true, "Profit: 1,350 د.أ (Estimate until collected)"],
    ["an estimated loss", profitOf({ amountMinor: -200_000 }), false, "Loss: 200 د.أ (Estimate until collected)"],
    ["an unpostable profit", profitOf({ classification: "ACTUAL_UNPOSTABLE" }), true, "Profit: 1,350 د.أ (Actual — not posted to the books)"],
  ])("profit says what it stands on: %s", (_name, profit, finished, text) => {
    expect(profitSummary(profit, finished, inJod, en).text).toBe(text);
  });

  test("profit: no word about a figure that is not shown", () => {
    for (const hidden of ["WITHHELD", "LOADING", NO_COST_ACCESS] as const) {
      expect(profitSummary(hidden, true, inJod, en).text).toBe("Who paid, who owes, and why");
    }
  });

  test("financing: what is still to choose, the approved value, or that there is none yet", () => {
    const { financialSummary } = overviewOf();
    const summary = financialSummary ?? undefined;
    const text = (deal: FinancedDeal, figures = summary) => financeSummary(deal, figures, inJod, en);
    expect(text(financedDeal({ supplierSettlementRouteRequired: true }))).toEqual({
      text: "Who the company pays is not chosen", missing: true,
    });
    expect(text(financedDeal()).text).toBe("Approved value 15,000 د.أ");
    expect(financeSummary(financedDeal({ status: "REJECTED" }), undefined, inJod, en).text).toBe("Rejected");
    expect(
      financeSummary(financedDeal({ status: "UNDER_REVIEW", stages: stagesAt("CREDIT_DECISION") }), undefined, inJod, en).text,
    ).toBe("No approval yet");
  });

  test("the car: handed over, here, or whose it is", () => {
    const vehicle = financedDeal().vehicle;
    const consigned = (supplierName: string | undefined) =>
      financedDeal({ vehicle: vehicle && { ...vehicle, consigned: true, supplierName } });
    expect(carSummary(financedDeal({ stages: stagesAt("SETTLEMENT") }), en).text).toBe("Handed over to the customer");
    expect(carSummary(financedDeal(), en).text).toBe("At the dealership");
    expect(carSummary(consigned("أبو محمود"), en).text).toBe("On consignment from \u2068أبو محمود\u2069");
    expect(carSummary(consigned(undefined), ar).text).toBe("أمانة عنا");
  });

  test("papers: how many are missing", () => {
    const missing = [paper("a", "أ", "MISSING"), paper("b", "ب", "MISSING"), paper("c", "ج", "VERIFIED")];
    expect(papersSummary(missing, ar, "ar")).toEqual({ text: "ناقص ورقتين", missing: true });
    expect(papersSummary(missing.slice(2), ar, "ar")).toEqual({ text: "كل الأوراق جاهزة" });
    expect(papersSummary([], ar, "ar")).toEqual({ text: "سندات القبض وكل الأوراق" });
  });
});
