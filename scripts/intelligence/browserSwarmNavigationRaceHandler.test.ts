import type { Page } from "@playwright/test";
import type { ConvexHttpClient } from "convex/browser";
import { getFunctionName, type FunctionReference } from "convex/server";
import { beforeEach, describe, expect, it } from "vitest";
import { browserMissionTimeoutMs, type BrowserMissionEvidence } from "./browserAttackSwarm";
import type { BrowserMissionExecutionContext } from "./browserAttackSwarmExecutor";
import { BrowserSwarmOracleInconclusiveError } from "./browserSwarmEconomicOracle";
import type { MissionBrowser, MissionBrowserRuntime } from "./browserSwarmEconomicAttacks";
import {
  controlNamed,
  describeBothScreens,
  expenseReversalWindow,
  expenseRow,
  nowhere,
  openButton,
  showExpenseScreen,
} from "./browserSwarmExpenseScreenFixture";
import { NAVIGATION_RACE_LEDGER_WAIT_BOUND_MS, createNavigationRaceAttackHandlers } from "./browserSwarmNavigationRaceAttack";
import { RAW_OUTBOX_ERROR, RAW_OUTBOX_REASON, TICK_AFTER_READS, World, type Faults } from "./browserSwarmNavigationRaceFixture";

/**
 * SCRUM-350 LIFE-1 — handler-level tests for NAVIGATION_RACE.
 *
 * The real handler runs end to end against a scripted backend ledger and a
 * scripted expenses screen. A correct product either applies the interrupted
 * "Reverse & Delete" exactly once or not at all, never lists a reversed
 * expense after a reload, and lets the reversal be repeated to exactly one.
 * Each fault flips one fact, so every judgement in the handler is pinned by a
 * verdict that changes when its wiring is removed. No browser is launched.
 */

class FakePage {
  constructor(private readonly world: World) {}

  url(): string {
    return this.world.url;
  }

  async goto(url: string): Promise<void> {
    this.world.calls.push(`ui:goto ${url}`);
    if (this.world.url !== "about:blank") this.world.history.push(this.world.url);
    this.world.forward = [];
    this.world.url = url;
    this.world.search = "";
  }

  async goBack(): Promise<null> {
    this.world.calls.push("ui:back");
    if (this.world.faults.backStaysPut) return null;
    const previous = this.world.history.pop();
    if (previous !== undefined) {
      this.world.forward.push(this.world.url);
      this.world.url = previous;
    }
    return null;
  }

  async goForward(): Promise<null> {
    this.world.calls.push("ui:forward");
    if (this.world.faults.forwardStaysAway) return null;
    if (this.world.faults.forwardLandsElsewhere) {
      this.world.url = "/org1/leads";
      return null;
    }
    const next = this.world.forward.pop();
    if (next !== undefined) {
      this.world.history.push(this.world.url);
      this.world.url = next;
    }
    return null;
  }

  async reload(): Promise<void> {
    this.world.calls.push("ui:reload");
    if (this.world.faults.reloadThrows) throw new Error("Navigation failed");
    this.world.reloads += 1;
    this.world.phase = "closed";
    this.world.reason = "";
    this.world.search = "";
  }

  getByPlaceholder(words: string | RegExp) {
    const isSearch = controlNamed(["search"], words) !== null;
    return isSearch ? { fill: async (text: string) => void (this.world.search = text) } : nowhere(String(words));
  }

  locator(selector: string) {
    if (selector === '[id^="row-"]') return { count: async () => this.world.rowsDrawn() };
    const id = /^#row-(exp[12])$/.exec(selector)?.[1] as "exp1" | "exp2" | undefined;
    if (!id) throw new Error(`unexpected selector ${selector}`);
    const remove = () => {
      this.world.calls.push("ui:open delete dialog");
      this.world.phase = "confirm";
    };
    return expenseRow({ isListed: () => this.world.rowListed(id), remove: id === "exp1" ? remove : undefined });
  }

  getByRole(role: string, options?: { name?: string | RegExp }) {
    const { world } = this;
    if (role !== "dialog") return openButton(role, options, () => !world.url.includes("dashboard"), () => undefined);
    return expenseReversalWindow({
      phase: () => world.phase,
      remove: () => {
        world.calls.push("ui:delete permanently");
        world.phase = "reversal";
      },
      reverse: () => world.clickReverse(),
      type: () => {
        world.calls.push("ui:type reason");
        world.reason = "typed";
      },
    });
  }
}

function harness(faults: Faults = {}, options: { signal?: AbortSignal; finishFails?: boolean; oracle?: string } = {}) {
  const world = new World(faults);
  const evidence: Record<string, unknown>[] = [];
  const opened: { finished: boolean }[] = [];
  const runtimeApi: MissionBrowserRuntime = {
    open: async () => {
      const entry = { finished: false };
      opened.push(entry);
      const runtime: MissionBrowser = {
        browser: {} as MissionBrowser["browser"],
        browserContext: { entry } as unknown as MissionBrowser["browserContext"],
        page: new FakePage(world) as unknown as Page,
        paths: { root: "r", trace: "t", screenshot: "s", backendState: "backend-state.json" },
      };
      return runtime;
    },
    finish: async (runtime) => {
      (runtime.browserContext as unknown as { entry: { finished: boolean } }).entry.finished = true;
      if (options.finishFails) throw new AggregateError([new Error("trace stop failed")], "cleanup failed");
      return ["trace.zip", "final.png"];
    },
    rethrowAfterCleanup: async (_runtime, error) => {
      throw error;
    },
    writeBackendEvidence: async (paths, value) => {
      evidence.push(JSON.parse(JSON.stringify(value)) as Record<string, unknown>);
      return paths.backendState;
    },
    resolveOrgRoute: async () => "org1",
    authenticatedClient: async () => {
      const run = (ref: FunctionReference<"query" | "mutation">, args: Record<string, unknown>) =>
        Promise.resolve().then(() => world.call(getFunctionName(ref), args));
      return { query: run, mutation: run } as unknown as ConvexHttpClient;
    },
  };
  const context = {
    manifest: { runId: "run-1" },
    worker: { workerId: "worker-1" },
    mission: { id: "mission-1", family: "NAVIGATION_RACE", oracle: options.oracle ?? "STATE_TRANSITION" },
    signal: options.signal ?? new AbortController().signal,
  } as unknown as BrowserMissionExecutionContext;
  const handler = createNavigationRaceAttackHandlers(runtimeApi, {
    sleep: async () => undefined,
    pollMs: 1,
    postingWaitMs: 500,
    queuedPostingExtraMs: 300,
    raceSettleMs: 0,
    uiSettleMs: 0,
  }).NAVIGATION_RACE;
  if (!handler) throw new Error("no handler registered for NAVIGATION_RACE");
  return { run: (): Promise<BrowserMissionEvidence> => handler(context), world, evidence, opened };
}

const settle = (h: { run: () => Promise<unknown> }): Promise<unknown> => h.run().catch((thrown: unknown) => thrown);

const inconclusive = async (faults: Faults, pattern: RegExp) => {
  const h = harness(faults);
  const error = await settle(h);
  expect(error).toBeInstanceOf(BrowserSwarmOracleInconclusiveError);
  expect((error as Error).message).toMatch(pattern);
  expect(h.evidence).toHaveLength(1);
  expect(h.evidence[0]).toMatchObject({ outcome: "INCONCLUSIVE" });
  expect(h.opened.every((entry) => entry.finished)).toBe(true);
  return h;
};

const breach = async (faults: Faults, pattern: RegExp) => {
  const h = harness(faults);
  const result = await h.run();
  expect(result.oracle).toMatchObject({ kind: "STATE_TRANSITION", passed: false });
  expect(result.oracle.summary).toMatch(pattern);
  expect(h.evidence[0]).toMatchObject({ attack: "NAVIGATION_RACE" });
  expect(h.evidence[0]?.violations).toEqual(expect.arrayContaining([expect.stringMatching(pattern)]));
  return h;
};

const reversals = (h: { world: World }): number => h.world.events.filter((row) => row.eventType === "JOURNAL_REVERSAL").length;

describeBothScreens("SCRUM-350 NAVIGATION_RACE handler: a correct product", () => {
  it("passes when the interrupted request landed, with the click before the back and forward navigation", async () => {
    const h = harness();
    const result = await h.run();
    expect(result.oracle).toMatchObject({ kind: "STATE_TRANSITION", passed: true });
    expect(result.artifacts).toEqual(["trace.zip", "final.png", "backend-state.json"]);

    const order = h.world.calls.filter((call) => ["ui:click Reverse & Delete", "ui:back", "ui:forward", "ui:reload"].includes(call));
    expect(order).toEqual(["ui:click Reverse & Delete", "ui:back", "ui:forward", "ui:reload"]);
    expect(reversals(h)).toBe(1);
    // The dialog had already closed when history went back: the run is judged, and claims no overlap.
    expect(h.evidence[0]).toMatchObject({
      dialogOpenAtBack: false,
      sentinelVisible: true,
      sentinelId: "exp2",
      ledger: {
        repeatPerformed: false,
        sentinelPosted: { events: [expect.objectContaining({ id: "s1", status: "POSTED" })] },
        sentinelAfter: { events: [expect.objectContaining({ id: "s1", status: "POSTED" })] },
      },
    });
    expect(result.oracle.summary).not.toMatch(/was interrupted/i);
    expect(result.oracle.summary).toMatch(/not established/);
    expect(h.evidence[0]).toMatchObject({
      attack: "NAVIGATION_RACE",
      oracle: "STATE_TRANSITION",
      orgId: "org1",
      expenseId: "exp1",
      expectedCurrency: "JOD",
      violations: [],
      unjudged: [],
      raceOutcome: "APPLIED",
      race: { clickIssued: true, leftScreen: true, returned: true },
      screenRow: "NOT_LISTED",
    });
    expect(h.opened).toHaveLength(1);
    expect(h.opened.every((entry) => entry.finished)).toBe(true);
  });

  it("passes when the request was lost, by repeating the reversal from the returned screen to exactly one", async () => {
    const h = harness({ requestLost: true });
    const result = await h.run();
    expect(result.oracle).toMatchObject({ passed: true });
    expect(h.world.calls.filter((call) => call === "ui:click Reverse & Delete")).toHaveLength(2);
    expect(reversals(h)).toBe(1);
    expect(h.evidence[0]).toMatchObject({
      raceOutcome: "NOT_APPLIED",
      screenRow: "LISTED",
      dialogOpenAtBack: true,
      ledger: { repeatPerformed: true },
      violations: [],
      unjudged: [],
    });
  });

  it("passes on a list too long to draw the seeded expense: it is opened by its own link", async () => {
    const h = harness({ crowded: "from the start" });
    expect((await h.run()).oracle).toMatchObject({ passed: true });
    expect(h.evidence[0]).toMatchObject({ screenRow: "NOT_LISTED", violations: [], unjudged: [] });
  });

  it("plants a run-unique synthetic expense and keeps screen text out of the evidence", async () => {
    const h = harness();
    await h.run();
    expect(h.world.created).toHaveLength(2);
    expect(h.world.created[0]).toMatch(/^swarm-.+-posted$/);
    expect(h.world.created[1]).toMatch(/^swarm-.+-sentinel$/);
    expect(JSON.stringify(h.evidence)).not.toContain("Timeout");
  });
});

describeBothScreens("SCRUM-350 NAVIGATION_RACE handler: breaches", () => {
  it("fails a duplicate reversal produced when the interrupted request lands", async () => {
    const h = await breach({ duplicateOnLand: true }, /2 reversal events/);
    expect(reversals(h)).toBe(2);
  });

  it("fails a half-applied reversal: the original marked reversed with no reversal event", async () => {
    await breach({ halfApplied: true }, /submitted reversal and navigation changed/);
  });

  it("fails a reloaded screen that still lists an expense the ledger shows as reversed", async () => {
    await breach({ staleRow: true }, /still lists an expense the ledger shows as reversed/);
  });

  it("fails that stale row also when newer expenses leave it no room until the list is narrowed to this run", async () => {
    await breach({ staleRow: true, crowded: "after the reload" }, /still lists an expense the ledger shows as reversed/);
  });

  it("fails an unreversed expense the loaded reloaded screen no longer lists, even though the repeat cannot be driven", async () => {
    const h = await breach({ requestLost: true, repeatUnreachable: true }, /does not list an expense the ledger shows as unreversed/);
    // The final ledger was never read; the afterRace that was read is recorded as such.
    expect(h.evidence[0]).toMatchObject({
      screenRow: "NOT_LISTED",
      sentinelVisible: true,
      ledger: { repeatPerformed: false, final: null, afterRace: { events: [expect.objectContaining({ id: "e1", status: "POSTED" })] } },
    });
    expect(h.evidence[0]?.unjudged).toEqual([expect.stringMatching(/was not repeated/)]);
  });

  it("still delivers a proven target breach when the sentinel cannot be read afterwards", async () => {
    const h = await breach({ staleRow: true, sentinelAfterReadFails: true }, /still lists an expense the ledger shows as reversed/);
    expect(h.evidence[0]).toMatchObject({ sentinelAfterError: "ledger unavailable", ledger: { sentinelAfter: null } });
    expect(h.evidence[0]?.unjudged).toEqual([expect.stringMatching(/could not be read after the race/)]);
  });

  it("fails a reversal that also moves another posted expense's ledger", async () => {
    const h = await breach({ sentinelTouched: true }, /sentinel expense's ledger across the race changed/);
    // The breach evidence carries both snapshots, so the movement can be read from it.
    expect(h.evidence[0]).toMatchObject({
      ledger: {
        sentinelPosted: { events: [expect.objectContaining({ id: "s1", status: "POSTED" })] },
        sentinelAfter: { events: [expect.objectContaining({ id: "s1", status: "REVERSED" })] },
      },
    });
  });

  it("fails a posting made in a currency other than the organization's", async () => {
    await breach({ wrongCurrency: true }, /organization's currency is JOD/);
  });

  it("still delivers a proven breach when browser evidence cleanup fails", async () => {
    const h = harness({ staleRow: true }, { finishFails: true });
    const result = await h.run();
    expect(result.oracle.passed).toBe(false);
    expect(result.oracle.summary).toMatch(/browser evidence cleanup also failed/);
  });
});

it("a screen with neither of its names fails the NAVIGATION_RACE mission, it never passes one", async () => {
  showExpenseScreen("neither");
  const h = harness();
  const error = await settle(h);
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toMatch(/Timeout .*Record an expense/);
  expect(h.world.calls).not.toContain("ui:click Reverse & Delete");
});

describeBothScreens("SCRUM-350 NAVIGATION_RACE handler: never a vacuous pass", () => {
  it("is INCONCLUSIVE when history back does not leave the expenses screen", async () => {
    await inconclusive({ backStaysPut: true }, /history back did not leave/);
  });

  it("is INCONCLUSIVE when history forward does not return to the expenses screen", async () => {
    await inconclusive({ forwardStaysAway: true }, /history forward did not return/);
  });

  it("pins returned=false when forward lands off the expenses screen although a Record Expense button is visible", async () => {
    const h = await inconclusive({ forwardLandsElsewhere: true }, /history forward did not return/);
    expect(h.evidence[0]).toMatchObject({ race: { clickIssued: true, leftScreen: true, returned: false } });
    expect(h.world.calls).not.toContain("ui:reload");
  });

  it("reports the failed premise without re-reading the sentinel after the click", async () => {
    const h = await inconclusive({ backStaysPut: true }, /history back did not leave/);
    const click = h.world.calls.indexOf("ui:click Reverse & Delete");
    expect(h.world.calls.slice(click)).not.toContain("read:exp2");
    // No after-read happened, so none is claimed: every after state is recorded as unavailable, none as a copy of posted.
    expect(h.evidence[0]).toMatchObject({
      ledger: {
        repeatPerformed: false,
        posted: { events: [expect.objectContaining({ id: "e1" })] },
        sentinelPosted: { events: [expect.objectContaining({ id: "s1" })] },
        afterRace: null,
        final: null,
        sentinelAfter: null,
      },
    });
    expect(h.evidence[0]?.unjudged).toEqual([expect.stringMatching(/history back did not leave/)]);
  });

  it("is INCONCLUSIVE, never a pass, when the sentinel cannot be read after a clean race", async () => {
    const h = await inconclusive({ sentinelAfterReadFails: true }, /could not be read after the race/);
    expect(h.evidence[0]).toMatchObject({ sentinelAfterError: "ledger unavailable", ledger: { sentinelAfter: null } });
  });

  it("is INCONCLUSIVE, with no navigation, when the click fails inside the browser", async () => {
    const h = await inconclusive({ clickThrows: true }, /was not clicked/);
    expect(h.world.calls).not.toContain("ui:back");
    expect(h.evidence[0]).toMatchObject({ raceError: "Timeout 20000ms exceeded." });  });

  it("is INCONCLUSIVE, with no click, when the screen cannot be driven to the armed action", async () => {
    const h = await inconclusive({ rowMissing: true }, /could not be driven to an armed Reverse & Delete/);
    expect(h.world.calls).not.toContain("ui:click Reverse & Delete");
    expect(h.world.calls).not.toContain("ui:back");
  });

  it("is INCONCLUSIVE when the reload fails, however clean the ledger is", async () => {
    const h = await inconclusive({ reloadThrows: true }, /reloaded expenses screen was not read/);
    expect(h.evidence[0]).toMatchObject({ reloadError: "Navigation failed" });
  });

  it("is INCONCLUSIVE when the list never loads after the reload, however absent the reversed expense looks", async () => {
    // Before the sentinel check this passed: the target row was simply not there yet.
    const h = await inconclusive({ listNeverLoads: true }, /reloaded expenses screen was not read/);
    expect(h.evidence[0]).toMatchObject({ sentinelVisible: false });
    expect(reversals(h)).toBe(1);
  });

  it("is INCONCLUSIVE when the search does not narrow the list to this run: the target may be there, not drawn", async () => {
    const h = await inconclusive({ searchIgnored: true }, /reloaded expenses screen was not read/);
    expect(h.evidence[0]).toMatchObject({ sentinelVisible: true, rowsDrawn: 51 });
  });

  it("is INCONCLUSIVE when a lost request cannot be repeated and nothing else disagrees", async () => {
    const h = await inconclusive({ requestLost: true, repeatClickThrows: true }, /was not repeated from the returned screen/);
    expect(h.evidence[0]).toMatchObject({
      repeatError: "Timeout 20000ms exceeded.",
      screenRow: "LISTED",
      ledger: { repeatPerformed: false, final: null, afterRace: { events: [expect.objectContaining({ id: "e1" })] } },
    });
    expect(reversals(h)).toBe(0);
  });

  it("reports an aborted mission as an abort, not as a verdict", async () => {
    const controller = new AbortController();
    controller.abort(new Error("mission timed out"));
    const h = harness({}, { signal: controller.signal });
    const error = await settle(h);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(BrowserSwarmOracleInconclusiveError);
    expect(h.world.calls).not.toContain("owner:expenses:create");
  });
});

describe("SCRUM-851 NAVIGATION_RACE handler: a posting that waits in the outbox", () => {
  // The waits are the ledger's; the screen is the same step in each.
  beforeEach(() => showExpenseScreen("before"));

  const seededReads = (h: { world: World }): number => h.world.calls.filter((call) => call === "read:exp1").length;
  const timeoutEvidence = (h: { evidence: Record<string, unknown>[] }): Record<string, unknown> =>
    (h.evidence[0]?.ledgerSettleTimeouts as Record<string, unknown>[])[0] as Record<string, unknown>;

  it("waits past the inline wait for a row the outbox verifiably holds, and judges the posting once it lands", async () => {
    const h = harness({ queuedPost: "drains" });
    const result = await h.run();
    expect(result.oracle).toMatchObject({ kind: "STATE_TRANSITION", passed: true });
    expect(seededReads(h)).toBeGreaterThan(TICK_AFTER_READS);
    expect(h.world.calls).toContain("owner:accountingOutbox:listPending");
  });

  it("is INCONCLUSIVE, with the last ledger read and the waiting row, when the queued row never posts", async () => {
    const h = await inconclusive({ queuedPost: "stuck" }, /exp1 did not settle \(0 event\(s\) read, 1 queued post\(s\), wait extended\)/);
    expect(timeoutEvidence(h)).toEqual({
      sourceType: "expenses",
      sourceId: "exp1",
      extendedForQueuedPost: true,
      lastRead: [],
      outbox: "COMPLETE",
      queuedPosts: [{ kind: "POST", status: "PENDING", eventType: "EXPENSE_POSTED", attempts: 0, hasError: false }],
      outboxPagesWithoutMatch: [],
    });
    expect(seededReads(h)).toBeGreaterThan(100);
    // The outbox row's free text can hold tenant data: only structure is published.
    expect(JSON.stringify(h.evidence)).not.toContain(RAW_OUTBOX_REASON);
    expect(JSON.stringify(h.evidence)).not.toContain("4471");
  });

  it("does not extend the wait for a failed row, and publishes no raw error text", async () => {
    const h = await inconclusive({ queuedPost: "failed" }, /1 queued post\(s\)\)/);
    expect(timeoutEvidence(h)).toMatchObject({
      extendedForQueuedPost: false,
      queuedPosts: [{ status: "FAILED", attempts: 10, hasError: true }],
    });
    expect(seededReads(h)).toBeLessThanOrEqual(40);
    expect(JSON.stringify(h.evidence)).not.toContain(RAW_OUTBOX_ERROR);
    expect(JSON.stringify(h.evidence)).not.toContain("someone-elses");
  });

  it("does not extend the wait when a complete page shows nothing queued", async () => {
    const h = await inconclusive({ queuedPost: "none" }, /0 queued post\(s\)\)/);
    expect(timeoutEvidence(h)).toMatchObject({ extendedForQueuedPost: false, outbox: "COMPLETE", queuedPosts: [] });
    expect(seededReads(h)).toBeLessThanOrEqual(40);
  });

  it("does not read an unreadable outbox as empty, nor extend the wait for it", async () => {
    const h = await inconclusive({ queuedPost: "stuck", outboxUnreadable: true }, /outbox unreadable/);
    expect(timeoutEvidence(h)).toMatchObject({ extendedForQueuedPost: false, outbox: "UNREADABLE", queuedPosts: null });
    expect(seededReads(h)).toBeLessThanOrEqual(40);
  });

  it("does not infer absence from a full newest page without the source: the inspection is incomplete and fails closed", async () => {
    const h = await inconclusive({ queuedPost: "none", outboxPage: "full" }, /outbox inspection incomplete, newest page full/);
    const evidence = timeoutEvidence(h);
    expect(evidence).toMatchObject({ extendedForQueuedPost: false, outbox: "INCOMPLETE", outboxPagesWithoutMatch: ["PENDING"] });
    expect((h.evidence[0]?.reason as string) ?? "").not.toMatch(/0 queued post/);
    expect(seededReads(h)).toBeLessThanOrEqual(40);
  });

  it("still extends for a waiting row found in a full page", async () => {
    const h = await inconclusive({ queuedPost: "stuck", outboxPage: "full" }, /1 queued post\(s\), wait extended/);
    expect(timeoutEvidence(h)).toMatchObject({ extendedForQueuedPost: true, outbox: "COMPLETE" });
    expect(seededReads(h)).toBeGreaterThan(100);
  });

  it("leaves room in the mission budget for every ledger wait plus the screen steps", () => {
    const timeoutMs = browserMissionTimeoutMs("NAVIGATION_RACE");
    // Healthy screen steps (navigations, dialog, race settle, reload, repeat) are measured in tens of seconds.
    expect(timeoutMs - NAVIGATION_RACE_LEDGER_WAIT_BOUND_MS).toBeGreaterThanOrEqual(60_000);
    expect(NAVIGATION_RACE_LEDGER_WAIT_BOUND_MS).toBe(5 * 20_000 + 60_000);
  });
});

describe("SCRUM-350 NAVIGATION_RACE handler: mission contract", () => {
  it("refuses a mission whose oracle it does not judge", async () => {
    const h = harness({}, { oracle: "UI_BACKEND_AUTHORITY" });
    await expect(h.run()).rejects.toThrow(/NAVIGATION_RACE does not judge the UI_BACKEND_AUTHORITY oracle/);
    expect(h.world.calls).toEqual([]);
  });
});
