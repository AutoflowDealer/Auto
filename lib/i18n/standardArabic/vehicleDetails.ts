import type { vehicleDetailMessages } from "../domains/vehicleDetails";

export const vehicleDetailStandard: Partial<Record<keyof typeof vehicleDetailMessages.ar, string>> = {
  LandedCostSaveFailed: "تعذّر حفظ التكلفة الواصلة",
  CreateReservation: "إنشاء حجز",
  ReservationActionFailed: "تعذّر تنفيذ إجراء الحجز",
  ReservationStatusExpired: "منتهٍ",
};
