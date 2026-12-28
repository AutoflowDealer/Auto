/** SCRUM-1207: a refusal that the server only says in English is said in plain words, in both languages. */
import { readdirSync, readFileSync } from "node:fs";
import { ConvexError } from "convex/values";
import { expect, test } from "vitest";
import { commonAr, commonEn } from "@/lib/i18n/domains/common";
import { expensesPageAr, expensesPageEn } from "@/lib/i18n/domains/expensesPage";
import { EXPENSE_REFUSALS, IN_THE_BOOKS, expenseRefusal } from "./expenseRefusals";

const words = { en: { ...commonEn, ...expensesPageEn }, ar: { ...commonAr, ...expensesPageAr } };
const say = (locale: "en" | "ar", refusal: unknown) =>
  expenseRefusal(refusal, (key) => (words[locale] as Record<string, string>)[key] ?? key);

const server = ["convex/expenses.ts", "convex/utils/costBearer.ts", ...readdirSync("convex/utils/expenses").map((file) => `convex/utils/expenses/${file}`)]
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");

test.each(EXPENSE_REFUSALS)("the server still says: %s", (refusal, key) => {
  expect(server).toContain(refusal);
  expect(say("en", new ConvexError(refusal))).toBe(expensesPageEn[key]);
  expect(say("ar", new ConvexError(refusal))).toBe(expensesPageAr[key]);
});

test("the server still answers a delete of something in the books with the sentence the window waits for", () => {
  expect(server).toContain(IN_THE_BOOKS);
});

test("a wait is said without its seconds", () => {
  expect(server).toContain("Rate limit exceeded. Try again in ${");
  expect(say("en", new ConvexError("Rate limit exceeded. Try again in 42s"))).toBe("Too many tries. Wait a minute and try again.");
  expect(say("ar", new ConvexError("Rate limit exceeded. Try again in 42s"))).toBe("محاولات كثيرة. استنّى دقيقة وجرّب كمان مرة.");
});

test("a coded refusal keeps its own words, and one nobody wrote words for stays as it was", () => {
  const coded = new ConvexError({ code: "SUPPLIER_COST_EXPENSE_REVERSAL_PILOT_DISABLED", message: "internal" });
  expect(say("ar", coded)).toBe(commonAr.ServerError_SUPPLIER_COST_EXPENSE_REVERSAL_PILOT_DISABLED);
  expect(say("en", new ConvexError("Something new."))).toBe("Something new.");
  // One code covers several refusals about a bank. What the code says, to choose a bank, does not help here.
  const fromBank = new ConvexError({ code: "EXPENSE_BANK_INVALID", message: "A cash or pending expense cannot name a bank account." });
  expect(say("en", fromBank)).toBe(expensesPageEn.SpendRefusedFromBank);
  expect(say("ar", fromBank)).toBe(expensesPageAr.SpendRefusedFromBank);
});
