/**
 * The pages of the history against Convex's own `useQueries`. Only the client under it is invented: like the real
 * one it runs a question once for all who ask it, and holds on to the answer until nobody asks any more.
 */
import type { ReactNode } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { decided, orgId, pastPage } from "./__fixtures__/approvalsPageFixture";
import type { Decided, DecidedPage } from "./approvalItems";
import { useDecidedPages, type HistoryPage } from "./useDecidedPages";

type Args = { orgId: string; before?: number };
type Held = { args: Args; answer: DecidedPage | Error | undefined; tell: Set<() => void> };

/** Two answers to a page, as `approvalFeed.decided` cuts them: `before` itself is not part of the page. */
const SIZE = 2;
const server = {
  rows: [] as Decided[],
  /** By the `before` of a page: what the server says there instead. */
  instead: new Map<number | undefined, DecidedPage | Error>(),
  held: new Map<string, Held>(),
  /** The `before` of every question that reached the server. */
  asked: [] as (number | undefined)[],
};
function answerTo({ before }: Args): DecidedPage | Error {
  const instead = server.instead.get(before);
  if (instead) return instead;
  const older = server.rows.filter(({ decidedAt }) => before === undefined || decidedAt < before);
  const items = older.slice(0, SIZE);
  return pastPage(items, { olderThan: older.length > SIZE ? items[items.length - 1].decidedAt : null });
}
const client = {
  watchQuery: (_query: unknown, args: Args) => {
    const token = JSON.stringify(args);
    return {
      onUpdate: (tell: () => void) => {
        const held: Held = server.held.get(token) ?? { args, answer: undefined, tell: new Set() };
        if (!server.held.has(token)) {
          server.held.set(token, held);
          server.asked.push(args.before);
        }
        held.tell.add(tell);
        return () => {
          held.tell.delete(tell);
          if (held.tell.size === 0) server.held.delete(token);
        };
      },
      localQueryResult: () => {
        const answer = server.held.get(token)?.answer;
        // The real client makes a new error at every look, too.
        if (answer instanceof Error) throw new Error(answer.message);
        return answer;
      },
      journal: () => undefined,
    };
  },
} as unknown as ConvexReactClient;

/** One round trip: every question that is open gets the answer of now. */
const arrive = () =>
  act(async () => {
    const open = [...server.held.values()];
    for (const held of open) held.answer = answerTo(held.args);
    for (const held of open) held.tell.forEach((tell) => tell());
  });
/** As many round trips as a chain of pages needs. */
const settle = async () => {
  for (let trip = 0; trip < 6; trip++) await arrive();
};
const open = () =>
  renderHook(() => useDecidedPages(orgId), {
    wrapper: ({ children }: { children: ReactNode }) => <ConvexProvider client={client}>{children}</ConvexProvider>,
  }).result;
type Opened = ReturnType<typeof open>;
const ids = ({ current }: Opened) => current.pages.flatMap(({ items }) => items.map(({ id }) => id));
const markOf = ({ lacks }: HistoryPage) => (typeof lacks === "string" ? { nothing: "", everything: "failed" }[lacks] : "unread");
const marks = ({ current }: Opened) => [...current.pages.map(markOf), current.loading === null ? "" : "loading"].filter(Boolean);
/** The rows and, under those of its page, what a page says that it lacks: one list, as they stand on the screen. */
const listOf = ({ current }: Opened) =>
  current.pages.flatMap((page) => [...page.items.map(({ id }) => id), markOf(page)]).filter(Boolean);
/** Asks the page that has this mark again. */
const retry = ({ current }: Opened, mark: string) =>
  act(() => {
    const page = current.pages.find((one) => markOf(one) === mark);
    if (!page) throw new Error(`no ${mark} page`);
    page.retry();
  });
const older = async (history: Opened) => {
  act(() => history.current.older());
  await settle();
};
const letGoTurn = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(60);
  });
const row = (at: number) => decided("PROFIT", `at${at}`, at);
const arrival = (at: number) => server.rows.unshift(row(at));
const rowsTo = (last: number) => server.rows.filter(({ decidedAt }) => decidedAt >= last).map(({ id }) => id);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  server.rows = [90, 80, 70, 60, 50, 40, 30].map(row);
  server.instead.clear();
  server.held.clear();
  server.asked = [];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("each page starts where the page above it ends, and the last one offers no more", async () => {
  const history = open();
  expect(marks(history)).toEqual(["loading"]);
  await settle();
  expect(ids(history)).toEqual(["at90", "at80"]);
  expect(history.current.end).toBe("more");
  await older(history);
  await older(history);
  await older(history);
  expect(server.asked).toEqual([undefined, 80, 60, 40]);
  expect(ids(history)).toEqual(["at90", "at80", "at70", "at60", "at50", "at40", "at30"]);
  expect(history.current.end).toBe("whole");
});

test("a new answer takes nothing away: all rows stay while the gap is read, and then each is there once", async () => {
  const history = open();
  await settle();
  await older(history);
  await older(history);
  const before = ids(history);
  expect(before).toEqual(["at90", "at80", "at70", "at60", "at50", "at40"]);
  arrival(100);
  server.asked = [];
  await arrive();
  expect(ids(history)).toEqual(before);
  await settle();
  expect(ids(history)).toEqual(["at100", ...before]);
  // One page is new; the older ones keep their cursor, which Convex has an answer for.
  expect(server.asked).toEqual([90, 80, 60]);
});

test.each([
  ["one page", 80, 0],
  ["a history read to its end", 30, 3],
])("new answers over %s reach as far back as before", async (_, last, presses) => {
  const history = open();
  await settle();
  for (let press = 0; press < presses; press++) await older(history);
  const { end } = history.current;
  for (const at of [100, 110, 120, 130, 140, 150]) {
    arrival(at);
    await settle();
    expect(ids(history)).toContain(`at${last}`);
    expect(ids(history)).toEqual(server.rows.slice(0, ids(history).length).map(({ id }) => id));
  }
  expect(history.current.end).toBe(end);
  // A page that others cover is let go, so there are no more pages than the rows need, and one that is not full.
  expect(server.held.size).toBeLessThanOrEqual(Math.ceil(ids(history).length / SIZE) + 1);
  server.asked = [];
  await settle();
  expect(server.asked).toEqual([]);
});

test("a second answer that comes while the gap is read loses nothing either", async () => {
  const history = open();
  await settle();
  await older(history);
  arrival(100);
  await arrive();
  arrival(110);
  arrival(120);
  await arrive();
  expect(ids(history)).toEqual(["at90", "at80", "at70", "at60"]);
  await settle();
  expect(ids(history)).toEqual(rowsTo(60));
});

test("a gap that cannot be read is said in its place, between what is new and what is older", async () => {
  const history = open();
  await settle();
  await older(history);
  arrival(100);
  server.instead.set(90, new Error("PRIVATE"));
  await settle();
  expect(listOf(history)).toEqual(["at100", "at90", "failed", "at70", "at60"]);
  server.instead.clear();
  retry(history, "failed");
  await letGoTurn();
  await settle();
  expect(marks(history)).toEqual([]);
  expect(ids(history)).toEqual(rowsTo(60));
});

test("a first page that suddenly reaches further back does not repeat what later pages still show", async () => {
  const history = open();
  await settle();
  await older(history);
  await older(history);
  server.instead.set(undefined, pastPage([90, 80, 70, 60, 50].map(row), { olderThan: 50 }));
  await arrive();
  expect(ids(history)).toEqual(["at90", "at80", "at70", "at60", "at50", "at40"]);
});

test("a gap that lacks a kind which the older page has leaves the rows newest first", async () => {
  server.rows = [row(90), row(80), decided("REFUND", "at75", 75), row(70), row(60)];
  const history = open();
  await settle();
  await older(history);
  arrival(100);
  server.instead.set(90, pastPage([row(80), row(70)], { olderThan: 70, unreadKinds: ["REFUND"] }));
  await settle();
  expect(listOf(history)).toEqual(["at100", "at90", "at80", "unread", "at75", "at70"]);
});

test("a page that does not know where it ends keeps the rows newest first, over a failed page too", async () => {
  const history = open();
  await settle();
  await older(history);
  await older(history);
  server.rows = [row(90), row(80), row(70), decided("REFUND", "at65", 65), row(50), decided("REFUND", "at45", 45)];
  const lacking = pastPage([90, 80, 70, 50].map(row), { unreadKinds: ["REFUND"] });
  server.instead.set(undefined, lacking);
  await settle();
  expect(listOf(history)).toEqual(["at90", "at80", "unread", "at70", "at65", "at50", "at45"]);
  // The page from 80 fails: what is known of its time stands above the one that says so.
  server.instead.set(80, new Error("PRIVATE"));
  await settle();
  expect(listOf(history)).toEqual(["at90", "at80", "at70", "unread", "failed", "at50", "at45"]);
});

test("the server's order of one instant holds over two pages", async () => {
  const [car, deal, refund] = (["VEHICLE_EDIT", "PROFIT", "REFUND"] as const).map((kind) => decided(kind, `x${kind}`, 70));
  const history = open();
  await settle();
  server.instead.set(80, pastPage([deal, refund]));
  await older(history);
  server.instead.set(undefined, pastPage([row(90), car],{ unreadKinds: ["REFUND"] }));
  await settle();
  expect(ids(history)).toEqual(["at90", "xPROFIT", "xREFUND", "xVEHICLE_EDIT"]);
});

test("newer decisions are said to be on their way from their arrival until they are shown", async () => {
  const history = open();
  await settle();
  await older(history);
  expect(history.current.newer).toBe(false);
  arrival(100);
  await arrive();
  expect(history.current.newer).toBe(true);
  await arrive();
  expect(history.current.newer).toBe(false);
  expect(ids(history)).toEqual(["at100", "at90", "at80", "at70", "at60"]);
});

test("newer decisions are said to be on their way also above a first page that lacks a kind", async () => {
  const lacking = (rows: Decided[], olderThan: number) => pastPage(rows, { olderThan, unreadKinds: ["REFUND"] });
  server.instead.set(undefined, lacking([row(90), row(80)], 80));
  const history = open();
  await settle();
  arrival(100);
  server.instead.set(undefined, lacking([row(100), row(90)], 90));
  await arrive();
  expect(history.current.newer).toBe(true);
  await settle();
  expect(history.current.newer).toBe(false);
});

test("a first-page retry announces an incoming decision while its gap is loading", async () => {
  server.instead.set(undefined, pastPage([row(90), row(80)], { olderThan: 80, unreadKinds: ["REFUND"] }));
  const history = open();
  await settle();
  await older(history);

  server.instead.delete(undefined);
  arrival(100);
  retry(history, "unread");
  await letGoTurn();
  await arrive();

  expect(ids(history)).not.toContain("at100");
  expect(history.current.newer).toBe(true);
});

test("an unseen decision tied at the visible boundary is announced", async () => {
  const history = open();
  await settle();
  act(() => history.current.older());
  const tied = decided("PROFIT", "at80-first", 80);
  server.instead.set(undefined, pastPage([row(90), tied, row(80)], { olderThan: 80 }));
  const newest = [...server.held.values()].find(({ args }) => args.before === undefined)!;
  await act(async () => {
    newest.answer = answerTo(newest.args);
    newest.tell.forEach((tell) => tell());
  });

  expect(ids(history)).not.toContain("at80-first");
  expect(history.current.newer).toBe(true);
});

test("two page retries each keep their subscription released until their own delay elapses", async () => {
  const history = open();
  await settle();
  server.instead.set(80, new Error("PRIVATE"));
  await older(history);
  server.instead.set(undefined, pastPage([row(90), row(80)], { olderThan: 80, unreadKinds: ["REFUND"] }));
  await settle();

  retry(history, "unread");
  await act(async () => { await vi.advanceTimersByTimeAsync(25); });
  retry(history, "failed");
  expect([...server.held.values()].map(({ args }) => args.before)).toEqual([]);

  await act(async () => { await vi.advanceTimersByTimeAsync(25); });
  expect([...server.held.values()].map(({ args }) => args.before)).toEqual([undefined]);
  await act(async () => { await vi.advanceTimersByTimeAsync(25); });
  expect([...server.held.values()].map(({ args }) => args.before)).toEqual([undefined, 80]);
});

test("neither a retry nor older ones are said to be newer, together or alone", async () => {
  const history = open();
  await settle();
  await older(history);
  await older(history);
  server.instead.set(80, new Error("PRIVATE"));
  await settle();
  expect(listOf(history)).toEqual(["at90", "at80", "failed", "at50", "at40"]);
  // The page has more to say than before, so that a page is read under it, too.
  server.rows.splice(2, 0, row(75));
  server.instead.clear();
  retry(history, "failed");
  expect(history.current.newer).toBe(false);
  await letGoTurn();
  await arrive();
  expect(ids(history)).not.toContain("at75");
  expect(history.current.newer).toBe(false);
  act(() => history.current.older());
  expect(history.current.loading).not.toBeNull();
  expect(history.current.newer).toBe(false);
  await settle();
  expect(ids(history)).toEqual(["at90", "at80", "at75", "at70", "at60", "at50", "at40", "at30"]);
  // The next decision is news again, on the page that was asked again as on any other.
  arrival(100);
  await arrive();
  expect(history.current.newer).toBe(true);
});

test("a history that became shorter drops the pages after its end", async () => {
  const history = open();
  await settle();
  await older(history);
  server.instead.set(undefined, pastPage([row(90)]));
  await settle();
  expect(ids(history)).toEqual(["at90"]);
  expect(history.current.end).toBe("whole");
  expect(server.held.size).toBe(1);
});

test("a first page that names no older ones because a kind could not be read leaves the pages under it", async () => {
  const history = open();
  await settle();
  await older(history);
  server.instead.set(undefined, pastPage([row(90)], { unreadKinds: ["REFUND"] }));
  await settle();
  expect(marks(history)).toEqual(["unread"]);
  expect(ids(history)).toEqual(["at90", "at70", "at60"]);
});

const BROKEN: [string, DecidedPage | Error, string][] = [
  ["fails", new Error("PRIVATE"), "failed"],
  ["has a kind that could not be read", pastPage([row(70)], { olderThan: 60, unreadKinds: ["REFUND"] }), "unread"],
];
test.each(BROKEN)("a later page that %s is asked again alone, with its own `before`", async (_, answer, mark) => {
  const history = open();
  await settle();
  server.instead.set(80, answer);
  await older(history);
  if (mark === "unread") await older(history);
  expect(marks(history)).toEqual([mark]);
  const shown = ids(history);
  server.asked = [];
  server.instead.clear();
  retry(history, mark);
  // Nothing is taken away until the answer comes, neither its rows nor what it said was missing.
  expect(marks(history)).toEqual([mark]);
  expect(ids(history)).toEqual(shown);
  await letGoTurn();
  expect(server.asked).toEqual([80]);
  expect(marks(history)).toEqual([mark]);
  expect(ids(history)).toEqual(shown);
  await settle();
  expect(marks(history)).toEqual([]);
  expect(ids(history)).toContain("at70");
  expect(ids(history)).toContain("at60");
});

test("the first page can be asked again, also while it is the only one", async () => {
  server.instead.set(undefined, new Error("PRIVATE"));
  const history = open();
  await settle();
  expect(marks(history)).toEqual(["failed"]);
  expect(history.current.end).toBeNull();
  server.instead.clear();
  retry(history, "failed");
  expect(server.held.size).toBe(0);
  await letGoTurn();
  await settle();
  expect(ids(history)).toEqual(["at90", "at80"]);
});

test("a page that fails after it was read leaves the older pages, and they are read on", async () => {
  const history = open();
  await settle();
  await older(history);
  server.instead.set(undefined, new Error("PRIVATE"));
  await settle();
  expect(marks(history)).toEqual(["failed"]);
  expect(ids(history)).toEqual(["at70", "at60"]);
  expect(history.current.end).toBe("more");
  act(() => history.current.older());
  // The page that failed is not the one that is on its way.
  expect(history.current.loading).not.toBeNull();
  expect(history.current.pages.map(({ asking }) => asking)).toEqual([false, false]);
  await settle();
  expect(ids(history)).toEqual(["at70", "at60", "at50", "at40"]);
  expect(marks(history)).toEqual(["failed"]);
});

test("an empty page does not end the history while something older is left", async () => {
  server.instead.set(undefined, pastPage([], { olderThan: 80 }));
  const history = open();
  await settle();
  expect(ids(history)).toEqual([]);
  expect(marks(history)).toEqual([]);
  expect(history.current.end).toBe("more");
  await older(history);
  expect(ids(history)).toEqual(["at70", "at60"]);
});

test("nothing is asked any more once the history is closed", async () => {
  open();
  await settle();
  expect(server.held.size).toBe(1);
  cleanup();
  expect(server.held.size).toBe(0);
});
