/** Local routing, before any paid request. Never give the model a general reply channel. */
export function words(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064b-\u065f\u0640]/gu, "")
    .replace(/[إآأ]/gu, "ا")
    .replace(/[٠-٩]/gu, (n) => String(n.charCodeAt(0) - 1632))
    .replace(/\s+/gu, " ")
    .trim();
}
export function cancelsReview(input: string) {
  return ["cancel", "الغاء", "الغي", "الغ"].includes(words(input).replace(/[.۔。!؟،]+$/u, "").trim());
}
