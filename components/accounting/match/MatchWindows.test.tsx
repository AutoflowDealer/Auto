/** Every action of the page that matches a statement: what it sends, what it refuses, and what survives (SCRUM-1207). */
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("convex/react", async () => (await import("../cash/__fixtures__/cashServer")).convexReact());
vi.mock("@/components/ui/sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/match",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import { ACCOUNTANT, askedFor, LOOKS_ONLY, MAIN, NOW, SECOND, sentTo, server } from "../cash/__fixtures__/cashServer";
import { openPart, openRow, openWindow, page, press, rowOf, said, type, windowGone, words } from "../cash/__fixtures__/openCash";
import {
  chosen, CHOSEN, DEPOSIT, DONE, FEE, found, FOUND, line, LINES, MATCH, ours, REFUND, RENT, RETURNS, SKIP, UNDO, UPLOAD, usualStatement,
} from "./__fixtures__/matchServer";

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  toast.success.mockReset();
  usualStatement();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const MOVED = "This changed while the window was open.";
const main = () => document.querySelector<HTMLElement>("main")!;const openOn = (name: string, action: RegExp) => openWindow(rowOf(name), action);

describe("matching a line", () => {
  test("with one found, both sides are shown and that one is sent", async () => {
    await openPart("match");
    const dialog = await openWindow(page(), "Match the next line");
    expect(words(dialog)).toMatch(/At the bank ?Transfer out 7731 ?Ours ?Showroom rent ?Day at the bank ?20 December ?Our day ?19 December ?Amount ?-350 JOD/);
    expect(server.sent).toEqual([]);
    press(dialog, "Match it");
    await windowGone();
    expect(server.sent).toEqual([{ name: MATCH, args: { orgId: "org-a", statementLineId: "rent", journalLineId: "j-1" } }]);
  });

  test("with several found, nothing is sent until one is chosen", async () => {
    await openPart("match");
    const dialog = await openOn("Cash deposit", /^Choose one/);
    const choices = within(dialog).getAllByRole<HTMLInputElement>("radio");
    expect(choices.map(({ checked }) => checked)).toEqual([false, false]);
    expect(words(dialog)).toContain("A movement with no description · 21 December");
    press(dialog, "Match it");
    expect(await said(dialog)).toBe("Choose the movement.");
    expect(server.sent).toEqual([]);
    fireEvent.click(choices[1]!);
    press(dialog, "Match it");
    await windowGone();
    expect(sentTo(MATCH)).toEqual([{ orgId: "org-a", statementLineId: "deposit", journalLineId: "j-3" }]);
  });

  const options = (dialog: HTMLElement) => within(dialog).getAllByRole("radio").map((one) => words(one.closest("label")));

  test("the nearest is first, as the server sends them, and it is not chosen for anyone", async () => {
    server.answers[FOUND] = [found(RENT), found(DEPOSIT, ours("j-2", "Sale of a car", 16), ours("j-3", "Part payment", 19)), found(FEE)];
    await openPart("match");
    const dialog = await openOn("Cash deposit", /^Choose one/);
    expect(options(dialog)).toEqual(["Part payment · 19 December", "Sale of a car · 16 December"]);
    expect(within(dialog).getAllByRole<HTMLInputElement>("radio").map(({ checked }) => checked)).toEqual([false, false]);
    expect(words(dialog)).toContain("The nearest comes first.");
    expect(words(dialog)).not.toContain("there may be others");
    expect(words(dialog)).not.toContain("tell them apart");
  });

  test("with five, the most the server returns, the window says there may be others", async () => {
    server.answers[FOUND] = [found(DEPOSIT, ...[19, 18, 17, 16, 15, 14].map((day) => ours(`j-${day}`, "Sale of a car", day)))];
    await openPart("match");
    const dialog = await openOn("Cash deposit", /^Choose one/);
    expect(options(dialog)).toHaveLength(5);
    expect(words(dialog)).toContain("These are the 5 nearest, and there may be others.");
  });

  test("those that look the same are numbered, and the window says our records do not tell them apart", async () => {
    // The browser shows a run of spaces or a new line as one space.
    server.answers[FOUND] = [found(DEPOSIT, ours("j-2", "Sale of a car"), ours("j-3", "Part payment"), ours("j-4", "Sale  of\na car"))];
    await openPart("match");
    const dialog = await openOn("Cash deposit", /^Choose one/);
    expect(options(dialog)).toEqual(["Sale of a car · 19 December · 1 of 2", "Part payment · 19 December", "Sale of a car · 19 December · 2 of 2"]);
    expect(words(dialog)).toContain("Our records show nothing here to tell them apart.");
    fireEvent.click(within(dialog).getAllByRole("radio")[2]!);
    press(dialog, "Match it");
    await windowGone();
    expect(sentTo(MATCH)).toEqual([{ orgId: "org-a", statementLineId: "deposit", journalLineId: "j-4" }]);
  });

  test("the server's own reason for refusing is shown, and the window stays", async () => {
    server.command.mockRejectedValueOnce(new ConvexError("This ledger line is already matched to another statement line."));
    await openPart("match");
    const dialog = await openOn("Transfer out 7731", /^Same one/);
    press(dialog, "Match it");
    expect(await said(dialog)).toContain("already matched to another statement line");
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("skipping and undoing", () => {
  test("a line is skipped only with a reason, which is kept while the window is closed and sent as typed", async () => {
    await openPart("match");
    let dialog = await openOn("Account fee", /^Skip it/);
    type(dialog, "Why?", "  ");
    press(dialog, "Skip it");
    expect(await said(dialog)).toBe("Write the reason.");
    expect(server.sent).toEqual([]);
    type(dialog, "Why?", "Bank error ");
    press(dialog, "Go back");
    dialog = await openOn("Cash deposit", /^Skip it/);
    expect(within(dialog).getByLabelText<HTMLTextAreaElement>("Why?").value).toBe("");
    press(dialog, "Go back");
    dialog = await openOn("Account fee", /^Skip it/);
    press(dialog, "Skip it");
    await windowGone();
    expect(server.sent).toEqual([{ name: SKIP, args: { orgId: "org-a", statementLineId: "fee", reason: "Bank error " } }]);
  });

  test("a match is undone after a question", async () => {
    await openPart("match");
    const dialog = await openWindow(openRow("Matched"), /^Undo the match: Card sales/);
    expect(words(dialog)).toContain("No balance changes.");
    expect(server.sent).toEqual([]);
    press(dialog, "Undo it");
    await windowGone();
    expect(server.sent).toEqual([{ name: UNDO, args: { orgId: "org-a", statementLineId: "done" } }]);
  });

  test("one that ends late does not close the window of another line", async () => {
    let finish: (value: unknown) => void = () => undefined;
    server.command.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const view = await openPart("match");
    const first = await openOn("Transfer out 7731", /^Same one/);
    press(first, "Match it");
    // The account is changed and back: the window that was sending is gone, and another is opened.
    view.changed(() => { server.permissions = LOOKS_ONLY; });
    expect(screen.queryByRole("dialog")).toBeNull();
    view.changed(() => { server.permissions = ACCOUNTANT; });
    if (screen.queryByRole("dialog")) press(screen.getByRole("dialog"), "Go back");
    const second = await openOn("Account fee", /^Skip it/);
    finish("done");
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("dialog")).toBe(second);
    expect(words(second)).toContain("Skip the line");
  });
});

describe("a line that moved meanwhile is sent nothing", () => {
  test.each([
    ["matched by someone else", () => { server.answers[LINES] = [{ ...RENT, status: "MATCHED" }, DEPOSIT, FEE, DONE]; }],
    ["our movement went to another line", () => { server.answers[FOUND] = [found(RENT), found(DEPOSIT), found(FEE)]; }],
  ])("matching: %s", async (_, change) => {
    const view = await openPart("match");
    const dialog = await openOn("Transfer out 7731", /^Same one/);
    view.changed(change);
    press(dialog, "Match it");
    expect(await said(dialog)).toContain(MOVED);
    expect(server.sent).toEqual([]);
  });

  test("skipping, and undoing", async () => {
    const view = await openPart("match");
    let dialog = await openOn("Account fee", /^Skip it/);
    type(dialog, "Why?", "Not ours");
    view.changed(() => { server.answers[LINES] = [RENT, DEPOSIT, { ...FEE, status: "MATCHED" }, DONE]; });
    press(dialog, "Skip it");
    expect(await said(dialog)).toContain(MOVED);
    press(dialog, "Go back");
    dialog = await openWindow(openRow("Matched"), /^Undo the match: Card sales/);
    view.changed(() => { server.answers[LINES] = [RENT, DEPOSIT, FEE, { ...DONE, status: "UNMATCHED" }]; });
    press(dialog, "Undo it");
    expect(await said(dialog)).toContain(MOVED);
    expect(server.sent).toEqual([]);
  });
});

test("a line that was undone and matched again with another movement is not undone from the old window", async () => {
  const view = await openPart("match");
  const dialog = await openWindow(openRow("Matched"), /^Undo the match: Card sales/);
  view.changed(() => { server.answers[LINES] = [RENT, DEPOSIT, FEE, { ...DONE, matchedJournalLineId: "j-7" }]; });
  press(dialog, "Undo it");
  expect(await said(dialog)).toContain(MOVED);
  expect(server.sent).toEqual([]);
});

describe("while the statement cannot be read", () => {
  test.each([
    ["it is read again", undefined],
    ["reading it failed", new Error("Server Error")],
  ])("nothing is undone, because the server does not check the movement: %s", async (_, answer) => {
    const view = await openPart("match");
    const dialog = await openWindow(openRow("Matched"), /^Undo the match: Card sales/);
    const before = server.answers[LINES];
    view.changed(() => { server.answers[LINES] = answer; });
    press(dialog, "Undo it");
    expect(await said(dialog)).toBe("We cannot read the statement right now, so the match was not undone. Try again shortly.");
    expect(server.sent).toEqual([]);
    view.changed(() => { server.answers[LINES] = before; });
    press(dialog, "Undo it");
    await windowGone();
    expect(sentTo(UNDO)).toEqual([{ orgId: "org-a", statementLineId: "done" }]);
  });

  test("a match is still sent, because the server checks it", async () => {
    const view = await openPart("match");
    const dialog = await openOn("Transfer out 7731", /^Same one/);
    view.changed(() => { server.answers[LINES] = new Error("Server Error"); });
    press(dialog, "Match it");
    await windowGone();
    expect(sentTo(MATCH)).toEqual([{ orgId: "org-a", statementLineId: "rent", journalLineId: "j-1" }]);
  });
});

test("a window goes when the permission does", async () => {
  const view = await openPart("match");
  await openOn("Transfer out 7731", /^Same one/);
  view.changed(() => { server.permissions = LOOKS_ONLY; });
  expect(screen.queryByRole("dialog")).toBeNull();
});

describe("uploading a statement", () => {
  const CSV = "Date,Text,Amount\n2026-12-20,Cash deposit,\"1,500.000\"\n2026-12-22,Rent,-350.5\nTotal,,5\n2026-12-23,Went out,\n";
  const choose = (dialog: HTMLElement, text: string, name = "december.csv") =>
    fireEvent.change(within(dialog).getByLabelText("The file (Excel or CSV)"), { target: { files: [new File([text], name)] } });
  async function withFile(text = CSV) {
    const view = await openPart("match");
    const dialog = await openWindow(main(), "Upload a statement");
    choose(dialog, text);
    await within(dialog).findByLabelText("Which column is the date?");
    return { view, dialog };
  }

  test("an upload sends exact rows and says what it leaves out", async () => {
    server.command.mockResolvedValueOnce({ importBatchId: "b", count: 3 });
    const { dialog } = await withFile();
    expect(words(dialog)).toMatch(/Cash deposit ?20 December ?1,500 JOD ?Rent ?22 December ?-350\.500 JOD/);
    expect(words(dialog)).toContain("3 lines will be uploaded.");
    expect(words(dialog)).toContain("1 line has no date or amount we can read, and is left out.");
    expect(words(dialog)).toContain("1 line has an empty amount and will be uploaded as zero.");
    expect(server.sent).toEqual([]);
    press(dialog, "Upload it");
    await windowGone();
    expect(server.sent).toEqual([{
      name: UPLOAD,
      args: {
        orgId: "org-a", bankAccountId: MAIN,
        rows: [
          { statementDate: Date.UTC(2026, 11, 20), description: "Cash deposit", amountMinor: 1_500_000 },
          { statementDate: Date.UTC(2026, 11, 22), description: "Rent", amountMinor: -350_500 },
          { statementDate: Date.UTC(2026, 11, 23), description: "Went out", amountMinor: 0 },
        ],
      },
    }]);
    expect(toast.success).toHaveBeenCalledWith("3 lines were uploaded.");
    // What was sent is not kept to be sent again.
    const again = await openWindow(main(), "Upload a statement");
    expect(within(again).queryByLabelText("Which column is the date?")).toBeNull();
  });

  test("lines that are already here are counted before uploading", async () => {
    const { dialog } = await withFile();
    expect(words(dialog)).toContain("1 of them is already here. Uploading adds it again.");
  });

  test("the columns and the headings are chosen, and what is read follows them", async () => {
    const { dialog } = await withFile("5,2026-12-20,Fee\n7,2026-12-21,Other fee\n");
    expect(words(dialog)).toContain("We could not read a date and an amount on any line.");
    press(dialog, "Upload it");
    expect(server.sent).toEqual([]);
    fireEvent.click(within(dialog).getByRole("radio", { name: "No" }));
    type(dialog, "Which column is the date?", "1");
    type(dialog, "Which column is the description?", "2");
    type(dialog, "Which column is the amount?", "0");
    expect(words(dialog)).toMatch(/Fee ?20 December ?5 JOD ?Other fee ?21 December ?7 JOD/);
  });

  const AMOUNT = "Which column is the amount?";
  const chosenIn = (dialog: HTMLElement, label: string) => {
    const { options, selectedIndex } = within(dialog).getByLabelText<HTMLSelectElement>(label);
    return words(options[selectedIndex]);
  };

  test("a new file keeps the chosen columns, and one it does not have is not guessed: it is chosen first", async () => {
    const { dialog } = await withFile("Date,Text,Branch,Fee,Amount\n2026-12-20,Rent,Main,1,-350\n");
    type(dialog, AMOUNT, "4");
    choose(dialog, "Date,Text,Branch,Fee,Amount\n2026-12-21,Fuel,Main,1,-20\n");
    await waitFor(() => expect(words(dialog)).toMatch(/Fuel ?21 December ?-20 JOD/));
    choose(dialog, "Date,Reference\n2026-12-23,12345\n", "narrow.csv");
    await waitFor(() => expect(words(dialog)).toContain("We read narrow.csv"));
    expect(words(dialog)).not.toContain("12,345");
    expect(words(dialog)).not.toContain("will be uploaded");
    expect(chosenIn(dialog, AMOUNT)).toBe("Choose a column");
    press(dialog, "Upload it");
    expect(await said(dialog)).toBe("Choose the amount column.");
    expect(server.sent).toEqual([]);
    type(dialog, AMOUNT, "1");
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect(words(dialog)).toMatch(/23 December ?12,345 JOD/);
    press(dialog, "Upload it");
    await windowGone();
    expect(sentTo(UPLOAD)).toEqual([{
      orgId: "org-a", bankAccountId: MAIN,
      rows: [{ statementDate: Date.UTC(2026, 11, 23), description: "12345", amountMinor: 12_345_000 }],
    }]);
  });

  test("each column that is not chosen is asked for by its name", async () => {
    const { dialog } = await withFile("Date\n2026-12-23\n");
    expect(chosenIn(dialog, "Which column is the date?")).toBe("Column 1 · Date");
    press(dialog, "Upload it");
    await waitFor(() => expect(within(dialog).getAllByRole("alert").map(words)).toEqual(["Choose the description column.", "Choose the amount column."]));
    expect(server.sent).toEqual([]);
  });

  test("a file that cannot be read is refused in plain words, and without a file nothing is sent", async () => {
    await openPart("match");
    const dialog = await openWindow(main(), "Upload a statement");
    press(dialog, "Upload it");
    expect(await said(dialog)).toBe("Choose the file.");
    choose(dialog, "x", "statement.pdf");
    await waitFor(() => expect(words(within(dialog).getByRole("alert"))).toBe("We could not read this file. Choose an .xlsx or .csv file."));
    press(dialog, "Upload it");
    expect(server.sent).toEqual([]);
  });

  test("the file stays while the window is closed, and after a lost answer the window says to look first", async () => {
    server.command.mockRejectedValueOnce(new Error("[CONVEX M(bankReconciliation:uploadStatementLines)] [Request ID: 1] Server Error"));
    await withFile();
    press(screen.getByRole("dialog"), "Go back");
    const dialog = await openWindow(main(), "Upload a statement");
    expect(words(dialog)).toContain("We read december.csv");
    press(dialog, "Upload it");
    const refusal = await said(dialog);
    expect(refusal).toContain("The lines may be here already.");
    expect(refusal).not.toContain("CONVEX");
  });

  test("a refusal of the server is said as it is", async () => {
    server.command.mockRejectedValueOnce(new ConvexError("This bank account was removed."));
    const { dialog } = await withFile();
    press(dialog, "Upload it");
    expect(await said(dialog)).toBe("This bank account was removed.");
  });

  test("an upload does not follow a change of bank", async () => {
    const { view, dialog } = await withFile();
    view.changed(() => { server.answers[CHOSEN] = chosen({ bankAccountId: SECOND, name: "Savings" }); });
    expect(words(dialog)).toContain("Upload a statement of Main account");
    press(dialog, "Upload it");
    expect(await said(dialog)).toContain(MOVED);
    expect(server.sent).toEqual([]);
  });
});

describe("a deposit refund that came back from the bank", () => {
  const BACK = line("back", 1_234, { description: "Came back", status: "MATCHED", openingDepositRefundReturnEventId: "event" });
  beforeEach(() => {
    server.permissions = RETURNS;
    server.answers[LINES] = [DEPOSIT, BACK];
    server.answers[FOUND] = [found(DEPOSIT, ours("j-2", "Sale of a car"))];
  });
  const open = () => openWindow(openRow("Matched"), /^Refund archived customer's deposit/);

  test("its window is opened from the line, with the line's amount", async () => {
    await openPart("match");
    const dialog = await openOn("Cash deposit", /^Record returned deposit refund/);
    expect(words(dialog)).toMatch(/Cash deposit.*1,500 JOD/);
  });

  test("the refund is asked for only when its window opens, and opens the window that pays it", async () => {
    server.answers[REFUND] = { depositId: "dep", currency: "JOD", amountMinor: 1_234, reserved: false };
    await openPart("match");
    expect(askedFor(REFUND)).toEqual([]);
    const dialog = await open();
    expect(askedFor(REFUND)[0]).toEqual({ orgId: "org-a", statementLineId: "back" });
    expect(words(dialog)).toContain("1.234 JOD");
  });

  test.each([
    [undefined, "Loading"],
    [null, "This bank return has no pending refund for an archived customer."],
    [new Error("Server Error"), "We could not check this refund."],
  ])("still read, none waiting and a failure each say what they are (%#)", async (answer, sentence) => {
    server.answers[REFUND] = answer;
    await openPart("match");
    expect(words(await open())).toContain(sentence);
  });
});
