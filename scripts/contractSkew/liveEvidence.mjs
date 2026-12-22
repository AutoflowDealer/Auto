/**
 * SCRUM-1070: the live spec of the SELF-HOSTED production backend, carried from
 * the release to the monitor as a workflow artifact. No GitHub-hosted job
 * outside the release holds a Convex credential.
 *
 *   capture <file>  in `deploy-production.yml`, after the rollout: ask the live
 *                   backend (never the source) what it serves.
 *   locate <file>   in `contract-skew.yml`: name the latest successful
 *                   production deploy whose artifact may be trusted (outputs
 *                   `run_id`, `sha`) for `download-artifact` to fetch. When
 *                   there is none, <file> is `{ "unavailable": reason }`.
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
import { checkEvidence, redact, runConvex } from "./fetchSpec.mjs";
import { isRunDirectly } from "./runDirectly.mjs";

export { checkEvidence };

export const EVIDENCE_ARTIFACT = "production-function-spec";
export const EVIDENCE_FILE = "live-function-spec.json";

/** @param {string} reason */
const refuse = (reason) => /** @type {{ok: false, reason: string}} */ ({ ok: false, reason });

// Only argument-contract metadata leaves the release job; anything else the CLI
// might one day add is dropped rather than published.
const FIELDS = ["identifier", "functionType", "visibility", "args", "returns", "method", "path"];
const publicFields = (/** @type {any} */ entry) =>
  Object.fromEntries(FIELDS.filter((key) => entry?.[key] !== undefined).map((key) => [key, entry[key]]));

/**
 * @param {Record<string, string|undefined>} env
 * @param {{ readSpec?: () => any, fetchImpl?: typeof fetch, now?: () => Date }} [deps]
 */
export async function captureLiveEvidence(env, deps = {}) {
  const {
    readSpec = () => JSON.parse(runConvex(["function-spec"], {})),
    fetchImpl = fetch,
    now = () => new Date(),
  } = deps;
  const cli = assertSelfHostedCliEnv(env);
  if (!cli.ok) return cli;
  const url = parseSelfHostedUrl(env.CONVEX_SELF_HOSTED_URL);
  if (!url.ok) return url;
  const key = requireBoundSelfHostedKey(env.CONVEX_SELF_HOSTED_ADMIN_KEY, env.CONVEX_PROD_DEPLOYMENT);
  if (!key.ok) return key;
  const named = await fetchInstanceName(url.origin, key.instance, fetchImpl);
  if (!named.ok) return named;

  const spec = readSpec();
  const identity = assertSelfHostedDeploymentIdentity(spec?.url, url.origin);
  if (!identity.ok) return identity;
  const evidence = {
    schema: 1,
    instance: key.instance,
    commit: env.RELEASE_SHA,
    runId: Number(env.GITHUB_RUN_ID),
    capturedAt: now().toISOString(),
    spec: { url: spec.url, functions: Array.isArray(spec.functions) ? spec.functions.map(publicFields) : [] },
  };
  const checked = checkEvidence(evidence, { instance: key.instance, commit: env.RELEASE_SHA });
  return checked.ok ? { ok: /** @type {const} */ (true), evidence } : checked;
}

/**
 * The latest successful production deploy on `main`, provided nothing newer
 * touched the backend and it still holds the artifact.
 *
 * @param {{ api: (route: string) => Promise<any> }} deps
 */
export async function locateLiveEvidence({ api }) {
  try {
    const listed = await api("actions/workflows/deploy-production.yml/runs?branch=main&per_page=50");
    // A dispatch from a branch runs that branch's workflow file, so its artifact proves nothing.
    const runs = listed.workflow_runs.filter((/** @type {any} */ run) => run.head_branch === "main");
    const latest = runs
      .filter((/** @type {any} */ run) => run.conclusion === "success")
      .sort((/** @type {any} */ a, /** @type {any} */ b) => Date.parse(b.run_started_at) - Date.parse(a.run_started_at))[0];
    if (!latest) return refuse("no successful production deploy run on main was found");

    // A failed, cancelled or running deploy may already have pushed a backend.
    for (const run of runs) {
      if (run.conclusion === "success" || Date.parse(run.updated_at) < Date.parse(latest.run_started_at)) continue;
      const { jobs } = await api(`actions/runs/${run.id}/jobs?filter=all&per_page=100`);
      const touched = jobs.some((/** @type {any} */ job) =>
        (job.steps ?? []).some(
          (/** @type {any} */ step) =>
            step.name.startsWith("Deploy Convex backend") &&
            (step.status === "in_progress" || (step.status === "completed" && step.conclusion !== "skipped"))
        )
      );
      if (touched) {
        return refuse(
          `deploy run ${run.id} reached the backend deploy step after the last successful run ${latest.id} and did not succeed (or is still running), ` +
            `so that run's spec may no longer describe the live backend. Complete a successful production release.`
        );
      }
    }

    const { artifacts } = await api(`actions/runs/${latest.id}/artifacts?name=${EVIDENCE_ARTIFACT}`);
    const artifact = artifacts.find((/** @type {any} */ a) => a.name === EVIDENCE_ARTIFACT);
    if (!artifact) {
      return refuse(
        `the latest successful deploy run ${latest.id} published no ${EVIDENCE_ARTIFACT} artifact ` +
          `(it predates SCRUM-1070, targeted Convex Cloud, or its read-back failed). The next self-hosted release publishes one.`
      );
    }
    if (artifact.expired) {
      return refuse(`the ${EVIDENCE_ARTIFACT} artifact of deploy run ${latest.id} has expired (90 days at most). Release again to renew it.`);
    }
    return { ok: /** @type {const} */ (true), commit: String(latest.head_sha), runId: Number(latest.id) };
  } catch (error) {
    return refuse(`the production deploy record could not be read: ${redact(String(/** @type {any} */ (error)?.message ?? error)).split("\n")[0]}`);
  }
}

/** @param {string[]} argv */
async function main([command, file]) {
  if (command === "capture" && file) {
    const result = await captureLiveEvidence(process.env);
    if (!result.ok) throw new Error(result.reason);
    fs.writeFileSync(file, JSON.stringify(result.evidence));
    console.log(`Read ${result.evidence.spec.functions.length} function spec entries from instance ${result.evidence.instance}.`);
    return 0;
  }
  if (command === "locate" && file) {
    const result = await locateLiveEvidence({
      api: async (route) => {
        const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/${route}`, {
          headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: "application/vnd.github+json" },
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) throw new Error(`GitHub API answered HTTP ${response.status}`);
        return response.json();
      },
    });
    if (result.ok) {
      console.log(`Live spec evidence: deploy run ${result.runId}, commit ${result.commit}.`);
      fs.appendFileSync(String(process.env.GITHUB_OUTPUT), `run_id=${result.runId}\nsha=${result.commit}\n`);
    } else {
      console.log(`::error::Live spec UNAVAILABLE: ${result.reason}`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ unavailable: result.reason }));
    }
    return 0;
  }
  console.error("usage: liveEvidence.mjs <capture|locate> <file>");
  return 2;
}

if (isRunDirectly(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(redact(`::error::${String(error?.stderr || error?.message || error)}`));
      process.exitCode = 1;
    }
  );
}
