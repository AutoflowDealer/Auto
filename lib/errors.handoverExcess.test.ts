import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { getLocalizedErrorMessage } from "./errors";

describe("SCRUM-1202 handover refusal for an approval the close cannot post", () => {
  it("resolves to its English and Arabic text", async () => {
    const { dictionaries } = await import("./i18n/dictionaries");
    const error = new ConvexError({ code: "HANDOVER_APPROVAL_FIGURES_UNPOSTABLE", message: "server text" });
    const localized = (locale: "en" | "ar") =>
      getLocalizedErrorMessage(error, (key) => (dictionaries[locale] as Record<string, string>)[key] ?? key);
    expect(localized("en")).toBe(
      "The approved figures on this deal need the accountant's review before the car can be handed over. Nothing has been changed.",
    );
    expect(localized("ar")).toBe("الأرقام المعتمدة في هذه الصفقة تحتاج إلى مراجعة المحاسب قبل تسليم السيارة. لم يتم تغيير أي شيء.");
  });
});
