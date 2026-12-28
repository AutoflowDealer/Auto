/** The things we own through their real address (SCRUM-1207): what the page says, and what it never says. */
import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { en } from "../__fixtures__/manualJournalScreenKit";
import { askedFor, pageOf, server, SETTINGS } from "../journal/__fixtures__/booksServer";
import { openPart, page, pressNamed, words } from "../journal/__fixtures__/openBooks";
import { asset, assetRow, ASSETS, desk, event, HISTORY, old, openAsset, sold, threeMonths, usualEquipment } from "./__fixtures__/assetSamples";

vi.mock("convex/react", async () => (await import("../journal/__fixtures__/booksServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/assets",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));

beforeEach(() => {
  usualEquipment();
  vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "autoflow-locale" ? "en" : null), setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const top = () => words(page().querySelector('[aria-labelledby="assets-worth"]'));
const TOTAL = /is worth/;

describe("what it is all worth", () => {
  test("one sentence says it once the whole list is read, to the last fils", async () => {
    await openPart("assets");
    expect(top()).toContain("Our equipment is worth 3,916.854 JOD in the books.");
    expect(top()).toContain("It cost 5,316.854 JOD, and 1,400 JOD of that has come off so far.");
  });

  test("a list with more to load gives no total, and more can be asked for", async () => {
    server.answers[ASSETS] = pageOf([desk(), asset()], "CanLoadMore");
    const { changed } = await openPart("assets");
    expect(words(page())).not.toMatch(TOTAL);
    expect(top()).toContain("once the whole list is loaded");
    pressNamed(en.JourMore);
    expect(server.loadMore).toHaveBeenCalledExactlyOnceWith(100);

    changed(() => { server.answers[ASSETS] = pageOf([desk(), asset()], "LoadingMore"); });
    expect(words(page())).not.toMatch(TOTAL);
    changed(() => { server.answers[ASSETS] = pageOf([desk(), asset(), asset({ _id: "asset-3" as never })]); });
    expect(top()).toContain("worth 7,516.854 JOD");
  });

  test("two currencies are said one by one", async () => {
    server.answers[ASSETS] = pageOf([desk({ currency: "USD", costMinor: 120_050 }), asset()]);
    await openPart("assets");
    expect(top()).toContain("Our equipment is worth 1,200.50 USD and 3,600 JOD in the books.");
    expect(top()).toContain("It cost 1,200.50 USD, and nothing has come off yet.");
    expect(top()).toContain("It cost 5,000 JOD, and 1,400 JOD of that has come off so far.");
  });

  test("in Arabic, amounts that start with a currency code still read from the right", async () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
    server.answers[ASSETS] = pageOf([desk({ currency: "USD", costMinor: 120_050 }), asset()]);
    await openPart("assets");
    expect(document.getElementById("assets-worth")!.querySelector("bdi")!.textContent).toMatch(/^\u2067.*USD.*\u2069$/s);
  });

  test("an item that left the books is listed apart and not counted", async () => {
    server.answers[ASSETS] = pageOf([asset(), sold()]);
    await openPart("assets");
    expect(top()).toContain("worth 3,600 JOD");
    expect(words(screen.getByTestId("gone-assets"))).toContain("Delivery van");
    expect(words(screen.getByTestId("gone-assets"))).not.toContain("Workshop lift");
    expect(words(openAsset("asset-van"))).toMatch(/Left the books on\s*12 October 2026.*Received for it\s*4,250\.500 JOD/);
  });

  test("items without a book value are left out of the figure, and the page says how many", async () => {
    server.answers[ASSETS] = pageOf([asset(), old(), desk({ currency: undefined })]);
    await openPart("assets");
    expect(top()).toContain("worth 3,600 JOD");
    expect(top()).toContain("not counted here: 2");
  });

  test("with nothing that has a value, it gives no figure and no zero", async () => {
    server.answers[ASSETS] = pageOf([old()]);
    const { changed } = await openPart("assets");
    expect(top()).toContain("The books have no value for the items we still own.");
    changed(() => { server.answers[ASSETS] = pageOf([sold()]); });
    expect(top()).toContain("Everything recorded here has left the books.");
    expect(words(page())).not.toMatch(TOTAL);
  });
});

describe("the list", () => {
  test("a list that is still read says neither none nor a total", async () => {
    server.answers[ASSETS] = undefined;
    const { changed } = await openPart("assets");
    expect(words(page())).not.toMatch(/Nothing recorded|worth|\b0\b/);
    changed(() => { server.answers[ASSETS] = pageOf([], "CanLoadMore"); });
    expect(words(page())).not.toMatch(/Nothing recorded|is worth/);
    changed(() => { server.answers[ASSETS] = pageOf([]); });
    expect(words(page())).toContain("Nothing recorded");
  });

  test("a list that failed says so and is asked again", async () => {
    server.answers[ASSETS] = new Error("synthetic");
    await openPart("assets");
    expect(words(screen.getByRole("alert"))).toContain(en.OwnUnread);
    expect(words(page())).not.toMatch(/Nothing recorded|is worth/);
    server.answers[ASSETS] = pageOf([asset()]);
    pressNamed(en.WorkRetry);
    expect(top()).toContain("worth 3,600 JOD");
  });

  test("a row says when it was bought, the months left and its value", async () => {
    await openPart("assets");
    const row = words(assetRow("asset-lift"));
    expect(row).toContain("Workshop lift");
    expect(row).toContain("Bought 5 December 2024");
    expect(row).toContain("Months left in the books: 36 of 60");
    expect(row).toMatch(/3,600 JOD\s*of 5,000 JOD/);
    // No month has been written off yet: the server leaves the count out, and all of them are left.
    expect(words(assetRow("asset-desk"))).toContain("Months left in the books: 36 of 36");
    expect(askedFor(HISTORY)).toEqual([]);
  });

  test("an item whose value was lowered, or that is at its end, promises no more months", async () => {
    server.answers[ASSETS] = pageOf([asset({ status: "IMPAIRED" }), desk({ monthsDepreciated: 36, accumulatedDepreciationMinor: 316_854 })]);
    await openPart("assets");
    expect(words(assetRow("asset-lift"))).toContain("Value lowered");
    expect(words(assetRow("asset-lift"))).not.toContain("Months left");
    expect(words(assetRow("asset-desk"))).toContain("Nothing more comes off");
    expect(words(assetRow("asset-desk"))).toContain("0 JOD of 316.854 JOD");
  });

  test("an amount is in the item's own currency, whatever the dealership uses now", async () => {
    server.answers[SETTINGS] = { currency: "USD", currencySymbol: "$" };
    await openPart("assets");
    expect(words(page())).not.toMatch(/USD|\$/);
    expect(words(openAsset("asset-lift"))).toContain("5,000 JOD");
  });
});

describe("an opened item", () => {
  test("shows its figures, its notes and what happened to it", async () => {
    await openPart("assets");
    const row = words(openAsset("asset-lift"));
    for (const fact of [
      "Purchase price5,000 JOD", "Come off so far1,400 JOD", "Worth now3,600 JOD", "Worth at the end of its life1,500 JOD",
      "Its life, in months60", "Last month that came offNovember 2026",
    ]) expect(row).toContain(fact);
    expect(row).toMatch(/30 November 2026\s*Its monthly share came off\s*58\.333 JOD/);
    expect(row).toMatch(/5 December 2024\s*Bought\s*5,000 JOD/);
    expect(row).not.toContain("raw-user");
    expect(askedFor(HISTORY)).toEqual([{ orgId: "org-a", assetId: "asset-lift" }]);
    expect(words(openAsset("asset-desk"))).toContain("By the front door");
  });

  test("a long history starts with its newest six and can be shown whole", async () => {
    server.answers[HISTORY] = Array.from({ length: 8 }, (_, index) => event("DEPRECIATE", 1_000 * (index + 1), Date.UTC(2026, 10 - index, 28)));
    await openPart("assets");
    const row = openAsset("asset-lift");
    expect(row.querySelectorAll("[data-asset-event]")).toHaveLength(6);
    pressNamed("Show all 8", row);
    expect(row.querySelectorAll("[data-asset-event]")).toHaveLength(8);
  });

  test("a history that is still read is not called empty", async () => {
    server.answers[HISTORY] = undefined;
    const { changed } = await openPart("assets");
    expect(words(openAsset("asset-lift"))).not.toContain(en.OwnHistoryNone);
    changed(() => { server.answers[HISTORY] = []; });
    expect(words(assetRow("asset-lift"))).toContain(en.OwnHistoryNone);
  });

  test("a history that failed says so and is asked again", async () => {
    server.answers[HISTORY] = new Error("synthetic");
    await openPart("assets");
    const row = openAsset("asset-lift");
    expect(words(row)).toContain(en.OwnHistoryUnread);
    expect(words(row)).not.toContain(en.OwnHistoryNone);
    expect(words(row)).toContain("Worth now3,600 JOD");
    server.answers[HISTORY] = threeMonths();
    pressNamed(en.WorkRetry, row);
    expect(words(row)).toContain("Its monthly share came off");
  });

  test("an old record shows its price without a currency, and no value", async () => {
    server.answers[ASSETS] = pageOf([old()]);
    await openPart("assets");
    expect(words(assetRow("asset-old"))).toContain("No book value");
    const row = words(openAsset("asset-old"));
    expect(row).toContain("Purchase price1,250.5");
    expect(row).toContain(en.OwnOldRecord);
    // Its history is a separate read, and the sample one is in dinars.
    expect(row.split(en.OwnHistory)[0]).not.toMatch(/JOD|Worth now|Come off/);
  });
});
