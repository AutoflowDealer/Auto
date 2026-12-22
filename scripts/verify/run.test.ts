import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
};

/** Stands in for the seat script and Playwright: writes the report Playwright would. */
function fakeRunner({ refuseRole = "", status = "expected" } = {}) {
  const calls: string[] = [];
  const driven: Record<string, string>[] = [];
  const exec = (_command: string, args: string[], options: { env: Record<string, string> }) => {
    if (args.includes("--set-role")) {
      calls.push(`set ${args.at(-1)}`);
      return { status: args.at(-1) === refuseRole ? 1 : 0 };
    }
    const { VERIFY_ROLE: role, VERIFY_REPORT: report } = options.env;
    calls.push(`drive ${role}`);
    driven.push(options.env);
    const spec = { title: cellTitle(cell(role)), file: "verify.spec.ts", tests: [{ projectName: "verify", status, results: [{}] }] };
    writeFileSync(report, JSON.stringify({ errors: [], suites: [{ specs: [spec] }] }));
    return { status: 0 };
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
    expect(runner.calls).toEqual(["set OWNER", "drive OWNER", "set SALES", "drive SALES"]);
    expect(verdict).toMatchObject({ verdict: "PASS", exitCode: 0, required: 2, executed: 2, testedSha: "abc", notExercised: ["left out"] });
  });

  test("a role that could not be seated leaves its cells missing", () => {
    const runner = fakeRunner({ refuseRole: "SALES" });
    expect(run(ci, runner)).toMatchObject({ verdict: "CANNOT_RUN", exitCode: 2, executed: 1 });
    expect(runner.calls).toEqual(["set OWNER", "drive OWNER", "set SALES"]);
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
    { CONVEX_SELF_HOSTED_URL: "https://example.convex.cloud" },
    { NEXT_PUBLIC_CONVEX_URL: "" },
  ])("drives nothing outside CI and the local backend: %o", (change) => {
    const runner = fakeRunner();
    expect(run({ ...ci, ...change }, runner)).toMatchObject({ verdict: "CANNOT_RUN", exitCode: 2 });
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

  test("Playwright is not handed the seat keys", () => {
    const runner = fakeRunner();
    run({ ...ci, CLERK_SECRET_KEY: "k", CONVEX_SELF_HOSTED_ADMIN_KEY: "k" }, runner);
    expect(runner.driven).toHaveLength(2);
    for (const env of runner.driven) {
      expect(env).toMatchObject({ CLERK_SECRET_KEY: "", CONVEX_SELF_HOSTED_ADMIN_KEY: "" });
    }
  });
});
