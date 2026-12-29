import { expect, type Locator, type Page } from "@playwright/test";
import type { DisplayedPeriodRow } from "./periodCoverage";
import type { UtcMonthPeriod } from "./utcMonthPeriod";

/*
 * The page that closes the month (/accounting/close), before and after its new design (SCRUM-1207).
 *
 * The trusted browser run takes its scripts from main, and meets pull requests with either page. The present page has a
 * table under the heading "Accounting Periods"; its steps stay in financedDeal.ts. This file knows the new page:
 *
 * - `#close-months` is on the page only once the server's months were read, also when there are none.
 * - In it, every month the server sent has one element with `data-month` ("2026-09": the year and the number the server
 *   holds), `data-state` (the server's own status, "OPEN"), and `data-from` and `data-to` (its first and last day in
 *   UTC, "2026-09-01"). Older months can be folded away, but they are in the document.
 * - "Set up a month" opens a window of the same name.
 *
 * The words are written out: this branch's dictionary does not have them. The present way goes once the new page is on
 * main.
 */
const SET_UP = "Set up a month";

export const presentPeriodsHeading = (page: Page): Locator =>
  page.getByRole("heading", { name: "Accounting Periods", exact: true });

const newMonths = (page: Page): Locator => page.locator("#close-months");

/** Which of the two pages this is. A page with neither fails here, and the error names both. */
export async function isNewClosePage(page: Page): Promise<boolean> {
  await presentPeriodsHeading(page).or(newMonths(page)).waitFor({ state: "visible", timeout: 30_000 });
  return newMonths(page).isVisible();
}

/** Every month of the new page. Its days are marked in UTC, so the browser's own zone does not matter. */
export async function readNewMonths(page: Page): Promise<DisplayedPeriodRow[]> {
  await expect(newMonths(page)).toBeVisible({ timeout: 30_000 });
  return newMonths(page).locator("[data-month]").evaluateAll((months) =>
    months.map((month) => ({
      label: month.getAttribute("data-month") ?? "",
      status: month.getAttribute("data-state") ?? "",
      range: `${month.getAttribute("data-from") ?? ""} - ${month.getAttribute("data-to") ?? ""}`,
    })),
  );
}

/** The word "Open" on this month, as a person sees it, and the server's status behind it. */
export function newOpenMonth(page: Page, label: string): Locator {
  return newMonths(page)
    .locator(`[data-month="${label}"][data-state="OPEN"]`)
    .getByText("Open", { exact: true });
}

/** Sets up one month and opens it at once. */
export async function setUpOpenMonth(page: Page, period: UtcMonthPeriod): Promise<void> {
  const setUp = page.getByRole("button", { name: SET_UP, exact: true });
  await expect(
    setUp,
    "Setting up a month needs the finance-management permission; this identity cannot reach the window that does it.",
  ).toBeEnabled();
  await setUp.click();

  const dialog = page.getByRole("dialog", { name: SET_UP, exact: true });
  await dialog.getByLabel("Financial year", { exact: true }).fill(period.fiscalYear);
  await dialog.getByLabel("Number of the month in that year", { exact: true }).fill(period.periodNumber);
  await dialog.getByLabel("First day", { exact: true }).fill(period.startDate);
  await dialog.getByLabel("Last day", { exact: true }).fill(period.endDate);
  // The button of a choice is hidden under its words, so the words take the press.
  const openNow = dialog.getByRole("group", { name: "Open it now?", exact: true });
  await openNow.getByText("Yes", { exact: true }).click();
  await expect(openNow.getByRole("radio", { name: "Yes", exact: true })).toBeChecked();
  await dialog.getByRole("button", { name: "Set it up", exact: true }).click();

  // The window closes only when the server has saved the month. The caller then reads the month back.
  await expect(
    dialog,
    `Setting up the month ${period.fiscalYear}-${period.periodNumber} did not succeed: the window stayed open. This spec does not reopen, lock or delete months.`,
  ).toBeHidden();
}
