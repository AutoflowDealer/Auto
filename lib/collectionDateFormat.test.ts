import { afterEach, describe, expect, test, vi } from "vitest";

const ORIGINAL_TZ = process.env.TZ;

afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
  vi.resetModules();
});

// The formatters are built when the module loads, so the zone is pinned first and the module imported after.
async function loadIn(tz: string) {
  process.env.TZ = tz;
  vi.resetModules();
  return import("./collectionDateFormat");
}

const JUNE_10_UTC_MIDNIGHT = Date.UTC(2026, 5, 10);

describe("formatCollectionDate", () => {
  test("a UTC-midnight calendar date stays on its day in a zone behind UTC", async () => {
    const { formatCollectionDate } = await loadIn("America/New_York");
    expect(formatCollectionDate(JUNE_10_UTC_MIDNIGHT, "en", "calendar")).toBe("Jun 10, 2026");
  });

  test("an instant is shown in the viewer's zone, so the same value lands on the previous day behind UTC", async () => {
    const { formatCollectionDate } = await loadIn("America/New_York");
    expect(formatCollectionDate(JUNE_10_UTC_MIDNIGHT, "en", "instant")).toBe("Jun 9, 2026");
  });

  test("Arabic output keeps Western numerals and the Gregorian calendar", async () => {
    const { formatCollectionDate } = await loadIn("America/New_York");
    expect(formatCollectionDate(JUNE_10_UTC_MIDNIGHT, "ar", "calendar")).toMatch(/^[^٠-٩]*10[^٠-٩]*2026[^٠-٩]*$/);
  });
});
