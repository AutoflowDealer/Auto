/** How the browser attacks find their controls on both expenses screens, and what a save made there counts as (SCRUM-1207). */
import type { Locator, Page } from "@playwright/test";
import { describe, expect, it } from "vitest";
import { EXPENSE_SCREEN, EXPENSE_WITHHELD } from "../../playwright/fixtures/expenseEither";
import type { ConvexSyncObserver } from "./browserSwarmEconomicAttacks";
import {
  BrowserSwarmOracleInconclusiveError,
  evaluateConcurrentEditRace,
  type StaleRetryOutcome,
} from "./browserSwarmEconomicOracle";
import { expenseRowButtons, retryStaleSave } from "./browserSwarmExpenseScreen";
import {
  controlNamed,
  describeBothScreens,
  expenseRow,
  showExpenseScreen,
  type ExpenseControl,
} from "./browserSwarmExpenseScreenFixture";

const LOCKED = "Posted expenses are locked";
const NOTHING_SENT = "This expense changed after you opened it. Nothing was sent. Close this and open it again.";

function row(isListed = true) {
  const pressed: string[] = [];
  const locator = expenseRow({
    isListed: () => isListed,
    edit: () => void pressed.push("edit"),
    remove: () => void pressed.push("remove"),
  }) as unknown as Locator;
  return { locator, pressed };
}

describeBothScreens("the names the attacks look for", () => {
  const TOGETHER: readonly (readonly ExpenseControl[])[] = [
    ["open"],
    ["submit", "cancel"],
    ["save", "cancel"],
    ["what", "amount"],
    ["search"],
    ["remove", "reverse", "cancel"],
  ];
  it.each(TOGETHER.flatMap((there) => there.map((control) => [control, there] as const)))(
    "%s is found, and nothing beside it is taken for it",
    (control, there) => {
      expect(controlNamed(there, EXPENSE_SCREEN[control])).toBe(control);
    },
  );
});

describeBothScreens("the buttons of an expense's row", () => {
  it("edit and delete are the row's own, whatever stands beside them", async () => {
    const { locator, pressed } = row();
    const { edit, remove } = await expenseRowButtons(locator);
    await edit.click();
    await remove.click();
    expect(pressed).toEqual(["edit", "remove"]);
  });

  it("a row that is already open is not closed again", async () => {
    const { locator, pressed } = row();
    await expenseRowButtons(locator);
    await (await expenseRowButtons(locator)).remove.click();
    expect(pressed).toEqual(["remove"]);
  });

  it("a row that is not in the list is a failed step", async () => {
    await expect(expenseRowButtons(row(false).locator)).rejects.toThrow(/Timeout .*the row of the expense/);
  });
});

it("a row whose buttons have neither set of names is a failed step", async () => {
  showExpenseScreen("neither");
  const { locator, pressed } = row();
  const { edit, remove } = await expenseRowButtons(locator);
  await expect(edit.click()).rejects.toThrow(/Timeout/);
  await expect(remove.click()).rejects.toThrow(/Timeout/);
  expect(pressed).toEqual([]);
});

describe("a stale save made again on the losing tab", () => {
  /** A tab that has already sent one save, and does what `onSave` says when the next one is pressed. */
  function losingTab(onSave: (tab: { send(): void; say(sentence: string): void }) => void, before = "") {
    let said = before;
    const sent = [{ pageLabel: "B", requestId: 1, args: { amount: 80 }, sentSeq: 1 }];
    const observer = {
      mutationsFor: () => sent,
      responseFor: (_label: string, requestId: number) =>
        requestId === 1 ? undefined : { success: false, errorText: LOCKED, receivedSeq: 9 },
    } as unknown as ConvexSyncObserver;
    const press = () =>
      onSave({
        send: () => void sent.push({ pageLabel: "B", requestId: sent.length + 1, args: { amount: 80 }, sentSeq: 8 }),
        say: (sentence) => {
          said = sentence;
        },
      });
    const page = {
      getByText: (words: RegExp) => ({ first: () => ({ isVisible: async () => words.test(said) }) }),
    } as unknown as Page;
    const dialog = { getByRole: () => ({ click: async () => press() }) } as unknown as Locator;
    return { sent, retry: () => retryStaleSave(observer, { page, dialog, label: "B" }, "t", 500, new AbortController().signal) };
  }

  it("the sentence, and no save after the press, is NOT_SENT", async () => {
    expect(await losingTab((tab) => tab.say(NOTHING_SENT)).retry()).toEqual({ outcome: "NOT_SENT", leftLater: 0 });
  });

  it("the sentence beside a save that left is counted against it", async () => {
    const tab = losingTab(({ say, send }) => {
      say(NOTHING_SENT);
      send();
    });
    expect(await tab.retry()).toEqual({ outcome: "NOT_SENT", leftLater: 1 });
  });

  it("without the sentence, the backend's answer decides", async () => {
    expect(await losingTab((tab) => tab.send()).retry()).toMatchObject({ outcome: "REFUSED", message: LOCKED, requestId: 2 });
  });

  it("neither a save nor the sentence is UNKNOWN, also when the screen could not check", async () => {
    expect(await losingTab(() => undefined).retry()).toEqual({ outcome: "UNKNOWN" });
    const cannotCheck = "We cannot check this expense right now. Nothing was sent. Try again.";
    expect(await losingTab((tab) => tab.say(cannotCheck)).retry()).toEqual({ outcome: "UNKNOWN" });
  });

  it("a sentence that stood there before the press answers nothing", async () => {
    const tab = losingTab(() => undefined, NOTHING_SENT);
    await expect(tab.retry()).rejects.toBeInstanceOf(BrowserSwarmOracleInconclusiveError);
    expect(tab.sent.map((save) => save.requestId)).toEqual([1]);
  });

  it("the two sentences are told apart", () => {
    const gone = "This expense is no longer in the list. Nothing was sent.";
    expect([EXPENSE_WITHHELD.changed.test(NOTHING_SENT), EXPENSE_WITHHELD.changed.test(gone)]).toEqual([true, false]);
    expect([EXPENSE_WITHHELD.gone.test(gone), EXPENSE_WITHHELD.gone.test(NOTHING_SENT)]).toEqual([true, false]);
  });
});

describe("a stale retry that was not sent, in the verdict of the race", () => {
  const judge = (staleRetry: StaleRetryOutcome, amount = 50) =>
    evaluateConcurrentEditRace({
      ordering: [
        { tab: "A", sentSeq: 1, responseSeq: 3 },
        { tab: "B", sentSeq: 2, responseSeq: 4 },
      ],
      tabs: [
        { tab: "A", intendedAmount: 50, outcome: "SUCCESS" },
        { tab: "B", intendedAmount: 80, outcome: "REFUSED", message: LOCKED },
      ],
      authoritative: { amount, status: "PAID" },
      staleRetry,
    });

  it("passes when no save left the tab", () => {
    expect(judge({ outcome: "NOT_SENT", leftLater: 0 })).toMatchObject({ passed: true, violations: [] });
  });

  it("fails when a save left it all the same", () => {
    expect(judge({ outcome: "NOT_SENT", leftLater: 1 })).toMatchObject({
      passed: false,
      violations: [expect.stringMatching(/said that nothing was sent, but 1 save/)],
    });
  });

  it("does not excuse a backend that holds another amount", () => {
    expect(judge({ outcome: "NOT_SENT", leftLater: 0 }, 80).passed).toBe(false);
  });
});
