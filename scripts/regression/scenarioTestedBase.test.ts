// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resolveTrustedGitExecutable } from "../trustedGit.mjs";
import { assertLocalScenarioContext } from "./scenarioRegistrySource.mjs";
import { localScenarioCandidate, readTestedBase } from "./scenarioTestedBase.mjs";

const directories: string[] = [];
const commits: Record<string, string> = {};
let upstream: string;
let checkout: string;

const gitIn = (cwd: string, ...args: string[]) =>
  execFileSync(resolveTrustedGitExecutable(), ["-c", "user.name=test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8", stdio: "pipe" }).trim();

function directory(prefix: string) {
  const made = mkdtempSync(path.join(os.tmpdir(), prefix));
  directories.push(made);
  return made;
}

function commit(name: string) {
  writeFileSync(path.join(upstream, `${name}.txt`), name);
  gitIn(upstream, "add", "-A");
  gitIn(upstream, "commit", "--quiet", "-m", name);
  commits[name] = gitIn(upstream, "rev-parse", "HEAD");
}

/** A merge commit of exactly these parents, kept alive by its own branch. */
function merge(name: string, ...parents: string[]) {
  const tree = gitIn(upstream, "rev-parse", `${parents[0]}^{tree}`);
  commits[name] = gitIn(upstream, "commit-tree", tree, ...parents.flatMap((parent) => ["-p", parent]), "-m", name);
  gitIn(upstream, "branch", `keep-${name}`, commits[name]);
}

beforeAll(() => {
  upstream = directory("tested-base-upstream-");
  gitIn(upstream, "init", "--quiet", "--initial-branch=main");
  commit("eventBase");
  gitIn(upstream, "checkout", "--quiet", "-b", "change");
  commit("head");
  gitIn(upstream, "checkout", "--quiet", "-b", "side", commits.eventBase);
  commit("offMain");
  gitIn(upstream, "checkout", "--quiet", "main");
  // Main moves after the event is written and before the merge ref is built.
  commit("newerMain");
  merge("tested", commits.newerMain, commits.head);
  merge("atEventBase", commits.eventBase, commits.head);
  merge("wrongHead", commits.newerMain, commits.offMain);
  merge("swapped", commits.head, commits.newerMain);
  merge("extraParent", commits.newerMain, commits.head, commits.offMain);
  merge("baseOffMain", commits.offMain, commits.head);
  checkout = directory("tested-base-checkout-");
  gitIn(checkout, "clone", "--quiet", "--no-checkout", pathToFileURL(upstream).href, ".");
}, 120_000);

afterAll(() => {
  for (const made of directories) rmSync(made, { recursive: true, force: true });
});

const read = (tested: string, change: Partial<{ testedSha: string; headSha: string; eventBaseSha: string }> = {}, root = checkout) =>
  readTestedBase(root, { testedSha: commits[tested], headSha: commits.head, eventBaseSha: commits.eventBase, ...change });

describe("the base of a tested merge", () => {
  it("is the merge's first parent when main moved after the event", () => {
    expect(read("tested")).toBe(commits.newerMain);
  });

  it("is the event's base when main did not move", () => {
    expect(read("atEventBase")).toBe(commits.eventBase);
  });

  it.each([
    ["a merge of another head", "wrongHead"],
    ["a merge with the head first", "swapped"],
    ["a merge with a third parent", "extraParent"],
    ["a merge whose first parent is not on main", "baseOffMain"],
    ["a commit that is no merge", "newerMain"],
  ])("refuses %s", (_name, tested) => {
    expect(() => read(tested)).toThrow("SCENARIO_TESTED_BASE_INVALID");
  });

  it("refuses a merge built on a main older than the event's base", () => {
    expect(() => read("atEventBase", { eventBaseSha: commits.newerMain })).toThrow("SCENARIO_TESTED_BASE_INVALID");
  });

  it.each([
    ["a commit Git does not have", { testedSha: "0".repeat(40) }],
    ["a base given as a ref name", { eventBaseSha: "refs/remotes/origin/main" }],
    ["a tested commit given as a ref name", { testedSha: "HEAD" }],
  ])("refuses %s", (_name, change) => {
    expect(() => read("tested", change)).toThrow("SCENARIO_TESTED_BASE_INVALID");
  });

  it("refuses the id of a tag that points at the merge", () => {
    gitIn(checkout, "tag", "--annotate", "--message", "tag", "tagged", commits.tested);
    expect(() => read("tested", { testedSha: gitIn(checkout, "rev-parse", "tagged") })).toThrow("SCENARIO_TESTED_BASE_INVALID");
  });

  it("asks the remote for main, whatever the checkout's own refs say", () => {
    for (const ref of ["refs/heads/main", "refs/remotes/origin/main", "refs/autoflow/scenario-main"]) {
      gitIn(checkout, "update-ref", ref, commits.offMain);
    }
    expect(() => read("baseOffMain")).toThrow("SCENARIO_TESTED_BASE_INVALID");
    expect(read("tested")).toBe(commits.newerMain);
  });

  it("leaves Git's own error in the job log, since the refusal is only a code", () => {
    const lonely = directory("tested-base-lonely-");
    gitIn(lonely, "init", "--quiet");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() => read("tested", {}, lonely)).toThrow("SCENARIO_TESTED_BASE_INVALID");
      expect(logged).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ stderr: expect.stringContaining("origin") }));
    } finally {
      logged.mockRestore();
    }
  });

  it("ignores a graft that would put an off-main parent on main", () => {
    const grafts = path.join(checkout, ".git", "info", "grafts");
    writeFileSync(grafts, `${commits.newerMain} ${commits.eventBase} ${commits.offMain}\n`);
    try {
      expect(() => read("baseOffMain")).toThrow("SCENARIO_TESTED_BASE_INVALID");
    } finally {
      rmSync(grafts);
    }
  });

  it("ignores a replace ref that would put an off-main parent on main", () => {
    gitIn(checkout, "replace", "--graft", commits.newerMain, commits.eventBase, commits.offMain);
    try {
      expect(() => read("baseOffMain")).toThrow("SCENARIO_TESTED_BASE_INVALID");
    } finally {
      gitIn(checkout, "replace", "--delete", commits.newerMain);
    }
  });

  it("restores the history that Playwright's depth-1 fetch of the event's base cut off", () => {
    const cut = directory("tested-base-playwright-");
    gitIn(cut, "clone", "--quiet", "--no-checkout", pathToFileURL(upstream).href, ".");
    // The command Playwright 1.61.1 runs in CI to collect a diff (lib/runner/index.js, gitDiff).
    gitIn(cut, "fetch", "origin", commits.eventBase, "--depth=1", "--no-auto-maintenance", "--no-auto-gc", "--no-tags", "--no-recurse-submodules");
    expect(gitIn(cut, "rev-parse", "--is-shallow-repository")).toBe("true");
    expect(read("tested", {}, cut)).toBe(commits.newerMain);
    expect(gitIn(cut, "rev-parse", "--is-shallow-repository")).toBe("false");
  });

  it("refuses a history that stays shallow because the remote is shallow too", () => {
    const remote = directory("tested-base-shallow-remote-");
    gitIn(remote, "clone", "--quiet", "--mirror", pathToFileURL(upstream).href, ".");
    writeFileSync(path.join(remote, "shallow"), `${commits.eventBase}\n`);
    const cut = directory("tested-base-shallow-");
    gitIn(cut, "clone", "--quiet", "--no-checkout", pathToFileURL(remote).href, ".");
    expect(gitIn(cut, "rev-parse", "--is-shallow-repository")).toBe("true");
    expect(() => read("tested", {}, cut)).toThrow("SCENARIO_TESTED_BASE_INVALID");
  });
});

describe("the local scenario context", () => {
  /** The candidate the workflow derives from a pull_request event that names `base`. */
  function candidateFor(base: string) {
    const file = path.join(directory("tested-base-event-"), "event.json");
    writeFileSync(file, JSON.stringify({
      repository: { id: 1 },
      pull_request: { number: 7, base: { sha: base, repo: { id: 1 } }, head: { sha: commits.head, repo: { id: 1 } } },
    }));
    return localScenarioCandidate(checkout, {
      GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: file, GITHUB_SHA: commits.tested,
      GITHUB_REPOSITORY_ID: "1", GITHUB_RUN_ID: "2", GITHUB_RUN_ATTEMPT: "1", GITHUB_REF: "refs/pull/7/merge", BASE_SHA: base,
    });
  }

  it("accepts a merge GitHub built on a newer main than the event's base, and records that main", () => {
    gitIn(checkout, "checkout", "--quiet", "--detach", commits.tested);
    const candidate = candidateFor(commits.eventBase);
    expect(candidate?.baseSha).toBe(commits.newerMain);
    expect(() => assertLocalScenarioContext(checkout, candidate)).not.toThrow();
  });
});
