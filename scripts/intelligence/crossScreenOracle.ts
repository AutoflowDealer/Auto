/**
 * The fixed rules of the cross-screen consistency oracle (SCRUM-617, epic
 * SCRUM-760 gate G6). One fact — a count, a total, a status — is often shown on
 * several screens; this decides whether those screens agree. Jev may only
 * choose which fact to check next; whether the screens agree is decided here,
 * by code that never consults a model (the SCRUM-350 rule).
 *
 * Pure on purpose: no Playwright, no I/O. The spec reads each surface and hands
 * the readings in, so every rule has a unit test.
 *
 * Money is out of scope: ledger and deal-economics figures belong to the
 * SCRUM-486 oracle, which checks them against owner-ruled literals.
 */

export type Surface = {
  /** Stable id used in findings, e.g. "nav.bellBadge". */
  id: string;
  /** Route the reading comes from, relative to /{orgId}. */
  route: string;
  /** What is read there, in words a reviewer can check by eye. */
  reads: string;
};

export type Fact = {
  id: string;
  description: string;
  /** Every surface must show the same number. */
  surfaces: Surface[];
  /** Set when a surface counts rows that another surface may legitimately omit. */
  caveat?: string;
};

/** One surface's value as the spec observed it; null when it could not be read. */
export type Reading = { surface: string; value: number | null };

export type Verdict =
  | { fact: string; result: "AGREE" }
  | { fact: string; result: "DISAGREE"; expected: number; observed: Reading[] }
  /** A surface could not be read. Counts as a failure, never a skip (SCRUM-760 R4). */
  | { fact: string; result: "UNREADABLE"; missing: string[] };

/**
 * The checked-in catalogue. Every surface is a read of one screen's own number,
 * not of the query behind it, so a screen that miscounts its own data is seen.
 *
 * Retired 2026-12-23 (SCRUM-1223): leads.tilesWithinTotal and
 * leads.tilesWithinActive. The dashboard redesign removed the Leads card they
 * read, so both were always UNREADABLE. Both compared figures from one
 * dashboard.stats result, so neither was an independent cross-check.
 */
export const FACTS: Fact[] = [
  {
    id: "notifications.unread",
    description: "Unread notifications: the bell badge equals the unread rows among the newest 50 non-archived rows of the Notifications page.",
    surfaces: [
      { id: "nav.bellBadge", route: "/notifications", reads: "bell badge (0 when absent)" },
      { id: "notifications.unreadRows", route: "/notifications", reads: "rows still showing the mark-as-read control, among the first 50 rows after Load more is exhausted" },
    ],
    caveat: "The bell reads notifications.list: the newest 75 rows with archived ones dropped, then cut to 50 (convex/notifications.ts:19-25). The page pages through all non-archived rows, so only its newest 50 are comparable; if more than 25 of an account\u0027s newest 75 are archived the bell sees fewer than 50 and a mismatch is a design limit, not a defect.",
  },
];

const isCount = (v: number | null): v is number => v !== null && Number.isFinite(v) && v >= 0;

/** Decide one fact from the readings of its surfaces. */
export function judge(fact: Fact, readings: Reading[]): Verdict {
  const byId = new Map(readings.map((r) => [r.surface, r.value]));
  const missing = fact.surfaces.map((s) => s.id).filter((id) => !isCount(byId.get(id) ?? null));
  if (missing.length > 0) return { fact: fact.id, result: "UNREADABLE", missing };

  const observed = fact.surfaces.map((s) => ({ surface: s.id, value: byId.get(s.id) as number }));
  const [first, ...rest] = observed;
  return rest.every((o) => o.value === first.value)
    ? { fact: fact.id, result: "AGREE" }
    : { fact: fact.id, result: "DISAGREE", expected: first.value, observed };
}

/** A stable fingerprint so repeat findings merge (SCRUM-760 R1). */
export function fingerprint(v: Verdict): string {
  const extra = v.result === "UNREADABLE" ? [...v.missing].sort((a, b) => a.localeCompare(b)).join("+") : v.result === "DISAGREE" ? v.observed.map((o) => o.surface).sort((a, b) => a.localeCompare(b)).join("+") : "";
  return `cross-screen:${v.fact}:${v.result}:${extra}`;
}

/** Verdicts for every fact in the catalogue; a fact with no readings is UNREADABLE. */
export function judgeAll(readings: Reading[], facts: Fact[] = FACTS): Verdict[] {
  return facts.map((f) => judge(f, readings));
}

/** True when the run found nothing wrong. UNREADABLE is a failure, never a pass. */
export const allAgree = (vs: Verdict[]) => vs.length > 0 && vs.every((v) => v.result === "AGREE");
