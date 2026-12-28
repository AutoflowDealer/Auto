/**
 * Drives the expenses screen for the browser attacks, before and after its new design (SCRUM-1207), and reads what a
 * save made there came to. A control that is on neither screen is a failed step: nothing here goes on without it.
 */
import type { Locator, Page } from "@playwright/test";
import { EXPENSE_SCREEN, EXPENSE_WITHHELD } from "../../playwright/fixtures/expenseEither";
import type { ConvexSyncObserver } from "./browserSwarmEconomicAttacks";
import { BrowserSwarmOracleInconclusiveError, type StaleRetryOutcome, type TabOutcome } from "./browserSwarmEconomicOracle";

export const UI_STEP_TIMEOUT_MS = 20_000;
const POLL_MS = 200;

const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, POLL_MS));

export async function gotoExpenses(page: Page, orgId: string, timeout = UI_STEP_TIMEOUT_MS): Promise<void> {
  await page.goto("/" + orgId + "/expenses", { waitUntil: "domcontentloaded" });
  await page
    .getByRole("button", { name: EXPENSE_SCREEN.open })
    .waitFor({ state: "visible", timeout });
}

/**
 * The buttons of one expense. The old row shows them at once and without names: edit is the first, delete the last.
 * The new row folds them under its summary and names them. There only the name counts, because another button that
 * also opens a window can stand in the same place.
 */
export async function expenseRowButtons(row: Locator): Promise<{ edit: Locator; remove: Locator }> {
  await row.waitFor({ state: "visible", timeout: UI_STEP_TIMEOUT_MS });
  const summary = row.locator("summary");
  if ((await summary.count()) === 0) {
    const buttons = row.getByRole("button");
    return { edit: buttons.first(), remove: buttons.last() };
  }
  if ((await row.locator("details[open]").count()) === 0) await summary.click({ timeout: UI_STEP_TIMEOUT_MS });
  return {
    edit: row.getByRole("button", { name: "Edit", exact: true }),
    remove: row.getByRole("button", { name: "Delete", exact: true }),
  };
}

export async function openEditDialog(page: Page, orgId: string, title: string, expenseId: string): Promise<Locator> {
  await gotoExpenses(page, orgId);
  // Search exhausts the paginated list, so the row is reachable however many
  // expenses the shared preview already holds.
  await page.getByPlaceholder(EXPENSE_SCREEN.search).fill(title);
  const { edit } = await expenseRowButtons(page.locator("#row-" + expenseId));
  await edit.click({ timeout: UI_STEP_TIMEOUT_MS });
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: EXPENSE_SCREEN.save })
    .waitFor({ state: "visible", timeout: UI_STEP_TIMEOUT_MS });
  await dialog.getByLabel(EXPENSE_SCREEN.what).waitFor({ state: "visible" });
  return dialog;
}

export async function setPaidWithAmount(page: Page, dialog: Locator, amount: number): Promise<void> {
  await dialog.getByLabel(EXPENSE_SCREEN.amount).fill(String(amount));
  // The new screen asks where it was paid from; an answer there means that it is paid.
  const cashBox = dialog.getByText("Cash box", { exact: true });
  if ((await cashBox.count()) > 0) {
    await cashBox.click();
    return;
  }
  await dialog.getByLabel("Payment Status").click();
  await page.getByRole("option", { name: "Paid", exact: true }).click();
}

export async function awaitUpdateOutcome(
  observer: ConvexSyncObserver,
  pageLabel: string,
  title: string,
  sentBefore: number,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<
  TabOutcome & {
    requestId?: number;
    transmittedAmount?: unknown;
    sentSeq?: number | null;
    responseSeq?: number;
  }
> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    const sent = observer
      .mutationsFor(title)
      .filter((mutation) => mutation.pageLabel === pageLabel)
      .slice(sentBefore);
    const request = sent[sent.length - 1];
    if (request) {
      const response = observer.responseFor(pageLabel, request.requestId);
      if (response) {
        const evidence = {
          requestId: request.requestId,
          transmittedAmount: request.args.amount,
          sentSeq: request.sentSeq,
          responseSeq: response.receivedSeq,
        };
        return response.success
          ? { outcome: "SUCCESS", ...evidence }
          : { outcome: "REFUSED", message: response.errorText ?? "", ...evidence };
      }
    }
    await pause();
  }
  return { outcome: "UNKNOWN" };
}

export function sentCount(observer: ConvexSyncObserver, pageLabel: string, title: string): number {
  return observer.mutationsFor(title).filter((mutation) => mutation.pageLabel === pageLabel).length;
}

/**
 * Saves the losing tab's stale form again. The backend answers it, or the new screen sees that the expense changed,
 * sends nothing and says so. That sentence counts only when it comes after this save. `leftLater` is what the tab has
 * sent so far; the caller counts again, and reads what the backend holds, once the ledger has settled.
 */
export async function retryStaleSave(
  observer: ConvexSyncObserver,
  tab: Readonly<{ page: Page; dialog: Locator; label: string }>,
  title: string,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<StaleRetryOutcome> {
  const withheld = tab.page.getByText(EXPENSE_WITHHELD.changed).first();
  if (await withheld.isVisible()) {
    throw new BrowserSwarmOracleInconclusiveError(
      "the losing tab already said that nothing was sent before its stale retry, so the sentence cannot answer the retry",
    );
  }
  const sentBefore = sentCount(observer, tab.label, title);
  signal.throwIfAborted();
  await tab.dialog.getByRole("button", { name: EXPENSE_SCREEN.save }).click();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    // Counted after the sentence is read, so a save that left all the same is held against it.
    const said = await withheld.isVisible();
    const sent = sentCount(observer, tab.label, title) - sentBefore;
    if (said) return { outcome: "NOT_SENT", leftLater: sent };
    if (sent > 0) {
      return awaitUpdateOutcome(observer, tab.label, title, sentBefore, Math.max(0, deadline - Date.now()), signal);
    }
    await pause();
  }
  return { outcome: "UNKNOWN" };
}
