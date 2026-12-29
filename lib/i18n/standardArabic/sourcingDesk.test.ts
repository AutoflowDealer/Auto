import { describe, expect, test } from "vitest";
import { counted } from "@/components/dashboard/showroom/wording";
import { dictionaries } from "../dictionaries";
import { sourcingDeskAr, sourcingDeskEn } from "../domains/sourcingDesk";
import { sourcingDeskStandard } from "./sourcingDesk";

type Texts = Readonly<Record<string, string>>;
const standard: Texts = { ...dictionaries.ar, ...sourcingDeskStandard };
const say = (texts: Texts) => ({ locale: "ar" as const, t: (key: string) => texts[key] ?? key });

/** Each counted text of the special orders page: its noun after 11 to 99, and after a hundred. */
const NOUNS = [
  ["OrdHeadPay", "دفعةً", "دفعة"],
  ["OrdHeadPayFirst", "دفعةً", "دفعة"],
  ["OrdHeadCustomer", "سيارةً", "سيارة"],
  ["OrdHeadComing", "سيارةً", "سيارة"],
  ["OrdDays", "يومًا", "يوم"],
  ["OrdCars", "سيارةً", "سيارة"],
  ["OrdAccounts", "حسابًا", "حساب"],
] as const;

test("every counted text of the page is in the list", () => {
  const families = Object.keys(sourcingDeskAr).filter((key) => key.endsWith("_other")).map((key) => key.slice(0, -"_other".length));
  expect(families.sort()).toEqual(NOUNS.map(([family]) => family).sort());
});

describe.each(NOUNS)("%s", (family, many, hundred) => {
  test.each([
    [11, many],
    [99, many],
    [100, hundred],
    [101, hundred],
    [102, hundred],
  ])("counts %i in Standard Arabic", (count, noun) => {
    const [, said] = /(\d+ [\p{L}\p{M}]+)/u.exec(counted(say(standard), family, count)) ?? [];
    expect(said).toBe(`${count} ${noun}`);
  });

  test("11 to 99 read as before in Jordanian and English", () => {
    for (const texts of [sourcingDeskAr, sourcingDeskEn] as Texts[]) expect(texts[`${family}_many`]).toBe(texts[`${family}_other`]);
  });
});
