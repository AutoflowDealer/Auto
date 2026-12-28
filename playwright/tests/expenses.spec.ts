import { test, expect } from "@playwright/test";
import { gotoOrgRoute, testDataSuffix } from "../utils";

test.describe("expenses", () => {
  test("can record a new operational expense", async ({ page }) => {
    await gotoOrgRoute(page, "expenses");
    await page
      .getByRole("button", { name: "Record an expense", exact: true })
      .click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Record an expense" }),
    ).toBeVisible();

    // The day, the kind and where the money came from all have valid defaults
    // (today / something else / the cash box): only the name and the amount are asked for.
    const title = `Playwright test expense ${testDataSuffix()}`;
    await dialog.getByLabel("What was it for?").fill(title);
    // The label carries the org currency ("How much? (JOD)"), so match the prefix.
    await dialog.getByLabel(/^How much\? \(/).fill("42");

    await dialog
      .getByRole("button", { name: "Record it", exact: true })
      .click();

    await expect(page.getByText("The expense is recorded.")).toBeVisible();
  });
});
