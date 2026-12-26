export const DEFAULT_WEBSITE_TEMPLATE_ID = "modern-showroom";
export const BLOOM_WEBSITE_TEMPLATE_ID = "bloom-showroom";

export const WEBSITE_TEMPLATE_OPTIONS = [
  { id: DEFAULT_WEBSITE_TEMPLATE_ID, tier: "standard" },
  { id: "classic-inventory", tier: "standard" },
  { id: "premium-minimal", tier: "standard" },
  { id: "prestige", tier: "signature" },
  { id: "velocity", tier: "signature" },
  { id: "avant", tier: "signature" },
  { id: "obsidian-atelier", tier: "signature" },
  { id: "desert-grand-tourer", tier: "signature" },
  { id: "velocity-command", tier: "signature" },
  { id: "lucent-studio", tier: "signature" },
  { id: "concierge-editorial", tier: "signature" },
  { id: "neon-grid", tier: "signature" },
  { id: "cinema-noir", tier: "signature" },
  { id: "atlas-rally", tier: "signature" },
  { id: "glass-horizon", tier: "signature" },
  { id: "torque-lab", tier: "signature" },
  { id: "pearl-majlis", tier: "signature" },
  { id: "prism-motion", tier: "signature" },
  { id: "carbon-track", tier: "signature" },
  { id: "solaris-bay", tier: "signature" },
  { id: "pixel-showroom", tier: "signature" },
  { id: "kinetic-luxury", tier: "signature" },
  { id: "kinetic-ev", tier: "signature" },
  { id: "kinetic-sales", tier: "signature" },
  { id: BLOOM_WEBSITE_TEMPLATE_ID, tier: "signature" },
] as const;

export type WebsiteTemplateId = (typeof WEBSITE_TEMPLATE_OPTIONS)[number]["id"];
