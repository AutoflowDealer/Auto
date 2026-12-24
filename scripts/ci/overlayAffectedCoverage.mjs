/**
 * SCRUM-1149 phase 2(e): an affected test run covers only part of the tree, so Sonar gets the base commit's
 * report with the records of the files this pull request changed taken from the affected run
 * (docs/adr/2026-12-17-scrum1149-affected-unit-tests.md section 4). The base is the exact base commit of the
 * pull request merge: a report of an older ancestor would describe other code.
 *
 *   node scripts/ci/overlayAffectedCoverage.mjs <coverage-dir> <base-coverage-dir> <base-sha> <base-run-id> <selection-file>
 *
 * A refusal exits 1 with nothing written. A write that fails also exits 1, but can leave part of the files replaced:
 * after exit 1 the caller must not use the directory.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { compareKeys } from "../coverageSlicePlan.mjs";
import { resolveTrustedGitExecutable } from "../trustedGit.mjs";
import { buildProvenance, readMatchingManifest, writeStamp } from "./restampReusedCoverage.mjs";
import { readSelectionPlan } from "./unitSelection.mjs";
import { parseRawDiff } from "./unitTestSelection.mjs";

const SHA = /^[0-9a-f]{40}$/;
// Only reports of a whole tree can be a base; an "affected" one would pass its own gaps on.
const BASE_MODES = new Set(["full", "queue-reuse", "docs-only"]);

/**
 * The source path and normalised text of one record: its `TN:`/`SF:` lines up to `end_of_record`
 * (geninfo(1), tracefile format).
 * @param {string[]} lines @param {(reason: string) => never} refuse @returns {[string, string]}
 */
function parseRecord(lines, refuse) {
  if (!/^(TN:|SF:|end_of_record$)/.test(lines[0])) refuse(`has text outside a record: ${JSON.stringify(lines[0])}`);
  const at = lines.findIndex((line) => line.startsWith("SF:"));
  const next = lines.findIndex((line, index) => at !== -1 && index > at && /^(TN|SF):/.test(line));
  if (next !== -1 || lines.at(-1) !== "end_of_record") refuse("has a record without end_of_record");
  if (at === -1) refuse("has a record without SF");
  // Sonar's reader counts data before the SF line for the file of the previous record.
  if (lines.slice(0, at).some((line) => !line.startsWith("TN:"))) refuse("has a record with data before its SF line");
  const source = lines[at].slice(3).replaceAll("\\", "/");
  const record = lines.with(at, `SF:${source}`).join("\n");
  return [source, `${record}\n`];
}

/**
 * The records of one LCOV text by source path. Anything that does not parse as a list of records throws.
 * @param {string} text @param {string} label @returns {Map<string, string>}
 */
function parseRecords(text, label) {
  const refuse = (reason) => {
    throw new Error(`${label} LCOV ${reason}`);
  };
  const records = new Map();
  let lines = [];
  const close = () => {
    const [source, record] = parseRecord(lines, refuse);
    if (records.has(source)) refuse(`names a file more than once: ${source}`);
    records.set(source, record);
    lines = [];
  };
  for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
    if (lines.length === 0 && line === "") continue;
    lines.push(line);
    if (line === "end_of_record") close();
  }
  // Lines after the last end_of_record are never a whole record, so this throws.
  if (lines.length > 0) close();
  if (records.size === 0) refuse("has no SF record");
  return records;
}

/**
 * Unchanged files keep their base record (a subset run covers them only partly); changed ones take the affected
 * run's record, or none. One record per file, sorted by path. A changed file that still exists and is covered only by
 * the base throws: leaving it out would hide that its coverage is gone. So does an affected record of a deleted file:
 * that report is of another tree.
 * @param {{ base: string, affected: string, changes: { status: string, path: string }[] }} input
 */
export function overlayLcov({ base, affected, changes }) {
  const records = parseRecords(base, "base");
  const fresh = parseRecords(affected, "affected");
  const refuseAny = (reason, found) => {
    if (found.length > 0) throw new Error(`the affected run ${reason}: ${found.map((change) => change.path).join(", ")}`);
  };
  refuseAny("covers deleted files", changes.filter((change) => change.status === "D" && fresh.has(change.path)));
  refuseAny(
    "has no coverage for changed files the base covers",
    changes.filter((change) => change.status !== "D" && records.has(change.path) && !fresh.has(change.path)),
  );
  for (const { path: file } of changes) {
    records.delete(file);
    if (fresh.has(file)) records.set(file, fresh.get(file));
  }
  return [...records]
    .sort(([a], [b]) => compareKeys(a, b))
    .map(([, record]) => record)
    .join("");
}

/**
 * Every path that differs between the two commits; a rename is its `D` and its `A`.
 * @param {string} repo @param {string} baseSha @param {string} headSha
 */
export function changedPaths(repo, baseSha, headSha) {
  if (!SHA.test(baseSha ?? "") || !SHA.test(headSha ?? "")) throw new Error("base and head must be 40-hex commit ids");
  const args = ["-C", repo, "diff", "--raw", "-z", "--no-renames", "--no-abbrev", baseSha, headSha];
  const options = { encoding: /** @type {const} */ ("utf8"), stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 };
  return parseRawDiff(execFileSync(resolveTrustedGitExecutable(), args, options));
}

/** Refuses a base that is not the first parent of the tested merge: the overlaid report would describe another tree. */
function assertFirstParent(repo, baseSha, mergeSha) {
  const args = ["-C", repo, "rev-parse", "--verify", `${mergeSha}^1`];
  const parent = execFileSync(resolveTrustedGitExecutable(), args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  if (parent !== baseSha) throw new Error(`the base ${baseSha} is not the first parent of ${mergeSha}`);
}

/** The base directory's lcov.info, only if its own manifest shows it is the whole-tree report of `baseSha`. */
function readBaseReport(dir, baseSha) {
  // The bytes, not the decoded text: decoding replaces invalid UTF-8, and the digest must be of the file.
  const lcov = readFileSync(path.join(dir, "lcov.info"));
  const { mode } = readMatchingManifest({ dir, lcov, expected: { sha: baseSha }, label: "base" });
  if (!BASE_MODES.has(mode)) throw new Error("base coverage manifest field 'mode' does not match");
  return lcov.toString("utf8");
}

/** Everything is read, checked and computed before the first write. */
function overlay({ argv, env, repo }) {
  const [dir, baseDir, baseSha, baseRunId, selectionFile] = argv;
  if (!/^\d+$/.test(baseRunId ?? "")) throw new Error("base run id must be numeric");
  // One directory means that the base report replaced the affected one: stale records would pass as fresh ones.
  if (path.resolve(dir) === path.resolve(baseDir)) throw new Error("the affected and the base report are in the same directory");
  const changes = changedPaths(repo, baseSha, env.GITHUB_SHA);
  assertFirstParent(repo, baseSha, env.GITHUB_SHA);
  const base = readBaseReport(baseDir, baseSha);
  const affected = readFileSync(path.join(dir, "lcov.info"), "utf8");
  const lcov = overlayLcov({ base, affected, changes });
  const selectedFiles = readSelectionPlan(selectionFile).selected.length;
  writeFileSync(path.join(dir, "lcov.info"), lcov);
  writeStamp(dir, { ...buildProvenance({ env, lcov, baseSha, baseRunId, mode: "affected" }), selectedFiles });
}

/**
 * @param {string[]} argv  [coverage-dir, base-coverage-dir, base-sha, base-run-id, selection-file]
 * @param {Record<string, string | undefined>} env
 * @param {{ log: (line: string) => void, error: (line: string) => void }} [out]
 * @param {string} [repo]  the checkout of the tested merge
 * @returns {number}
 */
export function runCli(argv, env, out = console, repo = process.cwd()) {
  try {
    overlay({ argv, env, repo });
    out.log(`Coverage of the changed files laid over the report of ${argv[2]} (run ${argv[3]}) for ${env.GITHUB_SHA}.`);
    return 0;
  } catch (error) {
    out.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runCli(process.argv.slice(2), process.env);
}
