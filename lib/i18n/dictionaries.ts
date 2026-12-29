import { commonEn, commonAr } from "./domains/common";
import { shellMessages } from "./domains/shell";
import { searchEn, searchAr } from "./domains/search";
import { dashboardEn, dashboardAr } from "./domains/dashboard";
import { vehiclesEn, vehiclesAr } from "./domains/vehicles";
import { customersEn, customersAr } from "./domains/customers";
import { leadsEn, leadsAr } from "./domains/leads";
import { salesEn, salesAr } from "./domains/sales";
import { financeCockpitErrors } from "./domains/financeCockpitErrors";
import { settingsEn, settingsAr } from "./domains/settings";
import { settingsAdsEn, settingsAdsAr } from "./domains/settingsAds";
import { settingsListsEn, settingsListsAr } from "./domains/settingsLists";
import { settingsAccountEn, settingsAccountAr } from "./domains/settingsAccount";
import { settingsRecordsEn, settingsRecordsAr } from "./domains/settingsRecords";
import { financeCompaniesEn, financeCompaniesAr } from "./domains/financeCompanies";
import { settingsRulesEn, settingsRulesAr } from "./domains/settingsRules";
import { settingsNetworkEn, settingsNetworkAr } from "./domains/settingsNetwork";
import { settingsWebsiteEn, settingsWebsiteAr } from "./domains/settingsWebsite";
import { settingsSocialEn, settingsSocialAr } from "./domains/settingsSocial";
import { expensesEn, expensesAr } from "./domains/expenses";
import { expensesPageEn, expensesPageAr } from "./domains/expensesPage";
import { reportsEn, reportsAr } from "./domains/reports";
import { chatEn, chatAr } from "./domains/chat";
import { socialInboxEn, socialInboxAr } from "./domains/socialInbox";
import { socialSmartReplyEn, socialSmartReplyAr } from "./domains/socialSmartReply";
import { notificationsEn, notificationsAr } from "./domains/notifications";
import { messagesEn, messagesAr } from "./domains/messages";
import { marketplaceEn, marketplaceAr } from "./domains/marketplace";
import { payrollEn, payrollAr } from "./domains/payroll";
import { supportInboxEn, supportInboxAr } from "./domains/supportInbox";
import { suppliersEn, suppliersAr } from "./domains/suppliers";
import { supplierPagesEn, supplierPagesAr } from "./domains/supplierPages";
import { chartOfAccountsEn, chartOfAccountsAr } from "./domains/chartOfAccounts";
import { accountingFrontEn, accountingFrontAr } from "./domains/accountingFront";
import { accountingDuesEn, accountingDuesAr } from "./domains/accountingDues";
import { accountingChequesEn, accountingChequesAr } from "./domains/accountingCheques";
import { accountingCashEn, accountingCashAr } from "./domains/accountingCash";
import { accountingDrawerEn, accountingDrawerAr } from "./domains/accountingDrawer";
import { accountingMatchEn, accountingMatchAr } from "./domains/accountingMatch";
import { accountingJournalEn, accountingJournalAr } from "./domains/accountingJournal";
import { accountingAssetsEn, accountingAssetsAr } from "./domains/accountingAssets";
import { accountingPartnersEn, accountingPartnersAr } from "./domains/accountingPartners";
import { accountingPrepaidEn, accountingPrepaidAr } from "./domains/accountingPrepaid";
import { aiAdminEn, aiAdminAr } from "./domains/aiAdmin";
import { expenseAssistantEn, expenseAssistantAr } from "./domains/expenseAssistant";
import { treasuryEn, treasuryAr } from "./domains/treasury";
import { journalEn, journalAr } from "./domains/journal";
import { cashFlowEn, cashFlowAr } from "./domains/cashFlow";
import { prepaidReclassificationEn, prepaidReclassificationAr } from "./domains/prepaidReclassification";
import { prepaidReclassificationErrorsEn, prepaidReclassificationErrorsAr } from "./domains/prepaidReclassificationErrors";
import { openingExpensePrepaidErrorsEn, openingExpensePrepaidErrorsAr } from "./domains/openingExpensePrepaidErrors";
import { manualJournalCurrencyErrorsEn, manualJournalCurrencyErrorsAr } from "./domains/manualJournalCurrencyErrors";
import { cashDrawerCurrencyErrorsEn, cashDrawerCurrencyErrorsAr } from "./domains/cashDrawerCurrencyErrors";
import { openingExpensePrepaidEn, openingExpensePrepaidAr } from "./domains/openingExpensePrepaid";
import { preSystemRecognitionErrorsEn, preSystemRecognitionErrorsAr } from "./domains/preSystemRecognitionErrors";
import { preSystemRecognitionEn, preSystemRecognitionAr } from "./domains/preSystemRecognition";
import { postCutoverCorrectionErrorsEn, postCutoverCorrectionErrorsAr } from "./domains/postCutoverCorrectionErrors";
import { scrum1082ErrorsEn, scrum1082ErrorsAr } from "./domains/scrum1082Errors";
import { scrum1083ErrorsEn, scrum1083ErrorsAr } from "./domains/scrum1083Errors";
import { manualJournalScreenEn, manualJournalScreenAr } from "./domains/manualJournalScreen";
import { cashBalanceApprovalErrorsEn, cashBalanceApprovalErrorsAr } from "./domains/cashBalanceApprovalErrors";
import { cashDealBalanceEn, cashDealBalanceAr } from "./domains/cashDealBalance";
import { adsEn, adsAr } from "./domains/ads";
import { tasksEn, tasksAr } from "./domains/tasks";
import { quotesEn, quotesAr } from "./domains/quotes";
import { printsEn, printsAr } from "./domains/prints";
import { vehicleLotEn, vehicleLotAr } from "./domains/vehicleLot";
import { vehiclePageEn, vehiclePageAr } from "./domains/vehiclePage";
import { teamChatEn, teamChatAr } from "./domains/teamChat";
import { alertsEn, alertsAr } from "./domains/alerts";
import { dealsDeskEn, dealsDeskAr } from "./domains/dealsDesk";
import { leadsDeskEn, leadsDeskAr } from "./domains/leadsDesk";
import { leadDeskEn, leadDeskAr } from "./domains/leadDesk";
import { customerDeskEn, customerDeskAr } from "./domains/customerDesk";
import { socialDeskEn, socialDeskAr } from "./domains/socialDesk";
import { customerPageEn, customerPageAr } from "./domains/customerPage";
import { teamEn, teamAr } from "./domains/team";
import { marketDeskEn, marketDeskAr } from "./domains/marketDesk";
import { sourcingDeskEn, sourcingDeskAr } from "./domains/sourcingDesk";

export type Locale = "en" | "ar";

const en = {
  ...commonEn,
  ...shellMessages.en,
  ...searchEn,
  ...dashboardEn,
  ...vehiclesEn,
  ...customersEn,
  ...leadsEn,
  ...salesEn,
  ...financeCockpitErrors.en,
  ...settingsEn,
  ...settingsAdsEn,
  ...settingsListsEn,
  ...settingsAccountEn,
  ...settingsRecordsEn,
  ...financeCompaniesEn,
  ...settingsRulesEn,
  ...settingsNetworkEn,
  ...settingsWebsiteEn,
  ...settingsSocialEn,
  ...teamEn,
  ...expensesEn,
  ...expensesPageEn,
  ...reportsEn,
  ...chatEn,
  ...socialInboxEn,
  ...socialSmartReplyEn,
  ...notificationsEn,
  ...messagesEn,
  ...marketplaceEn,
  ...payrollEn,
  ...supportInboxEn,
  ...suppliersEn,
  ...supplierPagesEn,
  ...chartOfAccountsEn,
  ...accountingFrontEn,
  ...accountingDuesEn,
  ...accountingChequesEn,
  ...accountingCashEn,
  ...accountingDrawerEn,
  ...accountingMatchEn,
  ...accountingPartnersEn,
  ...accountingJournalEn,
  ...accountingAssetsEn,
  ...accountingPrepaidEn,
  ...aiAdminEn,
  ...expenseAssistantEn,
  ...treasuryEn,
  ...journalEn,
  ...cashFlowEn,
  ...prepaidReclassificationEn,
  ...prepaidReclassificationErrorsEn,
  ...preSystemRecognitionErrorsEn,
  ...preSystemRecognitionEn,
  ...openingExpensePrepaidErrorsEn,
  ...manualJournalCurrencyErrorsEn,
  ...cashDrawerCurrencyErrorsEn,
  ...openingExpensePrepaidEn,
  ...postCutoverCorrectionErrorsEn,
  ...scrum1082ErrorsEn,
  ...scrum1083ErrorsEn,
  ...manualJournalScreenEn,
  ...cashBalanceApprovalErrorsEn,
  ...cashDealBalanceEn,
  ...adsEn,
  ...tasksEn,
  ...quotesEn,
  ...printsEn,
  ...vehicleLotEn,
  ...vehiclePageEn,
  ...teamChatEn,
  ...alertsEn,
  ...dealsDeskEn,
  ...leadsDeskEn,
  ...leadDeskEn,
  ...customerDeskEn,
  ...socialDeskEn,
  ...customerPageEn,
  ...marketDeskEn,
  ...sourcingDeskEn,
};

/**
 * Typed as `typeof en` rather than cast to it.
 *
 * This was `} as unknown as typeof en`, and that cast is what let the two
 * dictionaries drift: it told the compiler to stop checking, so a key added to
 * English with no Arabic counterpart was silently legal. `t` falls back to the
 * English string when Arabic has no entry, so the result is English text inside
 * an otherwise Arabic RTL screen — no error, nothing in the console. Eight keys
 * had accumulated that way, one of them the validation message a salesperson
 * sees when a quote exceeds the finance company's limit.
 *
 * An annotation instead of a cast makes a missing Arabic translation a
 * compile-time error at the point it is introduced. It is
 * `Record<keyof typeof en, string>` rather than `typeof en` because some domain
 * dictionaries are `as const`, which would otherwise require each Arabic string
 * to equal the English literal — key parity is the property worth enforcing, not
 * value identity. Spread properties are exempt from excess-property checking, so
 * an Arabic-only leftover is still tolerated — and harmless, since `t`'s
 * parameter type is derived from `en`, which makes such a key unreachable.
 */
const ar: Record<keyof typeof en, string> = {
  ...commonAr,
  ...shellMessages.ar,
  ...searchAr,
  ...dashboardAr,
  ...vehiclesAr,
  ...customersAr,
  ...leadsAr,
  ...salesAr,
  ...financeCockpitErrors.ar,
  ...settingsAr,
  ...settingsAdsAr,
  ...settingsListsAr,
  ...settingsAccountAr,
  ...settingsRecordsAr,
  ...financeCompaniesAr,
  ...settingsRulesAr,
  ...settingsNetworkAr,
  ...settingsWebsiteAr,
  ...settingsSocialAr,
  ...teamAr,
  ...expensesAr,
  ...expensesPageAr,
  ...reportsAr,
  ...chatAr,
  ...socialInboxAr,
  ...socialSmartReplyAr,
  ...notificationsAr,
  ...messagesAr,
  ...marketplaceAr,
  ...payrollAr,
  ...supportInboxAr,
  ...suppliersAr,
  ...supplierPagesAr,
  ...chartOfAccountsAr,
  ...accountingFrontAr,
  ...accountingDuesAr,
  ...accountingChequesAr,
  ...accountingCashAr,
  ...accountingDrawerAr,
  ...accountingMatchAr,
  ...accountingPartnersAr,
  ...accountingJournalAr,
  ...accountingAssetsAr,
  ...accountingPrepaidAr,
  ...aiAdminAr,
  ...expenseAssistantAr,
  ...treasuryAr,
  ...journalAr,
  ...cashFlowAr,
  ...prepaidReclassificationAr,
  ...prepaidReclassificationErrorsAr,
  ...preSystemRecognitionErrorsAr,
  ...preSystemRecognitionAr,
  ...openingExpensePrepaidErrorsAr,
  ...manualJournalCurrencyErrorsAr,
  ...cashDrawerCurrencyErrorsAr,
  ...openingExpensePrepaidAr,
  ...postCutoverCorrectionErrorsAr,
  ...scrum1082ErrorsAr,
  ...scrum1083ErrorsAr,
  ...manualJournalScreenAr,
  ...cashBalanceApprovalErrorsAr,
  ...cashDealBalanceAr,
  ...adsAr,
  ...tasksAr,
  ...quotesAr,
  ...printsAr,
  ...vehicleLotAr,
  ...vehiclePageAr,
  ...teamChatAr,
  ...alertsAr,
  ...dealsDeskAr,
  ...leadsDeskAr,
  ...leadDeskAr,
  ...customerDeskAr,
  ...socialDeskAr,
  ...customerPageAr,
  ...marketDeskAr,
  ...sourcingDeskAr,
};

export const dictionaries = {
  en,
  ar,
};

export function getDictionary(locale: Locale) {
  return dictionaries[locale];
}

/**
 * Every key the dictionaries actually define.
 *
 * Components that take a `t` prop should type it as `Translate` rather than
 * `(key: string) => string`. The loose form silently accepts a key that does
 * not exist, and `t` returns the key itself when it can't resolve one — so a
 * typo ships as raw text on screen (that is how "ExportPDF" ended up rendering
 * as a button label and "MessagesExpand" as an aria-label).
 */
export type TranslationKey = keyof typeof en;
export type Translate = (key: TranslationKey) => string;
// force reload 
