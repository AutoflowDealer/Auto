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
import { useDecidedPages } from "./useDecidedPages";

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
        if (answer instanceof Error) throw answer;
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
const ids = ({ current }: Opened) => current.parts.flatMap((part) => (part.kind === "items" ? part.items.map(({ id }) => id) : []));
const marks = ({ current }: Opened) => current.parts.flatMap((part) => (part.kind === "items" ? [] : [part.kind]));
const older = async (history: Opened) => {
  act(() => history.current.older());
  await settle();
};
const letGoTurn = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(60);
  });
const row = (at: number) => decided("PROFIT", `at${at}`, at);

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

test("a new answer moves every later page: no row falls between two pages and none shows twice", async () => {
  const history = open();
  await settle();
  await older(history);
  await older(history);
  server.rows = [100, 90, 80, 70, 60, 50, 40, 30].map(row);
  await arrive();
  // The second page is on its way; what is already here is shown once.
  expect(new Set(ids(history)).size).toBe(ids(history).length);
  await settle();
  expect(ids(history)).toEqual(["at100", "at90", "at80", "at70", "at60", "at50"]);
  expect([...server.held.values()].map(({ args }) => args.before)).toEqual([undefined, 90, 70]);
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
  const shown = ids(history).filter((id) => id !== "at70");
  server.asked = [];
  server.instead.clear();
  const part = history.current.parts.find(({ kind }) => kind === mark);
  act(() => {
    if (part && "retry" in part) part.retry();
  });
  // The rest is not taken away meanwhile.
  expect(marks(history)).toEqual(["loading"]);
  expect(ids(history)).toEqual(shown);
  await letGoTurn();
  expect(server.asked).toEqual([80]);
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
  const [part] = history.current.parts;
  act(() => {
    if (part.kind === "failed") part.retry();
  });
  expect(server.held.size).toBe(0);
  await letGoTurn();
  await settle();
  expect(ids(history)).toEqual(["at90", "at80"]);
});

test("a page that fails after it was read leaves the older pages where they are", async () => {
  const history = open();
  await settle();
  await older(history);
  server.instead.set(undefined, new Error("PRIVATE"));
  await settle();
  expect(marks(history)).toEqual(["failed"]);
  expect(ids(history)).toEqual(["at70", "at60"]);
});

test("an empty page does not end the history while something older is left", async () => {
  server.instead.set(undefined, pastPage([], { olderThan: 80 }));
  const history = open();
  await settle();
  expect(history.current.parts).toEqual([]);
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
