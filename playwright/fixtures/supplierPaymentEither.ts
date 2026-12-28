import { expect, type Page } from "@playwright/test";
import { getDictionary } from "../../lib/i18n/dictionaries";

type Language = "en" | "ar";

// The new page's words are written out: this branch's dictionary may not have them.
// The Arabic words are changing from the first to the second: a browser run can meet a page with either.
const FROM_BEFORE: Record<Language, string | RegExp> = { en: "From before the system", ar: /من قبل النظام|من قبل ما يبلّش النظام/ };
const PAY: Record<Language, string> = { en: "Pay the supplier", ar: "ادفع للمورّد" };

/**
 * Pays the whole opening balance of one supplier, in cash, on the special orders page before and after its new design
 * (SCRUM-1207).
 *
 * The trusted browser run takes its scripts from main, and meets pull requests with either page.
 *
 * present: a table row with its own payment button.
 * new: a line that opens, and the payment button inside it.
 *
 * A page with neither fails at the first check. The window after the button is the same on both. The present way goes
 * once the new page is on main.
 */
export async function paySupplierOpeningBalance(page: Page, language: Language, supplierName: string): Promise<void> {
  const words = getDictionary(language);
  const row = page.getByRole("row").filter({ hasText: supplierName });
  const line = page
    .locator("main li")
    .filter({ has: page.locator("details") })
    .filter({ hasText: supplierName })
    .filter({ hasText: FROM_BEFORE[language] });

  // An action's time limit, as for a direct press on the button: a slow page is not a failure. With neither, the error
  // names both. Asked only after this wait: one of the two is on the page by then.
  await row.or(line).waitFor({ state: "visible" });
  if (await line.isVisible()) {
    await line.locator("summary").click();
    await line.getByRole("button", { name: PAY[language], exact: true }).click();
  } else {
    await row.getByRole("button", { name: words.MarkPaid, exact: true }).click();
  }

  const payment = page.getByRole("dialog");
  await expect(payment.getByText(supplierName, { exact: false })).toBeVisible();
  await expect(payment.getByTestId("supplier-payment-amount")).toHaveAttribute("dir", "ltr");
  await payment.getByRole("button", { name: words.ConfirmPayment, exact: true }).click();
  await expect(payment).not.toBeVisible();
}
