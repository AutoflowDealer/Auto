/**
 * SCRUM-1070: the two workflows that publish and read the live-spec evidence,
 * pinned by structure, and the monitor's comparison step run in a real shell.
 */
import { describe, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parse as parseYaml } from "yaml";

const INSTANCE = "autoflow-selfhosted";
const SHA = "a".repeat(40);
const ATTEMPT = { runId: 100, runAttempt: 2, startedAt: "2026-12-22T09:00:00Z", completedAt: "2026-12-22T11:00:00Z" };

type Step = { "timeout-minutes"?: number; name?: string; id?: string; if?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown>; "continue-on-error"?: boolean };
type Workflow = { jobs: Record<string, { "timeout-minutes"?: number; environment?: string; permissions?: Record<string, string>; "continue-on-error"?: boolean; steps: Step[] }> };
const read = (name: string) => readFileSync(path.resolve(`.github/workflows/${name}`), "utf8");
const named = (steps: Step[], name: string) => {
  const found = steps.filter((s) => s.name === name);
  expect(found, `exactly one step named ${name}`).toHaveLength(1);
  return found[0];
};

describe("deploy-production publishes the evidence without being able to fail the deploy", () => {
  const steps = (parseYaml(read("deploy-production.yml")) as Workflow).jobs.deploy.steps;
  const capture = () => named(steps, "Read back the live function spec (self-hosted)");
  const publish = () => named(steps, "Publish the live function spec");
  const flag = () => named(steps, "Flag missing live evidence");

  test("it runs after the rollout, self-hosted only, and neither step can fail the job", () => {
    const at = (s: Step) => steps.indexOf(s);
    expect(at(capture())).toBeGreaterThan(at(named(steps, "Roll out Social Inbox conversations and verify (self-hosted)")));
    expect(at(publish())).toBeGreaterThan(at(capture()));
    expect(at(flag())).toBeGreaterThan(at(publish()));
    expect(capture().if).toBe("${{ steps.target.outputs.target == 'self-hosted' }}");
    expect(capture()["continue-on-error"]).toBe(true);
    expect(publish().if).toBe("${{ steps.live_spec.outcome == 'success' }}");
    expect(publish()["continue-on-error"]).toBe(true);
  });
  test("both are time-boxed, and the job window keeps a margin over them for cancellation grace", () => {
    expect(capture()["timeout-minutes"]).toBe(3);
    expect(publish()["timeout-minutes"]).toBe(3);
    const job = (parseYaml(read("deploy-production.yml")) as Workflow).jobs.deploy;
    expect(job["timeout-minutes"]).toBe(100);
  });
  test("the capture reads the backend with the release's own key and nothing else", () => {
    expect(capture().id).toBe("live_spec");
    expect(capture().run).toBe("node scripts/contractSkew/liveEvidence.mjs capture live-function-spec.json");
    expect(capture().env).toEqual({
      CONVEX_SELF_HOSTED_URL: "${{ vars.CONVEX_PROD_SELF_HOSTED_URL }}",
      CONVEX_SELF_HOSTED_ADMIN_KEY: "${{ secrets.CONVEX_PROD_SELF_HOSTED_ADMIN_KEY }}",
      CONVEX_PROD_DEPLOYMENT: "${{ vars.CONVEX_PROD_DEPLOYMENT }}",
      RELEASE_SHA: "${{ needs.authorize.outputs.sha }}",
    });
  });
  test("the artifact is the one file, kept for the maximum", () => {
    expect(publish().id).toBe("publish_spec");
    expect(publish().uses).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/);
    expect(publish().with).toEqual({
      name: "production-function-spec-${{ github.run_id }}-${{ github.run_attempt }}",
      path: "live-function-spec.json",
      "retention-days": 90,
      "if-no-files-found": "error",
    });
  });
  test("a failure in either is visible", () => {
    expect(flag().if?.replace(/\s+/g, " ")).toBe(
      "${{ steps.target.outputs.target == 'self-hosted' && (steps.live_spec.outcome != 'success' || steps.publish_spec.outcome != 'success') }}"
    );
    expect(flag().run).toContain("::error::");
  });
});

describe("the contract-skew workflow holds no Convex credential", () => {
  const text = read("contract-skew.yml");
  const job = (parseYaml(text) as Workflow).jobs.detect;

  test("no secret, environment or cloud deployment", () => {
    expect(text).not.toMatch(/secrets\.|CONVEX_PROD_READ_KEY|CONVEX_DEPLOY_KEY|CONVEX_PROD_DEPLOYMENT \}\}/);
    expect(job.environment).toBeUndefined();
    expect(job.permissions).toEqual({ contents: "read", actions: "read" });
  });
  test("the comparison takes the released evidence and nothing else", () => {
    const locate = named(job.steps, "Find the live spec published by the last production release");
    expect(locate.run).toBe("node scripts/contractSkew/liveEvidence.mjs locate live-evidence/live-function-spec.json");
    const download = named(job.steps, "Download that release's live spec");
    expect(download.uses).toMatch(/^actions\/download-artifact@[0-9a-f]{40}$/);
    expect(download.with).toEqual({
      name: "production-function-spec-${{ steps.deployed.outputs.run_id }}-${{ steps.deployed.outputs.run_attempt }}",
      path: "live-evidence",
      "run-id": "${{ steps.deployed.outputs.run_id }}",
      "github-token": "${{ github.token }}",
    });
    const compare = named(job.steps, "Compare the client on main against the deployed backend");
    expect(download.id).toBe("download");
    expect(compare.env).toEqual({
      EXPECTED_INSTANCE: "autoflow-selfhosted",
      DEPLOYED_SHA: "${{ steps.deployed.outputs.sha }}",
      DEPLOY_ATTEMPT: "${{ steps.deployed.outputs.attempt }}",
      DOWNLOAD_OUTCOME: "${{ steps.download.outcome }}",
      GITHUB_TOKEN: "${{ github.token }}",
    });
    expect(compare.run).toContain("--live-evidence live-evidence/live-function-spec.json");
    expect(compare.run).toContain("--expect-deployment");
    expect(compare.run).not.toMatch(/--spec |--allow-workstation/);
  });
});

// On a Windows developer machine a bare `bash` can be the WSL launcher, which has no Node.
const BASH = process.platform === "win32" ? path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe") : "bash";

describe("the comparison step's real shell", { timeout: 60_000 }, () => {
  const steps = (parseYaml(read("contract-skew.yml")) as Workflow).jobs.detect.steps;
  const script = named(steps, "Compare the client on main against the deployed backend").run ?? "";
  const run = (options: { outcome?: string; attempt?: string; cli?: number; recheck?: number }) => {
    const dir = mkdtempSync(path.join(tmpdir(), "skew-step-"));
    mkdirSync(path.join(dir, "live-evidence"));
    writeFileSync(path.join(dir, "live-evidence", "live-function-spec.json"), "{}");
    writeFileSync(
      path.join(dir, "step.sh"),
      [
        // `node` is the only program the step starts: the CLI, then the recheck.
        `comparator() { echo '{"verdict":"SKEW"}' > skew-report.json; echo COMPARATOR-SKEW; echo "::error::COMPARATOR-ANNOTATION" >&2; return ${options.cli ?? 0}; }`,
        `node() { case "$2" in recheck) echo recheck >> calls; return ${options.recheck ?? 0} ;; *) comparator ;; esac; }`,
        script,
      ].join("\n")
    );
    const r = spawnSync(BASH, ["step.sh"], {
      cwd: dir,
      encoding: "utf8",
      timeout: 60_000,
      env: {
        ...process.env,
        GITHUB_OUTPUT: "output",
        EXPECTED_INSTANCE: INSTANCE,
        DEPLOYED_SHA: SHA,
        DEPLOY_ATTEMPT: options.attempt ?? JSON.stringify(ATTEMPT),
        DOWNLOAD_OUTCOME: options.outcome ?? "success",
      },
    });
    return {
      status: r.status,
      output: readFileSync(path.join(dir, "output"), "utf8"),
      kept: existsSync(path.join(dir, "live-evidence", "live-function-spec.json")),
      rechecked: existsSync(path.join(dir, "calls")),
      verdict: JSON.parse(readFileSync(path.join(dir, "skew-report.json"), "utf8")).verdict as string,
      log: r.stdout + r.stderr,
    };
  };

  test("control: a downloaded file is compared and the unchanged answer keeps the verdict", () => {
    const r = run({ cli: 7 });
    expect(r).toMatchObject({ status: 7, output: "code=7\n", kept: true, rechecked: true, verdict: "SKEW" });
    expect(r.log).toContain("COMPARATOR-SKEW");
    expect(r.log).toContain("COMPARATOR-ANNOTATION");
  });
  test.each([0, 7])("a withdrawn exit %i leaves no old verdict in the report or the log", (cli) => {
    const r = run({ cli, recheck: 3 });
    expect([r.status, r.verdict]).toEqual([3, "UNAVAILABLE"]);
    expect(r.log).not.toMatch(/COMPARATOR|PRODUCTION SKEW|Exit 0 -/);
  });
  test.each(["failure", "cancelled", "skipped", ""])("a download that ended %j leaves no evidence to compare", (outcome) => {
    expect(run({ outcome, cli: 3 }).kept).toBe(false);
  });
  test("the locator's recorded refusal survives the skipped download", () => {
    expect(run({ outcome: "skipped", attempt: "", cli: 3 })).toMatchObject({ status: 3, output: "code=3\n", kept: true, rechecked: false });
  });
  test.each([0, 7])("a changed answer after comparison exit %i is UNAVAILABLE", (cli) => {
    expect(run({ cli, recheck: 3 })).toMatchObject({ status: 3, output: "code=3\n" });
  });
  test("a recheck that crashes is UNAVAILABLE too", () => {
    expect(run({ recheck: 1 })).toMatchObject({ status: 3, output: "code=3\n" });
  });
});

// SCRUM-1234: the same comparison, on the change itself, inside the required type-check job.
describe("type-check compares the change's calls with the deployed backend", () => {
  const workflow = parseYaml(read("test.yml")) as Workflow;
  const job = workflow.jobs["type-check"];
  const step = () => named(job.steps, "Contract-skew evidence drift in this change");
  const onEvents = "github.event_name == 'pull_request' || github.event_name == 'merge_group'";

  test("its only extra permission reads Actions, and it holds no Convex credential", () => {
    expect(job.permissions).toEqual({ contents: "read", actions: "read" });
    expect(JSON.stringify(job)).not.toMatch(/secrets\.|CONVEX_/);
    expect(job.environment).toBeUndefined();
  });
  test("it runs on pull requests and merge groups and takes the released evidence", () => {
    const locate = named(job.steps, "Find the live spec of the last production release");
    const download = named(job.steps, "Download the live spec of that release");
    const published = named((parseYaml(read("contract-skew.yml")) as Workflow).jobs.detect.steps, "Download that release's live spec");
    expect(locate.if).toBe(onEvents);
    expect(locate.run).toBe("node scripts/contractSkew/liveEvidence.mjs locate live-evidence/live-function-spec.json");
    expect([download.uses, download.with]).toEqual([published.uses, published.with]);
    expect(step().if).toBe(onEvents);
    expect(step().env).toEqual({
      EXPECTED_INSTANCE: INSTANCE,
      DEPLOYED_SHA: "${{ steps.deployed.outputs.sha }}",
      DEPLOY_ATTEMPT: "${{ steps.deployed.outputs.attempt }}",
      DOWNLOAD_OUTCOME: "${{ steps.download.outcome }}",
      MERGE_GROUP_BASE_SHA: "${{ github.event.merge_group.base_sha }}",
      GITHUB_TOKEN: "${{ github.token }}",
    });
    expect(step().run).not.toMatch(/--spec |--current|--allow-workstation|\$\{\{/);
  });
  test("the GitHub calls before the comparison are time-boxed", () => {
    expect(named(job.steps, "Find the live spec of the last production release")["timeout-minutes"]).toBe(5);
    expect(named(job.steps, "Download the live spec of that release")["timeout-minutes"]).toBe(5);
  });
  test("its failure cannot be ignored", () => {
    expect(step()["continue-on-error"]).toBeUndefined();
    expect(job["continue-on-error"]).toBeUndefined();
  });

  type Stubs = {
    event?: string;
    outcome?: string;
    cli?: number;
    recheck?: number;
    verdict?: number;
    /** Exit of `prVerdict.mjs --has-drift`: 0 when the report lists drift. */
    drift?: number;
    diff?: number;
    install?: number;
    baseCli?: number;
  };
  const shell = (options: Stubs) => {
    const dir = mkdtempSync(path.join(tmpdir(), "skew-pr-step-"));
    mkdirSync(path.join(dir, "live-evidence"));
    writeFileSync(path.join(dir, "live-evidence", "live-function-spec.json"), "{}");
    writeFileSync(path.join(dir, "skew-report-base.json"), "committed by the change");
    writeFileSync(
      path.join(dir, "step.sh"),
      [
        // The programs the step starts that reach outside its directory: `git`, `node` and `pnpm`.
        `ROOT="$PWD"`,
        `git() { echo "git $*" >> "$ROOT/calls"; case "$1" in rev-parse) echo "base-of-$3" ;; worktree) mkdir -p "$4" ;; *) printf 'a.ts\\0'; return ${options.diff ?? 0} ;; esac; }`,
        `pnpm() { echo "pnpm $*" >> "$ROOT/calls"; return ${options.install ?? 0}; }`,
        `node() { case "$*" in *recheck) echo recheck >> "$ROOT/calls"; return ${options.recheck ?? 0} ;; *--has-drift) return ${options.drift ?? 1} ;; *prVerdict.mjs*) echo "verdict $*" >> "$ROOT/calls"; return ${options.verdict ?? 0} ;; esac`,
        `  if [ "$PWD" = "$ROOT" ]; then echo "compare $*" >> "$ROOT/calls"; echo COMPARATOR; echo '::error::from the change'; return ${options.cli ?? 0}; fi`,
        `  echo "compare-base $*" >> "$ROOT/calls"; echo '::error::from the base'; echo BASE > skew-report.json; return ${options.baseCli ?? 0}; }`,
        step().run ?? "",
      ].join("\n")
    );
    const r = spawnSync(BASH, ["-e", "step.sh"], {
      cwd: dir,
      encoding: "utf8",
      timeout: 60_000,
      env: {
        ...process.env,
        GITHUB_EVENT_NAME: options.event ?? "pull_request",
        MERGE_GROUP_BASE_SHA: options.event === "merge_group" ? SHA : "",
        EXPECTED_INSTANCE: INSTANCE,
        DEPLOYED_SHA: SHA,
        DEPLOY_ATTEMPT: JSON.stringify(ATTEMPT),
        DOWNLOAD_OUTCOME: options.outcome ?? "success",
        RUNNER_TEMP: path.join(dir, "runner").replaceAll("\\", "/"),
      },
    });
    const text = (...file: string[]) => {
      try {
        return readFileSync(path.join(dir, ...file), "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    };
    return {
      status: r.status,
      log: r.stdout,
      calls: text("calls") ?? "",
      kept: existsSync(path.join(dir, "live-evidence", "live-function-spec.json")),
      baseSpec: text("runner", "skew-base", "live-evidence", "live-function-spec.json"),
      baseReport: text("skew-report-base.json"),
    };
  };

  test("a pull request is compared with the base parent of its merge commit", () => {
    const r = shell({ cli: 10 });
    expect(r.calls).toContain("diff --no-renames --name-only -z base-of-HEAD^1 HEAD");
    expect(r.calls).toContain("prVerdict.mjs --exit-code 10 --base-exit-code \n");
  });
  test("drift compares the base tree too, with the same spec and arguments", () => {
    const r = shell({ cli: 10, drift: 0, baseCli: 10 });
    const lines = r.calls.split("\n");
    expect(r.calls).toMatch(/git worktree add --detach \S+\/runner\/skew-base base-of-HEAD\^1\n/);
    expect(r.calls).toContain("pnpm install --frozen-lockfile --ignore-scripts --prefer-offline");
    const [head, base] = ["compare ", "compare-base "].map((start) => lines.find((l) => l.startsWith(start))?.slice(start.length));
    expect(base).toBe(head);
    expect(base).toContain("--live-evidence live-evidence/live-function-spec.json");
    expect([r.baseSpec, r.baseReport]).toEqual(["{}", "BASE\n"]);
    expect(r.calls).toContain("--exit-code 10 --base-exit-code 10\n");
    expect(r.log).not.toMatch(/^::/m);
  });
  test("without drift the base is not compared, and a report the change committed is removed", () => {
    const r = shell({ cli: 0 });
    expect(r.calls).not.toMatch(/worktree|pnpm|compare-base/);
    expect(r.baseReport).toBeNull();
  });
  test.each([1, 3, 137])("a base comparison that ends with %i hands that code to the verdict", (baseCli) => {
    expect(shell({ cli: 10, drift: 0, baseCli }).calls).toContain(`--exit-code 10 --base-exit-code ${baseCli}\n`);
  });
  test("a base install that fails leaves no base report and no usable exit code", () => {
    const r = shell({ cli: 10, drift: 0, install: 1 });
    expect(r.calls).not.toContain("compare-base");
    expect(r.calls).toContain("--exit-code 10 --base-exit-code 1\n");
    expect(r.baseReport).toBeNull();
  });
  test("a changed-file list that git cannot produce fails the step", () => {
    const r = shell({ diff: 128 });
    expect(r.status).not.toBe(0);
    expect(r.calls).not.toContain("verdict");
  });
  test("a merge group is compared with its base commit", () => {
    expect(shell({ event: "merge_group" }).calls).toContain(`diff --no-renames --name-only -z ${SHA} HEAD`);
  });
  test("the verdict's refusal fails the step", () => {
    expect(shell({ cli: 10, verdict: 1 }).status).toBe(1);
  });
  test.each([
    ["a finding", { cli: 7 }, "--exit-code 7 --base-exit-code "],
    ["a failed comparator", { cli: 1 }, "--exit-code 1 --base-exit-code "],
    ["a failed base install", { cli: 10, drift: 0, install: 1 }, "--exit-code 10 --base-exit-code 1"],
    ["a failed base comparison", { cli: 10, drift: 0, baseCli: 1 }, "--exit-code 10 --base-exit-code 1"],
  ])("a withdrawal after %s hands the verdict both codes and the withdrawal", (_name, stubs, codes) => {
    expect(shell({ ...stubs, recheck: 3 }).calls).toContain(`${codes} --withdrawn\n`);
  });
  test("the log of the comparison is printed without annotations", () => {
    const r = shell({ cli: 7 });
    expect(r.log).toContain("COMPARATOR");
    expect(r.log).toContain("comparator ::error::from the change");
    expect(r.calls).not.toContain("--withdrawn");
  });
  test("a deploy that starts during the base comparison is still seen", () => {
    const calls = shell({ cli: 10, drift: 0, baseCli: 10 }).calls.split("\n");
    expect(calls.filter((line) => line === "recheck")).toHaveLength(1);
    expect(calls.indexOf("recheck")).toBeGreaterThan(calls.findIndex((line) => line.startsWith("compare-base ")));
  });
  test("a failed download leaves no partial evidence", () => {
    expect(shell({ outcome: "failure", cli: 3 }).kept).toBe(false);
  });
});
