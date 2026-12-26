export const DEFAULT_WEBSITE_TEMPLATE_ID = "modern-showroom";
export const BLOOM_WEBSITE_TEMPLATE_ID = "bloom-showroom";

const standardForms = ["contact", "vehicle_inquiry", "financing"] as const;
const kineticForms = ["contact", "financing"] as const;
const bloomForms = ["contact", "test_drive", "trade_in"] as const;

export const WEBSITE_TEMPLATE_OPTIONS = [
  { id: DEFAULT_WEBSITE_TEMPLATE_ID, tier: "standard", forms: standardForms },
  { id: "classic-inventory", tier: "standard", forms: standardForms },
  { id: "premium-minimal", tier: "standard", forms: standardForms },
  { id: "prestige", tier: "signature", forms: standardForms },
  { id: "velocity", tier: "signature", forms: standardForms },
  { id: "avant", tier: "signature", forms: standardForms },
  { id: "obsidian-atelier", tier: "signature", forms: standardForms },
  { id: "desert-grand-tourer", tier: "signature", forms: standardForms },
  { id: "velocity-command", tier: "signature", forms: standardForms },
  { id: "lucent-studio", tier: "signature", forms: standardForms },
  { id: "concierge-editorial", tier: "signature", forms: standardForms },
  { id: "neon-grid", tier: "signature", forms: standardForms },
  { id: "cinema-noir", tier: "signature", forms: standardForms },
  { id: "atlas-rally", tier: "signature", forms: standardForms },
  { id: "glass-horizon", tier: "signature", forms: standardForms },
  { id: "torque-lab", tier: "signature", forms: standardForms },
  { id: "pearl-majlis", tier: "signature", forms: standardForms },
  { id: "prism-motion", tier: "signature", forms: standardForms },
  { id: "carbon-track", tier: "signature", forms: standardForms },
  { id: "solaris-bay", tier: "signature", forms: standardForms },
  { id: "pixel-showroom", tier: "signature", forms: standardForms },
  { id: "kinetic-luxury", tier: "signature", forms: kineticForms },
  { id: "kinetic-ev", tier: "signature", forms: kineticForms },
  { id: "kinetic-sales", tier: "signature", forms: kineticForms },
  { id: BLOOM_WEBSITE_TEMPLATE_ID, tier: "signature", forms: bloomForms },
] as const;

export type WebsiteTemplateId = (typeof WEBSITE_TEMPLATE_OPTIONS)[number]["id"];
