/** Counting now, and deciding a correction: what is sent, to whom it is offered, and what is said after it (SCRUM-1207). */
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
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

import { openPart, openWindow, panel, press, said, windowGone, words } from "../cash/__fixtures__/openCash";
import {
  ACCOUNTANT, APPROVE, calmDay, cost, COSTS, counted, does, LOOKS_ONLY, NOW, REJECT, request, REQUESTS, RUN, sentTo, server, subscription,
} from "./__fixtures__/prepaidServer";

const open = () => openPart("prepaid");
const main = () => document.querySelector<HTMLElement>("main")!;
const card = (id = "request-1") => document.querySelector<HTMLElement>(`[data-request="${id}"]`)!;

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

const due = (more = {}) => {
  server.answers[COSTS] = [cost({ recognizedMinor: 600_000, monthsRecognized: 6, dueMinor: 700_000, ...more }), subscription()];
};

describe("counting now", () => {
  test("names what is due, sends the one command, and says how many months were counted", async () => {
    due();
    does[RUN] = counted({ posted: [{ scheduleId: "cost-1" as never, title: "Showroom insurance", monthsPosted: 2 }], upToDateCount: 1 });
    await open();
    const dialog = await openWindow(panel("prepaid-status"), "Count now");
    expect(words(dialog.querySelector("li"))).toBe("Showroom insurance100 JOD");
    press(dialog, "Count");
    await windowGone();
    expect(sentTo(RUN)).toEqual([{ orgId: "org-a" }]);
    expect(toast.success).toHaveBeenCalledWith("2 months were counted.");
  });

  test("costs that were not counted stay on the screen with the reason", async () => {
    due();
    does[RUN] = counted({
      posted: [{ scheduleId: "cost-2" as never, title: "System subscription", monthsPosted: 1 }],
      blocked: [{ scheduleId: "cost-1" as never, title: "Showroom insurance", reason: "source_expense_not_posted" }],
      upToDateCount: 3,
    });
    await open();
    press(await openWindow(panel("prepaid-status"), "Count now"), "Count");
    const results = await screen.findByRole("dialog", { name: "Some costs were not counted" });
    expect(words(results)).toContain("Showroom insuranceIts expense has not entered the books yet.");
    expect(words(results)).toContain("System subscriptionOne month was counted.");
    expect(words(results)).toContain("3 costs were already up to date.");
    expect(toast.success).not.toHaveBeenCalled();
  });

  test("a window that closed because the right was withdrawn does not come back with a late answer", async () => {
    due();
    let answer: (result: unknown) => void = () => {};
    server.command.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    const view = await open();
    press(await openWindow(panel("prepaid-status"), "Count now"), "Count");
    view.changed(() => { server.permissions = LOOKS_ONLY; });
    await windowGone();
    view.changed(() => { server.permissions = ACCOUNTANT; });
    await act(async () => answer(counted({ blocked: [{ scheduleId: "cost-1" as never, title: "Showroom insurance", reason: "source_expense_not_posted" }] })));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await openWindow(panel("prepaid-status"), "Count now")).toBeTruthy();
  });

  test("with nothing due it is only a check, and says that nothing was", async () => {
    await open();
    expect(within(panel("prepaid-status")).queryByRole("button", { name: "Count now" })).toBeNull();
    const dialog = await openWindow(panel("prepaid-status"), "Check for months that are due");
    expect(words(dialog)).toContain("Nothing seems due.");
    press(dialog, "Check");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("There was nothing more to count."));
    expect(sentTo(RUN)).toEqual([{ orgId: "org-a" }]);
  });

  test("a month that failed is named as due in the window too", async () => {
    due({ openFailureCount: 1 });
    await open();
    const dialog = await openWindow(panel("prepaid-status"), "Count now");
    expect(words(dialog.querySelector("li"))).toBe("Showroom insurance100 JOD");
  });
});

describe("one press", () => {
  const windows: readonly (readonly [string, () => HTMLElement, RegExp, string, string])[] = [
    ["counting", () => panel("prepaid-status"), /^Count now/, "Count", RUN],
    ["approving", card, /^Approve/, "Approve", APPROVE],
    ["refusing", card, /^Refuse/, "Refuse", REJECT],
  ];
  test.each(windows)("sends one command when %s, also when the button is pressed again before the answer", async (_, place, opens, button, command) => {
    due();
    server.answers[REQUESTS] = [request()];
    await open();
    const dialog = await openWindow(place(), opens);
    expect([...dialog.querySelectorAll<HTMLButtonElement>("button")].filter(({ type }) => type === "submit").map(words)).toEqual([button]);
    // Both presses fall before the page is drawn again, so the second still finds the button as it was.
    const main = within(dialog).getByRole("button", { name: button });
    act(() => {
      main.click();
      main.click();
    });
    await windowGone();
    expect(server.sent).toHaveLength(1);
    expect(sentTo(command)).toHaveLength(1);
  });
});

describe("deciding a correction", () => {
  test("someone else's is approved or refused with the server's two commands", async () => {
    server.answers[REQUESTS] = [request({ refundMinor: 40_000, refundTaxMinor: 6_400, refundPaymentMethod: "CARD", reference: "Slip 9" } as never)];
    await open();
    for (const part of ["Sample Accountant", "22 December", "40 JOD", "6.400 JOD", "Card", "150 JOD", "12", "Slip 9", "We moved out"]) {
      expect(words(card())).toContain(part);
    }
    const approving = await openWindow(card(), /^Approve/);
    expect(words(approving)).toContain("150 JOD");
    press(approving, "Approve");
    await windowGone();
    expect(sentTo(APPROVE)).toEqual([{ orgId: "org-a", requestId: "request-1" }]);
    press(await openWindow(card(), /^Refuse/), "Refuse");
    await windowGone();
    expect(sentTo(REJECT)).toEqual([{ orgId: "org-a", requestId: "request-1" }]);
    expect(toast.success.mock.calls.flat()).toEqual(["The correction was approved.", "The correction was refused."]);
  });

  test("one's own request can only be taken back", async () => {
    server.answers[REQUESTS] = [request({ requestedBy: "me" as never })];
    await open();
    expect(within(card()).queryByRole("button", { name: /^Approve/ })).toBeNull();
    expect(words(card())).toContain("You asked for it, so someone else approves it.");
    press(await openWindow(card(), /^Take it back/), "Take it back");
    await windowGone();
    expect(sentTo(REJECT)).toEqual([{ orgId: "org-a", requestId: "request-1" }]);
    expect(sentTo(APPROVE)).toEqual([]);
    expect(toast.success).toHaveBeenCalledWith("Your correction was taken back.");
  });

  test("a request decided meanwhile is sent nothing", async () => {
    server.answers[REQUESTS] = [request()];
    const view = await open();
    const dialog = await openWindow(card(), /^Approve/);
    view.changed(() => { server.answers[REQUESTS] = []; });
    press(dialog, "Approve");
    expect(await said(dialog)).toBe("This correction is no longer waiting. We sent nothing.");
    expect(server.sent).toEqual([]);
  });

  test.each([["Approve", undefined], ["Refuse", new Error("down")]])("%s: while the waiting corrections cannot be read, nothing is sent", async (button, answer) => {
    server.answers[REQUESTS] = [request()];
    const view = await open();
    const dialog = await openWindow(card(), new RegExp(`^${button}`));
    view.changed(() => { server.answers[REQUESTS] = answer; });
    press(dialog, button);
    expect(await said(dialog)).toBe("We could not check whether this correction is still waiting. We sent nothing. Try again in a moment.");
    expect(server.sent).toEqual([]);
  });

  test("the day of a request from another year is said with its year", async () => {
    server.answers[REQUESTS] = [request({ createdAt: Date.UTC(2025, 11, 22, 9) })];
    await open();
    expect(words(card())).toContain("on 22 December 2025");
  });

  test("the server's refusal stays in the window", async () => {
    server.answers[REQUESTS] = [request()];
    server.command.mockRejectedValue(new ConvexError("This request has already been decided."));
    await open();
    const dialog = await openWindow(main(), /^Approve/);
    press(dialog, "Approve");
    expect(await said(dialog)).toContain("already been decided");
    expect(toast.success).not.toHaveBeenCalled();
  });
});
