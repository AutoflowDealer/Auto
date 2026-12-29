/** Costs from before the opening, taken off profit on paper: who records, who approves, and what is sent (SCRUM-1207). */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ locale: "en" as "en" | "ar", toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("convex/react", async () => (await import("./__fixtures__/partnersServer")).convexReact());
vi.mock("@/components/ui/sonner", () => ({ toast: state.toast }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/partners",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import { ACCOUNTANT, askedFor, LOOKS_ONLY, NOW, sentTo, server } from "../cash/__fixtures__/cashServer";
import { headline, openPart, openRow, openWindow, page, press, type, windowGone, words } from "../cash/__fixtures__/openCash";
import { APPROVE, CONTEXT, DRAFT, openingOf, plan, PLANS, REFUSE, report, REPORT, usualDay } from "./__fixtures__/partnersServer";

const LOST = new Error("[CONVEX M(openingManagementSettlement:draftFromObservation)] [Request ID: 1] Server Error");
const NOVEMBER = Date.UTC(2026, 10, 1);
const ROW = "Profit that could be shared";
const WHEN = "After approval each part counts in its own month, but never before the month of approval. If the books cannot take that month, the part counts in the first later month they can take.";
const dialog = () => screen.getByRole("dialog");
const waiting = () => document.getElementById("settlement-status")?.closest("section") ?? null;
const without = (permission: string) => ACCOUNTANT.filter((one) => one !== permission);

async function fill(amount = "7000.003", reference = " File 12 ") {
  await openWindow(openRow(ROW), "Record an old settlement");
  type(dialog(), /How much/, amount);
  type(dialog(), /The first month/, "2026-11");
  type(dialog(), /What proves it/, reference);
  fireEvent.click(within(dialog()).getByLabelText("Yes"));
}
const send = () => press(dialog(), "Send it for approval");

beforeEach(() => {
  state.locale = "en";
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => state.locale, setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  state.toast.success.mockReset();
  usualDay();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("recording one", () => {
  test("sends exactly what was typed, for the opening it was typed under", async () => {
    await openPart("partners");
    await fill();
    expect(words(dialog())).toContain(
      `7,000.003 JOD is split into seven parts, one for each month from November 2026 to May 2027. Somebody else has to approve it.${WHEN}`,
    );
    send();
    await windowGone();
    expect(sentTo(DRAFT)).toEqual([{
      orgId: "org-a", expectedOpeningVersion: "v1", totalMinor: 7_000_003, firstEffectiveMonth: NOVEMBER, supportingReference: "File 12",
      classificationAttestation: "CONSUMED_BEFORE_OPENING_NOT_PREPAID_NOT_CAPITAL", expectedCurrency: "JOD", idempotencyKey: expect.stringMatching(/.+/),
    }]);
  });

  test("nothing is chosen for anyone, and each missing answer is said", async () => {
    await openPart("partners");
    await openWindow(openRow(ROW), "Record an old settlement");
    send();
    await within(dialog()).findByText("Write an amount above zero.");
    for (const needed of ["Choose the month.", "Write what proves it, up to 200 letters.", "Choose yes or no."]) expect(words(dialog())).toContain(needed);
    expect(sentTo(DRAFT)).toEqual([]);
  });

  test("the first month is not before the opening's month", async () => {
    await openPart("partners");
    await fill();
    expect(within(dialog()).getByLabelText(/The first month/).getAttribute("min")).toBe("2026-11");
    type(dialog(), /The first month/, "2026-10");
    send();
    await within(dialog()).findByText("Choose November 2026 or a later month. The opening was in it.");
    expect(sentTo(DRAFT)).toEqual([]);
  });

  // A browser without a month picker shows a text field.
  test.each(["", "2026", "2027-13", "November 2026"])("sends nothing for the month %j", async (typed) => {
    await openPart("partners");
    await fill();
    const month = within(dialog()).getByLabelText<HTMLInputElement>(/The first month/);
    month.type = "text";
    fireEvent.change(month, { target: { value: typed } });
    send();
    await within(dialog()).findByText("Choose the month.");
    expect(sentTo(DRAFT)).toEqual([]);
  });

  test("the first month may be years ahead, as the server takes it", async () => {
    await openPart("partners");
    await fill();
    type(dialog(), /The first month/, "2029-08");
    expect(words(dialog())).toContain("from August 2029 to February 2030");
    send();
    await windowGone();
    expect(sentTo(DRAFT)[0]).toMatchObject({ firstEffectiveMonth: Date.UTC(2029, 7, 1) });
  });

  test("spaces around the proof do not make another settlement of it after a lost answer", async () => {
    await openPart("partners");
    await fill("7000.003", "File 12 ");
    server.command.mockRejectedValueOnce(LOST);
    send();
    await within(dialog()).findByText(/No answer came/);
    type(dialog(), /What proves it/, "File 12");
    send();
    await windowGone();
    const [first, again] = sentTo(DRAFT);
    expect(again).toEqual(first);
  });

  test("a lost answer keeps the key and what was typed, through another window and back", async () => {
    await openPart("partners");
    await fill();
    server.command.mockRejectedValueOnce(LOST);
    send();
    await within(dialog()).findByText(/No answer came/);
    press(dialog(), "Go back");
    await windowGone();
    await openWindow(document.querySelector("main")!, "Add a partner");
    press(dialog(), "Go back");
    await windowGone();
    await openWindow(document.querySelector("main")!, "Record an old settlement");
    expect(within(dialog()).getByLabelText<HTMLInputElement>(/How much/).value).toBe("7000.003");
    send();
    await windowGone();
    const [first, again] = sentTo(DRAFT);
    expect(again).toEqual(first);
  });

  test("costs that were not used up before the opening are not recorded", async () => {
    await openPart("partners");
    await fill();
    fireEvent.click(within(dialog()).getByLabelText("No"));
    expect(words(dialog())).toContain("Then it does not belong here, and nothing is recorded.");
    send();
    await waitFor(() => expect(sentTo(DRAFT)).toEqual([]));
    expect(dialog()).toBeTruthy();
  });

  test("a lost answer keeps the key and what was typed, through a closed window", async () => {
    await openPart("partners");
    await fill();
    server.command.mockRejectedValueOnce(LOST);
    send();
    await within(dialog()).findByRole("alert");
    press(dialog(), "Go back");
    await windowGone();
    await openWindow(document.querySelector("main")!, "Record an old settlement");
    expect(within(dialog()).getByLabelText<HTMLInputElement>(/How much/).value).toBe("7000.003");
    send();
    await windowGone();
    const [first, again] = sentTo(DRAFT);
    expect(again).toEqual(first);
  });

  test("a success that comes late leaves a settlement typed since alone", async () => {
    const { changed } = await openPart("partners");
    await fill();
    let answer = (_: unknown) => {};
    server.command.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    send();
    const before = server.permissions;
    changed(() => { server.permissions = LOOKS_ONLY; });
    await windowGone();
    changed(() => { server.permissions = before; });
    await openWindow(document.querySelector("main")!, "Record an old settlement");
    type(dialog(), /How much/, "500");
    answer("plan-1");
    await waitFor(() => expect(state.toast.success).toHaveBeenCalledTimes(1));
    await act(async () => { await Promise.resolve(); });
    expect(within(dialog()).getByLabelText<HTMLInputElement>(/How much/).value).toBe("500");
    expect(within(dialog()).getByLabelText<HTMLInputElement>(/What proves it/).value).toBe(" File 12 ");
  });

  test.each(["another answer about the costs", "the same again after a refusal"])("a success that comes late leaves what was typed since: %s", async (what) => {
    const { changed } = await openPart("partners");
    await fill();
    let answer = (_: unknown) => {};
    server.command.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    send();
    const before = server.permissions;
    changed(() => { server.permissions = LOOKS_ONLY; });
    await windowGone();
    changed(() => { server.permissions = before; });
    const refused = what.startsWith("the same");
    if (refused) changed(() => { server.answers[PLANS] = [plan({ status: "REJECTED" }, 7_000_003)]; });
    await openWindow(document.querySelector("main")!, "Record an old settlement");
    if (refused) {
      type(dialog(), /How much/, "");
      type(dialog(), /How much/, "7000.003");
    } else {
      fireEvent.click(within(dialog()).getByLabelText("No"));
    }
    answer("plan-1");
    await waitFor(() => expect(state.toast.success).toHaveBeenCalledTimes(1));
    await act(async () => { await Promise.resolve(); });
    expect(within(dialog()).getByLabelText<HTMLInputElement>(/How much/).value).toBe("7000.003");
    expect(within(dialog()).getByLabelText<HTMLInputElement>(refused ? "Yes" : "No").checked).toBe(true);
    if (!refused) return;
    send();
    await windowGone();
    const [first, next] = sentTo(DRAFT);
    expect(next).toEqual({ ...first, idempotencyKey: expect.any(String) });
    expect(next!.idempotencyKey).not.toBe(first!.idempotencyKey);
  });

  test("a first answer that comes late leaves the same settlement, sent again after a refusal, in its form", async () => {
    const { changed } = await openPart("partners");
    await fill();
    const answers: ((how: "ok" | "lost") => void)[] = [];
    const hold = () => server.command.mockImplementationOnce(() => new Promise((yes, no) => {
      answers.push((how) => (how === "ok" ? yes("plan-1") : no(LOST)));
    }));
    hold();
    send();
    const before = server.permissions;
    changed(() => { server.permissions = LOOKS_ONLY; });
    await windowGone();
    changed(() => { server.permissions = before; });
    changed(() => { server.answers[PLANS] = [plan({ status: "REJECTED" }, 7_000_003)]; });
    await openWindow(document.querySelector("main")!, "Record an old settlement");
    hold();
    send();
    await waitFor(() => expect(sentTo(DRAFT)).toHaveLength(2));
    answers[0]!("ok");
    await waitFor(() => expect(state.toast.success).toHaveBeenCalledTimes(1));
    answers[1]!("lost");
    await within(dialog()).findByText(/No answer came/);
    expect(within(dialog()).getByLabelText<HTMLInputElement>(/How much/).value).toBe("7000.003");
    send();
    await windowGone();
    const [first, second, again] = sentTo(DRAFT);
    expect(second!.idempotencyKey).not.toBe(first!.idempotencyKey);
    expect(again).toEqual(second);
  });

  test("it is said to be a repeat only while sending it would be one", async () => {
    const { changed } = await openPart("partners");
    await fill();
    server.command.mockRejectedValueOnce(LOST);
    send();
    await within(dialog()).findByText(/No answer came/);
    type(dialog(), /How much/, "7000");
    expect(words(dialog())).not.toContain("No answer came");
    type(dialog(), /How much/, "7000.003");
    expect(words(dialog())).toContain("No answer came");
    changed(() => { server.answers[PLANS] = [plan({ status: "REJECTED" }, 7_000_003)]; });
    expect(words(dialog())).not.toContain("No answer came");
  });

  test("a refused repeat is still said to be one, beside the refusal, until something is changed", async () => {
    await openPart("partners");
    await fill();
    server.command.mockRejectedValueOnce(LOST);
    send();
    await within(dialog()).findByText(/No answer came/);
    server.command.mockRejectedValueOnce(new ConvexError("You may not record this."));
    send();
    await within(dialog()).findByText("You may not record this.");
    expect(words(dialog())).toContain("No answer came");
    type(dialog(), /How much/, "7000");
    expect(words(dialog())).not.toContain("You may not record this.");
  });

  test("after a lost answer that was recorded and then refused, the same settlement goes as a new one", async () => {
    const { changed } = await openPart("partners");
    await fill();
    server.command.mockRejectedValueOnce(LOST);
    send();
    await within(dialog()).findByRole("alert");
    // While it only waits, sending again is still a repeat.
    changed(() => { server.answers[PLANS] = [plan({}, 7_000_003)]; });
    server.command.mockRejectedValueOnce(LOST);
    send();
    await waitFor(() => expect(sentTo(DRAFT)).toHaveLength(2));
    await within(dialog()).findByRole("alert");
    changed(() => { server.answers[PLANS] = [plan({ status: "REJECTED" }, 7_000_003)]; });
    send();
    await windowGone();
    const [first, repeat, next] = sentTo(DRAFT);
    expect(repeat).toEqual(first);
    expect(next).toEqual({ ...first, idempotencyKey: expect.any(String) });
    expect(next!.idempotencyKey).not.toBe(first!.idempotencyKey);
  });

  test("an opening that was replaced under the window sends nothing, and the next window starts empty", async () => {
    const { changed } = await openPart("partners");
    await fill();
    changed(() => { server.answers[CONTEXT] = openingOf("v2"); });
    send();
    await within(dialog()).findByText(/The first-day record changed while the window was open/);
    expect(sentTo(DRAFT)).toEqual([]);
    press(dialog(), "Go back");
    await windowGone();
    await openWindow(document.querySelector("main")!, "Record an old settlement");
    expect(within(dialog()).getByLabelText<HTMLInputElement>(/How much/).value).toBe("");
  });

  test.each([
    ["the opening is being read", CONTEXT, undefined],
    ["the opening cannot be read", CONTEXT, new Error("offline")],
    ["the old settlements are being read", PLANS, undefined],
    ["the old settlements cannot be read", PLANS, new Error("offline")],
  ])("sends nothing while %s", async (_, name, answer) => {
    const { changed } = await openPart("partners");
    await fill();
    changed(() => { server.answers[name] = answer; });
    send();
    await within(dialog()).findByText(/We could not check the settlement now/);
    expect(sentTo(DRAFT)).toEqual([]);
  });

  test("without a posted first day it says what is needed, and offers nothing", async () => {
    server.answers[CONTEXT] = { actorId: "me", postedOpening: null };
    await openPart("partners");
    const row = openRow(ROW);
    expect(words(row)).toContain("It needs the first-day balances recorded");
    expect(within(row).queryAllByRole("button")).toEqual([]);
  });

  test.each([CONTEXT, PLANS])("while %s is read or has failed, nobody is told that there is none", async (name) => {
    server.answers[name] = undefined;
    const { changed } = await openPart("partners");
    const row = openRow(ROW);
    expect(words(row)).toContain("Checking the old settlement");
    expect(words(row)).not.toContain("No old settlement");
    changed(() => { server.answers[name] = new Error("offline"); });
    expect(words(row)).toContain("We could not check the old settlement.");
    expect(words(row)).not.toMatch(/No old settlement|Record an old settlement/);
  });

  test("one that was refused leaves room for another", async () => {
    server.answers[PLANS] = [plan({ status: "REJECTED" })];
    await openPart("partners");
    const row = openRow(ROW);
    expect(within(row).getAllByRole("button").map(words)).toEqual(["Record an old settlement"]);
    expect(words(row)).toContain("No old settlement is in force. The last one was refused.");
    expect(words(row)).not.toContain("No old settlement is recorded.");
  });
});

test.each([
  ["Send it for approval", DRAFT, () => fill()],
  ["Approve", APPROVE, () => openWindow(waiting()!, "Approve")],
  ["Refuse", REFUSE, () => openWindow(waiting()!, "Refuse")],
])("one press of %s sends %s once, and so does a second press before the answer", async (name, command, start) => {
  if (command !== DRAFT) server.answers[PLANS] = [plan()];
  await openPart("partners");
  await start();
  const button = within(dialog()).getByRole("button", { name });
  expect(dialog().querySelectorAll("form button:not([type=button])")).toHaveLength(1);
  let answer = (_: unknown) => {};
  server.command.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  fireEvent.click(button);
  expect(sentTo(command)).toHaveLength(1);
  fireEvent.click(button);
  fireEvent.submit(dialog().querySelector("form")!);
  expect(sentTo(command)).toHaveLength(1);
  answer("ok");
  await windowGone();
  expect(sentTo(command)).toHaveLength(1);
});

describe("one that waits", () => {
  test("somebody else sees the seven exact parts, and approves with nothing but the plan", async () => {
    server.answers[PLANS] = [plan({}, 7_000_003)];
    await openPart("partners");
    expect(headline("settlement-status")).toBe("An old settlement of 7,000.003 JOD is waiting.");
    await openWindow(waiting()!, "Approve");
    const said = words(dialog());
    expect(said.match(/Part \d/g)).toHaveLength(7);
    expect(said.match(/1,000 JOD/g)).toHaveLength(6);
    expect(said).toMatch(/Part 7: May 2027 ?1,000\.003 JOD/);
    expect(said).toContain(WHEN);
    expect(said).toContain("On paper only: it does not change the books or move cash");
    press(dialog(), "Approve");
    await windowGone();
    expect(sentTo(APPROVE)).toEqual([{ orgId: "org-a", planId: "plan-1" }]);
  });

  test("somebody else refuses it", async () => {
    server.answers[PLANS] = [plan()];
    await openPart("partners");
    await openWindow(waiting()!, "Refuse");
    press(dialog(), "Refuse");
    await windowGone();
    expect(sentTo(REFUSE)).toEqual([{ orgId: "org-a", planId: "plan-1" }]);
    expect(sentTo(APPROVE)).toEqual([]);
  });

  test("whoever recorded it is not offered to approve it, and may take it back", async () => {
    server.answers[PLANS] = [plan({ createdBy: "me" as never })];
    await openPart("partners");
    expect(within(waiting()!).getAllByRole("button").map(words)).toEqual(["Refuse"]);
    expect(words(waiting())).toContain("You recorded it, so somebody else approves it.");
  });

  test("until the server says who is looking, approving is not offered and nobody else is said to be awaited", async () => {
    server.answers[PLANS] = [plan()];
    server.answers[CONTEXT] = undefined;
    const { changed } = await openPart("partners");
    const names = () => within(waiting()!).getAllByRole("button").map(words);
    expect(words(waiting())).toContain("Waiting for approval");
    expect(words(waiting())).toContain("Checking who recorded it");
    expect(words(waiting())).not.toContain("somebody else");
    expect(names()).toEqual(["Refuse"]);
    changed(() => { server.answers[CONTEXT] = new Error("offline"); });
    expect(words(waiting())).toContain("We could not check who recorded it, so it cannot be approved now.");
    expect(words(waiting())).not.toContain("somebody else");
    expect(names()).toEqual(["Refuse", "Try again"]);
    server.answers[CONTEXT] = openingOf();
    press(waiting()!, "Try again");
    expect(words(waiting())).toContain("An old settlement");
    await waitFor(() => expect(names()).toEqual(["Approve", "Refuse"]));
    expect(words(waiting())).toContain("Your decision");
  });

  test("someone who only looks sees its seven parts, and decides nothing", async () => {
    server.permissions = LOOKS_ONLY;
    server.answers[PLANS] = [plan({}, 7_000_003)];
    await openPart("partners");
    expect(within(waiting()!).queryAllByRole("button")).toEqual([]);
    const row = openRow(ROW);
    expect(words(row).match(/Part \d/g)).toHaveLength(7);
    expect(words(row)).toMatch(/Part 1: November 2026 ?1,000 JOD/);
    expect(words(row)).toMatch(/Part 7: May 2027 ?1,000\.003 JOD/);
    expect(words(row)).toContain(WHEN);
    expect(within(row).queryAllByRole("button")).toEqual([]);
  });

  test.each([
    ["decided by somebody else", [plan({ status: "REJECTED" })], /is not waiting any more/],
    ["not readable", new Error("offline"), /We could not check the settlement now/],
  ])("sends nothing when at the press it is %s", async (_, answer, said) => {
    server.answers[PLANS] = [plan()];
    const { changed } = await openPart("partners");
    await openWindow(waiting()!, "Approve");
    changed(() => { server.answers[PLANS] = answer; });
    press(dialog(), "Approve");
    await within(dialog()).findByText(said);
    expect(sentTo(APPROVE)).toEqual([]);
  });

  test("a refusal by the server is said in its own words", async () => {
    server.answers[PLANS] = [plan()];
    await openPart("partners");
    await openWindow(waiting()!, "Approve");
    server.command.mockRejectedValueOnce(new ConvexError("A different person must approve this."));
    press(dialog(), "Approve");
    await within(dialog()).findByText("A different person must approve this.");
  });
});

describe("one that is approved", () => {
  test("says the profit in the books, what was taken off and what is left", async () => {
    server.answers[PLANS] = [plan({ status: "APPROVED" })];
    await openPart("partners");
    expect(askedFor(REPORT)).toEqual([]);
    const row = openRow(ROW);
    expect(askedFor(REPORT)[0]).toEqual({ orgId: "org-a", planId: "plan-1", throughDate: NOW });
    expect(words(row)).toMatch(/Net profit in the books ?9,500 JOD/);
    expect(words(row)).toMatch(/Taken off for old costs ?2,000 JOD/);
    expect(words(row)).toMatch(/Could be shared ?7,500 JOD/);
    expect(words(row).match(/Taken off in/g)).toHaveLength(2);
    expect(words(row).match(/To be taken off in/g)).toHaveLength(5);
    expect(within(row).queryAllByRole("button")).toEqual([]);
    expect(waiting()).toBeNull();
  });

  test("is read up to the time its row is opened, not the time the page was, and that time stays while it is open", async () => {
    const at = (hour: number) => Date.UTC(2026, 11, 24, hour);
    server.answers[PLANS] = [plan()];
    const { changed } = await openPart("partners");
    vi.setSystemTime(at(10));
    changed(() => {
      server.answers[PLANS] = [plan({ status: "APPROVED", approvedAt: at(10) })];
      server.answers[REPORT] = (asked: { throughDate?: number }) => report(asked, at(10));
    });
    vi.setSystemTime(at(11));
    const row = openRow(ROW);
    expect(words(row)).toMatch(/Taken off for old costs ?2,000 JOD/);
    vi.setSystemTime(at(12));
    changed(() => undefined);
    expect(new Set(askedFor(REPORT).map((asked) => asked.throughDate))).toEqual(new Set([at(11)]));
  });

  test("names the day up to which the server counted, not the page's today", async () => {
    server.answers[PLANS] = [plan({ status: "APPROVED" })];
    server.answers[REPORT] = report({ throughDate: Date.UTC(2026, 11, 20, 9) });
    await openPart("partners");
    expect(words(openRow(ROW))).toContain("From 9 November to 20 December.");
  });

  test("a clock that is behind the server's still counts the approval", async () => {
    const approvedAt = NOW + 60_000;
    server.answers[PLANS] = [plan({ status: "APPROVED", approvedAt })];
    server.answers[REPORT] = (asked: { throughDate?: number }) => report(asked, approvedAt);
    await openPart("partners");
    expect(words(openRow(ROW))).toMatch(/Taken off for old costs ?2,000 JOD/);
  });

  test.each([
    ["en","Profit that could be shared"],
    ["ar", "الربح اللي ممكن يتوزع"],
  ] as const)("is not read for someone who may not see costs (%s)", async (locale, name) => {
    state.locale = locale;
    server.permissions = without("view:cost_price");
    server.answers[PLANS] = [plan({ status: "APPROVED" })];
    await openPart("partners");
    const row = openRow(name);
    expect(askedFor(REPORT)).toEqual([]);
    expect(row.querySelector("output")).toBeTruthy();
    expect(words(row)).not.toContain("9,500");
  });

  test("a report that fails says so and shows no figure", async () => {
    server.answers[PLANS] = [plan({ status: "APPROVED" })];
    server.answers[REPORT] = new Error("offline");
    await openPart("partners");
    const row = openRow(ROW);
    expect(words(row)).toContain("We could not check the old settlement.");
    expect(words(row)).not.toMatch(/JOD/);
    expect(headline("partners-status")).toContain("115,000 JOD");
    expect(page()).toBeTruthy();
  });
});
