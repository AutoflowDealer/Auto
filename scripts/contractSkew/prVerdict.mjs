/**
 * SCRUM-1234: may this change merge, given the monitor's comparison of its client calls with the deployed backend?
 *
 * The monitor (.github/workflows/contract-skew.yml) judges main. A pull request or merge group is judged only on
 * what it changed, so that a release that moves the live spec does not block every open change. It fails for drift in
 * its own client files or baseline shards, when the comparison did not complete, and when coverage is incomplete for a
 * reason in the checked-out code or at a call in a file it edits. Everything else is a warning, and a warning is never
 * a pass.
 *
 *   node scripts/contractSkew/prVerdict.mjs --exit-code <cli exit> --report <cli --json> --changed <NUL list>
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { BASELINE_DIRECTORY, shardNameFor } from "./baselineShards.mjs";
import { isRunDirectly } from "./runDirectly.mjs";

// The codes `cli.mjs --mode production` can end with. 4 and 8 belong to a release.
const PRODUCTION_CODES = new Set([0, 1, 2, 3, 5, 6, 7, 9, 10]);
const GUIDE = "scripts/contractSkew/BASELINE-IDENTITY.md";
// Drift kinds that are about the client file that was changed, and what to do with its entry.
const OWN_FILE_FIX = new Map([
  // The entry's `cause` and `fingerprint` come from the comparison: `unproven` in the JSON report in the log.
  ["new", { what: "New unproven call with no baseline entry (copy it from `unproven` in the report above)", fix: "add its entry to" }],
  ["stale", { what: "Baseline entry no longer matches a call", fix: "remove its entry from" }],
  ["multiplicity", { what: "Number of calls differs from the reviewed number", fix: "update its entry in" }],
]);
const SHARD_KINDS = new Set(["malformed", "duplicate", "untrusted-baseline"]);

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

/**
 * @typedef {{ status: "PASS" | "WARNING" | "FAIL", failures: string[], warnings: string[] }} Verdict
 * @param {{ exitCode: number, report: any, changedFiles: string[] }} input  `report` is null when it could not be read
 * @returns {Verdict}
 */
export function prVerdict({ exitCode, report, changedFiles }) {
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

  if (!changedFiles.length) return fail("The list of changed files is empty, so drift cannot be attributed to this change.");
  if (!PRODUCTION_CODES.has(exitCode)) return fail(`The comparison ended with exit code ${exitCode}, which this check does not know.`);
  if (exitCode === 1) return fail("The comparison did not complete (exit 1, tooling failure). Read the log above.");
  if (exitCode === 2) return fail("The comparison was started wrongly (exit 2, usage error).");
  if (exitCode === 3) {
    warnings.push(
      "No comparison with the deployed backend was completed (exit 3): no usable live spec, a deploy during the run, or a crash in the comparator. " +
        "Read the log above. In each case nothing was checked, so this does not show that the change is safe."
    );
    return verdict();
  }

  const causes = report?.causes;
  const drift = causes?.evidenceDrift;
  const details = report?.baseline?.details;
  if (
    !Array.isArray(drift) ||
    !Array.isArray(causes.coverageIncomplete) ||
    !Number.isInteger(causes.unscannedClientFiles) ||
    !Number.isInteger(causes.provenBreaks) ||
    !Number.isInteger(causes.standingDefects) ||
    !Array.isArray(details) ||
    details.length !== drift.length
  ) {
    return fail(`The comparison report is missing or unreadable (exit ${exitCode}).`);
  }

  // Exit 7 and 5 outrank these in cli.mjs, so the causes are read whatever the exit code.
  if (exitCode === 6 || causes.unscannedClientFiles > 0) failures.push("COVERAGE GAP: a client file that calls Convex is in no scanned surface.");
  const changed = new Set(changedFiles);
  if (exitCode === 9 || causes.coverageIncomplete.length > 0) {
    const messages = causes.coverageIncomplete.join("; ");
    const calls = callsOnlyTheDeployedSpecExplains(report.coverageReasons);
    const edited = calls?.filter((call) => changed.has(call.file)) ?? [];
    if (!calls) {
      failures.push(`COVERAGE INCOMPLETE: not every call could be accounted for. ${messages}`);
    } else if (edited.length) {
      const named = new Set(edited.map((call) => `${call.file}:${call.line} ${call.identifier}`));
      failures.push(
        `COVERAGE INCOMPLETE: this change edits a client file with a call that cannot be compared with the deployed backend: ${[...named].join(", ")}. ` +
          `Release a backend whose validator can be compared (not args: null, v.record() or an empty union), in a change that does not edit this file. ${messages}`
      );
    } else {
      warnings.push(
        `Coverage is incomplete only because of the deployed backend, and this change does not edit the client files of those calls. Those calls were not checked. ${messages}`
      );
    }
  }
  if (exitCode === 10 && drift.length === 0) failures.push("The comparison reported evidence drift but the report lists none.");

  const shardChanged = changedFiles.some((file) => file.startsWith(`${BASELINE_DIRECTORY}/`));
  details.forEach((/** @type {import("./baseline.mjs").DriftDetail} */ detail, /** @type {number} */ index) => {
    const own = OWN_FILE_FIX.get(detail.kind);
    if (own && detail.file) {
      const shard = `${BASELINE_DIRECTORY}/${shardNameFor(detail.file)}`;
      if (changed.has(detail.file) || changed.has(shard)) {
        failures.push(
          `${own.what}: ${detail.callSiteId} ${detail.functionId}, argument ${detail.contractPath} ` +
            `(review the path, then ${own.fix} ${shard}; see ${GUIDE}, and relocateBaseline.mjs for a call that only moved).`
        );
        return;
      }
    } else if (SHARD_KINDS.has(detail.kind) && shardChanged) {
      failures.push(`This change edits the baseline and it is not valid: ${drift[index]} (see ${GUIDE}).`);
      return;
    }
    warnings.push(`This check does not fail for this difference, but main still reports it: ${drift[index]}`);
  });

  if (causes.provenBreaks > 0 || causes.standingDefects > 0 || exitCode === 7 || exitCode === 5) {
    warnings.push(
      `The deployed backend refuses some client calls (proven breaks: ${causes.provenBreaks}, standing defects: ${causes.standingDefects}). ` +
        "This check does not decide that; main and the release do."
    );
  }
  return verdict();
}

/** @param {string[]} argv */
function main(argv) {
  const { values } = parseArgs({ args: argv, options: { "exit-code": { type: "string" }, report: { type: "string" }, changed: { type: "string" } } });
  let report = null;
  try {
    report = JSON.parse(readFileSync(values.report ?? "", "utf8"));
  } catch {
    // Exit 3 writes no report. For every other code a null report fails.
  }
  const code = values["exit-code"] ?? "";
  const result = prVerdict({
    exitCode: /^\d+$/.test(code) ? Number(code) : Number.NaN,
    report,
    changedFiles: readFileSync(values.changed ?? "", "utf8").split("\0").filter(Boolean),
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
