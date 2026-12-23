import { test, expect } from "@playwright/test";
import { LEADS } from "../fixtures/leadsScreen";
import { createCustomer, gotoOrgRoute } from "../utils";

test.describe("leads", () => {
  test("can create a lead tied to a customer", async ({ page }) => {
    const { firstName, lastName } = await createCustomer(page);

    await gotoOrgRoute(page, "leads");
    await page.getByRole("button", { name: LEADS.add, exact: true }).click();

    const dialog = page.getByRole("dialog", { name: LEADS.add, exact: true });
    await expect(dialog).toBeVisible();

    await dialog.getByLabel(LEADS.customer, { exact: true }).fill(lastName);
    const match = dialog.getByRole("button", { name: `${firstName} ${lastName}` });
    await expect(match).toBeVisible({ timeout: 30_000 });
    await match.click();
    // How they reached us is required, and nothing is chosen for the person.
    await dialog.getByLabel(LEADS.source, { exact: true }).selectOption({ index: 1 });

    await dialog.getByRole("button", { name: LEADS.save, exact: true }).click();

    await expect(page.getByText(LEADS.added, { exact: true })).toBeVisible();
  });
});
