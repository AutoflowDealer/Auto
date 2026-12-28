import type { expensesAr } from "../domains/expenses";

export const expensesStandard: Partial<Record<keyof typeof expensesAr, string>> = {
  LoadingPrepaidSchedules: "جارٍ تحميل جداول المصروفات المدفوعة مقدمًا...",
  Saving: "جارٍ الحفظ...",
};
