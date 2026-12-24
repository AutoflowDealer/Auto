// @vitest-environment node
/**
 * SCRUM-1235: which target commit supplies the allowance. CI checks out GitHub's
 * merge commit (the PR merged into the target as it was at the push), while
 * `origin/main` is fetched when the job starts and may have moved since.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

import { runGuardrails } from "./check.mjs";
import {
  TIMEOUT,
  baseBaseline,
  expectFailure,
  fixtureRepo,
  git,
  registerFixtureCleanup,
  write,
  writeBaselineDoc,
} from "./testkit";

registerFixtureCleanup();

const PULL_REQUEST = { GITHUB_EVENT_NAME: "pull_request", GITHUB_BASE_REF: "main" };

function lines(n: number): string {
  return Array.from({ length: n }, (_, i) => `export const v${i} = ${i};`).join("\n") + "\n";
}

function ceiling(root: string, value: number): void {
  writeBaselineDoc(root, { ...baseBaseline(), sizeCeilings: { "convex/big.ts": value } });
}

function commit(root: string, message: string): string {
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", message);
  return git(root, "rev-parse", "HEAD");
}

/** `main` is at A, where big.ts has 700 lines and a ceiling of 700; a `pr` branch starts there. */
function branchFromA() {
  const root = fixtureRepo({ "convex/big.ts": lines(700) });
  ceiling(root, 700);
  const a = commit(root, "A");
  git(root, "checkout", "-q", "-b", "pr");
  return { root, a };
}

/** `main` moves to B, which shrinks big.ts and lowers its ceiling; `origin/main` follows. */
function moveMainToB(root: string): void {
  git(root, "checkout", "-q", "main");
  write(root, "convex/big.ts", lines(650));
  ceiling(root, 650);
  git(root, "update-ref", "refs/remotes/origin/main", commit(root, "B"));
}

/** The CI checkout: the PR's work merged into main at A, then main moves to B. */
function mergeCommitThenMainMoves(prWork: (root: string) => void) {
  const { root, a } = branchFromA();
  prWork(root);
  commit(root, "PR");
  git(root, "checkout", "-q", "--detach", a);
  git(root, "merge", "-q", "--no-ff", "-m", "merge ref", "pr");
  const merge = git(root, "rev-parse", "HEAD");
  moveMainToB(root);
  git(root, "checkout", "-q", "--detach", merge);
  return { root, a };
}

const unrelated = (root: string) => write(root, "convex/newModule.ts", lines(5));

describe("trusted base after the target moved", () => {
  test("a PR that does not change a file main shrank later passes", async () => {
    const { root, a } = mergeCommitThenMainMoves(unrelated);
    // The pull_request job, then the default origin/main (merge_group, local).
    for (const env of [PULL_REQUEST, {}]) {
      const log: string[] = [];
      const result = await runGuardrails({ cwd: root, env, log: (m: string) => log.push(m) });
      expect(result.errors).toEqual([]);
      expect(result.baseCommit).toBe(a);
      expect(log).toContain(`guardrails: trusted base origin/main (${a.slice(0, 12)})`);
    }
  }, TIMEOUT);

  test("a PR that grows a file over the ceiling it was merged with still fails", async () => {
    const { root } = mergeCommitThenMainMoves((r) => write(r, "convex/big.ts", lines(701)));
    const result = await runGuardrails({ cwd: root, env: PULL_REQUEST });
    expectFailure(result.errors, /^SIZE-GROWN convex\/big\.ts: 701 lines > grandfathered ceiling 700/);
  }, TIMEOUT);

  test("a PR that raises the ceiling in its own baseline.json still fails", async () => {
    const { root } = mergeCommitThenMainMoves((r) => {
      write(r, "convex/big.ts", lines(720));
      ceiling(r, 720);
    });
    const result = await runGuardrails({ cwd: root, env: PULL_REQUEST });
    expectFailure(result.errors, /^SIZE-GROWN convex\/big\.ts: 720 lines > grandfathered ceiling 700/);
    expectFailure(result.errors, /^RATCHET ceiling raised for convex\/big\.ts: 700 -> 720/);
  }, TIMEOUT);

  test("a target that shares no history with HEAD is refused", async () => {
    const root = fixtureRepo();
    const unrelatedRoot = git(root, "commit-tree", "-m", "unrelated", "HEAD^{tree}");
    git(root, "update-ref", "refs/remotes/origin/main", unrelatedRoot);
    await expect(runGuardrails({ cwd: root, env: PULL_REQUEST })).rejects.toThrow(
      /"origin\/main" has no merge base with HEAD\. .*Refusing to fall back to the PR tree/,
    );
  }, TIMEOUT);

  test("--write-baseline on a branch behind main uses the same commit as the check", () => {
    const { root } = branchFromA();
    unrelated(root);
    commit(root, "PR");
    moveMainToB(root);
    git(root, "checkout", "-q", "pr");
    const env = { ...process.env, GITHUB_BASE_REF: "", GITHUB_EVENT_NAME: "" };
    const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), "check.mjs");
    const run = spawnSync(process.execPath, [cli, "--write-baseline"], { cwd: root, env, encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0);
    const written = JSON.parse(readFileSync(path.join(root, "quality/guardrails/baseline.json"), "utf8"));
    expect(written.sizeCeilings).toEqual({ "convex/big.ts": 700 });
  }, TIMEOUT);
});
