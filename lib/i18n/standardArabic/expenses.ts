import type { expensesAr } from "../domains/expenses";

export const expensesStandard: Partial<Record<keyof typeof expensesAr, string>> = {
  TrackExpenses: "تتبع التكاليف التشغيلية للمعرض وتكاليف صيانة المركبات الفردية.",
  LogNewExpense: "تسجيل مصروف جديد للمعرض. اربطه بمركبة لتتبع هامش ربحها الدقيق.",
  LoadingExpenses: "جارٍ تحميل المصروفات...",
  LoadingPrepaidSchedules: "جارٍ تحميل جداول المصروفات المدفوعة مقدمًا...",
  Saving: "جارٍ الحفظ...",
  ExpenseRetrySameDetails: "ربما فُقدت الاستجابة. أعد المحاولة بنفس تفاصيل المصروف حتى تتأكد من النتيجة.",
};
