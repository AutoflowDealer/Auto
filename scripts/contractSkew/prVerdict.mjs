/**
 * SCRUM-1234: may this change merge, given the monitor's comparison of its client calls with the deployed backend?
 *
 * The monitor (.github/workflows/contract-skew.yml) judges main. A pull request or merge group is judged only on
 * what it causes, so that a release that moves the live spec does not block every open change. Evidence drift is
 * caused by the change when the comparison of its tree reports a message and the comparison of its base tree, with
 * the same live spec, does not report it as often. It also fails when the comparison did not complete, when drift
 * cannot be attributed, and when coverage is incomplete for a reason in the checked-out code or at a call in a file it
 * edits. Everything else is a warning, and a warning is never a pass.
 *
 * Run in the directory that holds the three files named below:
 *   node scripts/contractSkew/prVerdict.mjs --has-drift
 *   node scripts/contractSkew/prVerdict.mjs --exit-code <cli exit> [--base-exit-code <cli exit on the base>] [--withdrawn]
 * `--withdrawn` says that a deploy started while the comparisons ran. The result is then never a pass.
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { isRunDirectly } from "./runDirectly.mjs";

const REPORT = "skew-report.json";
const BASE_REPORT = "skew-report-base.json";
const CHANGED = "changed-files.nul";

// The codes `cli.mjs --mode production` can end with. 4 and 8 belong to a release.
const PRODUCTION_CODES = new Set([0, 1, 2, 3, 5, 6, 7, 9, 10]);
// The codes after which the base report lists everything the comparison of the base found.
const BASE_CODES = new Set([0, 5, 6, 7, 9, 10]);
const GUIDANCE =
  "To review an unproven path or change its entry, see scripts/contractSkew/BASELINE-IDENTITY.md; " +
  "for a call that only moved, use scripts/contractSkew/relocateBaseline.mjs.";

// Reasons that start from the deployed spec, not from the checked-out code (coverageAccounting.mjs). Failing every
// change for them would also fail the change that repairs the backend. A kind that is not listed here fails.
const DEPLOYED_SPEC_KINDS = new Set(["deployed-validator-gap", "unclassifiable"]);

/**
 * @param {unknown} reasons  `coverageReasons` of the report
 * @returns {import("./coverageAccounting.mjs").ReasonCall[] | null} the calls to hold against the changed files, or
 * null when any part of the incomplete coverage is not explained by the deployed spec alone
 */
function callsOnlyTheDeployedSpecExplains(reasons) {
  if (!Array.isArray(reasons) || !reasons.length) return null;
  const explained = reasons.every(
    (reason) =>
      DEPLOYED_SPEC_KINDS.has(reason?.kind) && reason.calls?.length > 0 && reason.calls.every((/** @type {any} */ call) => typeof call?.file === "string")
  );
  return explained ? reasons.flatMap((reason) => reason.calls) : null;
}

/** @param {any} report @returns {string[] | null} the drift messages of a report, or null when it has no such list */
function driftOf(report) {
  const drift = report?.causes?.evidenceDrift;
  return Array.isArray(drift) && drift.every((message) => typeof message === "string") ? drift : null;
}

/**
 * @param {string} messages  why coverage is incomplete
 * @param {import("./coverageAccounting.mjs").ReasonCall[]} calls  those that only the deployed spec leaves unchecked
 * @param {Set<string>} changed
 * @param {{ failures: string[], warnings: string[] }} findings  added to
 */
function judgeUncheckedCalls(messages, calls, changed, { failures, warnings }) {
  const edited = calls.filter((call) => changed.has(call.file));
  if (!edited.length) {
    warnings.push(
      `Coverage is incomplete only because of the deployed backend, and this change does not edit the client files of those calls. Those calls were not checked. ${messages}`
    );
    return;
  }
  const named = new Set(edited.map((call) => `${call.file}:${call.line} ${call.identifier}`));
  failures.push(
    `COVERAGE INCOMPLETE: this change edits a client file with a call that cannot be compared with the deployed backend: ${[...named].join(", ")}. ` +
      `Release a backend whose validator can be compared (not args: null, v.record() or an empty union), in a change that does not edit this file. ${messages}`
  );
}

/**
 * @param {string[]} drift  the drift messages of this tree
 * @param {string[]} base  the drift messages of the base
 * @param {{ failures: string[], warnings: string[] }} findings  added to
 */
function attributeDrift(drift, base, { failures, warnings }) {
  // How often the base reports each message and this tree has not yet matched it.
  /** @type {Map<string, number>} */
  const unmatched = new Map();
  for (const message of base) unmatched.set(message, (unmatched.get(message) ?? 0) + 1);
  let caused = 0;
  for (const message of drift) {
    const left = unmatched.get(message) ?? 0;
    if (left) {
      unmatched.set(message, left - 1);
      warnings.push(`This change does not cause this difference, but main still reports it: ${message}`);
    } else {
      caused += 1;
      failures.push(`This change causes evidence drift: ${message}`);
    }
  }
  if (caused) failures.push(GUIDANCE);
}

/**
 * @typedef {{ status: "PASS" | "WARNING" | "FAIL", failures: string[], warnings: string[] }} Verdict
 * @param {{ exitCode: number, report: any, changedFiles: string[], baseExitCode: number, baseReport: any, withdrawn?: boolean }} input
 * A report is null when it could not be read; `baseExitCode` is NaN when the base was not compared. `withdrawn` says
 * that a deploy started while the comparisons ran.
 * @returns {Verdict}
 */
export function prVerdict({ exitCode, report, changedFiles, baseExitCode, baseReport, withdrawn = false }) {
  /** @type {string[]} */
  const failures = [];
  /** @type {string[]} */
  const warnings = [];
  /** @returns {Verdict} */
  const verdict = () => {
    if (failures.length) return { status: "FAIL", failures, warnings };
    return { status: warnings.length ? "WARNING" : "PASS", failures, warnings };
  };
  /** @param {string} message */
  const fail = (message) => {
    failures.push(message);
    return verdict();
  };

  // This only takes away a pass. Both trees were compared with the same spec, so a failure stays one: to excuse the
  // failures that a newer spec might clear would also hide those that it does not.
  if (withdrawn) {
    warnings.push(
      "A deploy started while the comparisons ran, or the check for one failed, so the live spec may be out of date. " +
        "This does not show that the change is safe. If the check failed, run it again after the deploy."
    );
  }
  if (!changedFiles.length) return fail("The list of changed files is empty, so coverage cannot be attributed to this change.");
  if (!PRODUCTION_CODES.has(exitCode)) return fail(`The comparison ended with exit code ${exitCode}, which this check does not know.`);
  if (exitCode === 1) return fail("The comparison did not complete (exit 1, tooling failure). Read the log above.");
  if (exitCode === 2) return fail("The comparison was started wrongly (exit 2, usage error).");
  if (exitCode === 3) {
    warnings.push(
      "No comparison with the deployed backend was completed (exit 3): no usable live spec, or a crash in the comparator. " +
        "Read the log above. In each case nothing was checked, so this does not show that the change is safe."
    );
    return verdict();
  }

  const causes = report?.causes;
  const drift = driftOf(report);
  if (
    !drift ||
    !Array.isArray(causes.coverageIncomplete) ||
    !Number.isInteger(causes.unscannedClientFiles) ||
    !Number.isInteger(causes.provenBreaks) ||
    !Number.isInteger(causes.standingDefects)
  ) {
    return fail(`The comparison report is missing or unreadable (exit ${exitCode}).`);
  }
  if (exitCode === 10 && !drift.length) return fail("The comparison reported evidence drift but the report lists none.");
  const base = BASE_CODES.has(baseExitCode) ? driftOf(baseReport) : null;
  if (drift.length && !base) {
    failures.push(
      `Evidence drift could not be attributed: the comparison of the base gave no usable report (exit ${baseExitCode}). ` +
        `Drift in this tree: ${drift.join("; ")}`
    );
  }
  // Exit 7 and 5 outrank these in cli.mjs, so the causes are read whatever the exit code.
  if (exitCode === 6 || causes.unscannedClientFiles > 0) failures.push("COVERAGE GAP: a client file that calls Convex is in no scanned surface.");
  const incomplete = exitCode === 9 || causes.coverageIncomplete.length > 0;
  const messages = causes.coverageIncomplete.join("; ");
  const uncheckedCalls = incomplete ? callsOnlyTheDeployedSpecExplains(report.coverageReasons) : [];
  if (!uncheckedCalls) failures.push(`COVERAGE INCOMPLETE: not every call could be accounted for. ${messages}`);

  if (uncheckedCalls?.length) judgeUncheckedCalls(messages, uncheckedCalls, new Set(changedFiles), { failures, warnings });
  if (base) attributeDrift(drift, base, { failures, warnings });

  if (causes.provenBreaks > 0 || causes.standingDefects > 0 || exitCode === 7 || exitCode === 5) {
    warnings.push(
      `The deployed backend refuses some client calls (proven breaks: ${causes.provenBreaks}, standing defects: ${causes.standingDefects}). ` +
        "This check does not decide that; main and the release do."
    );
  }
  return verdict();
}

/** @param {string} file */
function readReport(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // Exit 3 writes no report, and a run without drift writes no base report.
    return null;
  }
}

/** @param {string | undefined} text */
const codeOf = (text) => (/^\d+$/.test(text ?? "") ? Number(text) : Number.NaN);

/** @param {string[]} argv */
function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "exit-code": { type: "string" },
      "base-exit-code": { type: "string" },
      withdrawn: { type: "boolean" },
      "has-drift": { type: "boolean" },
    },
  });
  // Tells the workflow whether the base has to be compared.
  if (values["has-drift"]) {
    process.exitCode = driftOf(readReport(REPORT))?.length ? 0 : 1;
    return;
  }
  const result = prVerdict({
    exitCode: codeOf(values["exit-code"]),
    report: readReport(REPORT),
    changedFiles: readFileSync(CHANGED, "utf8").split("\0").filter(Boolean),
    baseExitCode: codeOf(values["base-exit-code"]),
    baseReport: readReport(BASE_REPORT),
    withdrawn: values.withdrawn,
  });
  // A workflow command ends at the line break, so each message is one line.
  const line = (/** @type {string} */ message) => message.replace(/[\r\n]+/g, " ");
  for (const message of result.warnings) console.log(`::warning::${line(message)}`);
  for (const message of result.failures) console.log(`::error::${line(message)}`);
  if (result.status === "PASS") console.log("PASS: no evidence drift and no coverage problem against the deployed backend.");
  else if (result.status === "WARNING") console.log("WARNING: not failed, and not proven safe. Read the warnings above.");
  else console.log("FAIL");
  process.exitCode = result.status === "FAIL" ? 1 : 0;
}

if (isRunDirectly(import.meta.url)) main(process.argv.slice(2));
