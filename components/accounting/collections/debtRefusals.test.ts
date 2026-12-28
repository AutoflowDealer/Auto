/** SCRUM-1207: a refusal that the server only says in English is said in plain words, in both languages. */
import { readdirSync, readFileSync } from "node:fs";
import { ConvexError } from "convex/values";
import { expect, test } from "vitest";
import { accountingDuesAr, accountingDuesEn } from "@/lib/i18n/domains/accountingDues";
import { commonAr, commonEn } from "@/lib/i18n/domains/common";
import { debtActionErrorMessage } from "./collectionActionErrorMessage";
import { DEBT_REFUSALS } from "./debtRefusals";

const words = { en: { ...commonEn, ...accountingDuesEn }, ar: { ...commonAr, ...accountingDuesAr } };
const say = (locale: "en" | "ar", refusal: unknown) =>
  debtActionErrorMessage(refusal, locale, (key) => (words[locale] as Record<string, string>)[key] ?? key);

const server = ["convex/collections", "convex/utils"]
  .flatMap((folder) => readdirSync(folder).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts")).map((file) => `${folder}/${file}`))
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");

test.each(DEBT_REFUSALS)("the server still says: %s", (refusal, key) => {
  expect(server).toContain(refusal);
  // One that starts with a space comes after the name of a field.
  const whole = new ConvexError(refusal.replace(/^ /, "Cheque amount "));
  expect(say("en", whole)).toBe(accountingDuesEn[key]);
  expect(say("ar", whole)).toBe(accountingDuesAr[key]);
});

test.each([
  ["Payment amount cannot exceed the outstanding receivable amount.", "The amount is more than what is left on this debt. Nothing was recorded.", "المبلغ أكثر من الباقي على هالدين. ما تسجّل شي."],
  ["Total amount must be greater than 0.", "The amount has to be more than zero.", "لازم المبلغ يكون أكثر من صفر."],
  ["Payment date must be a finite timestamp in milliseconds.", "Choose a valid date. Nothing was recorded.", "اختار تاريخ صحيح. ما تسجّل شي."],
  ["A pending request of this type already exists.", "A request like this is already waiting for a decision.", "في طلب زي هاد ناطر قرار."],
])("%s", (refusal, en, ar) => {
  expect(say("en", new ConvexError(refusal))).toBe(en);
  expect(say("ar", new ConvexError(refusal))).toBe(ar);
});

test("a refusal nobody wrote words for stays as it was: its own text in English, the general one in Arabic", () => {
  const unknown = new ConvexError("Cheque vehicle does not match the receivable vehicle.");
  expect(say("en", unknown)).toBe("Cheque vehicle does not match the receivable vehicle.");
  expect(say("ar", unknown)).toBe(commonAr.UnexpectedError);
});
