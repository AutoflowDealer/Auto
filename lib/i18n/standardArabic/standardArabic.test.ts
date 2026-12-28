import { expect, test } from "vitest";
import { colloquialWords } from "@/test-utils/colloquialArabic";
import { counted } from "@/components/dashboard/showroom/wording";
import { dictionaries } from "../dictionaries";
import { notificationsWithheldAr } from "../domains/notificationsWithheld";
import { standardArabic } from ".";

type Texts = Readonly<Record<string, string>>;

const OWN = import.meta.glob<Record<string, Texts>>(["./**/*.ts", "!./index.ts", "!./**/*.test.ts"], { eager: true });
const PRESENT = import.meta.glob<Record<string, unknown>>(["../domains/**/*.ts", "!../domains/**/*.test.ts"], { eager: true });
const domains = Object.keys(OWN).map((path) => path.slice("./".length, -".ts".length));

/** Every Arabic text a present domain file exports, as `xAr` or as `x.ar`. */
function arabicOf(exported: Readonly<Record<string, unknown>>): Texts {
  const found: Record<string, string> = {};
  for (const [name, value] of Object.entries(exported)) {
    if (!value || typeof value !== "object") continue;
    if (name.endsWith("Ar")) Object.assign(found, value);
    else if ("ar" in value) Object.assign(found, value.ar);
  }
  return found;
}
function load(domain: string) {
  const objects = Object.values(OWN[`./${domain}.ts`]);
  expect(objects, "one object in each file").toHaveLength(1);
  return { standard: objects[0], present: arabicOf(PRESENT[`../domains/${domain}.ts`]) };
}
const placeholders = (text: string) => (text.match(/\{\w+\}|%[sd]|<\/?\w+[^>]*>|\[\[?|\]\]?|\n/gu) ?? []).sort();

const present: Texts = dictionaries.ar;
// The sentences for a withheld amount are read by lib/notifications/render.ts, not through the dictionaries.
const OUTSIDE_DICTIONARIES = ["notificationsWithheld"];

test("the files are found", () => {
  expect(domains.length).toBeGreaterThan(30);
});

test.each(domains)("%s: known keys, the same placeholders, no empty and no colloquial text", (domain) => {
  const { standard, present: own } = load(domain);
  const entries = Object.entries(standard);
  expect(entries.length).toBeGreaterThan(0);
  const wrong = {
    unknown: entries.filter(([key]) => !(key in own)).map(([key]) => key),
    empty: entries.filter(([, text]) => !text.trim()).map(([key]) => key),
    placeholders: entries
      .filter(([key, text]) => key in own && String(placeholders(text)) !== String(placeholders(own[key])))
      .map(([key, text]) => `${key}: ${own[key]} -> ${text}`),
    colloquial: entries.filter(([, text]) => colloquialWords(text).length).map(([key, text]) => `${key}: ${text}`),
  };
  expect(wrong).toEqual({ unknown: [], empty: [], placeholders: [], colloquial: [] });
});

// A key can be defined in two domains; the later one is on screen. A standard
// text for the earlier one would then replace a sentence it was not written for.
test.each(domains)("%s is joined in the index and speaks for the text on screen", (domain) => {
  const { standard, present: own } = load(domain);
  const keys = Object.keys(standard);
  expect(keys.filter((key) => !(key in standardArabic))).toEqual([]);
  if (OUTSIDE_DICTIONARIES.includes(domain)) return;
  const others = domains.filter((other) => other !== domain).map(load);
  const fromTheRightDomain = (key: string) =>
    others.some((other) => other.present[key] === present[key] && other.standard[key] === standardArabic[key]);
  const replaced = keys.filter(
    (key) => own[key] !== present[key] && standardArabic[key] === standard[key] && !fromTheRightDomain(key),
  );
  expect(replaced.map((key) => `${key}: ${present[key]} -> ${standard[key]}`)).toEqual([]);
});

test("a plural family has the same variants as the present text", () => {
  const variant = /_(?:zero|one|two|few|many|other)$/u;
  const families = new Set(Object.keys(standardArabic).filter((key) => variant.test(key)).map((key) => key.replace(variant, "")));
  const missing = Object.keys(present).filter(
    (key) => variant.test(key) && families.has(key.replace(variant, "")) && !(key in standardArabic),
  );
  expect(missing).toEqual([]);
});

// The accusative noun after a count is right for 11 to 99 only, so the family needs its own form for the hundreds.
test("a counted noun has the form of the hundreds, except where a count stays below 100", () => {
  const BELOW_100 = ["ShowDaysLeft_other", "NetworkDaysRun_other", "NetworkFree_other"];
  const accusative = Object.keys(standardArabic).filter(
    (key) => key.endsWith("_other") && /\{n\} \p{L}+ًا/u.test(standardArabic[key]),
  );
  expect(accusative.sort()).toEqual(BELOW_100.sort());
  const added = Object.keys(standardArabic).filter((key) => !(key in present) && !(key in notificationsWithheldAr));
  expect(added.length).toBeGreaterThan(0);
  for (const key of added) {
    const other = key.replace(/_many$/u, "_other");
    expect(other, key).not.toBe(key);
    expect(placeholders(standardArabic[key]), key).toEqual(placeholders(present[other]));
    expect(placeholders(standardArabic[other]), other).toEqual(placeholders(present[other]));
    expect(colloquialWords(standardArabic[other]), other).toEqual([]);
  }
});

const say = (locale: "ar" | "en", texts: Texts) => ({ locale, t: (key: string) => texts[key] ?? key });
test.each([
  [2, "يومان", "يومين", "2 days"],
  [5, "5 أيام", "5 أيام", "5 days"],
  [11, "11 يومًا", "11 يوم", "11 days"],
  [99, "99 يومًا", "99 يوم", "99 days"],
  [100, "100 يوم", "100 يوم", "100 days"],
  [102, "102 يوم", "102 يوم", "102 days"],
  [103, "103 أيام", "103 أيام", "103 days"],
  [111, "111 يومًا", "111 يوم", "111 days"],
])("%i days on the lot", (days, standard, jordanian, english) => {
  expect(counted(say("ar", { ...present, ...standardArabic }), "LotDays", days)).toBe(standard);
  expect(counted(say("ar", present), "LotDays", days)).toBe(jordanian);
  expect(counted(say("en", dictionaries.en), "LotDays", days)).toBe(english);
});

test.each([
  ["QuoAge", "أُعدّ منذ 20 يومًا", "انعمل من 20 يوم"],
  ["QuoAsked", "طُلب منذ 20 يومًا", "انطلب من 20 يوم"],
  ["QuoSaved", "آخر حفظ منذ 20 يومًا", "آخر حفظ من 20 يوم"],
  ["BooksWaiting", "20 طلبًا ينتظر قرارك", "20 طلب ناطر قرارك"],
  ["BooksTodoCheques", "20 شيكًا موعده خلال أسبوع", "20 شيك موعده خلال أسبوع"],
  ["BillPeople", "20 شخصًا", "20 شخص"],
  ["SetSocReadySum", "20 ردًا، بالتناوب", "20 ردود، بالدور"],
])("%s counts 20 with the accusative in standard Arabic only", (family, standard, jordanian) => {
  expect(counted(say("ar", { ...present, ...standardArabic }), family, 20)).toBe(standard);
  expect(counted(say("ar", present), family, 20)).toBe(jordanian);
});

test("every colloquial text of the present dictionaries has a standard one", () => {
  const missing = Object.entries(present).filter(([key, text]) => colloquialWords(text).length && !(key in standardArabic));
  expect(missing.map(([key, text]) => `${key}: ${text}`)).toEqual([]);
});

test("the word list finds colloquial words and leaves formal ones alone", () => {
  expect(colloquialWords("شو بدك تعمل هلأ؟ لسّا ما بتقدر، واللي عم ينحفظ بيضل")).toEqual(["شو", "بدك", "هلأ", "لسا", "بتقدر", "واللي", "عم", "بيضل"]);
  expect(colloquialWords("تمّ الحفظ بنجاح بتاريخ اليوم، بينما بيانات العميل بنفسها عمّا سبق وحدة بيع بين البنود")).toEqual([]);
});
