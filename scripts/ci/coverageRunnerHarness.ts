/**
 * SCRUM-1149 test fixture: what the in-process tests of the coverage runner share. The runner is imported with its
 * child processes replaced; each mocked process leaves a real-format blob. `vi.mock` and `vi.hoisted` stay in each
 * test file, with literal targets (pilot census rule).
 */
import { vi } from "vitest";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { type Json, leaveBlob, mapOf } from "./coverageBlobFixture";

export type ChildBoundary = {
  calls: string[][];
  /** Writes what one process leaves behind; set per test. */
  leave: (args: string[]) => void;
};

/** The `node:child_process` module whose `spawnSync` records the call and succeeds without starting a process. */
export function interceptedChildProcess(actual: typeof import("node:child_process"), boundary: ChildBoundary) {
  const interceptedSpawnSync = (_file: string, args: readonly string[]) => {
    boundary.calls.push(args.slice(1));
    boundary.leave(args.slice(1));
    return { status: 0, signal: null };
  };
  return {
    ...actual,
    default: { ...actual, spawnSync: interceptedSpawnSync },
    spawnSync: interceptedSpawnSync,
  };
}

export const AUTHORITY = "convex/unifiedDealFeeAuthority.test.ts";
/** A small census: unit-mode files under lib/, Sonar files under convex/. */
export const CENSUS = ["convex/d.test.ts", "convex/e.test.ts", "lib/a.test.ts", "lib/b.test.ts", "lib/c.test.ts"];

export type RunnerDirectories = { blobs: string; coverage: string; maps: string };
/** Output directories of one test file, so that two files never share any. */
export const runnerDirectories = (suite: string): RunnerDirectories => ({
  blobs: `.vitest-reports-${suite}-test`,
  coverage: `.coverage-${suite}-test`,
  maps: `.coverage-maps-${suite}-test`,
});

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
const ORIGINAL_ARGV = [...process.argv];
const ORIGINAL_ENV = { ...process.env };
const scratch: string[] = [];

/** One runner invocation: imports the script afresh with this mode and environment. */
export async function runCoverageRunner(directories: RunnerDirectories, mode: string, env: Record<string, string> = {}) {
  for (const key of KEYS) delete process.env[key];
  process.env.AUTOFLOW_COVERAGE_BLOB_DIR = directories.blobs;
  process.env.AUTOFLOW_COVERAGE_REPORTS_DIR = directories.coverage;
  process.env.AUTOFLOW_COVERAGE_MAP_DIR = directories.maps;
  // Read only when no GITHUB_* identity is set, so the run/merge binding works outside CI too.
  process.env.AUTOFLOW_COVERAGE_LOCAL_IDENTITY = "1";
  // The CI run that holds these tests may have another event, for which the runner refuses a selection.
  process.env.GITHUB_EVENT_NAME = "pull_request";
  Object.assign(process.env, env);
  process.argv = ["node", "scripts/runVitestCoverageShards.mjs", mode];
  vi.resetModules();
  return await import("../runVitestCoverageShards.mjs");
}

export const inRoot = (file: string) => path.join(process.cwd(), ...file.split("/"));

/** The `leave` of a boundary: each process leaves a blob that measured these files. */
export const blobWriter = (measured: (args: string[]) => Json[]) => (args: string[]) => leaveBlob(args, 0, mapOf(...measured(args)));

/** A temporary tree holding the census files, removed by `restoreRunnerProcess`. */
export function discoveryRoot(): string {
  const directory = mkdtempSync(path.join(os.tmpdir(), "autoflow-coverage-runner-"));
  scratch.push(directory);
  for (const file of CENSUS) {
    mkdirSync(path.join(directory, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(directory, file), "");
  }
  return directory;
}

/** Runs every slice and lays the slice maps out as the downloaded artifacts lie: one directory per slice. */
export async function runAllSlices(directories: RunnerDirectories, env: Record<string, string>, slices = 2) {
  for (let slice = 1; slice <= slices; slice += 1) {
    await runCoverageRunner(directories, "once", { ...env, AUTOFLOW_COVERAGE_PHASE: "run", AUTOFLOW_COVERAGE_SLICE: `${slice}/${slices}` });
    for (const mode of ["unit", "sonar"]) {
      const target = inRoot(`${directories.maps}/coverage-maps-${slice}/${mode}`);
      mkdirSync(target, { recursive: true });
      renameSync(inRoot(`${directories.maps}/${mode}/slice-${slice}.json`), path.join(target, `slice-${slice}.json`));
    }
  }
  for (const mode of ["unit", "sonar"]) rmSync(inRoot(`${directories.maps}/${mode}`), { recursive: true });
}

/** For `afterEach`: the process state and the disk as they were before the runner ran. */
export function restoreRunnerProcess(directories: RunnerDirectories) {
  process.argv = [...ORIGINAL_ARGV];
  for (const key of Object.keys(process.env)) if (!(key in ORIGINAL_ENV)) delete process.env[key];
  Object.assign(process.env, ORIGINAL_ENV);
  for (const directory of Object.values(directories)) rmSync(path.join(process.cwd(), directory), { recursive: true, force: true });
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
  vi.restoreAllMocks();
}
