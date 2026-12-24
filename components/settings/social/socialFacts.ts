import type { FunctionReturnType } from "convex/server";
import type { Platform } from "@/components/social-inbox/conversation";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

export type InstagramStatus = FunctionReturnType<typeof api.socialIntegrations.getConnectionStatus>;
export type FacebookStatus = FunctionReturnType<typeof api.facebookIntegrations.getConnectionStatus>;

/** Messages and comments are switched separately, for each kind of reply. */
export type ByKind = Readonly<{ dms: boolean; comments: boolean }>;
export type Leads = ByKind & Readonly<{ onlyWithNumber: boolean }>;
export type ReadyReplies = ByKind & Readonly<{ messages: readonly string[]; afterNumber: string | undefined }>;

/** One account, whichever platform it is on. Both have the same settings under different names. */
export type Account = Readonly<{
  platform: Platform;
  connected: boolean;
  name: string | undefined;
  /** Facebook agreed, and one of these pages has to be chosen. */
  pages: readonly { id: string; name: string }[];
  leads: Leads;
  ready: ReadyReplies;
}>;

/** Everything `setSmartReplyConfig` replaces in one go, for both accounts together, as it is stored now. */
export type SmartReplies = Readonly<{
  instagram: ByKind;
  facebook: ByKind;
  mode: "calculated" | "generic";
  percent: number | undefined;
  companyId: Id<"financeCompanies"> | undefined;
  visibility: "public" | "dm";
  texts: Readonly<Record<ReplyLanguage, string | undefined>>;
}>;

export function instagramAccount(status: InstagramStatus): Account {
  return {
    platform: "instagram",
    connected: status.instagramConnected,
    name: status.instagramPageName,
    pages: [],
    leads: {
      comments: status.instagramLeadFromCommentsEnabled,
      dms: status.instagramLeadFromDmsEnabled,
      onlyWithNumber: status.instagramLeadFromDmsRequiresMobile,
    },
    ready: {
      dms: status.instagramAutoReplyForDmsEnabled,
      comments: status.instagramAutoReplyForCommentsEnabled,
      messages: status.instagramAutoReplyMessages,
      afterNumber: status.instagramAutoReplyMobileReceivedMessage,
    },
  };
}

export function facebookAccount(status: FacebookStatus): Account {
  return {
    platform: "facebook",
    connected: status.facebookConnected,
    name: status.facebookPageName,
    pages: status.facebookAvailablePages,
    leads: {
      comments: status.facebookLeadFromCommentsEnabled,
      dms: status.facebookLeadFromDmsEnabled,
      onlyWithNumber: status.facebookLeadFromDmsRequiresMobile,
    },
    ready: {
      dms: status.facebookAutoReplyForDmsEnabled,
      comments: status.facebookAutoReplyForCommentsEnabled,
      messages: status.facebookAutoReplyMessages,
      afterNumber: status.facebookAutoReplyMobileReceivedMessage,
    },
  };
}

/** What both accounts share is on one stored row, so either status has it. */
export function smartReplies(instagram: InstagramStatus, facebook: FacebookStatus): SmartReplies {
  return {
    instagram: { dms: instagram.instagramSmartReplyForDmsEnabled, comments: instagram.instagramSmartReplyForCommentsEnabled },
    facebook: { dms: facebook.facebookSmartReplyForDmsEnabled, comments: facebook.facebookSmartReplyForCommentsEnabled },
    mode: instagram.smartReplyFinancingMode,
    percent: instagram.smartReplyDefaultDownPaymentPercent,
    companyId: instagram.smartReplyDefaultFinanceCompanyId,
    visibility: instagram.smartReplyVisibility,
    texts: { ar: instagram.smartReplyCustomTemplatesAr, en: instagram.smartReplyCustomTemplatesEn },
  };
}

export type ReplyLanguage = "ar" | "en";
export const LANGUAGES: readonly ReplyLanguage[] = ["ar", "en"];

/** Each text by the name the server keeps it under, with the words the server fills in for it. */
export const REPLY_WORDS = {
  priceAvailable: ["model", "year", "price", "currency"],
  availableYes: ["model", "year"],
  availableSold: [],
  availableUnclear: [],
  vehicleInfo: ["model", "year", "trimSuffix", "mileage", "color", "fuelType", "transmission"],
  greeting: [],
  location: ["dealershipName", "dealershipAddress", "phoneSuffix"],
  locationFallback: [],
  financingCalculated: ["model", "year", "monthlyAmount", "currency"],
  financingGeneric: ["model", "year"],
} as const satisfies Record<string, readonly string[]>;
export type ReplyText = keyof typeof REPLY_WORDS;

/** What is written between { } and stays as it is: the customer would read the braces too. */
export function wordsNotFilled(reply: ReplyText, text: string): string[] {
  const filled: readonly string[] = REPLY_WORDS[reply];
  return [...new Set(text.match(/\{[^{}]*\}/g))].filter((word) => !filled.includes(word.slice(1, -1)));
}

/** The dealer's own texts of one language. What the server could not read counts as none, as it does there. */
export function ownTexts(json: string | undefined): Record<string, unknown> {
  if (!json) return {};
  try {
    const read: unknown = JSON.parse(json);
    return typeof read === "object" && read !== null && !Array.isArray(read) ? { ...read } : {};
  } catch {
    return {};
  }
}

/** One of the fields under "What the replies say", as text. */
export type SmartField = `${ReplyLanguage}.${ReplyText}` | "mode" | "percent" | "companyId" | "visibility";
export type SmartFields = Readonly<Record<SmartField, string>>;

/** The server counts with 20% when none was saved (`calculateFinancingEstimate`). */
export const USUAL_PERCENT = 20;

export function smartFields(stored: SmartReplies): SmartFields {
  const texts = (language: ReplyLanguage) => {
    const own = ownTexts(stored.texts[language]);
    return Object.fromEntries(
      Object.keys(REPLY_WORDS).map((reply) => [`${language}.${reply}`, typeof own[reply] === "string" ? own[reply] : ""]),
    );
  };
  // Every text of both languages is there: the names come from the same list as the type.
  const all = { ...texts("ar"), ...texts("en") } as Record<`${ReplyLanguage}.${ReplyText}`, string>;
  return {
    ...all,
    mode: stored.mode,
    percent: String(stored.percent ?? USUAL_PERCENT),
    companyId: stored.companyId ?? "",
    visibility: stored.visibility,
  };
}

/** The stored texts of one language with the changed ones in their place. An empty one goes back to the built-in text. */
export function withTexts(json: string | undefined, changes: Readonly<Partial<Record<ReplyText, string>>>): string {
  const next = { ...ownTexts(json) };
  for (const [reply, text] of Object.entries(changes)) {
    if (text.trim()) next[reply] = text.trim();
    else delete next[reply];
  }
  return JSON.stringify(next);
}

export type Back = Readonly<{ platform: Platform; result: "ok" | "failed" | "taken" }>;

/**
 * What the address says after Instagram or Facebook sent the dealer back. Anybody can write a link,
 * so its text is only compared with the one the server sends, and never shown.
 */
export function backFrom(address: URLSearchParams): Back | null {
  const platform = address.get("connected");
  if (platform !== "instagram" && platform !== "facebook") return null;
  if (!address.get("error")) return { platform, result: "ok" };
  const taken = platform === "instagram" && address.get("errorMessage") === TAKEN;
  return { platform, result: taken ? "taken" : "failed" };
}

/** INSTAGRAM_ACCOUNT_IN_USE_MESSAGE in convex/socialIntegrations.ts, which cannot be loaded in a browser. A test compares the two. */
const TAKEN = "This Instagram account is already connected to another AutoFlow organization. Disconnect it there first.";
