/** The page that matches a bank statement, through its real address, over a synthetic server (SCRUM-1207). */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("convex/react", async () => (await import("../cash/__fixtures__/cashServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/match",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import { ACCOUNTANT, askedFor, LOOKS_ONLY, MAIN, NOW, server } from "../cash/__fixtures__/cashServer";
import { headline, openPart, openRow, page, panel, press, rowOf, words } from "../cash/__fixtures__/openCash";
import { chosen, CHOSEN, DEPOSIT, DONE, FEE, found, FOUND, LEFT_OUT, line, LINES, ours, RENT, RETURNS, usualStatement } from "./__fixtures__/matchServer";

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  usualStatement();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const main = () => document.querySelector<HTMLElement>("main")!;
const title = () => headline("match-status");
const buttons = (place: HTMLElement = main()) => within(place).queryAllByRole("button").map(words);
/** The buttons and links with the filled look: the page has one at most. */
const filled = () => [...main().querySelectorAll("button, a")].filter((one) => one.className.includes("bg-(--show-button)")).map(words);
describe("the statement", () => {
  test("says how many lines are left and where, how far it is, and offers the next one", async () => {
    await openPart("match");
    expect(title()).toBe("At Main account, three lines are left.");
    expect(words(panel("match-status"))).toContain("Your turn");
    expect(words(panel("match-status"))).toContain("1 of 5 matched");
    expect(filled()).toEqual(["Match the next line"]);
    expect(buttons()).toContain("Upload a statement");
    expect(askedFor(LINES)[0]).toEqual({ orgId: "org-a", bankAccountId: MAIN });
  });

  test("each line says what was found for it, in the bank's own currency", async () => {
    server.answers[CHOSEN] = chosen({ currency: "USD" });
    await openPart("match");
    expect(words(rowOf("Transfer out 7731"))).toMatch(/20 December ?Ours: Showroom rent, 19 December.*One found.*-3,500 USD/);
    expect(buttons(rowOf("Transfer out 7731"))).toEqual(["Same one, match it", "Skip it with a reason"]);
    expect(words(rowOf("Cash deposit"))).toMatch(/2 found.*15,000 USD/);
    expect(buttons(rowOf("Cash deposit"))).toEqual(["Choose one", "Skip it with a reason"]);
    expect(words(rowOf("Account fee"))).toMatch(/No movement of ours that is free to match has this amount near that day.*None found/);
    expect(buttons(rowOf("Account fee"))).toEqual(["Skip it with a reason"]);
  });

  test("the server returns five at most, so five are said to be five or more", async () => {
    const several = (count: number) => Array.from({ length: count }, (_, index) => ours(`j-${index}`, `Sale ${index}`));
    server.answers[FOUND] = [found(RENT, ...several(4)), found(DEPOSIT, ...several(7)), found(FEE)];
    await openPart("match");
    expect(words(rowOf("Transfer out 7731"))).toContain("4 found");
    expect(words(rowOf("Cash deposit"))).toContain("5 or more found");
  });

  test("matched and skipped lines stay in view, closed, a skipped one with its reason", async () => {
    await openPart("match");
    const done = openRow("Matched");
    expect(words(done)).toContain("1 line");
    expect(buttons(done)).toEqual(["Undo the match"]);
    const skipped = openRow("Skipped");
    expect(words(skipped)).toMatch(/Stamp ?20 December ?Why: Not ours/);
    expect(buttons(skipped)).toEqual([]);
  });

  test("a long statement is shown part by part", async () => {
    const many = Array.from({ length: 45 }, (_, index) => line(`l${index}`, 1_000 + index));
    server.answers[LINES] = many;
    server.answers[FOUND] = many.map((one) => found(one));
    await openPart("match");
    expect(title()).toBe("At Main account, 45 lines are left.");
    const region = screen.getByRole("region", { name: "Not matched yet" });
    const shown = () => [...region.querySelectorAll("[data-line-name]")].map(words);
    const names = many.map(({ description }) => description);
    expect(shown()).toEqual(names.slice(0, 20));
    press(page(), "Show 20 more");
    expect(shown()).toEqual(names.slice(0, 40));
    press(page(), "Show 5 more");
    expect(shown()).toEqual(names);
    expect(within(page()).queryByRole("button", { name: /^Show/ })).toBeNull();
  });

  test.each([
    [[DONE], "Every line at Main account is matched."],
    [[DONE, LEFT_OUT], "Every line at Main account is matched or skipped."],
  ])("nothing is needed once no line is left (%#)", async (lines, sentence) => {
    server.answers[LINES] = lines;
    server.answers[FOUND] = [];
    await openPart("match");
    expect(title()).toBe(sentence);
    expect(words(panel("match-status"))).toContain("Nothing is needed now");
    expect(filled()).toEqual([]);
  });
});

describe("what is not known", () => {
  test.each([[CHOSEN], [LINES]])("nothing is said before the statement is read: %s", async (name) => {
    server.answers[name] = undefined;
    await openPart("match");
    expect(title()).toBe("Reading the statement");
    expect(words(main())).not.toMatch(/Nothing is needed|no statement|No account|is matched/);
    expect(buttons()).toEqual([]);
  });

  test.each([[CHOSEN], [LINES]])("a failure of %s is said, and can be tried again", async (name) => {
    server.answers[name] = new Error("Server Error");
    await openPart("match");
    expect(title()).toBe("We could not read the statement.");
    expect(buttons()).toEqual(["Try again"]);
    // The server is well again, and the page hears of it only by asking.
    usualStatement();
    press(page(), "Try again");
    await waitFor(() => expect(title()).toBe("At Main account, three lines are left."));
  });

  test("what was not looked for is not said to be missing", async () => {
    server.answers[FOUND] = undefined;
    const view = await openPart("match");
    expect(words(rowOf("Account fee"))).toContain("Looking for ours");
    expect(words(main())).not.toContain("None found");
    expect(filled()).toEqual([]);
    view.changed(() => { server.answers[FOUND] = new Error("Server Error"); });
    expect(words(rowOf("Account fee"))).toContain("We could not look for ours");
    expect(words(main())).not.toContain("None found");
    // A line may still be skipped: that does not depend on what was found.
    expect(buttons(rowOf("Account fee"))).toEqual(["Skip it with a reason"]);
    expect(buttons()).toContain("Try again");
    // A line that the server left out of its answer was not looked for either.
    view.changed(() => { server.answers[FOUND] = [found(RENT, ours("j-1", "Showroom rent")), found(DEPOSIT)]; });
    expect(words(rowOf("Account fee"))).toContain("We could not look for ours");
    expect(words(rowOf("Cash deposit"))).toContain("None found");
  });
});

describe("before there is a statement", () => {
  test("without one, uploading is the only main button", async () => {
    server.answers[LINES] = [];
    server.answers[FOUND] = [];
    await openPart("match");
    expect(title()).toBe("There is no statement for Main account yet.");
    expect(filled()).toEqual(["Upload a statement"]);
    expect(buttons()).toEqual(["Upload a statement"]);
  });

  test("without an account for matching, it leads to where one is chosen", async () => {
    server.answers[CHOSEN] = null;
    await openPart("match");
    expect(title()).toBe("Choose one account to match statements on.");
    expect(filled()).toEqual(["Choose one in cash and banks"]);
    expect(within(page()).getByRole("link", { name: "Choose one in cash and banks" }).getAttribute("href")).toBe("/org-a/accounting/cash");
    expect(askedFor(LINES)).toEqual([]);
  });
});

describe("who sees what", () => {
  test("someone who only looks sees the lines, whose turn it is, and no action", async () => {
    server.permissions = LOOKS_ONLY;
    await openPart("match");
    expect(words(panel("match-status"))).toContain("Needed from the accountant");
    openRow("Matched");
    expect(buttons()).toEqual([]);
    expect(words(rowOf("Account fee"))).toContain("None found");
  });

  test.each([
    [[] as StatementLines, "There is no statement for Main account yet."],
    [null, "No account is chosen for matching yet."],
  ])("someone who only looks is sent nowhere (%#)", async (lines, sentence) => {
    server.permissions = LOOKS_ONLY;
    if (lines) server.answers[LINES] = lines;
    else server.answers[CHOSEN] = null;
    await openPart("match");
    expect(title()).toBe(sentence);
    expect(words(page())).toContain("The accountant");
    expect(filled()).toEqual([]);
    expect(buttons()).toEqual([]);
  });

  test("a returned refund is recorded only on money that came in, by someone who may approve it", async () => {
    server.permissions = RETURNS;
    await openPart("match");
    expect(buttons(rowOf("Cash deposit"))).toContain("Record returned deposit refund");
    expect(buttons(rowOf("Account fee"))).not.toContain("Record returned deposit refund");
    cleanup();
    server.permissions = ACCOUNTANT;
    await openPart("match");
    expect(buttons()).not.toContain("Record returned deposit refund");
  });

  test("a returned refund that was matched is not undone from here", async () => {
    server.answers[LINES] = [FEE, line("back", 1_234, { description: "Came back", status: "MATCHED", openingDepositRefundReturnEventId: "event" })];
    await openPart("match");
    expect(words(openRow("Matched"))).toContain("A returned deposit refund");
    expect(buttons(openRow("Matched"))).toEqual([]);
    cleanup();
    server.permissions = RETURNS;
    await openPart("match");
    expect(buttons(openRow("Matched"))).toEqual(["Refund archived customer's deposit"]);
  });
});
type StatementLines = ReturnType<typeof line>[];

test("in Arabic it is all Arabic, with the amounts as they are", async () => {
  vi.stubGlobal("localStorage", { getItem: () => "ar", setItem: vi.fn() });
  await openPart("match");
  expect(title()).toBe("باقي 3 سطور عند Main account.");
  expect(words(rowOf("Transfer out 7731"))).toMatch(/عنا: Showroom rent.*لقينا وحدة.*-350 د\.أ/);
  expect(filled()).toEqual(["طابق السطر الجاي"]);
});
