/**
 * SCRUM-1151: in CI's run phase every test file runs in ONE covered process, and both slice maps (unit and Sonar)
 * come from it (docs/adr/2026-12-23-scrum1151-coverage-once.md). The runner is imported in-process with its child
 * processes replaced; each mocked process leaves a real-format blob.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse as parseYaml } from "yaml";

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
const DIRECTORIES = { blobs: ".vitest-reports-once-test", coverage: ".coverage-once-test", maps: ".coverage-maps-once-test" };
const KEYS = [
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

async function run(mode: string, env: Record<string, string> = {}) {
  for (const key of KEYS) delete process.env[key];
  process.env.AUTOFLOW_COVERAGE_BLOB_DIR = DIRECTORIES.blobs;
  process.env.AUTOFLOW_COVERAGE_REPORTS_DIR = DIRECTORIES.coverage;
  process.env.AUTOFLOW_COVERAGE_MAP_DIR = DIRECTORIES.maps;
  process.env.AUTOFLOW_COVERAGE_LOCAL_IDENTITY = "1";
  Object.assign(process.env, env);
  process.argv = ["node", "scripts/runVitestCoverageShards.mjs", mode];
  vi.resetModules();
  return await import("./runVitestCoverageShards.mjs");
}

const inRoot = (file: string) => path.join(process.cwd(), ...file.split("/"));
const isVitestRun = (args: string[]) => args[0] === "run";
const testFilesOf = (args: string[]) => args.slice(1, args.indexOf("--reporter=blob"));

/** A blob whose process measured these repo files (absolute keys, as V8 reports them). */
async function blobWriter(filesFor: (args: string[]) => string[]) {
  const { blobText, fileCoverage, mapOf } = await import("./ci/coverageBlobFixture");
  return (args: string[]) => {
    const output = args.find((arg) => arg.startsWith("--outputFile.blob="))?.slice("--outputFile.blob=".length);
    if (!output) return;
    mkdirSync(path.dirname(output), { recursive: true });
    writeFileSync(output, blobText(mapOf(...filesFor(args).map((file) => fileCoverage(inRoot(file), [1], 1, [1, 1])))));
  };
}

beforeEach(async () => {
  childBoundary.calls.length = 0;
  childBoundary.leave = await blobWriter(() => ["lib/commission.ts", "convex/orgSettings.ts"]);
  vi.spyOn(process.stdout, "write").mockImplementation((() => true) as never);
});

afterEach(() => {
  process.argv = [...ORIGINAL_ARGV];
  for (const key of Object.keys(process.env)) if (!(key in ORIGINAL_ENV)) delete process.env[key];
  Object.assign(process.env, ORIGINAL_ENV);
  for (const directory of Object.values(DIRECTORIES)) rmSync(path.join(process.cwd(), directory), { recursive: true, force: true });
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
  vi.restoreAllMocks();
});

/** The runner commands the Tests workflow's slice step really runs. */
function workflowSliceModes(): string[] {
  const workflow = parseYaml(readFileSync(inRoot(".github/workflows/test.yml"), "utf8")) as {
    jobs: Record<string, { steps: { name?: string; run?: string }[] }>;
  };
  const step = workflow.jobs["unit-and-integration-slice"].steps.find((s) => s.name === "Run unit + integration tests with coverage");
  return [...(step?.run ?? "").matchAll(/node scripts\/runVitestCoverageShards\.mjs (\w+)/g)].map((match) => match[1]);
}

/** Every test file the repository's Vitest config selects, independently of the runner's collector. */
function census(directory = process.cwd(), relative = ""): string[] {
  const skipped = new Set(["node_modules", ".next", "out", "build", "apps", "packages", ".claude", ".git"]);
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const name = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return skipped.has(entry.name) ? [] : census(path.join(directory, entry.name), name);
    return /\.test\.tsx?$/.test(entry.name) ? [name] : [];
  });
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
    const expected = census().sort();
    expect(expected).toContain(AUTHORITY);
    const repeated = passed.filter((file, index) => passed.indexOf(file) !== index);
    expect(repeated.slice(0, 5), `${repeated.length} files ran more than once`).toEqual([]);
    expect([...passed].sort()).toEqual(expected);
  }, 120_000);
});

const LISTED = "lib/commission.ts"; // on the unit list, outside the Sonar scope
const BOTH = "convex/orgSettings.ts"; // on the unit list and in the Sonar scope
const SONAR_ONLY = "convex/sonarOnly.ts";
const isUnitBatch = (name: string) => /unit-batch-\d+\.json$/.test(name);

/** A small census: unit-mode files under lib/, Sonar files under convex/. */
function discoveryRoot(): string {
  const directory = mkdtempSync(path.join(os.tmpdir(), "autoflow-coverage-once-"));
  scratch.push(directory);
  for (const file of ["lib/a.test.ts", "lib/b.test.ts", "lib/c.test.ts", "convex/d.test.ts", "convex/e.test.ts"]) {
    mkdirSync(path.join(directory, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(directory, file), "");
  }
  return directory;
}

const smallEnv = () => ({
  AUTOFLOW_COVERAGE_DISCOVERY_ROOT: discoveryRoot(),
  VITEST_COVERAGE_BATCH_SIZE: "2",
  VITEST_SONAR_BATCH_SIZE: "2",
});

/** Each unit process measures the unit list's files; a Sonar process also measures its own scope. */
const realisticWriter = () => blobWriter((args) => (args.some(isUnitBatch) ? [LISTED, BOTH] : [LISTED, BOTH, SONAR_ONLY]));

describe("run phase: arguments and slice maps", () => {
  test("unit units keep zero thresholds only; Sonar units add every listed unit file to the Sonar scope", async () => {
    const { readCoverageInclude } = await import("./ci/coverageScopes.mjs");
    const listed = readCoverageInclude(inRoot("vitest.config.ts")).map((file) => `--coverage.include=${file}`);
    const env = smallEnv();
    for (const slice of ["1/2", "2/2"]) await run("once", { ...env, AUTOFLOW_COVERAGE_PHASE: "run", AUTOFLOW_COVERAGE_SLICE: slice });
    const calls = childBoundary.calls.filter(isVitestRun);
    const unit = calls.filter((args) => args.some(isUnitBatch));
    const sonar = calls.filter((args) => !args.some(isUnitBatch));
    expect(unit.flatMap(testFilesOf).sort()).toEqual(["lib/a.test.ts", "lib/b.test.ts", "lib/c.test.ts"]);
    expect(sonar.flatMap(testFilesOf).sort()).toEqual(["convex/d.test.ts", "convex/e.test.ts", AUTHORITY]);
    for (const args of unit) {
      expect(args.filter((arg) => arg.startsWith("--coverage.include"))).toEqual([]);
      expect(args).toContain("--coverage.thresholds.lines=0");
    }
    for (const args of sonar) {
      expect(args).toEqual(expect.arrayContaining(["--coverage.include=convex/**/*.ts", ...listed]));
    }
  });

  test("each map keeps only its report's files, and the unit-mode blobs stay out of the Sonar map", async () => {
    childBoundary.leave = await realisticWriter();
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
    expect(Object.keys(unit.data).sort()).toEqual([BOTH, LISTED].map(inRoot).sort());
    expect(Object.keys(sonar.data).sort()).toEqual([BOTH, SONAR_ONLY].map(inRoot).sort());
    expect(unit.units.some(isUnitBatch)).toBe(true);
    expect(sonar.units.length).toBeGreaterThan(0);
    expect(sonar.units.filter(isUnitBatch)).toEqual([]);
    expect(Object.values(sonar.data).flatMap((file) => file.blobs.map((blob) => blob.k)).filter(isUnitBatch)).toEqual([]);
  });

  test("a blob the plan does not own still refuses the slice", async () => {
    const write = await realisticWriter();
    childBoundary.leave = (args) => {
      write(args);
      if (isVitestRun(args)) writeFileSync(inRoot(`${DIRECTORIES.blobs}/stray.json`), "{}");
    };
    await expect(
      run("once", { ...smallEnv(), AUTOFLOW_COVERAGE_PHASE: "run", AUTOFLOW_COVERAGE_SLICE: "1/2" }),
    ).rejects.toThrow(/blob set differs from the plan.*stray\.json/);
  });

  test("run then merge: both reports come out of the maps of one run per slice", async () => {
    childBoundary.leave = await realisticWriter();
    const env = smallEnv();
    for (const slice of [1, 2]) {
      await run("once", { ...env, AUTOFLOW_COVERAGE_PHASE: "run", AUTOFLOW_COVERAGE_SLICE: `${slice}/2` });
      // As the downloaded artifacts lie: one directory per slice.
      for (const mode of ["unit", "sonar"]) {
        const target = inRoot(`${DIRECTORIES.maps}/coverage-maps-${slice}/${mode}`);
        mkdirSync(target, { recursive: true });
        renameSync(inRoot(`${DIRECTORIES.maps}/${mode}/slice-${slice}.json`), path.join(target, `slice-${slice}.json`));
      }
    }
    for (const mode of ["unit", "sonar"]) rmSync(inRoot(`${DIRECTORIES.maps}/${mode}`), { recursive: true });
    const merged = async (mode: string) => {
      await run(mode, {
        ...env,
        AUTOFLOW_COVERAGE_PHASE: "merge",
        AUTOFLOW_COVERAGE_SLICE_COUNT: "2",
        AUTOFLOW_COVERAGE_MERGE_REPORTERS: "json-summary",
      });
      const summary = JSON.parse(readFileSync(inRoot(`${DIRECTORIES.coverage}/coverage-summary.json`), "utf8"));
      return Object.keys(summary).filter((key) => key !== "total").sort();
    };
    expect(await merged("unit")).toEqual([BOTH, LISTED].map(inRoot).sort());
    expect(await merged("sonar")).toEqual([BOTH, SONAR_ONLY].map(inRoot).sort());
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
  const read = async (body: string) => {
    const { readCoverageInclude } = await import("./ci/coverageScopes.mjs");
    const directory = mkdtempSync(path.join(os.tmpdir(), "autoflow-coverage-config-"));
    scratch.push(directory);
    const file = path.join(directory, "vitest.config.ts");
    writeFileSync(file, `export default { test: { include: ["**/*.test.ts"], ${body} } };\n`);
    return readCoverageInclude(file);
  };

  test("reads the coverage list, not the test globs, past comments", async () => {
    await expect(read('coverage: { // include: ["no"]\n include: [\n "lib/a.ts", // why\n \'convex/b.ts\',\n ], thresholds: { lines: 90 } }')).resolves.toEqual([
      "lib/a.ts",
      "convex/b.ts",
    ]);
  });

  test.each([
    ["no coverage block", "setupFiles: []", "found 0"],
    ["two coverage blocks", 'coverage: { include: ["a.ts"] }, x: { coverage: {} }', "found 2"],
    ["no include", "coverage: { all: true }", "found 0"],
    ["two includes", 'coverage: { include: ["a.ts"], include: ["b.ts"] }', "found 2"],
    ["an empty list", "coverage: { include: [] }", "is empty"],
    ["a glob", 'coverage: { include: ["lib/**/*.ts"] }', "not a quoted, literal"],
    ["a variable", "coverage: { include: [FILE] }", "not a quoted, literal"],
    ["a path outside the repository", 'coverage: { include: ["../a.ts"] }', "not a quoted, literal"],
    ["a list that is not a literal", "coverage: { include: FILES }", "not a plain array literal"],
    ["a list that is extended", 'coverage: { include: ["a.ts"].concat(MORE) }', "not a plain array literal"],
    ["a spread", 'coverage: { include: ["a.ts"], ...shared }', "spread"],
    ["a duplicate", 'coverage: { include: ["a.ts", "a.ts"] }', "twice"],
  ])("refuses %s", async (_name, body, message) => {
    await expect(read(body)).rejects.toThrow(message);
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
