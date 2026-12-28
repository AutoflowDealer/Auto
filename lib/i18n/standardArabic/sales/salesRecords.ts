import type { salesRecordsAr } from "../../domains/sales/salesRecords";

export const salesRecordsStandard: Partial<Record<keyof typeof salesRecordsAr, string>> = {
  GeneratingQuote: "جارٍ الإنشاء…",
  Saving: "جارٍ الحفظ…",
  VehiclePriceJOD: "سعر المركبة (دينار أردني)",
  Taxes: "الضرائب (دينار أردني)",
  DoneClose: "إنهاء وإغلاق",
  SaleRemoveFail: "تعذّر حذف سجل البيع",
  FailedGeneratePDF: "تعذّر إنشاء ملف PDF",
  SaleLogFail: "تعذّر تسجيل البيع",
  QuoteSaveFail: "تعذّر حفظ عرض السعر",
  PayoutUnconfirmedTitle: "ربما تكون دفعة سابقة لهذا العربون قد نُفِّذت بالفعل.",
};
