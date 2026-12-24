import { defineBilingualMessages } from "../../defineBilingualMessages";

export const dealNavigationMessages = defineBilingualMessages({
  /** The Deals list; its newer words are in `dealsDesk.ts`. */
  DealsTitle: ["Deals", "الصفقات"],
  DealKindCash: ["Cash", "نقدي"],
  DealKindFinanced: ["Financed", "مموَّل"],
  SearchDeals: ["Search deals by customer, vehicle, financier or owner", "ابحث في الصفقات بالعميل أو السيارة أو جهة التمويل أو المسؤول"],
  LoadingDeals: ["Loading deals…", "جارٍ تحميل الصفقات…"],
  DealsConsignedTag: ["Consignment", "أمانة"],
  DealsStepDone: ["All steps done", "اكتملت كل الخطوات"],
  DealsFigureNeedsCostAccess: ["Needs cost access", "يتطلب صلاحية التكلفة"],
  DealsFigureNeedsFinanceAccess: ["Needs finance access", "يتطلب صلاحية المالية"],
  DealsFigureNotCalculable: ["Not calculable yet", "غير قابل للحساب بعد"],
  DealsFigureLoading: ["Loading", "جارٍ التحميل"],
  OpenDealRow: ["Open deal", "فتح الصفقة"],
  /** The status history before the deal has recorded any transition. */
  StatusLogEmpty: ["No status changes recorded yet.", "لم تُسجَّل أي تغييرات على الحالة بعد."],

  /** The compact deal header, stage rail and six-fact money summary. */
  BackToDeals: ["Deals", "الصفقات"],
  /** The persistent line after a step is saved and the screen shows it (S7). */
  RecordedLead: ["Recorded.", "تم التسجيل."],
  RecordedNextPrefix: ["Next:", "التالي:"],
  RecordedAllDone: ["Nothing left to do on this deal.", "لا يوجد ما تبقى للقيام به في هذه الصفقة."],
  DismissRecorded: ["Dismiss", "إغلاق"],
  /** Every stage is finished but at least one was not needed: no "complete" claim. */
  DealStagesFinished: ["All stages finished", "انتهت جميع المراحل"],
  DealStagesCompleteCount: ["complete", "مكتملة"],
  DealStagesNotNeededCount: ["not needed", "غير مطلوبة"],
  FinancialSummaryHeading: ["Financial summary", "الملخص المالي"],
  FactCustomer: ["Customer", "العميل"],
  FactFinancier: ["Finance company", "شركة التمويل"],
  FactSupplier: ["Supplier", "المورد"],
  /** Read to assistive technology on every rail node; colour alone is not state. */
  StageStateComplete: ["Complete", "مكتملة"],
  StageStateCurrent: ["Current stage", "المرحلة الحالية"],
  StageStateBlocked: ["Blocked", "متوقفة"],
  StageStatePending: ["Not started", "لم تبدأ"],
  StageStateStopped: ["Will not continue", "لن تستكمل"],
  StageStateNotApplicable: ["Not needed", "غير مطلوبة"],
  ProfitBreakdownToggle: ["How this is calculated", "طريقة الاحتساب"],
  /** The headline is served but its working is not — distinct from "never recorded". */
  ProfitBreakdownUnavailable: ["Breakdown unavailable", "التفصيل غير متاح"],
});
