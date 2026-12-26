import { isCount, parseCursorPage, walkCursorPages } from "./releaseCursorPages.ts";
import type { RegistryStep } from "./releaseGuard.ts";

function parseContactPage(value: unknown) {
  const page = parseCursorPage(value);
  if (!page || typeof value !== "object" || value === null || !("checked" in value) || !("changed" in value)) return null;
  const { checked, changed } = value;
  if (!isCount(checked) || checked > 20 || !isCount(changed) || changed > checked) return null;
  if (page.isDone ? page.continueCursor !== null : checked === 0) return null;
  return { ...page, checked, changed };
}

/** SCRUM-1289. Older replies have no contact projection. Never print a message or opaque cursor. */
export function runLeadReplyBackfill(input: {
  convex: (argv: string[]) => RegistryStep;
  now: () => number;
  startedAt: number;
  timeoutMs: number;
  fail: (reason: string) => never;
}): string {
  let checked = 0;
  let changed = 0;
  for (const platform of ["facebook", "instagram"]) {
    const result = walkCursorPages(
      { ...input, maxPages: 1000, refuseAtDeadline: true },
      `Production is deployed, but the ${platform} lead contact backfill`,
      cursor => input.convex(["run", "leadReplies:backfillContactPage", JSON.stringify({ platform, cursor })]),
      parseContactPage,
      page => {
        checked += page.checked;
        changed += page.changed;
      },
    );
    if (!result.ok) return input.fail(result.reason);
  }
  return `${checked} historical DM replies checked. ${changed} lead updates.`;
}
