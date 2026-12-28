import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";
import { getLocalizedErrorMessage } from "@/lib/errors";
import { getDictionary } from "./dictionaries";

/** SCRUM-1298: the refusal reads in both languages, with both currencies filled in. */
describe("SCRUM-1298 a drawer amount written in another currency, in English and Arabic", () => {
  const refusal = new ConvexError({
    code: "CASH_DRAWER_CURRENCY_NOT_AS_ENTERED",
    message: "raw english",
    enteredCurrency: "USD",
    currentCurrency: "JOD",
  });
  const said = (locale: "en" | "ar") => {
    const words = getDictionary(locale) as Record<string, string>;
    return getLocalizedErrorMessage(refusal, (key) => words[key] ?? key);
  };

  test("English is the text the server throws", () => {
    // convex/cashDrawerCurrency.scrum1298.test.ts pins the same sentence on the server.
    expect(said("en")).toBe(
      "This amount was written in USD, but the cash drawer would open in JOD. Nothing was saved. Check the currency, then write the amount again.",
    );
  });

  test("Arabic", () => {
    expect(said("ar")).toBe(
      "كُتب هذا المبلغ بعملة USD، لكن الصندوق سيُفتح بعملة JOD. لم يُحفظ أي شيء. تأكد من العملة ثم اكتب المبلغ من جديد.",
    );
  });
});
