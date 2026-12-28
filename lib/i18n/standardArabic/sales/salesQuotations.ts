import type { salesQuotationsAr } from "../../domains/sales/salesQuotations";

export const salesQuotationsStandard: Partial<Record<keyof typeof salesQuotationsAr, string>> = {
  Processing: "جارٍ المعالجة",
  CreatingSourcingVehicle: "جارٍ إنشاء المركبة المورَّدة…",
};
