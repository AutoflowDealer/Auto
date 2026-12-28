import type { salesOperationsAr } from "../../domains/sales/salesOperations";

export const salesOperationsStandard: Partial<Record<keyof typeof salesOperationsAr, string>> = {
  LoadingTasks: "جارٍ تحميل المهام…",
  LoadingHistory: "جارٍ تحميل السجل…",
  AssignedTo: "مسندة إلى",
  RescheduleReason: "لماذا تُعاد الجدولة؟",
  TaskCancelFail: "تعذّر إلغاء المهمة",
  TaskRescheduleFail: "تعذّرت إعادة جدولة المهمة",
  TaskSaveFail: "تعذّر حفظ المهمة",
  LogTestDrive: "تسجيل تجربة قيادة",
  CompleteDrive: "تسجيل عودة السيارة",
  TestDriveSaveFail: "تعذّر حفظ تجربة القيادة",
  NewWorkOrder: "أمر عمل جديد",
  EditWorkOrder: "تعديل أمر العمل",
};
