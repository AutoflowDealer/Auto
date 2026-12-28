import type { socialInboxAr } from "../domains/socialInbox";

export const socialInboxStandard: Partial<Record<keyof typeof socialInboxAr, string>> = {
  SocialInbox: "رسائل التواصل",
  LinkVehiclePrompt: "لا توجد مركبة مرتبطة — حدّد واحدة:",
  ResyncNamesPartialFailure: "اكتملت مزامنة الأسماء. تعذّر جلب أسماء بعض جهات الاتصال (العدد: {count}). لم تُرجع المنصة أسماءها، مثلًا إذا حُذفت المحادثة أو أُرشفت، أو إذا كان ربط حساب التواصل بحاجة إلى مراجعة. راجع الإعدادات إذا شمل ذلك كل جهات الاتصال، وإلا فأعد تسميتها يدويًا.",
  ResyncFailed: "تعذّرت المزامنة.",
  SocialAiSuggestReply: "اقتراح رد",
  SocialAiDraftKeptText: "احتفظنا بنصك. امسح خانة الرد ثم اضغط «اقتراح رد» لاستخدام المسودة.",
};
