/**
 * Why a run cannot claim to have accounted for every call: the sentence for the log, and the same reason as data
 * (`coverageReasons` in the JSON report), so that prVerdict.mjs decides without matching message text.
 *
 * SCRUM-1234: a reason whose `kind` starts from the deployed spec carries its calls. Every other reason comes from
 * the checked-out code.
 */
import { findingKey } from "./compare.mjs";

/** @typedef {{ file: string, line: number, identifier: string }} ReasonCall */
/** @typedef {{ kind: string, calls?: ReasonCall[] }} CoverageReason */

/**
 * First occurrence of each finding, identified by exactly `fields` (see
 * `findingKey`); each call site names its own list.
 *
 * @param {any[]} list
 * @param {readonly string[]} fields
 */
export const dedupeFindings = (list, fields) => {
  const seen = new Set();
  return list.filter((f) => {
    const key = findingKey(f, fields);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** @param {any[]} findings @returns {ReasonCall[]} */
const callsOf = (findings) => findings.map(({ file, line, identifier }) => ({ file, line, identifier }));

// ⚠️ SCRUM-178 v2 batch 5. A gap is identified by WHICH CALL (siteId, not just
// file:line: two calls on one line are two sites) and by WHICH SPEC it was found
// against. Identical details from two roles stay two gaps, each attributed, so a
// reader can tell a deployed-spec gap from a candidate-spec gap.
/** @param {string} role */
const tagged = (role) => (/** @type {any} */ g) => ({ ...g, spec: role });

/**
 * @param {{ callCount: number, result: { coverage: { clientCallSitesUnresolved: number }, gaps: any[] },
 *           candidateResult?: { gaps: any[] }, currentResult?: { gaps: any[] },
 *           censusGaps: unknown[], censusOrphans: unknown[], blindSurfaces: string[] }} input
 */
export function coverageAccounting({ callCount, result, candidateResult, currentResult, censusGaps, censusOrphans, blindSurfaces }) {
  /** @type {string[]} */
  const problems = [];
  /** @type {CoverageReason[]} */
  const reasons = [];
  const incomplete = (/** @type {string} */ problem, /** @type {CoverageReason[]} */ ...why) => {
    problems.push(problem);
    reasons.push(...why);
  };

  if (callCount === 0) {
    incomplete("no Convex call sites were discovered, so nothing was checked - a scan that found nothing proves nothing", { kind: "no-call-sites" });
  }
  if (result.coverage.clientCallSitesUnresolved > 0) {
    incomplete(`${result.coverage.clientCallSitesUnresolved} call site(s) the extractor could not resolve`, { kind: "unresolved-call-sites" });
  }
  // ⚠️ A call into a validator this control cannot compare (`args: null`, a
  // `v.record()`, an empty union) is a gap in what was PROVEN, not an unproven
  // value: unwaivable, so it lives here and never in the baseline. Deduped across
  // the two specs by site, because the same call can hit it on both.
  const validatorGaps = dedupeFindings(
    [
      ...result.gaps.map(tagged("deployed")),
      ...(candidateResult?.gaps ?? []).map(tagged("candidate")),
      ...(currentResult?.gaps ?? []).map(tagged("current")),
    ],
    ["surface", "file", "line", "identifier", "siteId", "path", "detail", "spec"]
  );
  if (validatorGaps.length) {
    // The rows are per spec (deployed / candidate / current, each tagged), but the
    // sentence counts CALLS: one call seen through two specs is one call (L-4).
    // A row with no siteId cannot be placed, so it is identified by its line.
    // ⚠️ Deliberately NOT `distinctCallCount`: that gives a site-less finding a key unique to
    // its object (never a match), so one site-less call seen through two specs would count
    // twice here, which is exactly what this dedupe (L-4) exists to prevent.
    const gapCalls = new Set(validatorGaps.map((g) => (g.siteId ? JSON.stringify([g.surface ?? "", g.siteId]) : JSON.stringify([g.surface ?? "", g.file, g.line, g.identifier]))));
    const reasonFor = (/** @type {string} */ kind, /** @type {any[]} */ rows) => (rows.length ? [{ kind, calls: callsOf(rows) }] : []);
    incomplete(
      `${gapCalls.size} call(s) into a validator this control cannot compare (no argument validator, v.record(), empty v.union())`,
      ...reasonFor("deployed-validator-gap", validatorGaps.filter((g) => g.spec === "deployed")),
      // A rendered spec comes from the checked-out code.
      ...reasonFor("validator-gap", validatorGaps.filter((g) => g.spec !== "deployed"))
    );
  }
  if (censusGaps.length) {
    incomplete(`${censusGaps.length} census candidate(s) unresolved or unaccounted for`, { kind: "census-gaps" });
  }
  if (censusOrphans.length) {
    incomplete(`${censusOrphans.length} extractor record(s) the independent census does not recognise`, { kind: "census-orphans" });
  }
  if (blindSurfaces.length) {
    incomplete(
      `the independent census resolved no symbol into the installed convex package on: ${blindSurfaces.join(", ")} (is convex installed?)`,
      { kind: "blind-surfaces" }
    );
  }
  return { problems, reasons, validatorGaps };
}

/**
 * A deployed break whose classification the current spec cannot support: absence
 * of a break there proves nothing (F-2), so it is a coverage problem, not skew.
 *
 * @param {any[]} findings  `classification.uncertain`
 */
export function unclassifiable(findings) {
  return {
    problem: `${findings.length} deployed break(s) cannot be classified because the supplied current spec cannot be compared at that call`,
    reason: { kind: "unclassifiable", calls: callsOf(findings) },
  };
}
