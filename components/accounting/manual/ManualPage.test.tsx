/** The manual entries through their real address (SCRUM-1207): whose turn it is, and what a decision sends. */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  ACCOUNTS as CHART, ar, BANKS as BANK_LIST, decide, en, installPointerStubs, pickOption, setAmount, setDate, setMemo, setSideCredit,
  submitCreate,
} from "../__fixtures__/manualJournalScreenKit";
import { ACCOUNTS, BANKS, draft, DRAFTS, ME, reversal, REVERSALS, server, usualDay } from "../journal/__fixtures__/booksServer";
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
/** The server looks at the newest 500 requests and does not say when it left some out. */
const olderMayWait = "We look at the newest 500 requests to reverse an entry. An older one may still be waiting.";

describe("the sentence at the top", () => {
  test("says how many need this person, and that the books have not changed", async () => {
    await openPart("manual");
    expect(top()).toContain("2 entries need your decision.");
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
    expect(top()).toContain("2 entries need your decision.");
  });

  test("a list at the server's limit is said as at least", async () => {
    server.answers[REVERSALS] = Array.from({ length: 100 }, (_, index) => reversal({ requestId: `req_${index}` }));
    await openPart("manual");
    expect(top()).toContain("At least 101 entries are waiting for a decision.");
  });

  test("that it found none is said only once both lists were read, and older ones may still wait", async () => {
    server.answers[DRAFTS] = [];
    server.answers[REVERSALS] = undefined;
    const { changed } = await openPart("manual");
    expect(top()).toBe("");
    changed(() => Object.assign(server.answers, { [DRAFTS]: undefined, [REVERSALS]: [] }));
    expect(top()).toBe("");
    changed(() => { server.answers[DRAFTS] = []; });
    expect(top()).toContain("We found no entry waiting for a decision.");
    expect(top()).toContain(olderMayWait);
    expect(words(page())).toContain(en.ManNoDrafts);
    expect(words(page())).toContain("None is waiting among the newest 500 requests.");
    expect(words(page())).not.toMatch(/No entries are waiting|No one has asked/);
  });

  test("a few requests are what was found, not proof that no older one waits", async () => {
    server.answers[DRAFTS] = [];
    server.answers[REVERSALS] = [reversal(), reversal({ requestId: "req_2" })];
    await openPart("manual");
    expect(top()).toContain("2 entries need your decision.");
    expect(top()).toContain(olderMayWait);
  });

  test("while it is not known who is looking, it claims no turn and nobody can decide", async () => {
    server.answers[ME] = undefined;
    await openPart("manual");
    expect(top()).toContain(en.ManSomeonesTurn);
    expect(button("approve-draft-btn").disabled).toBe(true);
    expect(button("reject-draft-btn").disabled).toBe(true);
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
    expect(top()).toBe("");
    expect(words(page())).not.toContain(en.ManNoDrafts);
    expect(requests()).toHaveLength(1);
  });

  test("requests to reverse: it says so, and the new entries stand", async () => {
    server.answers[REVERSALS] = new Error("synthetic");
    await openPart("manual");
    const alerts = screen.getAllByRole("alert").map(words).join(" ");
    expect(alerts).toContain(en.ManUnread);
    expect(alerts).toContain(en.ManReversalsUnread);
    expect(top()).toBe("");
    expect(words(page())).not.toContain("None is waiting");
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

  test.each([
    ["approve-draft-btn", DRAFTS],
    ["reject-draft-btn", DRAFTS],
    ["approve-reversal-btn", REVERSALS],
    ["dismiss-reversal-btn", REVERSALS],
  ])("what can no longer be read is not decided on an old copy, and what was typed stays (%s)", async (asked, list) => {
    const { changed } = await openPart("manual");
    press(asked);
    if (asked === "reject-draft-btn") type("refuse-why", "Wrong account");
    const was = server.answers[list];
    changed(() => { server.answers[list] = new Error("synthetic"); });
    decide();
    expect(server.sent).toEqual([]);
    expect(button("decide-btn").disabled).toBe(true);
    expect(words(within(theWindow()!).getByRole("alert"))).toContain(en.JourUnchecked);

    // While it is read again there is no good read either.
    server.answers[list] = undefined;
    pressNamed(en.WorkRetry, theWindow()!);
    decide();
    expect(server.sent).toEqual([]);

    changed(() => { server.answers[list] = was; });
    decide();
    await windowGone();
    expect(server.sent).toHaveLength(1);
    if (asked === "reject-draft-btn") expect(server.sent[0].args.rejectionReason).toBe("Wrong account");
  });

  test.each(["approve-draft-btn", "reject-draft-btn", "approve-reversal-btn", "dismiss-reversal-btn"])(
    "a held Enter or a double click on %s decides nothing: the window opens at its title",
    async (asked) => {
      await openPart("manual");
      press(asked);
      await waitFor(() => expect(theWindow()!.contains(document.activeElement)).toBe(true));
      expect(document.activeElement).toBe(within(theWindow()!).getByRole("heading"));
      // The second click of a double click lands on the window that the first one opened.
      if (asked === "reject-draft-btn") type("refuse-why", "Wrong account");
      fireEvent.click(button("decide-btn"), { detail: 2 });
      expect(server.sent).toEqual([]);
      fireEvent.click(button("decide-btn"), { detail: 1 });
      await windowGone();
      expect(server.sent).toHaveLength(1);
    },
  );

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

  const written = async (firstAccount = /Cash on hand/) => {
    installPointerStubs();
    const view = await openPart("manual");
    press("new-manual-journal-btn");
    setMemo("Rent put in the right month");
    setDate("2026-12-20");
    await pickOption("journal-line-account-0", firstAccount);
    await pickOption("journal-line-account-1", /Vehicle sales/);
    await setSideCredit(1);
    setAmount(0, "316.854");
    setAmount(1, "316.854");
    return view;
  };
  const args = {
    orgId: "org-a", memo: "Rent put in the right month", accountingDate: Date.UTC(2026, 11, 20), expectedCurrency: "JOD",
    lines: [{ accountId: "acc_cash", debitMinor: 316_854, creditMinor: 0 }, { accountId: "acc_sales", debitMinor: 0, creditMinor: 316_854 }],
    idempotencyKey: expect.any(String),
  };

  test("a try whose answer was lost is sent again with the same key", async () => {
    server.command.mockRejectedValueOnce(new Error("synthetic"));
    await written();
    await submitCreate();
    await waitFor(() => expect(within(theWindow()!).getByRole("alert").textContent).toBeTruthy());
    await submitCreate();
    await windowGone();
    expect(server.sent).toHaveLength(2);
    expect(server.sent[1]).toEqual({ name: "financialAudit:createManualJournal", args });
    expect(server.sent[1].args.idempotencyKey).toBe(server.sent[0].args.idempotencyKey);
  });

  test("while the accounts cannot be read nothing can be sent, and then everything typed is there with the same key", async () => {
    server.command.mockRejectedValueOnce(new Error("synthetic"));
    const { changed } = await written();
    await submitCreate();
    await waitFor(() => expect(within(theWindow()!).getByRole("alert").textContent).toBeTruthy());

    changed(() => { server.answers[ACCOUNTS] = new Error("synthetic"); });
    expect(words(theWindow())).toContain(en.ManWriteUnread);
    expect(screen.queryByTestId("submit-manual-journal-btn")).toBeNull();

    server.answers[ACCOUNTS] = CHART;
    pressNamed(en.WorkRetry, theWindow()!);
    await submitCreate();
    await windowGone();
    expect(server.sent).toHaveLength(2);
    expect(server.sent[1]).toEqual({ name: "financialAudit:createManualJournal", args });
    expect(server.sent[1].args.idempotencyKey).toBe(server.sent[0].args.idempotencyKey);
  });

  test.each([
    ["accounts", ACCOUNTS, CHART],
    ["banks", BANKS, BANK_LIST],
  ])("an entry on a bank is not sent while the %s are read again, and then it names its bank", async (_what, list, answer) => {
    const { changed } = await written(/Bank control/);
    await pickOption("journal-line-bank-0", /Main JOD bank/);
    changed(() => { server.answers[list] = new Error("synthetic"); });
    // The currency of the dealership is known at once, and this list is not.
    server.answers[list] = undefined;
    pressNamed(en.WorkRetry, theWindow()!);
    expect.soft(button("submit-manual-journal-btn").disabled).toBe(true);
    await act(async () => { fireEvent.submit(theWindow()!.querySelector("form")!); });
    expect.soft(server.sent).toEqual([]);

    changed(() => { server.answers[list] = answer; });
    await submitCreate();
    await windowGone();
    const [bankLine, salesLine] = args.lines;
    expect(server.sent).toEqual([{
      name: "financialAudit:createManualJournal",
      args: { ...args, lines: [{ ...bankLine, accountId: "acc_bank", bankAccountId: "bank_jod" }, salesLine] },
    }]);
  });

  test("amounts typed in one currency are not sent in another that came with the accounts", async () => {
    const { changed } = await written();
    changed(() => { server.answers[ACCOUNTS] = new Error("synthetic"); });
    server.answers[ACCOUNTS] = CHART.map((account) => ({ ...account, currencyRestriction: "USD" }));
    pressNamed(en.WorkRetry, theWindow()!);
    expect(words(screen.getByTestId("manual-journal-currency-drift"))).toMatch(/JOD.*USD/);
    expect(button("submit-manual-journal-btn").disabled).toBe(true);
    expect(server.sent).toEqual([]);
  });
});

test("Arabic: the sentence, the turn and the buttons are in Arabic", async () => {
  state.locale = "ar";
  await openPart("manual");
  expect(top()).toContain(ar.ManYourTurn);
  expect(top()).toContain("قيدين ناطرين قرارك.");
  expect(words(drafts()[0])).toContain(ar.ManApprove);
  expect(words(drafts()[0])).toContain("5.000 د.أ.");
});
