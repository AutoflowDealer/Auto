import type { aiAdminAr } from "../domains/aiAdmin";

export const aiAdminStandard: Partial<Record<keyof typeof aiAdminAr, string>> = {
  ServerError_AI_DRAFT_NOT_ENABLED: "مسودات الذكاء الاصطناعي غير مفعّلة لهذا المعرض.",
  AiAdminOrgsTitle: "المعارض التي فُعّلت لها مسودات الذكاء الاصطناعي",
  AiAdminOrgsEmpty: "لم تُفعَّل مسودات الذكاء الاصطناعي لأي معرض.",
  AiAdminOrgsCapped: "المعروض: أول {count} فقط.",
  AiAdminShadowCorrectionAccess: "ابدأ جلسة مراجعة من هذه الصفحة لتعديل الرد المقترح.",
  AiAdminPlaygroundHint: "تحدّث مع المساعد كأنك عميل. تظهر الردود هنا فقط.",
  AiAdminPlaygroundLimit: "بلغ المعرض الحد اليومي للاختبار.",
};
