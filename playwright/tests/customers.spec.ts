import { expect, test } from "@playwright/test";
import { createCustomer, searchCurrentTable } from "../utils";

test.describe("customers", () => {
  test("can create a new customer and see it in the list", async ({ page }) => {
    const { firstName, lastName } = await createCustomer(page);

    await searchCurrentTable(page, lastName);
    await expect(
      page.locator("main li").getByRole("button", { name: `${firstName} ${lastName}`, exact: true }),
    ).toBeVisible();
  });
});
