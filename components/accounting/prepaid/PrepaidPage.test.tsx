/** What the page of costs paid in advance says first, and what each cost shows (SCRUM-1207). */
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("convex/react", async () => (await import("./__fixtures__/prepaidServer")).prepaidReact());
vi.mock("@/components/ui/sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/prepaid",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import * as cash from "../cash/__fixtures__/openCash";
import {
  askedFor, calmDay, COMPARED, compared, correction, CORRECTIONS, cost, COSTS, failure, FAILURES, LOOKS_ONLY, NOW, REDRIVE, request, REQUESTS, RETRY,
  sentTo, server, subscription,
} from "./__fixtures__/prepaidServer";

const { lineOf, openRow, page, press, words } = cash;
const open = () => cash.openPart("prepaid");
const headline = () => cash.headline("prepaid-status");
const panel = () => cash.panel("prepaid-status");
const lines = () => [...panel().querySelectorAll("li")].map(words);
const main = () => document.querySelector<HTMLElement>("main")!;
const button = (place: HTMLElement, name: string | RegExp) => within(place).queryByRole("button", { name });

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  toast.success.mockReset();
  calmDay();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const failed = (more = {}) => cost({ openFailureCount: 2, dueMinor: 700_000, recognizedMinor: 600_000, monthsRecognized: 6, ...more });

describe("the sentence at the top", () => {
  test("says what is left when nothing is missing, and that nothing is needed", async () => {
    await open();
    // Without a time: the server's answer does not say which month it was worked out in.
    expect(headline()).toBe("800 JOD is still to be counted.");
    expect(words(panel())).toContain("Nothing was needed when we last read the figures");
    expect(button(panel(), "Check for months that are due")).toBeTruthy();
    expect(lines()).toEqual([]);
  });

  test("a stopped cost is not called counted", async () => {
    server.answers[COSTS] = [cost({ status: "CANCELLED" }), subscription({ status: "FULLY_AMORTIZED", recognizedMinor: 600_000, monthsRecognized: 6 })];
    const view = await open();
    expect(headline()).toBe("Nothing is left to be counted.");
    view.changed(() => { server.answers[COSTS] = [subscription({ status: "FULLY_AMORTIZED", recognizedMinor: 600_000, monthsRecognized: 6 })]; });
    expect(headline()).toBe("Everything paid in advance has been counted.");
  });

  test("a difference from the books is said without its sign, as what nobody explained", async () => {
    server.answers[COMPARED] = compared(800_000, 830_500, 50_000);
    await open();
    expect(lines()).toEqual(["There is an unexplained difference of 19.500 JOD between the books and this page."]);
    expect(words(panel())).not.toContain("Nothing was needed");
  });

  test("with no cost at all, a difference from the books or a failed comparison is still said", async () => {
    server.answers[COSTS] = [];
    server.answers[COMPARED] = compared(0, 19_500);
    const view = await open();
    expect(headline()).toBe("Nothing paid in advance");
    expect(lines()).toEqual(["There is an unexplained difference of 19.500 JOD between the books and this page."]);
    view.changed(() => { server.answers[COMPARED] = new Error("down"); });
    expect(lines().join()).toContain("We could not compare this page with the books.");
  });

  test("a missing share comes before what is left, with the amount and the cost", async () => {
    server.answers[COSTS] = [cost({ recognizedMinor: 600_000, monthsRecognized: 6, dueMinor: 700_000 }), subscription()];
    await open();
    expect(headline()).toBe("100 JOD of Showroom insurance should have been counted by now.");
    expect(words(panel())).toContain("Needed from you");
    expect(lines()).toEqual(["900 JOD is still to be counted."]);
  });

  test("a decision comes before a missing share, and says whose it is", async () => {
    server.answers[COSTS] = [cost({ recognizedMinor: 600_000, monthsRecognized: 6, dueMinor: 700_000 })];
    server.answers[REQUESTS] = [request()];
    const view = await open();
    expect(headline()).toBe("One correction needs your decision.");
    expect(words(panel())).toContain("Your decision");
    expect(lines()[0]).toBe("100 JOD of Showroom insurance should have been counted by now.");
    view.changed(() => { server.answers[REQUESTS] = [request({ requestedBy: "me" as never })]; });
    expect(headline()).toBe("One correction of yours is waiting for a decision.");
    expect(words(panel())).toContain("Someone else's turn");
  });

  test("a failed one comes before all of them", async () => {
    server.answers[COSTS] = [failed(), subscription()];
    server.answers[REQUESTS] = [request()];
    await open();
    expect(headline()).toBe("Showroom insurance needs another try.");
    expect(lines()).toEqual([
      "Not every month that is due could be counted.", "One correction needs your decision.",
      "100 JOD of Showroom insurance should have been counted by now.", "900 JOD is still to be counted.",
    ]);
  });

  test("the missing amount takes in the share of a cost that failed", async () => {
    server.answers[COSTS] = [failed(), subscription({ dueMinor: 400_000 })];
    await open();
    expect(lines()).toContain("200 JOD of 2 costs should have been counted by now.");
  });

  test("an amount that did not enter the books is said apart from a month that was not counted", async () => {
    server.answers[COSTS] = [cost({ failedMinor: 100_000, failedCorrectionMinor: 25_500 })];
    await open();
    expect(lines().slice(0, 2)).toEqual([
      "100 JOD was counted, but did not enter the books.", expect.stringContaining("25.500 JOD"),
    ]);
    expect(lines().join()).not.toContain("Not every month");
  });

  test("nothing is called calm while a read is missing", async () => {
    for (const [name, line] of [
      [REQUESTS, "We could not check whether a correction is waiting for a decision."],
      [COMPARED, "We could not compare this page with the books."],
    ]) {
      calmDay();
      server.answers[name] = new Error("down");
      await open();
      expect(lines().join()).toContain(line);
      expect(words(panel())).not.toContain("Nothing was needed");
      cleanup();
    }
    calmDay();
    server.answers[COMPARED] = undefined;
    await open();
    expect(words(panel())).not.toContain("Nothing was needed");
  });

  test("a failed list is never an empty one", async () => {
    server.answers[COSTS] = new Error("down");
    await open();
    expect(headline()).toBe("We could not load the costs paid in advance.");
    expect(words(page())).not.toContain("Nothing paid in advance");
    expect(button(panel(), "Try again")).toBeTruthy();
  });

  test("a cost that could not be checked is left out of the total in words", async () => {
    server.answers[COSTS] = [cost({ sourceKind: "UNAVAILABLE" }), subscription()];
    await open();
    expect(headline()).toBe("In the costs we could check, 300 JOD is still to be counted.");
    expect(lines()).toContain("We could not check one cost, so it is not in the total.");
    expect(words(panel())).not.toContain("Nothing was needed");
    const row = openRow("Showroom insurance");
    expect(words(row)).toContain("We could not check it");
    expect(button(row, /Money came back/)).toBeNull();
  });

  test("two currencies are never added", async () => {
    server.answers[COSTS] = [cost(), subscription({ currency: "USD", totalMinor: 60_000, recognizedMinor: 30_000 })];
    await open();
    expect(headline()).toBe("500 JOD and 300 USD is still to be counted.");
  });

  test("no cost at all leads to the expenses", async () => {
    server.answers[COSTS] = [];
    server.answers[COMPARED] = { currencies: [], byCurrency: {}, isReconciled: true };
    await open();
    expect(headline()).toBe("Nothing paid in advance");
    expect(within(panel()).getByRole("link", { name: "Open expenses" }).getAttribute("href")).toBe("/org-a/expenses");
  });
});

describe("one cost", () => {
  test("shows the months counted and left, and what is left of a stopped one is not shown", async () => {
    server.answers[COSTS] = [cost(), subscription({ status: "CANCELLED" })];
    await open();
    expect(words(lineOf("Showroom insurance"))).toMatch(/Sample Insurance ?7 of 12 months counted · from June 2026.*Nothing due when last read.*500 JOD left/);
    expect(headline()).toBe("500 JOD is still to be counted.");
    openRow("Finished earlier");
    expect(words(lineOf("System subscription"))).toContain("Stopped");
    expect(words(lineOf("System subscription"))).not.toContain("JOD");
  });

  test("the newest reason of each month that failed, in words", async () => {
    server.answers[COSTS] = [failed()];
    server.answers[FAILURES] = [failure("f-2", "2026-12", "source_expense_not_posted"), failure("f-1", "2026-12", "not_found")];
    await open();
    const row = openRow("Showroom insurance");
    expect(words(row)).toContain("December 2026: Its expense has not entered the books yet.");
    expect(words(row)).not.toContain("It is no longer there.");
  });

  test("a read that failed marks only its own part", async () => {
    server.answers[COSTS] = [failed()];
    server.answers[FAILURES] = new Error("down");
    server.answers[CORRECTIONS] = new Error("down");
    await open();
    const row = openRow("Showroom insurance");
    expect(words(row)).toContain("We could not load what stopped these months.");
    expect(words(row)).toContain("We could not load its corrections.");
    expect(words(row)).not.toContain("It has not been corrected.");
    expect(words(row)).toContain("1,200 JOD");
  });

  test("its corrections show each part that was recorded", async () => {
    server.answers[CORRECTIONS] = [correction()];
    await open();
    openRow("Showroom insurance");
    const said = words(document.querySelector("[data-correction]"));
    for (const part of ["9 November", "120 JOD", "19.200 JOD", "14, now 12", "Slip 41", "Two months were returned"]) expect(said).toContain(part);
    expect(said).not.toContain("Written off");
  });

  test("a correction from another year says its year", async () => {
    server.answers[CORRECTIONS] = [correction({ createdAt: Date.UTC(2025, 10, 9, 9) })];
    await open();
    openRow("Showroom insurance");
    expect(words(document.querySelector("[data-correction]"))).toContain("9 November 2025");
  });

  test("only one is open at a time, also among those that finished", async () => {
    server.answers[COSTS] = [cost(), subscription(), cost({ _id: "cost-3" as never, expenseTitle: "Yard rent", status: "FULLY_AMORTIZED", recognizedMinor: 1_200_000 })];
    await open();
    openRow("Finished earlier");
    // The browser closes the others of the same name.
    const named = [...document.querySelectorAll("details")].filter((row) => row.getAttribute("name") === "prepaid");
    expect(named.map((row) => words(row.querySelector("[data-line-name]")))).toEqual(["Showroom insurance", "System subscription", "Yard rent"]);
  });

  test("one from before the system keeps its own notes and is not corrected here", async () => {
    server.answers[COSTS] = [cost({ sourceKind: "OPENING" }), subscription()];
    await open();
    const row = openRow("Showroom insurance");
    expect(words(row)).toContain("Opening balance");
    expect(button(row, /Money came back/)).toBeNull();
    expect(button(openRow("System subscription"), /Money came back/)).toBeTruthy();
  });
});

describe("another try", () => {
  test("counts the months, once for two quick presses, and says how many", async () => {
    server.answers[COSTS] = [failed()];
    let done: (answer: unknown) => void = () => {};
    server.command.mockImplementation(() => new Promise((resolve) => { done = resolve; }));
    await open();
    const again = within(panel()).getByRole("button", { name: /^Try again/ });
    again.click();
    again.click();
    expect(sentTo(RETRY)).toEqual([{ orgId: "org-a", scheduleId: "cost-1" }]);
    done({ monthsPosted: 2 });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("2 months were counted."));
  });

  test("the button at the top and the one in the row send one try between them", async () => {
    server.answers[COSTS] = [failed({ failedMinor: 100_000 })];
    let done: (answer: unknown) => void = () => {};
    server.command.mockImplementation(() => new Promise((resolve) => { done = resolve; }));
    await open();
    const row = openRow("Showroom insurance");
    const [top, inRow] = [panel(), row].map((place) => within(place).getByRole("button", { name: /^Try again/ }));
    act(() => {
      top!.click();
      inRow!.click();
    });
    expect(sentTo(RETRY)).toHaveLength(1);
    expect([top, inRow].map(words)).toEqual(["Trying…", "Trying…"]);
    // Another command for the same cost is not held up.
    press(row, /^Send it to the books again/);
    expect(sentTo(REDRIVE)).toHaveLength(1);
    server.command.mockImplementation(async () => ({ monthsPosted: 1 }));
    done({ monthsPosted: 1 });
  });

  test("a refusal that comes after its row was closed is still there when the row is opened, until the next try", async () => {
    server.answers[COSTS] = [cost({ failedMinor: 100_000, openFailureCount: 1 }), subscription()];
    let refuse: (why: Error) => void = () => {};
    server.command.mockImplementationOnce(() => new Promise((_, reject) => { refuse = reject; }));
    await open();
    const AGAIN = /^Send it to the books again/;
    const row = openRow("Showroom insurance") as HTMLDetailsElement;
    press(row, AGAIN);
    row.open = false;
    fireEvent(row, new Event("toggle"));
    expect(button(row, AGAIN)).toBeNull();
    await act(async () => refuse(new ConvexError("Not now (org_lifecycle_blocked).")));
    openRow("Showroom insurance");
    expect(within(row).getAllByRole("alert").map(words)).toEqual(["Your dealership's account does not allow it now."]);
    // It is said of this command, not of the other one.
    expect(within(panel()).queryByRole("alert")).toBeNull();
    press(row, AGAIN);
    await waitFor(() => expect(within(row).queryByRole("alert")).toBeNull());
  });

  test("a refusal is said in words, beside the button", async () => {
    server.answers[COSTS] = [failed()];
    server.command.mockRejectedValue(new ConvexError("Retry could not clear the blocker (org_lifecycle_blocked). Fix it and try again."));
    await open();
    press(panel(), /^Try again/);
    await waitFor(() => expect(words(within(panel()).getByRole("alert"))).toBe("Your dealership's account does not allow it now."));
  });

  test("sending to the books again never says that it entered them", async () => {
    server.answers[COSTS] = [cost({ pendingMinor: 100_000 })];
    await open();
    expect(lines()).toEqual(["One cost has an amount that has not entered the books yet."]);
    press(openRow("Showroom insurance"), /^Send it to the books again/);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("One amount was sent to the books again."));
    expect(sentTo(REDRIVE)).toEqual([{ orgId: "org-a", scheduleId: "cost-1" }]);
  });
});

test("someone who only looks sees whose turn it is, and is offered nothing the server refuses", async () => {
  server.permissions = LOOKS_ONLY;
  server.answers[COSTS] = [failed(), subscription({ pendingMinor: 100_000 })];
  server.answers[REQUESTS] = new Error("not theirs to read");
  await open();
  expect(words(panel())).toContain("The accountant's turn");
  expect(askedFor(REQUESTS)).toEqual([]);
  expect(words(page())).not.toContain("We could not check whether");
  openRow("Showroom insurance");
  openRow("System subscription");
  expect(within(main()).queryAllByRole("button")).toEqual([]);
  expect(words(page())).toContain("The accountant makes corrections.");
});

describe("the comparison with the books", () => {
  test.each([
    [compared(800_000), "Yes, the same figure"],
    [compared(800_000, 850_000, 50_000), "Yes, with the entries written by hand"],
    [compared(800_000, 780_500), "No, there is an unexplained difference of 19.500 JOD"],
    [{ currencies: [], byCurrency: {}, isReconciled: true }, "There is nothing to compare yet"],
    [new Error("down"), "We could not compare this page with the books."],
    [undefined, "Comparing with the books"],
  ])("closed, it already says the answer", async (answer, said) => {
    server.answers[COMPARED] = answer;
    await open();
    expect(words(openRow("Does it agree with the books?"))).toContain(said);
  });
});
