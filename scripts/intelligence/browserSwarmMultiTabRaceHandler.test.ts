import type { Page, WebSocketRoute } from "@playwright/test";
import type { ConvexHttpClient } from "convex/browser";
import { getFunctionName, type FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { beforeEach, describe, expect, it } from "vitest";
import type { BrowserMissionExecutionContext } from "./browserAttackSwarmExecutor";
import {
  createEconomicAttackHandlers,
  MULTI_TAB_RACE_AMOUNTS,
  type MissionBrowser,
  type MissionBrowserRuntime,
} from "./browserSwarmEconomicAttacks";
import { BrowserSwarmOracleInconclusiveError } from "./browserSwarmEconomicOracle";
import {
  controlNamed,
  describeBothScreens,
  expenseRow,
  expenseScreenShown,
  nowhere,
  openButton,
  showExpenseScreen,
} from "./browserSwarmExpenseScreenFixture";

/**
 * SCRUM-826 (CodeRabbit 4250443729) — handler-level tests for MULTI_TAB_RACE.
 *
 * The real handler runs end to end against a scripted fake: two Playwright
 * tabs whose edit dialogs transmit real Convex sync frames through the real
 * ConvexSyncObserver and its race barrier, a fake backend that implements the
 * posting lock, and an authenticated client read through the real authority
 * reader. The tests pin two contracts the handler must share with
 * DUPLICATE_SUBMIT:
 * - abort (D5): an aborted mission stops touching the preview — it never
 *   starts the synthetic setup write and stops polling and reading promptly;
 * - conclusion (C-3): a proven breach survives a browser-cleanup failure and a
 *   transient evidence-write failure; a pass is never certified without both.
 */

const LOCKED = "Posted expenses are locked";
const CHANGED = "This expense changed after you opened it. Nothing was sent. Close this and open it again.";
const CANNOT_CHECK = "We cannot check this expense right now. Nothing was sent. Try again.";

interface Faults {
  /** The backend accepts both concurrent saves (no posting lock): a breach. */
  noPostingLock?: boolean;
  /** The backend never answers an update (a harness-side stall). */
  silentUpdates?: boolean;
  /** Browser cleanup fails after the verdict. */
  finishFails?: boolean;
  /** The first N backend evidence writes fail. */
  evidenceFailures?: number;
  /** Abort the mission when the handler asks for the setup client. */
  abortAtSetupClient?: boolean;
  /** Abort the mission this many ms after the first update is transmitted. */
  abortAfterUpdateMs?: number;
  /** The screen after: what the losing tab does with its stale save, where a right one says CHANGED and sends nothing. */
  staleSave?:
    | "sent"
    | "said, and sent at once"
    | "said, and sent later"
    | "said, and sent under another title"
    | "sent, and said later"
    | "said before it"
    | "cannot check";
  /** The losing tab's connection drops before its stale save; on the new one the server is heard, or not, or none comes. */
  reconnects?: "heard" | "silent" | "never";
  /** The backend posts the winning save twice. */
  postsTwice?: boolean;
}

interface ExpenseRecord {
  _id: string;
  title: string;
  amount: number;
  status: string;
  postedAmount: number | null;
}

class FakeBackend {
  readonly expenses: ExpenseRecord[] = [];
  queryCount = 0;
  setupWrites = 0;

  constructor(readonly faults: Faults) {}

  create(args: Record<string, unknown>): string {
    this.setupWrites += 1;
    const id = "exp" + (this.expenses.length + 1);
    this.expenses.push({
      _id: id,
      title: String(args.title),
      amount: Number(args.amount),
      status: String(args.status),
      postedAmount: null,
    });
    return id;
  }

  update(args: Record<string, unknown>): { ok: true } | { ok: false; message: string } {
    const row = this.expenses.find((expense) => expense._id === String(args.expenseId));
    if (!row) return { ok: false, message: "Expense not found" };
    if (row.status === "PAID" && !this.faults.noPostingLock) return { ok: false, message: LOCKED };
    row.amount = Number(args.amount);
    row.status = String(args.status);
    if (row.status === "PAID" && row.postedAmount === null) row.postedAmount = row.amount;
    return { ok: true };
  }

  query(name: string, args: Record<string, unknown>): unknown {
    switch (name) {
      case "expenses:list":
        return { page: this.expenses, isDone: true, continueCursor: "" };
      case "accountingLedger:listAccountingEvents": {
        const row = this.expenses.find((expense) => expense._id === String(args.sourceId));
        if (!row || row.postedAmount === null) return [];
        const posted = (_id: string) => ({
          _id,
          eventType: "EXPENSE_POSTED",
          status: "POSTED",
          idempotencyKey: "expense_posted_" + row._id,
          journalEntryId: "je-" + row._id,
        });
        return [posted("ev-" + row._id), ...(this.faults.postsTwice ? [posted("ev-again-" + row._id)] : [])];
      }
      case "accountingOutbox:listPending":
        return [];
      case "accountingLedger:getJournalEntry": {
        const id = String(args.journalEntryId).replace(/^je-/, "");
        const row = this.expenses.find((expense) => expense._id === id);
        const minor = Math.round((row?.postedAmount ?? 0) * 1000);
        return {
          lines: [
            { debitMinor: minor, creditMinor: 0, scale: 3, currency: "JOD" },
            { debitMinor: 0, creditMinor: minor, scale: 3, currency: "JOD" },
          ],
        };
      }
      default:
        throw new Error("unexpected query " + name);
    }
  }
}

/** One browser tab: its own sync socket and its own edit dialog. */
class FakeTab {
  private fromPage: ((frame: string) => void) | null = null;
  private fromServer: ((frame: string) => void) | null = null;
  private watcher: ((socket: WebSocketRoute) => void) | null = null;
  private nextRequestId = 0;
  dialog: { id: string; title: string; amount: number; status: string } | null = null;
  /** The sentence the tab shows. */
  said = "";
  private url = "";

  constructor(
    private readonly backend: FakeBackend,
    private readonly onFirstUpdate: () => void,
  ) {}

  async routeWebSocket(_matcher: unknown, handler: (socket: WebSocketRoute) => void): Promise<void> {
    this.watcher = handler;
  }

  /** Closes the connection the tab has; nothing it sends arrives until it opens another. */
  private drop: () => void = () => undefined;

  /** Every load closes the connection the tab had and opens one, and so does a reconnect. */
  private connect(isHeard: boolean): void {
    this.drop();
    let pageClosed: ((code?: number, reason?: string) => void) | undefined;
    this.drop = () => {
      this.fromPage = null;
      pageClosed?.(1006, "");
    };
    const server = {
      send: (frame: string) => {
        const parsed = JSON.parse(frame) as { type: string; requestId: number; args: unknown[] };
        if (parsed.type !== "Mutation") return;
        this.onFirstUpdate();
        if (this.backend.faults.silentUpdates) return;
        const outcome = this.backend.update(parsed.args[0] as Record<string, unknown>);
        setTimeout(() => {
          this.fromServer?.(
            JSON.stringify({
              type: "MutationResponse",
              requestId: parsed.requestId,
              success: outcome.ok,
              result: outcome.ok ? null : outcome.message,
            }),
          );
        }, 0);
      },
      onMessage: (next: (frame: string) => void) => {
        this.fromServer = next;
      },
      onClose: () => undefined,
      close: async () => undefined,
    };
    const route = {
      connectToServer: () => server,
      onMessage: (next: (frame: string) => void) => {
        this.fromPage = next;
      },
      send: (frame: string) => {
        const parsed = JSON.parse(frame) as { type: string; success?: boolean };
        if (parsed.type !== "MutationResponse") return;
        // The edit dialog closes on a successful save and stays open on refusal.
        if (parsed.success) this.dialog = null;
        else if (this.backend.faults.staleSave === "said before it") this.said = CHANGED;
      },
      onClose: (next: (code?: number, reason?: string) => void) => {
        pageClosed = next;
      },
      close: async () => undefined,
    } as unknown as WebSocketRoute;
    this.watcher?.(route);
    if (isHeard) this.fromServer?.(JSON.stringify({ type: "Transition" }));
  }

  openRow(id: string): void {
    const row = this.backend.expenses.find((expense) => expense._id === id);
    if (!row) throw new Error("Timeout: row #row-" + id + " never appeared");
    this.dialog = { id, title: row.title, amount: row.amount, status: row.status };
  }

  goto(url: string): void {
    this.url = url;
    this.connect(true);
  }

  /** The list is long: a tab has an expense only once it was opened by that expense's own link. */
  lists(id: string): boolean {
    return this.url.endsWith("?highlightId=" + id) && this.backend.expenses.some((expense) => expense._id === id);
  }

  save(): void {
    const dialog = this.dialog;
    if (!dialog) throw new Error("Timeout: no save button");
    // The screen after compares the expense with the list first, and this tab has it open as one that is not paid.
    const isStale = this.backend.expenses.some((row) => row._id === dialog.id && row.status === "PAID");
    if (!isStale || expenseScreenShown() !== "after") return this.send(dialog);
    const { staleSave, reconnects } = this.backend.faults;
    if (reconnects === "never") this.drop();
    else if (reconnects) this.connect(reconnects === "heard");
    if (staleSave === "sent") return this.send(dialog);
    if (staleSave === "sent, and said later") {
      this.send(dialog);
      setTimeout(() => (this.said = CHANGED), 500);
      return;
    }
    if (staleSave === "said, and sent under another title") this.send({ ...dialog, title: dialog.title + " (changed)" });
    this.said = staleSave === "cannot check" ? CANNOT_CHECK : CHANGED;
    if (staleSave === "said, and sent at once") this.send(dialog);
    if (staleSave === "said, and sent later") setTimeout(() => this.send(dialog), 5);
  }

  private send(dialog: NonNullable<FakeTab["dialog"]>): void {
    this.nextRequestId += 1;
    const { id: expenseId, ...fields } = dialog;
    this.fromPage?.(
      JSON.stringify({
        type: "Mutation",
        requestId: this.nextRequestId,
        udfPath: "expenses:update",
        args: [{ orgId: "org1", expenseId, ...fields }],
      }),
    );
  }
}

/** The window that changes an expense. Before, a list says whether it is paid; after, naming where it was paid from does. */
function editWindow(tab: FakeTab) {
  const pay = async () => {
    if (tab.dialog) tab.dialog.status = "PAID";
  };
  const cashBox = {
    waitFor: async () => undefined,
    count: async () => 1,
    click: pay,
    or: () => ({ first: () => cashBox }),
  };
  return {
    getByRole: (role: string, options?: { name?: string | RegExp }) =>
      tab.dialog && role === "button" && controlNamed(["save"], options?.name)
        ? { waitFor: async () => undefined, click: async () => tab.save() }
        : nowhere(`${role} ${String(options?.name)} in the window of an expense`),
    getByLabel: (label: string | RegExp) => {
      if (label === "Payment Status" && expenseScreenShown() === "before") {
        return { waitFor: async () => undefined, click: async () => undefined };
      }
      const control = tab.dialog ? controlNamed(["what", "amount"], label) : null;
      if (control === null) return nowhere(`the field ${String(label)}`);
      return {
        waitFor: async () => undefined,
        fill: async (value: string) => {
          if (control === "amount" && tab.dialog) tab.dialog.amount = Number(value);
        },
      };
    },
    getByText: (text: string) => (text === "Cash box" && expenseScreenShown() === "after" ? cashBox : nowhere(text)),
  };
}

function fakePage(tab: FakeTab): Page {
  return {
    routeWebSocket: (matcher: unknown, handler: (socket: WebSocketRoute) => void) =>
      tab.routeWebSocket(matcher, handler),
    goto: async (url: string) => tab.goto(url),
    getByRole: (role: string, options?: { name?: string | RegExp }) => {
      if (role === "dialog") return editWindow(tab);
      if (role !== "option") return openButton(role, options, () => tab.dialog === null, () => undefined);
      if (options?.name !== "Paid" || expenseScreenShown() !== "before") return nowhere(`the option ${String(options?.name)}`);
      return {
        click: async () => {
          if (tab.dialog) tab.dialog.status = "PAID";
        },
      };
    },
    getByText: (sentence: RegExp) => ({ first: () => ({ isVisible: async () => sentence.test(tab.said) }) }),
    locator: (selector: string) => {
      const id = selector.replace(/^#row-/, "");
      return expenseRow({ isListed: () => tab.lists(id), edit: () => tab.openRow(id) });
    },
  } as unknown as Page;
}

function fakeClient(backend: FakeBackend): ConvexHttpClient {
  return {
    mutation: async (ref: FunctionReference<"mutation">, args: Record<string, unknown>) => {
      if (getFunctionName(ref) !== "expenses:create") throw new ConvexError("unexpected mutation");
      return backend.create(args);
    },
    query: async (ref: FunctionReference<"query">, args: Record<string, unknown>) => {
      backend.queryCount += 1;
      return backend.query(getFunctionName(ref), args);
    },
  } as unknown as ConvexHttpClient;
}

interface Harness {
  run(): ReturnType<ReturnType<typeof createEconomicAttackHandlers>["MULTI_TAB_RACE"]>;
  evidence: Record<string, unknown>[];
  backend: FakeBackend;
  controller: AbortController;
  /** Authority reads served when the mission was aborted. */
  queriesAtAbort: () => number | null;
}

/** A stale retry is watched for the whole `uiStepMs`, so the tests keep it short. */
function harness(faults: Faults = {}, uiStepMs = 1_500): Harness {
  const backend = new FakeBackend(faults);
  const controller = new AbortController();
  let queriesAtAbort: number | null = null;
  const abort = (): void => {
    if (controller.signal.aborted) return;
    queriesAtAbort = backend.queryCount;
    controller.abort(new Error("mission timed out"));
  };
  let updateSeen = false;
  const onFirstUpdate = (): void => {
    if (updateSeen) return;
    updateSeen = true;
    if (faults.abortAfterUpdateMs !== undefined) setTimeout(abort, faults.abortAfterUpdateMs);
  };
  const tabA = new FakeTab(backend, onFirstUpdate);
  const tabB = new FakeTab(backend, onFirstUpdate);
  const evidence: Record<string, unknown>[] = [];
  let evidenceWriteFailures = 0;
  const runtime: MissionBrowser = {
    browser: {} as MissionBrowser["browser"],
    browserContext: { newPage: async () => fakePage(tabB) } as unknown as MissionBrowser["browserContext"],
    page: fakePage(tabA),
    paths: { root: "r", trace: "t", screenshot: "s", backendState: "backend-state.json" },
  };
  const runtimeApi: MissionBrowserRuntime = {
    open: async () => runtime,
    finish: async () => {
      if (faults.finishFails) throw new AggregateError([new Error("trace stop failed")], "cleanup failed");
      return ["trace.zip"];
    },
    rethrowAfterCleanup: async (_runtime, error) => {
      throw error;
    },
    writeBackendEvidence: async (paths, value) => {
      if (evidenceWriteFailures < (faults.evidenceFailures ?? 0)) {
        evidenceWriteFailures += 1;
        throw new Error("disk full");
      }
      evidence.push(JSON.parse(JSON.stringify(value)) as Record<string, unknown>);
      return paths.backendState;
    },
    resolveOrgRoute: async () => "org1",
    authenticatedClient: async () => {
      if (faults.abortAtSetupClient) abort();
      return fakeClient(backend);
    },
  };
  const context = {
    manifest: { runId: "run-1" },
    worker: { workerId: "worker-1" },
    mission: { id: "mission-1", family: "MULTI_TAB_RACE" },
    signal: controller.signal,
  } as unknown as BrowserMissionExecutionContext;
  const handler = createEconomicAttackHandlers(runtimeApi, {
    multiTabRaceTimeouts: { uiStepMs, barrierMs: 2_000, settleMs: 25 },
  }).MULTI_TAB_RACE;
  return {
    run: () => handler(context),
    evidence,
    backend,
    controller,
    queriesAtAbort: () => queriesAtAbort,
  };
}

it("a screen with neither of its names fails the MULTI_TAB_RACE mission, it never passes one", async () => {
  showExpenseScreen("neither");
  const h = harness();
  await expect(h.run()).rejects.toThrow(/Timeout .*Record an expense/);
  expect(h.backend.expenses.map((row) => row.status)).toEqual(["PENDING"]);
});

describe("MULTI_TAB_RACE: the stale save on the screen that compares with the list first (SCRUM-1207)", () => {
  beforeEach(() => showExpenseScreen("after"));

  it("a tab that says nothing was sent, and sent nothing, passes", async () => {
    const h = harness();
    const { oracle } = await h.run();
    expect(oracle).toMatchObject({ passed: true, summary: expect.stringContaining("its stale retry was never sent") });
    expect(h.evidence[0].staleRetry).toEqual({ outcome: "NOT_SENT", leftLater: 0 });
  }, 30_000);

  it("a tab that sends it is judged by the backend's refusal, as before", async () => {
    const h = harness({ staleSave: "sent" });
    const { oracle } = await h.run();
    expect(oracle).toMatchObject({ passed: true, summary: expect.stringContaining("its stale retry was refused by it too") });
  }, 30_000);

  it.each([
    "said, and sent at once",
    "said, and sent later",
    "said, and sent under another title",
    "sent, and said later",
  ] as const)("the sentence is not believed: %s", async (staleSave) => {
    const { oracle } = await harness({ staleSave }).run();
    expect(oracle.passed).toBe(false);
    expect(oracle.summary).toMatch(/said that nothing was sent, but 1 save\(s\) left it after the stale retry/);
  }, 30_000);

  it("a tab whose connection dropped passes once the server was heard on the new one", async () => {
    const { oracle } = await harness({ reconnects: "heard" }).run();
    expect(oracle).toMatchObject({ passed: true, summary: expect.stringContaining("its stale retry was never sent") });
  }, 30_000);

  it.each(["silent", "never"] as const)(
    "a tab whose connection dropped is not judged when the server was not heard on a new one: %s",
    async (reconnects) => {
      const error = await harness({ reconnects }).run().catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(BrowserSwarmOracleInconclusiveError);
      expect((error as Error).message).toMatch(/no open connection on which the server was heard/);
    },
    30_000,
  );

  it.each(["silent", "never"] as const)(
    "a winning save that was posted twice is a breach, also when the losing tab cannot be judged: %s",
    async (reconnects) => {
      const h = harness({ postsTwice: true, reconnects });
      const { oracle } = await h.run();
      expect(oracle.passed).toBe(false);
      expect(oracle.summary).toMatch(/exactly 1 economic posting for the expense; found 2/);
      expect(h.evidence[0].staleRetry).toEqual({ outcome: "NOT_SENT", leftLater: null });
    },
    30_000,
  );

  it("a save that leaves on the newest connection is counted", async () => {
    const { oracle } = await harness({ reconnects: "heard", staleSave: "said, and sent at once" }).run();
    expect(oracle.passed).toBe(false);
    expect(oracle.summary).toMatch(/said that nothing was sent, but 1 save\(s\) left it after the stale retry/);
  }, 30_000);

  it.each([
    ["said before it", /already said that nothing was sent before its stale retry/],
    ["cannot check", /the stale retry produced no observable outcome/],
  ] as const)("no answer to the retry is unjudged, never a pass: %s", async (staleSave, reason) => {
    const error = await harness({ staleSave }, 500).run().catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(BrowserSwarmOracleInconclusiveError);
    expect((error as Error).message).toMatch(reason);
  }, 30_000);
});

describeBothScreens("SCRUM-826 MULTI_TAB_RACE handler", () => {
  it("passes a backend that enforces the posting lock (control)", async () => {
    const h = harness();
    const evidence = await h.run();
    expect(evidence.oracle.passed).toBe(true);
    expect(evidence.artifacts).toEqual(["trace.zip", "backend-state.json"]);
    expect(h.evidence).toHaveLength(1);
    expect(h.evidence[0].violations).toEqual([]);
    const row = h.backend.expenses[0];
    expect(row.status).toBe("PAID");
    expect([MULTI_TAB_RACE_AMOUNTS.A, MULTI_TAB_RACE_AMOUNTS.B]).toContain(row.amount);
  }, 30_000);

  it("detects a backend without the posting lock (breach control)", async () => {
    const h = harness({ noPostingLock: true });
    const evidence = await h.run();
    expect(evidence.oracle.passed).toBe(false);
    expect(evidence.oracle.summary).toMatch(/exactly one tab to win/);
  }, 30_000);

  it("C-3: a browser-cleanup failure cannot retract a proven breach", async () => {
    const h = harness({ noPostingLock: true, finishFails: true });
    const evidence = await h.run();
    expect(evidence.oracle.passed).toBe(false);
    expect(evidence.oracle.summary).toMatch(/exactly one tab to win/);
    expect(evidence.oracle.summary).toMatch(/browser evidence cleanup also failed: cleanup failed/);
    expect(evidence.artifacts).toEqual(["backend-state.json"]);
    expect(h.evidence).toHaveLength(1);
  }, 30_000);

  it("C-3: a transient evidence-write failure cannot demote a proven breach", async () => {
    const h = harness({ noPostingLock: true, evidenceFailures: 1 });
    const evidence = await h.run();
    expect(evidence.oracle.passed).toBe(false);
    expect(h.evidence).toHaveLength(1);
    expect(h.evidence[0].violations).not.toEqual([]);
  }, 30_000);

  it("C-3: a breach whose evidence cannot be written is labelled BREACH_UNDELIVERED, never certified", async () => {
    const h = harness({ noPostingLock: true, evidenceFailures: 2 });
    await expect(h.run()).rejects.toThrow(/disk full/);
    expect(h.evidence).toHaveLength(1);
    expect(h.evidence[0].outcome).toBe("BREACH_UNDELIVERED");
    expect(h.evidence[0].violations).not.toEqual([]);
  }, 30_000);

  it("a pass is never certified when browser cleanup fails", async () => {
    const h = harness({ finishFails: true });
    await expect(h.run()).rejects.toThrow(/cleanup failed/);
  }, 30_000);

  it("a pass is never certified when its evidence cannot be written", async () => {
    const h = harness({ evidenceFailures: 1 });
    await expect(h.run()).rejects.toThrow(/disk full/);
  }, 30_000);

  it("D5: an aborted mission never starts the synthetic setup write", async () => {
    const h = harness({ abortAtSetupClient: true });
    await expect(h.run()).rejects.toThrow(/mission timed out/);
    expect(h.backend.setupWrites).toBe(0);
    expect(h.backend.expenses).toHaveLength(0);
  }, 30_000);

  it("D5: an aborted mission stops waiting for replies and never reads authority afterwards", async () => {
    const h = harness({ silentUpdates: true, abortAfterUpdateMs: 50 }, 5_000);
    const started = Date.now();
    await expect(h.run()).rejects.toThrow(/mission timed out/);
    // Well under the 5 s reply wait: the handler quiesced on the abort.
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(h.queriesAtAbort()).toBe(0);
    expect(h.backend.queryCount).toBe(0);
  }, 30_000);
});
