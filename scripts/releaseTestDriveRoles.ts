import { isCount, parseCursorPage, walkCursorPages } from "./releaseCursorPages.ts";
import type { RegistryStep } from "./releaseGuard.ts";

export function runTestDriveRoleBackfill(input: {
  convex: (args: string[]) => RegistryStep;
  now: () => number;
  startedAt: number;
  timeoutMs: number;
  fail: (reason: string) => never;
}): string {
  let granted = 0;
  let checked = 0;
  const result = walkCursorPages(
    { ...input, maxPages: 1000, refuseAtDeadline: true },
    "Production is deployed, but the test drive role migration",
    cursor => input.convex(["run", "testDriveRoleBackfill:runPage", JSON.stringify({ cursor })]),
    value => {
      const page = parseCursorPage(value);
      if (!page || typeof value !== "object" || !value || !("checked" in value) || !("granted" in value)) return null;
      const { checked, granted } = value;
      if (!isCount(checked) || checked > 100 || !isCount(granted) || granted > checked) return null;
      if (page.isDone ? page.continueCursor !== null : checked === 0) return null;
      return { ...page, checked, granted };
    },
    page => {
      checked += page.checked;
      granted += page.granted;
    },
  );
  if (!result.ok) return input.fail(result.reason);
  return `Test drive roles checked in this run: ${checked}. New grants: ${granted}.`;
}
