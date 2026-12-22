/**
 * SCRUM-1151 step 3, part 5: the advisory screen verification jobs. Parsed YAML, so a commented-out key is
 * an absent key, and script lines are compared as the commands a shell would run.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { secretReferences } from "./workflowSecretReferences";

type Step = { name?: string; id?: string; uses?: string; if?: string; "continue-on-error"?: boolean; "timeout-minutes"?: number; run?: string; env?: Record<string, string>; with?: Record<string, unknown> };
type Job = {
  needs?: string[];
  if?: string;
  outputs?: Record<string, string>;
  permissions?: Record<string, string>;
  strategy?: unknown;
  env?: unknown;
  "continue-on-error"?: boolean;
  "timeout-minutes"?: number;
  steps: Step[];
};

const { jobs } = parse(
  readFileSync(path.resolve(import.meta.dirname, "../../.github/workflows/browser-attack-swarm.yml"), "utf8"),
) as { jobs: Record<string, Job> };
const planJob = jobs["verify-plan"];
const screens = jobs["verify-screens"];

const label = (step: Step) => step.name ?? step.uses?.split("@")[0] ?? "";
const step = (job: Job, name: string) => {
  const found = (job?.steps ?? []).filter((entry) => label(entry) === name);
  expect(found, name).toHaveLength(1);
  return found[0];
};
const commands = (entry: Step) =>
  (entry.run ?? "").split("\n").map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("#"));
const NO_SECRETS = { names: [], dynamic: false, inherits: false };
const holdsSecret = (value: unknown) => {
  const found = secretReferences(value);
  return found.dynamic || found.names.length > 0 || /github\.token/.test(String(value));
};
/** The names of a step's variables that carry a secret or the job token. */
const secretsOf = (entry: Step) =>
  Object.entries({ ...entry.env, ...entry.with })
    .filter(([, value]) => holdsSecret(value))
    .map(([name]) => name);
/** Everything of a step but its variables, which must reach no secret. */
const outsideVariables = (entry: Step) => secretReferences({ ...entry, env: undefined, with: undefined });
const DRIVE = "Drive the planned screens against the exact candidate";

const PREPARATION = [
  "Checkout trusted browser controller from immutable workflow revision",
  "pnpm/action-setup",
  "Use Node.js",
  "Install trusted controller dependencies",
  "Fetch the two commits the plan compares, as git objects",
  "Plan the screens this change selects",
];
const SAME_REPOSITORY_PR =
  "needs.prepare.result == 'success' && github.event.workflow_run.event == 'pull_request' && " +
  "github.event.workflow_run.head_repository.full_name == github.repository";

describe("advisory screen verification", () => {
  it.each(["verify-plan", "verify-screens"])("%s does not fail the run by failing, and nothing waits for it", (name) => {
    expect(jobs[name]["continue-on-error"]).toBe(true);
    expect(jobs[name].permissions).toEqual({ contents: "read" });
    expect(jobs[name].env).toBeUndefined();
    const waiting = Object.entries(jobs).filter(([, job]) => [job.needs ?? []].flat().includes(name));
    expect(waiting.map(([id]) => id)).toEqual(name === "verify-plan" ? ["verify-screens"] : []);
  });

  it("plans in a job that holds no secret at all", () => {
    expect(planJob.needs).toEqual(["prepare"]);
    expect(planJob.if).toBe(SAME_REPOSITORY_PR);
    expect(planJob.outputs).toEqual({ scope: "${{ steps.plan.outputs.scope }}" });
    expect(planJob.steps.map(label)).toEqual(PREPARATION);
    expect(secretReferences(planJob)).toEqual(NO_SECRETS);
    expect(planJob.steps.flatMap(secretsOf)).toEqual([]);
  });

  it("fetches the two commits by full id and plans them with main's code", () => {
    const ids = { BASE_SHA: "${{ needs.prepare.outputs.base_sha }}", TESTED_SHA: "${{ needs.prepare.outputs.tested_sha }}" };
    for (const job of [planJob, screens]) {
      const fetch = step(job, "Fetch the two commits the plan compares, as git objects");
      expect(fetch.env).toEqual(ids);
      expect(commands(fetch)).toEqual([
        "set -euo pipefail",
        'for sha in "$BASE_SHA" "$TESTED_SHA"; do',
        '[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "Not a full commit id." >&2; exit 1; }',
        "done",
        'git fetch --no-tags --no-recurse-submodules --depth=1 origin "$BASE_SHA" "$TESTED_SHA"',
      ]);
      const plan = step(job, "Plan the screens this change selects");
      expect(plan.env).toEqual(ids);
      expect(commands(plan)).toEqual([
        "set -euo pipefail",
        'node scripts/verify/cli.mjs plan --base "$BASE_SHA" --head "$TESTED_SHA" > "$RUNNER_TEMP/verify-plan.json"',
        `scope="$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).scope' "$RUNNER_TEMP/verify-plan.json")"`,
        'echo "scope=$scope" >> "$GITHUB_OUTPUT"',
        'echo "Screen verification scope: $scope" >> "$GITHUB_STEP_SUMMARY"',
      ]);
    }
  });

  it("starts no backend, seed or sign-in unless the plan selects a screen", () => {
    expect(screens.needs).toEqual(["prepare", "candidate-build", "candidate-source", "verify-plan"]);
    expect(screens.if).toBe(
      "needs.prepare.result == 'success' && needs.candidate-build.result == 'success' && " +
        "(needs.verify-plan.outputs.scope == 'SELECTED' || needs.verify-plan.outputs.scope == 'ALL') && " +
        "github.event.workflow_run.event == 'pull_request' && " +
        "github.event.workflow_run.head_repository.full_name == github.repository",
    );
  });

  it("signs in before the candidate starts and checks the backend after the run", () => {
    expect(screens.steps.map(label)).toEqual([
      ...PREPARATION,
      "Install trusted Chromium",
      "Download exact candidate source data",
      "Extract candidate data outside trusted code",
      "Refuse a superseded PR head before starting the local Convex backend",
      "Start the local Convex backend",
      "Set and verify the local backend environment allowlist before candidate execution",
      "Stage exact candidate backend as data",
      "Audit staged backend inputs without credentials",
      "Deploy staged candidate backend with trusted Convex CLI",
      "Mint the disposable-preview marker with the trusted CLI",
      "Seed and assert the QA dealership from trusted main",
      "Resolve test-only Clerk public JWT verification key",
      "Download immutable exact-SHA candidate build",
      "Independently verify exact-SHA candidate build",
      "Assert the seeded local backend",
      "Authenticate E2E seats on trusted main frontend",
      "Start verified exact-SHA candidate frontend artifact",
      "Start trusted browser egress proxy",
      "Prove browser egress containment before authenticated traffic",
      "Refuse a superseded PR head before attacking",
      "Drive the planned screens against the exact candidate",
      "Stop isolated candidate frontend",
      "Verify the local backend was not changed during the run",
      "Stop the local Convex backend",
      "Seal the screen evidence and keep only what may be published",
      "Upload screen verification evidence",
      "Fail the job unless the screens passed",
    ]);
    // Candidate code is only reachable through these steps and runs nowhere else.
    expect(screens.steps.filter((entry) => entry.if).map((entry) => [label(entry), entry.if])).toEqual([
      ["Checkout trusted browser controller from immutable workflow revision",
        "${{ github.event.workflow_run.head_repository.full_name == github.repository }}"],
      ["Stop isolated candidate frontend", "always()"],
      ["Stop the local Convex backend", "always()"],
      ["Seal the screen evidence and keep only what may be published", "always()"],
      ["Upload screen verification evidence", "always()"],
      ["Fail the job unless the screens passed", "steps.drive.outcome == 'failure'"],
    ]);
  });

  it("checks the backend and publishes after every verdict, and is red unless the screens passed", () => {
    // Only the drive may continue after failing, so `success()` still holds for the backend check after
    // any verdict, and `job.status` tells the publisher whether anything else failed.
    expect(screens.steps.filter((entry) => entry["continue-on-error"]).map(label)).toEqual([DRIVE]);
    expect(step(screens, DRIVE).id).toBe("drive");
    expect(step(screens, "Verify the local backend was not changed during the run").if).toBeUndefined();
    const last = step(screens, "Fail the job unless the screens passed");
    expect(screens.steps.at(-1)).toBe(last);
    expect(commands(last)).toEqual(["exit 1"]);
  });

  it("hands each step only the secrets it needs", () => {
    const holders = screens.steps.filter((entry) => secretsOf(entry).length > 0).map((entry) => [label(entry), secretsOf(entry)]);
    const seats = ["CLERK_SECRET_KEY", "E2E_LOGIN_USER", "E2E_APPROVER_USER"];
    expect(holders).toEqual([
      ["Refuse a superseded PR head before starting the local Convex backend", ["GITHUB_TOKEN"]],
      ["Set and verify the local backend environment allowlist before candidate execution", ["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"]],
      ["Mint the disposable-preview marker with the trusted CLI", ["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"]],
      ["Seed and assert the QA dealership from trusted main", seats],
      ["Resolve test-only Clerk public JWT verification key", ["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "CLERK_SECRET_KEY", "E2E_LOGIN_USER"]],
      ["Assert the seeded local backend", seats],
      ["Authenticate E2E seats on trusted main frontend", [
        "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "CLERK_SECRET_KEY", "E2E_LOGIN_USER", "E2E_LOGIN_PASSWORD",
        "E2E_LOGIN_VERIFICATION_CODE", "E2E_APPROVER_USER", "E2E_APPROVER_PASSWORD",
      ]],
      // The publishable key is public; no step that runs the candidate gets any other.
      ["Start verified exact-SHA candidate frontend artifact", ["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"]],
      ["Start trusted browser egress proxy", ["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"]],
      ["Refuse a superseded PR head before attacking", ["GITHUB_TOKEN"]],
      ["Drive the planned screens against the exact candidate", seats],
      ["Verify the local backend was not changed during the run", ["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"]],
    ]);
    for (const entry of screens.steps) expect(outsideVariables(entry), label(entry)).toEqual(NO_SECRETS);
    // The shared steps are the role audit's own, not copies that could drift.
    const shared = screens.steps.filter((entry) => jobs["role-proof"].steps.some((other) => label(other) === label(entry)));
    for (const entry of shared.filter((candidate) => !label(candidate).startsWith("Upload"))) {
      expect(entry).toEqual(step(jobs["role-proof"], label(entry)));
    }
  });

  it("drives with the tested commit and no password", () => {
    const drive = step(screens, DRIVE);
    expect(drive.env).toEqual({
      CI: true,
      AUTOFLOW_LOCAL_CONVEX_CI: "1",
      BROWSER_EGRESS_REQUIRED: "1",
      PLAYWRIGHT_SKIP_WEBSERVER: "1",
      PLAYWRIGHT_BASE_URL: "http://localhost:3000",
      NEXT_PUBLIC_CONVEX_URL: "${{ needs.prepare.outputs.convex_cloud_url }}",
      VERIFY_TESTED_SHA: "${{ needs.prepare.outputs.tested_sha }}",
      CLERK_SECRET_KEY: "${{ secrets.CLERK_SECRET_KEY }}",
      E2E_LOGIN_USER: "${{ secrets.E2E_LOGIN_USER }}",
      E2E_APPROVER_USER: "${{ secrets.E2E_APPROVER_USER }}",
    });
    // The verdict it prints is preliminary: only the publisher, after the backend check, prints one.
    expect(commands(drive)).toEqual([
      'node scripts/verify/cli.mjs run --plan "$RUNNER_TEMP/verify-plan.json" --out "$RUNNER_TEMP/verify-run" > "$RUNNER_TEMP/verify-drive.json"',
    ]);
    expect(screens.strategy).toEqual({ matrix: { worker_index: ["verify"] } });
  });

  // A job that reaches its limit is cancelled, which continue-on-error does not absorb and the consumers of
  // this run refuse. A step that reaches its limit only fails.
  it.each([
    { name: "verify-plan", limit: 30, steps: { "Install trusted controller dependencies": 15 } },
    { name: "verify-screens", limit: 75, steps: { "Install trusted controller dependencies": 15, "Install trusted Chromium": 30, [DRIVE]: 15 } },
  ])("$name stops at a step's limit long before the job's", ({ name, limit, steps }) => {
    const limited = jobs[name].steps.filter((entry) => entry["timeout-minutes"] !== undefined);
    expect(Object.fromEntries(limited.map((entry) => [label(entry), entry["timeout-minutes"]]))).toEqual(steps);
    expect(jobs[name]["timeout-minutes"]).toBe(limit);
    const stepped = limited.reduce((sum, entry) => sum + (entry["timeout-minutes"] ?? 0), 0);
    expect(jobs[name]["timeout-minutes"]).toBeGreaterThanOrEqual(stepped + 15);
  });

  it("uploads the verdict and the sealed archive, and nothing else", () => {
    const seal = step(screens, "Seal the screen evidence and keep only what may be published");
    // The run's identity comes from the workflow, never from the run folder.
    expect(seal.env).toEqual({
      VERIFY_JOB_STATUS: "${{ job.status }}",
      VERIFY_DRIVE_OUTCOME: "${{ steps.drive.outcome }}",
      VERIFY_PR_NUMBER: "${{ needs.prepare.outputs.pr_number }}",
      VERIFY_PR_HEAD: "${{ needs.prepare.outputs.head_sha }}",
      VERIFY_TESTED_SHA: "${{ needs.prepare.outputs.tested_sha }}",
    });
    expect(commands(seal)).toEqual(['node scripts/verify/publish.mjs "$RUNNER_TEMP/verify-run" "$RUNNER_TEMP/verify-public"']);
    const uploads = screens.steps.filter((entry) => entry.uses?.startsWith("actions/upload-artifact@"));
    expect(uploads.map((entry) => entry.with)).toEqual([{
      name: "trusted-verify-screens-${{ github.run_id }}-${{ github.run_attempt }}",
      path: "${{ runner.temp }}/verify-public/verdict.json\n${{ runner.temp }}/verify-public/evidence.tar.gpg\n",
      "if-no-files-found": "warn",
      "retention-days": 14,
    }]);
  });
});
