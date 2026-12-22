// @vitest-environment node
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
  limited?: string[];
  seedFails?: boolean;
  argv?: string[];
};

/** Fakes for every dependency, recording the order in which `main` uses them. */
function harness({ orgsFor = () => [{ _id: "org-1" }], assertion = '{"orgId":"org-1"}', limited = [], seedFails = false,
  argv = ["--out", "seed.json"] }: Options = {}) {
  const steps: string[] = [];
  const written: Array<[string, string]> = [];
  const logged: string[] = [];
  const sleeps: number[] = [];
  const refusals = [...limited];
  const deps = {
    argv,
    resolveId: async (email: string) => {
      steps.push("resolve");
      return email === ENV.E2E_LOGIN_USER ? "user_primary" : "user_approver";
    },
    runFunction: async (options: Parameters<NonNullable<NonNullable<Parameters<typeof main>[1]>["runFunction"]>>[0]) => {
      steps.push(`${options.functionName} ${JSON.stringify(options.args)}`);
      options.spawnCli?.("pnpm", [], {});
    },
    spawnCli: () => ({ status: 0, stdout: assertion }),
    mintToken: async ({ userId }: { userId: string }) => {
      steps.push("mint");
      return { jwt: `jwt-${userId}`, sessionId: "sess" };
    },
    fetchImpl: (async (_url: string, init: { headers: Record<string, string>; body: string }) => {
      const token = init.headers.Authorization.replace("Bearer ", "");
      const { path } = JSON.parse(init.body);
      steps.push(`call ${path}`);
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
    log: (line: string) => { logged.push(line); },
  };
  return { steps, written, logged, sleeps, deps };
}

test("asserts the deployment before minting, checks both seats, then writes the result without any secret", async () => {
  const run = harness();
  await main(ENV, run.deps);
  expect(run.steps).toEqual([
    "resolve", "resolve",
    'e2eBootstrap:assertE2EBootstrap {"primaryClerkUserId":"user_primary","approverClerkUserId":"user_approver","expectedCloudUrl":"http://127.0.0.1:3210"}',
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

test("a failing bootstrap assertion stops before any token", async () => {
  const run = harness();
  run.deps.runFunction = async () => { throw new Error("e2eBootstrap:assertE2EBootstrap failed with exit code 1."); };
  await expect(main(ENV, run.deps)).rejects.toThrow("exit code 1");
  expect(run.steps).toEqual(["resolve", "resolve"]);
});

test.each([null, "not json", "{}", '{"orgId":""}'])("an assertion that names no organization (%s) stops before any token", async (assertion) => {
  const run = harness({ assertion });
  await expect(main(ENV, run.deps)).rejects.toThrow("returned no organization id");
  expect(run.steps).not.toContain("mint");
});

test.each<[string, (token: string) => unknown]>([
  ["another organization", () => [{ _id: "org-2" }]],
  ["a second organization", () => [{ _id: "org-1" }, { _id: "org-2" }]],
  ["no organization for the approver", (token) => token === "jwt-user_approver" ? [] : [{ _id: "org-1" }]],
])("refuses %s before seeding", async (_label, orgsFor) => {
  const run = harness({ orgsFor });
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
