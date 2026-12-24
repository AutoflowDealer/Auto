/**
 * SCRUM-359: the required `unit-and-integration` check is an aggregator over
 * parallel coverage slices. These assertions pin the parts that make it fail
 * closed; losing any one of them lets a partial census report green.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { parse as parseYaml } from "yaml";
import { SLICE_COUNT } from "./ci/queueTestsRun.mjs";
import { STOP_STEP } from "./ci/stopAfterFailedCheck.mjs";
import { FULL_SLICE_COUNT } from "./ci/unitTestSelection.mjs";
import { MAX_SLICES } from "./coverageSlicePlan.mjs";

type Step = {
  name?: string;
  id?: string;
  if?: string;
  run?: string;
  uses?: string;
  env?: Record<string, string>;
  with?: Record<string, string | number | boolean>;
};
type Job = {
  name?: string;
  needs?: string | string[];
  if?: string;
  env?: Record<string, string>;
  permissions?: Record<string, string>;
  strategy?: { "fail-fast"?: boolean; matrix?: { slice?: string } };
  steps: Step[];
};

const workflow = parseYaml(
  fs.readFileSync(path.resolve(__dirname, "..", ".github", "workflows", "test.yml"), "utf8"),
) as { permissions?: Record<string, string>; jobs: Record<string, Job> };
const slices = workflow.jobs["unit-and-integration-slice"];
const aggregator = workflow.jobs["unit-and-integration"];
const BASH = process.platform === "win32" ? "C:\\Program Files\\Git\\bin\\bash.exe" : "bash";

function step(job: Job, name: string): Step {
  const found = job.steps.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`Workflow step not found: ${name}`);
  return found;
}

/** SCRUM-1149: the matrix comes from the plan; this is the list every full run gets, also when the plan wrote nothing. */
const fullMatrix = JSON.parse(/\|\| '(\[[\d,]+\])'/.exec(slices.strategy?.matrix?.slice ?? "")?.[1] ?? "[]") as number[];
const SLICE_TOTAL = "${{ needs.unit-plan.outputs.slice_count || '24' }}";
const MERGES = "env.PLAN_MODE == 'full' || env.PLAN_MODE == 'affected'";

describe("parallel coverage workflow (SCRUM-359)", () => {
  test("the required check name is the aggregator, and it runs after every slice even on failure", () => {
    expect(aggregator).toBeDefined();
    expect(aggregator.name).toBeUndefined();
    expect(aggregator.needs).toEqual(["unit-plan", "unit-and-integration-slice"]);
    expect(aggregator.if).toBe("always()");
  });

  test("the aggregator's first step refuses anything but an all-success slice result", () => {
    const first = aggregator.steps[0];
    expect(first.id).toBe("slices");
    expect(first.if).toBeUndefined();
    expect(first.env?.SLICES_RESULT).toBe("${{ needs.unit-and-integration-slice.result }}");
    expect(first.env?.PLAN_RESULT).toBe("${{ needs.unit-plan.result }}");
    expect(first.run).toMatch(/if \[ "\$SLICES_RESULT" != "success" \]; then[\s\S]*exit 1/);
    expect(first.run).toMatch(/if \[ "\$PLAN_RESULT" != "success" \]; then[\s\S]*exit 1/);
  });

  test("the aggregator's first step also refuses an invalid plan mode, exactly like the slice's", () => {
    expect(aggregator.steps[0].env?.PLAN_RESULT).toBe("${{ needs.unit-plan.result }}");
    expect(aggregator.steps[0].run).toMatch(/case "\$PLAN_MODE" in\s+full\|docs-only\|queue-reuse\) ;;\s+affected\)[^\n]*exit 1; fi ;;\s+\*\) echo[^\n]*exit 1 ;;/);
    expect(slices.steps[0].run).toMatch(/case "\$PLAN_MODE" in\s+full\|docs-only\) ;;\s+affected\)[^\n]*exit 1; fi ;;\s+\*\) echo[^\n]*exit 1 ;;/);
  });

  test("the matrix, the slice spec and the slice count agree", () => {
    expect(fullMatrix).toEqual(Array.from({ length: fullMatrix.length }, (_, i) => i + 1));
    expect(fullMatrix.length).toBeGreaterThanOrEqual(2);
    const run = step(slices, "Run unit + integration tests with coverage");
    expect(run.env?.AUTOFLOW_COVERAGE_PHASE).toBe("run");
    expect(run.env?.AUTOFLOW_COVERAGE_SLICE).toBe(`\${{ matrix.slice }}/${SLICE_TOTAL}`);
    expect(slices.name).toBe(`unit-and-integration slice \${{ matrix.slice }}/${SLICE_TOTAL}`);
    // The plain (non-coverage) authority run from `pnpm test:coverage` happens once.
    expect(run.run).toContain('if [ "${{ matrix.slice }}" = "1" ]; then pnpm test:unified-deal-authority; fi');
    expect(run.run).toContain("set -euo pipefail");
  });

  test("slices overlap at most two batch processes, and the merge stays a single process", () => {
    const run = step(slices, "Run unit + integration tests with coverage");
    expect(run.env?.VITEST_COVERAGE_CONCURRENCY).toBe("2");
    const merge = step(aggregator, "Merge coverage from every slice");
    expect(merge.env?.VITEST_COVERAGE_CONCURRENCY).toBeUndefined();
  });

  test("a slice runs the coverage runner once; the aggregator merges both modes from the slice maps", () => {
    const run = step(slices, "Run unit + integration tests with coverage").run ?? "";
    const merge = step(aggregator, "Merge coverage from every slice");
    expect(run).toContain("AUTOFLOW_COVERAGE_BLOB_DIR=coverage-blobs node scripts/runVitestCoverageShards.mjs once");
    expect(run.match(/runVitestCoverageShards\.mjs/g)).toHaveLength(1);
    // SCRUM-1149: the aggregator reads no blob directory at all.
    expect(merge.run).toContain("node scripts/runVitestCoverageShards.mjs unit");
    expect(merge.run).toContain("node scripts/runVitestCoverageShards.mjs sonar");
    expect(merge.run).not.toContain("AUTOFLOW_COVERAGE_BLOB_DIR");
    expect(merge.run).toContain("set -euo pipefail");
    expect(merge.env?.AUTOFLOW_COVERAGE_PHASE).toBe("merge");
    // Sonar merges last, so `coverage/` holds the Sonar LCOV exactly as before.
    expect((merge.run ?? "").indexOf("runVitestCoverageShards.mjs unit")).toBeLessThan(
      (merge.run ?? "").indexOf("runVitestCoverageShards.mjs sonar"),
    );
  });

  test("every slice's merged map is uploaded, all of them are downloaded, and the merge plans the same slice count", () => {
    const sliceEnv = step(slices, "Run unit + integration tests with coverage").env;
    const merge = step(aggregator, "Merge coverage from every slice");
    const upload = step(slices, "Upload coverage maps");
    expect(upload.with?.name).toBe("coverage-maps-${{ matrix.slice }}");
    expect(upload.with?.path).toBe("coverage-maps/");
    expect(upload.with?.["if-no-files-found"]).toBe("error");
    expect(upload.if).toBe("env.PLAN_MODE != 'docs-only'");
    const download = step(aggregator, "Download coverage maps");
    expect(download.with?.pattern).toBe("coverage-maps-*");
    expect(download.with?.path).toBe("coverage-maps");
    // H3: flattening would let an extra artifact overwrite a slice map unseen.
    expect(download.with?.["merge-multiple"]).toBeUndefined();
    // SCRUM-1149: the run identity (GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, GITHUB_SHA) is read from the runner's own environment on both sides;
    // the local override must never be set in the workflow, and the download must stay scoped to this run (no `run-id`, no token).
    expect(JSON.stringify(sliceEnv)).not.toContain("LOCAL_IDENTITY");
    expect(JSON.stringify(merge.env)).not.toContain("LOCAL_IDENTITY");
    expect(download.with?.["run-id"]).toBeUndefined();
    expect(download.with?.["github-token"]).toBeUndefined();
    expect(download.if).toBe(MERGES);
    // Both sides name the same directory; the raw blobs are never uploaded.
    expect(sliceEnv?.AUTOFLOW_COVERAGE_MAP_DIR).toBe("coverage-maps");
    expect(merge.env?.AUTOFLOW_COVERAGE_MAP_DIR).toBe("coverage-maps");
    expect(merge.env?.AUTOFLOW_COVERAGE_SLICE_COUNT).toBe(SLICE_TOTAL);
    expect(JSON.stringify(slices.steps.map((s) => s.with?.path))).not.toContain("coverage-blobs");
  });

  test("the Sonar hand-off artifact keeps its name and is only produced after all slices passed", () => {
    const upload = step(aggregator, "Upload coverage report");
    expect(upload.with?.name).toBe("coverage-report");
    expect(upload.with?.path).toBe("coverage/");
    expect(upload.if).toContain("steps.slices.outcome == 'success'");
    const record = step(aggregator, "Record the tested merge for trusted Sonar");
    expect(record.if).toContain("steps.slices.outcome == 'success'");
    expect(record.run).toContain("coverage/tested-merge-sha.txt");
  });
});

describe("shorter PR checks (SCRUM-1025)", () => {
  const plan = workflow.jobs["unit-plan"];
  const docsOnlyGuard = "env.PLAN_MODE != 'docs-only'";

  test("the slice count is 24 and every required slice name still reports", () => {
    // The number reaching the names is the plan's; queueTestsRun.mjs reads 24 of them from a merge-queue (full) run.
    expect(fullMatrix).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    expect(slices.name).toBe("unit-and-integration slice ${{ matrix.slice }}/${{ needs.unit-plan.outputs.slice_count || '24' }}");
    expect(step(slices, "Run unit + integration tests with coverage").env?.AUTOFLOW_COVERAGE_SLICE).toBe(`\${{ matrix.slice }}/${SLICE_TOTAL}`);
    expect(slices["fail-fast" as never]).toBeUndefined();
    expect(slices.strategy?.["fail-fast"]).toBe(false);
  });

  // SCRUM-1149: a stuck slice held a run `in_progress` for 3 hours or more under the
  // 360-minute job default. The slowest measured slice test step is 19.9 min, and
  // balanced slices are expected to take well under 15, so 25 minutes stops a hang
  // without cutting a healthy slice. GitHub: `jobs.<job_id>.timeout-minutes`.
  test("a slice cannot hang for the 360-minute default", () => {
    expect((slices as { "timeout-minutes"?: number })["timeout-minutes"]).toBe(25);
  });

  // GitHub: `concurrency.cancel-in-progress` accepts an expression. Only a pull
  // request run is made stale by a newer commit. A push to main or a merge-queue
  // run that is cancelled leaves no coverage report for the base commit, and the
  // docs-only path re-uses that report.
  test("only pull request runs are cancelled by a newer run, never a main push or a merge group", () => {
    const concurrency = (workflow as unknown as { concurrency: { group: string; "cancel-in-progress": string } }).concurrency;
    expect(concurrency["cancel-in-progress"]).toBe("${{ github.event_name == 'pull_request' }}");
    // GitHub replaces a pending run of a shared group even without cancel-in-progress,
    // so a push or merge group (no pull_request number) takes its own run_id group.
    expect(concurrency.group).toBe("tests-${{ github.event.pull_request.number || github.run_id }}");
  });
  test("a slice runs even when the plan failed and its first step fails it", () => {
    expect(slices.needs).toBe("unit-plan");
    expect(slices.if).toContain("always() && ");
    const first = slices.steps[0];
    expect(first.name).toBe("Require a successful plan");
    expect(first.if).toBeUndefined();
    expect(first.env?.PLAN_RESULT).toBe("${{ needs.unit-plan.result }}");
    expect(first.run).toMatch(/if \[ "\$PLAN_RESULT" != "success" \]; then[\s\S]*exit 1/);
    expect(first.run).toMatch(/full\|docs-only\) ;;[\s\S]*exit 1/);
  });

  test("only STEPS are skipped for docs-only: no path filter, and only a queue re-use on main skips the slice job", () => {
    const triggers = (parseYaml(fs.readFileSync(path.resolve(__dirname, "..", ".github", "workflows", "test.yml"), "utf8")) as { on: Record<string, Record<string, unknown> | null> }).on;
    for (const event of ["push", "pull_request"]) {
      expect(Object.keys(triggers[event] ?? {}), event).not.toEqual(expect.arrayContaining(["paths"]));
      expect(Object.keys(triggers[event] ?? {}), event).not.toEqual(expect.arrayContaining(["paths-ignore"]));
    }
    expect(aggregator.if).toBe("always()");
    // A failed plan has an empty mode, so its slices still run and fail.
    expect(slices.if).toBe("always() && !(github.event_name == 'push' && github.ref == 'refs/heads/main' && needs.unit-plan.outputs.mode == 'queue-reuse')");
    for (const job of [slices, aggregator]) {
      expect(job.env?.PLAN_MODE).toBe("${{ needs.unit-plan.outputs.mode }}");
    }
    const run = step(slices, "Run unit + integration tests with coverage");
    expect(run.if).toBe(docsOnlyGuard);
    expect(step(slices, "Upload coverage maps").if).toBe(docsOnlyGuard);
    // The aggregator installs, merges and measures only when slices ran tests.
    for (const name of ["Download coverage maps", "Merge coverage from every slice", "Install dependencies", "Use Node.js"]) {
      expect(step(aggregator, name).if, name).toBe(MERGES);
    }
    // A change under apps/ or packages/ always runs the full suite (affectedSelection.test.ts), so an affected run
    // keeps the base report's mobile and shared records.
    for (const name of ["Mobile coverage for Sonar", "Shared coverage for Sonar"]) {
      expect(step(aggregator, name).if, name).toBe("env.PLAN_MODE == 'full'");
    }
    expect(aggregator.steps.filter((s) => s.uses?.startsWith("pnpm/action-setup@")).map((s) => s.if)).toEqual([MERGES]);
  });

  test("there is no impacted mode, no selection input and no schedule or manual trigger in Tests", () => {
    const raw = fs.readFileSync(path.resolve(__dirname, "..", ".github", "workflows", "test.yml"), "utf8");
    expect(raw).not.toMatch(/impacted|AUTOFLOW_COVERAGE_SELECTION|unit-selection|workflow_call|notify-nightly/);
    const triggers = (parseYaml(raw) as { on: Record<string, unknown> }).on;
    expect(Object.keys(triggers).sort()).toEqual(["merge_group", "pull_request", "push"]);
  });

  test("the plan runs the selector on every event, with Node only and no install", () => {
    expect(plan.permissions).toEqual({ contents: "read", actions: "read" });
    const select = step(plan, "Select the unit tests to run");
    expect(select.run).toContain('--event "$GITHUB_EVENT_NAME"');
    expect(select.if).toBeUndefined();
    expect(plan.steps.some((candidate) => /pnpm/.test(`${candidate.run ?? ""}${candidate.uses ?? ""}`))).toBe(false);
  });
  const reused = "env.PLAN_MODE == 'docs-only' || env.PLAN_MODE == 'queue-reuse'";
  const DOWNLOAD = "Re-use another run's coverage report (docs-only)";
  const STAMP = "Re-stamp the re-used coverage for this run (docs-only, queue-reuse)";

  const QUEUED = "Download the queue run's coverage report by artifact id (queue-reuse)";
  const ADMIT = "Require a looked-up queue artifact before download (queue-reuse)";

  test("docs-only and queue-reuse re-use another run's coverage and re-stamp it for this run", () => {
    const reuse = step(aggregator, DOWNLOAD);
    expect(reuse.if).toBe("env.PLAN_MODE == 'docs-only'");
    expect(reuse.with?.name).toBe("coverage-report");
    expect(reuse.with?.["run-id"]).toBe("${{ needs.unit-plan.outputs.base_run_id }}");
    const queued = step(aggregator, QUEUED);
    expect(queued.if).toBe("env.PLAN_MODE == 'queue-reuse'");
    expect(queued.with).toEqual({
      "artifact-ids": "${{ needs.unit-plan.outputs.base_artifact_id }}",
      path: "coverage",
      "merge-multiple": true,
      "github-token": "${{ github.token }}",
      "run-id": "${{ needs.unit-plan.outputs.base_run_id }}",
    });
    expect(queued.uses).toBe(reuse.uses);
    for (const output of ["base_artifact_id", "base_attempt"]) {
      expect((plan as unknown as { outputs: Record<string, string> }).outputs[output]).toBe(`\${{ steps.select.outputs.${output} }}`);
    }
    expect(aggregator.permissions?.actions).toBe("read");
    const stamp = step(aggregator, STAMP);
    expect(stamp.env?.BASE_ATTEMPT).toBe("${{ needs.unit-plan.outputs.base_attempt }}");
    expect(stamp.run).toContain('scripts/ci/restampReusedCoverage.mjs coverage "$BASE_SHA" "$BASE_RUN_ID" "$PLAN_MODE" "$BASE_ATTEMPT"');
    expect(step(aggregator, "Record the tested merge for trusted Sonar").if).toContain("env.PLAN_MODE == 'full'");
    expect(step(aggregator, "Upload coverage report").if).toContain("steps.slices.outcome == 'success'");
  });

  test("the re-stamp runs on the pinned Node, and only a successful re-stamp is uploaded", () => {
    const node = step(aggregator, "Use Node.js (re-used coverage, no package cache)");
    expect(node.if).toBe(reused);
    expect(node.with?.["node-version"]).toBe("22.21.1");
    expect(node.with?.cache).toBeUndefined();
    expect(step(aggregator, STAMP).id).toBe("restamp");
    const upload = step(aggregator, "Upload coverage report");
    expect(upload.if).toBe("always() && steps.slices.outcome == 'success' && (env.PLAN_MODE == 'full' || steps.restamp.outcome == 'success' || steps.overlay.outcome == 'success')");
  });

  test("the banner never says Full suite for a failed plan or an unknown mode", () => {
    const banner = step(aggregator, "State which tests this run covered");
    expect(banner.env?.PLAN_RESULT).toBe("${{ needs.unit-plan.result }}");
    const run = banner.run ?? "";
    expect(run).toMatch(/if \[ "\$PLAN_RESULT" != "success" \]; then[\s\S]*concluded[\s\S]*exit 0[\s\S]*fi/);
    expect(run).toMatch(/full\)\s+echo "Full suite\."/);
    expect(run).toMatch(/\*\)\s+echo "The plan produced no valid mode/);
  });

  test("the Sonar merge writes only the reports something reads", () => {
    const reporters = step(aggregator, "Merge coverage from every slice").env?.AUTOFLOW_COVERAGE_MERGE_REPORTERS ?? "";
    expect(reporters.split(",")).toEqual(["lcov", "json-summary", "text-summary"]);
  });

  test("the provenance and the step summary say which tests this run covered", () => {
    const manifest = step(aggregator, "Record the tested merge for trusted Sonar");
    expect(manifest.run ?? "").toContain("mode: process.env.PLAN_MODE");
    expect(manifest.run ?? "").toContain("reusedFromSha: null");
    const banner = step(aggregator, "State which tests this run covered");
    expect(banner.if).toBe("always()");
    expect(banner.run ?? "").toContain("GITHUB_STEP_SUMMARY");
    expect(banner.run ?? "").toContain("no unit test ran");
    expect(banner.run ?? "").toMatch(/queue-reuse\)\s+echo "[^\n]*no unit test slice ran in this run[^\n]*merge-queue run \$\{BASE_RUN_ID\}[^\n]*\$\{RUNS_URL\}\/\$\{BASE_RUN_ID\}/);
  });

  /** Runs one workflow step's script under bash and returns its status and job summary. */
  function runStep(script: string, env: Record<string, string>) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "workflow-step-"));
    try {
      fs.writeFileSync(path.join(work, "step.sh"), script);
      // The runner creates the summary file before a step starts.
      const summary = path.join(work, "summary.md");
      fs.writeFileSync(summary, "");
      const result = spawnSync(BASH, ["-e", "step.sh"], { cwd: work, encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: "summary.md", ...env } });
      return { status: result.status, summary: fs.readFileSync(summary, "utf8") };
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  }

  test("an artifact id, run id or attempt that is not a positive integer stops the queue download", () => {
    const admit = step(aggregator, ADMIT);
    expect(admit.if).toBe("env.PLAN_MODE == 'queue-reuse'");
    const names = aggregator.steps.map((candidate) => candidate.name);
    expect(names.indexOf(ADMIT)).toBeLessThan(names.indexOf(QUEUED));
    const good = { ARTIFACT_ID: "555", RUN_ID: "77", ATTEMPT: "1" };
    expect(runStep(admit.run as string, good).status).toBe(0);
    for (const field of Object.keys(good)) {
      for (const value of ["", "0", "5,6"]) {
        expect(runStep(admit.run as string, { ...good, [field]: value }).status, `${field}=${value}`).toBe(1);
      }
    }
  });

  test.each(["docs-only", "queue-reuse"])("the %s summary claims a re-stamp only when that step succeeded", (mode) => {
    const banner = step(aggregator, "State which tests this run covered");
    expect(banner.env?.RESTAMP_OUTCOME).toBe("${{ steps.restamp.outcome }}");
    const say = (outcome: string) => runStep(banner.run as string, { PLAN_RESULT: "success", PLAN_MODE: mode, RESTAMP_OUTCOME: outcome }).summary;
    expect(say("success")).toContain("was re-stamped");
    for (const outcome of ["failure", "skipped", ""]) {
      expect(say(outcome), outcome).not.toContain("was re-stamped");
      expect(say(outcome), outcome).toContain("NOT re-stamped");
    }
  }, 60_000);

  test("every required check name other than the slices is unchanged and still a job of this workflow", () => {
    for (const job of ["unit-and-integration", "type-check", "convex-backend", "lint", "secret-scan", "dealer-worker", "production-build", "mobile-and-shared", "dependency-audit"]) {
      expect(workflow.jobs[job], job).toBeDefined();
      expect(workflow.jobs[job].name, job).toBeUndefined();
    }
  });
});

describe("a pull request's slices stop after a failed lint or type-check (ADR 2026-12-23)", () => {
  test("the step sits after checkout and before any install, and asks only on a pull request", () => {
    const names = slices.steps.map((candidate) => candidate.name ?? candidate.uses?.split("@")[0]);
    expect(names.slice(0, 4)).toEqual(["Require a successful plan", "actions/checkout", STOP_STEP, "pnpm/action-setup"]);
    // Exact: a merge group and a push to main must run every test.
    expect(step(slices, STOP_STEP)).toEqual({
      name: STOP_STEP,
      if: "github.event_name == 'pull_request' && env.PLAN_MODE != 'docs-only'",
      run: "node scripts/ci/stopAfterFailedCheck.mjs",
      env: { GH_TOKEN: "${{ github.token }}" },
    });
  });

  test("the slice job only reads, and no job of this workflow can write", () => {
    expect(slices.permissions).toEqual({ contents: "read", actions: "read" });
    // A job without its own block inherits the workflow's. Matching the text also catches `write-all`.
    expect(workflow.permissions).toEqual({ contents: "read" });
    for (const [id, job] of Object.entries(workflow.jobs)) {
      expect(JSON.stringify(job.permissions ?? {}), id).not.toContain("write");
    }
    expect(slices.needs).toBe("unit-plan");
  });
});

describe("a push to main re-uses the merge queue's result (ADR 2026-12-23)", () => {
  test("the queue lookup, the planner, the runner and the matrix agree on the slice count", () => {
    expect([SLICE_COUNT, FULL_SLICE_COUNT, MAX_SLICES]).toEqual([fullMatrix.length, fullMatrix.length, fullMatrix.length]);
  });

  // The aggregator's first step, extracted from test.yml and executed under bash once per row.
  const events = ["push", "pull_request", "merge_group"];
  const refs = ["refs/heads/main", "refs/heads/feature"];
  const modes = ["full", "docs-only", "queue-reuse", "", "affected"];
  const plans = ["success", "failure"];
  const sliceResults = ["success", "failure", "cancelled", "skipped"];
  const rows = events.flatMap((event) =>
    refs.flatMap((ref) =>
      modes.flatMap((mode) => plans.flatMap((plan) => sliceResults.map((slice) => [event, ref, mode, plan, slice]))),
    ),
  );

  test("it accepts skipped slices only for a queue re-use on a push to main, and success otherwise", () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "aggregator-step-"));
    try {
      fs.writeFileSync(path.join(work, "step.sh"), aggregator.steps[0].run as string);
      const script = rows
        .map(([event, ref, mode, plan, slice]) =>
          `( export GITHUB_EVENT_NAME='${event}' GITHUB_REF='${ref}' PLAN_MODE='${mode}' PLAN_RESULT='${plan}' SLICES_RESULT='${slice}'; bash -e step.sh ) >/dev/null 2>&1; echo $?`,
        )
        .join("\n");
      fs.writeFileSync(path.join(work, "table.sh"), script);
      const result = spawnSync(BASH, ["table.sh"], { cwd: work, encoding: "utf8" });
      const statuses = result.stdout.trim().split("\n");
      expect(statuses).toHaveLength(rows.length);
      const accepted = rows.filter((_row, index) => statuses[index] === "0");
      const expected = rows.filter(([event, ref, mode, plan, slice]) => {
        if (plan !== "success") return false;
        if (mode === "queue-reuse") return slice === "skipped" && event === "push" && ref === "refs/heads/main";
        if (mode === "affected" && event !== "pull_request") return false;
        return (mode === "full" || mode === "docs-only" || mode === "affected") && slice === "success";
      });
      expect(accepted).toEqual(expected);
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  }, 120_000);
});
