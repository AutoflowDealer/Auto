/**
 * SCRUM-1070: the monitor's live spec is what the SELF-HOSTED production backend
 * answered at the last successful release. Every refusal is paired with a control
 * in which only the condition under test differs.
 */
import { describe, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { captureLiveEvidence, checkEvidence, locateLiveEvidence, runCapture, runCommand, unchanged } from "./liveEvidence.mjs";
import { fetchDeployedSpec } from "./fetchSpec.mjs";

const INSTANCE = "autoflow-selfhosted";
const ORIGIN = "https://convex.example.com";
const SHA = "a".repeat(40);
const OTHER_SHA = "b".repeat(40);
// Fixture, not a credential.
const TOKEN = "fixture-token-".concat("x".repeat(24));

const fn = { identifier: "cars.js:list", functionType: "Query", visibility: { kind: "public" }, args: { type: "object", value: {} } };
const route = { functionType: "HttpAction", method: "POST", path: "/hook" };
const REPOSITORY = "Owner/Repo";
const STARTED = "2026-12-22T09:00:00Z";
const COMPLETED = "2026-12-22T11:00:00Z";
const ATTEMPT = { commit: SHA, runId: 100, runAttempt: 2, startedAt: STARTED, completedAt: COMPLETED };
// Keys sorted at every level: the canonical form the reader hashes.
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort((a, b) => (a < b ? -1 : 1)).map((k) => [k, v[k]])) : v
  );
const sha256 = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");
const evidence = (over: Record<string, unknown> = {}) => {
  const spec = (over.spec as { url: string; functions: unknown[] }) ?? { url: ORIGIN, functions: [fn, route] };
  return {
    schema: 1,
    instance: INSTANCE,
    commit: SHA,
    runId: 100,
    runAttempt: 2,
    capturedAt: "2026-12-22T10:00:00.000Z",
    entryCount: spec.functions.length,
    specSha256: sha256(spec),
    spec,
    ...over,
  };
};

describe("checkEvidence", () => {
  const expected = { instance: INSTANCE, commit: SHA, attempt: ATTEMPT };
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
    ["no run id", evidence({ runId: undefined }), /run/],
    ["another run", evidence({ runId: 99 }), /run/],
    ["no run attempt", evidence({ runAttempt: undefined }), /attempt/],
    ["another attempt", evidence({ runAttempt: 1 }), /attempt/],
    ["a capture before the attempt", evidence({ capturedAt: "2026-12-22T08:59:59.000Z" }), /outside/],
    ["a capture after the attempt", evidence({ capturedAt: "2026-12-22T11:00:01.000Z" }), /outside/],
    ["a subset of the functions", { ...evidence(), spec: { url: ORIGIN, functions: [fn] } }, /entries/],
    ["only the routes", { ...evidence(), spec: { url: ORIGIN, functions: [route] } }, /entries/],
    ["a changed entry", { ...evidence(), spec: { url: ORIGIN, functions: [{ ...fn, visibility: { kind: "internal" } }, route] } }, /digest/],
    ["no entry count", evidence({ entryCount: undefined }), /entries/],
    ["no digest", evidence({ specSha256: undefined }), /digest/],
  ])("refuses %s", (_label, doc, pattern) => {
    const r = checkEvidence(doc, expected);
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.reason).toMatch(pattern);
  });
  test("refuses when the caller cannot name the deployed commit", () => {
    expect(checkEvidence(evidence(), { ...expected, commit: undefined }).ok).toBe(false);
  });
  test.each([undefined, "", "not json", "{}"])("refuses when the deploy attempt is %j", (attempt) => {
    expect(checkEvidence(evidence(), { ...expected, attempt }).ok).toBe(false);
  });
});

describe("captureLiveEvidence (runs in the release, against the live backend)", () => {
  const env = (over: Record<string, string> = {}) => ({
    CONVEX_SELF_HOSTED_URL: ORIGIN,
    CONVEX_SELF_HOSTED_ADMIN_KEY: `${INSTANCE}|${TOKEN}`,
    CONVEX_PROD_DEPLOYMENT: INSTANCE,
    RELEASE_SHA: SHA,
    GITHUB_RUN_ID: "100",
    GITHUB_RUN_ATTEMPT: "2",
    ...over,
  });
  const answered = {
    url: ORIGIN,
    functions: [{ ...fn, returns: { type: "literal", value: "x" }, unexpected: "customer@example.com" }, route],
    extra: 1,
  };
  const deps = (spec: unknown = answered, name = INSTANCE) => ({
    runCli: () => JSON.stringify(spec),
    fetchImpl: (async () => new Response(name)) as unknown as typeof fetch,
    now: () => new Date("2026-12-22T10:00:00.000Z"),
  });

  test("control: publishes only what the comparison reads", async () => {
    const r = await captureLiveEvidence(env(), deps());
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    expect(r.evidence).toEqual(evidence());
    expect(JSON.stringify(r.evidence)).not.toContain(TOKEN);
  });
  test("the CLI call has its own time limit", async () => {
    const calls: unknown[] = [];
    await captureLiveEvidence(env(), {
      ...deps(),
      runCli: (...args: unknown[]) => {
        calls.push(args);
        return JSON.stringify(answered);
      },
    });
    expect(calls).toEqual([[["function-spec"], {}, { timeout: 120_000 }]]);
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

  const failing = (error: object) => ({
    ...deps(),
    runCli: () => {
      throw Object.assign(new Error("LEAK-message"), { stderr: "LEAK-stderr", stdout: "LEAK-stdout" }, error);
    },
  });
  test.each<[string, Record<string, string>, ReturnType<typeof deps>, string]>([
    ["the CLI fails", {}, failing({ status: 7 }), "cli-failed (CLI exit 7, step exit 1)"],
    ["the CLI times out", {}, failing({ code: "ETIMEDOUT", status: null }), "cli-timeout (step exit 1)"],
    ["the CLI prints no JSON", {}, { ...deps(), runCli: () => "LEAK-not-json" }, "spec-unreadable (step exit 1)"],
    ["the target is refused", { CONVEX_DEPLOY_KEY: "LEAK" }, deps(), "target-refused (step exit 1)"],
    ["the backend names itself differently", {}, deps(undefined, "LEAK"), "backend-identity (step exit 1)"],
    ["the spec is refused", {}, deps({ url: ORIGIN, functions: [{ identifier: "LEAK" }] }), "spec-refused (step exit 1)"],
    ["anything else throws", {}, { ...deps(), now: () => { throw new Error("LEAK-clock"); } }, "unexpected (step exit 1)"],
  ])("when %s only a fixed category and exit code are printed", async (_label, over, d, expected) => {
    const lines: string[] = [];
    const files = {
      writeFileSync: () => {
        throw new Error("a failed capture must not write");
      },
    };
    const code = await runCapture("never-written.json", env(over), { ...d, files }, (line: string) => lines.push(line));
    expect(code).toBe(1);
    expect(lines).toEqual([`::error::Live spec capture failed: ${expected}`]);
  });
});

describe("locateLiveEvidence (runs in the monitor)", () => {
  type Run = {
    id: number; run_attempt: number; event: string; head_repository: { full_name: string } | null; head_sha: string; head_branch: string;
    conclusion: string | null; run_started_at: string; updated_at: string;
  };
  const run = (id: number, over: Partial<Run> = {}): Run => ({
    id,
    run_attempt: 2,
    event: "workflow_dispatch",
    head_repository: { full_name: REPOSITORY },
    head_sha: SHA,
    head_branch: "main",
    conclusion: "success",
    run_started_at: `2026-12-${10 + (id % 10)}T10:00:00Z`,
    updated_at: `2026-12-${10 + (id % 10)}T10:30:00Z`,
    ...over,
  });
  const NAME = "production-function-spec-100-2";
  const world = (options: {
    runs?: Run[];
    artifacts?: Array<{ name: string; expired: boolean }>;
    steps?: Array<{ name: string; status: string; conclusion: string | null }>;
  }) => ({
    repository: REPOSITORY,
    api: async (route: string) => {
      if (route.includes("/workflows/deploy-production.yml/runs")) return { workflow_runs: options.runs ?? [run(100)] };
      if (route.includes("/artifacts")) return { artifacts: options.artifacts ?? [{ name: NAME, expired: false }] };
      if (route.includes("/jobs")) return { jobs: [{ steps: options.steps ?? [] }] };
      throw new Error(`unexpected route ${route}`);
    },
  });
  const newer = run(101, { head_sha: OTHER_SHA, conclusion: "failure" });
  const step = (conclusion: string | null, status = "completed") => [{ name: "Deploy Convex backend (self-hosted)", status, conclusion }];
  const answer = { commit: SHA, runId: 100, runAttempt: 2, startedAt: "2026-12-10T10:00:00Z", completedAt: "2026-12-10T10:30:00Z" };
  const fork = (over: Partial<Run> = {}) =>
    run(105, { head_sha: OTHER_SHA, event: "pull_request", head_repository: { full_name: "attacker/Repo" }, ...over });

  test("control: the latest successful attempt and its own artifact", async () => {
    const r = await locateLiveEvidence(world({}));
    expect(r).toEqual({ ok: true, ...answer });
  });
  test("control: a newer run that never reached the deploy step changes nothing", async () => {
    expect((await locateLiveEvidence(world({ runs: [newer, run(100)], steps: step("skipped") }))).ok).toBe(true);
  });
  test.each<[string, Run]>([
    ["a fork's successful pull request from its own main", fork()],
    ["a fork's dispatch", fork({ event: "workflow_dispatch" })],
    ["a run of a deleted fork", fork({ event: "workflow_dispatch", head_repository: null })],
    ["a pull request from this repository", run(105, { head_sha: OTHER_SHA, event: "pull_request" })],
    ["a fork's failed run with a deploy step", fork({ conclusion: "failure" })],
  ])("ignores %s", async (_label, intruder) => {
    expect(await locateLiveEvidence(world({ runs: [intruder, run(100)], steps: step("success") }))).toEqual({ ok: true, ...answer });
  });
  test.each<[string, Parameters<typeof world>[0], RegExp]>([
    ["no successful deploy", { runs: [newer] }, /no successful/],
    ["only a fork's success", { runs: [fork()] }, /no successful/],
    ["a success on a branch only", { runs: [run(100, { head_branch: "feature" })] }, /no successful/],
    ["no artifact (first run after merge)", { artifacts: [] }, /published no/],
    ["only an earlier attempt's artifact", { artifacts: [{ name: "production-function-spec-100-1", expired: false }] }, /published no/],
    ["an expired artifact", { artifacts: [{ name: NAME, expired: true }] }, /expired/],
    ["a newer failed run that deployed", { runs: [newer, run(100)], steps: step("success") }, /101/],
    ["a newer run whose deploy failed", { runs: [newer, run(100)], steps: step("failure") }, /101/],
    ["a deploy in progress", { runs: [newer, run(100)], steps: step(null, "in_progress") }, /101/],
  ])("refuses %s", async (_label, options, pattern) => {
    const r = await locateLiveEvidence(world(options));
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.reason).toMatch(pattern);
  });
  // The deploy record changes while the artifact is being looked up.
  const during = (after: Run[]) => {
    const base = world({ steps: step(null, "in_progress") });
    let changed = false;
    return {
      ...base,
      api: async (route: string) => {
        if (route.includes("/artifacts")) changed = true;
        if (route.includes("/workflows/")) return { workflow_runs: changed ? after : [run(100)] };
        return base.api(route);
      },
    };
  };
  test.each<[string, Run[], RegExp]>([
    ["a deploy starting", [run(101, { head_sha: OTHER_SHA, conclusion: null }), run(100)], /101/],
    ["a newer success", [run(101, { head_sha: OTHER_SHA }), run(100)], /changed while/],
    ["a re-run of the chosen run", [run(100, { conclusion: null, run_attempt: 3 })], /changed while/],
  ])("sees %s during the artifact lookup", async (_label, after, pattern) => {
    const r = await locateLiveEvidence(during(after));
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.reason).toMatch(pattern);
  });
  test("an API failure is a refusal, not a crash or a pass", async () => {
    const r = await locateLiveEvidence({ ...world({}), api: async () => Promise.reject(new Error("HTTP 500")) });
    expect(r.ok).toBe(false);
  });

  test("the recheck accepts only the answer the comparison used", async () => {
    const current = await locateLiveEvidence(world({}));
    const { commit, ...attempt } = answer;
    const used = { DEPLOYED_SHA: commit, DEPLOY_ATTEMPT: JSON.stringify(attempt) };
    expect(unchanged(current, used)).toBe(true);
    expect(unchanged(current, { ...used, DEPLOYED_SHA: OTHER_SHA })).toBe(false);
    expect(unchanged(current, { ...used, DEPLOY_ATTEMPT: JSON.stringify({ ...attempt, runAttempt: 1 }) })).toBe(false);
    const later = await locateLiveEvidence(world({ runs: [run(101), run(100)], artifacts: [{ name: "production-function-spec-101-2", expired: false }] }));
    expect(unchanged(later, used)).toBe(false);
    expect(unchanged(await locateLiveEvidence(world({ artifacts: [] })), used)).toBe(false);
  });
});

describe("runCommand (the command line, in process)", () => {
  const record = {
    id: 100, run_attempt: 2, event: "workflow_dispatch", head_repository: { full_name: REPOSITORY }, head_sha: SHA,
    head_branch: "main", conclusion: "success", run_started_at: STARTED, updated_at: COMPLETED,
  };
  const attempt = JSON.stringify({ runId: 100, runAttempt: 2, startedAt: STARTED, completedAt: COMPLETED });
  const harness = (options: { env?: Record<string, string>; artifacts?: unknown[]; status?: number; broken?: boolean } = {}) => {
    const lines: string[] = [];
    const written: Array<[string, string]> = [];
    const requests: Array<[string, string | undefined]> = [];
    const write = (file: unknown, data: unknown) => {
      if (options.broken) throw new Error("disk full");
      written.push([String(file), String(data)]);
    };
    const deps = {
      env: { GITHUB_REPOSITORY: REPOSITORY, GITHUB_TOKEN: TOKEN, GITHUB_OUTPUT: "outputs", ...options.env },
      fetchImpl: (async (url: string, init?: { headers?: Record<string, string> }) => {
        requests.push([url, init?.headers?.authorization]);
        if (url.endsWith("/instance_name")) return new Response(INSTANCE);
        const artifacts = options.artifacts ?? [{ name: "production-function-spec-100-2", expired: false }];
        const body = url.includes("/artifacts") ? { artifacts } : { workflow_runs: [record] };
        return new Response(JSON.stringify(body), { status: options.status ?? 200 });
      }) as unknown as typeof fetch,
      files: { writeFileSync: write, appendFileSync: write, mkdirSync: () => undefined } as never,
      log: (line: string) => lines.push(line),
    };
    return { deps, lines, written, requests };
  };

  test("capture writes the evidence file", async () => {
    const h = harness({
      env: {
        CONVEX_SELF_HOSTED_URL: ORIGIN, CONVEX_SELF_HOSTED_ADMIN_KEY: `${INSTANCE}|${TOKEN}`, CONVEX_PROD_DEPLOYMENT: INSTANCE,
        RELEASE_SHA: SHA, GITHUB_RUN_ID: "100", GITHUB_RUN_ATTEMPT: "2",
      },
    });
    const code = await runCommand(["capture", "out.json"], {
      ...h.deps,
      runCli: () => JSON.stringify({ url: ORIGIN, functions: [fn, route] }),
      now: () => new Date("2026-12-22T10:00:00.000Z"),
    });
    expect(code, h.lines.join("\n")).toBe(0);
    expect(h.written.map(([file, data]) => [file, JSON.parse(data)])).toEqual([["out.json", evidence()]]);
  });
  test("locate publishes the attempt as step outputs, read with the workflow token", async () => {
    const h = harness();
    expect(await runCommand(["locate", "live/spec.json"], h.deps)).toBe(0);
    expect(h.written).toEqual([["outputs", `run_id=100\nrun_attempt=2\nsha=${SHA}\nattempt=${attempt}\n`]]);
    expect(h.requests[0]).toEqual([
      `https://api.github.com/repos/${REPOSITORY}/actions/workflows/deploy-production.yml/runs?branch=main&per_page=50`,
      `Bearer ${TOKEN}`,
    ]);
  });
  test.each<[string, Parameters<typeof harness>[0], RegExp]>([
    ["no artifact", { artifacts: [] }, /published no/],
    ["an API error", { status: 500 }, /HTTP 500/],
  ])("locate records why it refused: %s", async (_label, options, pattern) => {
    const h = harness(options);
    expect(await runCommand(["locate", "live/spec.json"], h.deps)).toBe(0);
    expect(h.written).toHaveLength(1);
    expect(h.written[0][0]).toBe("live/spec.json");
    expect(JSON.parse(h.written[0][1]).unavailable).toMatch(pattern);
  });
  test.each<[string, Parameters<typeof harness>[0], number]>([
    ["the same answer", { env: { DEPLOYED_SHA: SHA, DEPLOY_ATTEMPT: attempt } }, 0],
    ["another commit", { env: { DEPLOYED_SHA: OTHER_SHA, DEPLOY_ATTEMPT: attempt } }, 3],
    ["a refusal", { env: { DEPLOYED_SHA: SHA, DEPLOY_ATTEMPT: attempt }, artifacts: [] }, 3],
  ])("recheck with %s", async (_label, options, expected) => {
    const h = harness(options);
    expect(await runCommand(["recheck"], h.deps)).toBe(expected);
    expect(h.lines.some((line) => line.startsWith("::error::"))).toBe(expected === 3);
  });
  test.each([[[]], [["capture"]], [["locate"]], [["deploy", "x"]]])("bad usage %j exits 2 and does nothing", async (argv) => {
    const h = harness();
    expect(await runCommand(argv, h.deps)).toBe(2);
    expect([h.written, h.requests]).toEqual([[], []]);
  });
  test("an unwritable file is exit 1, not a crash", async () => {
    const h = harness({ broken: true });
    expect(await runCommand(["locate", "live/spec.json"], h.deps)).toBe(1);
    expect(h.lines.at(-1)).toBe("::error::disk full");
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
    const r = fetchDeployedSpec({ evidenceFile: file("good.json", evidence()), expectedDeployment: INSTANCE, deployedSha: SHA, attempt: JSON.stringify(ATTEMPT) });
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
  test("the CLI checks the evidence against DEPLOY_ATTEMPT", () => {
    const r = spawnSync(
      process.execPath,
      ["scripts/contractSkew/cli.mjs", "--mode", "production", "--live-evidence", file("other-run.json", evidence()), "--expect-deployment", INSTANCE, "--deployed-sha", SHA],
      { encoding: "utf8", shell: false, timeout: 60_000, env: { ...process.env, DEPLOY_ATTEMPT: JSON.stringify({ ...ATTEMPT, runId: 99 }) } }
    );
    expect(r.status, r.stdout + r.stderr).toBe(3);
    expect(r.stderr).toContain("from run 100, not 99");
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

type Step = { "timeout-minutes"?: number; name?: string; id?: string; if?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown>; "continue-on-error"?: boolean };
type Workflow = { jobs: Record<string, { "timeout-minutes"?: number; environment?: string; permissions?: Record<string, string>; steps: Step[] }> };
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
