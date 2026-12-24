/**
 * SCRUM-1149: how test.yml wires the AUTOFLOW_AFFECTED_UNIT_TESTS switch. Only
 * the mode `affected` reduces the unit jobs, only for a pull request, and the
 * shadow check is not something any other job waits for.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { parse as parseYaml } from "yaml";

type Step = { name?: string; if?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown> };
type Job = { needs?: string | string[]; if?: string; permissions?: Record<string, string>; steps: Step[]; outputs?: Record<string, string>; ["timeout-minutes"]?: number };

const WORKFLOWS = path.resolve(__dirname, "..", "..", ".github", "workflows");
const workflow = parseYaml(fs.readFileSync(path.join(WORKFLOWS, "test.yml"), "utf8")) as { jobs: Record<string, Job> };
const plan = workflow.jobs["unit-plan"];
const check = workflow.jobs["affected-shadow-check"];
const step = (job: Job, name: string) => {
  const found = job.steps.find((s) => s.name === name);
  if (!found) throw new Error(`no step named ${name}`);
  return found;
};

describe("unit-plan reads the switch", () => {
  const select = step(plan, "Select the unit tests to run");

  test("the repository variable reaches the selector through env, never through the shell command", () => {
    expect(select.env?.AUTOFLOW_AFFECTED_UNIT_TESTS).toBe("${{ vars.AUTOFLOW_AFFECTED_UNIT_TESTS }}");
    expect(select.run).not.toContain("vars.");
    expect(select.run).not.toContain("${{");
  });

  test("it exposes the parsed switch as a job output and uploads the plan file as an artifact named unit-plan", () => {
    expect(plan.outputs?.affected_switch).toBe("${{ steps.select.outputs.affected_switch }}");
    const upload = step(plan, "Upload the unit plan");
    // Shadow and on only, and best effort: with the variable unset the step is skipped, and an artifact-service
    // failure can never fail unit-plan (every slice and the required unit-and-integration check wait for it).
    expect(upload.if).toBe("always() && (steps.select.outputs.affected_switch == 'shadow' || steps.select.outputs.affected_switch == 'on')");
    expect((upload as Step & { "continue-on-error"?: boolean })["continue-on-error"]).toBe(true);
    // A stall is cut at 2 minutes (GitHub: steps[*].timeout-minutes kills the step; continue-on-error absorbs it),
    // so it can never reach the job's own timeout, which would cancel unit-plan.
    const minutes = (upload as Step & { "timeout-minutes"?: number })["timeout-minutes"];
    expect(minutes).toBe(2);
    expect(minutes).toBeLessThan(plan["timeout-minutes"] ?? 0);
    expect(upload.uses).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/);
    expect(upload.with).toMatchObject({ name: "unit-plan", path: "unit-plan.json\nunit-plan.affected.json\n" });
  });

  test("the shadow work in the selector step is bounded far below the job timeout", async () => {
    const { SHADOW_BUDGET_MS } = await import("./affectedPlan.mjs");
    const { SHADOW_CHILD_TIMEOUT_MS } = await import("./selectUnitTests.mjs");
    const jobMs = (plan["timeout-minutes"] ?? 0) * 60_000;
    // The child process is killed at SHADOW_CHILD_TIMEOUT_MS whatever it is doing, even in a synchronous loop.
    expect(SHADOW_CHILD_TIMEOUT_MS).toBeLessThanOrEqual(60_000);
    expect(SHADOW_BUDGET_MS).toBeGreaterThan(0);
    expect(SHADOW_CHILD_TIMEOUT_MS).toBeLessThan(jobMs / 10);
  });

  test("the job still has no install and no write permission", () => {
    expect(plan.steps.some((s) => /pnpm/.test(`${s.uses ?? ""}${s.run ?? ""}`))).toBe(false);
    expect(plan.permissions).toEqual({ contents: "read", actions: "read" });
  });

  test("the variable is read nowhere else in the repository's workflows", () => {
    const readers = fs.readdirSync(WORKFLOWS).filter((f) => /\.ya?ml$/.test(f) && fs.readFileSync(path.join(WORKFLOWS, f), "utf8").includes("AUTOFLOW_AFFECTED_UNIT_TESTS"));
    expect(readers).toEqual(["test.yml"]);
  });
});

const sliceJob = workflow.jobs["unit-and-integration-slice"];
const aggregator = workflow.jobs["unit-and-integration"];
const BASH = process.platform === "win32" ? "C:\\Program Files\\Git\\bin\\bash.exe" : "bash";
const COUNT = "${{ needs.unit-plan.outputs.slice_count || '24' }}";
const SELECTION = "${{ env.PLAN_MODE == 'affected' && 'affected-selection/unit-plan.selection.json' || '' }}";
const IN_AFFECTED = "env.PLAN_MODE == 'affected'";

/** Runs one workflow step's script under bash and returns its status, output and job summary. */
function runStep(script: string, env: Record<string, string>) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "affected-step-"));
  try {
    fs.writeFileSync(path.join(work, "step.sh"), script);
    const summary = path.join(work, "summary.md");
    fs.writeFileSync(summary, "");
    const result = spawnSync(BASH, ["-e", "step.sh"], { cwd: work, encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: "summary.md", ...env } });
    return { status: result.status, output: result.stdout, summary: fs.readFileSync(summary, "utf8") };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

describe("the unit jobs accept a reduced plan only for a pull request", () => {
  const passing = { PLAN_RESULT: "success", PLAN_MODE: "affected", SLICES_RESULT: "success", GITHUB_REF: "refs/pull/1/merge" };

  test.each([["slice", sliceJob], ["aggregator", aggregator]] as const)("the %s guard", (_name, job) => {
    const status = (over: Record<string, string>) => runStep(job.steps[0].run as string, { ...passing, GITHUB_EVENT_NAME: "pull_request", ...over }).status;
    expect(status({})).toBe(0);
    expect(status({ GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/main" })).toBe(1);
    expect(status({ GITHUB_EVENT_NAME: "merge_group" })).toBe(1);
    expect(status({ PLAN_RESULT: "failure" })).toBe(1);
    expect(status({ PLAN_MODE: "impacted-only" })).toBe(1);
  }, 60_000);
});

describe("affected mode wiring", () => {
  test("unit-plan hands on the matrix, its size and the test counts", () => {
    for (const name of ["slices", "slice_count", "selected_tests", "total_tests"]) {
      expect(plan.outputs?.[name], name).toBe(`\${{ steps.select.outputs.${name} }}`);
    }
  });

  test("the selection is its own artifact and a failed upload fails the plan", () => {
    const upload = step(plan, "Upload the affected selection") as Step & { "continue-on-error"?: boolean };
    expect(upload.if).toBe("steps.select.outputs.mode == 'affected'");
    expect(upload["continue-on-error"]).toBeUndefined();
    expect(upload.uses).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/);
    expect(upload.with).toMatchObject({ name: "affected-selection", path: "unit-plan.selection.json", "if-no-files-found": "error" });
  });

  test("the matrix and the job name follow the plan, and a plan with no output gives 24 slices", () => {
    const strategy = (sliceJob as Job & { strategy: { matrix: { slice: string } } }).strategy;
    const all = JSON.stringify(Array.from({ length: 24 }, (_, index) => index + 1));
    expect(strategy.matrix.slice).toBe(`\${{ fromJSON(needs.unit-plan.outputs.slices || '${all}') }}`);
    expect((sliceJob as Job & { name: string }).name).toBe(`unit-and-integration slice \${{ matrix.slice }}/${COUNT}`);
    expect(step(sliceJob, "Run unit + integration tests with coverage").env?.AUTOFLOW_COVERAGE_SLICE).toBe(`\${{ matrix.slice }}/${COUNT}`);
  });

  test("every slice and the merge read the selection of this run, in affected mode only", () => {
    for (const [job, name] of [[sliceJob, "Run unit + integration tests with coverage"], [aggregator, "Merge coverage from every slice"]] as const) {
      const download = step(job, "Download the affected selection");
      expect(download.if).toBe(IN_AFFECTED);
      expect(download.uses).toMatch(/^actions\/download-artifact@[0-9a-f]{40}$/);
      expect(download.with).toEqual({ name: "affected-selection", path: "affected-selection" });
      expect((download as Step & { "continue-on-error"?: boolean })["continue-on-error"]).toBeUndefined();
      expect(step(job, name).env?.AUTOFLOW_UNIT_SELECTION).toBe(SELECTION);
      expect(job.steps.indexOf(download)).toBeLessThan(job.steps.indexOf(step(job, name)));
    }
  });

  test("the aggregator checks out the base commit and downloads its report by run id", () => {
    const checkout = aggregator.steps.find((s) => s.uses?.startsWith("actions/checkout@"));
    expect(checkout?.with?.["fetch-depth"]).toBe("${{ env.PLAN_MODE == 'affected' && 2 || 1 }}");
    const download = step(aggregator, "Download the base commit's coverage report");
    expect(download.if).toBe(IN_AFFECTED);
    expect(download.with).toEqual({ name: "coverage-report", path: "coverage-base", "github-token": "${{ github.token }}", "run-id": "${{ needs.unit-plan.outputs.base_run_id }}" });
  });

  test("the overlay runs after the merge and removes the changed-files-only summary", () => {
    const overlay = step(aggregator, "Overlay the affected coverage on the base report") as Step & { id?: string };
    expect(overlay.id).toBe("overlay");
    expect(overlay.if).toBe(IN_AFFECTED);
    expect(overlay.env).toEqual({ BASE_SHA: "${{ needs.unit-plan.outputs.base_sha }}", BASE_RUN_ID: "${{ needs.unit-plan.outputs.base_run_id }}" });
    expect(overlay.run).toContain("set -euo pipefail");
    expect(overlay.run).toContain('node scripts/ci/overlayAffectedCoverage.mjs coverage coverage-base "$BASE_SHA" "$BASE_RUN_ID" affected-selection/unit-plan.selection.json');
    expect(overlay.run).toContain("rm -f coverage/coverage-summary.json");
    const names = aggregator.steps.map((s) => s.name);
    expect(names.indexOf("Merge coverage from every slice")).toBeLessThan(names.indexOf("Overlay the affected coverage on the base report"));
  });

  test("a failed step fails the required check: no step or job of the unit jobs carries on after an error", () => {
    for (const job of [sliceJob, aggregator]) {
      expect(job).not.toHaveProperty("continue-on-error");
      for (const s of job.steps) expect(s, s.name).not.toHaveProperty("continue-on-error");
    }
  });

  test("nothing is recorded or uploaded unless the overlay succeeded", () => {
    // The overlay writes its own provenance; the full-suite record must not replace it.
    expect(step(aggregator, "Record the tested merge for trusted Sonar").if).not.toContain("affected");
    expect(step(aggregator, "Upload coverage report").if).toBe(
      "always() && steps.slices.outcome == 'success' && (env.PLAN_MODE == 'full' || steps.restamp.outcome == 'success' || steps.overlay.outcome == 'success')",
    );
    expect(step(aggregator, "Coverage summary").if).toBe("always() && env.PLAN_MODE != 'affected'");
  });

  test("the step summary says what ran, what was carried over and what was not checked", () => {
    const banner = step(aggregator, "State which tests this run covered");
    expect(banner.env).toMatchObject({
      OVERLAY_OUTCOME: "${{ steps.overlay.outcome }}",
      SELECTED_TESTS: "${{ needs.unit-plan.outputs.selected_tests }}",
      TOTAL_TESTS: "${{ needs.unit-plan.outputs.total_tests }}",
    });
    const say = (outcome: string) =>
      runStep(banner.run as string, { PLAN_RESULT: "success", PLAN_MODE: "affected", OVERLAY_OUTCOME: outcome, SELECTED_TESTS: "7", TOTAL_TESTS: "900", BASE_SHA: "abc", BASE_RUN_ID: "77", RUNS_URL: "u" }).summary;
    const passed = say("success");
    expect(passed).toContain("7 of 900 test files ran");
    expect(passed).toContain("keep the coverage of base commit `abc` (run 77: u/77)");
    expect(passed).toContain("Coverage thresholds were not checked");
    expect(passed).toContain("merge queue runs the full suite");
    expect(passed).not.toContain("Full suite.");
    for (const outcome of ["failure", "skipped", ""]) {
      expect(say(outcome), outcome).toContain("no coverage report was produced");
      expect(say(outcome), outcome).not.toContain("keep the coverage of base commit");
    }
  }, 60_000);
});

describe("affected-shadow-check", () => {
  test("runs only for a same-repository pull request with the switch at shadow or on", () => {
    expect(check.if).toContain("always()");
    expect(check.if).toContain("github.event_name == 'pull_request'");
    expect(check.if).toContain("github.event.pull_request.head.repo.full_name == github.repository");
    expect(check.if).toContain("needs.unit-plan.outputs.affected_switch == 'shadow'");
    expect(check.if).toContain("needs.unit-plan.outputs.affected_switch == 'on'");
    expect(check.if).not.toContain("'off'");
  });

  test("compares only a full run: an affected run is not a shadow comparison", () => {
    expect(check.if).toContain("needs.unit-plan.outputs.mode == 'full'");
  });

  test("waits for the slices and the plan, reads only", () => {
    expect(check.needs).toEqual(["unit-plan", "unit-and-integration-slice"]);
    expect(check.permissions).toEqual({ contents: "read", actions: "read" });
    expect(check["timeout-minutes"]).toBeLessThanOrEqual(10);
  });

  test("downloads the unit-plan artifact and runs the check script on it", () => {
    expect(step(check, "Download the unit plan").with).toMatchObject({ name: "unit-plan" });
    expect(step(check, "Compare the failing test files with the affected selection").run).toBe("node scripts/ci/shadowMissCheck.mjs --plan unit-plan.affected.json");
  });

  test("is NOT something another job needs, so it can never gate a required check by accident", () => {
    for (const [name, job] of Object.entries(workflow.jobs)) {
      const needs = ([] as string[]).concat(job.needs ?? []);
      expect(needs, name).not.toContain("affected-shadow-check");
    }
  });

  test("has job-level continue-on-error: a failed shadow check must not fail the Tests workflow", () => {
    // GitHub: jobs.<job_id>.continue-on-error "Prevents a workflow run from failing when a job fails". The workflow
    // conclusion gates sonar-pr-report.yml, so without this a miss would stop the required Sonar check from posting.
    expect((check as unknown as Record<string, unknown>)["continue-on-error"]).toBe(true);
    const sonar = fs.readFileSync(path.join(WORKFLOWS, "sonar-pr-report.yml"), "utf8");
    expect(sonar).toContain("github.event.workflow_run.conclusion == 'success'");
  });

  test("the job is only checkout, Node, the plan download and the check", () => {
    expect(check.steps.map((s) => s.name ?? s.uses)).toEqual([
      expect.stringMatching(/^actions\/checkout@/),
      "Use Node.js",
      "Download the unit plan",
      "Compare the failing test files with the affected selection",
      "Check the selection against the real tree",
    ]);
  });
});
