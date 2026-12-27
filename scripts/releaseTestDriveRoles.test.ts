import { expect, test, vi } from "vitest";
import { runTestDriveRoleBackfill } from "./releaseTestDriveRoles";

const limits = {
  now: () => 1, startedAt: 0, timeoutMs: 1000,
  fail: (message: string): never => { throw new Error(message); },
};
const last = { checked: 3, granted: 1, isDone: true, continueCursor: null };

test("walks each role page and reports only aggregate grants", () => {
  const convex = vi.fn()
    .mockReturnValueOnce({ ok: true, value: { checked: 100, granted: 2, isDone: false, continueCursor: "next" } })
    .mockReturnValueOnce({ ok: true, value: last });
  expect(runTestDriveRoleBackfill({ ...limits, convex })).toBe("Test drive roles checked in this run: 103. New grants: 3.");
  expect(convex.mock.calls).toEqual([
    [["run", "testDriveRoleBackfill:runPage", '{"cursor":null}']],
    [["run", "testDriveRoleBackfill:runPage", '{"cursor":"next"}']],
  ]);
});

test.each([null, {}, { ...last, checked: 101 }, { ...last, granted: 4 },
  { ...last, granted: -1 }, { ...last, continueCursor: "untrusted" },
  { ...last, isDone: false }, { ...last, isDone: false, continueCursor: "repeated" },
])("refuses missing, inconsistent or stalled role evidence %#", value => {
  expect(() => runTestDriveRoleBackfill({ ...limits, convex: () => ({ ok: true, value }) })).toThrow(/role migration/);
});

test("does not expose backend errors or call past the deadline", () => {
  const convex = vi.fn(() => ({ ok: false as const, reason: "private details" }));
  expect(() => runTestDriveRoleBackfill({ ...limits, convex })).toThrow(/call failed/);
  expect(() => runTestDriveRoleBackfill({ ...limits, timeoutMs: 1, convex })).toThrow(/deadline/);
  expect(convex).toHaveBeenCalledTimes(1);
});
