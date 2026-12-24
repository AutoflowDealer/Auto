import { supportedCurrencyScale } from "@/convex/utils/money";

/** The forms an Arabic noun takes after a number. */
type ArabicNoun = {
  /** 1, on its own. */
  one: string;
  /** 2, on its own. */
  two: string;
  /** After 3 to 10. */
  few: string;
  /** After 11 to 99. */
  many: string;
  /** After a hundred, a thousand, a million. */
  of: string;
  feminine?: boolean;
};
type EnglishNoun = readonly [one: string, other: string];
type Unit = { ar: ArabicNoun; en: EnglishNoun };

const noun = (one: string, two: string, few: string, many: string, of: string, feminine = false): ArabicNoun => ({
  one,
  two,
  few,
  many,
  of,
  feminine,
});

const FILS: Unit = { ar: noun("فلس واحد", "فلسان", "فلوس", "فلساً", "فلس"), en: ["fils", "fils"] };
const CENT: Unit = { ar: noun("سنت واحد", "سنتان", "سنتات", "سنتاً", "سنت"), en: ["cent", "cents"] };

const dinar = (one: string, two: string, few: string, many: string) =>
  noun(`دينار ${one} واحد`, `ديناران ${two}`, `دنانير ${few}`, `ديناراً ${many}`, `دينار ${one}`);
const riyal = (one: string, two: string, few: string, many: string) =>
  noun(`ريال ${one} واحد`, `ريالان ${two}`, `ريالات ${few}`, `ريالاً ${many}`, `ريال ${one}`);
const pound = (one: string, two: string, few: string, many: string) =>
  noun(`جنيه ${one} واحد`, `جنيهان ${two}`, `جنيهات ${few}`, `جنيهاً ${many}`, `جنيه ${one}`);

/** Every currency `supportedCurrencyScale` can vouch for. */
const CURRENCIES: Record<string, { major: Unit; minor?: Unit }> = {
  JOD: {
    major: { ar: dinar("أردني", "أردنيان", "أردنية", "أردنياً"), en: ["Jordanian dinar", "Jordanian dinars"] },
    minor: FILS,
  },
  KWD: {
    major: { ar: dinar("كويتي", "كويتيان", "كويتية", "كويتياً"), en: ["Kuwaiti dinar", "Kuwaiti dinars"] },
    minor: FILS,
  },
  BHD: {
    major: { ar: dinar("بحريني", "بحرينيان", "بحرينية", "بحرينياً"), en: ["Bahraini dinar", "Bahraini dinars"] },
    minor: FILS,
  },
  OMR: {
    major: { ar: riyal("عماني", "عمانيان", "عمانية", "عمانياً"), en: ["Omani rial", "Omani rials"] },
    minor: { ar: noun("بيسة واحدة", "بيستان", "بيسات", "بيسةً", "بيسة", true), en: ["baisa", "baisa"] },
  },
  USD: {
    major: {
      ar: noun("دولار أمريكي واحد", "دولاران أمريكيان", "دولارات أمريكية", "دولاراً أمريكياً", "دولار أمريكي"),
      en: ["US dollar", "US dollars"],
    },
    minor: CENT,
  },
  EUR: { major: { ar: noun("يورو واحد", "يوروان", "يورو", "يورو", "يورو"), en: ["euro", "euros"] }, minor: CENT },
  GBP: {
    major: {
      ar: pound("إسترليني", "إسترلينيان", "إسترلينية", "إسترلينياً"),
      en: ["pound sterling", "pounds sterling"],
    },
    minor: { ar: noun("بنس واحد", "بنسان", "بنسات", "بنساً", "بنس"), en: ["penny", "pence"] },
  },
  SAR: {
    major: { ar: riyal("سعودي", "سعوديان", "سعودية", "سعودياً"), en: ["Saudi riyal", "Saudi riyals"] },
    minor: { ar: noun("هللة واحدة", "هللتان", "هللات", "هللةً", "هللة", true), en: ["halala", "halalas"] },
  },
  AED: {
    major: {
      ar: noun("درهم إماراتي واحد", "درهمان إماراتيان", "دراهم إماراتية", "درهماً إماراتياً", "درهم إماراتي"),
      en: ["UAE dirham", "UAE dirhams"],
    },
    minor: FILS,
  },
  QAR: {
    major: { ar: riyal("قطري", "قطريان", "قطرية", "قطرياً"), en: ["Qatari riyal", "Qatari riyals"] },
    minor: { ar: noun("درهم واحد", "درهمان", "دراهم", "درهماً", "درهم"), en: ["dirham", "dirhams"] },
  },
  EGP: {
    major: { ar: pound("مصري", "مصريان", "مصرية", "مصرياً"), en: ["Egyptian pound", "Egyptian pounds"] },
    minor: { ar: noun("قرش واحد", "قرشان", "قروش", "قرشاً", "قرش"), en: ["piastre", "piastres"] },
  },
  JPY: {
    major: { ar: noun("ين ياباني واحد", "ينان يابانيان", "ينات يابانية", "يناً يابانياً", "ين ياباني"), en: ["Japanese yen", "Japanese yen"] },
  },
};

/** Past this the number words below run out. */
const LIMIT = 1e12;

const AR_UNITS = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة", "عشرة"];
const AR_UNITS_FEMININE = ["", "إحدى", "اثنتان", "ثلاث", "أربع", "خمس", "ست", "سبع", "ثماني", "تسع", "عشر"];
const AR_TENS = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
const AR_HUNDREDS = ["", "مئة", "مئتان", "ثلاثمئة", "أربعمئة", "خمسمئة", "ستمئة", "سبعمئة", "ثمانمئة", "تسعمئة"];

/** `free` stands before more of the number; `bound` stands right before the thing counted. */
const AR_SCALES: { size: number; free: ArabicNoun; bound: ArabicNoun }[] = [
  {
    size: 1e9,
    free: noun("مليار", "ملياران", "مليارات", "ملياراً", "مليار"),
    bound: noun("مليار", "مليارا", "مليارات", "مليار", "مليار"),
  },
  {
    size: 1e6,
    free: noun("مليون", "مليونان", "ملايين", "مليوناً", "مليون"),
    bound: noun("مليون", "مليونا", "ملايين", "مليون", "مليون"),
  },
  {
    size: 1e3,
    free: noun("ألف", "ألفان", "آلاف", "ألفاً", "ألف"),
    bound: noun("ألف", "ألفا", "آلاف", "ألف", "ألف"),
  },
];

/** 3 to 99, agreeing with the thing counted. */
function arabicUnderHundred(count: number, feminine = false): string {
  const units = feminine ? AR_UNITS_FEMININE : AR_UNITS;
  if (count <= 10) return units[count];
  const last = count % 10;
  if (count < 20) {
    const ten = feminine ? "عشرة" : "عشر";
    if (last === 1) return `${feminine ? "إحدى" : "أحد"} ${ten}`;
    if (last === 2) return `${feminine ? "اثنتا" : "اثنا"} ${ten}`;
    return `${units[last]} ${ten}`;
  }
  const tens = AR_TENS[Math.floor(count / 10)];
  if (last === 0) return tens;
  return `${feminine && last === 8 ? "ثمانٍ" : units[last]} و${tens}`;
}

/** 1 to 999 of something. */
function arabicGroup(count: number, thing: ArabicNoun): string {
  const hundreds = Math.floor(count / 100);
  const rest = count % 100;
  // "مئتا دينار": the dual loses its ending before the thing it counts.
  const ofHundreds = `${hundreds === 2 ? "مئتا" : AR_HUNDREDS[hundreds]} ${thing.of}`;
  if (rest === 0) return ofHundreds;
  if (rest <= 2) {
    const own = rest === 1 ? thing.one : thing.two;
    return hundreds ? `${ofHundreds} و${own}` : own;
  }
  const words = `${arabicUnderHundred(rest, thing.feminine)} ${rest <= 10 ? thing.few : thing.many}`;
  return hundreds ? `${AR_HUNDREDS[hundreds]} و${words}` : words;
}

function arabicCount(count: number, thing: ArabicNoun): string {
  if (count === 0) return `صفر ${thing.of}`;
  const last = count % 100;
  // One and two are never a number word before the noun: "ألف دينار ودينار واحد".
  if (count > 100 && (last === 1 || last === 2)) {
    return `${arabicCount(count - last, thing)} و${last === 1 ? thing.one : thing.two}`;
  }
  const parts: string[] = [];
  let rest = count;
  for (const { size, free, bound } of AR_SCALES) {
    const group = Math.floor(rest / size);
    rest %= size;
    if (group) parts.push(arabicGroup(group, rest === 0 ? bound : free));
  }
  if (rest) parts.push(arabicGroup(rest, thing));
  const words = parts.join(" و");
  return rest ? words : `${words} ${thing.of}`;
}

const EN_UNITS = [
  "", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen",
  "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const EN_SCALES = [[1e9, "billion"], [1e6, "million"], [1e3, "thousand"]] as const;

function englishGroup(count: number): string {
  const hundreds = Math.floor(count / 100);
  const rest = count % 100;
  const tens = rest < 20 ? EN_UNITS[rest] : [EN_TENS[Math.floor(rest / 10)], EN_UNITS[rest % 10]].filter(Boolean).join("-");
  return [hundreds ? `${EN_UNITS[hundreds]} hundred` : "", tens].filter(Boolean).join(" ");
}

function englishCount(count: number, [one, other]: EnglishNoun): string {
  if (count === 0) return `zero ${other}`;
  const parts: string[] = [];
  let rest = count;
  for (const [size, name] of EN_SCALES) {
    const group = Math.floor(rest / size);
    rest %= size;
    if (group) parts.push(`${englishGroup(group)} ${name}`);
  }
  if (rest) parts.push(englishGroup(rest));
  return `${parts.join(" ")} ${count === 1 ? one : other}`;
}

/** What adding decimals leaves behind (0.1 + 0.2): far below the smallest unit, and the figure drops it too. */
const ADDED_UP = 1e-6;

/**
 * An amount written out in words, as a receipt needs it: "One thousand two hundred fifty Jordanian
 * dinars and five hundred fils".
 *
 * Null when the words could differ from the figure: a currency it does not know, an amount that is
 * negative or not finite, or one with more decimals than the currency has. The paper then shows
 * the figure alone.
 */
export function amountInWords(amount: number, currency: string | null | undefined, locale: "ar" | "en"): string | null {
  const scale = supportedCurrencyScale(currency);
  const names = CURRENCIES[currency?.trim().toUpperCase() ?? ""];
  if (scale === null || !names) return null;
  if (!Number.isFinite(amount) || amount < 0 || amount >= LIMIT) return null;

  const perMajor = 10 ** scale;
  const total = Math.round(amount * perMajor);
  if (!Number.isSafeInteger(total) || Math.abs(total / perMajor - amount) > ADDED_UP) return null;
  const major = Math.floor(total / perMajor);
  const minor = total % perMajor;

  const arabic = locale === "ar";
  const say = (count: number, unit: Unit) => (arabic ? arabicCount(count, unit.ar) : englishCount(count, unit.en));
  const parts: string[] = [];
  if (major || !minor) parts.push(say(major, names.major));
  if (minor) {
    if (!names.minor) return null;
    parts.push(say(minor, names.minor));
  }
  if (arabic) return parts.join(" و");
  const words = parts.join(" and ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
