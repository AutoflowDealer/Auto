// Jordanian words that never belong in Standard Arabic. A word that is also
// formal (وحدة, لحظة, راح, حالك) stays off the list, so a hit is a real one.
const WORDS =
  "شو|هلأ|هلا|هلق|هسا|لسا|لسه|ليش|وين|لوين|هاد|هاي|هدول|هيك|مش|عم|إلها|إلك|إلنا|إلهم|بدك|بدي|بدنا|بدها|بدهم|كمان|اللي|باللي|بس|رح|حدا|منيح|عشان|علشان|منشان|هون|ناطر|ناطرة|ناطرين|برضو|إشي|لحالك|لحاله|لحالها|تبعك|تبعه|هالجهاز|إنت|إنتو|انبعت|انبعتت";

// The verbs with the Jordanian ب prefix that the product uses. Listed by stem,
// because ب is also the formal "with": بتاريخ, بنفسك, بيانات, بينما.
const VERB_STEMS =
  "قدر|ضل|عرف|نفع|اخد|اخذ|صير|نحفظ|نبعت|فتح|شوف|شتغل|رجع|فصلك|طلع|خلص|وافق|جي|جوا|تسكر|تسجل|نحسب|دفع|تغير|تبلش|بلش|وصل|وصلك|نعرض|نشال|روح|نطبع|مشي|سكر|نقرا|نعمل|نضاف|لاقي|لاقيه|لاقيها|لاقيهم|كتب|سمح|دخل|حكي|حسب|بين|كمل|نمسح|نكتب|نفتح|نحذف|شيل|ستعمل|عمل|راجع|سمعك|تراجع";

const COLLOQUIAL = new RegExp(`^[وف]?(?:${WORDS}|ب[يتنا](?:${VERB_STEMS})(?:وا)?)$`, "u");

/** The colloquial words in a text, without their vowel marks. */
export function colloquialWords(text: string): string[] {
  return text
    // The formal question عمّ ("about what") is the Jordanian عم only without its shadda.
    .replace(/(?<!\p{L})عمّ(?![\p{L}\p{M}])/gu, "")
    .replace(/[\u064b-\u0652\u0640]/gu, "")
    .split(/[^\p{L}]+/u)
    .filter((word) => COLLOQUIAL.test(word));
}
