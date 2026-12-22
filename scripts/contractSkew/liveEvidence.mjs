/**
 * SCRUM-1070: the live spec of the SELF-HOSTED production backend, carried from
 * the release to the monitor as a workflow artifact. No GitHub-hosted job
 * outside the release holds a Convex credential.
 *
 *   capture <file>  in `deploy-production.yml`, after the rollout: ask the live
 *                   backend (never the source) what it serves.
 *   locate <file>   in `contract-skew.yml`: name the latest successful
 *                   production deploy attempt whose artifact may be trusted
 *                   (outputs `run_id`, `run_attempt`, `sha`, `attempt`) for
 *                   `download-artifact` to fetch. When there is none, <file>
 *                   is `{ "unavailable": reason }`.
 *   recheck         after the comparison: exit 3 unless `locate` still answers
 *                   `DEPLOY_ATTEMPT` and `DEPLOYED_SHA`.
 *
 * Design and limits: docs/adr/2026-12-22-scrum1070-skew-monitor-self-hosted.md
 */
import fs from "node:fs";
import path from "node:path";
import {
  assertSelfHostedCliEnv,
  assertSelfHostedDeploymentIdentity,
  fetchInstanceName,
  parseSelfHostedUrl,
  requireBoundSelfHostedKey,
} from "../releaseTarget.ts";
import { checkEvidence, redact, runConvex, specDigest } from "./fetchSpec.mjs";
import { isRunDirectly } from "./runDirectly.mjs";

export { checkEvidence };

export const EVIDENCE_ARTIFACT = "production-function-spec";
export const EVIDENCE_FILE = "live-function-spec.json";
/** Inside the capture step's `timeout-minutes`, so the category is still printed. */
const CLI_TIMEOUT_MS = 120_000;

/** @param {string} reason */
const refuse = (reason) => /** @type {{ok: false, reason: string}} */ ({ ok: false, reason });
/** `category` is one of a fixed set: it is all a public log gets. */
const failed = (/** @type {string} */ category, /** @type {string} */ reason, /** @type {number|null} */ cliExit = null) => ({
  ...refuse(reason),
  category,
  cliExit,
});

// Only what the comparison reads leaves the release job (`returns` is not read).
const FIELDS = ["identifier", "functionType", "visibility", "args", "method", "path"];
const publicFields = (/** @type {any} */ entry) =>
  Object.fromEntries(FIELDS.filter((key) => entry?.[key] !== undefined).map((key) => [key, entry[key]]));

/**
 * @param {Record<string, string|undefined>} env
 * @param {{ runCli?: typeof runConvex, fetchImpl?: typeof fetch, now?: () => Date }} [deps]
 */
export async function captureLiveEvidence(env, deps = {}) {
  const { runCli = runConvex, fetchImpl = fetch, now = () => new Date() } = deps;
  const cli = assertSelfHostedCliEnv(env);
  if (!cli.ok) return failed("target-refused", cli.reason);
  const url = parseSelfHostedUrl(env.CONVEX_SELF_HOSTED_URL);
  if (!url.ok) return failed("target-refused", url.reason);
  const key = requireBoundSelfHostedKey(env.CONVEX_SELF_HOSTED_ADMIN_KEY, env.CONVEX_PROD_DEPLOYMENT);
  if (!key.ok) return failed("target-refused", key.reason);
  const named = await fetchInstanceName(url.origin, key.instance, fetchImpl);
  if (!named.ok) return failed("backend-identity", named.reason);

  let output;
  try {
    output = runCli(["function-spec"], {}, { timeout: CLI_TIMEOUT_MS });
  } catch (error) {
    const { code, status } = /** @type {any} */ (error);
    if (code === "ETIMEDOUT") return failed("cli-timeout", "the Convex CLI did not answer in time");
    return failed("cli-failed", "the Convex CLI failed", Number.isInteger(status) ? status : null);
  }
  let spec;
  try {
    spec = JSON.parse(output);
  } catch {
    return failed("spec-unreadable", "the Convex CLI did not print JSON");
  }
  const identity = assertSelfHostedDeploymentIdentity(spec?.url, url.origin);
  if (!identity.ok) return failed("spec-refused", identity.reason);
  const published = { url: spec.url, functions: Array.isArray(spec.functions) ? spec.functions.map(publicFields) : [] };
  const evidence = {
    schema: 1,
    instance: key.instance,
    commit: env.RELEASE_SHA,
    runId: Number(env.GITHUB_RUN_ID),
    runAttempt: Number(env.GITHUB_RUN_ATTEMPT),
    capturedAt: now().toISOString(),
    entryCount: published.functions.length,
    specSha256: specDigest(published),
    spec: published,
  };
  const checked = checkEvidence(evidence, { instance: key.instance, commit: env.RELEASE_SHA });
  return checked.ok ? { ok: /** @type {const} */ (true), evidence } : failed("spec-refused", checked.reason);
}

/**
 * The capture command. A public log gets a fixed category and exit codes, never
 * CLI output or exception text.
 *
 * @param {string} file
 * @param {Record<string, string|undefined>} env
 * @param {Parameters<typeof captureLiveEvidence>[1] & { files?: Pick<typeof fs, "writeFileSync"> }} [deps]
 */
export async function runCapture(file, env, deps, log = console.log) {
  const files = deps?.files ?? fs;
  let category = "unexpected";
  let cliExit = null;
  try {
    const result = await captureLiveEvidence(env, deps);
    if (result.ok) {
      files.writeFileSync(file, JSON.stringify(result.evidence));
      log(`Read ${result.evidence.entryCount} function spec entries from instance ${result.evidence.instance}.`);
      return 0;
    }
    ({ category, cliExit } = result);
  } catch {
    // The category stays "unexpected".
  }
  const cliPart = cliExit === null ? "" : "CLI exit " + cliExit + ", ";
  log(`::error::Live spec capture failed: ${category} (${cliPart}step exit 1)`);
  return 1;
}

/** @param {(route: string) => Promise<any>} api @param {string|undefined} repository */
async function deployRuns(api, repository) {
  const listed = await api("actions/workflows/deploy-production.yml/runs?branch=main&per_page=50");
  // Only our own dispatch of `main`'s workflow file proves anything. A branch runs
  // its own copy, and a fork's pull request from ITS `main` is listed here too.
  return listed.workflow_runs.filter(
    (/** @type {any} */ run) =>
      run.head_branch === "main" &&
      run.event === "workflow_dispatch" &&
      Boolean(repository) &&
      run.head_repository?.full_name === repository
  );
}

const latestSuccess = (/** @type {any[]} */ runs) =>
  runs
    .filter((run) => run.conclusion === "success")
    .sort((a, b) => Date.parse(b.run_started_at) - Date.parse(a.run_started_at))[0];

/**
 * One read of the run list: the run still active, the latest success, the runs
 * since it that did not succeed, and a `key` that changes when any of those do.
 *
 * @param {(route: string) => Promise<any>} api @param {string|undefined} repository
 */
async function deployRecord(api, repository) {
  const runs = await deployRuns(api, repository);
  const active = runs.find((/** @type {any} */ run) => run.status !== "completed");
  const latest = latestSuccess(runs);
  const newer = runs.filter(
    (/** @type {any} */ run) => run.conclusion !== "success" && Date.parse(run.updated_at) >= Date.parse(latest?.run_started_at)
  );
  const key = JSON.stringify([latest, ...newer].map((run) => [run?.id, run?.run_attempt, run?.conclusion]));
  return { active, latest, newer, key };
}

/** Did this COMPLETED run, in any attempt, get as far as deploying the backend? */
async function reachedBackend(api, /** @type {number} */ id) {
  const { jobs } = await api(`actions/runs/${id}/jobs?filter=all&per_page=100`);
  return jobs.some((/** @type {any} */ job) =>
    (job.steps ?? []).some(
      (/** @type {any} */ step) => step.name.startsWith("Deploy Convex backend") && step.conclusion !== "skipped"
    )
  );
}

const activeRun = (/** @type {any} */ run) =>
  refuse(`deploy run ${run.id} is not completed (${run.status}); the live backend may be changing. Check again once it ends.`);
const CHANGED = "the production deploy record changed while it was being read";

/**
 * The latest successful production deploy on `main`, provided nothing newer
 * touched the backend and it still holds the artifact.
 *
 * @param {{ api: (route: string) => Promise<any>, repository: string|undefined }} deps
 */
export async function locateLiveEvidence({ api, repository }) {
  try {
    const chosen = latestSuccess(await deployRuns(api, repository));
    if (!chosen) return refuse("no successful production deploy run on main was found");

    // The name binds the artifact to the attempt: an earlier attempt's cannot stand in.
    const name = `${EVIDENCE_ARTIFACT}-${chosen.id}-${chosen.run_attempt}`;
    const { artifacts } = await api(`actions/runs/${chosen.id}/artifacts?name=${name}`);
    const artifact = artifacts.find((/** @type {any} */ a) => a.name === name);
    if (!artifact) {
      return refuse(
        `the latest successful deploy run ${chosen.id} attempt ${chosen.run_attempt} published no ${EVIDENCE_ARTIFACT} artifact ` +
          `(it predates SCRUM-1070, targeted Convex Cloud, or its read-back failed). The next self-hosted release publishes one.`
      );
    }
    if (artifact.expired) {
      return refuse(`the ${EVIDENCE_ARTIFACT} artifact of deploy run ${chosen.id} has expired (90 days at most). Release again to renew it.`);
    }

    // Has anything newer touched the backend? An active run's jobs can change under
    // the reader, so it refuses outright; only completed runs' jobs are read.
    const scanned = await deployRecord(api, repository);
    if (scanned.active) return activeRun(scanned.active);
    const { latest, newer } = scanned;
    if (latest?.id !== chosen.id || latest.run_attempt !== chosen.run_attempt) return refuse(CHANGED);
    for (const run of newer) {
      if (await reachedBackend(api, run.id)) {
        return refuse(
          `deploy run ${run.id} reached the backend deploy step after the last successful run ${latest.id} and did not succeed, ` +
            `so that run's spec may no longer describe the live backend. Complete a successful production release.`
        );
      }
    }
    // The LAST request: nothing started, re-ran or finished while the jobs were read.
    const last = await deployRecord(api, repository);
    if (last.active) return activeRun(last.active);
    if (last.key !== scanned.key) return refuse(CHANGED);

    return {
      ok: /** @type {const} */ (true),
      commit: String(latest.head_sha),
      runId: Number(latest.id),
      runAttempt: Number(latest.run_attempt),
      startedAt: String(latest.run_started_at),
      completedAt: String(latest.updated_at),
    };
  } catch (error) {
    return refuse(`the production deploy record could not be read: ${redact(String(/** @type {any} */ (error)?.message ?? error)).split("\n")[0]}`);
  }
}

/** @param {Record<string, string|undefined>} env @param {typeof fetch} fetchImpl */
const locate = (env, fetchImpl) =>
  locateLiveEvidence({
    repository: env.GITHUB_REPOSITORY,
    api: async (route) => {
      const response = await fetchImpl(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/${route}`, {
        headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`GitHub API answered HTTP ${response.status}`);
      return response.json();
    },
  });

/** What the monitor hands from `locate` to the reader and to `recheck`. */
const attemptOf = (/** @type {any} */ { runId, runAttempt, startedAt, completedAt }) =>
  JSON.stringify({ runId, runAttempt, startedAt, completedAt });

/**
 * Is the locator's answer after the comparison the one the comparison used?
 *
 * @param {Awaited<ReturnType<typeof locateLiveEvidence>>} current
 * @param {Record<string, string|undefined>} env
 */
export const unchanged = (current, env) =>
  current.ok && current.commit === env.DEPLOYED_SHA && attemptOf(current) === env.DEPLOY_ATTEMPT;

/**
 * The command line. Returns the exit code and never throws.
 *
 * @param {string[]} argv
 * @param {{ env?: Record<string, string|undefined>, fetchImpl?: typeof fetch, runCli?: typeof runConvex,
 *           now?: () => Date, files?: Pick<typeof fs, "writeFileSync"|"appendFileSync"|"mkdirSync">,
 *           log?: (line: string) => void }} [deps]
 */
export async function runCommand([command, file], deps = {}) {
  const { env = process.env, fetchImpl = fetch, runCli, now, files = fs, log = console.log } = deps;
  try {
    if (command === "capture" && file) return await runCapture(file, env, { runCli, fetchImpl, now, files }, log);
    if (command === "recheck") {
      const current = await locate(env, fetchImpl);
      if (unchanged(current, env)) return 0;
      log(
        `::error::The production deploy record changed during the comparison, so its verdict is withdrawn (UNAVAILABLE). ${current.ok ? "" : current.reason}`
      );
      return 3;
    }
    if (command === "locate" && file) {
      const result = await locate(env, fetchImpl);
      if (result.ok) {
        log(`Live spec evidence: deploy run ${result.runId} attempt ${result.runAttempt}, commit ${result.commit}.`);
        files.appendFileSync(
          String(env.GITHUB_OUTPUT),
          `run_id=${result.runId}\nrun_attempt=${result.runAttempt}\nsha=${result.commit}\nattempt=${attemptOf(result)}\n`
        );
      } else {
        log(`::error::Live spec UNAVAILABLE: ${result.reason}`);
        files.mkdirSync(path.dirname(file), { recursive: true });
        files.writeFileSync(file, JSON.stringify({ unavailable: result.reason }));
      }
      return 0;
    }
    log("usage: liveEvidence.mjs <capture <file>|locate <file>|recheck>");
    return 2;
  } catch (error) {
    log(redact(`::error::${String(/** @type {any} */ (error)?.message || error)}`));
    return 1;
  }
}

if (isRunDirectly(import.meta.url)) process.exitCode = await runCommand(process.argv.slice(2));
