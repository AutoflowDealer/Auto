/**
 * docs/adr/2026-12-23-scrum1151-stop-slices-after-lint.md: a pull request's test
 * slice stops before the install once `lint` or `type-check` of its own run has
 * failed. Exit 1 only on that proof; every doubt exits 0 and the tests run.
 *
 *   node scripts/ci/stopAfterFailedCheck.mjs
 *
 * Runs before the install, so it loads Node built-ins only. The other modules are
 * imported inside `main`, where a load error also means "run the tests".
 * https://docs.github.com/en/rest/actions/workflow-jobs#list-jobs-for-a-workflow-run
 */
import { pathToFileURL } from "node:url";

/** The workflow step's name: shadowMissCheck.mjs recognises a stopped slice by it. */
export const STOP_STEP = "Stop if lint or type-check already failed";

const CHECKS = ["lint", "type-check"];
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * @param {unknown} jobs the run's jobs, one per job, or null when the list is not complete
 * @returns {{ stop: boolean, reason: string }}
 */
export function decideStop(jobs) {
  if (!Array.isArray(jobs)) return { stop: false, reason: "the job list could not be read to its end" };
  const failed = CHECKS.filter((name) => {
    const named = jobs.filter((job) => job?.name === name);
    return named.length === 1 && named[0].status === "completed" && named[0].conclusion === "failure";
  });
  if (failed.length === 0) return { stop: false, reason: "neither lint nor type-check is proven to have failed" };
  return { stop: true, reason: `${failed.join(" and ")} failed in this run, so this slice stops before its tests. Fix and push again.` };
}

/** @param {Record<string, string | undefined>} env */
async function readDecision(env) {
  const { allJobs, pathParts, runIdFrom } = await import("./queueTestsRun.mjs");
  const { ghJson } = await import("./selectUnitTests.mjs");
  const parts = pathParts(env.GITHUB_REPOSITORY, env.GITHUB_SHA);
  if (!parts) return { stop: false, reason: "the repository or commit is not readable" };
  const gh = (args) => ghJson(args, REQUEST_TIMEOUT_MS);
  return decideStop(await allJobs(parts.repoPath, runIdFrom(env.GITHUB_RUN_ID), "latest", gh));
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {Promise<number>} the exit code
 */
export async function main(env) {
  try {
    const decision = env.GITHUB_EVENT_NAME === "pull_request"
      ? await readDecision(env)
      : { stop: false, reason: `event '${env.GITHUB_EVENT_NAME ?? ""}' always runs every test` };
    console.log(decision.stop ? `::error::${decision.reason}` : `The tests run: ${decision.reason}.`);
    return decision.stop ? 1 : 0;
  } catch (error) {
    const message = String(error instanceof Error ? error.message : error).replace(/[\r\n]+/g, " ").slice(0, 300);
    console.log(`The tests run: the check could not be made (${message}).`);
    return 0;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.env);
}
