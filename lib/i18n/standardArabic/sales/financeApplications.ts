import type { financeApplicationsAr } from "../../domains/sales/financeApplications";

export const financeApplicationsStandard: Partial<Record<keyof typeof financeApplicationsAr, string>> = {
  JOD: "دينار أردني",
  DisbursementLoadingBanks: "جارٍ تحميل الحسابات المصرفية…",
  LoadingFinance: "جارٍ تحميل شركات التمويل…",
  DepositForfeitedSuccess: "تمت مصادرة الدفعة المقدمة.",
  NoCustomerStatusesConfigured:
    "لم تُهيَّأ حالات العملاء بعد — يمكنك إعدادها في الإعدادات، في صفحة «مصادر العملاء المحتملين».",
};
