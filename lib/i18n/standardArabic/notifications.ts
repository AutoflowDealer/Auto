import type { notificationsAr } from "../domains/notifications";

export const notificationsStandard: Partial<Record<keyof typeof notificationsAr, string>> = {
  Notif_ApplicationPaymentOnCancelledDeal_Message: "سجّل {actorName} أن شركة التمويل دفعت للمورد على صفقة أُلغي بيعها. المبلغ الآن خارج هذه الصفقة — سوِّه مع شركة التمويل والمورد، وسجّل قيد تصحيح محاسبي.",
  Notif_TestDriveScheduled_Title: "تمت جدولة تجربة قيادة",
  Notif_DepositReleased_Message: "حرّر {actorName} عربوناً بقيمة {amount}.",
  Notif_AccountingSupplierObligationOverdue_Directional: "{direction} {amount} {currency}، استحق بتاريخ {dueDate}، وعدد أيام التأخير: {daysOverdue}.",
  Notif_AccountingSupplierObligationOverdue_DirectionalNoAmount: "{direction}، استحق بتاريخ {dueDate}، وعدد أيام التأخير: {daysOverdue}.",
  Notif_CollectionChequeReturned_Message: "وضع {actorName} علامة «مرتجع» على شيك بقيمة {amount}.",
  Notif_CollectionChequeReturnedCustomer_Title: "تنبيه شيك مرتجع",
  Notif_MarketplaceRequestMatched_Message: "{intentLabel} — المشتري يبحث عن {vehicleDescription} في {city}. ردّ من صندوق طلبات السوق في AutoFlow.",
  Notif_MarketplaceTradeinSubmitted_Message: "المشتري يرغب في استبدال سيارة {vehicleDescription}. قدّم عرضاً من صندوق طلبات السوق في AutoFlow.",
  Notif_FeedbackResolved_Message: "وُضعت على ملاحظتك \"{title}\" علامة «محلولة».",
};
