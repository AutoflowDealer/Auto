// SCRUM-1177: the repository is public, so the signed-in explorer workflow may
// publish only the verdict: no run log, trace, browser log or raw command output.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  with?: { path?: string };
  env?: Record<string, string>;
}

const workflow = parse(
  readFileSync(
    path.resolve(process.cwd(), ".github/workflows/bombadil-explorer-signed-in.yml"),
    "utf8",
  ),
) as {
  on: Record<string, unknown>;
  concurrency: { "cancel-in-progress": boolean };
  jobs: { roles: { if: string; strategy: { "max-parallel": number }; steps: Step[] } };
};
const steps = workflow.jobs.roles.steps;
const runOf = (name: string) => steps.find((step) => step.name === name)?.run ?? "";

describe("signed-in explorer workflow: what it publishes", () => {
  it("uploads verdict.json and nothing else", () => {
    const uploads = steps.filter((step) => step.uses?.startsWith("actions/upload-artifact@"));
    expect(uploads.map((step) => step.with?.path?.trim().split("\n"))).toEqual([
      ["test-results/bombadil-signed-in/verdict.json"],
    ]);
  });

  it("keeps the sign-in output on the runner and prints only its exit code", () => {
    const run = runOf("Sign the role seat in through the Clerk UI");
    expect(run).toContain('> "$RUNNER_TEMP/sign-in.log" 2>&1');
    expect(run).toContain("sign-in failed with exit code");
    expect(run).not.toContain("cat ");
  });

  it("never prints the app log to the job log", () => {
    const run = runOf("Build and start the app");
    expect(run).not.toContain("cat app.log");
    expect(run).toContain("wc -l < app.log");
  });

  it("keeps the seat identities the bootstrap prints off the job log", () => {
    expect(runOf("Seed the QA dealership on the local backend")).toContain(
      '> "$RUNNER_TEMP/seed.log"',
    );
    const setRole = runOf("Set exact product role templates on the local backend");
    expect(setRole.match(/> "\$RUNNER_TEMP\/set-role\.log"/g)).toHaveLength(1);
  });
});

// SCRUM-1178: the two seeded deals the explorer starts on.
describe("signed-in explorer workflow: the deal seed", () => {
  const SEED = "Seed one cash and one financed deal on the local backend";
  const BOOTSTRAP = "Seed the QA dealership on the local backend";
  const names = steps.map((step) => step.name);
  const stepNamed = (name: string) => steps.find((step) => step.name === name);

  it("seeds after the bootstrap and before the approver seat changes role", () => {
    const at = names.indexOf(SEED);
    expect(at).toBeGreaterThan(-1);
    expect(at).toBe(names.indexOf(BOOTSTRAP) + 1);
    expect(at).toBe(names.indexOf("Set exact product role templates on the local backend") - 1);
    expect(stepNamed(SEED)?.env).toEqual(stepNamed(BOOTSTRAP)?.env);
  });

  it("keeps the seed output on the runner, prints only its own last line and fails the job", () => {
    const run = runOf(SEED);
    expect(run).toContain(
      'node scripts/e2eDealSeed.mjs --out "$RUNNER_TEMP/deal-seed.json" > "$RUNNER_TEMP/deal-seed.log" 2>&1 || {',
    );
    expect(run).toContain('echo "seeding the deals failed with exit code $?"');
    expect(run).toContain(`grep '^E2E deal seed failed: ' "$RUNNER_TEMP/deal-seed.log" | tail -n 1`);
    expect(run).toContain("exit 1");
    expect(run).not.toContain("cat ");
  });

  it("never uploads or prints the seed file, and hands it to the explorer", () => {
    for (const step of steps) {
      expect(step.with?.path ?? "").not.toContain("deal-seed");
      expect(step.run ?? "").not.toMatch(/(cat|head|tail|echo)[^\n|]*deal-seed\.json/);
    }
    expect(runOf("Explore the signed-in surface as the role")).toContain(
      '--deals "$RUNNER_TEMP/deal-seed.json"',
    );
  });

  it("gives the explorer eight minutes", () => {
    expect(stepNamed("Explore the signed-in surface as the role")?.env?.BOMBADIL_TIME_LIMIT).toBe("8m");
  });
});

describe("signed-in explorer workflow: when it runs", () => {
  it("runs on pushes to main, nightly and by hand, never for a pull request", () => {
    expect(workflow.on).toEqual({
      push: { branches: ["main"] },
      schedule: [{ cron: "43 3 * * *" }],
      workflow_dispatch: null,
    });
    expect(workflow.jobs.roles.if).toBe("github.ref == 'refs/heads/main'");
  });

  it("lets a started run finish when the next merge lands, so frequent merges still give a verdict", () => {
    expect(workflow.concurrency["cancel-in-progress"]).toBe(false);
  });

  it("holds at most two runners at a time, so an advisory run leaves more of them for the required checks", () => {
    expect(workflow.jobs.roles.strategy["max-parallel"]).toBe(2);
  });
});
