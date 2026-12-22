/**
 * The only way the model's answer about a customer message becomes data. It
 * holds names from a fixed list and four validated fields: there is no field
 * whose words could reach the customer.
 */
import { extractSharedMobileNumber } from "../../../utils/socialMobile";

export const LEAD_INTENTS = [
  "greeting",
  "availability",
  "specs",
  "location",
  "book_visit",
  "price",
  "financing",
  "discount",
  "trade_in",
  "complaint",
  "wants_person",
  "other",
] as const;

export type LeadIntent = (typeof LEAD_INTENTS)[number];

export interface LeadReading {
  intents: LeadIntent[];
  /** For staff only; never written into a reply. */
  customerName: string | null;
  /** For staff only; never written into a reply. */
  phone: string | null;
  /** YYYY-MM-DD */
  preferredDate: string | null;
  /** HH:mm, 24-hour */
  preferredTime: string | null;
}

const READING_KEYS: readonly (keyof LeadReading)[] = ["intents", "customerName", "phone", "preferredDate", "preferredTime"];
const MAX_NAME_CHARS = 80;
const MAX_DAYS_AHEAD = 60;
const DAY_MS = 86_400_000;

/**
 * A calendar date as UTC midnight, or null when the string is not a real date.
 * UTC on both ends, so no server time zone can move it to a neighbouring day.
 */
export function calendarDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  // Date.UTC rolls 30 February into March; the round trip catches it.
  return date.toISOString().startsWith(value) ? date : null;
}

function isLeadIntent(value: unknown): value is LeadIntent {
  return typeof value === "string" && (LEAD_INTENTS as readonly string[]).includes(value);
}

function readName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // Control characters and lone surrogates cannot be shown or stored safely.
  const clean = value.replace(/[\p{Cc}\p{Cs}]+/gu, " ").trim();
  // Cut by code points so the cap never splits a character.
  return Array.from(clean).slice(0, MAX_NAME_CHARS).join("").trim() || null;
}

function readPhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return extractSharedMobileNumber(value)?.normalized ?? null;
}

function readDate(value: unknown, today: string): string | null {
  if (typeof value !== "string") return null;
  const date = calendarDate(value);
  const start = calendarDate(today);
  if (!date || !start) return null;
  const daysAhead = (date.getTime() - start.getTime()) / DAY_MS;
  return daysAhead >= 0 && daysAhead <= MAX_DAYS_AHEAD ? value : null;
}

function readTime(value: unknown): string | null {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : null;
}

/**
 * Refuses with null anything but exactly the five keys and a non-empty list of
 * known intents. An unusable field value only empties that field.
 * `today` is YYYY-MM-DD in the dealership's zone.
 */
export function parseLeadReading(text: string, { today }: { today: string }): LeadReading | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const keys = Object.keys(parsed);
  if (keys.length !== READING_KEYS.length || !READING_KEYS.every((key) => keys.includes(key))) return null;

  const intents: unknown = Reflect.get(parsed, "intents");
  if (!Array.isArray(intents) || intents.length === 0 || !intents.every(isLeadIntent)) return null;

  return {
    intents: [...new Set(intents)],
    customerName: readName(Reflect.get(parsed, "customerName")),
    phone: readPhone(Reflect.get(parsed, "phone")),
    preferredDate: readDate(Reflect.get(parsed, "preferredDate"), today),
    preferredTime: readTime(Reflect.get(parsed, "preferredTime")),
  };
}
