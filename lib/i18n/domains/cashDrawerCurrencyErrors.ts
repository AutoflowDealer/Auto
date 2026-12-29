import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * SCRUM-1298: the refusal of a cash drawer whose opening amount was written in another currency. The English equals the text
 * thrown by convex/cashDrawer.ts once its {placeholders} are filled (pinned by lib/i18n/cashDrawerCurrencyErrors.test.ts).
 */
const messages = defineBilingualMessages({
  ServerError_CASH_DRAWER_CURRENCY_NOT_AS_ENTERED: [
    "This amount was written in {enteredCurrency}, but the cash drawer would open in {currentCurrency}. Nothing was saved. Check the currency, then write the amount again.",
    "كُتب هذا المبلغ بعملة {enteredCurrency}، لكن الصندوق سيُفتح بعملة {currentCurrency}. لم يُحفظ أي شيء. تأكد من العملة ثم اكتب المبلغ من جديد.",
  ],
});

export const cashDrawerCurrencyErrorsEn = messages.en;
export const cashDrawerCurrencyErrorsAr = messages.ar;
