import { describe, expect, test } from "vitest";
import { fromStored, saleDraftReducer, saleTotal, toDraft, toStored, type SaleDraftAction } from "./saleDraft";
import type { WizardData } from "./types";

const base: WizardData = { vehicleId: "a", vehiclePrice: 20_000, desiredProfit: 500, downPayment: 1_000, termMonths: 60 };
const rows = [{ vehicleId: "a", unitPrice: 19_000 }, { vehicleId: "b", unitPrice: 12_000 }];

describe("a stored sale read back", () => {
  test("one car: the price and the desired profit become its one price", () => {
    const draft = fromStored(base);
    expect(draft.lines).toEqual([{ vehicleId: "a", unitPrice: 20_500 }]);
    expect(draft.desiredProfit).toBe(0);
    expect(saleTotal(draft)).toBe(20_500);
  });

  test("several cars: each stored price is final and nothing is added", () => {
    const draft = fromStored({ ...base, vehiclePrice: 31_000, vehicleItems: rows });
    expect(draft.lines).toEqual(rows);
    expect(saleTotal(draft)).toBe(31_000);
  });

  test.each([base, { ...base, vehiclePrice: 31_000, vehicleItems: rows }])("reading twice is reading once", (data) => {
    const once = fromStored(data);
    expect(fromStored(toStored(once))).toEqual(once);
  });

  test("the stored shape has the rows only for several cars and the total is their sum", () => {
    expect(toStored(fromStored(base))).toMatchObject({ vehicleId: "a", vehiclePrice: 20_500, desiredProfit: 0, vehicleItems: undefined });
    expect(toStored(toDraft({ ...base, vehiclePrice: 1, vehicleItems: rows }))).toMatchObject({ vehiclePrice: 31_000, vehicleItems: rows });
  });
});

describe("choosing a car that is already chosen", () => {
  const chosen = (data: WizardData) => toDraft({ ...data, selectedCompanyId: "company_1" });

  test("one car: its price and the company stay", () => {
    const draft = chosen({ ...base, vehiclePrice: 32_000, desiredProfit: 0 });
    const next = saleDraftReducer(draft, { type: "setLines", lines: [{ vehicleId: "a", unitPrice: 30_000 }] });
    expect(next.lines).toEqual([{ vehicleId: "a", unitPrice: 32_000 }]);
    expect(next.selectedCompanyId).toBe("company_1");
  });

  test("several cars: the row keeps its price and the company stays", () => {
    const draft = chosen({ ...base, vehiclePrice: 31_000, vehicleItems: rows });
    const next = saleDraftReducer(draft, { type: "setLines", lines: [rows[0], { vehicleId: "b", unitPrice: 15_000 }] });
    expect(next.lines).toEqual(rows);
    expect(next.selectedCompanyId).toBe("company_1");
  });

  test("another car takes its own price and clears the company", () => {
    const next = saleDraftReducer(chosen(base), { type: "setLines", lines: [{ vehicleId: "z", unitPrice: 9_000 }] });
    expect(next.lines).toEqual([{ vehicleId: "z", unitPrice: 9_000 }]);
    expect(next.selectedCompanyId).toBeUndefined();
  });
});

describe("an edit clears the chosen company", () => {
  const chosen = toDraft({ ...base, selectedCompanyId: "company_1" });
  const edits: SaleDraftAction[] = [
    { type: "setLines", lines: rows },
    { type: "setPrice", vehicleId: "a", price: 18_000 },
    { type: "setDesiredProfit", desiredProfit: 1 },
    { type: "setDownPayment", downPayment: 2_000 },
    { type: "setTermMonths", termMonths: 48 },
    { type: "toggleStatus", statusId: "status_1" },
  ];

  test.each(edits)("$type", (action) => {
    expect(saleDraftReducer(chosen, action).selectedCompanyId).toBeUndefined();
  });

  test("choosing a company and editing its manual terms keep it", () => {
    const picked = saleDraftReducer(toDraft(base), { type: "selectCompany", companyId: "company_2" });
    expect(saleDraftReducer(picked, { type: "setManual", terms: { manualProfitRate: 6 } }))
      .toMatchObject({ selectedCompanyId: "company_2", manualProfitRate: 6 });
  });
});

test("a price typed for a car that is no longer on the sale changes nothing", () => {
  const draft = toDraft(base);
  expect(saleDraftReducer(draft, { type: "setPrice", vehicleId: "gone", price: 1 })).toBe(draft);
});

describe("a change to one row", () => {
  const two = toDraft({ ...base, vehiclePrice: 31_000, vehicleItems: rows, selectedCompanyId: "company_1" });
  const setLine = (index: number, vehicleId: string, unitPrice: number): SaleDraftAction =>
    ({ type: "setLine", index, line: { vehicleId, unitPrice } });

  test("changes are applied one after another, so neither undoes the other", () => {
    const next = [setLine(0, "c", 32_000), setLine(1, "d", 12_000)].reduce(saleDraftReducer, two);
    expect(next.lines).toEqual([{ vehicleId: "c", unitPrice: 32_000 }, { vehicleId: "d", unitPrice: 12_000 }]);
    expect(saleTotal(next)).toBe(44_000);
    expect(next.selectedCompanyId).toBeUndefined();
  });

  test("the car already on the row keeps its price and the company stays", () => {
    expect(saleDraftReducer(two, setLine(1, "b", 15_000))).toBe(two);
  });

  test.each([2, -1])("a row that does not exist (%i) changes nothing", (index) => {
    expect(saleDraftReducer(two, setLine(index, "c", 1))).toBe(two);
  });
});
