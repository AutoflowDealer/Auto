import { act, cleanup, renderHook } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { useShowroomReads } from "./useShowroomReads";

const state = vi.hoisted(() => ({
  /** What the server answers to each request in turn; the last one repeats. */
  answers: [] as unknown[],
  requests: 0,
  current: undefined as unknown,
}));
const WAITING = "dashboardShowroom:waitingDeals";

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    /** Every read but waitingDeals is still loading. A dropped read is forgotten, as after the server's next transition. */
    useQueries: (queries: Record<string, { query: never }>) => {
      const id = Object.keys(queries).find((key) => getFunctionName(queries[key].query) === WAITING);
      const live = id !== undefined;
      if (live && state.current === undefined) {
        state.current = state.answers[Math.min(state.requests, state.answers.length - 1)];
        state.requests += 1;
      }
      useEffect(() => {
        if (!live) state.current = undefined;
      }, [live]);
      return live ? { [id]: state.current } : {};
    },
  };
});

const failure = (id: string) => new Error(`Synthetic failure ${id}`);
const deals = { payouts: { items: [], complete: true }, deliveries: { items: [], complete: true } };
const access = { sales: true, leads: false, vehicles: false, finance: false };

function open() {
  const seen: string[] = [];
  const view = renderHook(
    ({ key }) => {
      const { waiting } = useShowroomReads("org" as Id<"organizations">, access, { refreshKey: key, paymentsKey: key });
      if (seen.at(-1) !== waiting.state) seen.push(waiting.state);
      return waiting;
    },
    { initialProps: { key: 1 } },
  );
  return { ...view, seen };
}
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const reported = () => vi.mocked(console.error).mock.calls.map(([label, error]) => [label, (error as Error).message]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(state, { requests: 0, current: undefined });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

test("one failure is asked again by itself and never shown, but is reported", () => {
  state.answers = [failure("one"), deals];
  const { result, seen } = open();
  wait(1500);
  expect(state.requests).toBe(1);
  expect(result.current.state).toBe("loading");
  wait(600);
  expect(state.requests).toBe(2);
  expect(result.current.state).toBe("ready");
  expect(seen).not.toContain("failed");
  expect(reported()).toEqual([["[optional-widget:dashboard-waiting-deals]", "Synthetic failure one"]]);
});

test("a second failure is shown and never asked again until the person or a new key does", () => {
  state.answers = [failure("one"), failure("two")];
  const { result, rerender } = open();
  wait(2100);
  expect(result.current.state).toBe("failed");
  wait(60_000);
  expect(state.requests).toBe(2);
  act(() => { if (result.current.state === "failed") result.current.retry(); });
  wait(1);
  expect(state.requests).toBe(3);
  wait(60_000);
  expect(state.requests).toBe(3);
  expect(result.current.state).toBe("failed");
  rerender({ key: 2 });
  wait(2100);
  expect(state.requests).toBe(4);
  wait(60_000);
  expect(state.requests).toBe(4);
});

test("an answer restores the automatic try for a later failure", () => {
  state.answers = [failure("one"), deals, failure("later"), deals];
  const { result, rerender } = open();
  wait(2100);
  expect(result.current.state).toBe("ready");
  // The live query re-runs on the server and fails this time.
  state.current = state.answers[2];
  state.requests = 3;
  rerender({ key: 1 });
  expect(result.current.state).toBe("loading");
  wait(2100);
  expect(result.current.state).toBe("ready");
});

test("leaving while the automatic try is waiting leaves no timer", () => {
  state.answers = [failure("one")];
  const { unmount } = open();
  wait(500);
  expect(vi.getTimerCount()).toBe(1);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
