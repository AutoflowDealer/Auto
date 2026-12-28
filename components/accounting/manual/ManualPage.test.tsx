/** The manual entries through their real address (SCRUM-1207): whose turn it is, and what a decision sends. */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ar, decide, en } from "../__fixtures__/manualJournalScreenKit";
import { ACCOUNTS, draft, DRAFTS, ME, reversal, REVERSALS, server, usualDay } from "../journal/__fixtures__/booksServer";
import { openPart, page, press, pressNamed, theWindow, type, windowGone, words } from "../journal/__fixtures__/openBooks";

const state = vi.hoisted(() => ({ locale: "en" }));
vi.mock("convex/react", async () => (await import("../journal/__fixtures__/booksServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/manual",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));

beforeEach(() => {
  usualDay();
  state.locale = "en";
  vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "autoflow-locale" ? state.locale : null), setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const top = () => words(document.getElementById("manual-entries-waiting")?.closest("section"));
const drafts = () => screen.queryAllByTestId("manual-journal-draft-card");
const requests = () => screen.queryAllByTestId("manual-journal-reversal-card");
const button = (testId: string) => screen.getByTestId<HTMLButtonElement>(testId);
const mine = { createdBy: "me", creatorName: "Sample" };

describe("the sentence at the top", () => {
  test("says how many need this person, and that the books have not changed", async () => {
    await openPart("manual");
    expect(top()).toContain("Two entries need your decision.");
    expect(top()).toContain(en.ManYourTurn);
    expect(top()).toContain(en.ManYoursNote);
  });

  test("whoever wrote it is told someone else approves", async () => {
    server.answers[DRAFTS] = [draft(mine)];
    server.answers[REVERSALS] = [];
    await openPart("manual");
    expect(top()).toContain("One entry is waiting for a decision.");
    expect(top()).toContain(en.ManOthersTurn);
    expect(words(drafts()[0])).toContain(en.ManOwnDraft);
    expect(button("approve-draft-btn").disabled).toBe(true);
    expect(button("reject-draft-btn").disabled).toBe(true);
  });

  test("only the ones of others are counted as this person's turn", async () => {
    server.answers[DRAFTS] = [draft(mine), draft({ _id: "draft_2" }), draft({ _id: "draft_3" })];
    server.answers[REVERSALS] = [reversal({ requestedBy: "me" })];
    await openPart("manual");
    expect(top()).toContain("Two entries need your decision.");
  });

  test("a list at the server's limit is said as at least", async () => {
    server.answers[REVERSALS] = Array.from({ length: 100 }, (_, index) => reversal({ requestId: `req_${index}` }));
    await openPart("manual");
    expect(top()).toContain("At least 101 entries are waiting for a decision.");
  });

  test("none is said only once both lists were read", async () => {
    server.answers[DRAFTS] = [];
    server.answers[REVERSALS] = undefined;
    const { changed } = await openPart("manual");
    expect(words(page())).not.toContain(en.ManNone);
    changed(() => Object.assign(server.answers, { [DRAFTS]: undefined, [REVERSALS]: [] }));
    expect(words(page())).not.toContain(en.ManNone);
    changed(() => { server.answers[DRAFTS] = []; });
    expect(words(page())).toContain(en.ManNone);
    expect(words(page())).toContain(en.ManNoDrafts);
  });

  test("while it is not known who is looking, it claims no turn and nobody can approve", async () => {
    server.answers[ME] = undefined;
    await openPart("manual");
    expect(top()).toContain(en.ManSomeonesTurn);
    expect(button("approve-draft-btn").disabled).toBe(true);
    expect(button("approve-reversal-btn").disabled).toBe(true);
  });
});

describe("a list that could not be read", () => {
  test("new entries: it says so, says neither none nor a count, and the other list stands", async () => {
    server.answers[DRAFTS] = new Error("synthetic");
    await openPart("manual");
    const alerts = screen.getAllByRole("alert").map(words).join(" ");
    expect(alerts).toContain(en.ManUnread);
    expect(alerts).toContain(en.ManDraftsUnread);
    expect(words(page())).not.toContain(en.ManNone);
    expect(words(page())).not.toContain(en.ManNoDrafts);
    expect(requests()).toHaveLength(1);
  });

  test("requests to reverse: it says so, and the new entries stand", async () => {
    server.answers[REVERSALS] = new Error("synthetic");
    await openPart("manual");
    const alerts = screen.getAllByRole("alert").map(words).join(" ");
    expect(alerts).toContain(en.ManUnread);
    expect(alerts).toContain(en.ManReversalsUnread);
    expect(words(page())).not.toContain(en.NoPendingManualJournalReversals);
    expect(drafts()).toHaveLength(1);
  });
});

describe("a decision", () => {
  test("approving repeats the entry with its amounts, and sends the entry and nothing else", async () => {
    server.answers[DRAFTS] = [draft({ lines: [{ accountId: "acc_cash", debitMinor: 316_854, creditMinor: 0 }, { accountId: "acc_sales", debitMinor: 0, creditMinor: 316_854 }] })];
    await openPart("manual");
    press("approve-draft-btn");
    expect(server.sent).toEqual([]);
    expect(words(theWindow())).toContain("Pending draft");
    expect(words(theWindow())).toContain("JOD 316.854");
    expect(words(theWindow())).toContain("20 December 2026");
    decide();
    await windowGone();
    expect(server.sent).toEqual([{ name: "financialAudit:approveManualJournal", args: { orgId: "org-a", draftId: "draft_1" } }]);
  });

  test("refusing needs a reason, and sends it as it was typed", async () => {
    await openPart("manual");
    press("reject-draft-btn");
    type("refuse-why", "   ");
    decide();
    expect(words(within(theWindow()!).getByRole("alert"))).toBe(en.ManRefuseWhyMissing);
    expect(server.sent).toEqual([]);
    type("refuse-why", "Wrong account");
    decide();
    await windowGone();
    expect(server.sent).toEqual([
      { name: "financialAudit:rejectManualJournal", args: { orgId: "org-a", draftId: "draft_1", rejectionReason: "Wrong account" } },
    ]);
  });

  test("approving a reversal and leaving the entry as it is send the request and nothing else", async () => {
    await openPart("manual");
    press("approve-reversal-btn");
    expect(words(theWindow())).toContain("Reverse entry JE-000042?");
    expect(words(theWindow())).toContain("23 December 2026");
    decide();
    await windowGone();
    press("dismiss-reversal-btn");
    decide();
    await windowGone();
    const args = { orgId: "org-a", requestId: "req_1" };
    expect(server.sent).toEqual([
      { name: "manualJournalReversal:approveManualJournalReversal", args },
      { name: "manualJournalReversal:dismissManualJournalReversal", args },
    ]);
  });

  test("a quick second press sends nothing more", async () => {
    let answer = () => {};
    server.command.mockReturnValue(new Promise<void>((done) => { answer = done; }));
    await openPart("manual");
    press("approve-draft-btn");
    const once = screen.getByTestId("decide-btn");
    once.click();
    once.click();
    expect(server.sent).toHaveLength(1);
    answer();
    await windowGone();
  });

  test.each([
    ["approve-draft-btn", DRAFTS, []],
    ["approve-draft-btn", DRAFTS, [draft({ memo: "Another thing" })]],
    ["reject-draft-btn", DRAFTS, []],
    ["approve-reversal-btn", REVERSALS, [reversal({ reversalDate: Date.UTC(2026, 11, 24) })]],
    ["dismiss-reversal-btn", REVERSALS, []],
  ])("an entry decided meanwhile is sent nothing (%s, case %#)", async (asked, list, now) => {
    const { changed } = await openPart("manual");
    press(asked);
    if (asked === "reject-draft-btn") type("refuse-why", "Wrong account");
    changed(() => { server.answers[list as string] = now; });
    decide();
    expect(words(theWindow())).toContain(en.ManMoved);
    expect(server.sent).toEqual([]);
  });

  test("what the server refuses is said in the window, and what was typed stays", async () => {
    server.command.mockRejectedValue(new Error("synthetic"));
    const { changed } = await openPart("manual");
    press("reject-draft-btn");
    type("refuse-why", "Wrong account");
    decide();
    await waitFor(() => expect(within(theWindow()!).getByRole("alert").textContent).toBeTruthy());
    changed(() => { server.answers[DRAFTS] = new Error("synthetic"); });
    changed(() => { server.answers[DRAFTS] = [draft()]; });
    expect(screen.getByTestId<HTMLTextAreaElement>("refuse-why").value).toBe("Wrong account");
  });
});

describe("who sees what", () => {
  test("without the permission to write entries the page says whose work it is, and asks for no list", async () => {
    server.permissions = ["view:finance"];
    await openPart("manual");
    expect(words(page())).toContain(en.ManNotYours);
    expect(screen.queryByTestId("new-manual-journal-btn")).toBeNull();
    expect(server.asked.filter(({ name }) => name === DRAFTS || name === REVERSALS)).toEqual([]);
  });

  test("a window that decides closes when the permission is taken away", async () => {
    const { changed } = await openPart("manual");
    press("approve-draft-btn");
    changed(() => { server.permissions = ["view:finance"]; });
    await waitFor(() => expect(theWindow()).toBeNull());
    expect(server.sent).toEqual([]);
  });
});

describe("writing an entry", () => {
  test("the window opens from the page, and accounts that could not be read are said", async () => {
    server.answers[ACCOUNTS] = new Error("synthetic");
    await openPart("manual");
    press("new-manual-journal-btn");
    expect(words(theWindow())).toContain(en.ManWriteUnread);
    pressNamed(en.Close);
    await windowGone();
  });
});

test("Arabic: the sentence, the turn and the buttons are in Arabic", async () => {
  state.locale = "ar";
  await openPart("manual");
  expect(top()).toContain(ar.ManYourTurn);
  expect(top()).toContain("قيدين ناطرين قرارك.");
  expect(words(drafts()[0])).toContain(ar.ManApprove);
  expect(words(drafts()[0])).toContain("JOD 5.000");
});
