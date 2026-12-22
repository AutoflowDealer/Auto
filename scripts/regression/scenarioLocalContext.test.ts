import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveTrustedGitExecutable } from "../trustedGit.mjs";
import { assertLocalScenarioContext } from "./scenarioRegistrySource.mjs";
import { hostedReplayCandidate } from "./trustedBrowserSource.mjs";

let repo: string;
const commits: Record<string, string> = {};

const git = (...args: string[]) =>
  execFileSync(resolveTrustedGitExecutable(), ["-c", "user.name=test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" }).trim();

function commit(name: string) {
  writeFileSync(path.join(repo, `${name}.txt`), name);
  git("add", "-A");
  git("commit", "--quiet", "-m", name);
  commits[name] = git("rev-parse", "HEAD");
}

beforeAll(() => {
  repo = mkdtempSync(path.join(os.tmpdir(), "scenario-context-"));
  git("init", "--quiet", "--initial-branch=main");
  commit("eventBase");
  git("checkout", "--quiet", "-b", "change");
  commit("head");
  git("checkout", "--quiet", "main");
  // Main moves after the event is written and before the merge ref is built.
  commit("newerMain");
  git("checkout", "--quiet", "--detach");
  git("merge", "--quiet", "--no-ff", "-m", "tested merge", commits.head);
  commits.tested = git("rev-parse", "HEAD");
}, 120_000);

afterAll(() => rmSync(repo, { recursive: true, force: true }));

/** The candidate the workflow derives from a pull_request event that names `base`. */
function candidateFor(base: string) {
  const file = path.join(repo, "..", `${path.basename(repo)}.event.json`);
  writeFileSync(file, JSON.stringify({
    repository: { id: 1 },
    pull_request: { number: 7, base: { sha: base, repo: { id: 1 } }, head: { sha: commits.head, repo: { id: 1 } } },
  }));
  const env = {
    GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: file, GITHUB_SHA: commits.tested,
    GITHUB_REPOSITORY_ID: "1", GITHUB_RUN_ID: "2", GITHUB_RUN_ATTEMPT: "1", GITHUB_REF: "refs/pull/7/merge",
  };
  try {
    return hostedReplayCandidate(env, base);
  } finally {
    rmSync(file, { force: true });
  }
}

describe("the local scenario context", () => {
  it("accepts a merge built on the base the event names", () => {
    expect(() => assertLocalScenarioContext(repo, candidateFor(commits.newerMain))).not.toThrow();
  });

  it("accepts a merge GitHub built on a newer main than the event's base", () => {
    expect(() => assertLocalScenarioContext(repo, candidateFor(commits.eventBase))).not.toThrow();
  });
});
