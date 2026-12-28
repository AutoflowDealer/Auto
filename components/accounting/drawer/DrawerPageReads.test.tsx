/** What the page of the cash box count says when a read is capped, asked for late, or not this person's to see (SCRUM-1207). */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("convex/react", async () => (await import("../cash/__fixtures__/cashServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/drawer",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import {
  ACCOUNTANT, askedFor, at, BOOKKEEPER, BOXES, countedBox, move, MOVES, NOW, OWN_CURRENCY, server, session, usualDay,
} from "../cash/__fixtures__/cashServer";
import { headline, openPart, openRow, openWindow, page, panel, press, said, type, windowGone, words } from "../cash/__fixtures__/openCash";

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  usualDay();
});
const DEVICE_ZONE = process.env.TZ;
afterEach(() => {
  if (DEVICE_ZONE === undefined) delete process.env.TZ;
  else process.env.TZ = DEVICE_ZONE;
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const DAY = 86_400_000;
const top = () => panel("drawer-status");
const buttons = () => within(top()).queryAllByRole("button").map(words);
const earlier = () => words(screen.getByRole("region", { name: "Earlier counts" }));
/** Approved boxes, one a day. The first was counted today. */
const approved = (count: number) => Array.from({ length: count }, (_, day) =>
  countedBox({ _id: `day-${day}`, status: "APPROVED", openedAt: at(9) - day * DAY, closedAt: at(11) - day * DAY } as never));
const MOVES_ROW = "What went in and out";

describe("what went in and out of the box", () => {
  test("is read only once someone asks for it, and is added up from the whole list", async () => {
    server.answers[BOXES] = [session()];
    server.answers[MOVES] = [move("HANDOVER", 300_000), move("SALE", 348_000), move("PAYOUT", 29_000, { notes: "Coffee" })];
    await openPart("drawer");
    expect(askedFor(MOVES)).toEqual([]);
    const row = openRow(MOVES_ROW);
    expect(askedFor(MOVES)[0]).toEqual({ orgId: "org-a", sessionId: "box-1" });
    expect(words(row)).toMatch(/Came in ?648 JOD ?Went out ?29 JOD/);
    expect(words(row)).toMatch(/Cash paid out ?24 December at 10:00 · Coffee/);
  });

  test("that failed or is still read is not zero, and can be asked for again", async () => {
    server.answers[BOXES] = [session()];
    server.answers[MOVES] = new Error("down");
    await openPart("drawer");
    const row = openRow(MOVES_ROW);
    expect(words(row)).toContain("We could not read the movements.");
    expect(words(page())).not.toMatch(/\b0(\.0+)? JOD|No cash went/);
    server.answers[MOVES] = undefined;
    press(row, "Try again");
    expect(words(row)).toContain("Reading the movements");
    expect(words(page())).not.toMatch(/\b0(\.0+)? JOD|No cash went/);
  });
});

describe("when only the latest 200 boxes were sent", () => {
  test("nothing is said to be done, or to be open, for today", async () => {
    server.answers[BOXES] = approved(200);
    await openPart("drawer");
    expect(headline("drawer-status")).toBe("Every box in the latest 200 is approved.");
    expect(words(top())).toContain("An older one may still be open.");
    expect(words(page())).not.toMatch(/Done for today|for today\./);
    expect(document.querySelector('[aria-current="step"]')).toBeNull();
    // The server refuses a second box in use, so it can still be tried.
    expect(buttons()).toEqual(["Open the box"]);
    expect(within(top()).getByRole("button").className).not.toContain("bg-(--show-button)");
  });
  test("one less is the whole list, and the day is done", async () => {
    server.answers[BOXES] = approved(199);
    await openPart("drawer");
    expect(words(top())).toContain("Done for today");
  });
});

describe("someone who cannot read the dealership's time zone", () => {
  beforeEach(() => { server.permissions = BOOKKEEPER; });
  test.each([
    ["no box", [], "No cash box is open.", ["Open the box"]],
    ["one approved an hour ago", [countedBox({ status: "APPROVED" })], "No cash box is open.", ["Open the box"]],
    ["one that waits", [countedBox()], "The box is 10 JOD short.", ["Open the box"]],
    ["an open one", [session()], "Count the cash in the box.", ["Start counting", "Add or take cash"]],
  ])("is told of no today: %s", async (_, boxes, sentence, offered) => {
    server.answers[BOXES] = boxes;
    await openPart("drawer");
    expect(headline("drawer-status")).toBe(sentence);
    expect(buttons()).toEqual(offered);
    expect(words(document.querySelector("main"))).not.toMatch(/today|yesterday|Thursday/i);
  });
  test.each([
    ["Asia/Amman", "24 December at 11:30"],
    ["Pacific/Honolulu", "23 December at 22:30"],
  ])("reads the day and the hour of a count as their own device has them: %s", async (zone, when) => {
    process.env.TZ = zone;
    server.answers[BOXES] = [countedBox()];
    await openPart("drawer");
    expect(words(top())).toContain(`Counted on ${when}.`);
  });
});
test("a count is written in the dealership's zone, not the device's, for whoever can read it", async () => {
  process.env.TZ = "Pacific/Honolulu";
  server.answers[BOXES] = [countedBox()];
  await openPart("drawer");
  expect(words(top())).toContain("11:30");
  expect(words(top())).not.toContain("22:30");
});

describe("earlier counts", () => {
  test("a box approved today is not followed by the claim that none ever was", async () => {
    server.answers[BOXES] = approved(1);
    await openPart("drawer");
    expect(words(top())).toContain("Done for today");
    expect(earlier()).toBe("Earlier countsNo earlier count has been approved.");
  });
  test("none is not claimed when only the latest were looked at", async () => {
    server.answers[BOXES] = approved(200).map((one, place) => ({ ...one, status: "CLOSED", _id: `waits-${place}` }));
    await openPart("drawer");
    expect(earlier()).toBe("Earlier countsOnly the latest 200 boxes are listed.");
  });
});

describe("the currency of the cash that opens a box", () => {
  /** The one opening that is sent, with the currency that was shown beside its amount. */
  const opened = (openingFloatMinor: number, expectedCurrency: string) =>
    [{ name: "cashDrawer:open", args: { orgId: "org-a", openingFloatMinor, expectedCurrency } }];
  const openWith = async (amount: string) => {
    const dialog = await openWindow(top(), "Open the box");
    type(dialog, "The cash in it now", amount);
    press(dialog, "Open it");
    return dialog;
  };
  describe("for someone who may not read the settings", () => {
    beforeEach(() => { server.permissions = BOOKKEEPER; });
    test.each([["JOD", "12.34", 12_340], ["USD", "12.34", 1_234], ["JOD", "0", 0]])(
      "opens the very first box in %s with %s",
      async (currency, amount, openingFloatMinor) => {
        server.answers[OWN_CURRENCY] = currency;
        await openPart("drawer");
        await openWith(amount);
        await windowGone();
        expect(server.sent).toEqual(opened(openingFloatMinor, currency));
        expect(askedFor(OWN_CURRENCY)[0]).toEqual({ orgId: "org-a" });
      },
    );
    test.each([["USD", "JOD", 12_340], ["JOD", "USD", 1_234]])(
      "is not that of the newest box: %s before, %s now",
      async (before, now, openingFloatMinor) => {
        server.answers[OWN_CURRENCY] = now;
        server.answers[BOXES] = [countedBox({ status: "APPROVED", currency: before })];
        await openPart("drawer");
        await openWith("12.34");
        await windowGone();
        expect(server.sent).toEqual(opened(openingFloatMinor, now));
      },
    );
    test.each([
      ["is still read", undefined, "Reading the dealership's currency"],
      ["could not be read", new Error("down"), "We could not read the dealership's currency"],
    ])("sends nothing and says so while it %s", async (_, answer, reason) => {
      server.answers[OWN_CURRENCY] = answer;
      server.answers[BOXES] = [countedBox({ status: "APPROVED" })];
      await openPart("drawer");
      const dialog = await openWith("12.34");
      await waitFor(() => expect(words(dialog)).toContain(reason));
      expect(server.sent).toEqual([]);
    });
  });
  describe("when it changes after the amount was written", () => {
    const AMOUNT = "The cash in it now";
    const changedTo = (now: string, before: string) =>
      `The dealership's currency was ${before} when you wrote the amount, and it is ${now} now. Nothing was sent.`;
    const start = async (currency: unknown) => {
      server.permissions = BOOKKEEPER;
      server.answers[OWN_CURRENCY] = currency;
      const view = await openPart("drawer");
      return { dialog: await openWindow(top(), "Open the box"), now: (next: string) => view.changed(() => { server.answers[OWN_CURRENCY] = next; }) };
    };
    /** The first press sends nothing and says why. The second sends the amount once. */
    const checkedThenSent = async (dialog: HTMLElement, now: string, before: string, minor: number) => {
      press(dialog, "Open it");
      await waitFor(() => expect(words(dialog)).toContain(changedTo(now, before)));
      expect(server.sent).toEqual([]);
      press(dialog, "Open it");
      await windowGone();
      expect(server.sent).toEqual(opened(minor, now));
    };

    test.each([["USD", "JOD", 12_340], ["JOD", "USD", 1_234]])("from %s to %s", async (before, now, minor) => {
      const box = await start(before);
      type(box.dialog, AMOUNT, "12.34");
      box.now(now);
      await checkedThenSent(box.dialog, now, before, minor);
    });
    test("between two keys", async () => {
      const box = await start("USD");
      type(box.dialog, AMOUNT, "12.3");
      box.now("JOD");
      type(box.dialog, AMOUNT, "12.34");
      await checkedThenSent(box.dialog, "JOD", "USD", 12_340);
    });
    test("while the window was closed", async () => {
      const box = await start("USD");
      type(box.dialog, AMOUNT, "12.34");
      press(box.dialog, "Go back");
      box.now("JOD");
      await checkedThenSent(await openWindow(top(), "Open the box"), "JOD", "USD", 12_340);
    });
    test("and the amount was written before any currency was read", async () => {
      const box = await start(undefined);
      type(box.dialog, AMOUNT, "12.34");
      box.now("USD");
      box.now("JOD");
      await checkedThenSent(box.dialog, "JOD", "USD", 12_340);
    });
    test("an amount written anew is sent at once", async () => {
      const box = await start("USD");
      type(box.dialog, AMOUNT, "12.34");
      box.now("JOD");
      type(box.dialog, AMOUNT, "");
      type(box.dialog, AMOUNT, "5");
      press(box.dialog, "Open it");
      await windowGone();
      expect(server.sent).toEqual(opened(5_000, "JOD"));
    });
  });
  test("is the settings' for whoever can read them, whatever the newest box was in", async () => {
    server.permissions = ACCOUNTANT;
    server.answers[BOXES] = [countedBox({ status: "APPROVED", currency: "USD", openedAt: at(9) - DAY, closedAt: at(11) - DAY })];
    await openPart("drawer");
    await openWith("12.345");
    await waitFor(() => expect(server.sent).toEqual(opened(12_345, "JOD")));
    expect(askedFor(OWN_CURRENCY)).toEqual([]);
  });
});
