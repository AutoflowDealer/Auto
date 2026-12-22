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
}

const workflow = parse(
  readFileSync(
    path.resolve(process.cwd(), ".github/workflows/bombadil-explorer-signed-in.yml"),
    "utf8",
  ),
) as { jobs: { roles: { steps: Step[] } } };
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
