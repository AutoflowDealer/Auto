import { expect, type Locator, type Page } from "@playwright/test";
import { getDictionary, type Locale } from "../../lib/i18n/dictionaries";
import { exactlyOneOf } from "./dealPageEither";

/**
 * The sale screen, before and after its steps were reordered.
 *
 * The trusted rehearsal runs main's harness against the branch it tests, so these
 * do what a seller does on either screen.
 *
 * present: one button per payment way; car, price and finance terms share step 1.
 * new: one button; car and price, then the payment way and finance terms, then the customer.
 */
export type SaleScreen = "present" | "new";
export type SaleKind = "cash" | "installment";

// The new screen's words are written out: this branch's dictionary may not have them.
const CONTINUE: Record<Locale, string> = { en: "Continue", ar: "كمّل" };
const START_AGAIN: Record<Locale, string> = { en: "Start again", ar: "ابدأ من جديد" };
const CASH: Record<Locale, string> = { en: "Cash", ar: "كاش" };
const FINANCE: Record<Locale, string> = { en: "Through a finance company", ar: "عن طريق شركة تمويل" };

/** The button that opens a sale of this kind; the new screen has one for both. */
export const saleButton = (page: Page, kind: SaleKind): Locator =>
  page.locator(`#btn-new-${kind}-sale`).or(page.locator("#btn-new-sale"));

/** What a freshly opened sale shows first: the car, or an offer to resume a saved one. */
const saleOpened = (page: Page, locale: Locale = "en"): Locator => {
  const copy = getDictionary(locale);
  return page
    .getByRole("button", { name: copy.StartFresh })
    .or(page.getByRole("button", { name: copy.SelectAvailableVehicle }))
    .or(page.getByRole("button", { name: START_AGAIN[locale], exact: true }))
    .or(page.getByTestId("car-picker"));
};

/** The step's forward button: "Next" before, "Continue" now. */
export const continueButton = (page: Page, locale: Locale = "en"): Locator =>
  page.getByRole("button", { name: exactlyOneOf(getDictionary(locale).Next, CONTINUE[locale]) });

/** Opens a sale from the sales list, leaving any saved draft behind. */
export async function openSale(page: Page, kind: SaleKind, locale: Locale = "en"): Promise<SaleScreen> {
  const copy = getDictionary(locale);
  await saleButton(page, kind).click();

  const startFresh = page.getByRole("button", { name: copy.StartFresh });
  const selectCar = page.getByRole("button", { name: copy.SelectAvailableVehicle });
  const startAgain = page.getByRole("button", { name: START_AGAIN[locale], exact: true });
  const carPicker = page.getByTestId("car-picker");
  // Raced, not counted: the dialog is still arriving, and an immediate count() reads nothing.
  await expect(saleOpened(page, locale).first()).toBeVisible();

  if (await startAgain.or(carPicker).first().isVisible()) {
    if (await startAgain.isVisible()) await startAgain.click();
    await expect(carPicker).toBeVisible();
    return "new";
  }
  if (await startFresh.isVisible()) await startFresh.click();
  await expect(selectCar).toBeVisible();
  return "present";
}

export async function chooseCar(
  page: Page,
  screen: SaleScreen,
  model: string,
  locale: Locale = "en",
): Promise<void> {
  const car = new RegExp(model);
  if (screen === "new") {
    const picker = page.getByTestId("car-picker");
    await picker.locator('input[type="search"]').fill(model);
    await picker.getByRole("button", { name: car }).click();
    return;
  }
  await page.getByRole("button", { name: getDictionary(locale).SelectAvailableVehicle }).click();
  await page.keyboard.type(model);
  await page.getByRole("button", { name: car }).click();
}

/** Asks `extra` above the list price: a markup field before, the price itself now. */
export async function askAboveListPrice(
  page: Page,
  screen: SaleScreen,
  listPrice: number,
  extra: number,
): Promise<void> {
  if (screen === "new") {
    await page.locator('input[name="vehiclePrice"]').fill(String(listPrice + extra));
    return;
  }
  await page.getByLabel("Markup added to base price", { exact: true }).fill(String(extra));
}

/** Brings up the finance terms. Before, they are already under the car. */
export async function openFinanceTerms(page: Page, screen: SaleScreen, locale: Locale = "en"): Promise<void> {
  if (screen === "present") return;
  await continueButton(page, locale).click();

  const choice = page.getByTestId("payment-choice");
  const firstPayment = page.locator('input[name="downPayment"]');
  // A dealership that only finances is not asked, and one that was asked is not asked twice.
  await expect(choice.or(firstPayment)).toBeVisible();
  if (await choice.isVisible()) {
    await choice.getByRole("button", { name: new RegExp(`^${FINANCE[locale]}`) }).click();
  }
  await expect(firstPayment).toBeVisible();
}

/** From the car of a cash sale to its customer. */
export async function openCashCustomer(page: Page, screen: SaleScreen, locale: Locale = "en"): Promise<void> {
  await continueButton(page, locale).click();
  if (screen === "present") return;

  const choice = page.getByTestId("payment-choice");
  const search = page.getByPlaceholder(getDictionary(locale).CustomerSearchPlaceholder);
  // A dealership that only takes cash is not asked.
  await expect(choice.or(search)).toBeVisible();
  if (await choice.isVisible()) {
    await choice.getByRole("button", { name: new RegExp(`^${CASH[locale]}`) }).click();
  }
  await expect(search).toBeVisible();
}

/**
 * A first payment of the whole price or more holds the sale at the finance terms.
 * Before, "Next" can be pressed and nothing happens; now "Continue" is disabled.
 */
export async function expectHeldAtTerms(page: Page, screen: SaleScreen): Promise<void> {
  if (screen === "new") await expect(continueButton(page)).toBeDisabled();
  else await continueButton(page).click();
  await expect(page.getByPlaceholder(getDictionary("en").CustomerSearchPlaceholder)).toHaveCount(0);
}

/**
 * A first payment below zero is refused when the seller tries to go on. Before,
 * the field is marked invalid; now the step says why beside the terms.
 */
export async function expectNegativeFirstPaymentRefused(page: Page, screen: SaleScreen): Promise<void> {
  const copy = getDictionary("en");
  await continueButton(page).click();
  if (screen === "new") {
    await expect(page.getByRole("alert").filter({ hasText: copy.DownPaymentMustBeBelowPrice })).toBeVisible();
  } else {
    await expect(page.locator('input[name="downPayment"]')).toHaveAttribute("aria-invalid", "true");
  }
  await expect(page.getByPlaceholder(copy.CustomerSearchPlaceholder)).toHaveCount(0);
}

/** The new screen drops the chosen company when the first payment changes. */
export async function chooseCompanyAgain(page: Page, screen: SaleScreen, companyName: string): Promise<void> {
  if (screen === "new") await page.getByText(companyName, { exact: false }).first().click();
}

export type PriceGateTerms = { downPayment: string; companyName: string; customerStatus: string };

/**
 * Goes to where a price below the minimum stops a financed sale. Before, that is
 * step 1 itself. Now step 1 lets it through, and the finance step holds it once
 * the offer is otherwise complete.
 */
export async function continueToPriceGate(page: Page, screen: SaleScreen, terms: PriceGateTerms): Promise<void> {
  if (screen === "present") return;
  await openFinanceTerms(page, screen);
  await page.locator('input[name="downPayment"]').fill(terms.downPayment);
  await page.locator('input[name="termMonths"]').fill("60");
  await page.getByRole("checkbox", { name: terms.customerStatus }).check();
  // A changed price drops the company, so it is chosen each time.
  await page.getByText(terms.companyName, { exact: true }).first().click();
}

/** Back to the car and its price, from wherever `continueToPriceGate` left the sale. */
export async function returnToCar(page: Page, screen: SaleScreen): Promise<void> {
  if (screen === "present") return;
  const back = page.getByRole("button", { name: getDictionary("en").Back, exact: true });
  const choice = page.getByTestId("payment-choice");
  const price = page.locator('input[name="vehiclePrice"]');
  await back.click();
  await expect(choice.or(price)).toBeVisible();
  if (await choice.isVisible()) await back.click();
  await expect(price).toBeVisible();
}
