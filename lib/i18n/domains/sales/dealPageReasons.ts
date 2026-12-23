import { defineBilingualMessages } from "../../defineBilingualMessages";

/**
 * Why a step or a close waits, in the deal page's own words (SCRUM-1206). A reason with no entry
 * here is said in the words the rest of the app uses for it, so none is ever dropped.
 */
export const dealPageReasons = defineBilingualMessages({
  // Who has the step.
  DealPageWhy_CreditDecisionNeedsPermission: ["A manager records their answer when it arrives.", "المدير بيسجّل ردهم بس يوصل."],
  DealPageWhy_CashDealApproveNeedsPermission: ["A manager approves cash sales.", "المدير هو اللي بيوافق على بيع الكاش."],
  DealPageWhy_CashDealDecisionNeedsPermission: ["A manager checks and approves cash sales.", "المدير بيراجع بيع الكاش وبيوافق عليه."],
  DealPageWhy_CashDealOwnDeal: ["You opened this deal, so another manager or an owner approves it.", "إنت فتحت الصفقة، فلازم مدير ثاني أو المالك يوافق عليها."],
  DealPageWhy_CashSaleCompletionNeedsPermission: ["A manager completes the sale.", "المدير بيكمّل البيع."],
  DealPageWhy_HandoverNeedsPermission: ["Someone in sales or a manager records the handover.", "تسجيل التسليم عند موظف المبيعات أو المدير."],
  DealPageWhy_ExpectedPaymentNeedsPermission: ["Someone in sales or a manager records it.", "موظف المبيعات أو المدير بيسجّلها."],
  DealPageWhy_DocumentsNeedUploader: ["Someone in sales or a manager adds the documents.", "موظف المبيعات أو المدير بيحمّل الأوراق."],
  DealPageWhy_GapResolutionNeedsPermission: ["The dealership’s owner decides this.", "مالك المعرض هو اللي بيقرّر."],
  DealPageWhy_GapResolutionSelfDeal: ["This is your own deal, so the dealership’s owner decides.", "هاي صفقتك، فمالك المعرض هو اللي بيقرّر."],
  DealPageWhy_ForwardNeedsPermission: ["A manager or the accountant records the transfer.", "المدير أو المحاسب بيسجّل التحويل."],
  DealPageWhy_ReconciliationNeedsPermission: ["A manager or the accountant checks the figure.", "المدير أو المحاسب بيراجع الرقم."],
  DealPageWhy_FinalizeNeedsPermission: ["A manager or the accountant closes the sale.", "المدير أو المحاسب بيسكّر البيع."],
  DealPageWhy_DisbursementNeedsPermission: ["A manager or the accountant records the money when it arrives.", "المدير أو المحاسب بيسجّل الفلوس بس توصل."],
  DealPageWhy_SupplierSettlementNeedsPermission: ["The accountant records it.", "المحاسب بيسجّلها."],

  // What the close waits for.
  DealPageWhy_LEGAL_INVOICE_MISSING: ["Not recorded yet.", "لسا ما تسجّلت."],
  DealPageWhy_COSTS_NONE: ["No cost is recorded. If there was none, record a zero.", "ما في ولا مصروف مسجّل. إذا ما كان في مصاريف، سجّل صفر."],
  DealPageWhy_COSTS_AWAITING_ACTUAL: ["Some costs have no amount yet.", "في مصاريف لسا ما تسجّل مبلغها."],
  DealPageWhy_HANDOVER_COSTS_NO_ACTUAL: ["Some costs have no amount yet.", "في مصاريف لسا ما تسجّل مبلغها."],
  DealPageWhy_COSTS_AWAITING_RECONCILIATION: ["Some costs have not been checked yet.", "في مصاريف لسا ما حدا راجعها."],
  DealPageWhy_HANDOVER_COSTS_UNPAID: ["Record how each cost was paid.", "سجّل كيف اندفع كل مصروف."],
  DealPageWhy_CONFIGURED_FEES_MISSING: [
    "A finance company fee has no amount. If it was not charged, record a zero.",
    "في رسم لشركة التمويل بدون مبلغ. إذا ما في رسم على هالصفقة، سجّل صفر.",
  ],
  DealPageWhy_CUSTODY_OPEN: ["The employee’s cash has not been settled yet.", "العهدة اللي مع الموظف لسا ما تسكّرت."],
  DealPageWhy_FIRST_PAYMENT_PROOF_MISSING: ["Not received in full yet.", "لسا ما وصلت كاملة."],
  DealPageWhy_CUSTOMER_BALANCE_NOT_COVERED: [
    "Not paid yet. Record the payment, or get the balance approved.",
    "لسا ما اندفع. سجّل الدفعة، أو خذ موافقة على الباقي.",
  ],
});
