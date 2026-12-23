import { describe, expect, it } from "vitest";
import { formatChequeFace } from "./reviewedCheque";

describe("formatChequeFace (SCRUM-974): what is shown is the exact integer that is sent", () => {
  it.each([
    [9007199254740991, "USD", "90,071,992,547,409.91\u00a0USD"],
    [9007199254740991, "JOD", "9,007,199,254,740.991\u00a0JOD"],
    [20_000_000, "JOD", "20,000\u00a0JOD"],
    // Not in the application's currency table: still a figure, never a dash.
    [1250, "CHF", "12.50\u00a0CHF"],
  ])("shows %i minor units of %s", (amountMinor, currency, text) => {
    expect(formatChequeFace({ amountMinor, currency }, "en")).toBe(text);
  });
});
