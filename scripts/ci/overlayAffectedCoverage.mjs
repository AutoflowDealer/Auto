/**
 * SCRUM-1149 phase 2(e): an affected test run covers only part of the tree, so Sonar gets the base commit's
 * report with the records of the files this pull request changed taken from the affected run
 * (docs/adr/2026-12-17-scrum1149-affected-unit-tests.md section 4). The base is the exact base commit of the
 * pull request merge: a report of an older ancestor would describe other code.
 *
 *   node scripts/ci/overlayAffectedCoverage.mjs <coverage-dir> <base-coverage-dir> <base-sha> <base-run-id> <selection-file>
 *
 * Any doubt exits 1 with nothing written.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { compareKeys } from "../coverageSlicePlan.mjs";
import { resolveTrustedGitExecutable } from "../trustedGit.mjs";
import { buildProvenance } from "./restampReusedCoverage.mjs";

const SHA = /^[0-9a-f]{40}$/;
// Only reports of a whole tree can be a base; an "affected" one would pass its own gaps on.
const BASE_MODES = ["full", "queue-reuse", "docs-only"];

/**
 * The records of one LCOV text by source path. A record is its `TN:`/`SF:` lines up to `end_of_record`
 * (geninfo(1), tracefile format). Anything that does not parse as that throws.
 * @param {string} text @param {string} label @returns {Map<string, string>}
 */
function parseRecords(text, label) {
  const refuse = (reason) => {
    throw new Error(`${label} LCOV ${reason}`);
  };
  const records = new Map();
  let lines = [];
  let source;
  for (let line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (lines.length === 0) {
      if (line === "") continue;
      if (!/^(TN:|SF:|end_of_record$)/.test(line)) refuse(`has text outside a record: ${JSON.stringify(line)}`);
    }
    if (line.startsWith("TN:") || line.startsWith("SF:")) {
      if (source !== undefined) refuse(`has a record without end_of_record: ${source}`);
      if (line.startsWith("SF:")) {
        source = line.slice(3).replaceAll("\\", "/");
        line = `SF:${source}`;
      }
    }
    lines.push(line);
    if (line === "end_of_record") {
      if (source === undefined) refuse("has a record without SF");
      if (records.has(source)) refuse(`names a file more than once: ${source}`);
      records.set(source, `${lines.join("\n")}\n`);
      lines = [];
      source = undefined;
    }
  }
  if (lines.length > 0) refuse("has a record without end_of_record");
  if (records.size === 0) refuse("has no SF record");
  return records;
}

/**
 * Unchanged files keep their base record (a subset run covers them only partly); changed ones take the affected
 * run's record, or none. One record per file, sorted by path.
 * @param {{ base: string, affected: string, changed: string[] }} input  changed: repo-relative POSIX paths
 */
export function overlayLcov({ base, affected, changed }) {
  const touched = new Set(changed);
  const kept = [...parseRecords(base, "base")].filter(([file]) => !touched.has(file));
  const fresh = [...parseRecords(affected, "affected")].filter(([file]) => touched.has(file));
  return [...kept, ...fresh]
    .sort(([a], [b]) => compareKeys(a, b))
    .map(([, record]) => record)
    .join("");
}

/**
 * Every path that differs between the two commits; a rename is its `D` and its `A`.
 * @param {string} repo @param {string} baseSha @param {string} headSha
 * @returns {{ status: string, path: string }[]}
 */
export function changedPaths(repo, baseSha, headSha) {
  if (!SHA.test(baseSha ?? "") || !SHA.test(headSha ?? "")) throw new Error("base and head must be 40-hex commit ids");
  const fields = execFileSync(resolveTrustedGitExecutable(), ["-C", repo, "diff", "--name-status", "-z", "--no-renames", baseSha, headSha], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 256 * 1024 * 1024,
  }).split("\0");
  const changes = [];
  for (let i = 0; i + 1 < fields.length; i += 2) changes.push({ status: fields[i], path: fields[i + 1] });
  return changes;
}

/** The base directory's lcov.info, only if its own manifest shows it is the whole-tree report of `baseSha`. */
function readBaseReport(dir, baseSha) {
  const lcov = readFileSync(path.join(dir, "lcov.info"), "utf8");
  const manifest = JSON.parse(readFileSync(path.join(dir, "coverage-provenance.json"), "utf8"));
  const checks = {
    sha: manifest?.sha === baseSha,
    mode: BASE_MODES.includes(manifest?.mode),
    lcovBytes: manifest?.lcovBytes === Buffer.byteLength(lcov),
    lcovSha256: manifest?.lcovSha256 === createHash("sha256").update(lcov).digest("hex"),
  };
  for (const [field, matches] of Object.entries(checks)) {
    if (!matches) throw new Error(`base coverage manifest field '${field}' does not match`);
  }
  return lcov;
}

function countSelected(file) {
  const plan = JSON.parse(readFileSync(file, "utf8"));
  const selected = plan?.selected;
  if (plan?.mode !== "affected" || !Array.isArray(selected) || selected.length === 0 || !selected.every((entry) => typeof entry === "string")) {
    throw new Error('the selection must be { mode: "affected", selected: [paths] } with at least one path');
  }
  return selected.length;
}

/** Everything is read, checked and computed before the first write. */
function overlay({ argv, env, repo }) {
  const [dir, baseDir, baseSha, baseRunId, selectionFile] = argv;
  if (!/^\d+$/.test(baseRunId ?? "")) throw new Error("base run id must be numeric");
  const changes = changedPaths(repo, baseSha, env.GITHUB_SHA);
  const base = readBaseReport(baseDir, baseSha);
  const affected = readFileSync(path.join(dir, "lcov.info"), "utf8");
  const lcov = overlayLcov({ base, affected, changed: changes.map((change) => change.path) });
  const before = parseRecords(base, "base");
  const after = parseRecords(lcov, "overlaid");
  const lost = changes.filter((change) => change.status !== "D" && before.has(change.path) && !after.has(change.path));
  if (lost.length > 0) {
    throw new Error(`the affected run has no coverage for changed files the base covers: ${lost.map((change) => change.path).join(", ")}`);
  }
  const provenance = { ...buildProvenance({ env, lcov, baseSha, baseRunId, mode: "affected" }), selectedFiles: countSelected(selectionFile) };
  writeFileSync(path.join(dir, "lcov.info"), lcov);
  writeFileSync(path.join(dir, "tested-merge-sha.txt"), `${env.GITHUB_SHA}\n`);
  writeFileSync(path.join(dir, "coverage-provenance.json"), JSON.stringify(provenance, null, 2));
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
