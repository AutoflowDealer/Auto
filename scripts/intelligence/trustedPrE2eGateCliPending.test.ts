// SCRUM-1151: admission runs before any suite result exists. That expected state
// must not fail the job; every other non-pass still does.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { controllerSha, headSha, scenario, testedSha } from "../../test-utils/trustedPrE2eGateCliScenario";
import { reportVerdict } from "./trustedPrE2eGateCli.mjs";

const AWAITING =
  "Awaiting the trusted authenticated suite; the head stays uncertified until finish.";
const NO_RESULT_YET =
  "The authenticated suite has no result yet. It runs only after the PR preflight succeeds, and this check stays failed until it passes.";
const PREFLIGHT_FAILED = "The secret-free PR preflight did not succeed.";

function report(verdict: Parameters<typeof reportVerdict>[0]) {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  return { exitCode: reportVerdict(verdict), lines: log.mock.calls.flat() };
}

describe("admission while the trusted suite result is pending", () => {
  afterEach(() => vi.restoreAllMocks());

  it("exits 0 with a log line for an in-scope same-repository head and leaves the record red", async () => {
    const { verdict, records } = await scenario({ files: ["app/page.tsx"] });
    expect(report(verdict)).toEqual({ exitCode: 0, lines: [AWAITING] });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ status: "completed", conclusion: "failure" });
  });

  it("says on admission that the suite has no result yet, and still fails the check", async () => {
    const { verdict, records, summary } = await scenario({ files: ["app/page.tsx"] });
    expect(verdict).toMatchObject({ conclusion: "failure", reason: NO_RESULT_YET });
    expect(records[0]).toMatchObject({ conclusion: "failure", output: { title: NO_RESULT_YET } });
    const output = records[0].output as { summary: string };
    expect(output.summary).toContain(NO_RESULT_YET);
    expect(summary).toContain(NO_RESULT_YET);
    expect(`${output.summary}${summary}`).not.toContain(PREFLIGHT_FAILED);
  });

  it.each<[string, Parameters<typeof scenario>[0]]>([
    ["a preflight run that did not succeed", { files: ["app/page.tsx"], mode: "finish", preflight: "failure", envOverride: { E2E_RESULT: undefined } }],
    ["a head that moved before admission", { files: ["app/page.tsx"], prPatch: { head: { sha: "c".repeat(40) } } }],
    ["a fork at admission", { files: ["app/page.tsx"], fork: true }],
  ])("keeps the published reason for %s", async (_label, options) => {
    const { records } = await scenario(options);
    expect(records[0]).toMatchObject({ conclusion: "failure", output: { title: PREFLIGHT_FAILED } });
  });

  it("publishes the suite title for an unset finish result and never publishes reasonCode", async () => {
    const finish = await scenario({ files: ["app/page.tsx"], mode: "finish", envOverride: { E2E_RESULT: undefined } });
    expect(finish.records[0].output).toMatchObject({
      title: "The applicable authenticated suite could not run successfully.",
    });
    const initialize = await scenario({ files: ["app/page.tsx"] });
    const published = JSON.stringify([...finish.publications, ...initialize.publications]);
    expect(published).not.toMatch(/reasonCode|suite-result-pending/);
  });

  it("exits 0 without a log line for a certified verdict", () => {
    expect(report({ conclusion: "success" })).toEqual({ exitCode: 0, lines: [] });
  });

  it.each<[string, Parameters<typeof scenario>[0]]>([
    ["in-scope fork", { files: ["app/page.tsx"], fork: true }],
    ["incomplete file inventory", { files: ["app/page.tsx"], incomplete: true }],
    ["stale head", { files: ["app/page.tsx"], prPatch: { head: { sha: "c".repeat(40) } } }],
    ["unconfirmed gate record", { files: ["app/page.tsx"], listingLag: 99, ownReadFails: true }],
    ["finish without a suite result", { files: ["app/page.tsx"], mode: "finish", envOverride: { E2E_RESULT: undefined } }],
  ])("still exits 1 for %s", async (_label, options) => {
    const { verdict } = await scenario(options);
    expect(report(verdict)).toEqual({ exitCode: 1, lines: [] });
  });
});

// The exit status is decided by the entry point, which only a real process runs.
// The stub replaces fetch with a module that must load before the CLI does.
const STUB = pathToFileURL(path.resolve("test-utils/trustedPrE2eGateFetchStub.ts")).href;

// Only what the event needs; the stub answers the API's copy of the PR.
const PR = { number: 42, base: { ref: "main" }, head: { sha: headSha } };

function runCli(mode: "initialize" | "finish", stubEnv: Record<string, string> = {}) {
  const directory = mkdtempSync(path.join(tmpdir(), "autoflow-g5-cli-"));
  try {
    const event = mode === "initialize"
      ? { pull_request: PR }
      : { workflow_run: { head_sha: headSha, conclusion: "success", pull_requests: [PR] } };
    writeFileSync(path.join(directory, "event.json"), JSON.stringify(event));
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      G5_REPO_ROOT: process.cwd(),
      GITHUB_WORKFLOW_SHA: controllerSha,
      GITHUB_REPOSITORY: "aalzriqat/Auto",
      GITHUB_API_URL: "https://api.github.com",
      GITHUB_SERVER_URL: "https://github.com",
      GITHUB_RUN_ID: "123",
      GITHUB_RUN_ATTEMPT: "1",
      GITHUB_TOKEN: "test-token",
      GITHUB_EVENT_PATH: path.join(directory, "event.json"),
      GITHUB_STEP_SUMMARY: path.join(directory, "summary.md"),
      TESTED_SHA: testedSha,
      ...stubEnv,
    };
    delete env.E2E_RESULT;
    delete env.EVIDENCE_PATH;
    const cli = path.resolve("scripts/intelligence/trustedPrE2eGateCli.mjs");
    // The CLI writes g5/ into its working directory, so it runs in the temp one.
    // The package declares no "type", so Node warns when it reads the stub as ESM.
    const quiet = "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON";
    return spawnSync(process.execPath, [quiet, "--import", STUB, cli, mode], {
      cwd: directory, env, encoding: "utf8", timeout: 45_000,
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe("trusted gate CLI process exit status", { timeout: 60_000 }, () => {
  it("exits 0 and says it is awaiting the suite on admission", () => {
    const { status, stdout, stderr } = runCli("initialize");
    expect({ status, stdout: stdout.trim(), stderr }).toEqual({ status: 0, stdout: AWAITING, stderr: "" });
  });

  it("exits 1 when finish has no suite result", () => {
    const { status, stdout, stderr } = runCli("finish");
    expect({ status, stdout, stderr }).toEqual({ status: 1, stdout: "", stderr: "" });
  });

  it("exits 1 and prints the reason on a refusal", () => {
    const { status, stdout, stderr } = runCli("initialize", { STUB_UNLISTED_RECORD: "1" });
    expect({ status, stdout, stderr: stderr.trim() }).toEqual({
      status: 1,
      stdout: "",
      stderr: "The gate record created by this run could not be confirmed; rerun the admission job.",
    });
  });

  it("keeps a failure code set before the verdict", () => {
    const { status, stdout, stderr } = runCli("initialize", { STUB_PRIOR_EXIT_CODE: "1" });
    expect({ status, stdout: stdout.trim(), stderr }).toEqual({ status: 1, stdout: AWAITING, stderr: "" });
  });
});
