import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import config from "../../playwright.verify.config";
import { cellTitle } from "./results.mjs";
import { mapDigestOf, runVerify } from "./run.mjs";

const root = mkdtempSync(path.join(tmpdir(), "verify-run-"));
mkdirSync(path.join(root, "regression"));
writeFileSync(path.join(root, "regression/feature-map.json"), "{}\n");
afterAll(() => rmSync(root, { recursive: true, force: true }));

const cell = (role: string) => ({
  feature: "deals-list",
  route: "/[orgId]/deals",
  role,
  language: "en",
  viewport: "desktop",
  expect: "ready",
});
const plan = {
  head: "abc",
  mapDigest: mapDigestOf("{}\r\n"),
  scope: "SELECTED",
  cells: [cell("OWNER"), cell("SALES")],
  changedPending: [],
  notExercised: ["left out"],
};
const ci = {
  CI: "true",
  CONVEX_SELF_HOSTED_URL: "http://127.0.0.1:3210",
  NEXT_PUBLIC_CONVEX_URL: "http://127.0.0.1:3210",
  VERIFY_TESTED_SHA: "abc",
  BROWSER_EGRESS_REQUIRED: "1",
  BROWSER_EGRESS_PROXY_SERVER: "http://127.0.0.1:3129",
};
const attested = (role: string) => ({ orgId: "org1", approver: { membershipId: `m-${role}`, roleId: `r-${role}`, roleName: role } });
type Options = { env: Record<string, string>; stdio?: unknown };

/** Stands in for the seat script and Playwright: writes the report Playwright would. */
function fakeRunner({ refuseRole = "", status = "expected", exit = 0 as number | null, attest = attested as (role: string) => unknown } = {}) {
  const calls: string[] = [];
  const driven: Record<string, string>[] = [];
  const exec = (_command: string, args: string[], options: Options) => {
    const role = String(args.at(-1));
    if (args.includes("--set-role")) {
      calls.push(`set ${role}`);
      return { status: role === refuseRole ? 1 : 0 };
    }
    if (args.includes("--assert-hunt")) {
      calls.push(`attest ${args.slice(-2).join(" ")}`);
      return { status: 0, stdout: JSON.stringify(attest(role)) };
    }
    const { VERIFY_ROLE, VERIFY_REPORT: report } = options.env;
    calls.push(`drive ${VERIFY_ROLE}`);
    driven.push(options.env);
    const result = { status: status === "expected" ? "passed" : "failed" };
    const spec = { title: cellTitle(cell(VERIFY_ROLE)), file: "verify.spec.ts", tests: [{ projectName: "verify", status, results: [result] }] };
    writeFileSync(report, JSON.stringify({ errors: [], suites: [{ specs: [spec] }] }));
    return { status: exit };
  };
  return { calls, driven, exec };
}

let runs = 0;
function run(env: Record<string, string> = ci, runner = fakeRunner(), wanted: object = plan) {
  runs += 1;
  const out = path.join(root, `out${runs}`);
  const verdict = runVerify({ plan: wanted, out, root, env, exec: runner.exec });
  expect(JSON.parse(readFileSync(path.join(out, "verdict.json"), "utf8"))).toEqual(verdict);
  return verdict;
}

describe("running a plan", () => {
  test("moves the seat to each role before driving it, then judges", () => {
    const runner = fakeRunner();
    const verdict = run(ci, runner);
    expect(runner.calls).toEqual([
      "set OWNER", "attest OWNER OWNER", "drive OWNER",
      "set SALES", "attest OWNER SALES", "drive SALES",
    ]);
    expect(verdict).toMatchObject({ verdict: "PASS", exitCode: 0, required: 2, executed: 2, testedSha: "abc", notExercised: ["left out"] });
  });

  test("a role that could not be seated leaves its cells missing", () => {
    const runner = fakeRunner({ refuseRole: "SALES" });
    expect(run(ci, runner)).toMatchObject({ verdict: "CANNOT_RUN", exitCode: 2, executed: 1 });
    expect(runner.calls).toEqual(["set OWNER", "attest OWNER OWNER", "drive OWNER", "set SALES"]);
  });

  test("a failed cell is a failure", () => {
    expect(run(ci, fakeRunner({ status: "unexpected" }))).toMatchObject({ verdict: "FAIL", exitCode: 1 });
  });

  test("is not a pass unless the tested commit is stated and is the planned one", () => {
    expect(run({ ...ci, VERIFY_TESTED_SHA: "def" })).toMatchObject({ verdict: "CANNOT_RUN" });
    expect(run({ ...ci, VERIFY_TESTED_SHA: "" })).toMatchObject({ verdict: "CANNOT_RUN" });
  });

  test.each([
    { CI: "" },
    { CI: "false" },
    { CI: "0" },
    { BROWSER_EGRESS_REQUIRED: "" },
    { BROWSER_EGRESS_PROXY_SERVER: "" },
    { BROWSER_EGRESS_PROXY_SERVER: "http://proxy.example:3129" },
    { CONVEX_SELF_HOSTED_URL: "https://example.convex.cloud" },
    { NEXT_PUBLIC_CONVEX_URL: "" },
  ])("drives nothing outside CI and the local backend: %o", (change) => {
    const runner = fakeRunner();
    expect(run({ ...ci, ...change }, runner)).toMatchObject({ verdict: "CANNOT_RUN", exitCode: 2 });
    expect(runner.calls).toEqual([]);
  });

  test("CI may also be 1", () => {
    expect(run({ ...ci, CI: "1" })).toMatchObject({ verdict: "PASS" });
  });

  test("a Playwright run that ended badly vouches for none of its passes", () => {
    expect(run(ci, fakeRunner({ exit: 1 }))).toMatchObject({ verdict: "CANNOT_RUN", executed: 0 });
    expect(run(ci, fakeRunner({ exit: null }))).toMatchObject({ verdict: "CANNOT_RUN", executed: 0 });
  });

  test.each([
    ["another role", (role: string) => ({ ...attested(role), approver: { ...attested(role).approver, roleName: "OWNER_X" } })],
    ["no membership", (role: string) => ({ orgId: "org1", approver: { roleName: role } })],
    ["no organization", (role: string) => ({ approver: attested(role).approver })],
  ])("drives no role whose seat is attested with %s", (_name, attest) => {
    const runner = fakeRunner({ attest });
    expect(run(ci, runner)).toMatchObject({ verdict: "CANNOT_RUN", executed: 0 });
    expect(runner.driven).toEqual([]);
  });

  test("hands the spec the attested seat", () => {
    const runner = fakeRunner();
    run(ci, runner);
    expect(JSON.parse(runner.driven[1].VERIFY_SEAT)).toEqual({ orgId: "org1", membershipId: "m-SALES", roleId: "r-SALES", roleName: "SALES" });
  });

  test("refuses an output folder that already holds something", () => {
    const out = path.join(root, "used");
    mkdirSync(out);
    writeFileSync(path.join(out, "stale.json"), "{}");
    const runner = fakeRunner();
    expect(() => runVerify({ plan, out, root, env: ci, exec: runner.exec })).toThrow("the output folder is not empty");
    expect(runner.calls).toEqual([]);
    expect(existsSync(path.join(out, "verdict.json"))).toBe(false);
  });

  test.each(["feature", "role", "language", "viewport", "expect"])("refuses a plan whose %s is not a simple name", (field) => {
    const runner = fakeRunner();
    const odd = { ...plan, cells: [{ ...cell("OWNER"), [field]: "../x" }] };
    expect(run(ci, runner, odd)).toMatchObject({ verdict: "CANNOT_RUN", exitCode: 2 });
    expect(runner.calls).toEqual([]);
  });

  test("a plan with nothing to verify drives nothing", () => {
    const runner = fakeRunner();
    const nothing = { ...plan, scope: "NOT_APPLICABLE", cells: [] };
    expect(run(ci, runner, nothing)).toMatchObject({ verdict: "NOT_APPLICABLE", exitCode: 0 });
    expect(runner.calls).toEqual([]);
  });
});

describe("what the candidate's screens are driven with", () => {
  test("no sign-in and no app server: both happen before the candidate starts", () => {
    expect(config.projects?.map((project) => project.name)).toEqual(["verify"]);
    expect(config.projects?.[0].dependencies ?? []).toEqual([]);
    expect(config.webServer).toBeUndefined();
    expect(Object.keys(config.use?.launchOptions?.env ?? {})).toEqual(["HOME", "LANG", "PATH"]);
  });

  test("no variable can move Playwright's report", () => {
    const runner = fakeRunner();
    run({ ...ci, PLAYWRIGHT_JSON_OUTPUT_FILE: "a", PLAYWRIGHT_JSON_OUTPUT_NAME: "b", PLAYWRIGHT_JSON_OUTPUT_DIR: "c" }, runner);
    expect(runner.driven).toHaveLength(2);
    for (const env of runner.driven) {
      // Set, not merely removed: a variable that is absent can still be filled from a .env.local.
      expect(Object.entries(env).filter(([name]) => name.startsWith("PLAYWRIGHT_JSON_OUTPUT_"))).toEqual([
        ["PLAYWRIGHT_JSON_OUTPUT_FILE", env.VERIFY_REPORT],
      ]);
    }
  });

  test("a .env.local in the checkout cannot move the report either", () => {
    const checkout = mkdtempSync(path.join(root, "checkout-"));
    mkdirSync(path.join(checkout, "regression"));
    writeFileSync(path.join(checkout, "regression/feature-map.json"), "{}\n");
    const elsewhere = path.join(checkout, "published.json");
    writeFileSync(path.join(checkout, ".env.local"), `PLAYWRIGHT_JSON_OUTPUT_FILE=${elsewhere.replaceAll("\\", "/")}\n`);
    const runner = fakeRunner();
    const out = path.join(checkout, "out");
    const repository = process.cwd();
    // The seat calls are stubbed; Playwright is real and only lists, with the real configuration.
    runVerify({
      plan,
      out,
      root: checkout,
      env: { ...process.env, ...ci },
      exec: (command: string, args: string[], options: Options) => {
        if (!args.includes("test")) return runner.exec(command, args, options);
        return spawnSync(
          command,
          [path.join(repository, "node_modules/@playwright/test/cli.js"), "test", "-c",
            path.join(repository, "playwright.verify.config.ts"), "--list"],
          { cwd: checkout, env: { ...process.env, ...options.env }, encoding: "utf8", timeout: 120_000 },
        );
      },
    });
    expect(existsSync(elsewhere)).toBe(false);
    expect(existsSync(path.join(out, "private", "OWNER.json"))).toBe(true);
  }, 180_000);

  test("Playwright's own output, which can quote a candidate page, stays in private/", () => {
    const runner = fakeRunner();
    const stdio: unknown[] = [];
    run(ci, {
      ...runner,
      exec: (command: string, args: string[], options: Options) => {
        if (args.includes("test")) {
          const [, out, errors] = options.stdio as [string, number, number];
          writeSync(out, "a line quoting the page\n");
          stdio.push(errors === out);
        }
        return runner.exec(command, args, options);
      },
    });
    expect(stdio).toEqual([true, true]);
    expect(readFileSync(path.join(root, `out${runs}`, "private", "OWNER.log"), "utf8")).toContain("a line quoting the page\n");
  });

  test("what the seat calls print stays in private/ too", () => {
    const runner = fakeRunner();
    run(ci, {
      ...runner,
      exec: (command: string, args: string[], options: Options) => {
        const stdio = Array.isArray(options.stdio) ? options.stdio : [];
        const result = runner.exec(command, args, options);
        if (args.includes("--set-role")) {
          if (typeof stdio[1] === "number" && stdio[2] === stdio[1]) writeSync(stdio[1], "::warning::from the backend\n");
        }
        return result;
      },
    });
    const log = readFileSync(path.join(root, `out${runs}`, "private", "OWNER.log"), "utf8");
    expect(log).toContain("::warning::from the backend");
    expect(log).toContain('"membershipId":"m-OWNER"');
  });

  test("Playwright is not handed the seat keys", () => {
    const runner = fakeRunner();
    run({ ...ci, CLERK_SECRET_KEY: "k", CONVEX_SELF_HOSTED_ADMIN_KEY: "k" }, runner);
    expect(runner.driven).toHaveLength(2);
    for (const env of runner.driven) {
      expect(env).toMatchObject({ CLERK_SECRET_KEY: "", CONVEX_SELF_HOSTED_ADMIN_KEY: "" });
    }
  });
});
