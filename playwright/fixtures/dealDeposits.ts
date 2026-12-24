import { expect, type Page } from "@playwright/test";
import { RECEIVING_BANK_NAME } from "./dealScenarios";

export type DepositTreatment = "RETURN" | "REFUND" | "FORFEIT";

/**
 * A stopped (cancelled) deal still holding the customer's deposit shows it on
 * the deal cockpit (components/applications/cockpit/StoppedDealDepositsPanel):
 * Refund — with the method the cash leaves by, chosen in the confirmation — or
 * Forfeit. RETURN is "decide nothing": the deposit stays HELD on the quote for a
 * later deal, so the step asserts it is still held and moves no money.
 * Runs on the cockpit `cancelDeal` leaves the manager on.
 */
export async function decideDeposit(
  managerPage: Page,
  _customer: string,
  decision: { treatment: DepositTreatment; refundMethod?: "CASH" | "BANK_TRANSFER" | "CHEQUE" | "CARD" },
): Promise<void> {
  const panel = managerPage.getByTestId("deal-deposits");
  // The redesigned page asks for the decision first; the earlier page shows the rows at once.
  const decide = managerPage.getByRole("button", { name: "Decide about the deposit", exact: true });
  await expect(panel.or(decide).first()).toBeVisible({ timeout: 60_000 });
  if (await decide.isVisible()) await decide.click();
  await expect(panel).toBeVisible();
  const heldRow = panel.locator('[data-testid^="deal-deposit-"]').filter({ hasText: "Held" }).first();
  await expect(heldRow).toBeVisible();
  if (decision.treatment === "RETURN") return;

  await heldRow.getByRole("button", { name: decision.treatment === "REFUND" ? "Refund" : "Forfeit", exact: true }).click();
  const confirm = managerPage.getByRole("dialog").filter({ hasText: "Resolve this deposit?" });
  await expect(confirm).toBeVisible();
  if (decision.treatment === "REFUND") {
    const method = { CASH: "Cash", BANK_TRANSFER: "Bank Transfer", CHEQUE: "Cheque", CARD: "Card" }[
      decision.refundMethod ?? "CASH"
    ];
    await confirm.getByRole("combobox").click();
    await managerPage.getByRole("option", { name: method, exact: true }).click();
    if (decision.refundMethod && decision.refundMethod !== "CASH") {
      await confirm.getByRole("combobox", { name: "Bank account received into", exact: true }).click();
      await managerPage.getByRole("option", { name: `${RECEIVING_BANK_NAME} · JOD`, exact: true }).click();
    }
  }
  await confirm
    .getByRole("button", { name: decision.treatment === "REFUND" ? "Confirm Refund" : "Confirm Forfeit" })
    .click();
  await expect(confirm).not.toBeVisible({ timeout: 60_000 });
  await expect(
    panel.getByText(decision.treatment === "REFUND" ? "Refunded" : "Forfeited", { exact: true }).first(),
  ).toBeVisible({ timeout: 60_000 });
}
