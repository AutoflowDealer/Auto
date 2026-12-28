import type { socialSmartReplyAr } from "../domains/socialSmartReply";

export const socialSmartReplyStandard: Partial<Record<keyof typeof socialSmartReplyAr, string>> = {
  SmartReplyFinancingCalculated: "التمويل متاح لسيارة {model} ({year}) — تبدأ الأقساط الشهرية التقديرية من {monthlyAmount} {currency} شهريًا، حسب الموافقة.",
  SmartReplyFinancingGeneric: "التمويل متاح لسيارة {model} ({year}). راسلنا وسيرسل لك أحد مندوبي المبيعات القسط الشهري المناسب لك.",
  SmartReplyVehicleInfo: "{model} ({year}{trimSuffix}): المسافة المقطوعة {mileage} كم، اللون {color}، {fuelType}، {transmission}.",
  SmartReplyLocation: "يمكنك زيارتنا في {dealershipName}، {dealershipAddress}{phoneSuffix}.",
  SmartReplyTemplatesDesc: "خصّص نص الرد لكل نوع من الأسئلة. اتركه فارغًا لاستخدام النص الافتراضي. يدعم {model} و{year} و{price} و{currency} و{monthlyAmount} و{dealershipName} و{dealershipAddress}.",
};
