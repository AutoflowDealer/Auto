/**
 * SCRUM-1149 phase 2(d): with AUTOFLOW_UNIT_SELECTION set, the run and merge phases plan their work units from the
 * selected files only. The runner is imported in-process with its child processes replaced; each mocked process
 * leaves a real-format blob (scripts/ci/coverageRunnerHarness.ts).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileCoverage } from "./ci/coverageBlobFixture";
import * as harness from "./ci/coverageRunnerHarness";
import * as slicePlan from "./coverageSlicePlan.mjs";
import { compareKeys } from "./coverageSlicePlan.mjs";

const childBoundary = vi.hoisted(() => ({
  calls: [] as string[][],
  // Writes what one process leaves behind; set per test.
  leave: (() => {}) as (args: string[]) => void,
}));

vi.mock("node:child_process", async (importOriginal) =>
  (await import("./ci/coverageRunnerHarness")).interceptedChildProcess(await importOriginal(), childBoundary),
);

const { AUTHORITY, CENSUS, inRoot } = harness;
const DIRECTORIES = harness.runnerDirectories("selection");
let stdout = "";
let stderr = "";

const run = (mode: string, env: Record<string, string>) => harness.runCoverageRunner(DIRECTORIES, mode, env);
const runAllSlices = (env: Record<string, string>) => harness.runAllSlices(DIRECTORIES, env);
const testFilesRun = () =>
  childBoundary.calls
    .filter((args) => args[0] === "run")
    .flatMap((args) => args.slice(1, args.indexOf("--reporter=blob")))
    .sort(compareKeys);

/** Every process measures one file of both reports; `hits` 0 puts it under every repository threshold. */
const writer = (hits: number) => harness.blobWriter(() => [fileCoverage(inRoot("convex/orgSettings.ts"), [hits])]);

beforeEach(() => {
  childBoundary.calls.length = 0;
  childBoundary.leave = writer(1);
  stdout = "";
  stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => ((stdout += String(chunk)), true)) as never);
  vi.spyOn(process.stderr, "write").mockImplementation(((chunk: unknown) => ((stderr += String(chunk)), true)) as never);
  vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
    throw new Error(`process.exit ${code}`);
  }) as never);
});

afterEach(() => harness.restoreRunnerProcess(DIRECTORIES));

/** A small census, and a plan file when `selected` is given: the environment of one runner invocation. */
function environment(selected?: string[], planned: Record<string, unknown> = { sliceCount: 2 }): Record<string, string> {
  const directory = harness.discoveryRoot();
  const env: Record<string, string> = {
    AUTOFLOW_COVERAGE_DISCOVERY_ROOT: directory,
    VITEST_COVERAGE_BATCH_SIZE: "1",
    VITEST_SONAR_BATCH_SIZE: "1",
  };
  if (selected) {
    const plan = path.join(directory, "plan.json");
    writeFileSync(plan, JSON.stringify({ mode: "affected", selected, ...planned }));
    env.AUTOFLOW_UNIT_SELECTION = plan;
  }
  return env;
}

const runSlice = (env: Record<string, string>, spec: string) =>
  run("once", { ...env, AUTOFLOW_COVERAGE_PHASE: "run", AUTOFLOW_COVERAGE_SLICE: spec });

const merge = (mode: string, env: Record<string, string>, slices = 2) =>
  run(mode, {
    ...env,
    AUTOFLOW_COVERAGE_PHASE: "merge",
    AUTOFLOW_COVERAGE_SLICE_COUNT: String(slices),
    AUTOFLOW_COVERAGE_MERGE_REPORTERS: "json-summary",
  });

const summaryWritten = () => Object.keys(JSON.parse(readFileSync(inRoot(`${DIRECTORIES.coverage}/coverage-summary.json`), "utf8")));
const NOT_ENFORCED = /repository coverage thresholds are not enforced/;

describe("run and merge with an affected selection", () => {
  test("over all slices the selected files and the authority suite run exactly once, and nothing else runs", async () => {
    await runAllSlices(environment(["lib/b.test.ts", "convex/e.test.ts", AUTHORITY]));
    expect(testFilesRun()).toEqual(["convex/e.test.ts", AUTHORITY, "lib/b.test.ts"]);
  });

  test("the authority suite runs although the plan does not name it", async () => {
    await runAllSlices(environment(["lib/a.test.ts"]));
    expect(testFilesRun()).toEqual([AUTHORITY, "lib/a.test.ts"]);
  });

  test("merge succeeds on the complete set, for both reports", async () => {
    const env = environment(["lib/a.test.ts", "convex/d.test.ts"]);
    await runAllSlices(env);
    for (const mode of ["unit", "sonar"]) {
      await merge(mode, env);
      expect(summaryWritten()).toContain(inRoot("convex/orgSettings.ts"));
    }
    expect(stdout).toContain("unit merge: 2 slices, 3 work units");
    expect(stdout).toContain("sonar merge: 2 slices, 2 work units");
  });

  test("a selection with no Sonar file still gives the Sonar report its authority unit", async () => {
    const env = environment(["lib/a.test.ts", "lib/b.test.ts"]);
    await runAllSlices(env);
    await merge("sonar", env);
    expect(stdout).toContain("sonar merge: 2 slices, 1 work units");
  });

  test("a slice with no unit leaves empty maps and the merge accepts them", async () => {
    const env = environment([AUTHORITY]);
    await runAllSlices(env);
    expect(testFilesRun()).toEqual([AUTHORITY]);
    expect(stdout).toContain("Coverage slice 2/2 (once): 0 of 1 work units");
    for (const mode of ["unit", "sonar"]) await merge(mode, env);
    expect(stdout).toContain("sonar merge: 2 slices, 1 work units");
  });

  test("merge refuses a missing slice", async () => {
    const env = environment(["lib/a.test.ts", "convex/d.test.ts"]);
    await runAllSlices(env);
    rmSync(inRoot(`${DIRECTORIES.maps}/coverage-maps-2`), { recursive: true });
    await expect(merge("unit", env)).rejects.toThrow(/incomplete or polluted/);
  });

  test("merge refuses slices that ran another selection with the same slice and batch counts", async () => {
    await runAllSlices(environment(["lib/a.test.ts"]));
    for (const mode of ["unit", "sonar"]) {
      await expect(merge(mode, environment(["lib/b.test.ts"]))).rejects.toThrow("was not written by this run");
    }
  });

  test.each([
    ["run", "once", { AUTOFLOW_COVERAGE_SLICE: "1/3" }],
    ["merge", "unit", { AUTOFLOW_COVERAGE_SLICE_COUNT: "3" }],
    ["merge", "sonar", { AUTOFLOW_COVERAGE_SLICE_COUNT: "3" }],
  ])("phase %s (%s) refuses a slice count that is not the plan's", async (phase, mode, count) => {
    const env = { ...environment(["lib/a.test.ts"]), AUTOFLOW_COVERAGE_PHASE: phase, ...count };
    await expect(run(mode, env)).rejects.toThrow("declares 3 slices but the unit selection plans 2");
    expect(childBoundary.calls).toEqual([]);
  });

  test.each([
    ["no slice count", {}],
    ["its slice count in text", { sliceCount: "2" }],
  ])("a plan with %s is refused before any subprocess", async (_name, planned) => {
    await expect(runSlice(environment(["lib/a.test.ts"], planned), "1/2")).rejects.toThrow("declares 2 slices but the unit selection plans");
    expect(childBoundary.calls).toEqual([]);
  });

  test("an unknown path is refused before any subprocess", async () => {
    await expect(runSlice(environment(["lib/zz.test.ts"]), "1/2")).rejects.toThrow("not test files of this tree: lib/zz.test.ts");
    expect(childBoundary.calls).toEqual([]);
  });

  test.each(["unit", "sonar"])("phase all (%s) refuses a selection", async (mode) => {
    await expect(run(mode, environment(["lib/a.test.ts"]))).rejects.toThrow(/AUTOFLOW_UNIT_SELECTION.*only with AUTOFLOW_COVERAGE_PHASE=run or merge/);
    expect(childBoundary.calls).toEqual([]);
  });

  test.each([
    ["run", "once", { AUTOFLOW_COVERAGE_SLICE: "1/2" }],
    ["merge", "unit", { AUTOFLOW_COVERAGE_SLICE_COUNT: "2" }],
    ["merge", "sonar", { AUTOFLOW_COVERAGE_SLICE_COUNT: "2" }],
  ])("phase %s (%s) refuses a selection for every event but pull_request", async (phase, mode, slices) => {
    const env = { ...environment(["lib/a.test.ts"]), AUTOFLOW_COVERAGE_PHASE: phase, ...slices };
    for (const event of ["merge_group", "push", "schedule", "workflow_dispatch"]) {
      await expect(run(mode, { ...env, GITHUB_EVENT_NAME: event })).rejects.toThrow(`only for a pull_request run, not ${event}`);
    }
    expect(childBoundary.calls).toEqual([]);
  });

  test.each([
    ["GITHUB_ACTIONS", { GITHUB_ACTIONS: "true", GITHUB_RUN_ID: "" }],
    ["GITHUB_RUN_ID", { GITHUB_ACTIONS: "", GITHUB_RUN_ID: "5" }],
  ])("a GitHub Actions run (%s) without an event name refuses a selection", async (_name, actions) => {
    const env = { ...environment(["lib/a.test.ts"]), ...actions, GITHUB_EVENT_NAME: "" };
    await expect(runSlice(env, "1/2")).rejects.toThrow("only for a pull_request run, not an unnamed event");
    expect(childBoundary.calls).toEqual([]);
  });

  test("a local run, with no GitHub variable, accepts a selection", async () => {
    const local = { GITHUB_ACTIONS: "", GITHUB_EVENT_NAME: "", GITHUB_RUN_ID: "", GITHUB_RUN_ATTEMPT: "", GITHUB_SHA: "" };
    await runAllSlices({ ...environment(["lib/a.test.ts"]), ...local });
    expect(testFilesRun()).toEqual([AUTHORITY, "lib/a.test.ts"]);
  });

  test("a pull_request run accepts a selection", async () => {
    await runAllSlices({ ...environment(["lib/a.test.ts"]), GITHUB_EVENT_NAME: "pull_request" });
    expect(testFilesRun()).toEqual([AUTHORITY, "lib/a.test.ts"]);
  });

  test("an empty variable is the unset variable: every census file runs", async () => {
    await runAllSlices({ ...environment(), AUTOFLOW_UNIT_SELECTION: "" });
    expect(testFilesRun()).toEqual([...CENSUS, AUTHORITY].sort(compareKeys));
  });
});

describe("repository thresholds", () => {
  test("the unit merge of a selection does not enforce them and says so", async () => {
    childBoundary.leave = writer(0);
    const env = environment(["lib/a.test.ts"]);
    await runAllSlices(env);
    await merge("unit", env);
    expect(stdout).toMatch(NOT_ENFORCED);
    expect(stderr).toBe("");
  });

  test("the unit merge of the full census still enforces them", async () => {
    childBoundary.leave = writer(0);
    const env = environment();
    await runAllSlices(env);
    await expect(merge("unit", env)).rejects.toThrow("process.exit 1");
    expect(stderr).toContain("does not meet global threshold");
    expect(stdout).not.toMatch(NOT_ENFORCED);
  });
});

describe("the planner's slice count", () => {
  const WORKLOAD = { defaultFileSeconds: 1, isolateAtSeconds: 500, processSeconds: { unit: 5, sonar: 5 }, files: {} };
  const count = (selected: string[], workload: typeof WORKLOAD = WORKLOAD) =>
    slicePlan.affectedSliceCount({ selected, workload, authorityTest: AUTHORITY, authorityBlob: "unified-deal-authority.json" });
  const many = (size: number) => Array.from({ length: size }, (_, index) => `lib/f${index}.test.ts`);

  test("is the model seconds over 1.7 * 185, from 2 to 24", () => {
    expect(count(["lib/a.test.ts"])).toBe(2);
    // 800 files, 8 per unit: 100 units of 5 + 8 * 1 seconds, plus the authority unit's 6.
    expect(count(many(800))).toBe(Math.ceil((100 * 13 + 6) / (1.7 * 185)));
    expect(count(many(20_000))).toBe(24);
  });

  test("is never more than the number of work units, and null when there is only one", () => {
    const slow = { ...WORKLOAD, defaultFileSeconds: 1000 };
    expect(count(["lib/a.test.ts", "lib/b.test.ts"], slow)).toBe(3);
    expect(count([AUTHORITY])).toBeNull();
    expect(count([])).toBeNull();
  });

  test("the planner names the authority suite the runner runs", () => {
    expect(readFileSync(path.join(__dirname, "ci", "affectedPlan.mjs"), "utf8")).toContain(`"${AUTHORITY}"`);
  });

  // The count is only right while CI's runner batches with the defaults the planner assumes.
  test("the Tests workflow overrides no batch size", () => {
    expect(readFileSync(path.join(__dirname, "..", ".github", "workflows", "test.yml"), "utf8")).not.toMatch(/VITEST_(COVERAGE|SONAR)_BATCH_SIZE|AUTOFLOW_COVERAGE_WORKLOAD/);
  });

  test.each<[string, string[], number, number]>([
    ["a small selection", ["lib/a.test.ts"], 1, 2],
    ["a large selection", CENSUS, 1000, CENSUS.length + 1],
  ])("the runner accepts the count of %s on every slice and in the merge", async (_name, selected, seconds, expected) => {
    const directory = harness.discoveryRoot();
    const workload = { ...WORKLOAD, defaultFileSeconds: seconds, isolateAtSeconds: 1 };
    const workloadFile = path.join(directory, "workload.json");
    writeFileSync(workloadFile, JSON.stringify(workload));
    const sliceCount = count(selected, workload);
    expect(sliceCount).toBe(expected);
    const plan = path.join(directory, "plan.json");
    writeFileSync(plan, JSON.stringify({ mode: "affected", selected, sliceCount }));
    const env = { AUTOFLOW_COVERAGE_DISCOVERY_ROOT: directory, AUTOFLOW_COVERAGE_WORKLOAD: workloadFile, AUTOFLOW_UNIT_SELECTION: plan };
    await harness.runAllSlices(DIRECTORIES, env, expected);
    await merge("sonar", env, expected);
    expect(testFilesRun()).toEqual([...new Set([...selected, AUTHORITY])].sort(compareKeys));
  });

  test("the runner accepts the largest count the planner can give", async () => {
    await run("once", { ...environment(["lib/a.test.ts"], { sliceCount: 24 }), AUTOFLOW_COVERAGE_PHASE: "run", AUTOFLOW_COVERAGE_SLICE: "24/24" });
    expect(stderr).toBe("");
  });
});
