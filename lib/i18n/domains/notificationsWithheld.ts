/** The sentences shown when a money amount is withheld from the reader (SCRUM-31). Read by lib/notifications/render.ts. */
export const notificationsWithheldEn = {
  Notif_ExpenseCreated_MessageNoAmount: "{actorName} added a new expense: {expenseTitle}",
  Notif_TransactionRecorded_MessageNoAmount: "{actorName} recorded a transaction.",
  Notif_DepositCreated_MessageNoAmount: "{actorName} recorded a deposit.",
  Notif_DepositReleased_MessageNoAmount: "{actorName} released a deposit.",
  Notif_DepositExpired_MessageNoAmount: "The reservation hold on {vehicleLabel} for {customerLabel} expired. Refund or forfeit the deposit.",
  Notif_CollectionReceivableCreated_MessageNoAmount: "{actorName} created a receivable.",
  Notif_CollectionPlanCreated_MessageNoAmount: "{actorName} created a payment plan.",
  Notif_CollectionPaymentRecorded_MessageNoAmount: "{actorName} recorded a collection.",
  Notif_CollectionChequeReturned_MessageNoAmount: "{actorName} marked a cheque as returned.",
  Notif_CollectionApprovalRequested_MessageNoAmount: "{actorName} requested a collection approval.",
  Notif_CollectionReconciliationSubmitted_MessageNoAmount: "{actorName} submitted a cashier reconciliation.",
};

export const notificationsWithheldAr: typeof notificationsWithheldEn = {
  Notif_ExpenseCreated_MessageNoAmount: "أضاف {actorName} مصروفاً جديداً: {expenseTitle}",
  Notif_TransactionRecorded_MessageNoAmount: "سجّل {actorName} معاملة.",
  Notif_DepositCreated_MessageNoAmount: "سجّل {actorName} عربوناً.",
  Notif_DepositReleased_MessageNoAmount: "حرر {actorName} عربوناً.",
  Notif_DepositExpired_MessageNoAmount: "انتهت مدة حجز {vehicleLabel} للعميل {customerLabel}. يرجى رد أو مصادرة العربون.",
  Notif_CollectionReceivableCreated_MessageNoAmount: "أنشأ {actorName} ذمة مدينة.",
  Notif_CollectionPlanCreated_MessageNoAmount: "أنشأ {actorName} خطة دفع.",
  Notif_CollectionPaymentRecorded_MessageNoAmount: "سجّل {actorName} تحصيلاً.",
  Notif_CollectionChequeReturned_MessageNoAmount: "قام {actorName} بتعليم شيك كراجع.",
  Notif_CollectionApprovalRequested_MessageNoAmount: "طلب {actorName} موافقة تحصيل.",
  Notif_CollectionReconciliationSubmitted_MessageNoAmount: "أرسل {actorName} مطابقة صندوق.",
};
