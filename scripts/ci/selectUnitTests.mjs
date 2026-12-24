/**
 * SCRUM-1025 CLI for the Tests workflow's `unit-plan` job.
 *
 *   node scripts/ci/selectUnitTests.mjs --event <name> --out <selection.json>
 *
 * Writes the decision (mode full | docs-only | queue-reuse | affected, a
 * reason, and for the last three the commit and run whose coverage is re-used),
 * the slice matrix and the test counts to --out and to $GITHUB_OUTPUT; an
 * affected run also gets its selection file next to --out. It exits 0 with mode=full on every error: an undecidable
 * change is the full suite, never a skip.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolveTrustedGitExecutable } from "../trustedGit.mjs";
import { findQueueTestsRun } from "./queueTestsRun.mjs";
import { AFFECTED_SWITCH_VARIABLE, classifyChange, FULL_SLICE_COUNT, parseAffectedSwitch, parseChildAnswer, parseRawDiff } from "./unitTestSelection.mjs";

/** @typedef {import("./unitTestSelection.mjs").Decision} Decision */
/** @typedef {{ id: number, head_sha: string, head_branch: string, conclusion: string }} WorkflowRun */
/** @typedef {{ name: string, expired: boolean }} RunArtifact */
/** @typedef {{ workflow_runs?: WorkflowRun[], artifacts?: RunArtifact[] }} GhResponse */
/** @typedef {(args: string[]) => GhResponse | Promise<GhResponse>} GhFn  GitHub REST GET (path in args[0]) as parsed JSON */

/**
 * The newest successful push run of the Tests workflow on `sha` that still has
 * an unexpired `coverage-report` artifact, or null. `gh(args)` returns parsed JSON.
 */
/**
 * @param {{ repo: string, sha: string, gh: GhFn }} input
 * @returns {Promise<string | null>}
 */
export async function findBaseCoverageRun({ repo, sha, gh }) {
  if (!/^[0-9a-f]{40}$/.test(sha) || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return null;
  const runs = await gh([
    `repos/${repo}/actions/workflows/test.yml/runs?head_sha=${sha}&event=push&status=success&per_page=5`,
  ]);
  for (const run of runs?.workflow_runs ?? []) {
    if (run.head_sha !== sha || run.head_branch !== "main" || run.conclusion !== "success") continue;
    const artifacts = await gh([`repos/${repo}/actions/runs/${run.id}/artifacts?name=coverage-report&per_page=5`]);
    const live = (artifacts?.artifacts ?? []).some((a) => a.name === "coverage-report" && a.expired === false);
    if (live) return String(run.id);
  }
  return null;
}

/**
 * `findBaseCoverageRun`, with a failed lookup read as "no report": the caller then runs the full suite.
 * @param {{ repo: string, sha: string, gh: GhFn }} input
 * @returns {Promise<string | null>}
 */
async function baseRunOrNull(input) {
  try {
    return await findBaseCoverageRun(input);
  } catch {
    return null;
  }
}

const git = (root, args) => execFileSync(resolveTrustedGitExecutable(), args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/**
 * GitHub REST GET through `fetch`, authenticated with the job's token, so no
 * program is resolved through PATH (Sonar S4036). A non-2xx answer or a missing
 * token throws, and `decide` turns any throw into the full suite.
 * @type {GhFn}
 */
export async function ghJson([requestPath], timeoutMs = 30_000) {
  const token = process.env.GH_TOKEN;
  if (!token) throw new Error("GH_TOKEN is not set");
  const response = await fetch(`https://api.github.com/${requestPath}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`GitHub GET ${requestPath.split("?")[0]} answered ${response.status}`);
  return response.json();
}

/** Hard bound on the shadow child process. Well under unit-plan's 15 minutes; a kill is "no report", never a failed plan. */
export const SHADOW_CHILD_TIMEOUT_MS = 60_000;
/** The child's whole JSON document may not exceed this; a larger one is killed and is "no report". */
const SHADOW_CHILD_MAX_BYTES = 8 * 1024 * 1024;
/** Job-summary text produced by the child, keyed by its report (kept out of the plan file). */
const SUMMARIES = new WeakMap();

/** The default, or a smaller positive override (tests only). */
function childTimeoutMs() {
  const override = Number(process.env.AUTOFLOW_AFFECTED_CHILD_TIMEOUT_MS);
  return Number.isInteger(override) && override > 0 && override < SHADOW_CHILD_TIMEOUT_MS ? override : SHADOW_CHILD_TIMEOUT_MS;
}

/** `unit-plan.json` -> `unit-plan.affected.json`: where the shadow report goes, so the required plan is never rewritten. */
export function affectedPlanPath(planPath) {
  return planPath.replace(/(\.json)?$/, ".affected.json");
}

/** A failure to write the REQUIRED plan or outputs: never swallowed, whatever the switch, exactly like origin/main. */
class RequiredWriteError extends Error {
  /** @param {unknown} cause */
  constructor(cause) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

/** The only variables the shadow child inherits: no GITHUB_*, no tokens, nothing it could use to touch the job's own files. */
const CHILD_ENV_KEYS = ["PATH", "Path", "HOME", "USERPROFILE", "SystemRoot", "SYSTEMROOT", "windir", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL"];

/** @param {Record<string, string | undefined>} env */
export function childEnvironment(env) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const key of CHILD_ENV_KEYS) if (typeof env[key] === "string") out[key] = env[key];
  return out;
}

/**
 * Runs the shadow computation in a CHILD PROCESS and returns its report, or throws. A timer in this process cannot
 * interrupt synchronous work (a regex, a loop); a killed child can. Nothing of the shadow code is imported here.
 * @param {object} input JSON-serialisable input of computeAffectedReport
 * @returns {{ report: NonNullable<Decision["affected"]>, summary: string }}
 */
function runShadowChild(input) {
  const result = spawnSync(process.execPath, [path.join(import.meta.dirname ?? path.dirname(fileURLToPath(import.meta.url)), "affectedShadowChild.mjs")], {
    input: JSON.stringify(input),
    encoding: "utf8",
    timeout: childTimeoutMs(),
    killSignal: "SIGKILL",
    maxBuffer: SHADOW_CHILD_MAX_BYTES,
    cwd: input.root,
    env: childEnvironment(process.env),
    windowsHide: true,
  });
  if (result.error) throw new Error(`shadow child failed: ${result.error.message}`);
  if (result.signal) throw new Error(`shadow child ended by ${result.signal}`);
  if (result.status !== 0) throw new Error(`shadow child exited ${result.status}`);
  // Strict allow-list: a fresh object from known fields only; anything else is "no report". The validator lives in
  // unitTestSelection.mjs (no imports): this process awaits nothing but the synchronous, timeout-bounded spawn.
  const answer = parseChildAnswer(JSON.parse(result.stdout));
  if (answer.report.switch !== input.switchValue) throw new Error("shadow child answered for another switch value");
  return answer;
}

/**
 * SCRUM-1149: the `affected` decision, when `on` has everything it needs: a pull
 * request, a selection with a slice count, and a coverage report of the exact
 * base commit to lay it over. Anything missing leaves the full decision and the
 * report as a shadow one.
 * @param {Decision} decision
 * @param {NonNullable<Decision["affected"]>} report
 * @param {{ repo: string, gh: GhFn, baseSha?: string }} base
 * @param {string | undefined} event
 * @returns {Promise<Decision>}
 */
async function promote(decision, report, { repo, gh, baseSha }, event) {
  const shadow = { ...decision, affected: report };
  if (event !== "pull_request" || !baseSha || report.switch !== "on" || report.status !== "selected" || !report.sliceCount || !report.selected?.length) return shadow;
  const baseRunId = await baseRunOrNull({ repo, sha: baseSha, gh });
  if (!baseRunId) return shadow;
  const affected = { ...report, effective: "affected" };
  SUMMARIES.set(affected, affectedRunSummary(affected));
  return { mode: "affected", reason: `affected unit tests: ${report.selected.length} of ${report.total} test files`, baseRunId, baseSha, affected };
}

/** @param {NonNullable<Decision["affected"]>} report */
function affectedRunSummary(report) {
  return `## Affected unit tests\n\nSwitch: \`on\`. This pull request runs **${report.selected?.length} of ${report.total}** test files on ${report.sliceCount} slices. The merge queue runs the full suite.\n`;
}

/**
 * SCRUM-1149: attach what the affected run would be and, at `on`, act on it.
 * With the switch off nothing is spawned or imported.
 * @param {Decision} decision
 * @param {{ affectedSwitch?: string, eventPayload: () => unknown, beforeShadow?: (decision: Decision) => void, repo: string, gh: GhFn, baseSha?: string }} affectedInput
 * @param {{ root: string, event: string | undefined, changed: { status: string, path: string }[] }} context
 * @returns {Promise<Decision>}
 */
async function withAffected(decision, affectedInput, context) {
  const switchValue = parseAffectedSwitch(affectedInput.affectedSwitch);
  if (switchValue === "off" || decision.mode !== "full") return decision;
  // At `shadow` the required plan and outputs are written BEFORE any shadow work, so nothing the child does can stand
  // between them. At `on` the outputs depend on the child's answer, which its timeout bounds.
  if (switchValue === "shadow") {
    try {
      affectedInput.beforeShadow?.(decision);
    } catch (error) {
      throw new RequiredWriteError(error);
    }
  }
  try {
    const { report, summary } = runShadowChild({ ...context, payload: affectedInput.eventPayload(), switchValue });
    SUMMARIES.set(report, summary);
    return await promote(decision, report, affectedInput, context.event);
  } catch (error) {
    // No report, plan unchanged: the shadow code must never change what a required check does.
    console.log(`::warning title=Affected shadow::skipped: ${String(error instanceof Error ? error.message : error).replace(/[\r\n]+/g, " ").slice(0, 200)}`);
    return decision;
  }
}

/**
 * A first-attempt push to main may re-use the merge queue's result (ADR
 * 2026-12-23). "Re-run all jobs" is attempt 2 or later and stays full.
 * @returns {Promise<Decision>}
 */
async function decidePush({ repo, sha, gh }) {
  const full = (why) => ({ mode: "full", reason: `event 'push' runs the full suite: ${why}` });
  try {
    const found = await findQueueTestsRun({ repo, sha, gh });
    if (!found.runId) return full(found.refusal);
    const { runId: baseRunId, artifactId: baseArtifactId, attempt: baseAttempt } = found;
    return { mode: "queue-reuse", reason: `merge-queue run ${baseRunId} passed every unit test on this commit`, baseRunId, baseArtifactId, baseAttempt, baseSha: sha };
  } catch (error) {
    return full(`the merge-queue lookup failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * @param {{ root: string, event: string | undefined, repo: string, ref?: string, runAttempt?: string, sha?: string, gh?: GhFn, affectedSwitch?: string, eventPayload?: unknown, beforeShadow?: (decision: Decision) => void }} input  eventPayload may be a function, read only when the switch is on; beforeShadow runs just before the shadow child is spawned
 * @returns {Promise<Decision>}
 */
export async function decide({ root, event, repo, ref, runAttempt, sha, gh = ghJson, affectedSwitch, eventPayload, beforeShadow }) {
  const extra = { affectedSwitch, beforeShadow, repo, gh, eventPayload: typeof eventPayload === "function" ? eventPayload : () => eventPayload };
  if (event !== "pull_request") {
    const decision = event === "push" && ref === "refs/heads/main" && runAttempt === "1"
      ? await decidePush({ repo, sha, gh })
      : { mode: /** @type {const} */ ("full"), reason: `event '${event}' (ref '${ref ?? ""}', attempt '${runAttempt ?? ""}') runs the full suite` };
    return await withAffected(decision, extra, { root, event, changed: [] });
  }
  // The checkout is the PR merge commit: first parent = the base it was merged
  // into, second = the head. Anything else is not understood, so it is full.
  const parents = git(root, ["rev-list", "--parents", "-n", "1", "HEAD"]).trim().split(" ").slice(1);
  if (parents.length !== 2) {
    return await withAffected({ mode: "full", reason: "HEAD is not a two-parent merge commit" }, extra, { root, event, changed: [] });
  }
  const [baseSha] = parents;
  const changed = parseRawDiff(git(root, ["diff", "--raw", "-z", "--no-renames", "--no-abbrev", baseSha, "HEAD"]));

  const first = classifyChange({ event, changed, baseCoverageAvailable: true });
  if (first.mode !== "docs-only") return await withAffected(first, { ...extra, baseSha }, { root, event, changed });
  const baseRunId = await baseRunOrNull({ repo, sha: baseSha, gh });
  const final = classifyChange({ event, changed, baseCoverageAvailable: baseRunId !== null });
  return final.mode === "docs-only" ? { ...final, baseRunId, baseSha } : await withAffected(final, { ...extra, baseSha }, { root, event, changed });
}

/** `unit-plan.json` -> `unit-plan.selection.json`, the file the runner reads through AUTOFLOW_UNIT_SELECTION. */
export function selectionPath(out) {
  return `${out.replace(/\.json$/, "")}.selection.json`;
}

/**
 * SCRUM-1149: writes the selection BEFORE anything says `affected`. Without the
 * file the run is the full suite.
 * @param {string} file
 * @param {Decision} decision
 * @returns {Decision}
 */
export function withSelectionFile(file, decision) {
  if (decision.mode !== "affected") return decision;
  try {
    writeFileSync(file, `${JSON.stringify({ mode: "affected", selected: decision.affected?.selected, sliceCount: decision.affected?.sliceCount }, null, 2)}\n`, { mode: 0o600 });
    return decision;
  } catch (error) {
    return { mode: "full", reason: `the selection file could not be written: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/**
 * The matrix and the test counts of `$GITHUB_OUTPUT`. Only an affected run has fewer slices or any counts.
 * @param {Decision["affected"]} affected  passed for an affected run only
 */
export function matrixOutputs(affected) {
  const count = affected?.sliceCount ?? FULL_SLICE_COUNT;
  const slices = JSON.stringify(Array.from({ length: count }, (_, index) => index + 1));
  return `slices=${slices}\nslice_count=${count}\nselected_tests=${affected?.selected?.length ?? ""}\ntotal_tests=${affected?.total ?? ""}\n`;
}

/** The pull request event payload (`$GITHUB_EVENT_PATH`), or null when it is missing or not JSON. */
function readEventPayload(env, cwd) {
  if (!env.GITHUB_EVENT_PATH) return null;
  try {
    return JSON.parse(readFileSync(path.resolve(cwd, env.GITHUB_EVENT_PATH), "utf8"));
  } catch {
    return null;
  }
}

/**
 * Best effort: the console line and the job summary of the shadow report. Any failure is a warning.
 * @param {NonNullable<Decision["affected"]>} affected
 * @param {string} affectedSwitch
 * @param {Record<string, string | undefined>} env
 */
async function reportAffected(affected, affectedSwitch, env) {
  try {
    console.log(`affected ${affected.effective} (${affectedSwitch}): ${affected.status}, ${affected.selected?.length ?? "-"} of ${affected.total ?? "-"} test files`);
    if (env.GITHUB_STEP_SUMMARY) {
      const summary = SUMMARIES.get(affected);
      if (summary) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
    }
  } catch (error) {
    console.log(`::warning title=Affected shadow::job summary not written: ${String(error instanceof Error ? error.message : error).replace(/[\r\n]+/g, " ").slice(0, 200)}`);
  }
}

/**
 * Decide, write the decision to `--out` and to `$GITHUB_OUTPUT`. Never throws
 * for an undecidable change: that is mode=full.
 * @param {string[]} args
 * @param {Record<string, string | undefined>} env
 * @param {string} cwd
 * @returns {Promise<Decision>}
 */
export async function main(args, env, cwd) {
  const arg = (name) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const out = arg("--out");
  if (!out) throw new Error("--out is required");
  const affectedSwitch = parseAffectedSwitch(env[AFFECTED_SWITCH_VARIABLE]);
  let outputsWritten = false;
  /** The required part of the decision: the plan file and `$GITHUB_OUTPUT`, written once and never from anything the child produced. */
  const writeRequired = (required, affected) => {
    if (outputsWritten) return;
    writeFileSync(path.resolve(cwd, out), `${JSON.stringify(required, null, 2)}\n`);
    const reason = String(required.reason).replace(/[\r\n]+/g, " ").slice(0, 300);
    console.log(`unit test selection: mode=${required.mode} (${reason})`);
    // The required outputs first: nothing optional may stand between a plan and its outputs.
    // One string, appended once, with the latch set first: a partial failure can never be followed by a second block.
    outputsWritten = true;
    if (env.GITHUB_OUTPUT) {
      const block = `mode=${required.mode}\nreason=${reason}\nbase_run_id=${required.baseRunId ?? ""}\nbase_sha=${required.baseSha ?? ""}\nbase_artifact_id=${required.baseArtifactId ?? ""}\nbase_attempt=${required.baseAttempt ?? ""}\naffected_switch=${affectedSwitch}\n${matrixOutputs(required.mode === "affected" ? affected : undefined)}`;
      appendFileSync(env.GITHUB_OUTPUT, block);
    }
  };
  /** @type {Decision} */
  let decision;
  try {
    decision = await decide({
      root: cwd,
      event: arg("--event"),
      repo: env.GITHUB_REPOSITORY ?? "",
      ref: env.GITHUB_REF,
      runAttempt: env.GITHUB_RUN_ATTEMPT,
      sha: env.GITHUB_SHA,
      affectedSwitch: env[AFFECTED_SWITCH_VARIABLE],
      eventPayload: () => readEventPayload(env, cwd),
      beforeShadow: writeRequired,
    });
  } catch (error) {
    // Only an undecidable change is mode=full. A failed write of the required plan or outputs is not one: it
    // propagates (exit 1) exactly as on origin/main, with the switch at any value.
    if (error instanceof RequiredWriteError) throw error.cause;
    decision = { mode: "full", reason: `selection failed: ${error instanceof Error ? error.message : String(error)}` };
  }
  decision = withSelectionFile(selectionPath(path.resolve(cwd, out)), decision);
  if (!decision.affected) {
    writeRequired(decision);
    return decision;
  }
  // REQUIRED (propagates): the plan file and $GITHUB_OUTPUT, written once in writeRequired. Everything below is BEST
  // EFFORT: the shadow report goes to its OWN file, never over the required plan, so no failure here can change it.
  const { affected, ...required } = decision;
  writeRequired(required, affected);
  try {
    writeFileSync(affectedPlanPath(path.resolve(cwd, out)), `${JSON.stringify(decision, null, 2)}\n`);
  } catch (error) {
    console.log(`::warning title=Affected shadow::report file not written: ${String(error instanceof Error ? error.message : error).replace(/[\r\n]+/g, " ").slice(0, 200)}`);
    return required;
  }
  await reportAffected(affected, affectedSwitch, env);
  return decision;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2), process.env, process.cwd());
}