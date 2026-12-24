/**
 * SCRUM-1151: in CI's run phase every test file runs in ONE covered process, and both slice maps (unit and Sonar)
 * come from it (docs/adr/2026-12-23-scrum1151-coverage-once.md). The runner is imported in-process with its child
 * processes replaced; each mocked process leaves a real-format blob.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { parse as parseYaml } from "yaml";
import config from "../vitest.config";
import { fileCoverage } from "./ci/coverageBlobFixture";
import { COVERAGE_INCLUDE } from "./ci/coverageInclude.mjs";
import * as harness from "./ci/coverageRunnerHarness";
import { expectedVitestCensus } from "./ci/vitestCensusFixture";
import { compareKeys } from "./coverageSlicePlan.mjs";

const childBoundary = vi.hoisted(() => ({
  calls: [] as string[][],
  // Writes what one process leaves behind; set per test.
  leave: (() => {}) as (args: string[]) => void,
}));

vi.mock("node:child_process", async (importOriginal) =>
  (await import("./ci/coverageRunnerHarness")).interceptedChildProcess(await importOriginal(), childBoundary),
);

const { AUTHORITY, inRoot } = harness;
const DIRECTORIES = harness.runnerDirectories("once");
const run = (mode: string, env: Record<string, string> = {}) => harness.runCoverageRunner(DIRECTORIES, mode, env);

const isVitestRun = (args: string[]) => args[0] === "run";
const testFilesOf = (args: string[]) => args.slice(1, args.indexOf("--reporter=blob"));

/** A blob whose process measured these repo files (absolute keys, as V8 reports them). */
const blobWriter = (filesFor: (args: string[]) => string[]) =>
  harness.blobWriter((args) => filesFor(args).map((file) => fileCoverage(inRoot(file), [1], 1, [1, 1])));

beforeEach(() => {
  childBoundary.calls.length = 0;
  childBoundary.leave = blobWriter(() => ["lib/commission.ts", "convex/orgSettings.ts"]);
  vi.spyOn(process.stdout, "write").mockImplementation((() => true) as never);
});

afterEach(() => harness.restoreRunnerProcess(DIRECTORIES));

/** The runner commands the Tests workflow's slice step really runs. */
function workflowSliceModes(): string[] {
  const workflow = parseYaml(readFileSync(inRoot(".github/workflows/test.yml"), "utf8")) as {
    jobs: Record<string, { steps: { name?: string; run?: string }[] }>;
  };
  const step = workflow.jobs["unit-and-integration-slice"].steps.find((s) => s.name === "Run unit + integration tests with coverage");
  return [...(step?.run ?? "").matchAll(/node scripts\/runVitestCoverageShards\.mjs (\w+)/g)].map((match) => match[1]);
}

describe("coverage run phase runs every test once", () => {
  test("over all slices, each census file and the authority suite reach exactly one Vitest process", async () => {
    const modes = workflowSliceModes();
    expect(modes.length).toBeGreaterThan(0);
    const slices = 3;
    for (let slice = 1; slice <= slices; slice += 1) {
      for (const mode of modes) await run(mode, { AUTOFLOW_COVERAGE_PHASE: "run", AUTOFLOW_COVERAGE_SLICE: `${slice}/${slices}` });
    }
    const passed = childBoundary.calls.filter(isVitestRun).flatMap(testFilesOf);
    const expected = expectedVitestCensus();
    expect(expected).toContain(AUTHORITY);
    const repeated = passed.filter((file, index) => passed.indexOf(file) !== index);
    expect(repeated.slice(0, 5), `${repeated.length} files ran more than once`).toEqual([]);
    expect([...passed].sort(compareKeys)).toEqual(expected);
  }, 120_000);
});

const LISTED = "lib/commission.ts"; // on the unit list, outside the Sonar scope
const BOTH = "convex/orgSettings.ts"; // on the unit list and in the Sonar scope
const SONAR_ONLY = "convex/sonarOnly.ts";
const isUnitBatch = (name: string) => /unit-batch-\d+\.json$/.test(name);

const smallEnv = () => ({
  AUTOFLOW_COVERAGE_DISCOVERY_ROOT: harness.discoveryRoot(),
  VITEST_COVERAGE_BATCH_SIZE: "2",
  VITEST_SONAR_BATCH_SIZE: "2",
});

/** Each unit process measures the unit list's files; a Sonar process also measures its own scope. */
const realisticWriter = () => blobWriter((args) => (args.some(isUnitBatch) ? [LISTED, BOTH] : [LISTED, BOTH, SONAR_ONLY]));

describe("run phase: arguments and slice maps", () => {
  test("unit units keep zero thresholds only; Sonar units add every listed unit file to the Sonar scope", async () => {
    const listed = COVERAGE_INCLUDE.map((file) => `--coverage.include=${file}`);
    const env = smallEnv();
    for (const slice of ["1/2", "2/2"]) await run("once", { ...env, AUTOFLOW_COVERAGE_PHASE: "run", AUTOFLOW_COVERAGE_SLICE: slice });
    const calls = childBoundary.calls.filter(isVitestRun);
    const unit = calls.filter((args) => args.some(isUnitBatch));
    const sonar = calls.filter((args) => !args.some(isUnitBatch));
    expect(unit.flatMap(testFilesOf).sort(compareKeys)).toEqual(["lib/a.test.ts", "lib/b.test.ts", "lib/c.test.ts"]);
    expect(sonar.flatMap(testFilesOf).sort(compareKeys)).toEqual(["convex/d.test.ts", "convex/e.test.ts", AUTHORITY]);
    for (const args of unit) {
      expect(args.filter((arg) => arg.startsWith("--coverage.include"))).toEqual([]);
      expect(args).toContain("--coverage.thresholds.lines=0");
    }
    for (const args of sonar) {
      expect(args).toEqual(expect.arrayContaining(["--coverage.include=convex/**/*.ts", ...listed]));
    }
  });

  test("each map keeps only its report's files, and the unit-mode blobs stay out of the Sonar map", async () => {
    childBoundary.leave = realisticWriter();
    await run("once", { ...smallEnv(), AUTOFLOW_COVERAGE_PHASE: "run", AUTOFLOW_COVERAGE_SLICE: "1/2" });
    const mapOfMode = (mode: string) =>
      JSON.parse(readFileSync(inRoot(`${DIRECTORIES.maps}/${mode}/slice-1.json`), "utf8")) as {
        units: string[];
        data: Record<string, { blobs: { k: string }[] }>;
      };
    const ran = childBoundary.calls.filter(isVitestRun).length;
    const unit = mapOfMode("unit");
    const sonar = mapOfMode("sonar");
    expect(unit.units).toHaveLength(ran);
    expect(Object.keys(unit.data).sort(compareKeys)).toEqual([BOTH, LISTED].map(inRoot).sort(compareKeys));
    expect(Object.keys(sonar.data).sort(compareKeys)).toEqual([BOTH, SONAR_ONLY].map(inRoot).sort(compareKeys));
    expect(unit.units.some(isUnitBatch)).toBe(true);
    expect(sonar.units.length).toBeGreaterThan(0);
    expect(sonar.units.filter(isUnitBatch)).toEqual([]);
    expect(Object.values(sonar.data).flatMap((file) => file.blobs.map((blob) => blob.k)).filter(isUnitBatch)).toEqual([]);
  });

  test("a blob the plan does not own still refuses the slice", async () => {
    const write = realisticWriter();
    childBoundary.leave = (args) => {
      write(args);
      if (isVitestRun(args)) writeFileSync(inRoot(`${DIRECTORIES.blobs}/stray.json`), "{}");
    };
    await expect(
      run("once", { ...smallEnv(), AUTOFLOW_COVERAGE_PHASE: "run", AUTOFLOW_COVERAGE_SLICE: "1/2" }),
    ).rejects.toThrow(/blob set differs from the plan.*stray\.json/);
  });

  test("run then merge: both reports come out of the maps of one run per slice", async () => {
    childBoundary.leave = realisticWriter();
    const env = smallEnv();
    await harness.runAllSlices(DIRECTORIES, env);
    const merged = async (mode: string) => {
      await run(mode, {
        ...env,
        AUTOFLOW_COVERAGE_PHASE: "merge",
        AUTOFLOW_COVERAGE_SLICE_COUNT: "2",
        AUTOFLOW_COVERAGE_MERGE_REPORTERS: "json-summary",
      });
      const summary = JSON.parse(readFileSync(inRoot(`${DIRECTORIES.coverage}/coverage-summary.json`), "utf8"));
      return Object.keys(summary).filter((key) => key !== "total").sort(compareKeys);
    };
    expect(await merged("unit")).toEqual([BOTH, LISTED].map(inRoot).sort(compareKeys));
    expect(await merged("sonar")).toEqual([BOTH, SONAR_ONLY].map(inRoot).sort(compareKeys));
  });

  test.each([
    ["run", "unit", 'takes the mode "once"'],
    ["run", "sonar", 'takes the mode "once"'],
    ["all", "once", 'Mode "once" needs AUTOFLOW_COVERAGE_PHASE=run'],
    ["merge", "once", 'Mode "once" needs AUTOFLOW_COVERAGE_PHASE=run'],
  ])("phase %s refuses mode %s before any subprocess", async (phase, mode, message) => {
    const env: Record<string, string> = { AUTOFLOW_COVERAGE_PHASE: phase };
    if (phase === "run") env.AUTOFLOW_COVERAGE_SLICE = "1/2";
    if (phase === "merge") env.AUTOFLOW_COVERAGE_SLICE_COUNT = "2";
    await expect(run(mode, env)).rejects.toThrow(message);
    expect(childBoundary.calls).toEqual([]);
  });
});

describe("coverage scopes", () => {
  test("the config Vitest loads takes the runner's list, and every entry is one existing repo-relative file", () => {
    expect(config.test?.coverage?.include).toBe(COVERAGE_INCLUDE);
    expect(new Set(COVERAGE_INCLUDE).size).toBe(COVERAGE_INCLUDE.length);
    const tracked = COVERAGE_INCLUDE.filter(
      (file) => /^[\w-]+(\/[\w-]+)*(\.[\w-]+)+$/.test(file) && statSync(inRoot(file), { throwIfNoEntry: false })?.isFile(),
    );
    expect(tracked).toEqual(COVERAGE_INCLUDE);
  });

  test("reads Windows and POSIX coverage keys as repo-relative paths", async () => {
    const { sonarReportFiles, unitReportFiles } = await import("./ci/coverageScopes.mjs");
    for (const [root, join] of [
      ["C:\\work\\repo", (file: string) => `C:\\work\\repo\\${file.replaceAll("/", "\\")}`],
      ["/home/runner/work/repo", (file: string) => `/home/runner/work/repo/${file}`],
    ] as const) {
      const unit = unitReportFiles(root, [LISTED, BOTH]);
      const sonar = sonarReportFiles(root);
      expect([LISTED, BOTH, SONAR_ONLY].map((file) => unit(join(file)))).toEqual([true, true, false]);
      expect([LISTED, BOTH, SONAR_ONLY].map((file) => sonar(join(file)))).toEqual([false, true, true]);
      expect(["quality/eslint/rule.mjs", "quality/other/x.mjs"].map((file) => sonar(join(file)))).toEqual([true, false]);
    }
  });
});
