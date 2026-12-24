/**
 * SCRUM-1151 step 3, part 3: the verdict. Pure: the plan and the recorded results in, one verdict and its
 * exit code out. The verdicts and their order are listed in docs/adr/2026-12-22-scrum1151-runtime-verify.md.
 */
export const EXIT = Object.freeze({ PASS: 0, NOT_APPLICABLE: 0, FAIL: 1, CANNOT_RUN: 2, NOT_PROVEN: 4 });

const CELL_FIELDS = ["feature", "route", "role", "language", "viewport", "expect"];
const SCOPES = new Set(["NOT_APPLICABLE", "SELECTED", "ALL"]);
const STATUSES = new Set(["passed", "failed", "skipped"]);

const isText = (value) => typeof value === "string" && value !== "";
const isCell = (value) => Boolean(value) && CELL_FIELDS.every((field) => isText(value[field]));
/** All six fields: a result for another route or expectation is a result for another cell. */
const keyOf = (cell) => JSON.stringify(CELL_FIELDS.map((field) => cell[field]));
const nameOf = (cell) => CELL_FIELDS.map((field) => cell[field]).join(" ");
/** Without `expect`: one screen cannot be required to be both ready and denied. */
const screenOf = (cell) => JSON.stringify(CELL_FIELDS.filter((field) => field !== "expect").map((field) => cell[field]));

/** The value as a file would hold it: no holes, no inherited fields. Undefined when no file could. */
function asFile(value) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return undefined;
  }
}
const isResult = (value) =>
  isCell(value) && STATUSES.has(value.status) && Number.isInteger(value.attempts) && value.attempts >= 1;

/** Why the plan cannot be judged, or null. */
function planFault(plan) {
  const { head, mapDigest, scope, cells, changedPending } = plan ?? {};
  if (!isText(head) || !isText(mapDigest) || !SCOPES.has(scope)) return "the plan cannot be read";
  if (!Array.isArray(cells) || !cells.every(isCell) || !Array.isArray(changedPending) || !changedPending.every(isText)) {
    return "the plan cannot be read";
  }
  if ((scope === "NOT_APPLICABLE") !== (cells.length === 0)) return "the plan's cells do not fit its scope";
  if (new Set(cells.map(screenOf)).size !== cells.length) return "the plan requires a cell twice";
  return null;
}

/** Why the record cannot be trusted for this plan, or null. */
function recordFault(plan, record) {
  if (!record || !Array.isArray(record.cells) || !record.cells.every(isResult)) return "the record cannot be read";
  if (record.head !== plan.head) return "the record is for another commit";
  if (record.mapDigest !== plan.mapDigest) return "the record is for another feature map";
  const required = new Set(plan.cells.map(keyOf));
  const seen = new Set();
  for (const result of record.cells) {
    const key = keyOf(result);
    if (!required.has(key)) return `a cell that was not required: ${nameOf(result)}`;
    if (seen.has(key)) return `a cell recorded twice: ${nameOf(result)}`;
    seen.add(key);
  }
  return null;
}

/** What one required cell got wrong: a failure, a gap, or nothing. */
function judgeCell(cell, result) {
  if (!result) return { gap: `${nameOf(cell)}: no result` };
  if (result.status === "skipped") return { gap: `${nameOf(cell)}: skipped` };
  if (result.status === "failed") return { failure: `${nameOf(cell)}: failed${isText(result.why) ? ` (${result.why})` : ""}` };
  return result.attempts > 1 ? { failure: `${nameOf(cell)}: passed only on retry` } : {};
}

function decide(plan, record) {
  const results = new Map(record.cells.map((result) => [keyOf(result), result]));
  const judged = plan.cells.map((cell) => judgeCell(cell, results.get(keyOf(cell))));
  const unproven = plan.changedPending.map((page) => `${page}: changed, but not mapped`);
  const failures = judged.flatMap(({ failure }) => failure ?? []);
  const gaps = judged.flatMap(({ gap }) => gap ?? []);
  if (failures.length) return ["FAIL", [...failures, ...gaps, ...unproven]];
  if (gaps.length) return ["CANNOT_RUN", [...gaps, ...unproven]];
  if (unproven.length) return ["NOT_PROVEN", unproven];
  return [plan.cells.length ? "PASS" : "NOT_APPLICABLE", []];
}

/**
 * @param {any} plan what the plan command printed
 * @param {any} record `{ head, mapDigest, cells: [{ ...cell, status, attempts, why? }] }`
 * @returns {{ verdict: keyof typeof EXIT, exitCode: number, reasons: string[], head: string | null,
 *   mapDigest: string | null, required: number }}
 */
export function judge(givenPlan, givenRecord) {
  const plan = asFile(givenPlan);
  const record = asFile(givenRecord);
  const fault = planFault(plan) ?? recordFault(plan, record);
  const [verdict, reasons] = fault ? ["CANNOT_RUN", [fault]] : decide(plan, record);
  return {
    verdict,
    exitCode: EXIT[verdict],
    reasons,
    head: plan?.head ?? null,
    mapDigest: plan?.mapDigest ?? null,
    required: Array.isArray(plan?.cells) ? plan.cells.length : 0,
  };
}
