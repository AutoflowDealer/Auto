/**
 * The car a customer names inside a typed private message. A message is linked
 * only when nothing casts doubt on it: a missed link is acceptable, a wrong one
 * is not.
 */
import { Id } from "../_generated/dataModel";
import { catalogWords, MAKE_SPELLINGS, MODEL_SPELLINGS, VEHICLE_MAKES } from "../../lib/vehicleCatalog";

type CarName = { make: string; model: string; year: number };

type StockCar = CarName & { _id: Id<"vehicles">; status?: string; isDeleted?: boolean };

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
    "song",
  ].map((word) => catalogWords(word).join(""))
);
// "bring", "seat", "small": read as a make only when one of its own models follows.
const ORDINARY_WORD_MAKES = new Set(["جيب", "seat", "mini", "ميني"].map((word) => catalogWords(word).join("")));
// "عبد الستار" and "أبو ستار" are people, not the E-Star.
const PERSON_NAME_LEADERS = new Set(["عبد", "ابو"]);
const MODEL_YEAR_WORDS = new Set(["موديل", "model", "سنه", "year"]);
// "نانو سيراميك" and "nano coating" are a paint coating, not the NanoBox.
const NANO_SPELLINGS = new Set(["نانو", "nano"]);
const COATING_WORDS = new Set(["سيراميك", "سيرامك", "ceramic", "coating", "كوتنج", "كوتينج"]);
// "تظليل نانو" is a window film, though "تظليل النانو" may be about the car.
const NANO_PRODUCT_LEADERS = new Set(["تظليل", "حمايه", "عازل", "سيراميك", "طلاء", "فيلم"]);
// "5 ستار" and "فايف ستار" are a rating, not the E-Star.
const STAR_SPELLINGS = new Set(["ستار", "استار", "star", "estar", "estra"].map((word) => catalogWords(word).join("")));
const RATING_WORDS = new Set(["five", "فايف", "خمس", "خمسه"]);
// "اسمي ستار" and "ستار احمد معك" are probably a person. "ام" also means "or", so these only cast doubt.
const STAR_NAME_LEADERS = new Set(["اسمي", "ام", "ابن", "انا"]);
const STAR_NAME_FOLLOWERS = new Set(["معك", "معكم"]);
// "ابعثلي سيلفي" asks for a selfie, "صور السيلفي" for photos of the car.
const SELFIE_SPELLINGS = new Set(["سيلفي", "selfy"]);
const PHOTO_WORDS = new Set(["صوره", "صور", "ابعثلي", "ابعتلي", "ابعث", "ابعت", "بعتلي", "ارسلي", "ارسل", "ممكن"]);
// A car's spelling that beside one of these words may be a person, a photo or a product.
const UNCLEAR_USES = [
  { spellings: STAR_SPELLINGS, before: STAR_NAME_LEADERS, after: STAR_NAME_FOLLOWERS },
  { spellings: SELFIE_SPELLINGS, before: PHOTO_WORDS, after: new Set<string>() },
  { spellings: NANO_SPELLINGS, before: NANO_PRODUCT_LEADERS, after: new Set<string>() },
];
// "عندي نانو" and "بدي ابيع النانو" are about the customer's own car.
const OWN_CAR_LEADERS = new Set(["عندي", "معي"]);
const TRADE_PHRASES = ["ابيع", "ابيعها", "ابيعه", "ابدل", "ابدلها", "sell my", "trade in"];
// Arabic letter names that, like "U", mean a model only beside their make.
const LETTER_SPELLINGS: Array<[string, string]> = [["يو", "U"], ["اكس", "X"]];
const SHORT_SPELLINGS = new Set(LETTER_SPELLINGS.map(([spelling]) => spelling));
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
const MODEL_INDEX = spellingIndex([...MODEL_SPELLINGS, ...LETTER_SPELLINGS]);
const CATALOG_MODEL_OWNERS: ReadonlyArray<[string, string]> = VEHICLE_MAKES.flatMap((make) =>
  make.popularModels.map((model): [string, string] => [model, make.name])
);

/** Arabic-Indic and Persian digits written as 0-9. */
export function normalizeDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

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

// The digits inside a chassis number are not a year.
const VIN_WORD = /^[a-hj-npr-z0-9]{17}$/;

/** Years outside the model names, also when joined to letters: "موديل2022", "2022م". */
function readYears(words: string[], models: Mention[]): Set<number> {
  const parts = words.flatMap((word, i) => {
    if (models.some((model) => i >= model.start && i < model.end)) return [MODEL_PLACE];
    return VIN_WORD.test(word) ? [] : (word.match(/\p{N}+|\P{N}+/gu) ?? []);
  });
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
  const next = words.slice(end, end + 2);
  return UNCLEAR_USES.some(
    (use) => use.spellings.has(spelled) && (use.before.has(before) || next.some((word) => use.after.has(word)))
  );
}

/** A car named right after "I have", or in a message about selling or swapping. */
function isAboutOwnCar(words: string[], nameStart: number): boolean {
  if (OWN_CAR_LEADERS.has(withoutPrefix(words[nameStart - 1] ?? ""))) return true;
  const sentence = ` ${words.map(withoutPrefix).join(" ")} `;
  return TRADE_PHRASES.some((phrase) => sentence.includes(` ${phrase} `));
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
  const makeBefore = ownMakes.find((make) => make.end === model.start);
  const isAfterItsMake = makeBefore !== undefined;
  // "is", "es", "v" or a bare number mean nothing without their make somewhere in the message.
  const isShort = model.spelled.length <= 2 || /^\d+$/.test(model.spelled) || SHORT_SPELLINGS.has(model.spelled);
  if (isShort && ownMakes.length === 0) return undefined;
  // A doubtful name of its own, so it also counts against that very car when it is linked.
  if (isAboutOwnCar(words, makeBefore?.start ?? model.start)) return { name: `own ${model.name}`, isDoubtful: true };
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
export function findNamedVehicle(text: string, vehicles: StockCar[]): Id<"vehicles"> | undefined {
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

/** "Corolla" is the car "Corolla XLI", where the rest is only a trim, and not the car "Corolla Cross". */
function isSameModel(named: string, carsModel: string): boolean {
  const lead = textWords(named);
  const words = textWords(carsModel);
  return lead.every((word, i) => word === words[i]) && !words.slice(lead.length).some(isVariantWord);
}

/** True when a message names another model or make than `car`, or a year that is not its own. */
export function messageContradictsVehicle(text: string, car: CarName): boolean {
  const read = readMessage(text, [car]);
  const model = carModel(car);
  const make = carMake(car);
  return (
    [...read.models, ...read.doubtfulModels].some((named) => !isSameModel(named, model)) ||
    [...read.makes].some((named) => named !== make) ||
    (read.years.size > 0 && !read.years.has(car.year))
  );
}
