/**
 * docs/adr/2026-12-23-scrum1151-main-push-reuses-queue-tests.md, decisions 1 and
 * 2: a push to main reuses the merge queue's unit test result only when the API
 * shows one run that meets every condition. Each row below breaks exactly one.
 */
import { describe, expect, test } from "vitest";
import { findQueueTestsRun, SLICE_COUNT } from "./queueTestsRun.mjs";
import { decide } from "./selectUnitTests.mjs";

const REPO = "o/r";
const SHA = "a".repeat(40);

type Row = Record<string, unknown>;
const queueRun = (over: Row = {}): Row => ({
  id: 77,
  path: ".github/workflows/test.yml",
  event: "merge_group",
  repository: { full_name: REPO },
  head_repository: { full_name: REPO },
  head_sha: SHA,
  head_branch: `gh-readonly-queue/main/pr-1-${"b".repeat(40)}`,
  status: "completed",
  conclusion: "success",
  run_attempt: 1,
  ...over,
});

/** The minute each attempt's aggregator job runs in. */
const at = (attempt: number, second = 0) => `2026-12-23T1${attempt}:00:${String(second).padStart(2, "0")}Z`;
const job = (name: string, conclusion = "success", attempt = 1, ranIn = attempt): Row => ({
  name,
  conclusion,
  status: "completed",
  run_attempt: attempt,
  started_at: at(ranIn),
  completed_at: at(ranIn, 50),
});
const slice = (n: number, conclusion?: string) => job(`unit-and-integration slice ${n}/${SLICE_COUNT}`, conclusion);
/** 45 jobs, the aggregator and the last slices beyond the first page of 30 the API gives by default. */
const goodJobs = (): Row[] => [
  ...Array.from({ length: 20 }, (_, i) => job(`other-${i}`)),
  ...Array.from({ length: SLICE_COUNT }, (_, i) => slice(i + 1)),
  job("unit-and-integration"),
];
const artifact = (over: Row = {}): Row => ({ id: 555, name: "coverage-report", expired: false, size_in_bytes: 10, created_at: at(1, 30), ...over });

/** `jobs` is what `filter=latest` answers; `everyAttempt` what `filter=all` answers. */
type World = { runs?: Row[]; jobs?: Row[]; everyAttempt?: Row[]; artifacts?: Row[]; totals?: { runs?: number | null; jobs?: number | null; artifacts?: number | null } };

/** A fake GitHub that pages the job list like the real one does (`per_page`, `page`). */
function github({ runs = [queueRun()], jobs = goodJobs(), everyAttempt = jobs, artifacts = [artifact()], totals = {} }: World = {}) {
  const urls: string[] = [];
  const gh = ([url]: string[]) => {
    urls.push(url);
    const query = new URL(url, "https://api.github.com/").searchParams;
    if (url.includes("/jobs")) {
      const size = Number(query.get("per_page"));
      const start = (Number(query.get("page")) - 1) * size;
      const listed = query.get("filter") === "all" ? everyAttempt : jobs;
      return { total_count: totals.jobs === undefined ? listed.length : totals.jobs, jobs: listed.slice(start, start + size) };
    }
    if (url.includes("/artifacts")) return { total_count: totals.artifacts === undefined ? artifacts.length : totals.artifacts, artifacts };
    return { total_count: totals.runs === undefined ? runs.length : totals.runs, workflow_runs: runs };
  };
  return { gh, urls };
}

const find = (world?: World) => findQueueTestsRun({ repo: REPO, sha: SHA, gh: github(world).gh });

describe("findQueueTestsRun", () => {
  const FOUND = { runId: "77", artifactId: "555", attempt: "1" };

  test("returns the one queue run that meets every condition, with the report's id and attempt", async () => {
    expect(await find()).toEqual(FOUND);
  });

  test("asks for merge_group runs of test.yml on that commit, the latest jobs, every attempt's jobs and the coverage-report", async () => {
    const { gh, urls } = github();
    await findQueueTestsRun({ repo: REPO, sha: SHA, gh });
    expect(urls[0]).toContain(`repos/${REPO}/actions/workflows/test.yml/runs?head_sha=${SHA}&event=merge_group&per_page=100`);
    expect(urls.filter((u) => u.includes("/jobs")).map((u) => u.split("/runs/")[1])).toEqual(["77/jobs?filter=latest&per_page=100&page=1", "77/jobs?filter=all&per_page=100&page=1"]);
    expect(urls.at(-1)).toContain("/runs/77/artifacts?name=coverage-report&per_page=100");
  });

  test("reads every page of the job list", async () => {
    const jobs = [...Array.from({ length: 130 }, (_, i) => job(`filler-${i}`)), ...goodJobs()];
    expect(await find({ jobs })).toEqual(FOUND);
  });

  /** Attempt 1's aggregator failed after uploading; "Re-run failed jobs" passed it in attempt 2. */
  const rerunAfterFailure = (): World => {
    const jobs = [...goodJobs().filter((j) => j.name !== "unit-and-integration"), job("unit-and-integration", "success", 2)];
    return { runs: [queueRun({ run_attempt: 2 })], jobs, everyAttempt: [...jobs, job("unit-and-integration", "failure", 1)] };
  };

  test("refuses when the only live report is the failed attempt's", async () => {
    expect(await find({ ...rerunAfterFailure(), artifacts: [artifact({ created_at: at(1, 30) })] })).toEqual({ refusal: expect.stringContaining("coverage-report") });
  });

  test("picks the successful attempt's report when another of the same name is live", async () => {
    const artifacts = [artifact({ id: 444, created_at: at(1, 30) }), artifact({ id: 666, created_at: at(2, 30) })];
    expect(await find({ ...rerunAfterFailure(), artifacts })).toEqual({ runId: "77", artifactId: "666", attempt: "2" });
  });

  test("accepts a passed job that \"Re-run failed jobs\" copied into attempt 2, with the attempt it really ran in", async () => {
    const jobs = goodJobs().map((j) => ({ ...j, run_attempt: 2 }));
    const everyAttempt = [...jobs, ...goodJobs()];
    expect(await find({ runs: [queueRun({ run_attempt: 2 })], jobs, everyAttempt })).toEqual(FOUND);
  });

  const without = (name: string) => goodJobs().filter((j) => j.name !== name);
  const swap = (name: string, ...by: Row[]) => [...without(name), ...by];

  test.each<[string, World]>([
    ["no run at all", { runs: [] }],
    ["another workflow file", { runs: [queueRun({ path: ".github/workflows/other.yml" })] }],
    ["a push run, not a merge group", { runs: [queueRun({ event: "push" })] }],
    ["another repository", { runs: [queueRun({ repository: { full_name: "x/r" } })] }],
    ["a fork as head repository", { runs: [queueRun({ head_repository: { full_name: "x/r" } })] }],
    ["no head repository", { runs: [queueRun({ head_repository: null })] }],
    ["another head SHA", { runs: [queueRun({ head_sha: "c".repeat(40) })] }],
    ["a branch outside the queue of main", { runs: [queueRun({ head_branch: "gh-readonly-queue/release/pr-1" })] }],
    ["a run still in progress", { runs: [queueRun({ status: "in_progress", conclusion: null })] }],
    ["a failed run", { runs: [queueRun({ conclusion: "failure" })] }],
    ["a cancelled run", { runs: [queueRun({ conclusion: "cancelled" })] }],
    ["two matching runs", { runs: [queueRun(), queueRun({ id: 78 })] }],
    ["a run list that fills its page", { runs: [queueRun(), ...Array.from({ length: 99 }, () => queueRun({ event: "push" }))] }],
    ["no unit-and-integration job", { jobs: without("unit-and-integration") }],
    ["two unit-and-integration jobs", { jobs: [...goodJobs(), job("unit-and-integration")] }],
    ["a failed unit-and-integration job", { jobs: swap("unit-and-integration", job("unit-and-integration", "failure")) }],
    ["a missing slice", { jobs: without(slice(24).name as string) }],
    ["a skipped slice", { jobs: swap(slice(7).name as string, slice(7, "skipped")) }],
    ["a failed slice", { jobs: swap(slice(24).name as string, slice(24, "failure")) }],
    ["one slice twice and another missing", { jobs: swap(slice(3).name as string, slice(4)) }],
    ["a twenty-fifth slice job", { jobs: [...goodJobs(), job("unit-and-integration slice 25/25")] }],
    ["a job list still full at the page bound", { jobs: [...goodJobs(), ...Array.from({ length: 600 }, (_, i) => job(`filler-${i}`))] }],
    ["no coverage-report artifact", { artifacts: [] }],
    ["an expired artifact", { artifacts: [artifact({ expired: true })] }],
    ["an artifact with another name", { artifacts: [artifact({ name: "coverage-maps-1" })] }],
    ["two unexpired artifacts from the same job", { artifacts: [artifact(), artifact({ id: 556 })] }],
    ["an artifact that does not say it is unexpired", { artifacts: [artifact({ expired: undefined })] }],
    ["an artifact created outside the job's window", { artifacts: [artifact({ created_at: at(1, 51) })] }],
    ["an artifact without an id", { artifacts: [artifact({ id: undefined })] }],
    ["an aggregator job without a window", { jobs: swap("unit-and-integration", { ...job("unit-and-integration"), started_at: null }) }],
    ["a run without an attempt number", { runs: [queueRun({ run_attempt: undefined })] }],
    ["a short run page with a larger total", { totals: { runs: 2 } }],
    ["a short job page with a larger total", { totals: { jobs: 46 } }],
    ["a short artifact page with a larger total", { totals: { artifacts: 2 } }],
    ["a run list whose total is null", { totals: { runs: null } }],
    ["a job list whose total is null", { totals: { jobs: null } }],
    ["an artifact list whose total is null", { totals: { artifacts: null } }],
    ["an artifact list that fills its page", { artifacts: [artifact(), ...Array.from({ length: 99 }, () => artifact({ expired: true }))] }],
  ])("refuses %s", async (_label, world) => {
    expect(await find(world)).toEqual({ refusal: expect.any(String) });
  });

  test("refuses a malformed sha or repository without calling the API", async () => {
    const gh = () => {
      throw new Error("must not be called");
    };
    expect(await findQueueTestsRun({ repo: REPO, sha: "main", gh })).toHaveProperty("refusal");
    expect(await findQueueTestsRun({ repo: "no slash", sha: SHA, gh })).toHaveProperty("refusal");
  });
});

describe("decide on a push", () => {
  const push = (over: { ref?: string; runAttempt?: string; event?: string; gh?: (args: string[]) => object } = {}) =>
    decide({ root: process.cwd(), event: "push", repo: REPO, sha: SHA, ref: "refs/heads/main", runAttempt: "1", gh: github().gh, ...over });

  test("a first-attempt push to main with a proven queue run is queue-reuse and names that run", async () => {
    expect(await push()).toMatchObject({ mode: "queue-reuse", baseRunId: "77", baseArtifactId: "555", baseAttempt: "1", baseSha: SHA });
  });

  test.each([
    ["a re-run (attempt 2)", { runAttempt: "2" }],
    ["a missing attempt number", { runAttempt: undefined }],
    ["another branch", { ref: "refs/heads/feature" }],
    ["a missing ref", { ref: undefined }],
    ["a merge group", { event: "merge_group" }],
    ["a schedule", { event: "schedule" }],
  ])("%s is the full suite", async (_label, over) => {
    expect((await push(over)).mode).toBe("full");
  });

  test.each([
    ["an HTTP error", new Error("GitHub GET repos/o/r answered 503")],
    ["a timeout", new DOMException("The operation was aborted due to timeout", "TimeoutError")],
    ["no token", new Error("GH_TOKEN is not set")],
  ])("%s is the full suite, with the cause in the reason", async (_label, error) => {
    const decision = await push({
      gh: () => {
        throw error;
      },
    });
    expect(decision.mode).toBe("full");
    expect(decision.reason).toContain(error.message);
  });

  test("a refusal is the full suite and says why", async () => {
    const decision = await push({ gh: github({ artifacts: [] }).gh });
    expect(decision).toMatchObject({ mode: "full", reason: expect.stringContaining("coverage-report") });
    expect(decision.baseRunId).toBeUndefined();
  });

  test.each(["77/../../../../user", "77?x=1", 1.5, 0, null])("a run id of %s in an answer is the full suite, and never enters a request", async (id) => {
    const { gh, urls } = github({ runs: [queueRun({ id })] });
    expect(await push({ gh })).toMatchObject({ mode: "full", reason: expect.stringContaining("positive integer") });
    expect(urls).toHaveLength(1);
  });
});
