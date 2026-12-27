import { test, expect, type Browser, type Page } from "@playwright/test";
import { api } from "../../convex/_generated/api";
import { newContainedContext } from "../containedContext";
import { APPROVER_AUTH_FILE, authenticatedConvexClient, createVehicle, gotoOrgRoute, testDataSuffix } from "../utils";
import { COMPANY_NAME, CUSTOMER_STATUS, ensureFinanceCompany } from "../fixtures/financedDeal";
import {
  askAboveListPrice,
  chooseCar,
  continueButton,
  continueToPriceGate,
  openSale,
  returnToCar,
  saleButton,
} from "../fixtures/saleWizardEither";

/**
 * The *rule* — a below-minimum-profit financed deal needs a manager's approval
 * for that exact profit figure — is enforced and tested server-side in
 * convex/utils/profitApproval.ts and convex/profitApprovalEnforcement.test.ts.
 * Nothing here re-proves it.
 *
 * What only a browser can prove is the wiring around that rule: that the sale
 * wizard surfaces the gate at all, that the Convex subscription carries a
 * manager's verdict back into an already-open wizard without a reload, and
 * that the forward button tracks the verdict. A backend that refuses
 * the sale while the UI happily marches the salesperson to step 4 is still a
 * broken product, and no Convex test can see that.
 *
 * The requester keeps the wizard open. A separate authenticated manager
 * responds in the same dealership. Two tabs in one context would be the
 * same person and could not prove an independent decision.
 *
 * Locale note: every string asserted here comes from t() and would be Arabic
 * under an ar locale ("Approval Required", "Price Uplift Approved", "Request Price Uplift
 * Approval" and the two status sentences are the English halves of the
 * Wizard* keys added by SCRUM-656). auth.setup.ts pins the locale to English
 * via storageState, which every page in the context inherits.
 */

// These tests each do several full navigations plus a cold second page that
// redoes the Clerk handshake and OrgProvider's membership gate, after first
// setting up the finance company the offer needs.
test.describe.configure({ timeout: 180_000 });

// Previously skipped. The cause was a product bug, now fixed: the
// `wizardSnapshot` object in `profitApprovalRequests` (convex/schema.ts) was
// missing the three execution-commission fields that `wizardSnapshotValidator`
// in convex/approvals.ts accepts and that Step1QuoteSetup always sends
// (`manualExecutionCommission`, `manualExecutionFees`,
// `manualIncludesCommissionInDebt` — held in useState with `|| 0` / `?? true`
// initialisers, so never undefined). The args validator let them through and
// `ctx.db.insert` then rejected them as extra fields, which threw inside the
// mutation and — Convex mutations being atomic — rolled the PENDING row back.
// checkPendingApproval had nothing to report, so the alert kept offering the
// button. Guarded now by the validator/schema equality assertion in
// convex/requestProfitApprovalArgs.test.ts.
const MINIMUM_PROFIT = 5000;
const REQUESTED_PROFIT = 100;
const LIST_PRICE = 15_000; // the selling price createVehicle sets

// The new screen only stops a low price once the rest of the finance offer is
// complete, so the offer needs a company and a status it accepts.
const GATE_TERMS = { downPayment: "3000", companyName: COMPANY_NAME, customerStatus: CUSTOMER_STATUS };

/** The sale cannot go forward, and says why. */
async function expectHeldForApproval(page: Page) {
  await expect(page.getByText("Approval Required")).toBeVisible();
  await expect(continueButton(page)).toBeDisabled();
}

async function openBlockedInstallmentQuote(page: Page) {
  await ensureFinanceCompany(page);
  const { model } = await createVehicle(page, {
    model: `E2E-APPROVAL-${testDataSuffix()}`,
    minimumProfit: MINIMUM_PROFIT,
    requireImmediate: true,
  });

  await gotoOrgRoute(page, "sales");

  // Rendered only when the org enables INSTALLMENT in its payment types; no
  // other spec exercises this entry point, so say why it is missing.
  await expect(
    saleButton(page, "installment"),
    "The QA org has no INSTALLMENT payment type enabled, so the financed wizard cannot be opened. Enable it in Settings > Finance for the fixture org."
  ).toBeVisible();
  const screen = await openSale(page, "installment");

  await chooseCar(page, screen, model);
  await askAboveListPrice(page, screen, LIST_PRICE, REQUESTED_PROFIT);

  // The gate is live before anything is submitted: the alert appears under the
  // price, and the deal cannot progress to the customer.
  await expect(page.getByText("Approval Required")).toBeVisible();
  await continueToPriceGate(page, screen, GATE_TERMS);
  await expectHeldForApproval(page);

  return { model, screen };
}

async function signedInUser(page: Page) {
  const client = await authenticatedConvexClient(page);
  const user = await client.query(api.users.getMe, {});
  if (!user?._id) throw new Error("An authenticated dealership user is required.");
  return user._id;
}

async function respondAsManager(browser: Browser, requester: Page, model: string, action: "Approve" | "Refuse") {
  const context = await newContainedContext(browser, { storageState: APPROVER_AUTH_FILE });
  try {
    const page = await context.newPage();
    await gotoOrgRoute(page, "approvals");
    const org = new URL(requester.url()).pathname.split("/")[1];
    expect(org).toBeTruthy();
    expect(new URL(page.url()).pathname).toBe(`/${org}/approvals`);
    const [creator, manager] = await Promise.all([signedInUser(requester), signedInUser(page)]);
    expect(manager, "The manager must be a different user from the requester").not.toBe(creator);
    await respondOnApprovalsPage(page, model, action);
  } finally {
    await context.close();
  }
}

async function respondOnApprovalsPage(page: Page, model: string, action: "Approve" | "Refuse") {

  // The server gives a person only what they may decide: without APPROVE_REQUESTS a price never
  // appears here. Assert that the list arrived before looking for the request, so a permissions
  // problem reports as a permissions problem.
  const first = page.locator('section[aria-labelledby="approval-first"]');
  await expect(
    first.or(page.getByText("No requests are waiting for you.")),
    "The approvals list never arrived. The QA fixture most likely lacks the approve:requests permission."
  ).toBeVisible();

  // The oldest request is the panel on top; a later one is a row that opens in place.
  const row = page.getByTestId("approval-row-PROFIT").filter({ hasText: model });
  const request = first.filter({ hasText: model }).or(row);
  await expect(request).toBeVisible();
  if ((await row.count()) > 0) await row.locator("summary").click();
  const answer = action === "Approve" ? /^Approve/ : /^Refuse$/;
  await request.getByRole("button", { name: answer }).click();
  await page.getByRole("dialog").getByRole("button", { name: answer }).click();
  await expect(request).toHaveCount(0);
}

test.describe("profit approval gate", () => {
  test("a rejected below-minimum deal stays blocked in the wizard", async ({ page, browser }) => {
    const { model } = await openBlockedInstallmentQuote(page);

    await page.getByRole("button", { name: "Request Price Uplift Approval" }).click();
    await expect(
      page.getByText("Approval request is currently pending. Please wait for a manager.")
    ).toBeVisible();

    await respondAsManager(browser, page, model, "Refuse");

    // The wizard is subscribed to checkPendingApproval, so the verdict lands
    // without a reload. The deal must remain un-sellable.
    await expect(
      page.getByText("Your request for this price was rejected.")
    ).toBeVisible();
    await expectHeldForApproval(page);
    await expect(page.getByText("Price Uplift Approved")).toHaveCount(0);
  });

  test("an approved below-minimum deal unblocks the wizard", async ({ page, browser }) => {
    const { model } = await openBlockedInstallmentQuote(page);

    await page.getByRole("button", { name: "Request Price Uplift Approval" }).click();
    await expect(
      page.getByText("Approval request is currently pending. Please wait for a manager.")
    ).toBeVisible();

    await respondAsManager(browser, page, model, "Approve");

    await expect(page.getByText("Price Uplift Approved")).toBeVisible();
    await expect(page.getByText("Approval Required")).toHaveCount(0);
    await expect(continueButton(page)).toBeEnabled();
  });

  test("cutting the profit below the approved amount re-blocks the deal", async ({
    page,
    browser,
  }) => {
    const { model, screen } = await openBlockedInstallmentQuote(page);

    await page.getByRole("button", { name: "Request Price Uplift Approval" }).click();
    await respondAsManager(browser, page, model, "Approve");

    await expect(continueButton(page)).toBeEnabled();

    // An approval is for a specific figure. Dropping the profit below it
    // afterwards must not ride on the earlier verdict.
    await returnToCar(page, screen);
    await askAboveListPrice(page, screen, LIST_PRICE, REQUESTED_PROFIT - 50);

    await expect(page.getByText("Approval Required")).toBeVisible();
    await continueToPriceGate(page, screen, GATE_TERMS);
    await expectHeldForApproval(page);
  });
});
