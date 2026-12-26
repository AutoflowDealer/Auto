import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { BLOOM_WEBSITE_TEMPLATE_ID, WEBSITE_TEMPLATE_OPTIONS } from "@/lib/website/websiteTemplates";
import { WEBSITE_PLATFORM_DOMAIN } from "@/convex/websiteConfig";
import { getErrorMessage } from "@/lib/errors";

type Status = FunctionReturnType<typeof api.websites.getStatus>;
export type SiteSettings = NonNullable<Status["settings"]>;
/** A site that was made, published or not. */
export type Site = Omit<Status, "settings"> & { settings: SiteSettings };

export const PARTS = ["address", "show", "look", "requests", "publish"] as const;
export type Part = (typeof PARTS)[number];
export const PART_KEY = {
  address: "SitePartAddress", show: "SitePartShow", look: "SitePartLook", requests: "SitePartRequests", publish: "SitePartPublish",
} as const satisfies Record<Part, string>;

/**
 * The switches some code reads (convex/websiteProjection.ts), by the server's name for each. The
 * other names in convex/websiteConfig.ts are read by nothing, so they are not offered. A car switch
 * without a stored row is off; a form without one is accepted.
 */
export const SWITCHES = {
  price: "vehicle.price",
  photos: "vehicle.photos",
  sold: "inventory.soldVehicles",
  noPhotos: "inventory.hideMissingPhotos",
  noPrice: "inventory.hideMissingPrice",
  trim: "vehicle.trim",
  mileage: "vehicle.mileage",
  gearbox: "vehicle.transmission",
  fuel: "vehicle.fuelType",
  colour: "vehicle.exteriorColor",
  chassis: "vehicle.vinChassis",
  contact: "forms.contact",
  vehicle_inquiry: "forms.vehicleInquiry",
  financing: "forms.financing",
  calculator: "finance.calculator",
  phoneLinks: "dealership.phone",
  whatsappLinks: "dealership.whatsapp",
  showroomAddress: "dealership.address",
  logo: "dealership.logo",
  branches: "dealership.branches",
  available: "inventory.availableVehicles",
  test_drive: "forms.testDrive",
  trade_in: "forms.tradeIn",
} as const;
export type SwitchName = keyof typeof SWITCHES;

/** The forms the designs send. */
export const FORMS = ["contact", "vehicle_inquiry", "financing", "test_drive", "trade_in"] as const satisfies readonly SwitchName[];
export type FormName = (typeof FORMS)[number];
export const isBloom = (templateId: string) => templateId === BLOOM_WEBSITE_TEMPLATE_ID;
export const availableDesigns = (site: Site) =>
  WEBSITE_TEMPLATE_OPTIONS.filter(({ id }) => !isBloom(id) || site.canUseBloom === true);
export const websiteFormsFor = (templateId: string): readonly FormName[] =>
  WEBSITE_TEMPLATE_OPTIONS.find(({ id }) => id === templateId)?.forms ?? WEBSITE_TEMPLATE_OPTIONS[0].forms;
const isForm = (name: SwitchName): name is FormName => FORMS.some((form) => form === name);
export const switchLabel = (name: SwitchName) => (isForm(name) ? `SiteForm_${name}` : `SiteShow_${name}`);

export type Look = {
  templateId: string;
  languages: Pick<SiteSettings, "defaultLanguage" | "supportedLanguages">;
  primaryColor: string | undefined;
  secondaryColor: string | undefined;
  heroTitle: string | undefined;
  heroSubtitle: string | undefined;
  heroBadgeText: string | undefined;
  activeFinanceCompanyId: Id<"financeCompanies"> | null;
};
export type Switch = Pick<Site["sections"][number], "enabled"> & { configJson?: unknown };
export type Switches = Record<SwitchName, Switch>;
export type Rule = Pick<Site["routing"][number], "createTask" | "notifyByEmail" | "notifyByWhatsApp">;
export type Rules = Record<FormName, Rule>;

export const storedLook = ({ settings }: Site): Look => ({
  templateId: settings.templateId,
  languages: { defaultLanguage: settings.defaultLanguage, supportedLanguages: settings.supportedLanguages },
  primaryColor: settings.primaryColor,
  secondaryColor: settings.secondaryColor,
  heroTitle: settings.heroTitle,
  heroSubtitle: settings.heroSubtitle,
  heroBadgeText: settings.heroBadgeText,
  activeFinanceCompanyId: settings.activeFinanceCompanyId ?? null,
});

export function storedSwitches({ sections }: Site): Switches {
  const stored = (name: SwitchName): Switch => {
    const row = sections.find(({ sectionKey }) => sectionKey === SWITCHES[name]);
    if (!row) return { enabled: name === "available" || (SWITCHES[name].startsWith("dealership.") && name !== "branches") ||
      (isForm(name) && name !== "test_drive" && name !== "trade_in") };
    return { enabled: row.enabled, configJson: "configJson" in row ? row.configJson : undefined };
  };
  return Object.fromEntries((Object.keys(SWITCHES) as SwitchName[]).map((name) => [name, stored(name)])) as Switches;
}

export function storedRules({ routing }: Site): Rules {
  const stored = (form: FormName): Rule => {
    const row = routing.find(({ formType }) => formType === form);
    return {
      createTask: row?.createTask ?? false,
      notifyByEmail: row?.notifyByEmail ?? false,
      notifyByWhatsApp: row?.notifyByWhatsApp ?? false,
    };
  };
  return { contact: stored("contact"), vehicle_inquiry: stored("vehicle_inquiry"), financing: stored("financing"), test_drive: stored("test_drive"), trade_in: stored("trade_in") };
}

/** What the designs paint with while no colour is stored (app/dealer-site/[[...slug]]/page.tsx). */
export const FIRST_COLOURS = { primaryColor: "#0f172a", secondaryColor: "#f97316" } as const;

/** These have their own colours, and an instalment calculator that works its figures out from the price. */
export const isKinetic = (templateId: string) => templateId.startsWith("kinetic-");
/** The only design that writes the small label. */
export const showsBadge = (templateId: string) => templateId === "kinetic-sales";
export const designKey = (templateId: string) => `SiteDesign_${templateId.replaceAll("-", "_")}`;

/** Both leave the site with no car at all: a hidden price, or hidden photos, counts as a missing one. */
export const hidesEveryCar = (shown: Switches) => ({
  price: shown.noPrice.enabled && !shown.price.enabled,
  photos: shown.noPhotos.enabled && !shown.photos.enabled,
});

export function whereItStands({ settings, primaryDomain, domains, publicationUnavailable, publishedAddress }: Site) {
  const live = !publicationUnavailable && settings.status === "active" && settings.enabled && settings.publishedSnapshotId !== undefined;
  const isServed = (domain: { publishedSnapshotId?: unknown }) => live && domain.publishedSnapshotId === settings.publishedSnapshotId;
  const legacy = primaryDomain && isServed(primaryDomain) ? primaryDomain : domains.find(isServed);
  const openAt = live ? (publishedAddress ?? legacy?.domain ?? null) : null;
  const address = primaryDomain?.domain ?? null;
  return {
    live,
    publicationUnavailable,
    /** Published once, and not now. */
    down: !live && settings.publishedAt !== undefined,
    /** The main address, where it is published or will be. */
    address,
    /** Where visitors see the newest published copy. */
    openAt,
    /** Chosen, and not published yet: it does not open. */
    waiting: openAt !== null && address !== null && openAt !== address,
    /** Not one of AutoFlow's own free addresses. */
    ownAddress: primaryDomain !== null && primaryDomain.type !== "platform_subdomain",
    savedSince: live && settings.publishedAt !== undefined && settings.updatedAt > settings.publishedAt,
  };
}
export type Standing = ReturnType<typeof whereItStands>;

/** "example" of "example.autoflowdealer.com"; nothing for the dealer's own domain. */
export function freeName(address: string | null): string {
  const end = `.${WEBSITE_PLATFORM_DOMAIN}`;
  return address?.endsWith(end) ? address.slice(0, -end.length) : "";
}

/** The server's refusals this page has its own words for, by their text in convex/websites.ts. */
const REASONS: Readonly<Record<string, string>> = {
  "Choose a website address before publishing.": "SiteNeedAddress",
  "The selected domain is not active yet.": "SiteAddressNotActive",
  "Finance company not found.": "SiteCompanyGone",
  "This AutoFlow subdomain is already taken.": "SiteAddressTaken",
  "This domain is already assigned to another dealership.": "SiteAddressTaken",
};
export const reasonKey = (error: unknown): string | undefined => {
  const text = getErrorMessage(error);
  return Object.hasOwn(REASONS, text) ? REASONS[text] : undefined;
};
