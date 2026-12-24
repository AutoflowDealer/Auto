import { Id } from "../_generated/dataModel";
import { catalogWords, MAKE_SPELLINGS, MODEL_SPELLINGS, VEHICLE_MAKES } from "../../lib/vehicleCatalog";

type VehicleRecord = {
  _id: Id<"vehicles">;
  year: number;
  make: string;
  model: string;
  trim?: string;
  vin?: string;
  status?: string;
  isDeleted?: boolean;
};

type VehicleAnalysis = {
  vehicle: VehicleRecord;
  score: number;
  hasYear: boolean;
  hasMake: boolean;
  hasModel: boolean;
  hasTrim: boolean;
  matchedDetails: string[];
  missingDetails: string[];
};

export type VehicleTextSuggestion = {
  vehicleId: Id<"vehicles">;
  summary: string;
  status?: string;
  score: number;
  matchedDetails: string[];
  missingDetails: string[];
};

function normalizeDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function slugify(text: string): string {
  return normalizeDigits(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function extractHashtagSlugs(text: string): string[] {
  const normalized = normalizeDigits(text).normalize("NFKC");
  const matches = normalized.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  return Array.from(new Set(matches.map((tag) => slugify(tag.slice(1))).filter(Boolean)));
}

function wordsForMatch(text: string): string[] {
  return text
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 2);
}

function vehicleDetailHashtagSlugs(vehicle: VehicleRecord): Set<string> {
  const make = slugify(vehicle.make);
  const model = slugify(vehicle.model);
  const trim = vehicle.trim ? slugify(vehicle.trim) : "";
  const year = String(vehicle.year);

  const slugs = new Set<string>();
  for (const value of [
    `${year}${make}${model}`,
    `${make}${model}${year}`,
    `${year}${make}${model}${trim}`,
    `${make}${model}${trim}${year}`,
  ]) {
    if (value.length >= 4) slugs.add(value);
  }
  return slugs;
}

function matchVehicleFromHashtags(
  hashtags: string[],
  vehicles: VehicleRecord[]
): Id<"vehicles"> | undefined {
  for (const hashtag of hashtags) {
    const matches = vehicles.filter((vehicle) => vehicleDetailHashtagSlugs(vehicle).has(hashtag));
    if (matches.length === 1) return matches[0]._id;
  }
  return undefined;
}

function analyzeVehicleText(text: string, vehicle: VehicleRecord): VehicleAnalysis {
  const searchable = normalizeDigits(text).normalize("NFKC");
  const lower = searchable.toLowerCase();
  const hashtags = extractHashtagSlugs(searchable);
  const compact = slugify(searchable);
  const detailText = [compact, ...hashtags].join(" ");

  const makeSlug = slugify(vehicle.make);
  const modelSlug = slugify(vehicle.model);
  const trimSlug = vehicle.trim ? slugify(vehicle.trim) : "";
  const year = String(vehicle.year);

  const hasYear = new RegExp(`\\b${vehicle.year}\\b`).test(searchable) || detailText.includes(year);
  const hasMake = new RegExp(`\\b${escapeRegex(vehicle.make)}\\b`, "i").test(searchable) || detailText.includes(makeSlug);
  const modelWords = wordsForMatch(vehicle.model);
  const matchedModelWords = modelWords.filter((word) => lower.includes(word));
  const hasModel = matchedModelWords.length > 0 || (modelSlug.length > 0 && detailText.includes(modelSlug));
  const trimWords = vehicle.trim ? wordsForMatch(vehicle.trim) : [];
  const matchedTrimWords = trimWords.filter((word) => lower.includes(word));
  const hasTrim = Boolean(
    vehicle.trim &&
    (matchedTrimWords.length > 0 || (trimSlug.length > 0 && detailText.includes(trimSlug)))
  );

  let score = 0;
  if (hasYear) score += 3;
  if (hasMake) score += 2;
  if (hasModel) score += Math.max(1, matchedModelWords.length);
  if (hasTrim) score += 1;

  const matchedDetails: string[] = [];
  const missingDetails: string[] = [];

  if (hasYear) matchedDetails.push(year);
  else missingDetails.push("year");
  if (hasMake) matchedDetails.push(vehicle.make);
  else missingDetails.push("make");
  if (hasModel) matchedDetails.push(vehicle.model);
  else missingDetails.push("model");
  if (vehicle.trim) {
    if (hasTrim) matchedDetails.push(vehicle.trim);
    else missingDetails.push("trim");
  }

  return {
    vehicle,
    score,
    hasYear,
    hasMake,
    hasModel,
    hasTrim,
    matchedDetails,
    missingDetails,
  };
}

function vehicleSummary(vehicle: VehicleRecord): string {
  return `${vehicle.year} ${vehicle.make} ${vehicle.model}${vehicle.trim ? ` ${vehicle.trim}` : ""}`;
}

export function suggestVehiclesFromText(
  text: string,
  vehicles: VehicleRecord[],
  limit = 3
): VehicleTextSuggestion[] {
  if (!text.trim()) return [];

  return vehicles
    .filter((vehicle) => !vehicle.isDeleted)
    .map((vehicle) => analyzeVehicleText(text, vehicle))
    .filter((analysis) => analysis.hasModel || (analysis.hasMake && analysis.hasYear))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.missingDetails.length - b.missingDetails.length;
    })
    .slice(0, limit)
    .map((analysis) => ({
      vehicleId: analysis.vehicle._id,
      summary: vehicleSummary(analysis.vehicle),
      status: analysis.vehicle.status,
      score: analysis.score,
      matchedDetails: analysis.matchedDetails,
      missingDetails: analysis.missingDetails,
    }));
}

/**
 * Scores vehicles against free-form post text and returns the best match id,
 * or undefined if confidence is too low to auto-select.
 *
 * Confidence tiers (highest to lowest):
 *   1. VIN — 17-char alphanumeric exact match (unique, no ambiguity)
 *   2. Vehicle-detail hashtag — e.g. #BYDSongPro2025 or #BYDSongProZero2025
 *   3. Year + make + at least one model word (score ≥ 5)
 *
 * Intentionally strict: better to miss a match than to link the wrong car.
 * Staff can always link manually from the Social Inbox.
 */
export function matchVehicleFromText(
  text: string,
  vehicles: VehicleRecord[]
): Id<"vehicles"> | undefined {
  if (!text.trim()) return undefined;

  const searchable = normalizeDigits(text).normalize("NFKC");
  const upper = searchable.toUpperCase();
  const active = vehicles.filter((v) => !v.isDeleted);

  // 1. VIN — exactly 17 uppercase alphanumeric chars (no I, O, Q per ISO 3779)
  const vinMatch = upper.match(/\b([A-HJ-NPR-Z0-9]{17})\b/);
  if (vinMatch) {
    const byVin = active.find((v) => v.vin?.toUpperCase() === vinMatch[1]);
    if (byVin) return byVin._id;
  }

  const byHashtag = matchVehicleFromHashtags(extractHashtagSlugs(searchable), active);
  if (byHashtag) return byHashtag;

  let best: { id: Id<"vehicles">; score: number } | undefined;
  let tiedBest = false;

  for (const v of active) {
    const analysis = analyzeVehicleText(searchable, v);
    const autoMatchEligible =
      analysis.hasYear && analysis.hasMake && analysis.hasModel && analysis.score >= 6;

    // Require at minimum: year + make + one model word to avoid false positives.
    if (autoMatchEligible && (!best || analysis.score > best.score)) {
      best = { id: v._id, score: analysis.score };
      tiedBest = false;
    } else if (autoMatchEligible && best && analysis.score === best.score) {
      tiedBest = true;
    }
  }

  return tiedBest ? undefined : best?.id;
}

// ─── A car named inside a typed message ───────────────────────────────────────

type CarName = { make: string; model: string; year: number };

type Mention = { name: string; start: number; end: number; spelled: string };

type ReadMessage = {
  /** Models named clearly enough to link a car. */
  models: Set<string>;
  /**
   * Names that may mean that car or something else: a variant of it, an ordinary word, a person, a photo.
   * They never link, and they count against any other car.
   */
  doubtfulModels: Set<string>;
  makes: Set<string>;
  years: Set<number>;
};

const MAX_NAME_WORDS = 4;
const ORDINARY_WORD_MODELS = new Set(
  [
    "is", "city", "seal", "han", "leaf", "soul", "rio", "sunny", "accent", "venue", "kicks", "patrol", "compass",
    "escape", "explorer", "focus", "fusion", "spark", "bolt", "discovery", "defender", "terrain", "sierra",
    "dashing", "swift", "superb", "golf", "civic", "accord", "سول", "ريو", "صني", "ليف", "كونا", "كروز", "نيرو", "جولف",
  ].map((word) => catalogWords(word).join(""))
);
// "bring", "seat", "small": read as a make only when one of its own models follows.
const ORDINARY_WORD_MAKES = new Set(["جيب", "seat", "mini", "ميني"].map((word) => catalogWords(word).join("")));
// "عبد الستار" and "أبو ستار" are people, not the E-Star.
const PERSON_NAME_LEADERS = new Set(["عبد", "ابو"]);
const MODEL_YEAR_WORDS = new Set(["موديل", "model", "سنه", "year"]);
// "نانو سيراميك" and "nano coating" are a paint coating, not the NanoBox.
const NANO_SPELLINGS = new Set(["نانو", "nano"]);
const COATING_WORDS = new Set(["سيراميك", "ceramic", "coating", "كوتنج", "كوتينج"]);
// "تظليل نانو" is a window film, though "تظليل النانو" may be about the car.
const NANO_PRODUCT_LEADERS = new Set(["تظليل", "حمايه", "عازل"]);
// "5 ستار" and "فايف ستار" are a rating, not the E-Star.
const STAR_SPELLINGS = new Set(["ستار", "استار", "star", "estar", "estra"].map((word) => catalogWords(word).join("")));
const RATING_WORDS = new Set(["five", "فايف"]);
// "اسمي ستار" and "ستار احمد معك" are probably a person. "ام" also means "or", so these only cast doubt.
const STAR_NAME_LEADERS = new Set(["اسمي", "ام", "ابن", "انا"]);
const STAR_NAME_FOLLOWERS = new Set(["معك", "معكم"]);
// "ابعثلي سيلفي" asks for a selfie, "صور السيلفي" for photos of the car.
const SELFIE_SPELLINGS = new Set(["سيلفي", "selfy"]);
const PHOTO_WORDS = new Set(["صوره", "صور", "ابعثلي", "ابعتلي", "ابعث", "ابعت", "بعتلي", "ارسلي", "ارسل"]);
// "Seal U", "Qin plus" and "Corolla cross" are not the base car. "a" and "i" are English words.
const VARIANT_WORDS = new Set(
  [
    "plus", "pro", "max", "cross", "crozz", "sport", "gt", "ultra", "mini",
    "بلس", "برو", "ماكس", "كروس", "سبورت", "الترا", "ميني", "اكس",
  ].flatMap(catalogWords)
);

/** Spellings keyed by their words; a two-word name is also accepted written as one. */
function spellingIndex(spellings: Iterable<[string, string]>): Map<string, string> {
  const index = new Map<string, string>();
  for (const [spelling, name] of spellings) {
    const words = catalogWords(spelling);
    index.set(words.join(" "), name);
    index.set(words.join(""), name);
  }
  return index;
}

const MAKE_INDEX = spellingIndex(MAKE_SPELLINGS);
const MODEL_INDEX = spellingIndex(MODEL_SPELLINGS);
const CATALOG_MODEL_OWNERS: ReadonlyArray<[string, string]> = VEHICLE_MAKES.flatMap((make) =>
  make.popularModels.map((model): [string, string] => [model, make.name])
);

function textWords(text: string): string[] {
  return catalogWords(normalizeDigits(text).normalize("NFKC"));
}

/** An Arabic word without the conjunction or preposition written onto it. */
function withoutPrefix(word: string): string {
  return word.replace(/^(?:[وبفكع]ال|و?لل|و(?=.{3}))/, "");
}

/** Longest names first, whole words only, never overlapping. */
function findMentions(words: string[], index: ReadonlyMap<string, string>): Mention[] {
  const mentions: Mention[] = [];
  let start = 0;
  while (start < words.length) {
    let found: Mention | undefined;
    for (let size = Math.min(MAX_NAME_WORDS, words.length - start); size > 0 && !found; size -= 1) {
      const rest = words.slice(start + 1, start + size);
      for (const head of [words[start], withoutPrefix(words[start])]) {
        const name = index.get([head, ...rest].join(" "));
        if (name) {
          found = { name, start, end: start + size, spelled: [head, ...rest].join("") };
          break;
        }
      }
    }
    if (found) mentions.push(found);
    start = found?.end ?? start + 1;
  }
  return mentions;
}

function carMake(car: CarName): string {
  const words = textWords(car.make);
  return MAKE_INDEX.get(words.join(" ")) ?? words.join(" ");
}

function carModel(car: CarName): string {
  const words = textWords(car.model);
  const known = MODEL_INDEX.get(words.join(" "));
  if (known) return known;
  // Staff sometimes repeat the make inside the model field.
  const [lead] = findMentions(words, MAKE_INDEX);
  const own = lead?.start === 0 && lead.end < words.length && lead.name === carMake(car) ? words.slice(lead.end) : words;
  return MODEL_INDEX.get(own.join(" ")) ?? own.join(" ");
}

// Stands for a model name while years are read; no word is empty.
const MODEL_PLACE = "";
// A two-digit number that reads as a recent year straight after a model: "نانو 22".
const SHORT_YEAR = /^(1[5-9]|2\d)$/;

/** The model year written at `words[i]`, if it is one. */
function modelYearAt(words: string[], i: number): number | undefined {
  const word = words[i] ?? "";
  // 2000 alone is far more often an amount of money than a model year.
  if (/^(19[89]\d|200[1-9]|20[1-3]\d)$/.test(word)) return Number(word);
  if (!/^\d{2}$/.test(word)) return undefined;
  const before = words[i - 1];
  const isShortYear = MODEL_YEAR_WORDS.has(before ?? "") || (before === MODEL_PLACE && SHORT_YEAR.test(word));
  return isShortYear ? 2000 + Number(word) : undefined;
}

/** Years outside the model names, also when joined to letters: "موديل2022", "2022م". */
function readYears(words: string[], models: Mention[]): Set<number> {
  const parts = words.flatMap((word, i) =>
    models.some((model) => i >= model.start && i < model.end) ? [MODEL_PLACE] : (word.match(/\p{N}+|\P{N}+/gu) ?? [])
  );
  const years = new Set<number>();
  parts.forEach((_, i) => {
    const year = modelYearAt(parts, i);
    if (year !== undefined) years.add(year);
  });
  return years;
}

/** A model's spelling used to say something that is not a car. */
function isOtherPhrase(words: string[], { spelled, start, end }: Mention): boolean {
  if (NANO_SPELLINGS.has(spelled)) return COATING_WORDS.has(withoutPrefix(words[end] ?? ""));
  if (!STAR_SPELLINGS.has(spelled)) return false;
  const before = words[start - 1] ?? "";
  return RATING_WORDS.has(before) || (/^\d+$/.test(before) && modelYearAt(words, start - 1) === undefined);
}

/** A word after a model name that may make it another car. */
function isVariantWord(word: string): boolean {
  if (VARIANT_WORDS.has(word) || /^[b-hj-z]$/.test(word)) return true;
  return /^\d{1,2}$/.test(word) && !SHORT_YEAR.test(word);
}

/** A car's spelling that here may be a person, a photo or a product. */
function isUnclearUse(words: string[], { spelled, start, end }: Mention): boolean {
  const before = withoutPrefix(words[start - 1] ?? "");
  if (STAR_SPELLINGS.has(spelled)) {
    return STAR_NAME_LEADERS.has(before) || words.slice(end, end + 2).some((word) => STAR_NAME_FOLLOWERS.has(word));
  }
  if (SELFIE_SPELLINGS.has(spelled)) return PHOTO_WORDS.has(before);
  return NANO_SPELLINGS.has(spelled) && NANO_PRODUCT_LEADERS.has(before);
}

/** What one model spelling in a message names, and how surely. Undefined when it names no car. */
function weighMention(
  words: string[],
  model: Mention,
  makes: Mention[],
  owners: ReadonlySet<string>
): { name: string; isDoubtful: boolean } | undefined {
  if (PERSON_NAME_LEADERS.has(words[model.start - 1] ?? "") || isOtherPhrase(words, model)) return undefined;
  const ownMakes = makes.filter((make) => owners.has(`${model.name}|${make.name}`));
  const isAfterItsMake = ownMakes.some((make) => make.end === model.start);
  // "is", "es", "v" or a bare number mean nothing without their make somewhere in the message.
  const isShort = model.spelled.length <= 2 || /^\d+$/.test(model.spelled);
  if (isShort && ownMakes.length === 0) return undefined;
  const next = words[model.end] ?? "";
  if (isVariantWord(next)) return { name: `${model.name} ${next}`, isDoubtful: true };
  const isDoubtful =
    !isAfterItsMake && (isShort || ORDINARY_WORD_MODELS.has(model.spelled) || isUnclearUse(words, model));
  return { name: model.name, isDoubtful };
}

/** The model names a message can use, and which make has each: the catalogue's and those of `cars`. */
function knownModels(cars: CarName[]): { index: Map<string, string>; owners: Set<string> } {
  const owners = new Set(CATALOG_MODEL_OWNERS.map(([model, make]) => `${model}|${make}`));
  const index = new Map(MODEL_INDEX);
  for (const car of cars) {
    const model = carModel(car);
    owners.add(`${model}|${carMake(car)}`);
    // A stock model the catalogue does not list is still a name a customer can write.
    for (const [key, name] of spellingIndex([[model, model]])) {
      if (key && !index.has(key)) index.set(key, name);
    }
  }
  return { index, owners };
}

/** Reads the car names and model years written in a message, knowing the models of `cars`. */
function readMessage(text: string, cars: CarName[]): ReadMessage {
  const words = textWords(text);
  const { index, owners } = knownModels(cars);
  const found = findMentions(words, index);
  const makeMentions = findMentions(words, MAKE_INDEX).filter(
    (make) =>
      !ORDINARY_WORD_MAKES.has(make.spelled) ||
      found.some((model) => model.start === make.end && owners.has(`${model.name}|${make.name}`))
  );

  const models = new Set<string>();
  const doubtfulModels = new Set<string>();
  for (const mention of found) {
    const named = weighMention(words, mention, makeMentions, owners);
    if (named) (named.isDoubtful ? doubtfulModels : models).add(named.name);
  }

  return { models, doubtfulModels, makes: new Set(makeMentions.map((make) => make.name)), years: readYears(words, found) };
}

/**
 * The single car a typed private message names, or undefined in any doubt:
 * exactly one model, a named make and a written year must agree, and exactly
 * one available car fits (or, with none available, exactly one car at all).
 */
export function findNamedVehicle(text: string, vehicles: VehicleRecord[]): Id<"vehicles"> | undefined {
  const cars = vehicles.filter((car) => !car.isDeleted && car.status !== "ARCHIVED");
  const read = readMessage(text, cars);
  const [model, secondModel] = read.models;
  if (!model || secondModel || read.years.size > 1) return undefined;
  if ([...read.doubtfulModels].some((other) => other !== model)) return undefined;

  const fits = cars.filter(
    (car) =>
      carModel(car) === model &&
      [...read.makes].every((make) => make === carMake(car)) &&
      [...read.years].every((year) => year === car.year)
  );
  const available = fits.filter((car) => car.status === "AVAILABLE");
  const [only, another] = available.length > 0 ? available : fits;
  return only && !another ? only._id : undefined;
}

/**
 * The strict match on the whole event text, then, for a private message only,
 * the car named in `typedText`, which is what the customer typed.
 */
export function matchMessageVehicle(
  { text = "", typedText }: { text?: string; typedText?: string },
  vehicles: VehicleRecord[]
): Id<"vehicles"> | undefined {
  return matchVehicleFromText(text, vehicles) ?? (typedText ? findNamedVehicle(typedText, vehicles) : undefined);
}

/** True when a message names another model or make than `car`, or a year that is not its own. */
export function messageContradictsVehicle(text: string, car: CarName): boolean {
  const read = readMessage(text, [car]);
  const model = carModel(car);
  const make = carMake(car);
  return (
    [...read.models, ...read.doubtfulModels].some((named) => named !== model) ||
    [...read.makes].some((named) => named !== make) ||
    (read.years.size > 0 && !read.years.has(car.year))
  );
}
