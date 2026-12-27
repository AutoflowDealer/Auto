import type { FunctionReturnType } from "convex/server";
import type { Infer } from "convex/values";
import type { api } from "@/convex/_generated/api";
import type { leadShadowVerdictValidator } from "@/convex/schema/ai.schema";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionaries";

/** One shadow reply exactly as the server lists it. */
export type ShadowReply = FunctionReturnType<typeof api.aiAdmin.listLeadAgentShadowReplies>["page"][number];
export type ShadowVerdict = Infer<typeof leadShadowVerdictValidator>;

/** `satisfies` makes a verdict the server adds a compile error here. */
export const VERDICTS = {
  correct: { label: "AiAdminShadowVerdict_correct", meaning: "AiAdminShadowMeaning_correct", none: "AiAdminShadowNone_correct" },
  wrong_fact: { label: "AiAdminShadowVerdict_wrong_fact", meaning: "AiAdminShadowMeaning_wrong_fact", none: "AiAdminShadowNone_wrong_fact" },
  wrong_reply: { label: "AiAdminShadowVerdict_wrong_reply", meaning: "AiAdminShadowMeaning_wrong_reply", none: "AiAdminShadowNone_wrong_reply" },
} as const satisfies Record<ShadowVerdict, Record<"label" | "meaning" | "none", TranslationKey>>;

/** Every verdict, in the order the rater sees them. */
export const VERDICT_ORDER = Object.keys(VERDICTS) as ShadowVerdict[];

const PLATFORM_KEYS = {
  instagram: "AiAdminShadowPlatform_instagram",
  facebook: "AiAdminShadowPlatform_facebook",
} as const satisfies Record<ShadowReply["platform"], TranslationKey>;

const INTENT_KEYS = {
  greeting: "AiAdminShadowIntent_greeting",
  availability: "AiAdminShadowIntent_availability",
  specs: "AiAdminShadowIntent_specs",
  location: "AiAdminShadowIntent_location",
  book_visit: "AiAdminShadowIntent_book_visit",
  price: "AiAdminShadowIntent_price",
  financing: "AiAdminShadowIntent_financing",
  discount: "AiAdminShadowIntent_discount",
  trade_in: "AiAdminShadowIntent_trade_in",
  complaint: "AiAdminShadowIntent_complaint",
  wants_person: "AiAdminShadowIntent_wants_person",
  other: "AiAdminShadowIntent_other",
} as const satisfies Record<NonNullable<ShadowReply["intents"]>[number], TranslationKey>;

const FAILURE_KEYS = {
  timeout: "AiAdminShadowFailure_timeout",
  provider_error: "AiAdminShadowFailure_provider_error",
  provider_auth: "AiAdminShadowFailure_provider_auth",
  provider_rate_limited: "AiAdminShadowFailure_provider_rate_limited",
  refusal: "AiAdminShadowFailure_refusal",
  truncated: "AiAdminShadowFailure_truncated",
  invalid_output: "AiAdminShadowFailure_invalid_output",
  key_unavailable: "AiAdminShadowFailure_key_unavailable",
  egress_sunk: "AiAdminShadowFailure_egress_sunk",
  not_enabled: "AiAdminShadowFailure_not_enabled",
} as const satisfies Record<NonNullable<ShadowReply["failureReason"]>, TranslationKey>;

/** Free text on the vehicle; the vehicle form offers these two. */
const TRANSMISSION_KEYS = {
  automatic: "AiAdminShadowTransmission_automatic",
  manual: "AiAdminShadowTransmission_manual",
} as const satisfies Record<string, TranslationKey>;

/** A page open during a deploy can receive a value it has no label for: that value is shown as it is. */
function labelOf(keys: Readonly<Record<string, TranslationKey>>, value: string, t: Translate, unknown = value): string {
  return Object.hasOwn(keys, value) ? t(keys[value]) : unknown;
}

export const platformLabel = (value: string, t: Translate) => labelOf(PLATFORM_KEYS, value, t);
export const intentLabel = (value: string, t: Translate) => labelOf(INTENT_KEYS, value, t);
export const failureLabel = (value: string | undefined, t: Translate) =>
  value ? labelOf(FAILURE_KEYS, value, t) : t("AiAdminShadowFailureUnknown");
export const transmissionLabel = (value: string, t: Translate) =>
  labelOf(TRANSMISSION_KEYS, value.toLowerCase(), t, value);
