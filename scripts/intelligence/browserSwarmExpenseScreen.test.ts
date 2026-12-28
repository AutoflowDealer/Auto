/** How the browser attacks find their controls on both expenses screens, and what a save made there counts as (SCRUM-1207). */
import type { Locator, Page } from "@playwright/test";
import { describe, expect, it, vi } from "vitest";
import { EXPENSE_SCREEN, EXPENSE_WITHHELD } from "../../playwright/fixtures/expenseEither";
import type { ConvexSyncObserver } from "./browserSwarmEconomicAttacks";
import {
  BrowserSwarmOracleInconclusiveError,
  evaluateConcurrentEditRace,
  type StaleRetryOutcome,
} from "./browserSwarmEconomicOracle";
import { expenseRowButtons, retryStaleSave, setPaidWithAmount, UI_STEP_TIMEOUT_MS } from "./browserSwarmExpenseScreen";
import {
  controlNamed,
  describeBothScreens,
  expenseRow,
  nowhere,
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

it("a new row without its summary is a failed step: no button is taken by its place", async () => {
  showExpenseScreen("after");
  const pressed: string[] = [];
  const locator = expenseRow({
    isListed: () => true,
    edit: () => void pressed.push("edit"),
    remove: () => void pressed.push("remove"),
    hasNoSummary: true,
  }) as unknown as Locator;
  await expect(expenseRowButtons(locator)).rejects.toThrow(/Timeout .*the summary of the row/);
  expect(pressed).toEqual([]);
});

describe("paying in the window of an expense", () => {
  /** A window whose controls write down the limit each step was given; `paidBy` is the one it asks the payment with. */
  function editWindow(paidBy: "Cash box" | "Payment Status" | null) {
    const limits: Record<string, number | undefined> = {};
    const control = (name: string) => {
      const step = (what: string) => async (first?: unknown, second?: { timeout?: number }) => {
        limits[`${name} ${what}`] = (what === "fill" ? second : (first as { timeout?: number } | undefined))?.timeout;
      };
      const self = {
        fill: step("fill"),
        click: step("click"),
        waitFor: step("waitFor"),
        count: async () => 1,
        or: () => ({ first: () => self }),
      };
      return self;
    };
    const payment = (name: string) => (name === paidBy ? control(name) : nowhere(name));
    const dialog = {
      getByLabel: (label: string | RegExp) => (label === "Payment Status" ? payment(label) : control("amount")),
      getByText: (text: string) => payment(text),
    } as unknown as Locator;
    const page = { getByRole: () => control("Paid") } as unknown as Page;
    return { limits, pay: () => setPaidWithAmount(page, dialog, 50) };
  }

  it("each step has the step limit, on the new window", async () => {
    const { limits, pay } = editWindow("Cash box");
    await pay();
    const limit = UI_STEP_TIMEOUT_MS;
    expect(limits).toEqual({ "amount fill": limit, "Cash box waitFor": limit, "Cash box click": limit });
  });

  it("each step has the step limit, on the old window", async () => {
    const { limits, pay } = editWindow("Payment Status");
    await pay();
    const limit = UI_STEP_TIMEOUT_MS;
    expect(limits).toEqual({
      "amount fill": limit,
      "Payment Status waitFor": limit,
      "Payment Status click": limit,
      "Paid click": limit,
    });
  });

  it("a window with neither control is a failed step", async () => {
    await expect(editWindow(null).pay()).rejects.toThrow(/Timeout/);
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
  function losingTab(onSave: (tab: { send(): void; say(sentence: string): void }) => void, before = "", pressMs = 0) {
    let said = before;
    const args = { expenseId: "exp1", amount: 80 };
    const sent = [{ pageLabel: "B", requestId: 1, args, sentSeq: 1 }];
    const observer = {
      mutations: sent,
      responseFor: (_label: string, requestId: number) =>
        requestId === 1 ? undefined : { success: false, errorText: LOCKED, receivedSeq: 9 },
    } as unknown as ConvexSyncObserver;
    const press = async () => {
      if (pressMs > 0) await new Promise((resolve) => setTimeout(resolve, pressMs));
      onSave({
        send: () => void sent.push({ pageLabel: "B", requestId: sent.length + 1, args, sentSeq: 8 }),
        say: (sentence) => {
          said = sentence;
        },
      });
    };
    const page = {
      getByText: (words: RegExp) => ({ first: () => ({ isVisible: async () => words.test(said) }) }),
    } as unknown as Page;
    const dialog = { getByRole: () => ({ click: press }) } as unknown as Locator;
    return { sent, retry: () => retryStaleSave(observer, { page, dialog, label: "B" }, "exp1", 500, new AbortController().signal) };
  }

  it("a sentence that comes after the backend's refusal still counts, against the save that left", async () => {
    const tab = losingTab(({ say, send }) => {
      send();
      setTimeout(() => say(NOTHING_SENT), 300);
    });
    expect(await tab.retry()).toEqual({ outcome: "NOT_SENT", leftLater: 1 });
  });

  it("the press and the watching share one limit", async () => {
    vi.useFakeTimers();
    try {
      const started = Date.now();
      const tab = losingTab((losing) => losing.send(), "", 400);
      const ended = tab.retry().then((outcome) => ({ outcome: outcome.outcome, took: Date.now() - started }));
      await vi.advanceTimersByTimeAsync(5_000);
      // 500 ms for both, and at most the one poll (200 ms) that was under way when they ended.
      expect((await ended).outcome).toBe("REFUSED");
      expect((await ended).took).toBeLessThanOrEqual(700);
    } finally {
      vi.useRealTimers();
    }
  });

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
