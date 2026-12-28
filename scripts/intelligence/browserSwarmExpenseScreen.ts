/**
 * Drives the expenses screen for the browser attacks, before and after its new design (SCRUM-1207), and reads what a
 * save made there came to. A control that is on neither screen is a failed step: nothing here goes on without it.
 */
import type { Locator, Page } from "@playwright/test";
import { EXPENSE_SCREEN, EXPENSE_WITHHELD } from "../../playwright/fixtures/expenseEither";
import type { ConvexSyncObserver } from "./browserSwarmEconomicAttacks";
import { BrowserSwarmOracleInconclusiveError, type StaleRetryOutcome, type TabOutcome } from "./browserSwarmEconomicOracle";

export const UI_STEP_TIMEOUT_MS = 20_000;
const UI_STEP = { timeout: UI_STEP_TIMEOUT_MS };
const POLL_MS = 200;

const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, POLL_MS));

export async function gotoExpenses(page: Page, orgId: string, timeout = UI_STEP_TIMEOUT_MS, query = ""): Promise<void> {
  await page.goto("/" + orgId + "/expenses" + query, { waitUntil: "domcontentloaded", timeout });
  await page
    .getByRole("button", { name: EXPENSE_SCREEN.open })
    .waitFor({ state: "visible", timeout });
}

/**
 * Opens the list by the expense's own link, which makes either screen read on until it has that expense. A search does
 * not do that on the new screen: it looks only through the rows already read, which are the oldest ones.
 */
export async function gotoExpense(page: Page, orgId: string, expenseId: string): Promise<void> {
  await gotoExpenses(page, orgId, UI_STEP_TIMEOUT_MS, "?highlightId=" + encodeURIComponent(expenseId));
}

/**
 * The buttons of one expense. The old row is a table row that shows them at once and without names: edit is the first,
 * delete the last. The new row folds them under its summary and names them. There only the name counts, because another
 * button that also opens a window can stand in the same place.
 */
export async function expenseRowButtons(row: Locator): Promise<{ edit: Locator; remove: Locator }> {
  await row.waitFor({ state: "visible", ...UI_STEP });
  if ((await row.locator("td").count()) > 0) {
    const buttons = row.getByRole("button");
    return { edit: buttons.first(), remove: buttons.last() };
  }
  if ((await row.locator("details[open]").count()) === 0) await row.locator("summary").click(UI_STEP);
  return {
    edit: row.getByRole("button", { name: "Edit", exact: true }),
    remove: row.getByRole("button", { name: "Delete", exact: true }),
  };
}

export async function openEditDialog(page: Page, orgId: string, expenseId: string): Promise<Locator> {
  await gotoExpense(page, orgId, expenseId);
  const { edit } = await expenseRowButtons(page.locator("#row-" + expenseId));
  await edit.click(UI_STEP);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: EXPENSE_SCREEN.save }).waitFor({ state: "visible", ...UI_STEP });
  await dialog.getByLabel(EXPENSE_SCREEN.what).waitFor({ state: "visible", ...UI_STEP });
  return dialog;
}

export async function setPaidWithAmount(page: Page, dialog: Locator, amount: number): Promise<void> {
  await dialog.getByLabel(EXPENSE_SCREEN.amount).fill(String(amount), UI_STEP);
  // The new screen asks where it was paid from; an answer there means that it is paid.
  const cashBox = dialog.getByText("Cash box", { exact: true });
  const status = dialog.getByLabel("Payment Status");
  await cashBox.or(status).first().waitFor({ state: "visible", ...UI_STEP });
  if ((await cashBox.count()) > 0) {
    await cashBox.click(UI_STEP);
    return;
  }
  await status.click(UI_STEP);
  await page.getByRole("option", { name: "Paid", exact: true }).click(UI_STEP);
}

type UpdateOutcome = TabOutcome & {
  requestId?: number;
  transmittedAmount?: unknown;
  sentSeq?: number | null;
  responseSeq?: number;
};

/** The updates of one expense that one tab sent. The title is no part of it: a stale save can carry another one. */
const updatesSent = (observer: ConvexSyncObserver, pageLabel: string, expenseId: string) =>
  observer.mutations.filter((mutation) => mutation.pageLabel === pageLabel && mutation.args.expenseId === expenseId);

export function sentCount(observer: ConvexSyncObserver, pageLabel: string, expenseId: string): number {
  return updatesSent(observer, pageLabel, expenseId).length;
}

/** The backend's answer to the last save since `sentBefore`; null while there is none. */
function updateAnswered(
  observer: ConvexSyncObserver,
  pageLabel: string,
  expenseId: string,
  sentBefore: number,
): UpdateOutcome | null {
  const request = updatesSent(observer, pageLabel, expenseId).slice(sentBefore).at(-1);
  const response = request && observer.responseFor(pageLabel, request.requestId);
  if (!response) return null;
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

export async function awaitUpdateOutcome(
  observer: ConvexSyncObserver,
  pageLabel: string,
  expenseId: string,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<UpdateOutcome> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    const answered = updateAnswered(observer, pageLabel, expenseId, 0);
    if (answered) return answered;
    await pause();
  }
  return { outcome: "UNKNOWN" };
}

/**
 * Saves the losing tab's stale form again. The backend answers it, or the new screen sees that the expense changed,
 * sends nothing and says so. That sentence counts only when it comes after this save, and then it stays counted when it
 * goes away again. Both are watched until `timeoutMs` is over, the press included, whichever comes first: a save the
 * backend refused does not excuse a screen that then says nothing was sent, and the sentence does not excuse a save that
 * leaves after it. `leftLater` is what the tab has sent so far; `recountNotSent` counts again once the ledger has settled.
 */
export async function retryStaleSave(
  observer: ConvexSyncObserver,
  tab: Readonly<{ page: Page; dialog: Locator; label: string }>,
  expenseId: string,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<StaleRetryOutcome> {
  const withheld = tab.page.getByText(EXPENSE_WITHHELD.changed).first();
  if (await withheld.isVisible()) {
    throw new BrowserSwarmOracleInconclusiveError(
      "the losing tab already said that nothing was sent before its stale retry, so the sentence cannot answer the retry",
    );
  }
  const sentBefore = sentCount(observer, tab.label, expenseId);
  signal.throwIfAborted();
  const deadline = Date.now() + timeoutMs;
  await tab.dialog.getByRole("button", { name: EXPENSE_SCREEN.save }).click({ timeout: timeoutMs });
  let saidNotSent = false;
  for (;;) {
    signal.throwIfAborted();
    const isLastLook = Date.now() >= deadline;
    if (await withheld.isVisible()) saidNotSent = true;
    if (isLastLook) break;
    await pause();
  }
  // Counted after the watch, so a save that left all the same is held against the sentence.
  if (saidNotSent) return { outcome: "NOT_SENT", leftLater: sentCount(observer, tab.label, expenseId) - sentBefore };
  return updateAnswered(observer, tab.label, expenseId, sentBefore) ?? { outcome: "UNKNOWN" };
}

/**
 * What a count of the requests seen from a page proves. One that was seen stands, whatever became of the connection.
 * That none was seen proves something only while the page has an open connection on which the server was heard; it is
 * null otherwise.
 */
export function provenCount(observer: ConvexSyncObserver, pageLabel: string, seen: number): number | null {
  return seen > 0 || observer.heardFrom(pageLabel) ? seen : null;
}

export const NOT_SENT_UNPROVEN =
  "the losing tab said that nothing was sent, but it has no open connection on which the server was heard, so that no save was seen proves nothing";

/** Counts again, once the ledger has settled, what left the tab that said nothing was sent. */
export function recountNotSent(
  observer: ConvexSyncObserver,
  pageLabel: string,
  expenseId: string,
  sentBefore: number,
): StaleRetryOutcome {
  const seen = sentCount(observer, pageLabel, expenseId) - sentBefore;
  return { outcome: "NOT_SENT", leftLater: provenCount(observer, pageLabel, seen) };
}
