import { describe, expect, test } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { carShapeFor } from "@/components/page-kit/CarShape";
import { headlineParts } from "@/components/page-kit/StatusPanel";
import { carName, counted, heroSentences, type MonthCount, type Wording } from "./wording";

function wording(locale: "ar" | "en"): Wording {
  const texts: Partial<Record<string, string>> = dictionaries[locale];
  return { locale, t: (key) => texts[key] ?? key };
}

function hero(locale: "ar" | "en", current: number | MonthCount, previous: number | MonthCount) {
  const whole = (count: number | MonthCount) => (typeof count === "number" ? { count, complete: true } : count);
  const { sold, comparison } = heroSentences(wording(locale), {
    current: whole(current),
    previous: whole(previous),
    previousMonth: locale === "ar" ? "نوفمبر" : "November",
  });
  return headlineParts(`${sold} ${comparison}`).map((part) => part.text).join("");
}

describe("the headline", () => {
  test.each([
    [0, 0, "ما بعت أي سيارة هالشهر لسا. كل سيارة بتبيعها بتبيّن هون."],
    [0, 7, "ما بعت أي سيارة هالشهر لسا. سبع سيارات بتفصلك عن نوفمبر."],
    [1, 7, "بعت سيارة وحدة هالشهر. ست سيارات بتفصلك عن نوفمبر."],
    [2, 4, "بعت سيارتين هالشهر. سيارتين بيفصلوك عن نوفمبر."],
    [3, 4, "بعت ثلاث سيارات هالشهر. سيارة وحدة بتفصلك عن نوفمبر."],
    [10, 21, "بعت عشر سيارات هالشهر. 11 سيارة بتفصلك عن نوفمبر."],
    [11, 11, "بعت 11 سيارة هالشهر. وصلت لعدد سيارات نوفمبر."],
    [102, 99, "بعت 102 سيارة هالشهر. زيادة ثلاث سيارات عن نوفمبر."],
    [5, 0, "بعت خمس سيارات هالشهر. ما انباعت أي سيارة بشهر نوفمبر."],
  ])("Arabic: %i sold after %i", (current, previous, expected) => {
    expect(hero("ar", current, previous)).toBe(expected);
  });

  test.each([
    [0, 1, "You have not sold a car this month yet. One car would match November."],
    [0, 7, "You have not sold a car this month yet. Seven cars would match November."],
    [1, 7, "You sold one car this month. Six more would match November."],
    [6, 7, "You sold six cars this month. One more would match November."],
    [7, 7, "You sold seven cars this month. You are level with November."],
    [8, 7, "You sold eight cars this month. That is one more than November."],
    [12, 7, "You sold 12 cars this month. That is five more than November."],
    [2, 0, "You sold two cars this month. No cars were sold in November."],
  ])("English: %i sold after %i", (current, previous, expected) => {
    expect(hero("en", current, previous)).toBe(expected);
  });

  test("a capped month is worded as a floor and never compared", () => {
    expect(hero("en", { count: 200, complete: false }, 7)).toBe(
      "You sold more than 200 cars this month. The list is too long to compare the two months here.",
    );
    expect(hero("en", 5, { count: 200, complete: false })).toBe(
      "You sold five cars this month. The list is too long to compare the two months here.",
    );
  });
});

test.each([
  [1, "يوم واحد"],
  [2, "يومين"],
  [3, "3 أيام"],
  [11, "11 يوم"],
  [100, "100 يوم"],
])("Arabic waiting days agree with %i", (days, expected) => {
  expect(counted(wording("ar"), "ShowDays", days)).toBe(expected);
});

test.each([
  [1, "ضل يوم واحد ويخلص الشهر", "مهتم واحد من أصل 40 بده متابعة"],
  [2, "ضل يومين ويخلص الشهر", "مهتمين اثنين من أصل 40 بدهم متابعة"],
  [9, "ضل 9 أيام ويخلص الشهر", "9 مهتمين من أصل 40 بدهم متابعة"],
  [16, "ضل 16 يوم ويخلص الشهر", "16 من أصل 40 مهتم بدهم متابعة"],
])("Arabic days left and quiet leads agree with %i", (count, daysLeft, quiet) => {
  expect(counted(wording("ar"), "ShowDaysLeft", count)).toBe(daysLeft);
  expect(counted(wording("ar"), "ShowQuiet", count, { total: 40 })).toBe(quiet);
});

// The row lists deals where nobody here has recorded the company's payout (lib/deals/applicationReason.ts):
// the company may have paid already, so the words say "not confirmed", never "not paid".
test.each([
  [1, "دفعة التمويل لسا مش مؤكّدة لصفقة وحدة", "Finance payout not confirmed yet on one deal"],
  [2, "دفعات التمويل لسا مش مؤكّدة لصفقتين", "Finance payout not confirmed yet on 2 deals"],
  [5, "دفعات التمويل لسا مش مؤكّدة لـ 5 صفقات", "Finance payout not confirmed yet on 5 deals"],
  [12, "دفعات التمويل لسا مش مؤكّدة لـ 12 صفقة", "Finance payout not confirmed yet on 12 deals"],
])("a payout nobody recorded is called unconfirmed, for %i", (count, ar, en) => {
  expect(counted(wording("ar"), "ShowPayouts", count)).toBe(ar);
  expect(counted(wording("en"), "ShowPayouts", count)).toBe(en);
});

test("the line under a car says the same as its row", () => {
  expect(wording("ar").t("ShowFinancePending")).toBe("دفعة التمويل مش مؤكّدة");
  expect(wording("en").t("ShowFinancePending")).toBe("Payout not confirmed");
});

// The rule reads when the lead's record was last updated (lib/leads/staleLead.ts), and linking a car from the social
// inbox does not update it: so the words speak of the record. Past the reading limit the title stands alone.
test("Arabic says why the leads are on the list", () => {
  const since = (count: number) => counted(wording("ar"), "ShowQuietSince", count, { days: "67 يوم" });
  expect(since(1)).toBe("ما تحدّثت بياناته من 67 يوم");
  for (const count of [2, 5, 16]) expect(since(count)).toBe("ما تحدّثت بياناتهم من أسبوع أو أكثر، والأقدم من 67 يوم");
  expect([1, 2, 5, 16].map((count) => counted(wording("ar"), "ShowQuietAtLeast", count))).toEqual([
    "مهتم واحد على الأقل ما تحدّثت بياناته من أسبوع أو أكثر",
    "مهتمين اثنين على الأقل ما تحدّثت بياناتهم من أسبوع أو أكثر",
    "5 مهتمين على الأقل ما تحدّثت بياناتهم من أسبوع أو أكثر",
    "16 مهتم على الأقل ما تحدّثت بياناتهم من أسبوع أو أكثر",
  ]);
});

test("every showroom text exists in both languages, plural forms aside", () => {
  const keys = (locale: "ar" | "en") =>
    new Set(
      Object.keys(dictionaries[locale])
        .filter((key) => key.startsWith("Show"))
        .map((key) => key.replace(/_(zero|one|two|few|many)$/, "_other")),
    );
  expect([...keys("ar")].sort()).toEqual([...keys("en")].sort());
});

test("a model keeps one silhouette however it is typed, and an unnamed car gets the plain one", () => {
  expect(carShapeFor({ make: "Changan", model: " NANOBOX " })).toBe(carShapeFor({ make: "Changan", model: "NanoBox" }));
  for (const car of [null, undefined, { make: "", model: " " }]) expect(carShapeFor(car)).toBe("mini");
  const models = ["corolla", "camry", "sportage", "elantra", "tucson", "sonata", "civic", "seal", "dolphin"];
  expect(new Set(models.map((model) => carShapeFor({ make: "", model }))).size).toBe(3);
});

test("a car with no recorded name is called unknown, not left blank", () => {
  const { t } = wording("en");
  expect(carName(null, t, "sentence")).toBe(t("UnknownVehicle"));
  expect(carName({ make: "Changan", model: " ", year: 2025 }, t, "short")).toBe("Changan");
  expect(carName({ make: "Changan", model: "E-Star", year: 2025 }, t, "full")).toBe("Changan E-Star 2025");
});
