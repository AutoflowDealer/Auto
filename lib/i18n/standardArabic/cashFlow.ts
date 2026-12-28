import type { cashFlowAr } from "../domains/cashFlow";

export const cashFlowStandard: Partial<Record<keyof typeof cashFlowAr, string>> = {
  CashFlowReason_RESET_IN_PROGRESS: "إعادة ضبط البيانات المالية قيد التنفيذ. حاول مرة أخرى بعد انتهائها.",
};
