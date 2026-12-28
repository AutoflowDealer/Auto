import { test, expect } from "@playwright/test";
import { EXPENSE_SCREEN } from "../fixtures/expenseEither";
import { gotoOrgRoute, testDataSuffix } from "../utils";

test.describe("expenses", () => {
  test("can record a new operational expense", async ({ page }) => {
    await gotoOrgRoute(page, "expenses");
    await page
      .getByRole("button", { name: EXPENSE_SCREEN.open })
      .click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: EXPENSE_SCREEN.open }),
    ).toBeVisible();

    // The day, the kind and where the money came from all have valid defaults
    // (today / other / the cash box): only the name and the amount are asked for.
    const title = `Playwright test expense ${testDataSuffix()}`;
    await dialog.getByLabel(EXPENSE_SCREEN.what).fill(title);
    // The label carries the org currency ("(JOD)"), so match the prefix.
    await dialog.getByLabel(EXPENSE_SCREEN.amount).fill("42");

    await dialog
      .getByRole("button", { name: EXPENSE_SCREEN.submit })
      .click();

    await expect(page.getByText(EXPENSE_SCREEN.recorded)).toBeVisible();
  });
});
