// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { evaluatePlaywright, runPrScenarios } from "./prRunner.mjs";

// SCRUM-1223: the nightly library runs the role audit once per role and joins the six reports here. A record bound to
// the audit spec passes only when every role ran its test and passed on the first attempt.
// Only the Playwright listing subprocess is replaced; the judge, discovery join and verdicts are real.
vi.mock("node:child_process", async importOriginal => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return { ...actual, spawnSync: vi.fn(actual.spawnSync) };
});
const realSpawnSync = createRequire(import.meta.url)("node:child_process").spawnSync as typeof spawnSync;

const ROLES = ["OWNER", "MANAGER", "SALES", "RECEPTION", "ACCOUNTANT", "SENIOR_ACCOUNTANT"];
const SPEC = "playwright/tests/audit-role-access.spec.ts";
const TITLE = "approval screen renders authorized queue or explicit role refusal";
const record = { id: "role", domain: "screen", status: "active", level: "browser", sourceGlobs: ["app/**"], impl: { file: SPEC, testName: TITLE } };

let root = "";
beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), "pr-role-audit-"));
  mkdirSync(path.join(root, "playwright", "tests"), { recursive: true });
  mkdirSync(path.join(root, "regression", "scenarios"), { recursive: true });
  writeFileSync(path.join(root, SPEC), "");
  writeFileSync(path.join(root, "playwright", "tests", "other.spec.ts"), "");
  writeFileSync(path.join(root, "playwright.role-audit.config.ts"), "export default {};\n");
  writeFileSync(path.join(root, "playwright.config.ts"), "export default {};\n");
  writeFileSync(path.join(root, "regression", "scenarios", "role.scenario.json"), JSON.stringify(record));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const configOf = (file: string) => ({ version: "1.61.1", configFile: path.join(root, file), rootDir: path.join(root, "playwright", "tests"),
  argv: [process.execPath, "playwright/cli.js", "test"],
  projects: [{ id: "role-regressions", name: "role-regressions", testDir: path.join(root, "playwright", "tests"), testMatch: ["**/*"], testIgnore: [] as string[] }] });
const reportOf = (file: string, test: object | null) => ({ errors: [] as object[], config: configOf(file),
  suites: [{ specs: test ? [{ file: "audit-role-access.spec.ts", title: TITLE, tests: [test] }] : [] }] });
const execution = (status = "expected", results = [{ status: "passed", retry: 0 }]) =>
  ({ projectId: "role-regressions", projectName: "role-regressions", status, expectedStatus: "passed", results });
const roleReport = (test: object | null = execution()) => reportOf("playwright.role-audit.config.ts", test);
const roleSources = (override: Record<string, ReturnType<typeof roleReport> | null> = {}) => ROLES.flatMap(role => {
  const report = role in override ? override[role] : roleReport();
  return report ? [{ configName: `role-audit-${role}`, report }] : [];
});

function withListing<T>(callback: () => T, alsoListOther: string[] = []): T {
  // As in the repository, only the role audit config lists the audit spec, and it also collects other specs.
  const spec = (name: string, title: string) => ({ file: name, title, tests: [{ projectId: "role-regressions", status: "skipped", results: [] }] });
  const listed = (file: string) => ({ errors: [], config: configOf(file), suites: [{ specs: [
    file === "playwright.role-audit.config.ts" ? spec("audit-role-access.spec.ts", TITLE) : spec("other.spec.ts", "other"),
    ...(alsoListOther.includes(file) ? [spec("other.spec.ts", "other")] : []),
  ] }] });
  vi.mocked(spawnSync).mockImplementation((command, args, options) => {
    if (Array.isArray(args) && args.includes("--list")) {
      const file = path.basename(args[args.indexOf("--config") + 1]);
      return { status: 0, stdout: JSON.stringify(listed(file)), stderr: "", signal: null, pid: 1, output: [] } as ReturnType<typeof spawnSync>;
    }
    return realSpawnSync(command, args as string[], options as Parameters<typeof spawnSync>[2]);
  });
  try { return callback(); } finally { vi.mocked(spawnSync).mockImplementation(realSpawnSync); }
}
const judge = (sources: object[]) => withListing(() => evaluatePlaywright([record] as never, sources as never, root)[0].code);

describe("SCRUM-1223 role audit evidence in the regression library", () => {
  it("passes when all six roles ran the test and passed on the first attempt", () => {
    expect(judge(roleSources())).toBe("PASS");
  });

  it.each(ROLES)("fails when the %s report is missing", role => {
    expect(judge(roleSources({ [role]: null }))).toBe("ROLE_AUDIT_EVIDENCE_NOT_JOINED");
  });

  it.each([
    ["did not run the test", () => roleReport(null), "ROLE_AUDIT_EVIDENCE_NOT_JOINED"],
    ["skipped it", () => roleReport(execution("skipped", [{ status: "skipped", retry: 0 }])), "TEST_SKIPPED"],
    ["passed it only on a retry", () => roleReport(execution("flaky", [{ status: "failed", retry: 0 }, { status: "passed", retry: 1 }])), "TEST_FLAKY"],
    ["reports a retry attempt", () => roleReport(execution("expected", [{ status: "passed", retry: 1 }])), "TEST_EXECUTION_UNVERIFIED"],
    ["failed it", () => roleReport(execution("unexpected", [{ status: "failed", retry: 0 }])), "TEST_FAILED"],
    ["has a run error", () => ({ ...roleReport(), errors: [{}] }), "PLAYWRIGHT_REPORT_INVALID"],
  ])("fails when one role %s", (_case, report, code) => {
    // Built here: the reports name files under `root`, which exists only once beforeAll has run.
    expect(judge(roleSources({ SALES: report() }))).toBe(code);
  });

  it("does not take a report from another config as a role's evidence", () => {
    expect(judge(roleSources({ SALES: reportOf("playwright.config.ts", execution()) }))).toBe("PLAYWRIGHT_CONFIG_MISMATCH");
    expect(judge([{ configName: "tests", report: reportOf("playwright.config.ts", execution()) }])).toBe("ROLE_AUDIT_EVIDENCE_NOT_JOINED");
  });

  it("does not demand a role config run from another record whose spec that config also collects", () => {
    const other = { ...record, id: "other", impl: { file: "playwright/tests/other.spec.ts", testName: "other" } };
    const own = { ...reportOf("playwright.config.ts", null), suites: [{ specs: [{ file: "other.spec.ts", title: "other", tests: [execution()] }] }] };
    const sources = [{ configName: "tests", report: own }, ...roleSources()];
    const code = withListing(() => evaluatePlaywright([other] as never, sources as never, root)[0].code, ["playwright.role-audit.config.ts"]);
    expect(code).toBe("PASS");
  });

  it("the full tier accepts the six role reports beside its required reports", () => {
    const required = ["tests", "visual", "opening-visual", "scenarios", "opening-proof", "readiness"];
    const files: Record<string, string> = { tests: "playwright.config.ts", visual: "playwright.visual.config.ts",
      "opening-visual": "playwright.opening.visual.config.ts", scenarios: "playwright.scenarios.config.ts",
      "opening-proof": "playwright.opening-proof.config.ts", readiness: "playwright.readiness.config.ts" };
    for (const file of Object.values(files)) writeFileSync(path.join(root, file), "export default {};\n");
    const others = required.map(configName => ({ configName, report: reportOf(files[configName], null) }));
    const summary = withListing(() => runPrScenarios({ root, tier: "full", playwrightReports: [...others, ...roleSources()] }));
    expect(summary).toMatchObject({ verdict: "PASS", selected: 1, passed: 1, issues: [] });
  });
});
