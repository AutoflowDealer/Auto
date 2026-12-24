/// <reference types="jest" />
import { render } from "@testing-library/react-native";

import { ThemeProvider } from "../../providers/ThemeProvider";
import { ExpenseTotalRow, RelationAmount, WorkTaskCost } from "./VehicleRelationAmounts";

jest.mock("../../providers/LocaleProvider", () => ({ useLocale: () => ({ locale: "en", isRtl: false, t: (key: string) => key }) }));

function renderRows(value: number | undefined) {
  return render(
    <ThemeProvider>
      <RelationAmount value={value} />
      <ExpenseTotalRow expenses={[{ amount: value }]} />
      <WorkTaskCost partsCost={value} laborCost={value} />
    </ThemeProvider>
  );
}

test("rows without an amount render no money", async () => {
  const view = await renderRows(undefined);
  expect(view.queryByText(/\d/)).toBeNull();
  expect(view.queryByText("Total expenses")).toBeNull();
});

test("rows with an amount render it and the total", async () => {
  const view = await renderRows(12);
  expect(view.getByText("Total expenses")).toBeTruthy();
  expect(view.getAllByText(/12/)).toHaveLength(2);
  expect(view.getByText(/24/)).toBeTruthy();
});
