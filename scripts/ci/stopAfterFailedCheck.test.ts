/**
 * docs/adr/2026-12-23-scrum1151-stop-slices-after-lint.md: a pull request's test
 * slice stops only on a proven `lint` or `type-check` failure in its own run.
 * `main` runs here with GitHub's answer replaced by a fake fetch. The real CLI runs
 * in a child process with the same fake, to show that its exit code is main's answer.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, test, vi } from "vitest";
import { decideStop, main } from "./stopAfterFailedCheck.mjs";

type Job = { name: string; status: string; conclusion: string | null };
const job = (name: string, conclusion: string | null = "success", status = "completed"): Job => ({ name, status, conclusion });
const listed = (jobs: Job[], total = jobs.length) => JSON.stringify({ total_count: total, jobs });

const ENV: Record<string, string> = { GITHUB_EVENT_NAME: "pull_request", GITHUB_REPOSITORY: "o/r", GITHUB_RUN_ID: "77", GITHUB_SHA: "a".repeat(40), GH_TOKEN: "test-token" };
const JOBS_URL = "https://api.github.com/repos/o/r/actions/runs/77/jobs?filter=latest&per_page=100&page=1";

describe("decideStop", () => {
  test.each(["lint", "type-check"])("stops when %s completed with a failure, and names it", (name) => {
    const other = name === "lint" ? "type-check" : "lint";
    const decision = decideStop([job(name, "failure"), job(other, null, "in_progress")]);
    expect(decision.stop).toBe(true);
    expect(decision.reason).toContain(`${name} failed`);
    expect(decision.reason).not.toContain(other);
  });

  test("names both when both failed", () => {
    expect(decideStop([job("lint", "failure"), job("type-check", "failure")]).reason).toContain("lint and type-check failed");
  });

  test.each<[string, unknown]>([
    ["both passed", [job("lint"), job("type-check")]],
    ["still running", [job("lint", null, "in_progress"), job("type-check", null, "queued")]],
    ["a failure conclusion on a job that is not completed", [job("lint", "failure", "in_progress")]],
    ["absent", [job("secret-scan", "failure")]],
    ["cancelled", [job("lint", "cancelled")]],
    ["skipped", [job("type-check", "skipped")]],
    ["timed out", [job("lint", "timed_out")]],
    ["two jobs with the name", [job("lint", "failure"), job("lint", "failure")]],
    ["another failed job", [job("dependency-audit", "failure"), job("lint-extra", "failure")]],
    ["an empty list", []],
    ["a list that is not complete", null],
    ["not a list", { jobs: [] }],
    ["rows that are not jobs", [null, 3]],
  ])("runs the tests when it is %s", (_label, jobs) => {
    const decision = decideStop(jobs);
    expect(decision.stop).toBe(false);
    expect(decision.reason).not.toBe("");
  });
});

describe("main", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  /** `answer` is the response body, or `throw`, or an HTTP status. */
  async function run(answer: string, env: Record<string, string> = {}) {
    const urls: string[] = [];
    const lines: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      if (answer === "throw") throw new Error("network down");
      if (/^\d+$/.test(answer)) return { ok: false, status: Number(answer) };
      return { ok: true, status: 200, json: async () => JSON.parse(answer) };
    });
    vi.spyOn(console, "log").mockImplementation((line: string) => void lines.push(line));
    const all = { ...ENV, ...env };
    vi.stubEnv("GH_TOKEN", all.GH_TOKEN);
    const status = await main(all);
    return { status, out: lines.join("\n"), urls };
  }

  test("answers 1 with an ::error:: naming the failed job, reading this run's latest jobs", async () => {
    const result = await run(listed([job("type-check", "failure"), job("lint")]));
    expect(result.status).toBe(1);
    expect(result.out).toMatch(/^::error::type-check failed/);
    expect(result.urls).toEqual([JOBS_URL]);
  });

  test.each<[string, string, Record<string, string>]>([
    ["the checks passed", listed([job("lint"), job("type-check")]), {}],
    ["the API answers 503", "503", {}],
    ["the request fails", "throw", {}],
    ["the body has no job list", "{}", {}],
    ["the list is not complete", listed([job("lint", "failure")], 40), {}],
    ["there is no token", listed([job("lint", "failure")]), { GH_TOKEN: "" }],
    ["the run id is unreadable", listed([job("lint", "failure")]), { GITHUB_RUN_ID: "x" }],
    ["the repository is unreadable", listed([job("lint", "failure")]), { GITHUB_REPOSITORY: "o/.." }],
  ])("answers 0 and says why when %s", async (_label, answer, env) => {
    const result = await run(answer, env);
    expect(result.status).toBe(0);
    expect(result.out).toContain("The tests run");
    expect(result.out).not.toContain("::error::");
  });

  test.each(["merge_group", "push", ""])("never asks or stops on event '%s'", async (event) => {
    const result = await run(listed([job("lint", "failure")]), { GITHUB_EVENT_NAME: event });
    expect(result.status).toBe(0);
    expect(result.urls).toEqual([]);
  });
});

describe("the CLI", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  const SCRIPT = path.resolve(__dirname, "stopAfterFailedCheck.mjs");
  // Replaces fetch in the child. FAKE_ANSWER is the response body, or `throw`.
  const FAKE = `
    globalThis.fetch = async () => {
      if (process.env.FAKE_ANSWER === "throw") throw new Error("network down");
      return { ok: true, status: 200, json: async () => JSON.parse(process.env.FAKE_ANSWER) };
    };
  `;

  test.each<[number, string, string, string]>([
    [1, "pull_request", listed([job("lint", "failure")]), "::error::lint failed"],
    [0, "pull_request", "throw", "network down"],
    [0, "merge_group", listed([job("lint", "failure")]), "event 'merge_group' always runs every test"],
  ])("exits %i on event %s when GitHub answers %s", (status, event, answer, line) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stop-slice-"));
    dirs.push(dir);
    fs.writeFileSync(path.join(dir, "fake.mjs"), FAKE);
    const result = spawnSync(process.execPath, ["--import", pathToFileURL(path.join(dir, "fake.mjs")).href, SCRIPT], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, ...ENV, GITHUB_EVENT_NAME: event, FAKE_ANSWER: answer },
    });
    expect(result.status).toBe(status);
    expect(result.stdout).toContain(line);
  });
});
