/**
 * SCRUM-1025: a documentation-only pull request has the same code as its base
 * commit, so the Sonar hand-off re-uses the base commit's `coverage-report`
 * (produced by a full push run of this workflow on that exact commit) instead
 * of re-running every test. The trusted Sonar PR workflow binds coverage to the
 * tested merge by `tested-merge-sha.txt`, so the re-used report is re-stamped
 * for THIS run's merge commit and labelled with where it came from.
 *
 * `queue-reuse` (ADR 2026-12-23) is the same for a push to main: the report is
 * the merge-queue run's, of the pushed commit, and its own manifest must say
 * so before it is stamped, including the attempt the plan job's lookup expects.
 *
 *   node scripts/ci/restampReusedCoverage.mjs <coverage-dir> <base-sha> <base-run-id> [docs-only|queue-reuse [base-attempt]]
 *
 * Fails (exit 1) on a missing or empty lcov.info, a malformed argument or a
 * queue manifest that does not match: a report that cannot be shown to be the
 * right one is never stamped.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** The manifest beside a report, only if it has every `expected` field and the bytes and SHA-256 of `lcov`. `label` names the report in a refusal. */
export function readMatchingManifest({ dir, lcov, expected, label }) {
  const manifest = JSON.parse(readFileSync(path.join(dir, "coverage-provenance.json"), "utf8"));
  const wanted = {
    ...expected,
    lcovBytes: Buffer.byteLength(lcov),
    lcovSha256: createHash("sha256").update(lcov).digest("hex"),
  };
  for (const [field, value] of Object.entries(wanted)) {
    const actual = field === "run_id" || field === "run_attempt" ? String(manifest?.[field]) : manifest?.[field];
    if (!value || actual !== value) throw new Error(`${label} coverage manifest field '${field}' does not match`);
  }
  return manifest;
}

/** Refuses a queued report whose own manifest does not show it is the merge queue's full run of this commit. */
function assertQueueManifest({ dir, lcov, baseSha, baseRunId, baseAttempt, env }) {
  if (baseSha !== env.GITHUB_SHA) throw new Error("queue-reuse needs the queue run's commit to be the pushed commit");
  if (!/^[1-9]\d*$/.test(baseAttempt ?? "")) throw new Error("base run attempt must be a positive integer");
  const expected = {
    sha: baseSha,
    run_id: baseRunId,
    run_attempt: baseAttempt,
    workflow: "Tests",
    repository: env.GITHUB_REPOSITORY,
    event_name: "merge_group",
    mode: "full",
  };
  readMatchingManifest({ dir, lcov, expected, label: "queued" });
}

/** Writes the two files that bind a report to its tested commit for the trusted Sonar workflow. */
export function writeStamp(dir, provenance) {
  writeFileSync(path.join(dir, "tested-merge-sha.txt"), `${provenance.sha}\n`);
  writeFileSync(path.join(dir, "coverage-provenance.json"), JSON.stringify(provenance, null, 2));
}

export function buildProvenance({ env, lcov, baseSha, baseRunId, mode = "docs-only" }) {
  return {
    sha: env.GITHUB_SHA,
    ref: env.GITHUB_REF,
    event_name: env.GITHUB_EVENT_NAME,
    workflow: env.GITHUB_WORKFLOW,
    run_id: env.GITHUB_RUN_ID,
    run_attempt: env.GITHUB_RUN_ATTEMPT,
    repository: env.GITHUB_REPOSITORY,
    lcovBytes: Buffer.byteLength(lcov),
    lcovSha256: createHash("sha256").update(lcov).digest("hex"),
    sfRecords: (lcov.match(/^SF:/gm) || []).length,
    daRecords: (lcov.match(/^DA:/gm) || []).length,
    mode,
    reusedFromSha: baseSha,
    reusedFromRunId: baseRunId,
    timestamp: new Date().toISOString(),
  };
}

/** @param {{ dir: string, baseSha: string, baseRunId: string, baseAttempt?: string, env: Record<string, string | undefined>, mode?: string }} input  baseAttempt: queue-reuse only */
export function restamp({ dir, baseSha, baseRunId, baseAttempt, env, mode = "docs-only" }) {
  if (mode !== "docs-only" && mode !== "queue-reuse") throw new Error(`unknown re-use mode '${mode}'`);
  if (!/^[0-9a-f]{40}$/.test(baseSha ?? "")) throw new Error("base sha must be a full 40-character SHA");
  if (!/^\d+$/.test(baseRunId ?? "")) throw new Error("base run id must be numeric");
  if (!/^[0-9a-f]{40}$/.test(env.GITHUB_SHA ?? "")) throw new Error("GITHUB_SHA must be a full 40-character SHA");
  const lcovPath = path.join(dir, "lcov.info");
  if (!existsSync(lcovPath) || statSync(lcovPath).size === 0) throw new Error("re-used coverage has no lcov.info content");
  const lcov = readFileSync(lcovPath, "utf8");
  if (!/^SF:/m.test(lcov)) throw new Error("re-used lcov.info has no source records");
  if (mode === "queue-reuse") assertQueueManifest({ dir, lcov, baseSha, baseRunId, baseAttempt, env });
  writeStamp(dir, buildProvenance({ env, lcov, baseSha, baseRunId, mode }));
}

/**
 * The command line: exit status 0 after re-stamping, 1 with a `::error::`
 * annotation when anything about the re-used report cannot be shown.
 * @param {string[]} argv  [coverage-dir, base-sha, base-run-id, mode?, base-attempt?]
 * @param {Record<string, string | undefined>} env
 * @param {{ log: (line: string) => void, error: (line: string) => void }} [out]
 * @returns {number}
 */
export function runCli(argv, env, out = console) {
  const [dir, baseSha, baseRunId, mode, baseAttempt] = argv;
  try {
    restamp({ dir, baseSha, baseRunId, baseAttempt, env, mode });
    out.log(`Re-used coverage from ${baseSha} (run ${baseRunId}) re-stamped for ${env.GITHUB_SHA}.`);
    return 0;
  } catch (error) {
    out.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runCli(process.argv.slice(2), process.env);
}
