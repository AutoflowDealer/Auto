// @vitest-environment node
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createVehicleForRehearsal } from "./accountingRehearsalCases.mjs";
import { main, seedE2EDeals } from "./e2eDealSeed.mjs";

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
  cli?: { status: number | null; error?: Error; stderr?: string };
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
      "The environment check failed."],
    ["without two variables", { ...ENV, CLERK_SECRET_KEY: undefined, E2E_APPROVER_USER: "  " }, ["--out", "s.json"],
      "The environment check failed: missing CLERK_SECRET_KEY, E2E_APPROVER_USER."],
  ])("%s", async (_label, env, argv, message) => {
    const run = harness({ argv });
    await expect(main(env, run.deps)).rejects.toThrow(message);
    expect(run.steps).toEqual([]);
    expect(run.written).toEqual([]);
  });
});

test.each<[string, Options["cli"], string]>([
  ["is refused by the backend", { status: 1 }, "The bootstrap assertion failed (exit code 1)."],
  ["cannot start", { status: null, error: new Error("ENOENT") }, "The bootstrap assertion failed."],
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
    await expect(main(ENV, { ...run.deps, removeFile: undefined })).rejects.toThrow("The bootstrap assertion failed (exit code 1).");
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

function runProcess(env: Record<string, string>, args: string[] = []) {
  // Only what Node needs to start: no target, key or secret is inherited.
  const inherited = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot };
  return spawnSync(process.execPath, [fileURLToPath(new URL("./e2eDealSeed.mjs", import.meta.url)), ...args], {
    env: { ...inherited, ...env, NODE_ENV: "test" }, encoding: "utf8", timeout: 60_000,
  });
}

/** The real entry point. Both cases stop at the first two guards, before any import can spawn or connect. */
test.each<[string, Record<string, string>, string]>([
  ["outside GitHub Actions", {}, "only inside GitHub Actions"],
  ["without --out", { GITHUB_ACTIONS: "true" }, "--out <path>"],
])("the real process exits non-zero %s", (_label, env, message) => {
  const result = runProcess(env);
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
  await expect(main(ENV, refused.deps)).rejects.toThrow("The product command organizations:listMine failed.");
  expect(refused.sleeps).toEqual([]);
  expect(refused.steps.filter((step) => step.startsWith("call"))).toHaveLength(1);
});

describe("what a failure prints, in job logs that are public", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  const CANARIES = ["user_canary", "canary@example", "canary-token", "canary-target", "canary-domain"];
  const LEAK = "user_canary canary@example canary-token";

  /** Everything the run could put in a log: the console, the injected log and the error itself. */
  function capture(logged: string[]) {
    const printed: string[] = [];
    const keep = (...parts: unknown[]) => { printed.push(parts.map(String).join(" ")); };
    vi.spyOn(console, "log").mockImplementation(keep);
    vi.spyOn(console, "info").mockImplementation(keep);
    vi.spyOn(console, "warn").mockImplementation(keep);
    vi.spyOn(console, "error").mockImplementation(keep);
    vi.spyOn(console, "debug").mockImplementation(keep);
    return async (run: Promise<unknown>) => {
      const error = await run.then(() => new Error("the run did not fail"), (reason: Error) => reason);
      const everything = [...printed, ...logged, error.message, String(error.stack), String(error.cause ?? "")].join("\n");
      expect(CANARIES.filter((canary) => everything.includes(canary))).toEqual([]);
      return error;
    };
  }

  test("the assertion child's output is captured, never inherited or printed", async () => {
    const run = harness();
    const stdio: unknown[] = [];
    const spawnCli = (_command: string, _args: string[], options: object) => {
      const wanted = (options as { stdio: unknown }).stdio;
      stdio.push(wanted);
      // An inherited stream reaches the job log without passing through this process.
      if (!Array.isArray(wanted) || wanted[2] !== "pipe") console.error(LEAK);
      return { status: 1, stdout: LEAK, stderr: LEAK };
    };
    const error = await capture(run.logged)(main(ENV, { ...run.deps, spawnCli }));
    expect(stdio).toEqual([["ignore", "pipe", "pipe"]]);
    expect(error.message).toBe("The bootstrap assertion failed (exit code 1).");
  });

  test("an identity lookup refusal keeps only its status", async () => {
    vi.stubGlobal("fetch", async () => new Response(LEAK, { status: 401 }));
    const run = harness();
    const env = { ...ENV, E2E_LOGIN_USER: "canary-person@canary-domain.example" };
    const error = await capture(run.logged)(main(env, { ...run.deps, resolveId: undefined }));
    expect(error.message).toBe("The identity lookup of the primary seat failed (HTTP 401).");
  });

  test("an identity lookup refusal for the approver names that seat", async () => {
    const run = harness();
    const resolveId = async (email: string) => {
      if (email === ENV.E2E_APPROVER_USER) throw new Error(`Clerk rejected the user lookup for ${LEAK} (HTTP 403).`);
      return "user_primary";
    };
    const error = await capture(run.logged)(main(ENV, { ...run.deps, resolveId }));
    expect(error.message).toBe("The identity lookup of the approver seat failed (HTTP 403).");
  });

  test.each<[number, string, string]>([
    [500, JSON.stringify({ status: "error", errorMessage: "boom (HTTP 418)" }), " (HTTP 500)"],
    [502, "<html>(HTTP 418)</html>", " (HTTP 502)"],
    [200, JSON.stringify({ status: "error", errorMessage: "boom (HTTP 418)" }), ""],
  ])("a product command answered %s reports that status, not digits from its body", async (status, body, shown) => {
    const run = harness();
    const fetchImpl = (async () => new Response(body, { status })) as typeof fetch;
    const error = await capture(run.logged)(main(ENV, { ...run.deps, fetchImpl }));
    expect(error.message).toBe(`The product command organizations:listMine failed${shown}.`);
  });

  test("a rate-limited attempt's status is not reported for a later attempt that got no response", async () => {
    let attempts = 0;
    const fetchImpl = (async () => {
      if (attempts++ > 0) throw new TypeError("fetch failed: canary-target");
      return new Response(JSON.stringify({ status: "error", errorMessage: "Rate limit exceeded. Try again in 1s" }), { status: 429 });
    }) as typeof fetch;
    const run = harness();
    const error = await capture(run.logged)(main(ENV, { ...run.deps, fetchImpl }));
    expect(attempts).toBe(2);
    expect(error.message).toBe("The product command organizations:listMine failed.");
  });

  test("a token request that gets no response reports no status", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      if (calls++ > 0) throw new TypeError("fetch failed: canary-target");
      return new Response('{"id":"sess_abcdefgh12345678"}');
    }) as typeof fetch;
    const run = harness();
    const error = await capture(run.logged)(main(ENV, { ...run.deps, mintToken: undefined, fetchImpl }));
    expect(error.message).toBe("The token mint failed.");
  });

  test("an identity lookup error that only quotes the server reports no status", async () => {
    const run = harness();
    const resolveId = async () => {
      throw new SyntaxError('Unexpected token, "canary-token (HTTP 418)" is not valid JSON');
    };
    const error = await capture(run.logged)(main(ENV, { ...run.deps, resolveId }));
    expect(error.message).toBe("The identity lookup of the primary seat failed.");
  });

  test.each<[string, number]>([["the session", 0], ["the token", 1]])(
    "a Clerk refusal of %s keeps only its status", async (_label, succeeded) => {
      let calls = 0;
      const fetchImpl = (async () => calls++ < succeeded
        ? new Response('{"id":"sess_abcdefgh12345678"}')
        : new Response(LEAK, { status: 422 })) as typeof fetch;
      const run = harness();
      const error = await capture(run.logged)(main(ENV, { ...run.deps, mintToken: undefined, fetchImpl }));
      expect(error.message).toBe("The token mint failed (HTTP 422).");
    });

  test("a refused product command names its path and nothing the server said", async () => {
    const run = harness({ limited: [LEAK] });
    const error = await capture(run.logged)(main(ENV, run.deps));
    expect(error.message).toBe("The product command organizations:listMine failed.");
  });

  test("a command refused during the seed names its path, and the vehicle retry still reads the refusal", async () => {
    const limit = "Rate limit exceeded. Try again in 1s";
    // mustCall gives up after five refusals; the sixth attempt is the vehicle helper's own retry.
    const replies = [...Array<string>(5).fill(limit), LEAK];
    let attempts = 0;
    const run = harness();
    const fetchImpl = (async (url: string, init: { headers: Record<string, string>; body: string }) => {
      if (!init.body.includes("vehicles:create")) return run.deps.fetchImpl(url, init);
      return new Response(JSON.stringify({ status: "error", errorMessage: replies[attempts++] }));
    }) as typeof fetch;
    const seed: typeof run.deps.seed = async (input) => {
      const { primary } = input as unknown as Parameters<typeof seedE2EDeals>[0];
      await createVehicleForRehearsal(primary, {}, { sleep: async () => {} });
      return { orgId: "org-1" };
    };
    const error = await capture(run.logged)(main(ENV, { ...run.deps, fetchImpl, seed }));
    expect(attempts).toBe(6);
    expect(error.message).toBe("The product command vehicles:create failed.");
  });

  test("a wrong organization is reported by its label alone", async () => {
    const run = harness({ orgsFor: () => [{ _id: "org-canary-token" }] });
    const error = await capture(run.logged)(main(ENV, run.deps));
    expect(error.message).toBe("organizations of an E2E seat: not exactly the asserted organization");
  });

  test.each<[string, Record<string, string | undefined>, string]>([
    ["a cloud target", {
      CONVEX_SELF_HOSTED_URL: undefined, CONVEX_SELF_HOSTED_ADMIN_KEY: undefined, CONVEX_DEPLOY_KEY: "preview:team:project|abc",
      CONVEX_PREVIEW_NAME: "pr-1", NEXT_PUBLIC_CONVEX_URL: "https://canary-target.example.com",
    }, ": missing CONVEX_SELF_HOSTED_URL, CONVEX_SELF_HOSTED_ADMIN_KEY"],
    ["a local target", { CONVEX_SELF_HOSTED_URL: "http://canary-target.example.com" }, ""],
  ])("a refused environment does not print %s", async (_label, overrides, names) => {
    const run = harness();
    const error = await capture(run.logged)(main({ ...ENV, ...overrides }, run.deps));
    expect(error.message).toBe(`The environment check failed${names}.`);
  });

  test("a seat's organization list that is not an array is refused", async () => {
    const run = harness({ orgsFor: () => ({ length: 1, 0: { _id: "org-1" } }) });
    const error = await capture(run.logged)(main(ENV, run.deps));
    expect(error.message).toBe("organizations of an E2E seat: not exactly the asserted organization");
    expect(run.steps).not.toContain("seed");
  });

  test("an unexpected currency is not printed", async () => {
    const run = harness();
    const primary = (async () => ({ currency: "canary-token" })) as Parameters<typeof seedE2EDeals>[0]["primary"];
    const error = await capture(run.logged)(seedE2EDeals({ primary, approver: primary, orgId: "org-1", now: () => 0 }));
    expect(error.message).toBe("organization currency is not JOD");
  });

  test("the real process prints a fixed text for an error that is not the seed's own", async () => {
    await inTemporaryDirectory(async (directory) => {
      // A directory at --out makes the removal throw, before anything reads a target.
      const result = runProcess({ GITHUB_ACTIONS: "true" }, ["--out", directory]);
      expect(result.status).toBe(1);
      // Node may add its own module warnings, so only the seed's line is matched exactly.
      expect(result.stderr.split(/\r?\n/)).toContain("E2E deal seed failed: unexpected error");
      expect(result.stderr).not.toContain("e2e-deal-seed-");
    });
  }, 90_000);
});
