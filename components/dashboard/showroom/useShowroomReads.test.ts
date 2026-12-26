import { act, cleanup, renderHook } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { useShowroomReads } from "./useShowroomReads";

const WAITING = "dashboardShowroom:waitingDeals org";
const PAYMENTS = "dashboard:todayForRole org";
const server = vi.hoisted(() => ({
  /** What each request is answered in turn; the last answer repeats, and one with none is still loading. */
  answers: {} as Record<string, unknown[]>,
  asked: [] as string[],
  open: new Map<string, unknown>(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  type Query = { query: never; args: { orgId: string; refreshKey?: number } };
  const nameOf = ({ query, args }: Query) =>
    [getFunctionName(query), args.orgId, args.refreshKey].filter((part) => part !== undefined).join(" ");
  return {
    /** One answer per subscription. A dropped one is forgotten, as after the server's next transition. */
    useQueries: (queries: Record<string, Query>) => {
      const names = new Set(Object.values(queries).map(nameOf));
      for (const name of names) {
        if (server.open.has(name)) continue;
        const answers = server.answers[name] ?? [];
        server.open.set(name, answers[Math.min(asks(name), answers.length - 1)]);
        server.asked.push(name);
      }
      useEffect(() => {
        for (const name of server.open.keys()) if (!names.has(name)) server.open.delete(name);
      });
      return Object.fromEntries(Object.entries(queries).map(([id, query]) => [id, server.open.get(nameOf(query))]));
    },
  };
});

const asks = (name: string) => server.asked.filter((asked) => asked === name).length;
const failure = (id: string) => new Error(`Synthetic failure ${id}`);
const deals = { payouts: { items: [], complete: true }, deliveries: { items: [], complete: true } };
const nothing = { sales: false, leads: false, vehicles: false, finance: false };
/** Keys of the same hour or of the next one, on the 22nd or after midnight. */
const NINE = 9 * 32 + 22, TEN = 10 * 32 + 22, MIDNIGHT = 24 * 32 + 23;
type Name = keyof ReturnType<typeof useShowroomReads>;

function open(name: Name, access: Partial<typeof nothing>) {
  const seen: string[] = [];
  const view = renderHook(
    ({ org, key }) => {
      const read = useShowroomReads(org as Id<"organizations">, { ...nothing, ...access }, { refreshKey: key, paymentsKey: key, now: Date.now() })[name];
      if (seen.at(-1) !== read.state) seen.push(read.state);
      return read;
    },
    { initialProps: { org: "org", key: NINE } },
  );
  const read = () => view.result.current;
  return {
    ...view,
    seen,
    state: () => read().state,
    data: () => { const now = read(); return now.state === "ready" ? now.data : now.state; },
    tryAgain: () => act(() => { const now = read(); if (now.state === "failed") now.retry(); }),
    /** The server pushes an answer to a request that is open. */
    answer: (request: string, value: unknown, props = { org: "org", key: NINE }) => {
      server.open.set(request, value);
      view.rerender(props);
    },
  };
}
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const reported = () => vi.mocked(console.error).mock.calls.map(([label, error]) => [label, (error as Error).message]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  server.answers = {};
  server.asked = [];
  server.open.clear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

test("one failure is asked again by itself and never shown, but is reported", () => {
  server.answers[WAITING] = [failure("one"), deals];
  const page = open("waiting", { sales: true });
  wait(1500);
  expect(asks(WAITING)).toBe(1);
  expect(page.state()).toBe("loading");
  wait(600);
  expect(asks(WAITING)).toBe(2);
  expect(page.state()).toBe("ready");
  expect(page.seen).not.toContain("failed");
  expect(reported()).toEqual([["[optional-widget:dashboard-waiting-deals]", "Synthetic failure one"]]);
});

test("a second failure is shown and never asked again until the person or a new key does", () => {
  server.answers[WAITING] = [failure("one"), failure("two")];
  const page = open("waiting", { sales: true });
  wait(2100);
  expect(page.state()).toBe("failed");
  wait(60_000);
  expect(asks(WAITING)).toBe(2);
  page.tryAgain();
  wait(1);
  expect(asks(WAITING)).toBe(3);
  wait(60_000);
  expect(asks(WAITING)).toBe(3);
  expect(page.state()).toBe("failed");
  page.rerender({ org: "org", key: TEN });
  wait(2100);
  expect(asks(WAITING)).toBe(4);
  wait(60_000);
  expect(asks(WAITING)).toBe(4);
});

test("an answer restores the automatic try for a later failure", () => {
  server.answers[WAITING] = [failure("one"), deals];
  const page = open("waiting", { sales: true });
  wait(2100);
  expect(page.state()).toBe("ready");
  // The live query re-runs on the server and fails this time.
  page.answer(WAITING, failure("later"));
  expect(page.state()).toBe("loading");
  wait(2100);
  expect(page.state()).toBe("ready");
});

test("a new key alone does not ask again for a read that takes none", () => {
  server.answers[WAITING] = [deals];
  const page = open("waiting", { sales: true });
  page.rerender({ org: "org", key: TEN });
  wait(2100);
  expect(asks(WAITING)).toBe(1);
  expect(page.seen).toEqual(["ready"]);
});

test("leaving while the automatic try is waiting leaves no timer", () => {
  server.answers[WAITING] = [failure("one")];
  const page = open("waiting", { sales: true });
  wait(500);
  expect(vi.getTimerCount()).toBe(1);
  page.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test("once payments fail to refresh, the answer from before is not shown again as today's", () => {
  const before = { owed: 0 }, after = { owed: 0 };
  // The third is Convex repeating the object it had until the server has answered.
  server.answers[PAYMENTS] = [before, failure("refresh"), before];
  const page = open("payments", { finance: true });
  expect(page.data()).toBe(before);
  page.rerender({ org: "org", key: TEN });
  // Merely in flight, the last answer stands in.
  expect(page.data()).toBe(before);
  wait(1);
  expect(asks(PAYMENTS)).toBe(2);
  expect(page.state()).toBe("loading");
  wait(2100);
  expect(asks(PAYMENTS)).toBe(3);
  expect(page.state()).toBe("loading");
  page.answer(PAYMENTS, after, { org: "org", key: TEN });
  expect(page.data()).toBe(after);
});

test("payments that failed twice stay unverified through Try again and the next hour", () => {
  const before = { owed: 0 };
  server.answers[PAYMENTS] = [before, failure("one"), failure("two"), undefined];
  const page = open("payments", { finance: true });
  page.rerender({ org: "org", key: TEN });
  wait(1);
  wait(2100);
  expect(page.state()).toBe("failed");
  page.tryAgain();
  wait(1);
  expect(page.state()).toBe("loading");
  page.rerender({ org: "org", key: TEN + 32 });
  expect(page.state()).toBe("loading");
  wait(1);
  expect(page.state()).toBe("loading");
});

const SOLD = "dashboardShowroom:soldCars org";
const yesterday = { day: 22 }, today = { day: 23 };
test("only the lead count refreshes at the next quiet boundary and an expired zero cannot claim all clear", () => {
  const minute = 9 * 60 + 2;
  const nextQuietAt = minute * 60_000;
  const query = "dashboardShowroom:quietLeads org";
  const stock = "dashboardShowroom:agingStock org";
  const before = { quietCount: 0, nextQuietAt, complete: true };
  const after = { quietCount: 1 };
  server.answers[`${query} ${NINE}`] = [before];
  server.answers[`${SOLD} ${NINE}`] = [today];
  server.answers[`${stock} ${NINE}`] = [{}];
  vi.setSystemTime(nextQuietAt - 60_000);
  const page = open("leads", { leads: true, sales: true, vehicles: true });
  expect(page.data()).toBe(before);
  expect(asks(`${query} ${minute}`)).toBe(0);

  vi.setSystemTime(nextQuietAt);
  page.rerender({ org: "org", key: NINE });
  expect(asks(`${query} ${minute}`)).toBe(1);
  expect(page.state()).toBe("loading");
  page.answer(`${query} ${minute}`, after);
  expect(page.data()).toBe(after);
  expect(server.open.has(`${query} ${NINE}`)).toBe(false);
  expect(page.seen).toEqual(["ready", "loading", "ready"]);
  for (const name of [stock, SOLD]) {
    expect(server.asked.filter((request) => request.startsWith(name))).toEqual([`${name} ${NINE}`]);
  }
});

function overMidnight(...answers: unknown[]) {
  server.answers[`${SOLD} ${NINE}`] = [yesterday];
  server.answers[`dashboardShowroom:quietLeads org ${NINE}`] = [{}];
  server.answers[`${SOLD} ${MIDNIGHT}`] = answers;
  const page = open("sold", { sales: true, leads: true });
  expect(page.data()).toBe(yesterday);
  page.rerender({ org: "org", key: MIDNIGHT });
  return page;
}

test("the last month stays on screen while its failed replacement is asked again", () => {
  const page = overMidnight(failure("midnight"), today);
  expect(page.data()).toBe(yesterday);
  wait(1500);
  expect(page.data()).toBe(yesterday);
  wait(600);
  expect(page.data()).toBe(today);
  expect(page.seen).toEqual(["ready"]);
  // Never dropped and asked for a second time either.
  expect(asks(`${SOLD} ${NINE}`)).toBe(1);
});

test("the last month is let go only once a failed replacement has been asked again", () => {
  const leads = `dashboardShowroom:quietLeads org ${MIDNIGHT}`;
  server.answers[leads] = [{}];
  const page = overMidnight(failure("midnight"), today);
  // Everything else has answered, and still the old subscription stands in.
  wait(1500);
  expect(page.data()).toBe(yesterday);
  wait(600);
  expect(page.data()).toBe(today);
  expect([...server.open.keys()].filter((name) => name.startsWith(SOLD))).toEqual([`${SOLD} ${MIDNIGHT}`]);
});

test("Try again works while other reads of the new day are still on their way", () => {
  const page = overMidnight(failure("one"), failure("two"), today);
  wait(2100);
  expect(page.state()).toBe("failed");
  page.tryAgain();
  expect(page.data()).toBe(yesterday);
  wait(1);
  expect(page.data()).toBe(today);
  expect(asks(`${SOLD} ${MIDNIGHT}`)).toBe(3);
});

test("a day that failed, asked for again after another one settled, has its automatic try back", () => {
  const first = `${SOLD} ${NINE}`;
  server.answers[first] = [failure("one"), failure("two"), failure("later"), today];
  server.answers[`${SOLD} ${MIDNIGHT}`] = [yesterday];
  const page = open("sold", { sales: true });
  wait(2100);
  expect(page.state()).toBe("failed");
  page.rerender({ org: "org", key: MIDNIGHT });
  expect(page.data()).toBe(yesterday);
  page.rerender({ org: "org", key: NINE });
  expect(asks(first)).toBe(3);
  expect(page.data()).toBe(yesterday);
  wait(2100);
  expect(asks(first)).toBe(4);
  expect(page.data()).toBe(today);
});

test("a new day that failed without settling has its automatic try back when it is asked for again", () => {
  const page = overMidnight(failure("one"), failure("two"), failure("later"), today);
  wait(2100);
  expect(page.state()).toBe("failed");
  page.rerender({ org: "org", key: NINE });
  expect(page.data()).toBe(yesterday);
  page.rerender({ org: "org", key: MIDNIGHT });
  expect(asks(`${SOLD} ${MIDNIGHT}`)).toBe(3);
  expect(page.data()).toBe(yesterday);
  wait(2100);
  expect(asks(`${SOLD} ${MIDNIGHT}`)).toBe(4);
  expect(page.data()).toBe(today);
});

test.each([
  ["dealership", "waiting", WAITING, { org: "org", key: NINE }, { org: "other", key: NINE }],
  ["day", "sold", `${SOLD} ${MIDNIGHT}`, { org: "org", key: MIDNIGHT }, { org: "org", key: NINE }],
] as const)("leaving a %s while its read waits, and coming back, waits the full time once", (_case, name, request, here, away) => {
  server.answers[`${SOLD} ${NINE}`] = [yesterday];
  const page = open(name, { sales: true });
  page.rerender(away);
  server.answers[request] = [failure("one"), failure("two"), deals];
  server.asked = [];
  server.open.delete(request);
  page.rerender(here);
  expect(asks(request)).toBe(1);
  wait(1000);
  page.rerender(away);
  expect(vi.getTimerCount()).toBe(0);
  wait(500);
  page.rerender(here);
  expect(asks(request)).toBe(2);
  expect(vi.getTimerCount()).toBe(1);
  // The first wait would have ended here.
  wait(1900);
  expect(asks(request)).toBe(2);
  wait(200);
  expect(asks(request)).toBe(3);
  expect(page.data()).toBe(deals);
  expect(page.seen).not.toContain("failed");
  expect(vi.getTimerCount()).toBe(0);
});

test("another dealership starts afresh while the last one's failed read is waiting", () => {
  const other = "dashboardShowroom:waitingDeals other";
  server.answers[WAITING] = [failure("org")];
  server.answers[other] = [failure("other"), deals];
  const page = open("waiting", { sales: true });
  wait(1000);
  page.rerender({ org: "other", key: NINE });
  expect(asks(other)).toBe(1);
  // The first dealership's wait ends here, and it is not the second one's.
  wait(1100);
  expect(asks(other)).toBe(1);
  wait(1000);
  expect(asks(other)).toBe(2);
  expect(page.state()).toBe("ready");
  expect(page.seen).not.toContain("failed");
  expect(reported().map(([, message]) => message)).toEqual(["Synthetic failure org", "Synthetic failure other"]);
});
