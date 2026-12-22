/**
 * SCRUM-1070: the monitor's live spec is what the SELF-HOSTED production backend
 * answered at the last successful release. Every refusal is paired with a control
 * in which only the condition under test differs.
 */
import { describe, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { captureLiveEvidence, checkEvidence, locateLiveEvidence } from "./liveEvidence.mjs";
import { fetchDeployedSpec } from "./fetchSpec.mjs";

const INSTANCE = "autoflow-selfhosted";
const ORIGIN = "https://convex.example.com";
const SHA = "a".repeat(40);
const OTHER_SHA = "b".repeat(40);
// Fixture, not a credential.
const TOKEN = "fixture-token-".concat("x".repeat(24));

const fn = { identifier: "cars.js:list", functionType: "Query", visibility: { kind: "public" }, args: { type: "object", value: {} } };
const route = { functionType: "HttpAction", method: "POST", path: "/hook" };
const evidence = (over: Record<string, unknown> = {}) => ({
  schema: 1,
  instance: INSTANCE,
  commit: SHA,
  runId: 100,
  capturedAt: "2026-12-22T10:00:00.000Z",
  spec: { url: ORIGIN, functions: [fn, route] },
  ...over,
});

describe("checkEvidence", () => {
  const expected = { instance: INSTANCE, commit: SHA };
  test("control: matching evidence is accepted", () => {
    const r = checkEvidence(evidence(), expected);
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });
  test.each<[string, unknown, RegExp]>([
    ["another instance", evidence({ instance: "clever-mockingbird-719" }), /instance/],
    ["another commit", evidence({ commit: OTHER_SHA }), /commit/],
    ["no functions", evidence({ spec: { url: ORIGIN, functions: [] } }), /no functions/],
    ["a malformed function", evidence({ spec: { url: ORIGIN, functions: [{ identifier: "x.js:y" }] } }), /shape/],
    ["a Convex Cloud URL", evidence({ spec: { url: "https://a-b-1.convex.cloud", functions: [fn] } }), /self-hosted/],
    ["no timestamp", evidence({ capturedAt: "yesterday" }), /timestamp/],
    ["an unknown schema", evidence({ schema: 2 }), /schema/],
    ["a bare function-spec", { url: ORIGIN, functions: [fn] }, /schema/],
    ["nothing", null, /schema/],
    ["a recorded reason", { unavailable: "no artifact on run 7" }, /no artifact on run 7/],
  ])("refuses %s", (_label, doc, pattern) => {
    const r = checkEvidence(doc, expected);
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.reason).toMatch(pattern);
  });
  test("refuses when the caller cannot name the deployed commit", () => {
    expect(checkEvidence(evidence(), { instance: INSTANCE, commit: undefined }).ok).toBe(false);
  });
});

describe("captureLiveEvidence (runs in the release, against the live backend)", () => {
  const env = (over: Record<string, string> = {}) => ({
    CONVEX_SELF_HOSTED_URL: ORIGIN,
    CONVEX_SELF_HOSTED_ADMIN_KEY: `${INSTANCE}|${TOKEN}`,
    CONVEX_PROD_DEPLOYMENT: INSTANCE,
    RELEASE_SHA: SHA,
    GITHUB_RUN_ID: "100",
    ...over,
  });
  const deps = (spec: unknown = { url: ORIGIN, functions: [{ ...fn, unexpected: "customer@example.com" }, route], extra: 1 }, name = INSTANCE) => ({
    readSpec: () => spec,
    fetchImpl: (async () => new Response(name)) as unknown as typeof fetch,
    now: () => new Date("2026-12-22T10:00:00.000Z"),
  });

  test("control: publishes only the listed fields", async () => {
    const r = await captureLiveEvidence(env(), deps());
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    expect(r.evidence).toEqual(evidence());
    expect(JSON.stringify(r.evidence)).not.toContain(TOKEN);
  });
  test.each<[string, Record<string, string>, ReturnType<typeof deps>]>([
    ["a cloud key in the step", { CONVEX_DEPLOY_KEY: "prod:x|y" }, deps()],
    ["a key for another instance", { CONVEX_SELF_HOSTED_ADMIN_KEY: `other|${TOKEN}` }, deps()],
    ["a backend that names itself differently", {}, deps(undefined, "other")],
    ["a spec reporting another URL", {}, deps({ url: "https://other.example.com", functions: [fn] })],
    ["an empty spec", {}, deps({ url: ORIGIN, functions: [] })],
    ["no release commit", { RELEASE_SHA: "" }, deps()],
  ])("refuses %s", async (_label, over, d) => {
    const r = await captureLiveEvidence(env(over), d);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain(TOKEN);
  });
});

describe("locateLiveEvidence (runs in the monitor)", () => {
  type Run = { id: number; head_sha: string; head_branch: string; status: string; conclusion: string | null; run_started_at: string; updated_at: string };
  const run = (id: number, over: Partial<Run> = {}): Run => ({
    id,
    head_sha: SHA,
    head_branch: "main",
    status: "completed",
    conclusion: "success",
    run_started_at: `2026-12-${10 + (id % 10)}T10:00:00Z`,
    updated_at: `2026-12-${10 + (id % 10)}T10:30:00Z`,
    ...over,
  });
  const world = (options: {
    runs?: Run[];
    artifacts?: Array<{ name: string; expired: boolean }>;
    steps?: Array<{ name: string; status: string; conclusion: string | null }>;
  }) => ({
    api: async (route: string) => {
      if (route.includes("/workflows/deploy-production.yml/runs")) return { workflow_runs: options.runs ?? [run(100)] };
      if (route.includes("/artifacts")) return { artifacts: options.artifacts ?? [{ name: "production-function-spec", expired: false }] };
      if (route.includes("/jobs")) return { jobs: [{ steps: options.steps ?? [] }] };
      throw new Error(`unexpected route ${route}`);
    },
  });
  const newer = run(101, { head_sha: OTHER_SHA, conclusion: "failure" });
  const step = (conclusion: string | null, status = "completed") => [{ name: "Deploy Convex backend (self-hosted)", status, conclusion }];

  test("control: the latest successful deploy's artifact", async () => {
    const r = await locateLiveEvidence(world({}));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (r.ok) expect([r.commit, r.runId]).toEqual([SHA, 100]);
  });
  test("control: a newer run that never reached the deploy step changes nothing", async () => {
    expect((await locateLiveEvidence(world({ runs: [newer, run(100)], steps: step("skipped") }))).ok).toBe(true);
  });
  test.each<[string, Parameters<typeof world>[0], RegExp]>([
    ["no successful deploy", { runs: [newer] }, /no successful/],
    ["a success on a branch only", { runs: [run(100, { head_branch: "feature" })] }, /no successful/],
    ["no artifact (first run after merge)", { artifacts: [] }, /published no/],
    ["an expired artifact", { artifacts: [{ name: "production-function-spec", expired: true }] }, /expired/],
    ["a newer failed run that deployed", { runs: [newer, run(100)], steps: step("success") }, /101/],
    ["a newer run whose deploy failed", { runs: [newer, run(100)], steps: step("failure") }, /101/],
    ["a deploy in progress", { runs: [newer, run(100)], steps: step(null, "in_progress") }, /101/],
  ])("refuses %s", async (_label, options, pattern) => {
    const r = await locateLiveEvidence(world(options));
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.reason).toMatch(pattern);
  });
  test("an API failure is a refusal, not a crash or a pass", async () => {
    const r = await locateLiveEvidence({ ...world({}), api: async () => Promise.reject(new Error("HTTP 500")) });
    expect(r.ok).toBe(false);
  });
});

describe("the monitor never falls back from the evidence", { timeout: 60_000 }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "skew-evidence-"));
  const file = (name: string, doc: unknown) => {
    const target = path.join(dir, name);
    writeFileSync(target, JSON.stringify(doc));
    return target;
  };

  test("control: valid evidence is the deployed spec", () => {
    const r = fetchDeployedSpec({ evidenceFile: file("good.json", evidence()), expectedDeployment: INSTANCE, deployedSha: SHA });
    expect(r.ok && r.rung).toBe("DEPLOY_EVIDENCE");
  });
  test("a missing file is UNAVAILABLE even with a cloud key and a workstation login allowed", () => {
    const saved = process.env.CONVEX_PROD_OPERATOR_KEY;
    process.env.CONVEX_PROD_OPERATOR_KEY = `prod:${INSTANCE}|${TOKEN}`;
    try {
      const r = fetchDeployedSpec({ evidenceFile: path.join(dir, "absent.json"), expectedDeployment: INSTANCE, deployedSha: SHA, allowWorkstation: true });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.tried).toEqual([]);
    } finally {
      if (saved === undefined) delete process.env.CONVEX_PROD_OPERATOR_KEY;
      else process.env.CONVEX_PROD_OPERATOR_KEY = saved;
    }
  });
  test("the CLI exits 3 and prints the recorded reason", () => {
    const r = spawnSync(
      process.execPath,
      ["scripts/contractSkew/cli.mjs", "--mode", "production", "--live-evidence", file("none.json", { unavailable: "run 7 published no artifact" }), "--expect-deployment", INSTANCE],
      { encoding: "utf8", shell: false, timeout: 60_000 }
    );
    expect(r.status, r.stdout + r.stderr).toBe(3);
    expect(r.stderr).toContain("run 7 published no artifact");
  });
  test("the CLI treats --spec beside --live-evidence as usage, not as a second source", () => {
    const r = spawnSync(
      process.execPath,
      ["scripts/contractSkew/cli.mjs", "--live-evidence", "x.json", "--spec", "y.json", "--expect-deployment", INSTANCE],
      { encoding: "utf8", shell: false, timeout: 60_000 }
    );
    expect(r.status, r.stdout + r.stderr).toBe(2);
  });
});

// ─── Workflow structure ─────────────────────────────────────────────────────

type Step = { name?: string; id?: string; if?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown>; "continue-on-error"?: boolean };
type Workflow = { jobs: Record<string, { environment?: string; permissions?: Record<string, string>; steps: Step[] }> };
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
      name: "production-function-spec",
      path: "live-function-spec.json",
      "retention-days": 90,
      "if-no-files-found": "error",
      overwrite: true,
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
      name: "production-function-spec",
      path: "live-evidence",
      "run-id": "${{ steps.deployed.outputs.run_id }}",
      "github-token": "${{ github.token }}",
    });
    const compare = named(job.steps, "Compare the client on main against the deployed backend");
    expect(compare.env).toEqual({ EXPECTED_INSTANCE: "autoflow-selfhosted", DEPLOYED_SHA: "${{ steps.deployed.outputs.sha }}" });
    expect(compare.run).toContain("--live-evidence live-evidence/live-function-spec.json");
    expect(compare.run).toContain("--expect-deployment");
    expect(compare.run).not.toMatch(/--spec |--allow-workstation/);
  });
});
