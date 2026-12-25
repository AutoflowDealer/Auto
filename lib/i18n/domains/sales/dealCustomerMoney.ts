import { defineBilingualMessages } from "../../defineBilingualMessages";

/**
 * SCRUM-724 mount: the deal-page receipts panel and the Collections refund queue
 * degrade to these when their own queries fail, and the panel explains a held
 * cheque the invoice can no longer cover before the server has to refuse it.
 */
export const customerMoneyMountMessages = defineBilingualMessages({
  DealReceiptPanelLoadFailed: [
    "Customer money for this sale could not be loaded. The rest of the deal is unaffected. Reload the page to try again.",
    "تعذّر تحميل أموال العميل لهذه الصفقة. باقي الصفقة لم يتأثر. أعد تحميل الصفحة للمحاولة مجدداً.",
  ],
  DealFirstPaymentLoadFailed: [
    "The first payment could not be loaded. The rest of the deal is unaffected. Reload the page to try again.",
    "تعذّر تحميل الدفعة الأولى. باقي الصفقة لم يتأثر. أعد تحميل الصفحة للمحاولة مجدداً.",
  ],
  DealLenderCorrectionLoadFailed: [
    "The finance company correction could not be loaded. The rest of the deal is unaffected. Reload the page to try again.",
    "تعذّر تحميل تصحيح شركة التمويل. باقي الصفقة لم يتأثر. أعد تحميل الصفحة للمحاولة مجدداً.",
  ],
  DealIdentityCorrectionLoadFailed: [
    "The customer or vehicle correction could not be loaded. The rest of the deal is unaffected. Reload the page to try again.",
    "تعذّر تحميل تصحيح العميل أو المركبة. باقي الصفقة لم يتأثر. أعد تحميل الصفحة للمحاولة مجدداً.",
  ],
  RetainedCreditRefundsLoadFailed: [
    "Customer credit refunds could not be loaded. Reload the page to try again.",
    "تعذّر تحميل طلبات ردّ رصيد العملاء. أعد تحميل الصفحة للمحاولة مجدداً.",
  ],
  DealReceiptChequeExceedsInvoice: [
    "The invoice can no longer cover this cheque, so it cannot be deposited. Return it to the customer.",
    "لم تعد الفاتورة تغطي هذا الشيك، لذلك لا يمكن إيداعه. أعده إلى العميل.",
  ],
  // Always true: the server reserves for the invoice only on a live intent with
  // the doors open, so the notice must not claim a reservation (review F1).
  DealReceiptChequeClearedToCredit: [
    "Cheque cleared. Its amount is now customer credit; see the credit and any pending invoice application below.",
    "حُصّل الشيك. أصبح مبلغه رصيداً للعميل؛ راجع الرصيد وأي تطبيق معلّق على الفاتورة أدناه.",
  ],
  // An uncoded or untranslated refusal on the refund queue (review R1/F2).
  RetainedCreditRefundActionFailed: [
    "The refund action could not be completed. Reload the page to see its current status, then try again.",
    "تعذّر إتمام إجراء ردّ الرصيد. أعد تحميل الصفحة لرؤية حالته الحالية، ثم حاول مجدداً.",
  ],
});
