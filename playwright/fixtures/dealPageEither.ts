import { getDictionary, type Locale } from "../../lib/i18n/dictionaries";
import { expect, type Locator, type Page } from "@playwright/test";

/*
 * The trusted rehearsal runs main's harness against the branch it tests, so these find a control on the deal page with
 * its sections and on the page before it.
 */

const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A control whose whole name is one of these. */
export function exactlyOneOf(...names: string[]): RegExp {
  return new RegExp(`^(${names.map(literal).join("|")})$`);
}

/** Text that carries one of these. */
export function anyOf(...texts: string[]): RegExp {
  return new RegExp(texts.map(literal).join("|"));
}

export const sectionHeadings = (page: Page): Locator => page.locator('[data-testid^="deal-section-"] h3 > button');

/** Opens every closed section. A page without sections is left as it is. */
export async function openDealSections(page: Page): Promise<void> {
  // Both pages draw the header together with the rest; the earlier page folds the stage rail away on a finished deal.
  await page.getByTestId("deal-header").first().waitFor({ state: "attached" });
  const closed = page.locator('[data-testid^="deal-section-"] h3 > button[aria-expanded="false"]');
  while ((await closed.count()) > 0) await closed.first().click();
}

/**
 * Open every section of the deal page.
 *
 * The sections start closed (`hidden`, not unmounted), so a spec that reads a
 * figure or presses a button in one opens it first, as an operator would.
 * Idempotent: it only clicks sections that are closed.
 */
export async function openDealDetails(page: Page): Promise<void> {
  // The page before the sections folded the same panels behind one toggle.
  const toggle = page.getByTestId("deal-details-toggle");
  await expect(toggle.or(sectionHeadings(page)).first()).toBeVisible();
  if ((await toggle.count()) > 0) {
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    return;
  }
  const closed = page.locator('[data-testid^="deal-section-"] h3 > button[aria-expanded="false"]');
  while ((await closed.count()) > 0) await closed.first().click();
}

/** Presses an item of the options menu; the earlier page shows it on the page itself. */
export async function pressDealOption(page: Page, testId: string): Promise<void> {
  const options = page.getByTestId("deal-options");
  const item = page.getByTestId(testId);
  await options.or(item).first().waitFor();
  if (await options.isVisible()) await options.click();
  await item.click();
}

/** A deal's line in the deals list that carries this text: a list item, or a table row in the list before it. */
export function dealsListRow(page: Page, text: string): Locator {
  return page.locator(':is(li, tr)[data-testid^="deal-row-"]').filter({ hasText: text }).first();
}

/** The mark that the deal is closed: the closing step done, or the earlier header badge. */
export function closedMark(page: Page, locale: Locale = "en"): Locator {
  const badge = page.getByTestId("deal-header").getByText(getDictionary(locale).Closed, { exact: true });
  const step = page.locator('[data-testid="deal-steps"] [data-step="CLOSING"][data-state="DONE"]');
  return badge.or(step);
}
