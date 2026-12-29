/** What the partners page says, and what it does not say until it knows (SCRUM-1207). */
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PARTNER_PROFIT_DISTRIBUTION_UNAVAILABLE } from "@/convex/utils/partnerDistributionContainment";

const state = vi.hoisted(() => ({ locale: "en" as "en" | "ar" }));
vi.mock("convex/react", async () => (await import("./__fixtures__/partnersServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/partners",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import { askedFor, BOOKKEEPER, LOOKS_ONLY, NOW, server } from "../cash/__fixtures__/cashServer";
import { headline as headlineOf, lineOf, openPart, openRow, page, press, words } from "../cash/__fixtures__/openCash";
import {
  HISTORY, loadMore, page as cut, partner, PARTNERS, rana, SAMI, SAMI_MOVES, tx, UNCERTAIN, usualDay,
} from "./__fixtures__/partnersServer";

const headline = () => headlineOf("partners-status");
const buttons = (place: HTMLElement) => within(place).queryAllByRole("button").map((button) => words(button));

beforeEach(() => {
  state.locale = "en";
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => state.locale, setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  usualDay();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the sentence at the top", () => {
  test("says what the partners have in, when every share is certain", async () => {
    await openPart("partners");
    expect(headline()).toBe("The partners have 115,000 JOD in the business.");
    expect(words(lineOf("Sami"))).toContain("75,000 JOD");
    expect(words(lineOf("Rana"))).toContain("40,000 JOD");
  });

  test("names the only partner", async () => {
    server.answers[PARTNERS] = [partner({ balanceMinor: 316_854 })];
    await openPart("partners");
    expect(headline()).toBe("Sami has 316.854 JOD in the business.");
  });

  test("a share below zero is said to be below zero", async () => {
    server.answers[PARTNERS] = [partner({ balanceMinor: -250_500 })];
    await openPart("partners");
    expect(headline()).toBe("The share of Sami is below zero: -250.500 JOD.");
  });

  test("one share that is not certain leaves no sum anywhere", async () => {
    server.answers[PARTNERS] = [partner(), rana(UNCERTAIN)];
    await openPart("partners");
    expect(headline()).toBe("We are not certain of the share of Rana.");
    expect(words(page())).toContain("So we show no total.");
    expect(words(page())).not.toContain("115,000");
    expect(words(lineOf("Rana"))).toMatch(/Not certain.*Not known/);
    expect(words(lineOf("Rana"))).not.toMatch(/\d/);
  });

  test("a figure beside a status that is not VERIFIED is not shown either", async () => {
    server.answers[PARTNERS] = [partner({ balanceMinor: 5_000, balanceStatus: "UNAVAILABLE" })];
    await openPart("partners");
    expect(words(page())).not.toMatch(/\d (JOD|JD)/);
    expect(headline()).toBe("We are not certain of the share of Sami.");
  });

  test.each(["CanLoadMore", "LoadingMore"] as const)("while there are more partners no sum is said (%s)", async (status) => {
    server.answers[PARTNERS] = cut([partner(), rana()], status);
    await openPart("partners");
    expect(headline()).toBe("There are more partners than the list shows so far.");
    expect(words(page())).not.toContain("115,000");
    if (status === "LoadingMore") return;
    press(page(), "Show more partners");
    expect(loadMore).toHaveBeenCalledWith(75);
  });

  test("shares in two currencies are not added", async () => {
    server.answers[PARTNERS] = [partner(), rana({ currency: "USD" })];
    await openPart("partners");
    expect(headline()).toBe("We could not work out the total.");
  });

  test("a sum too long to be exact is not said", async () => {
    server.answers[PARTNERS] = [partner({ balanceMinor: Number.MAX_SAFE_INTEGER }), rana()];
    await openPart("partners");
    expect(headline()).toBe("We could not work out the total.");
  });

  test("while it reads, and when it fails, nobody is said to be missing", async () => {
    server.answers[PARTNERS] = undefined;
    const { changed } = await openPart("partners");
    expect(headline()).toBe("Checking what the partners have in");
    changed(() => { server.answers[PARTNERS] = new Error("offline"); });
    expect(headline()).toBe("We could not check the partners.");
    expect(words(page())).not.toMatch(/No partners/);
    server.answers[PARTNERS] = [partner()];
    press(page(), "Try again");
    expect(await screen.findByText(/in the business/)).toBeTruthy();
  });

  test("with no partners it offers to add one, but only to someone who records", async () => {
    server.answers[PARTNERS] = [];
    await openPart("partners");
    expect(headline()).toBe("No partners are recorded.");
    expect(screen.getAllByRole("button", { name: "Add a partner" })).toHaveLength(1);
    cleanup();
    server.permissions = LOOKS_ONLY;
    await openPart("partners");
    expect(screen.queryByRole("button", { name: "Add a partner" })).toBeNull();
  });
});

describe("one partner", () => {
  test("reads the movements only once the row is opened, and says them with what came before", async () => {
    await openPart("partners");
    expect(askedFor(HISTORY)).toEqual([]);
    const row = openRow("Sami");
    expect(askedFor(HISTORY)[0]).toEqual({ orgId: "org-a", partnerId: SAMI });
    expect(words(row)).toMatch(/Took out.*20 December.*Cash.*-5,000 JOD/);
    expect(words(row)).toMatch(/Put in.*3 December.*Bank transfer.*New lot.*10,000 JOD/);
    expect(words(row)).toMatch(/Before these movements ?70,000 JOD/);
    expect(words(row)).toMatch(/In now ?75,000 JOD/);
    expect(buttons(row)).toEqual(["Put money in", "Took money out"]);
  });

  test("profit shared out in the past was added to the share, as the server counts it", async () => {
    server.answers[PARTNERS] = [partner({ balanceMinor: 150_000 }), rana()];
    server.answers[HISTORY] = [tx("PROFIT_DISTRIBUTION", 50_000, 5), tx("CONTRIBUTION", 80_000, 3)];
    await openPart("partners");
    const row = words(openRow("Sami"));
    expect(row).toMatch(/Share of profit.*5 December.*Cash ?50 JOD/);
    expect(row).toMatch(/Before these movements ?20 JOD/);
  });

  test("the rows are one group, so the browser keeps one history open at a time", async () => {
    await openPart("partners");
    const rowOf = (name: string) => lineOf(name).closest("details")!;
    expect([rowOf("Sami").getAttribute("name"), rowOf("Rana").getAttribute("name")]).toEqual(["partners", "partners"]);
    openRow("Sami");
    expect(words(rowOf("Sami"))).toContain("Before these movements");
    openRow("Rana");
    // Chromium closes the first row and says so. jsdom does not close it, so the test does.
    rowOf("Sami").open = false;
    fireEvent(rowOf("Sami"), new Event("toggle"));
    expect(words(rowOf("Sami"))).not.toContain("Before these movements");
  });

  test.each([
    ["the share is not certain", [partner(UNCERTAIN)], SAMI_MOVES],
    ["the list and the movements do not match", [partner({ transactionCount: 3 })], SAMI_MOVES],
    ["one movement is in another currency", [partner()], [SAMI_MOVES[0]!, tx("CONTRIBUTION", 9_000, 2, { currency: "USD" })]],
  ])("does not say what came before them when %s", async (_, rows, moves) => {
    server.answers[PARTNERS] = rows;
    server.answers[HISTORY] = moves;
    await openPart("partners");
    expect(words(openRow("Sami"))).not.toContain("Before these movements");
  });

  test("a movement keeps the decimals of its own currency", async () => {
    server.answers[HISTORY] = [tx("CONTRIBUTION", 316_854, 2), tx("CONTRIBUTION", 31_685, 1, { currency: "USD" })];
    await openPart("partners");
    const row = words(openRow("Sami"));
    expect(row).toContain("316.854 JOD");
    expect(row).toContain("316.85 USD");
  });

  test("a share that is not certain says why, and offers nothing", async () => {
    server.answers[PARTNERS] = [partner(UNCERTAIN)];
    await openPart("partners");
    const row = openRow("Sami");
    expect(buttons(row)).toEqual([]);
    expect(words(row)).toContain("Nothing can be recorded for this partner until the accountant reviews it.");
    expect(words(row)).not.toContain("In now");
  });

  test("movements that are being read, or could not be read, are not said to be none", async () => {
    server.answers[HISTORY] = undefined;
    const { changed } = await openPart("partners");
    const row = openRow("Sami");
    expect(words(row)).toContain("Reading the movements");
    expect(words(row)).not.toContain("No movements");
    changed(() => { server.answers[HISTORY] = new Error("offline"); });
    expect(words(row)).toContain("We could not read the movements.");
    expect(words(row)).not.toContain("No movements");
    expect(words(row)).toMatch(/75,000 JOD/);
  });

  test("a long history starts with its newest movements and says that there are older ones", async () => {
    const many = Array.from({ length: 12 }, (_, index) => tx("CONTRIBUTION", 1_000 * (index + 1), 12 - index));
    server.answers[HISTORY] = many;
    server.answers[PARTNERS] = [partner({ transactionCount: 12, balanceMinor: 78_000 })];
    await openPart("partners");
    const row = openRow("Sami");
    expect(words(row)).not.toContain("12 JOD");
    press(row, "Show the older ones");
    expect(words(row)).toContain("12 JOD");
  });

  test("keeps the notes, and says that a balance is from before the upgrade", async () => {
    server.answers[PARTNERS] = [partner({ notes: "Silent partner", initialCapital: 4 })];
    await openPart("partners");
    const row = words(openRow("Sami"));
    expect(row).toContain("Silent partner");
    expect(row).toContain("Includes a balance from before the upgrade.");
  });
});

test("someone who only looks sees the shares and no way to change them", async () => {
  server.permissions = LOOKS_ONLY;
  await openPart("partners");
  expect(headline()).toBe("The partners have 115,000 JOD in the business.");
  expect(buttons(openRow("Sami"))).toEqual([]);
  expect(screen.queryByRole("button", { name: "Add a partner" })).toBeNull();
  expect(words(page())).toContain("You can look only.");
});

test.each(["en", "ar"] as const)("sharing out profit stays off, in the server's own words (%s)", async (locale) => {
  state.locale = locale;
  server.permissions = BOOKKEEPER;
  await openPart("partners");
  const row = openRow(locale === "ar" ? "توزيع الأرباح" : "Sharing out profit");
  expect(words(row)).toContain(PARTNER_PROFIT_DISTRIBUTION_UNAVAILABLE[locale]);
  expect(buttons(row)).toEqual([]);
});
