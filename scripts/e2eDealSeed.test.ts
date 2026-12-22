// @vitest-environment node
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { main } from "./e2eDealSeed.mjs";

/** SCRUM-1178: the command line entry. Every outside effect is injected; nothing here reaches a network. */
const ENV = {
  GITHUB_ACTIONS: "true",
  CONVEX_SELF_HOSTED_URL: "http://127.0.0.1:3210",
  CONVEX_SELF_HOSTED_ADMIN_KEY: "convex-self-hosted|0123456789abcdef0123456789abcdef",
  NEXT_PUBLIC_CONVEX_URL: "http://127.0.0.1:3210",
  CLERK_SECRET_KEY: "sk_test_SECRET",
  E2E_LOGIN_USER: "primary-person@example.com",
  E2E_APPROVER_USER: "approver-person@example.com",
};

type Options = {
  orgsFor?: (token: string) => unknown;
  assertion?: string | null;
  cli?: { status: number | null; error?: Error };
  limited?: string[];
  seedFails?: boolean;
  argv?: string[];
};

/** Fakes for every outside effect, recording the order in which `main` uses them. The CLI spawn is fake; the rest of the assertion call is real. */
function harness({ orgsFor = () => [{ _id: "org-1" }], assertion = '{"orgId":"org-1"}', cli = { status: 0 }, limited = [],
  seedFails = false, argv = ["--out", "seed.json"] }: Options = {}) {
  const steps: string[] = [];
  const written: Array<[string, string]> = [];
  const logged: string[] = [];
  const removed: string[] = [];
  const sleeps: number[] = [];
  const refusals = [...limited];
  const deps = {
    argv,
    resolveId: async (email: string) => {
      steps.push("resolve");
      return email === ENV.E2E_LOGIN_USER ? "user_primary" : "user_approver";
    },
    spawnCli: (_command: string, args: string[]) => {
      steps.push(args.join(" "));
      return { ...cli, stdout: assertion };
    },
    mintToken: async ({ userId }: { userId: string }) => {
      steps.push("mint");
      return { jwt: `jwt-${userId}`, sessionId: "sess" };
    },
    fetchImpl: (async (_url: string, init: { headers: Record<string, string>; body: string }) => {
      const token = init.headers.Authorization.replace("Bearer ", "");
      const { path: functionPath } = JSON.parse(init.body);
      steps.push(`call ${functionPath}`);
      const refusal = refusals.shift();
      const body = refusal
        ? { status: "error", errorMessage: refusal }
        : { status: "success", value: orgsFor(token) };
      return new Response(JSON.stringify(body));
    }) as typeof fetch,
    sleepImpl: async (ms: number) => { sleeps.push(ms); },
    seed: async ({ orgId }: { orgId: string }) => {
      steps.push("seed");
      if (seedFails) throw new Error("sales:create failed: boom");
      return { orgId };
    },
    writeFile: (file: string, text: string) => { written.push([file, text]); },
    removeFile: (file: string) => { removed.push(file); },
    log: (line: string) => { logged.push(line); },
  };
  return { steps, written, logged, removed, sleeps, deps };
}

test("asserts the deployment before minting, checks both seats, then writes the result without any secret", async () => {
  const run = harness();
  await main(ENV, run.deps);
  expect(run.steps).toEqual([
    "resolve", "resolve",
    'exec convex run e2eBootstrap:assertE2EBootstrap {"primaryClerkUserId":"user_primary","approverClerkUserId":"user_approver","expectedCloudUrl":"http://127.0.0.1:3210"}',
    "mint", "mint", "call organizations:listMine", "call organizations:listMine", "seed",
  ]);
  expect(run.written).toEqual([["seed.json", '{\n  "orgId": "org-1"\n}\n']]);
  expect(run.logged).toEqual(["E2E deal seed written to seed.json"]);
});

describe("refuses before any lookup, token or write", () => {
  test.each<[string, Record<string, string | undefined>, string[], string]>([
    ["outside GitHub Actions", { ...ENV, GITHUB_ACTIONS: undefined }, ["--out", "s.json"], "only inside GitHub Actions"],
    ["without --out", ENV, [], "--out <path>"],
    ["with --out but no path", ENV, ["--out"], "--out <path>"],
    ["with a flag as the path", ENV, ["--out", "--force"], "--out <path>"],
    ["a cloud preview", {
      ...ENV, CONVEX_SELF_HOSTED_URL: undefined, CONVEX_SELF_HOSTED_ADMIN_KEY: undefined,
      CONVEX_DEPLOY_KEY: "preview:team:project|abc", CONVEX_PREVIEW_NAME: "pr-1",
      NEXT_PUBLIC_CONVEX_URL: "https://some-preview.convex.cloud",
    }, ["--out", "s.json"], "only against the runner-local backend"],
    ["another local address", { ...ENV, NEXT_PUBLIC_CONVEX_URL: "http://127.0.0.1:9999" }, ["--out", "s.json"],
      "NEXT_PUBLIC_CONVEX_URL is not exactly"],
  ])("%s", async (_label, env, argv, message) => {
    const run = harness({ argv });
    await expect(main(env, run.deps)).rejects.toThrow(message);
    expect(run.steps).toEqual([]);
    expect(run.written).toEqual([]);
  });
});

test.each<[string, Options["cli"], string]>([
  ["is refused by the backend", { status: 1 }, "failed with exit code 1"],
  ["cannot start", { status: null, error: new Error("ENOENT") }, "Could not start the Convex CLI"],
])("a bootstrap assertion that %s stops before any token", async (_label, cli, message) => {
  const run = harness({ cli });
  await expect(main(ENV, run.deps)).rejects.toThrow(message);
  expect(run.steps.slice(0, 2)).toEqual(["resolve", "resolve"]);
  expect(run.steps).toHaveLength(3);
  expect(run.written).toEqual([]);
});

test.each([null, "not json", "{}", '{"orgId":""}'])("an assertion that names no organization (%s) stops before any token", async (assertion) => {
  const run = harness({ assertion });
  await expect(main(ENV, run.deps)).rejects.toThrow("returned no organization id");
  expect(run.steps).not.toContain("mint");
});

test.each<[string, Options]>([
  ["another organization", { orgsFor: () => [{ _id: "org-2" }] }],
  ["an assertion vouching for another organization", { assertion: '{"orgId":"org-9"}' }],
  ["a second organization", { orgsFor: () => [{ _id: "org-1" }, { _id: "org-2" }] }],
  ["no organization for the approver", { orgsFor: (token) => token === "jwt-user_approver" ? [] : [{ _id: "org-1" }] }],
])("refuses %s before seeding", async (_label, options) => {
  const run = harness(options);
  await expect(main(ENV, run.deps)).rejects.toThrow("organizations of an E2E seat");
  expect(run.steps).not.toContain("seed");
  expect(run.written).toEqual([]);
});

test("a failure part-way writes no output file", async () => {
  const run = harness({ seedFails: true });
  await expect(main(ENV, run.deps)).rejects.toThrow("sales:create failed: boom");
  expect(run.written).toEqual([]);
  expect(run.logged).toEqual([]);
});

/** A failed run leaves no output file, so a consumer cannot read an earlier run's ids. */
async function inTemporaryDirectory(body: (directory: string) => Promise<void>) {
  const directory = mkdtempSync(path.join(tmpdir(), "e2e-deal-seed-"));
  try {
    await body(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("an earlier run's output file is gone when the marker check fails", async () => {
  await inTemporaryDirectory(async (directory) => {
    const file = path.join(directory, "seed.json");
    writeFileSync(file, "stale");
    const run = harness({ cli: { status: 1 }, argv: ["--out", file] });
    await expect(main(ENV, { ...run.deps, removeFile: undefined })).rejects.toThrow("failed with exit code 1");
    expect(existsSync(file)).toBe(false);
    expect(run.steps.filter((step) => step === "mint" || step.startsWith("call"))).toEqual([]);
    expect(run.written).toEqual([]);
  });
});

test("an output path that cannot be removed fails the run before any lookup", async () => {
  await inTemporaryDirectory(async (directory) => {
    // A directory at the output path: removing it without `recursive` throws.
    const run = harness({ argv: ["--out", directory] });
    await expect(main(ENV, { ...run.deps, removeFile: undefined })).rejects.toThrow(/EISDIR|EPERM|Path is a directory/);
    expect(run.steps).toEqual([]);
    expect(existsSync(directory)).toBe(true);
  });
});

/** The real entry point. Both cases stop at the first two guards, before any import can spawn or connect. */
test.each<[string, Record<string, string>, string]>([
  ["outside GitHub Actions", {}, "only inside GitHub Actions"],
  ["without --out", { GITHUB_ACTIONS: "true" }, "--out <path>"],
])("the real process exits non-zero %s", (_label, env, message) => {
  // Only what Node needs to start: no target, key or secret is inherited.
  const inherited = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot };
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("./e2eDealSeed.mjs", import.meta.url))], {
    env: { ...inherited, ...env, NODE_ENV: "test" }, encoding: "utf8", timeout: 60_000,
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("E2E deal seed failed: ");
  expect(result.stderr).toContain(message);
}, 90_000);

test("retries the product's rate-limit refusal and no other error", async () => {
  const limited = harness({ limited: ["Rate limit exceeded. Try again in 1s"] });
  await main(ENV, limited.deps);
  expect(limited.sleeps).toEqual([1250]);
  expect(limited.written).toHaveLength(1);

  const refused = harness({ limited: ["Not permitted."] });
  await expect(main(ENV, refused.deps)).rejects.toThrow("organizations:listMine failed: Not permitted.");
  expect(refused.sleeps).toEqual([]);
  expect(refused.steps.filter((step) => step.startsWith("call"))).toHaveLength(1);
});
