/** The page of the cash box count through its real address, over a synthetic server (SCRUM-1207). */
import { cleanup, screen, within } from "@testing-library/react";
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
  ACCOUNTANT, APPROVER, askedFor, at, BOXES, countedBox, LOOKS_ONLY, move, MOVES, NOW, server, session, usualDay,
} from "../cash/__fixtures__/cashServer";
import { headline, openPart, openRow, page, panel, words } from "../cash/__fixtures__/openCash";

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

const top = () => panel("drawer-status");
const buttons = (place: HTMLElement = page()) => within(place).queryAllByRole("button").map(words);
/** The buttons with the filled look: the page has one at most. */
const filled = () => [...page().querySelectorAll("button")].filter((one) => one.className.includes("bg-(--show-button)")).map(words);
const step = () => words(document.querySelector('[aria-current="step"]'));
const figures = () => words(screen.getByLabelText("The cash in figures"));
const DAY = 86_400_000;

describe("the box in use", () => {
  test("none yet: it is opened first", async () => {
    await openPart("drawer");
    expect(headline("drawer-status")).toBe("Open the cash box for today.");
    expect(step()).toBe("Open the boxNow");
    expect(filled()).toEqual(["Open the box"]);
    expect(screen.queryByLabelText("The cash in figures")).toBeNull();
  });

  test("open: it is counted, and what it should hold is not said before the count", async () => {
    server.answers[BOXES] = [session()];
    server.answers[MOVES] = [move("HANDOVER", 300_000), move("SALE", 348_000), move("PAYOUT", 29_000, { notes: "Coffee" })];
    await openPart("drawer");
    expect(headline("drawer-status")).toBe("Count the cash in the box.");
    expect(step()).toBe("CountNow");
    expect(filled()).toEqual(["Start counting"]);
    expect(buttons(top())).toEqual(["Start counting", "Add or take cash"]);
    expect(figures()).toMatch(/^Opened with ?200 JOD ?At 9:00 ?Came in ?648 JOD ?Went out ?29 JOD$/);
    expect(words(page())).not.toMatch(/Expected|819/);
    expect(words(page())).toMatch(/Cash paid out ?24 December at 10:00 · Coffee/);
    expect(askedFor(MOVES)[0]).toEqual({ orgId: "org-a", sessionId: "box-1" });
  });

  test("being counted: the amount is written, and no cash moves", async () => {
    server.answers[BOXES] = [session({ status: "COUNTING" })];
    await openPart("drawer");
    expect(headline("drawer-status")).toBe("Write what you counted.");
    expect(buttons(top())).toEqual(["I counted it, record it"]);
  });

  test("an open box comes before a newer branch's and before one that waits, and none is hidden", async () => {
    server.answers[BOXES] = [
      session({ _id: "branch", branchId: "b", openedAt: at(11) } as never),
      session({ openedAt: at(9) }),
      countedBox({ _id: "old", openedAt: at(9) - DAY, closedAt: at(11) - DAY } as never),
    ];
    await openPart("drawer");
    expect(words(top())).toContain("Opened on 24 December.");
    expect(figures()).toContain("At 9:00");
    const others = screen.getByRole("region", { name: "Other boxes not finished" });
    expect(words(others)).toMatch(/24 December ?A branch box.*23 December.*Waiting for approval/);
    const branch = openRow("24 December");
    expect(buttons(branch)).toEqual(["Start counting", "Add or take cash"]);
  });
});

describe("a counted box", () => {
  test.each([
    [{}, "The box is 10 JOD short.", "Approve the difference", /Expected ?819 JOD ?Counted ?809 JOD ?Short by ?10 JOD/],
    [{ closingCountMinor: 820_250, varianceMinor: 1_250 }, "The box is 1.250 JOD over.", "Approve the difference", /819 JOD.*820\.250 JOD ?Over by ?1\.250 JOD/],
    [{ closingCountMinor: 819_000, varianceMinor: 0 }, "The count is right.", "Approve the count", /819 JOD.*819 JOD ?Difference ?None/],
  ])("says the server's difference to whoever approves (%#)", async (more, sentence, button, said) => {
    server.permissions = APPROVER;
    server.answers[BOXES] = [countedBox(more)];
    await openPart("drawer");
    expect(words(top())).toContain("Your decision");
    expect(headline("drawer-status")).toBe(sentence);
    expect(buttons(top())).toEqual([button]);
    expect(figures()).toMatch(said);
    expect(step()).toBe("Someone else approvesNow");
  });

  test("whoever counted is told someone else approves", async () => {
    server.permissions = [...ACCOUNTANT, "approve:requests"];
    server.answers[BOXES] = [countedBox({ closedBy: "me" })];
    await openPart("drawer");
    expect(words(top())).toContain("You counted this box, so someone else has to approve it.");
    expect(buttons(top())).toEqual(["Open today's box"]);
    expect(words(page())).not.toMatch(/Approve the/);
  });

  test("someone who may not approve is told who does", async () => {
    server.permissions = ACCOUNTANT.filter((one) => one !== "approve:requests");
    server.answers[BOXES] = [countedBox()];
    await openPart("drawer");
    expect(words(top())).toContain("Whoever counts cannot approve the count.");
    expect(buttons(top())).toEqual(["Open today's box"]);
  });

  test("the oldest that waits comes first", async () => {
    server.permissions = APPROVER;
    server.answers[BOXES] = [countedBox(), countedBox({ _id: "old", closedAt: at(11) - 3 * DAY, openedAt: at(9) - 3 * DAY } as never)];
    await openPart("drawer");
    expect(words(top())).toContain("Counted on 21 December.");
    expect(buttons(openRow("24 December"))).toEqual(["Approve the difference"]);
  });
});

describe("a finished day", () => {
  const approved = (more = {}) => countedBox({ status: "APPROVED", approvedBy: "me", approvedAt: at(11, 45), ...more } as never);
  test("is said in green, with the box ready to be opened again", async () => {
    server.answers[BOXES] = [approved()];
    await openPart("drawer");
    expect(words(top())).toContain("Done for today");
    expect(headline("drawer-status")).toBe("The box was 10 JOD short, and it was approved.");
    expect(document.querySelector('[aria-current="step"]')).toBeNull();
    expect(buttons(top())).toEqual(["Open the box again"]);
    expect(filled()).toEqual([]);
  });
  test("yesterday's is not today's: the box is opened again, and the day is in the list", async () => {
    server.answers[BOXES] = [approved({ closedAt: at(11) - DAY, openedAt: at(9) - DAY })];
    await openPart("drawer");
    expect(headline("drawer-status")).toBe("Open the cash box for today.");
    expect(words(openRow("23 December"))).toMatch(/Short by 10 JOD.*809 JOD/);
  });
});

describe("what could not be read", () => {
  test("boxes still being read are not taken for none", async () => {
    server.answers[BOXES] = undefined;
    await openPart("drawer");
    expect(headline("drawer-status")).toBe("Checking the cash box");
    expect(buttons()).toEqual([]);
    expect(words(page())).not.toMatch(/No box|Open the box/);
  });
  test("a failure offers another try and nothing to record", async () => {
    server.answers[BOXES] = new Error("down");
    await openPart("drawer");
    expect(headline("drawer-status")).toBe("We could not check the cash box.");
    expect(buttons()).toEqual(["Try again"]);
  });
  test("movements that failed are not zero", async () => {
    server.answers[BOXES] = [session()];
    server.answers[MOVES] = new Error("down");
    const view = await openPart("drawer");
    expect(figures()).toMatch(/Came in ?Could not check ?Went out ?Could not check/);
    expect(words(page())).toContain("We could not read the movements.");
    view.changed(() => { server.answers[MOVES] = undefined; });
    expect(words(page())).not.toMatch(/\b0(\.0+)? JOD|No cash went/);
  });
});

test("someone who only looks sees the box, and no button that changes it", async () => {
  server.permissions = LOOKS_ONLY;
  server.answers[BOXES] = [session()];
  await openPart("drawer");
  expect(headline("drawer-status")).toBe("The box is open and not counted yet.");
  expect(buttons()).toEqual([]);
  expect(words(page())).toContain("You can look only.");
});

test("in Arabic every word is Arabic and digits stay Western", async () => {
  vi.stubGlobal("localStorage", { getItem: () => "ar", setItem: vi.fn() });
  server.permissions = APPROVER;
  server.answers[BOXES] = [countedBox()];
  await openPart("drawer");
  expect(headline("drawer-status")).toBe("الصندوق ناقص 10 د.أ.");
  expect(words(page())).not.toMatch(/[A-Za-z]|[٠-٩]/);
});
