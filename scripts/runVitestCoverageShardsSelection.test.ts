/**
 * SCRUM-1149 phase 2(d): with AUTOFLOW_UNIT_SELECTION set, the run and merge phases plan their work units from the
 * selected files only. The runner is imported in-process with its child processes replaced; each mocked process
 * leaves a real-format blob (the harness of runVitestCoverageShardsOnce.test.ts).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { compareKeys } from "./coverageSlicePlan.mjs";

const childBoundary = vi.hoisted(() => ({
  calls: [] as string[][],
  // Writes what one process leaves behind; set per test.
  leave: (() => {}) as (args: string[]) => void,
}));

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  const interceptedSpawnSync = (_file: string, args: readonly string[]) => {
    childBoundary.calls.push(args.slice(1));
    childBoundary.leave(args.slice(1));
    return { status: 0, signal: null };
  };
  return {
    ...actual,
    default: { ...actual, spawnSync: interceptedSpawnSync },
    spawnSync: interceptedSpawnSync,
  };
});

const AUTHORITY = "convex/unifiedDealFeeAuthority.test.ts";
const CENSUS = ["convex/d.test.ts", "convex/e.test.ts", "lib/a.test.ts", "lib/b.test.ts", "lib/c.test.ts"];
const DIRECTORIES = { blobs: ".vitest-reports-selection-test", coverage: ".coverage-selection-test", maps: ".coverage-maps-selection-test" };
const KEYS = [
  "AUTOFLOW_UNIT_SELECTION",
  "VITEST_SONAR_BATCH_SIZE",
  "VITEST_COVERAGE_BATCH_SIZE",
  "VITEST_COVERAGE_CONCURRENCY",
  "AUTOFLOW_COVERAGE_WORKLOAD",
  "AUTOFLOW_COVERAGE_TIMINGS",
  "AUTOFLOW_COVERAGE_DISCOVERY_ROOT",
  "AUTOFLOW_COVERAGE_PHASE",
  "AUTOFLOW_COVERAGE_SLICE",
  "AUTOFLOW_COVERAGE_SLICE_COUNT",
  "AUTOFLOW_COVERAGE_MERGE_REPORTERS",
];
const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_ARGV = [...process.argv];
const scratch: string[] = [];
let stdout = "";
let stderr = "";

async function run(mode: string, env: Record<string, string>) {
  for (const key of KEYS) delete process.env[key];
  process.env.AUTOFLOW_COVERAGE_BLOB_DIR = DIRECTORIES.blobs;
  process.env.AUTOFLOW_COVERAGE_MAP_DIR = DIRECTORIES.maps;
  process.env.AUTOFLOW_COVERAGE_REPORTS_DIR = DIRECTORIES.coverage;
  // Read only when no GITHUB_* identity is set, so the run/merge binding works outside CI too.
  process.env.AUTOFLOW_COVERAGE_LOCAL_IDENTITY = "1";
  Object.assign(process.env, env);
  process.argv = ["node", "scripts/runVitestCoverageShards.mjs", mode];
  vi.resetModules();
  return await import("./runVitestCoverageShards.mjs");
}

const inRoot = (file: string) => path.join(process.cwd(), ...file.split("/"));
const testFilesRun = () =>
  childBoundary.calls
    .filter((args) => args[0] === "run")
    .flatMap((args) => args.slice(1, args.indexOf("--reporter=blob")))
    .sort(compareKeys);

/** Every process measures one file of both reports; `hits` 0 puts it under every repository threshold. */
async function blobWriter(hits: number) {
  const { fileCoverage, leaveBlob, mapOf } = await import("./ci/coverageBlobFixture");
  return (args: string[]) => leaveBlob(args, 0, mapOf(fileCoverage(inRoot("convex/orgSettings.ts"), [hits])));
}

beforeEach(async () => {
  childBoundary.calls.length = 0;
  childBoundary.leave = await blobWriter(1);
  stdout = "";
  stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => ((stdout += String(chunk)), true)) as never);
  vi.spyOn(process.stderr, "write").mockImplementation(((chunk: unknown) => ((stderr += String(chunk)), true)) as never);
  vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
    throw new Error(`process.exit ${code}`);
  }) as never);
});

afterEach(() => {
  process.argv = [...ORIGINAL_ARGV];
  for (const key of Object.keys(process.env)) if (!(key in ORIGINAL_ENV)) delete process.env[key];
  Object.assign(process.env, ORIGINAL_ENV);
  for (const directory of Object.values(DIRECTORIES)) rmSync(path.join(process.cwd(), directory), { recursive: true, force: true });
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
  vi.restoreAllMocks();
});

/** A small census, and a plan file when `selected` is given: the environment of one runner invocation. */
function environment(selected?: string[], sliceCount = 2): Record<string, string> {
  const directory = mkdtempSync(path.join(os.tmpdir(), "autoflow-coverage-selection-"));
  scratch.push(directory);
  for (const file of CENSUS) {
    mkdirSync(path.join(directory, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(directory, file), "");
  }
  const env: Record<string, string> = {
    AUTOFLOW_COVERAGE_DISCOVERY_ROOT: directory,
    VITEST_COVERAGE_BATCH_SIZE: "1",
    VITEST_SONAR_BATCH_SIZE: "1",
  };
  if (selected) {
    const plan = path.join(directory, "plan.json");
    writeFileSync(plan, JSON.stringify({ mode: "affected", selected, sliceCount }));
    env.AUTOFLOW_UNIT_SELECTION = plan;
  }
  return env;
}

const runSlice = (env: Record<string, string>, spec: string) =>
  run("once", { ...env, AUTOFLOW_COVERAGE_PHASE: "run", AUTOFLOW_COVERAGE_SLICE: spec });

/** Runs every slice and lays the slice maps out as the downloaded artifacts lie: one directory per slice. */
async function runAllSlices(env: Record<string, string>, slices = 2) {
  for (let slice = 1; slice <= slices; slice += 1) {
    await runSlice(env, `${slice}/${slices}`);
    for (const mode of ["unit", "sonar"]) {
      const target = inRoot(`${DIRECTORIES.maps}/coverage-maps-${slice}/${mode}`);
      mkdirSync(target, { recursive: true });
      renameSync(inRoot(`${DIRECTORIES.maps}/${mode}/slice-${slice}.json`), path.join(target, `slice-${slice}.json`));
    }
  }
  for (const mode of ["unit", "sonar"]) rmSync(inRoot(`${DIRECTORIES.maps}/${mode}`), { recursive: true });
}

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

  test("an unknown path is refused before any subprocess", async () => {
    await expect(runSlice(environment(["lib/zz.test.ts"]), "1/2")).rejects.toThrow("not test files of this tree: lib/zz.test.ts");
    expect(childBoundary.calls).toEqual([]);
  });

  test.each(["unit", "sonar"])("phase all (%s) refuses a selection", async (mode) => {
    await expect(run(mode, environment(["lib/a.test.ts"]))).rejects.toThrow(/AUTOFLOW_UNIT_SELECTION.*only with AUTOFLOW_COVERAGE_PHASE=run or merge/);
    expect(childBoundary.calls).toEqual([]);
  });

  test("an empty variable is the unset variable: every census file runs", async () => {
    await runAllSlices({ ...environment(), AUTOFLOW_UNIT_SELECTION: "" });
    expect(testFilesRun()).toEqual([...CENSUS, AUTHORITY].sort(compareKeys));
  });
});

describe("repository thresholds", () => {
  test("the unit merge of a selection does not enforce them and says so", async () => {
    childBoundary.leave = await blobWriter(0);
    const env = environment(["lib/a.test.ts"]);
    await runAllSlices(env);
    await merge("unit", env);
    expect(stdout).toMatch(NOT_ENFORCED);
    expect(stderr).toBe("");
  });

  test("the unit merge of the full census still enforces them", async () => {
    childBoundary.leave = await blobWriter(0);
    const env = environment();
    await runAllSlices(env);
    await expect(merge("unit", env)).rejects.toThrow("process.exit 1");
    expect(stderr).toContain("does not meet global threshold");
    expect(stdout).not.toMatch(NOT_ENFORCED);
  });
});
