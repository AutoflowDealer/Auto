import { translateLeadSourceLabel } from "@/lib/i18n/defaultLabels";
import type { Locale } from "@/lib/i18n/dictionaries";

const sources: Record<string, string> = {
  "Instagram DM": "رسالة إنستغرام خاصة",
  "Facebook DM": "رسالة فيسبوك خاصة",
  "Instagram Comment": "تعليق إنستغرام",
  "Facebook Comment": "تعليق فيسبوك",
  WhatsApp: "واتساب",
  Marketplace: "السوق",
};
export function leadSource(label: string, locale: Locale) {
  if (locale === "ar" && Object.hasOwn(sources, label)) return sources[label];
  return translateLeadSourceLabel(label, locale);
}
