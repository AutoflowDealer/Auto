/**
 * docs/adr/2026-12-23-scrum1151-main-push-reuses-queue-tests.md, decision 2:
 * find the ONE merge-queue Tests run that ran and passed every unit test on the
 * commit now pushed to main. Anything unproven is a refusal, and the caller then
 * runs the full suite.
 *
 * The report is chosen with Sonar Main's own rule: the one artifact created
 * while the successful coverage job ran. unit-plan installs nothing, so this
 * import and everything it loads must stay Node built-ins only.
 */
import { selectCoverageArtifact, selectCoverageProducerJob } from "../validateSonarMainCoverage.mjs";

/** Slice jobs per run; pinned to the test.yml matrix by parallelCoverageWorkflow.test.ts. */
export const SLICE_COUNT = 24;

const WORKFLOW_PATH = ".github/workflows/test.yml";
const PAGE_SIZE = 100;
const MAX_JOB_PAGES = 5;

/** A run id from an answer, checked and converted before it may enter a request path. */
export function runIdFrom(answered) {
  const id = Number(answered);
  if (!Number.isSafeInteger(id) || id < 1) throw new Error("the run id is not a positive integer");
  return id;
}

/** The checked `owner/name` and commit as path parts, or null. */
export function pathParts(repo, sha) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? "") || !/^[\w.-]+\/[\w.-]+$/.test(repo ?? "")) return null;
  const segments = repo.split("/");
  if (segments.includes(".") || segments.includes("..")) return null;
  return { repoPath: segments.map((segment) => encodeURIComponent(segment)).join("/"), commit: encodeURIComponent(sha) };
}

/** True when `run` is a successful merge-queue run of test.yml on this commit of this repository. */
function isQueueRun(run, repo, sha) {
  const own = (candidate) => candidate?.full_name?.toLowerCase() === repo.toLowerCase();
  return (
    run?.path === WORKFLOW_PATH &&
    run.event === "merge_group" &&
    own(run.repository) &&
    own(run.head_repository) &&
    run.head_sha === sha &&
    String(run.head_branch).startsWith("gh-readonly-queue/main/") &&
    run.status === "completed" &&
    run.conclusion === "success"
  );
}

/** True when a list the API returned holds everything it says there is. Without a numeric total it is not complete. */
const complete = (rows, total) => Number.isSafeInteger(total) && rows.length >= total;

/**
 * The run's jobs (`latest`: one per job; `all`: every attempt), or null when the
 * list does not end inside the page bound.
 */
export async function allJobs(repoPath, runId, filter, gh) {
  const jobs = [];
  for (let page = 1; page <= MAX_JOB_PAGES; page += 1) {
    const listed = await gh([`repos/${repoPath}/actions/runs/${encodeURIComponent(runId)}/jobs?filter=${filter}&per_page=${PAGE_SIZE}&page=${page}`]);
    jobs.push(...listed.jobs);
    if (listed.jobs.length < PAGE_SIZE) return complete(jobs, listed.total_count) ? jobs : null;
  }
  return null;
}

/** Why the job list does not prove the whole suite, or null. */
function jobsRefusal(jobs) {
  const aggregators = jobs.filter((job) => job.name === "unit-and-integration");
  if (aggregators.length !== 1 || aggregators[0].conclusion !== "success") return "it has no single successful unit-and-integration job";
  const slices = jobs.filter((job) => String(job.name).startsWith("unit-and-integration slice "));
  const passed = new Set(slices.filter((job) => job.conclusion === "success").map((job) => job.name));
  const all = Array.from({ length: SLICE_COUNT }, (_, i) => `unit-and-integration slice ${i + 1}/${SLICE_COUNT}`);
  if (slices.length !== SLICE_COUNT || !all.every((name) => passed.has(name))) return `its ${SLICE_COUNT} slice jobs did not all succeed`;
  return null;
}

/**
 * The id of the run's one report from the successful coverage job, and the
 * attempt that job really ran in. Throws when either cannot be shown.
 */
function selectReport(everyAttempt, artifacts, run) {
  const runAttempt = run.run_attempt;
  if (!Number.isInteger(runAttempt) || runAttempt < 1) throw new Error("the run has no attempt number");
  const { producerAttempt, window } = selectCoverageProducerJob(everyAttempt, run.id, runAttempt);
  const live = artifacts.filter((artifact) => artifact.expired === false);
  const { artifactId } = selectCoverageArtifact(live, run.id, window);
  return { artifactId: String(artifactId), attempt: String(producerAttempt) };
}

/** `{ runId, artifactId, attempt }` of the report to re-use, or `{ refusal }`. API errors propagate to the caller. */
export async function findQueueTestsRun({ repo, sha, gh }) {
  const parts = pathParts(repo, sha);
  if (!parts) return { refusal: "the pushed commit or repository is not readable" };
  const { repoPath, commit } = parts;
  const listed = await gh([`repos/${repoPath}/actions/workflows/test.yml/runs?head_sha=${commit}&event=merge_group&per_page=${PAGE_SIZE}`]);
  const runs = listed.workflow_runs ?? [];
  if (runs.length >= PAGE_SIZE || !complete(runs, listed.total_count)) return { refusal: "the merge-queue run list is longer than one page" };
  const matching = runs.filter((run) => isQueueRun(run, repo, sha));
  if (matching.length !== 1) return { refusal: `${matching.length} successful merge-queue runs of this commit, not exactly one` };
  const runId = runIdFrom(matching[0].id);
  const unread = { refusal: `the job list of run ${runId} could not be read to its end` };
  const jobs = await allJobs(repoPath, runId, "latest", gh);
  if (!jobs) return unread;
  const refusal = jobsRefusal(jobs);
  if (refusal) return { refusal: `run ${runId}: ${refusal}` };
  const everyAttempt = await allJobs(repoPath, runId, "all", gh);
  if (!everyAttempt) return unread;
  const found = await gh([`repos/${repoPath}/actions/runs/${encodeURIComponent(runId)}/artifacts?name=coverage-report&per_page=${PAGE_SIZE}`]);
  const artifacts = found.artifacts ?? [];
  if (artifacts.length >= PAGE_SIZE || !complete(artifacts, found.total_count)) return { refusal: `run ${runId}: its coverage-report artifact list is longer than one page` };
  try {
    return { runId: String(runId), ...selectReport(everyAttempt, artifacts, matching[0]) };
  } catch (error) {
    return { refusal: `run ${runId}: ${error instanceof Error ? error.message : String(error)}` };
  }
}
