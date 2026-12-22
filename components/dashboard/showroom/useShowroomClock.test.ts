import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { useShowroomClock } from "./useShowroomClock";

const MINUTE = 60_000;
afterEach(() => { cleanup(); vi.useRealTimers(); });

/** The key at the start and after each step, for a page left open. */
function keysAfter(start: number, timeZone: string, ...minutes: number[]) {
  vi.useFakeTimers({ now: start });
  const { result } = renderHook(() => useShowroomClock(timeZone));
  return [
    result.current.refreshKey,
    ...minutes.map((count) => {
      act(() => { vi.advanceTimersByTime(count * MINUTE); });
      return result.current.refreshKey;
    }),
  ];
}

test("the key holds within an hour and changes on the next", () => {
  const [start, sameHour, nextHour] = keysAfter(Date.UTC(2026, 11, 22, 9, 5), "Asia/Amman", 50, 10);
  expect(sameHour).toBe(start);
  expect(nextHour).not.toBe(start);
});

test("the key changes with the date on screen where midnight falls inside a UTC hour", () => {
  // Midnight in Kolkata is 18:30 UTC.
  const [before, after, later] = keysAfter(Date.UTC(2026, 11, 31, 18, 28), "Asia/Kolkata", 2, 20);
  expect(after).not.toBe(before);
  expect(later).toBe(after);
});

test("the payments key follows the refresh key one minute later", () => {
  // 23:59:30 in Amman, then 00:00:30 and 00:01:30.
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 20, 59, 30) });
  const { result } = renderHook(() => useShowroomClock("Asia/Amman"));
  const yesterday = result.current.refreshKey;
  act(() => { vi.advanceTimersByTime(MINUTE); });
  expect(result.current.refreshKey).not.toBe(yesterday);
  expect(result.current.paymentsKey).toBe(yesterday);
  act(() => { vi.advanceTimersByTime(MINUTE); });
  expect(result.current.paymentsKey).toBe(result.current.refreshKey);
});

test("today is the dealership's date, not the browser's", () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 31, 21, 30) });
  const { result } = renderHook(() => useShowroomClock("Asia/Amman"));
  expect(result.current.today).toEqual({ year: 2027, month: 1, day: 1 });
});
