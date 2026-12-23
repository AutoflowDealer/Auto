/**
 * docs/adr/2026-12-23-scrum1151-main-push-reuses-queue-tests.md, decision 2:
 * find the ONE merge-queue Tests run that ran and passed every unit test on the
 * commit now pushed to main. Anything unproven is a refusal, and the caller then
 * runs the full suite. Node built-ins only: unit-plan installs nothing.
 */

/** Slice jobs per run; pinned to the test.yml matrix by parallelCoverageWorkflow.test.ts. */
export const SLICE_COUNT = 24;

const WORKFLOW_PATH = ".github/workflows/test.yml";
const PAGE_SIZE = 100;
const MAX_JOB_PAGES = 5;

/** True when `run` is not a successful merge-queue run of test.yml on this commit of this repository. */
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

/** Every job of the run's latest attempts, or null when the list does not end inside the page bound. */
async function allJobs(repo, runId, gh) {
  const jobs = [];
  for (let page = 1; page <= MAX_JOB_PAGES; page += 1) {
    const listed = await gh([`repos/${repo}/actions/runs/${runId}/jobs?filter=latest&per_page=${PAGE_SIZE}&page=${page}`]);
    jobs.push(...listed.jobs);
    if (listed.jobs.length < PAGE_SIZE) return jobs.length >= listed.total_count ? jobs : null;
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

/** `{ runId }` of the run to re-use, or `{ refusal }`. API errors propagate to the caller. */
export async function findQueueTestsRun({ repo, sha, gh }) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? "") || !/^[\w.-]+\/[\w.-]+$/.test(repo ?? "")) return { refusal: "the pushed commit or repository is not readable" };
  const listed = await gh([`repos/${repo}/actions/workflows/test.yml/runs?head_sha=${sha}&event=merge_group&per_page=${PAGE_SIZE}`]);
  const runs = listed.workflow_runs ?? [];
  if (runs.length >= PAGE_SIZE) return { refusal: "the merge-queue run list is longer than one page" };
  const matching = runs.filter((run) => isQueueRun(run, repo, sha));
  if (matching.length !== 1) return { refusal: `${matching.length} successful merge-queue runs of this commit, not exactly one` };
  const runId = String(matching[0].id);
  const jobs = await allJobs(repo, runId, gh);
  if (!jobs) return { refusal: `the job list of run ${runId} could not be read to its end` };
  const refusal = jobsRefusal(jobs);
  if (refusal) return { refusal: `run ${runId}: ${refusal}` };
  const { artifacts = [] } = await gh([`repos/${repo}/actions/runs/${runId}/artifacts?name=coverage-report&per_page=${PAGE_SIZE}`]);
  const live = artifacts.filter((artifact) => artifact.name === "coverage-report" && !artifact.expired);
  if (artifacts.length >= PAGE_SIZE || live.length !== 1) return { refusal: `run ${runId}: it has no single unexpired coverage-report artifact` };
  return { runId };
}
