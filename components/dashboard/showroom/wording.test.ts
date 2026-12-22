import { describe, expect, test } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { carShapeFor } from "./CarShape";
import { carName, counted, headlineParts, heroSentences, type MonthCount, type Wording } from "./wording";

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
  return `${headlineParts(sold).map((part) => part.text).join("")} ${comparison}`;
}

describe("the headline", () => {
  test.each([
    [0, 7, "لم تبع أي سيارة هذا الشهر بعد. سبع سيارات تفصلك عن نوفمبر."],
    [1, 7, "بعت سيارة واحدة هذا الشهر. ست سيارات تفصلك عن نوفمبر."],
    [2, 4, "بعت سيارتين هذا الشهر. سيارتان تفصلانك عن نوفمبر."],
    [3, 4, "بعت ثلاث سيارات هذا الشهر. سيارة واحدة تفصلك عن نوفمبر."],
    [10, 21, "بعت عشر سيارات هذا الشهر. 11 سيارة تفصلك عن نوفمبر."],
    [11, 11, "بعت 11 سيارة هذا الشهر. وصلت إلى عدد سيارات نوفمبر."],
    [102, 99, "بعت 102 سيارة هذا الشهر. ثلاث سيارات فوق نوفمبر."],
    [5, 0, "بعت خمس سيارات هذا الشهر. لم تُبع أي سيارة في نوفمبر."],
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
  [2, "يومان"],
  [3, "3 أيام"],
  [11, "11 يومًا"],
  [100, "100 يوم"],
])("Arabic waiting days agree with %i", (days, expected) => {
  expect(counted(wording("ar"), "ShowDays", days)).toBe(expected);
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
