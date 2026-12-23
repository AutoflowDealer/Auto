// Which Playwright reports the judge accepts, which ones a tier requires, and how role audit reports are combined.
import { ROLE_AUDIT_ROLES } from "../intelligence/trustedBrowserReplayPolicy.mjs";

// The role audit changes one seat's role and runs the same test titles once per role. Each role therefore has its own
// report label, and a record bound to this spec is judged role by role (SCRUM-1223).
export const ROLE_AUDIT_SPEC = "playwright/tests/audit-role-access.spec.ts";
export const ROLE_AUDIT_REPORT_LABELS = Object.freeze(ROLE_AUDIT_ROLES.map(role => `role-audit-${role}`));

// Config paths are selected by repository policy, never passed through from report text.
export const PLAYWRIGHT_CONFIGS = Object.freeze({
  tests: { file: "playwright.config.ts", env: {} },
  visual: { file: "playwright.visual.config.ts", env: {} },
  "opening-visual": { file: "playwright.opening.visual.config.ts", env: {} },
  scenarios: { file: "playwright.scenarios.config.ts", env: { CROSS_SCREEN_ORACLE: "1" } },
  "opening-proof": { file: "playwright.opening-proof.config.ts", env: {} },
  readiness: { file: "playwright.readiness.config.ts", env: {} },
  ...Object.fromEntries(ROLE_AUDIT_REPORT_LABELS.map(label => [label, { file: "playwright.role-audit.config.ts", env: {} }])),
});

// Tier obligations are repository policy; omitting a report cannot remove an execution requirement.
export const PLAYWRIGHT_REQUIRED_REPORTS = Object.freeze({
  pr: Object.freeze(["visual", "opening-visual", "readiness"]),
  full: Object.freeze(["tests", "visual", "opening-visual", "scenarios", "opening-proof", "readiness"]),
});

/**
 * Role reports are accepted in the full tier but are not required by it: without one, only the role records fail.
 * @param {string} configName
 * @param {"pr" | "full" | undefined} tier
 */
export const isReportAllowed = (configName, tier) => tier === undefined ||
  PLAYWRIGHT_REQUIRED_REPORTS[tier].includes(configName) || (tier === "full" && ROLE_AUDIT_REPORT_LABELS.includes(configName));

/**
 * A role record passes only when every role's own report passes it; other records never read those reports.
 * @template {{ id: string, code: string }} V
 * @param {{ impl?: { file?: string } }[]} records
 * @param {{ configName: string, report: object }[]} sources
 * @param {(records: object[], reports: object[]) => V[]} judge verdicts in record order
 * @returns {V[]}
 */
export function judgeByRole(records, sources, judge) {
  const judgeFrom = (subset, chosen) => judge(subset, chosen.map(source => source.report));
  const isRole = record => record.impl?.file === ROLE_AUDIT_SPEC;
  const roleRecords = records.filter(isRole);
  const byRole = ROLE_AUDIT_REPORT_LABELS.map(label => judgeFrom(roleRecords, sources.filter(source => source.configName === label)));
  const roleVerdicts = roleRecords.map((record, index) =>
    byRole.map(verdicts => verdicts[index]).find(verdict => verdict.code !== "PASS") ?? byRole[0][index]);
  const otherVerdicts = judgeFrom(records.filter(record => !isRole(record)),
    sources.filter(source => !ROLE_AUDIT_REPORT_LABELS.includes(source.configName)));
  return records.map(record => /** @type {V} */ ((isRole(record) ? roleVerdicts : otherVerdicts).shift()));
}
