/** The journal through its real address (SCRUM-1207): what it says, what it never says, and who sees what. */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { en } from "../__fixtures__/manualJournalScreenKit";
import {
  askedFor, december, ENTRIES, ENTRY, entry, manualEntry, MOVES, move, opened, ORG_CURRENCY, pageOf, PERIODS, server, twoSides, usualDay,
} from "./__fixtures__/booksServer";
import { openEntry, openPart, page, press, pressNamed, theWindow, type, windowGone, words } from "./__fixtures__/openBooks";

vi.mock("convex/react", async () => (await import("./__fixtures__/booksServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/journal",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));

beforeEach(() => {
  usualDay();
  vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "autoflow-locale" ? "en" : null), setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const entryRows = () => screen.queryAllByTestId("journal-entry-row");
const moveRows = () => screen.queryAllByTestId("move-row").map(words);
const openMoves = () => pressNamed(en.JourMoves);

describe("the entries", () => {
  test("a closed row says what happened, and its debit and credit are asked for once it is opened", async () => {
    await openPart("journal");
    expect(words(entryRows()[0])).toContain("Sale completed");
    expect(words(page())).toContain("22 December 2026");
    expect(words(page())).not.toMatch(/316\.854|raw-id/);
    expect(askedFor(ENTRY)).toEqual([]);

    const row = openEntry("je-sale");
    await within(row).findByRole("table");
    expect(askedFor(ENTRY)[0]).toEqual({ orgId: "org-a", journalEntryId: "je-sale" });
    expect(within(row).getAllByTestId("line-debit").map(words)[0]).toMatch(/^JOD 316\.854$/);
    expect(within(row).getAllByTestId("line-credit").map(words)[1]).toMatch(/^JOD 316\.854$/);
  });

  test("nothing found is said only when the list has ended", async () => {
    server.answers[ENTRIES] = pageOf([], "LoadingFirstPage");
    const { changed } = await openPart("journal");
    expect(words(page())).not.toContain(en.JourNoEntries);

    changed(() => { server.answers[ENTRIES] = pageOf([], "CanLoadMore"); });
    expect(words(page())).toContain(en.JourKeepLooking);
    expect(words(page())).not.toContain(en.JourNoEntries);
    expect(words(page())).not.toContain(en.JourAllShown);
    press("gl-load-more-btn");
    expect(server.loadMore).toHaveBeenCalledExactlyOnceWith(50);

    changed(() => { server.answers[ENTRIES] = pageOf([], "Exhausted"); });
    expect(words(page())).toContain(en.JourNoEntries);
    expect(words(page())).toContain(en.JourNoneYet);
  });

  test("each day stands once, the newest first, though a period's entries come in the order they were written", async () => {
    const written = (id: string, day: number) => entry({ _id: id, journalNumber: id, accountingDate: december(day) });
    const first = [written("first", 20), written("dated ahead", 21), written("last", 20)];
    const days = () =>
      [...page().querySelectorAll("section")].map((day) => [
        words(day.querySelector("h2")!),
        ...within(day).getAllByTestId("journal-entry-row").map((row) => /first|dated ahead|last|later|newest/.exec(words(row))?.[0]),
      ]);
    server.answers[ENTRIES] = pageOf(first, "CanLoadMore");
    const { changed } = await openPart("journal");
    expect(days()).toEqual([["21 December 2026", "dated ahead"], ["20 December 2026", "first", "last"]]);

    // More of the list can belong to a day that is already on the page, or to a newer one.
    changed(() => { server.answers[ENTRIES] = pageOf([...first, written("later", 20), written("newest", 22)]); });
    expect(days()).toEqual([
      ["22 December 2026", "newest"], ["21 December 2026", "dated ahead"], ["20 December 2026", "first", "last", "later"],
    ]);
    // React says so when two days carry one key.
    expect(vi.mocked(console.error).mock.calls.flat().join(" ")).not.toContain("same key");
  });

  test("a list that has more behind it is neither counted nor called whole", async () => {
    server.answers[ENTRIES] = pageOf([entry(), manualEntry()], "CanLoadMore");
    await openPart("journal");
    expect(screen.queryByTestId("gl-all-loaded")).toBeNull();
    // The two rows, their days and their numbers are the only figures on the page.
    const left = words(page()).replace(/JE-000\d{3}|\d+ December 2026/g, "");
    expect(left).not.toMatch(/\d/);
  });

  test("entries that could not be read say so, are never called none, and are read again on request", async () => {
    server.answers[ENTRIES] = new Error("synthetic");
    await openPart("journal");
    expect(words(screen.getByRole("alert"))).toContain(en.JourEntriesUnread);
    expect(words(page())).not.toContain(en.JourNoEntries);
    expect(screen.getByTestId("gl-period-filter")).toBeTruthy();

    server.answers[ENTRIES] = pageOf([entry()]);
    pressNamed(en.WorkRetry);
    expect(entryRows()).toHaveLength(1);
  });

  test("the periods that could not be read take only the choice away, not the entries", async () => {
    server.answers[PERIODS] = new Error("synthetic");
    await openPart("journal");
    expect(words(screen.getByRole("alert"))).toContain(en.JourFiltersUnread);
    expect(entryRows()).toHaveLength(2);
  });

  test("an entry that could not be read says so inside its row, and shows no amount", async () => {
    server.answers[ENTRY] = new Error("synthetic");
    await openPart("journal");
    const row = openEntry("je-sale");
    expect(words(await within(row).findByRole("alert"))).toContain(en.JourEntryUnread);
    expect(within(row).queryByTestId("line-debit")).toBeNull();
    expect(entryRows()).toHaveLength(2);
  });

  test("an entry that was reversed says so before it is opened", async () => {
    server.answers[ENTRIES] = pageOf([entry({ status: "REVERSED" })]);
    await openPart("journal");
    expect(words(entryRows()[0])).toContain("Reversed");
  });
});

describe("what came in and went out", () => {
  test("a dinar keeps its three places when the stored symbol is no currency code", async () => {
    await openPart("journal");
    openMoves();
    expect(moveRows()[0]).toContain("Walk-in receipt");
    expect(moveRows()[0]).toMatch(/\+316\.854 JOD$/);
    expect(moveRows()[1]).toMatch(/-45 JOD$/);
    expect(words(page())).not.toContain("د.أ");
  });

  test("nothing is added up: the list is cut, and the server sends no total", async () => {
    server.answers[MOVES] = pageOf([move(), move({ _id: "move-2", type: "OUT", amount: 45 })], "CanLoadMore");
    await openPart("journal");
    openMoves();
    // 316.854 and 45 make 361.854 together, and 271.854 apart.
    expect(words(page())).not.toMatch(/361|271|total/i);
    expect(words(page()).match(/[\d.]+ JOD/g)).toEqual(["316.854 JOD", "45 JOD"]);
    press("moves-load-more-btn");
    expect(server.loadMore).toHaveBeenCalledExactlyOnceWith(100);
  });

  test("an accountant, who may not read the settings, gets the currency the books post in", async () => {
    expect(server.permissions).not.toContain("view:settings");
    server.answers[ORG_CURRENCY] = "USD";
    await openPart("journal");
    openMoves();
    expect(askedFor(ORG_CURRENCY)[0]).toEqual({ orgId: "org-a" });
    expect(moveRows()[1]).toMatch(/-45 USD$/);
    expect(words(page())).not.toContain("JOD");
  });

  test("while the currency is being read, no amount is shown, and once it failed the list says so", async () => {
    server.answers[ORG_CURRENCY] = undefined;
    const { changed } = await openPart("journal");
    openMoves();
    expect(moveRows()).toHaveLength(2);
    expect(words(page())).not.toContain("316");

    changed(() => { server.answers[ORG_CURRENCY] = new Error("synthetic"); });
    expect(words(screen.getByRole("alert"))).toContain(en.JourMovesUnread);
    expect(words(page())).not.toContain("316");
  });

  test("nothing came in or went out is said only when the list was read to its end", async () => {
    server.answers[MOVES] = undefined;
    const { changed } = await openPart("journal");
    openMoves();
    expect(words(page())).not.toContain(en.JourNoMoves);
    changed(() => { server.answers[MOVES] = pageOf([], "CanLoadMore"); });
    expect(words(page())).not.toContain(en.JourNoMoves);
    changed(() => { server.answers[MOVES] = new Error("synthetic"); });
    expect(words(screen.getByRole("alert"))).toContain(en.JourMovesUnread);
    expect(words(page())).not.toContain(en.JourNoMoves);
    server.answers[MOVES] = pageOf([]);
    pressNamed(en.WorkRetry);
    expect(words(page())).toContain(en.JourNoMoves);
  });
});

describe("who sees what", () => {
  test("without the permission for cost no entry is asked for, and the page says why", async () => {
    server.permissions = ["view:finance"];
    await openPart("journal");
    expect(askedFor(ENTRIES)).toEqual([]);
    expect(words(page())).toContain(en.JourNoCost);
    expect(words(page())).toContain(en.JourNoCarPurchases);
    expect(screen.queryByRole("button", { name: en.JourEntries })).toBeNull();
    expect(moveRows()).toHaveLength(2);
  });

  test("the way to the manual entries, and asking to reverse one, are for those who may write them", async () => {
    server.permissions = ["view:finance", "view:cost_price"];
    const { changed } = await openPart("journal");
    const row = openEntry("je-manual");
    await within(row).findByRole("table");
    expect(screen.queryByRole("link", { name: en.JourManualLink })).toBeNull();
    expect(screen.queryByTestId("request-manual-reversal-btn")).toBeNull();

    changed(() => { server.permissions = ["view:finance", "view:cost_price", "manage:finance"]; });
    expect(screen.getByRole("link", { name: en.JourManualLink }).getAttribute("href")).toBe("/org-a/accounting/manual");
    expect(screen.getByTestId("request-manual-reversal-btn")).toBeTruthy();
  });
});

describe("asking to reverse a manual entry", () => {
  const openAsk = async () => {
    const view = await openPart("journal");
    const row = openEntry("je-manual");
    await within(row).findByRole("table");
    press("request-manual-reversal-btn", row);
    type("reversal-date", "2026-12-23");
    type("reversal-reason", "Wrong month");
    return view;
  };
  const submit = () => press("submit-reversal-request-btn");

  test("only an entry that a person wrote can be asked for", async () => {
    await openPart("journal");
    const row = openEntry("je-sale");
    await within(row).findByRole("table");
    expect(within(row).queryByTestId("request-manual-reversal-btn")).toBeNull();
  });

  test("what was typed outlives a list that failed and came back, and is then sent", async () => {
    const { changed } = await openAsk();
    changed(() => { server.answers[ENTRIES] = new Error("synthetic"); });
    changed(() => { server.answers[ENTRIES] = pageOf([manualEntry()]); });
    submit();
    await windowGone();
    expect(server.sent).toEqual([{
      name: "manualJournalReversal:requestManualJournalReversal",
      args: {
        orgId: "org-a", journalEntryId: "je-manual", reversalDate: Date.UTC(2026, 11, 23), reason: "Wrong month",
        idempotencyKey: expect.any(String),
      },
    }]);
  });

  test("an entry that was reversed meanwhile is sent nothing", async () => {
    const { changed } = await openAsk();
    changed(() => { server.answers[ENTRY] = () => opened({ ...manualEntry(), status: "REVERSED" }, twoSides()); });
    submit();
    expect(words(theWindow())).toContain(en.JourAskMoved);
    expect(server.sent).toEqual([]);
  });

  test("an entry that can no longer be read is sent nothing, and once it is read again what was typed is sent", async () => {
    const { changed } = await openAsk();
    const was = server.answers[ENTRY];
    changed(() => { server.answers[ENTRY] = new Error("synthetic"); });
    submit();
    expect(server.sent).toEqual([]);
    expect(words(within(theWindow()!).getByRole("alert"))).toContain(en.JourUnchecked);

    server.answers[ENTRY] = was;
    pressNamed(en.WorkRetry, theWindow()!);
    submit();
    await windowGone();
    expect(server.sent.map(({ args }) => args.reason)).toEqual(["Wrong month"]);
  });

  test("the window closes when the permission is taken away", async () => {
    const { changed } = await openAsk();
    changed(() => { server.permissions = server.permissions.filter((one) => one !== "manage:finance"); });
    await waitFor(() => expect(theWindow()).toBeNull());
    expect(server.sent).toEqual([]);
  });
});
