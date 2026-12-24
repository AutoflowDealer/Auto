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
    const next = saleDraftReducer(draft, { type: "setLine", index: 0, line: { vehicleId: "a", unitPrice: 30_000 } });
    expect(next).toBe(draft);
  });

  test("a car that came without a price takes its list price when picked", () => {
    const draft = chosen({ ...base, vehiclePrice: 0, desiredProfit: 0 });
    const next = saleDraftReducer(draft, { type: "setLine", index: 0, line: { vehicleId: "a", unitPrice: 30_000 } });
    expect(next.lines).toEqual([{ vehicleId: "a", unitPrice: 30_000 }]);
  });

  test("the list price of a car a link named never replaces a price already there", () => {
    const asked = { type: "setAskingPrice", vehicleId: "a", price: 30_000 } as const;
    const written = chosen({ ...base, vehiclePrice: 32_000, desiredProfit: 0 });
    expect(saleDraftReducer(written, asked)).toBe(written);
    const unpriced = chosen({ ...base, vehiclePrice: 0, desiredProfit: 0 });
    expect(saleDraftReducer(unpriced, asked).lines).toEqual([{ vehicleId: "a", unitPrice: 30_000 }]);
    const other = chosen({ ...base, vehicleId: "z" as WizardData["vehicleId"], vehiclePrice: 0 });
    expect(saleDraftReducer(other, asked)).toBe(other);
  });

  test("a car that is on another row is never added twice", () => {
    const draft = chosen({ ...base, vehiclePrice: 31_000, vehicleItems: rows });
    const line = { vehicleId: "b", unitPrice: 15_000 };
    expect(saleDraftReducer(draft, { type: "addCar", line })).toBe(draft);
    expect(saleDraftReducer(draft, { type: "setLine", index: 0, line })).toBe(draft);
  });

  test("another car takes its own price and clears the company", () => {
    const next = saleDraftReducer(chosen(base), { type: "setLine", index: 0, line: { vehicleId: "z", unitPrice: 9_000 } });
    expect(next.lines).toEqual([{ vehicleId: "z", unitPrice: 9_000 }]);
    expect(next.selectedCompanyId).toBeUndefined();
    expect(next.companyCleared).toBe(true);
  });
});

describe("the rows of cars", () => {
  const several = toDraft({ ...base, vehiclePrice: 31_000, vehicleItems: rows });

  test.each([2, -1])("a row that does not exist (%i) changes nothing", (index) => {
    const chosen = { ...several, selectedCompanyId: "company_1" };
    expect(saleDraftReducer(chosen, { type: "setLine", index, line: { vehicleId: "new", unitPrice: 7_000 } })).toBe(chosen);
    expect(saleDraftReducer(chosen, { type: "removeCar", index })).toBe(chosen);
  });

  test("changes to two rows are applied one after another, so neither undoes the other", () => {
    const changes: SaleDraftAction[] = [
      { type: "setLine", index: 0, line: { vehicleId: "c", unitPrice: 32_000 } },
      { type: "setLine", index: 1, line: { vehicleId: "d", unitPrice: 12_000 } },
    ];
    const next = changes.reduce(saleDraftReducer, { ...several, selectedCompanyId: "company_1" });
    expect(next.lines).toEqual([{ vehicleId: "c", unitPrice: 32_000 }, { vehicleId: "d", unitPrice: 12_000 }]);
    expect(saleTotal(next)).toBe(44_000);
    expect(next.selectedCompanyId).toBeUndefined();
  });

  test("a price typed for a car that is no longer on the sale changes nothing", () => {
    const chosen = { ...several, selectedCompanyId: "company_1" };
    expect(saleDraftReducer(chosen, { type: "setPrice", vehicleId: "gone", price: 1 })).toBe(chosen);
  });

  test("each car has its own price, and the total follows the rows that are left", () => {
    const dearer = saleDraftReducer(several, { type: "setPrice", vehicleId: "b", price: 12_500 });
    expect(dearer.lines.map((line) => line.unitPrice)).toEqual([19_000, 12_500]);
    expect(saleTotal(dearer)).toBe(31_500);
    const added = saleDraftReducer(dearer, { type: "addCar", line: { vehicleId: "c", unitPrice: 1_000 } });
    expect(saleTotal(added)).toBe(32_500);
    expect(saleTotal(saleDraftReducer(added, { type: "removeCar", index: 0 }))).toBe(13_500);
  });

  test("the last car removed leaves one empty row", () => {
    const empty = saleDraftReducer(toDraft(base), { type: "removeCar", index: 0 });
    expect(empty.lines).toEqual([{ vehicleId: "", unitPrice: 0 }]);
  });

  test.each<SaleDraftAction>([
    { type: "setPrice", vehicleId: "a", price: 20_000 },
    { type: "setDownPayment", downPayment: 1_000 },
    { type: "setTermMonths", termMonths: 60 },
  ])("the same value again is not an edit ($type)", (action) => {
    const chosen = toDraft({ ...base, selectedCompanyId: "company_1" });
    expect(saleDraftReducer(chosen, action)).toBe(chosen);
  });
});

describe("an edit clears the chosen company", () => {
  const chosen = toDraft({ ...base, selectedCompanyId: "company_1" });
  const edits: SaleDraftAction[] = [
    { type: "setLine", index: 0, line: rows[1] },
    { type: "addCar", line: rows[1] },
    { type: "removeCar", index: 0 },
    { type: "setPrice", vehicleId: "a", price: 18_000 },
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
