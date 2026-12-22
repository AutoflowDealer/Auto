/**
 * Reading -> reply. Pure. Every word comes from `REPLY_SENTENCES`; slots take
 * dealership data and validated fields only, never the customer's name or
 * phone, and no price. Whenever an answer cannot be given truthfully and whole,
 * a person takes over.
 */
import type { Doc } from "../../../_generated/dataModel";
import { MAX_DRAFT_BYTES, utf8Bytes, type DraftLocale } from "../draftAnswers";
import { calendarDayNumber } from "../expenseProposal";
import type { LeadIntent, LeadReading } from "./leadReading";
import { LIST_SEPARATOR, LOCATION_CLAUSES, REPLY_SENTENCES, type ReplyKey } from "./replySentences";

/** The vehicle fields a reply may use. No price field, so none can be quoted. */
export type LeadVehicleFacts = Pick<
  Doc<"vehicles">,
  "make" | "model" | "year" | "status" | "mileage" | "color" | "transmission"
> & { inspectionPassed: boolean };

export interface LeadReplyInput {
  reading: LeadReading;
  locale: DraftLocale;
  vehicle: LeadVehicleFacts | null;
  dealership: { name: string; address: string | null; hours: string | null };
  withinHours: boolean;
  isFirstReply: boolean;
}

export interface LeadReplyDecision {
  keys: ReplyKey[];
  /** Empty when nothing may be sent. */
  text: string;
  handover: boolean;
  visitRequest: { date: string; time: string } | null;
}

interface Line {
  key: ReplyKey;
  text: string;
}

const HANDOVER_INTENTS: readonly LeadIntent[] = ["price", "financing", "discount", "trade_in", "complaint", "wants_person", "other"];

// Written out rather than taken from Intl so the wording does not depend on the runtime's locale data.
const WEEKDAYS: Record<DraftLocale, readonly string[]> = {
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  ar: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
};
const MONTHS: Record<DraftLocale, readonly string[]> = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  ar: ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"],
};

/**
 * One pass with a replacer function: a value is inserted literally, so braces or
 * `$&` inside it are never read as template syntax.
 */
export function fillSlots(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (_match, slot: string) => {
    const value = values[slot];
    if (value === undefined) throw new Error(`No value for slot ${slot}`);
    return value;
  });
}

// Only these may reach a customer: Latin and Arabic letters, their digits, ordinary punctuation.
// Explicit ranges, because fullwidth letters also count as Latin script. "?" and "؟" are here
// for a dealership name; factValue still refuses them.
const PLAIN = /^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u0621-\u063A\u0641-\u064A0-9\u0660-\u0669 \n.,:;\-–—/()&'’"+#!|@%،؛?؟]+$/;
// What import and staff write for "not filled in".
const PLACEHOLDER = /^(?:unknown|n\/a|غير معروف)$/i;
// Every currency the settings offer (SUPPORTED_CURRENCIES), and the lira; the test loops over that list.
const CODES = ["JOD", "JD", "SAR", "AED", "KWD", "EGP", "QAR", "BHD", "OMR", "USD", "EUR", "GBP", "JPY"];
const ENGLISH_NAMES = ["dinar", "riyal", "rial", "dirham", "pound", "dollar", "euro", "yen", "lira"];
const ARABIC_NAMES = ["دينار", "دنانير", "ريال", "درهم", "دراهم", "جنيه", "جنية", "دولار", "يورو", "ليرة", "ليرات", "باوند"];
// Short enough to sit inside ordinary words: "فلسطين", and "د.أحمد" is a name.
// Yen: bare, or "ال" with any attached preposition ("بالين", "للين"). Without "ال", "بين" and "لين" are words.
// "ينا" is the bare word's accusative "ينًا" without its mark; "ال" takes none, and "الينا" means "to us".
const YEN = "(?:ينا|(?:[بوفك]?ال|لل)?ين)";
// "8,500": no model, address or opening time is written that way, whatever follows it.
const DIGIT = "[0-9\\u0660-\\u0669]";
const GROUPED_NUMBER = `(?<!${DIGIT})${DIGIT}{1,3}(?:[,،.'’]${DIGIT}{3})+(?!${DIGIT})`;
const ARABIC_WHOLE_WORDS = [YEN, "د.أ", "د.ا", "د.إ", "د.ك", "د.ب", "ر.س", "ر.ق", "ر.ع", "ج.م"];
const MONEY = new RegExp(
  [
    GROUPED_NUMBER,
    // Latin words match beside digits, not inside a longer word.
    `(?<!\\p{Script=Latin})(?:${[...CODES, ...ENGLISH_NAMES].join("|")})s?(?!\\p{Script=Latin})`,
    ...ARABIC_NAMES,
    // "د. أ" is typed as often as "د.أ".
    `(?<!\\p{L})(?:${ARABIC_WHOLE_WORDS.join("|").replaceAll(".", "\\. ?")})(?!\\p{L})`,
  ].join("|"),
  "iu"
);

/** The copy every check reads: vowel marks would otherwise split a word. */
function withoutMarks(value: string): string {
  return value.replace(/\p{M}/gu, "");
}

/** A stored value fit for a slot, as stored, or null. */
function slotValue(value: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const plain = withoutMarks(trimmed);
  return PLAIN.test(plain) && !PLACEHOLDER.test(plain) ? trimmed : null;
}

/** A legal name may hold a currency word ("Dinar Motors"), but not an amount. */
function dealershipName(value: string | null): string | null {
  const usable = slotValue(value);
  if (!usable) return null;
  const plain = withoutMarks(usable);
  return MONEY.test(plain) && /[0-9\u0660-\u0669]/.test(plain) ? null : usable;
}

/** A slot value that also states no money and asks nothing. Not for the dealership's legal name. */
function factValue(value: string | null): string | null {
  const usable = slotValue(value);
  // A stored question would be a second question in the reply.
  return usable && !MONEY.test(withoutMarks(usable)) && !/[?؟]/.test(usable) ? usable : null;
}

function line(key: ReplyKey, locale: DraftLocale, values: Readonly<Record<string, string>> = {}): Line {
  return { key, text: fillSlots(REPLY_SENTENCES[key][locale], values) };
}

/** `available` or `notAvailable`; null when the car cannot be named. */
function carLine(key: "available" | "notAvailable", vehicle: LeadVehicleFacts, locale: DraftLocale): Line | null {
  const make = factValue(vehicle.make);
  const model = factValue(vehicle.model);
  if (!make || !model || !Number.isInteger(vehicle.year) || vehicle.year <= 0) return null;
  return line(key, locale, { make, model, year: String(vehicle.year) });
}

/** The specs sentence without the clauses that have no value; null when none has one. */
function specsLine(vehicle: LeadVehicleFacts, locale: DraftLocale): Line | null {
  const values: Record<string, string> = {};
  // Import stores 0 when no mileage was given.
  const kilometres = Math.round(vehicle.mileage);
  if (Number.isFinite(kilometres) && kilometres > 0) values.mileage = kilometres.toLocaleString("en-US");
  const colour = factValue(vehicle.color);
  if (colour) values.colour = colour;
  const transmission = factValue(vehicle.transmission);
  if (transmission) values.transmission = transmission;
  if (Object.keys(values).length === 0) return null;
  values.inspectionClause = vehicle.inspectionPassed ? REPLY_SENTENCES.inspectionClause[locale] : "";

  // The clauses are the comma-separated parts between the colon and the inspection slot.
  const [lead, body] = REPLY_SENTENCES.specs[locale].split(": ");
  const separator = LIST_SEPARATOR[locale];
  const clauses = body
    .replace("{inspectionClause}.", "")
    .split(separator)
    .filter((clause) => [...clause.matchAll(/\{(\w+)\}/g)].every(([, slot]) => slot !== undefined && slot in values));
  return { key: "specs", text: fillSlots(`${lead}: ${clauses.join(separator)}{inspectionClause}.`, values) };
}

/** The location sentence without the missing clause; null when both are missing. */
function locationLine(dealership: LeadReplyInput["dealership"], locale: DraftLocale): Line | null {
  const address = factValue(dealership.address);
  const hours = factValue(dealership.hours);
  const template: string = REPLY_SENTENCES.location[locale];
  if (address && hours) return line("location", locale, { address, hours });
  if (address) {
    const addressOnly = template.replace(LOCATION_CLAUSES[locale].hours, "");
    return { key: "location", text: fillSlots(addressOnly, { address }) };
  }
  if (hours) {
    const hoursOnly = template.replace(LOCATION_CLAUSES[locale].address, "");
    return { key: "location", text: fillSlots(hoursOnly, { hours }) };
  }
  return null;
}

function formatDay(date: string, locale: DraftLocale): string {
  const dayNumber = calendarDayNumber(date);
  if (dayNumber === null) throw new Error("A reading carries only validated dates");
  // UTC on both ends, so no server time zone can move it to a neighbouring day.
  const parsed = new Date(dayNumber * 86_400_000);
  const weekday = WEEKDAYS[locale][parsed.getUTCDay()];
  const month = MONTHS[locale][parsed.getUTCMonth()];
  const separator = LIST_SEPARATOR[locale];
  return `${weekday}${separator}${parsed.getUTCDate()} ${month}`;
}

/** The one closing of a reply that stays with the agent. */
function visitClosing(
  { reading, locale, vehicle, withinHours }: LeadReplyInput,
  visit: LeadReplyDecision["visitRequest"],
  facts: readonly Line[]
): Line | null {
  if (!reading.intents.includes("book_visit")) {
    const answeredCar = facts.some((fact) => fact.key === "available" || fact.key === "specs");
    return answeredCar ? line("inviteVisit", locale) : null;
  }
  // One question per reply: nothing is asked beside whichCar.
  const askedWhichCar = facts.some((fact) => fact.key === "whichCar");
  if (!visit) {
    // Never invite anyone to see an unknown car.
    return askedWhichCar ? null : line(vehicle ? "inviteVisit" : "whichCar", locale);
  }
  if (!reading.phone) return askedWhichCar ? null : line("askPhone", locale);
  const key = withinHours ? "visitRequested" : "visitRequestedAfterHours";
  return line(key, locale, { day: formatDay(visit.date, locale), time: visit.time });
}

function handoverLine({ reading, locale, withinHours }: LeadReplyInput): Line {
  if (reading.intents.includes("wants_person")) return line("handoverRequested", locale);
  return line(withinHours ? "handover" : "handoverAfterHours", locale);
}

/** The answers this message gets, and whether one of them needs a person. */
function gatherFacts({ reading, locale, vehicle, dealership }: LeadReplyInput): { facts: Line[]; forcesHandover: boolean } {
  const has = (intent: LeadIntent): boolean => reading.intents.includes(intent);
  let forcesHandover = false;
  const facts: Line[] = [];
  const add = (fact: Line | null): void => {
    if (fact) facts.push(fact);
    else forcesHandover = true;
  };

  const asksAboutCar = has("availability") || has("specs");
  if (!vehicle) {
    if (asksAboutCar) facts.push(line("whichCar", locale));
  } else if ((asksAboutCar || has("book_visit")) && vehicle.status !== "AVAILABLE") {
    // Also for a visit alone: nobody should be invited to see a car that has gone.
    add(carLine("notAvailable", vehicle, locale));
    forcesHandover = true;
  } else {
    if (has("availability")) add(carLine("available", vehicle, locale));
    if (has("specs")) add(specsLine(vehicle, locale));
  }
  if (has("location")) add(locationLine(dealership, locale));
  return { facts, forcesHandover };
}

export function decideLeadReply(input: LeadReplyInput): LeadReplyDecision {
  const { reading, locale, dealership, isFirstReply } = input;
  const has = (intent: LeadIntent): boolean => reading.intents.includes(intent);
  const { preferredDate: date, preferredTime: time } = reading;
  const visit = date && time ? { date, time } : null;

  let opening: Line | null = null;
  if (isFirstReply) {
    const name = dealershipName(dealership.name);
    // The first message must say it is an automated assistant; without that, send nothing.
    if (!name) return { keys: [], text: "", handover: true, visitRequest: visit };
    opening = line("firstContact", locale, { dealershipName: name });
  } else if (reading.intents.every((intent) => intent === "greeting")) {
    opening = line("greeting", locale);
  }

  const { facts, forcesHandover } = gatherFacts(input);
  let handover = HANDOVER_INTENTS.some(has) || forcesHandover;

  const closing = handover ? handoverLine(input) : visitClosing(input, visit, facts);
  // After a handover the agent goes silent, so it must not ask a question it will not hear answered.
  const shown = handover ? facts.filter((fact) => fact.key !== "whichCar") : facts;

  const present = (items: (Line | null)[]): Line[] => items.filter((item): item is Line => item !== null);
  const joined = (items: Line[]): string => items.map((item) => item.text).join("\n");
  const tooLong = (items: Line[]): boolean => utf8Bytes(joined(items)) > MAX_DRAFT_BYTES;

  let lines = present([opening, ...shown, closing]);
  if (tooLong(lines)) {
    // Meta refuses a longer message. Drop the answers whole and let a person give them.
    handover = true;
    lines = present([opening, handoverLine(input)]);
    if (tooLong(lines)) lines = [];
  }

  return {
    keys: lines.map((item) => item.key),
    text: joined(lines),
    handover,
    visitRequest: handover || has("book_visit") ? visit : null,
  };
}
