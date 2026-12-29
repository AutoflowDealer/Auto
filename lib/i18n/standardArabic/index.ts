import { customersAr } from "../domains/customers";
import { reportsAr } from "../domains/reports";
import { salesRecordsAr } from "../domains/sales/salesRecords";
import { accountingAssetsStandard } from "./accountingAssets";
import { accountingCashStandard } from "./accountingCash";
import { accountingChequesStandard } from "./accountingCheques";
import { accountingDrawerStandard } from "./accountingDrawer";
import { accountingDuesStandard } from "./accountingDues";
import { accountingFrontStandard } from "./accountingFront";
import { accountingJournalStandard } from "./accountingJournal";
import { accountingMatchStandard } from "./accountingMatch";
import { accountingPartnersStandard } from "./accountingPartners";
import { accountingPrepaidStandard } from "./accountingPrepaid";
import { adsStandard } from "./ads";
import { aiAdminStandard } from "./aiAdmin";
import { alertsStandard } from "./alerts";
import { cashBalanceApprovalErrorsStandard } from "./cashBalanceApprovalErrors";
import { cashFlowStandard } from "./cashFlow";
import { commonStandard } from "./common";
import { customerDeskStandard } from "./customerDesk";
import { customerPageStandard } from "./customerPage";
import { customersStandard } from "./customers";
import { dashboardStandard } from "./dashboard";
import { dealsDeskStandard } from "./dealsDesk";
import { expensesStandard } from "./expenses";
import { expensesPageStandard } from "./expensesPage";
import { financeCompaniesStandard } from "./financeCompanies";
import { leadDeskStandard } from "./leadDesk";
import { leadsStandard } from "./leads";
import { leadsDeskStandard } from "./leadsDesk";
import { manualJournalScreenStandard } from "./manualJournalScreen";
import { marketDeskStandard } from "./marketDesk";
import { marketplaceStandard } from "./marketplace";
import { notificationsStandard } from "./notifications";
import { notificationsWithheldStandard } from "./notificationsWithheld";
import { printsStandard } from "./prints";
import { quotesStandard } from "./quotes";
import { approvalStandard } from "./sales/approvals";
import { customerReceiptStandard } from "./sales/customerReceipts";
import { dealPageStandard } from "./sales/dealPage";
import { dealPageAnswersStandard } from "./sales/dealPageAnswers";
import { dealPageReasonsStandard } from "./sales/dealPageReasons";
import { financeApplicationsStandard } from "./sales/financeApplications";
import { salesOperationsStandard } from "./sales/salesOperations";
import { salesQuotationsStandard } from "./sales/salesQuotations";
import { salesRecordsStandard } from "./sales/salesRecords";
import { saleWizardStandard } from "./sales/saleWizard";
import { settlementErrorsStandard } from "./sales/settlementErrors";
import { searchStandard } from "./search";
import { settingsStandard } from "./settings";
import { settingsAccountStandard } from "./settingsAccount";
import { settingsAdsStandard } from "./settingsAds";
import { settingsListsStandard } from "./settingsLists";
import { settingsNetworkStandard } from "./settingsNetwork";
import { settingsRecordsStandard } from "./settingsRecords";
import { settingsRulesStandard } from "./settingsRules";
import { settingsSocialStandard } from "./settingsSocial";
import { settingsWebsiteStandard } from "./settingsWebsite";
import { shellStandard } from "./shell";
import { socialDeskStandard } from "./socialDesk";
import { socialInboxStandard } from "./socialInbox";
import { socialSmartReplyStandard } from "./socialSmartReply";
import { sourcingDeskStandard } from "./sourcingDesk";
import { supplierNavigationStandard } from "./supplierNavigation";
import { supplierPagesStandard } from "./supplierPages";
import { suppliersStandard } from "./suppliers";
import { supportInboxStandard } from "./supportInbox";
import { tasksStandard } from "./tasks";
import { teamStandard } from "./team";
import { teamChatStandard } from "./teamChat";
import { treasuryStandard } from "./treasury";
import { vehicleDetailStandard } from "./vehicleDetails";
import { vehicleLotStandard } from "./vehicleLot";
import { vehiclePageStandard } from "./vehiclePage";
import { vehiclesStandard } from "./vehicles";

// The order of dictionaries.ts and domains/sales.ts, so that a key defined
// twice is answered by the same domain here as there. A domain whose Arabic is
// formal already has no file. Where a text is missing, `t` shows the present one.
export const standardArabic: Readonly<Record<string, string>> = {
  ...commonStandard,
  ...shellStandard,
  ...searchStandard,
  ...dashboardStandard,
  ...vehicleDetailStandard,
  ...vehiclesStandard,
  ...customersStandard,
  ...leadsStandard,
  // domains/sales.ts
  ...settlementErrorsStandard,
  ...salesRecordsStandard,
  ...approvalStandard,
  ...salesOperationsStandard,
  ...financeApplicationsStandard,
  ...salesQuotationsStandard,
  ...customerReceiptStandard,
  ...dealPageStandard,
  ...dealPageAnswersStandard,
  ...dealPageReasonsStandard,
  ...saleWizardStandard,
  // dictionaries.ts again
  ...settingsStandard,
  ...settingsAdsStandard,
  ...settingsListsStandard,
  ...settingsAccountStandard,
  ...settingsRecordsStandard,
  ...financeCompaniesStandard,
  ...settingsRulesStandard,
  ...settingsNetworkStandard,
  ...settingsWebsiteStandard,
  ...settingsSocialStandard,
  ...teamStandard,
  ...expensesStandard,
  ...expensesPageStandard,
  ...socialInboxStandard,
  ...socialSmartReplyStandard,
  ...notificationsStandard,
  ...notificationsWithheldStandard,
  ...marketplaceStandard,
  ...supportInboxStandard,
  ...suppliersStandard,
  ...supplierNavigationStandard,
  ...supplierPagesStandard,
  ...accountingFrontStandard,
  ...accountingDuesStandard,
  ...accountingChequesStandard,
  ...accountingCashStandard,
  ...accountingDrawerStandard,
  ...accountingMatchStandard,
  ...accountingPartnersStandard,
  ...accountingJournalStandard,
  ...accountingAssetsStandard,
  ...accountingPrepaidStandard,
  ...aiAdminStandard,
  ...treasuryStandard,
  ...cashFlowStandard,
  ...manualJournalScreenStandard,
  ...cashBalanceApprovalErrorsStandard,
  ...adsStandard,
  ...tasksStandard,
  ...quotesStandard,
  ...printsStandard,
  ...vehicleLotStandard,
  ...vehiclePageStandard,
  ...teamChatStandard,
  ...alertsStandard,
  ...dealsDeskStandard,
  ...leadsDeskStandard,
  ...leadDeskStandard,
  ...customerDeskStandard,
  ...socialDeskStandard,
  ...customerPageStandard,
  ...marketDeskStandard,
  ...sourcingDeskStandard,
  // Defined in two domains. The one on screen has no standard text, because its
  // Arabic is formal already, so the other domain's text must not take its place.
  ImportCustomersDesc: customersAr.ImportCustomersDesc,
  RowsHaveErrors: customersAr.RowsHaveErrors,
  Contact: customersAr.Contact,
  TotalCost: reportsAr.TotalCost,
  Salesperson: salesRecordsAr.Salesperson,
  // 11 to 99 take the accusative (99 يومًا); 100 to 102, 200 to 202 and so on
  // the genitive (100 يوم), which is `_other` in the domain files. Jordanian
  // says both alike, so the domain files of the texts below have no `_many`. A
  // domain file that has one is translated in its own file, like sourcingDesk.
  AheadBroken_many: "[{n} مصروفًا] يحتاج إلى محاولة أخرى.",
  AheadCosts_many: "{n} مصروفًا",
  AheadMissing_many: "كان يجب احتساب [{amount}] من {n} مصروفًا حتى الآن.",
  AheadMonths_many: "احتُسب {done} من {n} شهرًا",
  AheadQueued_many: "يوجد {n} مصروفًا لم يدخل مبلغ منها الدفاتر بعد.",
  AheadResFine_many: "{n} مصروفًا كانت محتسبة حتى اليوم.",
  AheadSaidCounted_many: "احتُسب {n} شهرًا.",
  AheadSent_many: "أُرسل {n} مبلغًا إلى الدفاتر مرة أخرى.",
  AheadTheirs_many: "[{n} تصحيحًا طلبته أنت] ينتظر القرار.",
  AheadUnchecked_many: "تعذّر علينا التحقق من {n} مصروفًا، لذا لا يشملها المجموع.",
  AheadYours_many: "[{n} تصحيحًا] ينتظر قرارك.",
  BillPeople_many: "{n} شخصًا",
  BooksTodoCheques_many: "{n} شيكًا موعده خلال أسبوع",
  BooksWaiting_many: "{n} طلبًا ينتظر قرارك",
  CarDepositsHere_many: "{n} عربونًا لدينا",
  CarExpenseCount_many: "{n} مصروفًا",
  ChequesBack_many: "{n} شيكًا رجع من البنك",
  ChequesHeld_many: "معك {n} شيكًا.",
  ChequesPassed_many: "مضى على موعده {n} يومًا",
  CrewPeople_many: "{n} شخصًا",
  CrewRoleGone_many: "حُذف دور [{n} شخصًا].",
  DuesLateDays_many: "متأخرة {n} يومًا",
  DuesLatePeople_many: "{n} عميلًا متأخرًا",
  LotDays_many:"{n} يومًا",
  LotEntered_many: "أُضيفت منذ {n} يومًا",
  LotHere_many: "لدينا منذ {n} يومًا",
  LotRequests_many: "[{n} طلبًا] بشأن سياراتك بانتظار موافقتك",
  ManWaiting_many: "[{n} قيدًا] ينتظر القرار.",
  ManYours_many: "[{n} قيدًا] ينتظر قرارك.",
  MatchBlankLines_many: "{n} سطرًا خانة المبلغ فيها فارغة، وستُرفع بقيمة صفر. راجع عمود المبلغ.",
  MatchLeft_many: "بقي [{n} سطرًا] عند {bank}.",
  MatchLines_many: "{n} سطرًا",
  MatchSameLines_many: "منها {n} سطرًا موجودة هنا من قبل. إذا رفعتها، فستُضاف مرة ثانية.",
  MatchUnreadLines_many: "{n} سطرًا تعذّرت علينا قراءة تاريخها أو مبلغها، ولن تُرفع.",
  MatchWasUploaded_many: "رُفع {n} سطرًا.",
  MatchWillAdd_many: "سيُرفع {n} سطرًا.",
  ProspectDays_many: "{n} يومًا",
  ProspectQuoteCount_many: "{n} عرضًا",
  ProspectSaidGiven_many: "أُسند {n} عميلًا محتملًا إلى البائع",
  ProspectSaidLost_many: "سُجِّل السبب لـ {n} عميلًا محتملًا",
  ProspectSaidStage_many: "تغيّرت مرحلة {n} عميلًا محتملًا",
  QuoAge_many: "أُعدّ منذ {n} يومًا",
  QuoAsked_many: "طُلب منذ {n} يومًا",
  QuoSaved_many: "آخر حفظ منذ {n} يومًا",
  SetSocOwn_many: "{n} نصًا كتبتها أنت",
  SetSocReadySum_many: "{n} ردًا، بالتناوب",
  ShowDays_many: "{n} يومًا",
  SpendCount_many: "{n} مصروفًا",
  SpendMonths_many: "{n} شهرًا",
  SpendWaiting_many: "[{n} مصروفًا] لم يُدفع بعد",
  SupAllChecked_many: "تحققنا من كل الحسابات، وهي {n} حسابًا.",
  SupLateDays_many: "متأخرة {n} يومًا",
  SupLeadLateDays_many: "علينا {amount} متأخرة لـ {name}. [أقدمها متأخرة {n} يومًا.]",
  SupLeadMany_many: "في الحسابات التي تمكّنا من قراءتها هنا، علينا مبالغ لـ {n} مورّدًا.",
  SupOldestLate_many: "أقدمها متأخرة {n} يومًا",
  SupOneLateDays_many: "علينا لهذا المورّد {amount}، [متأخرة {n} يومًا.]",
  SupSomeChecked_many: "تحققنا هنا من {n} حسابًا. وقد يكون هناك غيرها.",
  TellNeeds_many: "{n} إشعارًا ينتظرك",
};
