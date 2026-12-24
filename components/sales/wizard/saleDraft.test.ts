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
    const next = saleDraftReducer(draft, { type: "replaceCar", from: "a", line: { vehicleId: "a", unitPrice: 30_000 } });
    expect(next.lines).toEqual([{ vehicleId: "a", unitPrice: 32_000 }]);
    expect(next.selectedCompanyId).toBe("company_1");
  });

  test("a car that came without a price takes its list price when picked", () => {
    const draft = chosen({ ...base, vehiclePrice: 0, desiredProfit: 0 });
    const next = saleDraftReducer(draft, { type: "replaceCar", from: "a", line: { vehicleId: "a", unitPrice: 30_000 } });
    expect(next.lines).toEqual([{ vehicleId: "a", unitPrice: 30_000 }]);
  });

  test("a car that is on another row is never added twice", () => {
    const draft = chosen({ ...base, vehiclePrice: 31_000, vehicleItems: rows });
    const line = { vehicleId: "b", unitPrice: 15_000 };
    expect(saleDraftReducer(draft, { type: "addCar", line })).toBe(draft);
    expect(saleDraftReducer(draft, { type: "replaceCar", from: "a", line })).toBe(draft);
  });

  test("another car takes its own price and clears the company", () => {
    const next = saleDraftReducer(chosen(base), { type: "replaceCar", from: "a", line: { vehicleId: "z", unitPrice: 9_000 } });
    expect(next.lines).toEqual([{ vehicleId: "z", unitPrice: 9_000 }]);
    expect(next.selectedCompanyId).toBeUndefined();
    expect(next.companyCleared).toBe(true);
  });
});

describe("the rows of cars", () => {
  const several = toDraft({ ...base, vehiclePrice: 31_000, vehicleItems: rows });

  test("an answer for a row that was removed changes nothing", () => {
    const left = saleDraftReducer(several, { type: "removeCar", index: 1 });
    expect(saleDraftReducer(left, { type: "replaceCar", from: "b", line: { vehicleId: "new", unitPrice: 7_000 } })).toBe(left);
    expect(saleTotal(left)).toBe(19_000);
  });

  test("each car has its own price, and the total follows the rows that are left", () => {
    const dearer = saleDraftReducer(several, { type: "setPrice", index: 1, price: 12_500 });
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

  test("the same price again is not an edit", () => {
    const chosen = toDraft({ ...base, selectedCompanyId: "company_1" });
    expect(saleDraftReducer(chosen, { type: "setPrice", index: 0, price: 20_000 })).toBe(chosen);
  });
});

describe("an edit clears the chosen company", () => {
  const chosen = toDraft({ ...base, selectedCompanyId: "company_1" });
  const edits: SaleDraftAction[] = [
    { type: "replaceCar", from: "a", line: rows[1] },
    { type: "addCar", line: rows[1] },
    { type: "removeCar", index: 0 },
    { type: "setPrice", index: 0, price: 18_000 },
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
