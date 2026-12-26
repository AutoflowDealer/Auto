/** The history of decided requests at the foot of the approvals page, in real words. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  ALL, DECIDED, FEED, NONE, decided, feed, mock, noCosts, orgId, page, pastPage, press, price, push, resetAnswers, send,
} from "./__fixtures__/approvalsPageFixture";
import type { Decided, DecidedPage, Request } from "./approvalItems";

vi.mock("convex/react", async () => (await import("./__fixtures__/approvalsPageFixture")).convexReact());
vi.mock("@/components/providers/LanguageProvider", async () => ({
  useLanguage: (await import("./__fixtures__/approvalsPageFixture")).useWords,
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => ({ code: "JOD" }) }));
vi.mock("@/hooks/useOrgSettings", () => ({ useOrgSettings: () => ({ timezone: "Asia/Amman", currency: "JOD" }) }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ApprovalsView } from "./ApprovalsView";

/** 14:00 in Amman, where the day of 22 December begins at 21:00 UTC. */
const NOW = Date.parse("2026-12-22T11:00:00Z");
const TODAY = Date.parse("2026-12-22T09:05:00Z");
const NOTHING = "There are no decisions to show yet.";
const title = () => screen.getByText(mock.locale === "ar" ? "طلبات انقرر فيها" : "Already decided");
const history = () => within(title().closest("details")!);
const text = () => (title().closest("details")!.textContent ?? "").replaceAll("\u00a0", " ").replace(/[\u2068\u2069]/g, "");
const count = (part: string | RegExp) => text().split(part).length - 1;

const show = (items: Request[] = [], can = ALL) => {
  mock.answers.set(FEED, feed(items));
  return render(<ApprovalsView orgId={orgId} can={can} moneyOnly={false} />);
};
const openHistory = async () => {
  fireEvent.click(title());
  await waitFor(() => expect(title().closest("details")!.children.length).toBe(2));
};
const showPast = async (answer: DecidedPage | Error | undefined, items?: Request[]) => {
  if (answer) mock.answers.set(DECIDED, answer);
  show(items);
  await openHistory();
};
const showOne = (item: Decided) => showPast(pastPage([item]));
/** Opens an entry and gives its facts, label first. */
const facts = async (name: string | RegExp) => {
  const entry = history().getByText(name, { selector: "summary *" });
  fireEvent.click(entry);
  const details = entry.closest("details")!;
  await waitFor(() => expect(details.children.length).toBeGreaterThan(1));
  return [...details.querySelectorAll("dl > div")].map((row) =>
    [...row.children].map((cell) => cell.textContent?.replaceAll("\u00a0", " ")).join(": "),
  );
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  resetAnswers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const LIST: [string, unknown, string][] = [
  ["loads", undefined, "Loading the requests"],
  ["is empty", feed([]), "No requests are waiting for you."],
  ["failed", new Error("no"), "The requests could not be loaded, so we do not know what is waiting."],
];
test.each(LIST)("while the waiting list %s the closed row is there, reads nothing, and opens", async (_, list, words) => {
  const asked = vi.fn();
  mock.answers.set(FEED, list);
  mock.answers.set(DECIDED, asked);
  render(<ApprovalsView orgId={orgId} can={NONE} moneyOnly />);
  expect(page()).toContain(words);
  expect(title()).toBeTruthy();
  expect(asked).not.toHaveBeenCalled();
  await openHistory();
  expect(text()).toContain("Loading the decisions");
  expect(text()).not.toContain(NOTHING);
  push(DECIDED, pastPage([decided("PROFIT", "p9", TODAY, { vehicleLabel: "Kia Sportage" })]));
  expect(text()).toContain("Kia Sportage");
  expect(page()).toContain(words);
});

test("the note and the cost of a decided car have their Arabic words", async () => {
  mock.locale = "ar";
  await showPast(
    pastPage([
      decided("VEHICLE_EDIT", "e9", TODAY, { requestType: "CREATE", vehicleLabel: "Nissan Leaf", amount: 14900, purchaseCost: 12000, decisionNote: "تمام" }),
      decided("CASH_DRAWER", "x1", TODAY - 1, { reason: "انعد مرتين", expectedCash: 100, countedCash: 80, difference: -20 }),
    ]),
  );
  expect(text()).toContain("ملاحظة مع القرار: تمام");
  expect(await facts(/Nissan Leaf/)).toContainEqual(expect.stringMatching(/^الكلفة اللي بالطلب وقت القرار: .*12,000/));
  await facts(/عد الصندوق/);
  expect(text()).toContain("ملاحظة على العد: انعد مرتين");
});

test("answers stand under the days of the dealership, newest first", async () => {
  await showPast(
    pastPage([
      decided("PROFIT", "p9", TODAY, { vehicleLabel: "Kia Sportage", amount: 15400 }),
      // 23:30 UTC on the 21st is already the 22nd in Amman, and 20:59 UTC still the 21st.
      decided("DEPOSIT", "d9", Date.parse("2026-12-21T23:30:00Z"), { customerName: "Layla", amount: 500 }),
      decided("REFUND", "r9", Date.parse("2026-12-21T20:59:00Z"), { customerName: "Sara", amount: 1250 }),
      decided("VEHICLE_STATUS", "s9", Date.parse("2026-12-19T09:00:00Z"), { vehicleLabel: "Kia Rio", requestType: "SOLD" }),
      decided("COLLECTION", "l9", Date.parse("2025-12-19T09:00:00Z"), { requestType: "REFUND", customerName: "Huda", amount: 300 }),
    ]),
  );
  expect(history().getAllByRole("heading").map((day) => day.textContent)).toEqual([
    "Today",
    "Yesterday",
    "Saturday 19 December",
    "Friday 19 December 2025",
  ]);
  expect(text()).toMatch(/Today.*Kia Sportage.*Layla.*Yesterday.*Sara.*Saturday.*Kia Rio.*2025.*Huda/);
  expect(text()).toMatch(/Kia Sportage.*12:05.*Layla.*02:30.*Sara.*23:59/);
});

test("an entry says what was asked, the answer in words, who gave it, who asked and the note", async () => {
  await showPast(
    pastPage([
      decided("PROFIT", "p9", TODAY, {
        vehicleLabel: "Kia Sportage", amount: 15400, outcome: "REFUSED", decidedByName: "Rami", askedByName: "Dana", decisionNote: "Too low",
      }),
      decided("REFUND", "r9", TODAY - 60_000, { customerName: "Sara", amount: 1250 }),
    ]),
  );
  expect(text()).toMatch(/Sell the Kia Sportage for 15,400 JOD\?.*Refused by Rami · 12:05.*Asked by Dana.*Note with the decision: Too low/);
  expect(text()).toMatch(/Return 1,250 JOD to Sara\?.*Approved by Rami · 12:04/);
  for (const name of ["Rami", "Dana", "Too low"]) expect(history().getAllByText(name)[0].tagName).toBe("BDI");
});

test("the facts of an entry open under it, with what is withheld, and nothing in it decides again", async () => {
  await showPast(
    pastPage([
      decided("PROFIT", "p9", TODAY, { vehicleLabel: "Kia Sportage", amount: 15400, reason: "He pays cash", withheld: ["PROFIT"] }),
      decided("NO_COSTS", "a9", TODAY - 1, { applicationId: "a9" as Decided["applicationId"], subject: "D-001042" }),
    ]),
  );
  expect(await facts(/Sell/)).toEqual(["Car: Kia Sportage", "Price asked for: 15,400 JOD"]);
  await facts(/nothing was spent/);
  expect(text()).toContain("With the request: He pays cash");
  expect(count("Some figures are not shown to you.")).toBe(1);
  expect(history().queryAllByRole("button")).toEqual([]);
  expect(history().queryAllByRole("link")).toEqual([]);
});

const PLAIN: [string, Decided][] = [
  ["Cash count sent for review", decided("CASH_DRAWER", "x1", TODAY)],
  ["The cash count matched", decided("CASH_DRAWER", "x2", TODAY, { difference: 0 })],
  ["The cash count is 20 JOD short", decided("CASH_DRAWER", "x3", TODAY, { difference: -20 })],
  ["Manual entry of 90 JOD", decided("MANUAL_JOURNAL", "j1", TODAY, { amount: 90 })],
  ["Manual entry", decided("MANUAL_JOURNAL", "j2", TODAY)],
  ["Payroll for 2026-11", decided("PAYROLL", "y1", TODAY, { subject: "2026-11" })],
];
test.each(PLAIN)("a decided request is not worded as one that still waits: %s", async (words, item) => {
  await showOne(item);
  expect(text()).toContain(words);
  expect(text()).not.toMatch(/needs|ready to approve/);
});

test("the note of a cash count is not given to anybody", async () => {
  await showOne(decided("CASH_DRAWER", "x1", TODAY, { reason: "Counted twice", expectedCash: 100, countedCash: 80, difference: -20 }));
  expect(await facts(/cash count/)).toContain("Counted: 80 JOD");
  expect(text()).toContain("Note on the count: Counted twice");
  expect(text()).not.toContain("With the request");
});

test("the cost of a decided car is named so that it is true whoever set it", async () => {
  await showOne(decided("VEHICLE_EDIT", "e9", TODAY, { requestType: "CREATE", vehicleLabel: "Nissan Leaf", amount: 14900, purchaseCost: 12000, reason: "White" }));
  expect(await facts(/Nissan Leaf/)).toEqual([
    "Car: Nissan Leaf",
    "Price: 14,900 JOD",
    "Cost on the request when it was decided: 12,000 JOD",
    "Notes: White",
  ]);
  expect(count("White")).toBe(1);
});

test("names that are not there are said to be missing", async () => {
  await showOne(decided("PROFIT", "p9", TODAY, { askedByName: undefined, decidedByName: " " }));
  expect(text()).toContain("Approved · the name of who decided is not available · 12:05");
  expect(text()).toContain("The name of who asked is not available");
  expect(text()).not.toMatch(/undefined|by\s*·/);
});

test("nothing decided is said only for a history that was read to its end", async () => {
  await showPast(undefined);
  expect(history().getAllByRole("status").at(-1)!.textContent).toContain("Loading the decisions");
  expect(text()).not.toContain(NOTHING);
  push(DECIDED, pastPage([], { unreadKinds: ["REFUND", "DEPOSIT"] }));
  expect(text()).toContain("We could not read these here: Money back to a customer and Deposit.");
  expect(text()).not.toContain(NOTHING);
  push(DECIDED, pastPage([], { olderThan: 5 }));
  expect(text()).toContain("No decisions found so far. There may be older ones.");
  expect(text()).not.toContain(NOTHING);
  expect(history().getByRole("button", { name: "Show older" })).toBeTruthy();
  push(DECIDED, new Error("PRIVATE_DETAIL"));
  expect(text()).not.toContain(NOTHING);
  push(DECIDED, pastPage([]));
  expect(text()).toContain(NOTHING);
  expect(history().queryAllByRole("button")).toEqual([]);
});

test("a history that failed says so and can be asked again, and what waits stays as it was", async () => {
  await showPast(new Error("PRIVATE_DETAIL"), [price]);
  expect(history().getByRole("alert").textContent).toContain("These decisions could not be loaded.");
  expect(page()).not.toContain("PRIVATE_DETAIL");
  expect(screen.getByRole("button", { name: /^Approve/ })).toBeTruthy();
  mock.answers.set(DECIDED, pastPage([decided("REFUND", "r9", TODAY, { customerName: "Sara", amount: 1250 })]));
  press("Try again", history());
  await waitFor(() => expect(text()).toContain("Sara"));
  expect(history().queryByRole("alert")).toBeNull();
});

test("one day over two pages has one heading, and show older asks from where the page ended", async () => {
  const asked: unknown[] = [];
  const first = pastPage([decided("PROFIT", "p9", TODAY, { vehicleLabel: "Kia Sportage" })], { olderThan: TODAY });
  const second = pastPage([decided("REFUND", "r9", TODAY - 60_000, { customerName: "Sara", amount: 1250 })]);
  mock.answers.set(DECIDED, (args: { before?: number }) => {
    asked.push(args);
    return args.before === undefined ? first : second;
  });
  show();
  await openHistory();
  press("Show older", history());
  await waitFor(() => expect(text()).toContain("Sara"));
  expect(asked.at(-1)).toEqual({ orgId, before: TODAY });
  expect(history().getAllByRole("heading")).toHaveLength(1);
  expect(history().queryByRole("button", { name: "Show older" })).toBeNull();
});

const SPORTAGE = decided("PROFIT", "p9", TODAY, { vehicleLabel: "Kia Sportage" });
const SARA = decided("REFUND", "r9", TODAY - 60_000, { customerName: "Sara", amount: 1250 });
/** What the server says to the first page and to every other; the same object each time, as Convex gives it. */
const byPage = (first?: DecidedPage, other?: DecidedPage | Error) => (args: { before?: number }) => (args.before === undefined ? first : other);
const olderButton = () => history().queryByRole("button", { name: "Show older" });
/** Opens a history of one car with older ones left, and asks for them; `answer` gives the older page. */
const askOlder = async ({ focused = true } = {}) => {
  const first = pastPage([SPORTAGE], { olderThan: TODAY });
  mock.answers.set(DECIDED, byPage(first));
  show();
  await openHistory();
  const button = olderButton()!;
  // A reader hears only what changes in a line that was there before.
  const line = history().getAllByRole("status").at(-1)!;
  expect(line.textContent).toBe("");
  if (focused) button.focus();
  fireEvent.click(button);
  expect(document.activeElement).toBe(focused ? button : document.body);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  return { button, line, answer: (older: DecidedPage | Error) => push(DECIDED, byPage(first, older)) };
};

const OLDER: [string, DecidedPage | Error, string, string | null][] = [
  ["adds some and leaves more", pastPage([SARA], { olderThan: 9 }), "Older decisions were added.", null],
  ["holds none and leaves more", pastPage([], { olderThan: 9 }), "None found there. There may be older ones.", null],
  ["is the last one", pastPage([SARA]), "There are no older decisions.", "Sara"],
  ["is the last one and lacks a kind", pastPage([SARA], { unreadKinds: ["DEPOSIT"] }), "Older decisions were added.", "Deposit"],
  ["fails", new Error("PRIVATE_DETAIL"), "", "These decisions could not be loaded."],
];
test.each(OLDER)("an older page that %s is said, and focus is not lost", async (_, older, said, landsOn) => {
  const { button, line, answer } = await askOlder();
  answer(older);
  expect(line.isConnected).toBe(true);
  expect(line.textContent).toBe(said);
  if (landsOn === null) {
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-disabled")).toBe("false");
  } else {
    expect(olderButton()).toBeNull();
    // Focus is on the page that came, so that the next step is into it.
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.textContent).toContain(landsOn);
    expect(document.activeElement?.textContent).not.toContain("Kia Sportage");
  }
});

test("an older page that comes does not take focus from where the person went", async () => {
  const { answer } = await askOlder();
  const elsewhere = title().closest("summary")!;
  elsewhere.tabIndex = 0;
  elsewhere.focus();
  answer(pastPage([SARA]));
  expect(document.activeElement).toBe(elsewhere);
});

test("an older page gives no focus to a person who had none", async () => {
  const { button, answer } = await askOlder({ focused: false });
  answer(pastPage([SARA]));
  expect(button.isConnected).toBe(false);
  expect(document.activeElement).toBe(document.body);
});

test("a pending older page leaves focus alone after its button is blurred", async () => {
  const { button, answer } = await askOlder();
  button.blur();
  expect(document.activeElement).toBe(document.body);
  answer(pastPage([SARA]));
  expect(button.isConnected).toBe(false);
  expect(document.activeElement).toBe(document.body);
});

test("focus stays in history if a refresh removes the pending older page", async () => {
  const { button } = await askOlder();
  push(DECIDED, byPage(pastPage([SPORTAGE])));

  expect(button.isConnected).toBe(false);
  expect(document.activeElement).toBe(history().getByRole("list"));
});

test("recovering a gap keeps the same expanded decision and focused summary", async () => {
  const first = pastPage([SPORTAGE, SARA], { olderThan: TODAY, unreadKinds: ["REFUND"] });
  mock.answers.set(DECIDED, byPage(first));
  show();
  await openHistory();
  fireEvent.click(olderButton()!);
  push(DECIDED, byPage(first, new Error("PRIVATE_DETAIL")));

  const summary = history().getByText(/Sara/).closest("summary")!;
  fireEvent.click(summary);
  await waitFor(() => expect(summary.closest("details")?.open).toBe(true));
  summary.focus();
  push(DECIDED, byPage(first, pastPage([SARA])));

  expect(history().getByText(/Sara/, { selector: "summary bdi" }).closest("summary")).toBe(summary);
  expect(summary.closest("details")?.open).toBe(true);
  expect(document.activeElement).toBe(summary);
});

const LACKING: [string, DecidedPage | Error, string][] = [
  ["failed", new Error("PRIVATE_DETAIL"), "These decisions could not be loaded."],
  ["lacks a kind", pastPage([SPORTAGE], { unreadKinds: ["REFUND"] }), "Money back to a customer"],
];
test.each(LACKING)("a page that %s keeps all it says while it is asked again, and then focus is on it", async (_, lacking, words) => {
  await showPast(lacking);
  const button = history().getByRole("button", { name: "Try again" });
  const before = count("Kia Sportage");
  const asked = vi.fn();
  mock.answers.set(DECIDED, asked);
  button.focus();
  fireEvent.click(button);
  await waitFor(() => expect(asked).toHaveBeenCalled());
  expect(text()).toContain(words);
  expect(count("Kia Sportage")).toBe(before);
  expect(button.isConnected).toBe(true);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(button.textContent).toBe("Loading the decisions…");
  expect(document.activeElement).toBe(button);
  // Pressing it once more asks nothing: that would let go of the answer that is on its way.
  asked.mockClear();
  fireEvent.click(button);
  expect(asked).not.toHaveBeenCalled();
  push(DECIDED, pastPage([SPORTAGE, SARA]));
  expect(button.isConnected).toBe(false);
  expect(text()).not.toContain(words);
  expect(document.activeElement).not.toBe(document.body);
  expect(document.activeElement).toBe(history().getByText(/Kia Sportage/).closest("li"));
});

const BOTH: [string, string][] = [
  ["Show older", "Sara"],
  ["Try again", "Kia Sportage"],
];
test.each(BOTH)("of two pages that were asked for, focus goes to the last one: %s", async (last, landsOn) => {
  mock.answers.set(DECIDED, byPage(pastPage([SPORTAGE], { olderThan: TODAY, unreadKinds: ["DEPOSIT"] })));
  show();
  await openHistory();
  for (const name of last === "Show older" ? ["Try again", last] : ["Show older", last]) {
    const button = history().getByRole("button", { name });
    // From here on the first page has no answer either, until both come together.
    if (name === "Try again") mock.answers.set(DECIDED, byPage());
    button.focus();
    fireEvent.click(button);
  }
  push(DECIDED, byPage(pastPage([SPORTAGE], { olderThan: TODAY }), pastPage([SARA])));
  await waitFor(() => expect(text()).toContain("Sara"));
  expect(history().queryAllByRole("button")).toEqual([]);
  await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  expect(document.activeElement?.textContent).toContain(landsOn);
  expect(document.activeElement?.textContent).not.toContain(landsOn === "Sara" ? "Kia Sportage" : "Sara");
});

test("a day has one heading, and its answers stand newest first, when pages overlap", async () => {
  const YESTERDAY = TODAY - 86_400_000;
  const omar = decided("REFUND", "r8", YESTERDAY, { customerName: "Omar", amount: 90 });
  const { answer } = await askOlder();
  answer(pastPage([SARA]));
  push(DECIDED, byPage(pastPage([SPORTAGE, omar], { unreadKinds: ["DEPOSIT"] }), pastPage([SARA])));
  expect(history().getAllByRole("heading").map((day) => day.textContent)).toEqual(["Today", "Yesterday"]);
  expect(text()).toMatch(/Today.*Kia Sportage.*Sara.*Yesterday.*Omar/);
});

const UPDATING: ["en" | "ar", string][] = [
  ["en", "Updating decisions…"],
  ["ar", "عم نحدّث القرارات…"],
];
test.each(UPDATING)("a decision update is announced above the list in one lasting line: %s", async (locale, words) => {
  mock.locale = locale;
  await showPast(pastPage([SPORTAGE], { olderThan: TODAY }));
  const line = history().getAllByRole("status")[0];
  expect(line.textContent).toBe("");
  const newest = decided("REFUND", "r7", TODAY + 60_000, { customerName: "Huda", amount: 70 });
  const first = pastPage([newest], { olderThan: newest.decidedAt });
  push(DECIDED, byPage(first));
  expect(line.textContent).toBe(words);
  expect(line.className).not.toContain("sr-only");
  expect(line.compareDocumentPosition(history().getByText(/Kia Sportage/))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(text()).not.toContain("Huda");
  push(DECIDED, byPage(first, pastPage([SPORTAGE])));
  expect(line.isConnected).toBe(true);
  expect(line.textContent).toBe("");
  expect(text()).toMatch(/Huda.*Kia Sportage/);
});

test("a new confirmation of a deal stays until the history shows it, not an older one of the same deal", async () => {
  const older = decided("NO_COSTS", "a1", TODAY, { subject: "D-001042", askedAt: noCosts.askedAt - 1 });
  mock.answers.set(DECIDED, pastPage([older], { olderThan: TODAY }));
  show([noCosts]);
  press("Confirm nothing was spent");
  await send("Confirm nothing was spent");
  await openHistory();
  expect(text()).toMatch(/You decided just now.*D-001042.*Today.*D-001042/);
  // The server's own time of the answer, which this computer's clock need not agree with.
  const first = pastPage([{ ...older, decidedAt: TODAY + 1, askedAt: noCosts.askedAt }], { olderThan: TODAY + 1 });
  push(DECIDED, byPage(first));
  expect(text()).toContain("You decided just now");
  push(DECIDED, byPage(first, pastPage([])));
  expect(count("D-001042")).toBe(1);
  expect(text()).not.toContain("You decided just now");
});

test("an answer given now is shown until the history has it, and then only once", async () => {
  show([price]);
  press("Refuse");
  await send("Refuse");
  expect(title().closest("summary")!.textContent).toContain("One answer from you just now");
  await openHistory();
  expect(text()).toMatch(/You decided just now.*Sell the Kia Sportage.*Refused/);
  push(DECIDED, new Error("no"));
  expect(count("Kia Sportage")).toBe(1);
  push(DECIDED, pastPage([], { unreadKinds: ["PROFIT"] }));
  expect(count("Kia Sportage")).toBe(1);
  push(DECIDED, pastPage([]));
  expect(count("Kia Sportage")).toBe(1);
  expect(text()).not.toContain(NOTHING);
  push(DECIDED, pastPage([decided("PROFIT", "p1", NOW, { askedAt: price.askedAt, vehicleLabel: "Kia Sportage", amount: 15400, outcome: "REFUSED" })]));
  expect(count("Kia Sportage")).toBe(1);
  expect(text()).not.toContain("You decided just now");
  expect(text()).toContain("Refused by Rami");
});

test("two confirmations of one deal give way to the one the server keeps", async () => {
  show([noCosts]);
  press("Confirm nothing was spent");
  await send("Confirm nothing was spent");
  push(FEED, feed([{ ...noCosts, declarationVersion: 4 }]));
  press("Confirm nothing was spent");
  await send("Confirm nothing was spent");
  await openHistory();
  expect(count("D-001042")).toBe(2);
  push(DECIDED, pastPage([decided("NO_COSTS", "a1", NOW, { askedAt: noCosts.askedAt, subject: "D-001042" })]));
  expect(count("nothing was spent")).toBe(1);
});
