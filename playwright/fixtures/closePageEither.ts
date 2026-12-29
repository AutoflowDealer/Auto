import { expect, type Locator, type Page } from "@playwright/test";
import { markedMonth, tableRow, type DisplayedPeriodRow } from "./periodCoverage";
import type { UtcMonthPeriod } from "./utcMonthPeriod";

/*
 * The page that closes the month (/accounting/close), before and after its new design (SCRUM-1207).
 *
 * The trusted browser run takes its scripts from main, and meets pull requests with either page.
 *
 * present: a table under the heading "Accounting Periods", and a window "Create Accounting Period".
 * new:
 * - The heading "Close the month", and `data-accounting-page="close"` around the screen under it.
 * - Inside that mark, `#close-months` is in the document only once the server's months were read, also when there are
 *   none. It can then be empty, without height.
 * - In it, every month the server sent has one element with `data-month` ("2026-09": the year and the number the server
 *   holds), `data-state` (the server's own status, "OPEN"), and `data-from` and `data-to` (its first and last day in
 *   UTC, "2026-09-01"). Months that are not open can be folded away, but they are in the document. An open month is
 *   never folded away, and shows the word "Open". It counts as open only while the month and that word are visible.
 * - "Set up a month" opens a window of the same name. In it, "Open it now?" is a group of two radio buttons, "Yes" and
 *   "No, only set it up".
 *
 * The words are written out: a branch's dictionary may have only one page's. The present way goes once the new page is
 * on main.
 */

/** `recentPeriods` in convex/accountingSetup.ts: neither page shows more. */
export const PERIODS_TABLE_LIMIT = 24;

type PeriodSteps = Readonly<{
  /** Every period the page has. */
  readRows: () => Promise<DisplayedPeriodRow[]>;
  /** The word "Open" on this period, as a person sees it. */
  openMark: (label: string) => Locator;
  createOpen: (period: UtcMonthPeriod) => Promise<void>;
}>;

const presentHeading = (page: Page): Locator => page.getByRole("heading", { name: "Accounting Periods", exact: true });
const presentSection = (page: Page): Locator => presentHeading(page).locator("xpath=..");
const NEW_MONTHS = '[data-accounting-page="close"] #close-months';
const newMonths = (page: Page): Locator => page.locator(NEW_MONTHS);

/** Which page is there, from one look at the document. Empty while it is neither. */
function pageSeen(page: Page): Promise<"present" | "new" | ""> {
  return page.evaluate((months) => {
    const shows = (words: string) =>
      Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6")).some(
        // Whitespace counts as Playwright's name matching counts it: a line break in the heading is one space.
        (heading) =>
          heading.textContent?.replace(/\s+/g, " ").trim() === words &&
          heading.checkVisibility({ visibilityProperty: true }),
      );
    if (shows("Close the month") && document.querySelector(months) !== null) return "new";
    return shows("Accounting Periods") ? "present" : "";
  }, NEW_MONTHS);
}

/** The steps of the page that is there. A page with neither fails here, and the error names both. */
export async function periodStepsOf(page: Page): Promise<PeriodSteps> {
  let seen = "" as Awaited<ReturnType<typeof pageSeen>>;
  // Looked at again until it is one of them, also when the look fell in a navigation.
  await expect(async () => {
    seen = await pageSeen(page);
    expect(
      seen,
      `Neither page is there: no heading "Accounting Periods", and no heading "Close the month" with ${NEW_MONTHS}.`,
    ).not.toBe("");
  }).toPass({ timeout: 30_000 });
  if (seen === "new") {
    return {
      readRows: () => readNewMonths(page),
      openMark: (label) =>
        newMonths(page).locator(`[data-month="${label}"][data-state="OPEN"]`).getByText("Open", { exact: true }),
      createOpen: (period) => setUpOpenMonth(page, period),
    };
  }
  return {
    readRows: () => readPresentRows(page),
    openMark: (label) => presentSection(page).getByRole("row").filter({ hasText: label }).getByText("Open", { exact: true }),
    createOpen: (period) => createOpenPeriod(page, period),
  };
}

/**
 * The list and its months are read in one look, so a list that is away for a moment is waited for and never read as
 * empty. The months are marked in UTC days, so the browser's own zone does not matter.
 */
async function readNewMonths(page: Page): Promise<DisplayedPeriodRow[]> {
  const months = await newMonths(page).evaluate(
    (list) => {
      const visible = (element: Element) => element.checkVisibility({ visibilityProperty: true });
      const says = (element: Element) => element.textContent?.replace(/\s+/g, " ").trim() === "Open";
      // Visibility is asked of the innermost element with the word: its parent stays visible when only the word is hidden.
      const isOpenWord = (element: Element) =>
        says(element) && !Array.from(element.children).some(says) && visible(element);
      return Array.from(list.querySelectorAll("[data-month]"), (month) => ({
        label: month.getAttribute("data-month") ?? "",
        status: month.getAttribute("data-state") ?? "",
        range: `${month.getAttribute("data-from") ?? ""} - ${month.getAttribute("data-to") ?? ""}`,
        showsOpen: visible(month) && [month, ...month.querySelectorAll("*")].some(isOpenWord),
      }));
    },
    undefined,
    { timeout: 30_000 },
  );
  return months.map((month) => markedMonth(month.label, month.range, month.status, month.showsOpen));
}

async function setUpOpenMonth(page: Page, period: UtcMonthPeriod): Promise<void> {
  const setUp = page.getByRole("button", { name: "Set up a month", exact: true });
  await expect(
    setUp,
    "Setting up a month needs the finance-management permission; this identity cannot reach the window that does it.",
  ).toBeEnabled();
  await setUp.click();

  const dialog = page.getByRole("dialog", { name: "Set up a month", exact: true });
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

async function readPresentRows(page: Page): Promise<DisplayedPeriodRow[]> {
  await expect(presentHeading(page)).toBeVisible({ timeout: 30_000 });
  // The table formats its dates in the browser's zone; they are the stored UTC
  // day bounds only when that zone is UTC.
  const offsetMinutes = await page.evaluate(() => new Date().getTimezoneOffset());
  if (offsetMinutes !== 0) {
    throw new Error(
      `Cannot read the accounting periods' dates: the browser is ${offsetMinutes} minutes from UTC, and the table shows them in its own zone.`,
    );
  }
  const rows: DisplayedPeriodRow[] = [];
  for (const row of await presentSection(page).getByRole("row").all()) {
    const cells = (await row.getByRole("cell").allInnerTexts()).map((cell) => cell.replace(/\s+/g, " ").trim());
    if (cells.length === 4) rows.push(tableRow(cells[0], cells[1], cells[2]));
  }
  return rows;
}

async function createOpenPeriod(page: Page, period: UtcMonthPeriod): Promise<void> {
  const create = page.getByRole("button", { name: "Create period", exact: true });
  await expect(
    create,
    "Creating an accounting period needs the finance-management permission; this identity cannot reach the screen that does it.",
  ).toBeEnabled();
  await create.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Create Accounting Period");

  // A single UTC month, not the dialog's full-year default (which would
  // overlap another month's period in a shared org). The dialog's labels are
  // not associated with their inputs, so each field is the input that follows
  // its label.
  const field = (label: string) =>
    dialog.locator(`xpath=.//label[normalize-space()="${label}"]/following-sibling::input`);
  await field("Fiscal year").fill(period.fiscalYear);
  await field("Period number").fill(period.periodNumber);
  await field("Start Date").fill(period.startDate);
  await field("End Date").fill(period.endDate);
  await expect(dialog.getByRole("checkbox")).toBeChecked();
  await dialog.getByRole("button", { name: "Create period", exact: true }).click();

  // Durable state, not the toast: the dialog closes only on success. A dialog
  // that stays open means the create did not succeed (for example a server
  // refusal) — nothing is reopened or removed to get past it. The caller then
  // reads the new row back.
  await expect(
    dialog,
    `Creating accounting period ${period.fiscalYear}-${period.periodNumber} did not succeed: the dialog stayed open. This spec does not reopen, lock or delete periods.`,
  ).not.toBeVisible();
}
