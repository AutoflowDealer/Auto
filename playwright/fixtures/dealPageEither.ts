import { getDictionary, type Locale } from "../../lib/i18n/dictionaries";
import type { Locator, Page } from "@playwright/test";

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
  await page.getByTestId("deal-steps").or(page.getByTestId("deal-stage-rail")).first().waitFor({ state: "attached" });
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

/** The mark that the deal is closed: the closing step done, or the earlier header badge. */
export function closedMark(page: Page, locale: Locale = "en"): Locator {
  const badge = page.getByTestId("deal-header").getByText(getDictionary(locale).Closed, { exact: true });
  const step = page.locator('[data-testid="deal-steps"] [data-step="CLOSING"][data-state="DONE"]');
  return badge.or(step);
}
