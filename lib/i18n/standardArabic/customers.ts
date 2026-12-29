import type { customersAr } from "../domains/customers";

export const customersStandard: Partial<Record<keyof typeof customersAr, string>> = {
  LoadingCustomers: "جارٍ تحميل العملاء…",
  Loading: "جارٍ التحميل…",
  Saving: "جارٍ الحفظ…",
  ImportingEllipsis: "جارٍ الاستيراد…",
  DropFileHere: "انقر أو اسحب ملف إكسل هنا",
  RemoveCustomerConfirm:
    "هل أنت متأكد أنك تريد إزالة هذا العميل؟ لا يمكن التراجع عن هذا الإجراء. إذا كانت له مبيعات أو سجلات عملاء محتملين مرتبطة به، فستفشل هذه العملية.",
  Assigned: "مسند إلى",
  CustomerRemoveFail: "تعذّرت إزالة العميل",
  FailedGeneratePDF: "تعذّر إنشاء ملف PDF",
  ApplicationCreateFail: "تعذّر إنشاء الطلب",
  FinancialsUpdateFail: "تعذّر تحديث البيانات المالية",
};
