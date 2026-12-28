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
  ACCOUNTANT, askedFor, at, BOOKKEEPER, BOXES, countedBox, move, MOVES, NOW, server, session, usualDay,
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
afterEach(() => {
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
  test("reads the day and the hour of a count", async () => {
    server.answers[BOXES] = [countedBox()];
    await openPart("drawer");
    expect(words(top())).toContain("Counted on 24 December at 11:30.");
  });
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
  const openWith = async (amount: string) => {
    const dialog = await openWindow(top(), "Open the box");
    type(dialog, "The cash in it now", amount);
    press(dialog, "Open it");
    return dialog;
  };
  test("is the newest box's when the settings are not this person's to read", async () => {
    server.permissions = BOOKKEEPER;
    server.answers[BOXES] = [countedBox({ status: "APPROVED", currency: "USD" })];
    await openPart("drawer");
    const dialog = await openWith("12.345");
    expect(await said(dialog)).toContain("Write the amount");
    type(dialog, "The cash in it now", "12.34");
    press(dialog, "Open it");
    await windowGone();
    expect(server.sent).toEqual([{ name: "cashDrawer:open", args: { orgId: "org-a", openingFloatMinor: 1_234 } }]);
  });
  test("without either, nothing is sent and the reason is said", async () => {
    server.permissions = BOOKKEEPER;
    await openPart("drawer");
    const dialog = await openWith("12.5");
    expect(await said(dialog)).toContain("We cannot read the dealership's currency from your account");
    expect(server.sent).toEqual([]);
  });
  test("is the settings' for whoever can read them, whatever the newest box was in", async () => {
    server.permissions = ACCOUNTANT;
    server.answers[BOXES] = [countedBox({ status: "APPROVED", currency: "USD", openedAt: at(9) - DAY, closedAt: at(11) - DAY })];
    await openPart("drawer");
    await openWith("12.345");
    await waitFor(() => expect(server.sent).toEqual([{ name: "cashDrawer:open", args: { orgId: "org-a", openingFloatMinor: 12_345 } }]));
  });
});
