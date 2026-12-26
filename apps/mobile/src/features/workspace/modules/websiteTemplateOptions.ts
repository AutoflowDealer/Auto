export type WebsiteTemplateOption = {
  id: string;
  labelEn: string;
  labelAr: string;
  tier: "standard" | "signature";
};

// Older deployments and loading responses omit this capability.
export function canShowBloom(status?: object | null): boolean {
  return !!status && "canUseBloom" in status && status.canUseBloom === true;
}

export const WEBSITE_TEMPLATE_OPTIONS: WebsiteTemplateOption[] = [
  { id: "modern-showroom", labelEn: "Modern Showroom", labelAr: "معرض عصري", tier: "standard" },
  { id: "classic-inventory", labelEn: "Classic Inventory", labelAr: "مخزون كلاسيكي", tier: "standard" },
  { id: "premium-minimal", labelEn: "Premium Minimal", labelAr: "فاخر بسيط", tier: "standard" },
  { id: "prestige", labelEn: "Prestige", labelAr: "برستيج", tier: "signature" },
  { id: "velocity", labelEn: "Velocity", labelAr: "فيلوسيتي", tier: "signature" },
  { id: "avant", labelEn: "Avant", labelAr: "أفانت", tier: "signature" },
  { id: "obsidian-atelier", labelEn: "Obsidian Atelier", labelAr: "أوبسيديان أتولييه", tier: "signature" },
  { id: "desert-grand-tourer", labelEn: "Desert Grand Tourer", labelAr: "رحلة الصحراء", tier: "signature" },
  { id: "velocity-command", labelEn: "Velocity Command", labelAr: "مركز السرعة", tier: "signature" },
  { id: "lucent-studio", labelEn: "Lucent Studio", labelAr: "استوديو لوسنت", tier: "signature" },
  { id: "concierge-editorial", labelEn: "Concierge Editorial", labelAr: "كونسيرج تحريري", tier: "signature" },
  { id: "neon-grid", labelEn: "Neon Grid", labelAr: "شبكة نيون", tier: "signature" },
  { id: "cinema-noir", labelEn: "Cinema Noir", labelAr: "سينما نوار", tier: "signature" },
  { id: "atlas-rally", labelEn: "Atlas Rally", labelAr: "أطلس رالي", tier: "signature" },
  { id: "glass-horizon", labelEn: "Glass Horizon", labelAr: "أفق زجاجي", tier: "signature" },
  { id: "torque-lab", labelEn: "Torque Lab", labelAr: "مختبر العزم", tier: "signature" },
  { id: "pearl-majlis", labelEn: "Pearl Majlis", labelAr: "مجلس اللؤلؤ", tier: "signature" },
  { id: "prism-motion", labelEn: "Prism Motion", labelAr: "حركة بريزم", tier: "signature" },
  { id: "carbon-track", labelEn: "Carbon Track", labelAr: "مسار الكربون", tier: "signature" },
  { id: "solaris-bay", labelEn: "Solaris Bay", labelAr: "خليج سولاريس", tier: "signature" },
  { id: "pixel-showroom", labelEn: "Pixel Showroom", labelAr: "معرض بكسل", tier: "signature" },
  { id: "kinetic-luxury", labelEn: "Kinetic Luxury", labelAr: "فخامة حركية", tier: "signature" },
  { id: "kinetic-ev", labelEn: "Kinetic EV", labelAr: "كهرباء حركية", tier: "signature" },
  { id: "kinetic-sales", labelEn: "Kinetic Sales", labelAr: "مبيعات حركية", tier: "signature" },
  { id: "bloom-showroom", labelEn: "Bloom Showroom", labelAr: "معرض بلوم", tier: "signature" },
];
