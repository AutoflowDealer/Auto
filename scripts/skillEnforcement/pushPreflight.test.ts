// @vitest-environment node
// SCRUM-1151 step 4: a readable `git push` of a branch that changes code needs a passing preflight record for HEAD
// (docs/adr/2026-12-23-scrum1151-push-needs-preflight.md). Real throwaway repositories; every refusal has a matching
// allowance, so a gate that always blocks or never blocks turns a test red.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { classifyPaths } from "./policy.mjs";
import { pushPreflightProblem } from "./pushPreflight.mjs";
import { decide, gitExecutable, gitSteps } from "./skillGate.mjs";

const exe = gitExecutable() as string;
const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync(exe, ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const write = (dir: string, file: string, text = "export {};\n") => {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
};
const commit = (dir: string, ...files: string[]) => {
  for (const f of files) write(dir, f);
  git(dir, "add", "--", ...files);
  git(dir, "commit", "-q", "-m", "change");
};
/** `main` holds one commit; the checked-out branch `feature` adds `changed`. */
function repo(changed: string[] = ["lib/a.ts"], mainName = "main"): string {
  const dir = mkdtempSync(path.join(tmpdir(), "push-gate-"));
  made.push(dir);
  git(dir, "init", "-q", "-b", mainName);
  commit(dir, "base.ts");
  if (mainName === "main") git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(dir, "checkout", "-q", "-b", "feature");
  if (changed.length) commit(dir, ...changed);
  return dir;
}
const recordFile = (dir: string) => path.join(git(dir, "rev-parse", "--absolute-git-dir"), "autoflow-preflight.json");
const record = (dir: string, over: Record<string, unknown> = {}) =>
  writeFileSync(recordFile(dir), JSON.stringify({ sha: git(dir, "rev-parse", "HEAD"), passed: true, mode: "quick", time: "2026-12-23T00:00:00.000Z", ...over }));
const reason = (dir: string, command: string) => decide({ tool_name: "Bash", tool_input: { command }, cwd: dir }, "", exe) ?? "";
const needsPreflight = (dir: string, command: string) => reason(dir, command).includes("scripts/preflight/preflight.mjs --quick");

describe("push refused without a passing preflight record for HEAD", () => {
  test("no record: the message names the command, says to commit first and to run it in the background", () => {
    const msg = reason(repo(), "git push -u origin feature");
    expect(msg).toContain("node scripts/preflight/preflight.mjs --quick");
    expect(msg).toMatch(/commit/i);
    expect(msg).toMatch(/few minutes/);
    expect(msg).toMatch(/background/);
  });

  test.each<[string, Record<string, unknown>]>([
    ["another commit's record", { sha: "0".repeat(40) }],
    ["a failed run", { passed: false }],
    ["passed as a string", { passed: "true" }],
  ])("%s", (_name, over) => {
    const dir = repo();
    record(dir, over);
    expect(needsPreflight(dir, "git push")).toBe(true);
  });

  test.each(["{not json", "null", ""])("a malformed record (%j)", (text) => {
    const dir = repo();
    writeFileSync(recordFile(dir), text);
    expect(needsPreflight(dir, "git push")).toBe(true);
  });

  test("a commit made after the run", () => {
    const dir = repo();
    record(dir);
    commit(dir, "lib/b.ts");
    expect(needsPreflight(dir, "git push")).toBe(true);
  });

  test("the repository the push runs in decides, not the session's directory", () => {
    const here = repo();
    const there = repo();
    record(here);
    expect(needsPreflight(here, `git -C "${there}" push`)).toBe(true);
    expect(needsPreflight(here, `cd "${there}" && git push`)).toBe(true);
    record(there);
    expect(needsPreflight(here, `git -C "${there}" push`)).toBe(false);
    expect(needsPreflight(here, `cd "${there}" && git push`)).toBe(false);
  });

  test("a commit in the same command: the record cannot cover a commit that does not exist yet", () => {
    const dir = repo();
    record(dir);
    write(dir, "lib/new.ts");
    expect(needsPreflight(dir, "git add lib/new.ts && git commit -m x && git push")).toBe(true);
    expect(reason(dir, "git commit -am x && git push")).toMatch(/own command/);
  });

  test("a commit whose message the hook cannot read still counts", () => {
    const dir = repo();
    record(dir);
    expect(needsPreflight(dir, 'git commit -am "$(date)" && git push')).toBe(true);
  });

  test("a docs-only branch that commits code in the pushing command", () => {
    const dir = repo(["README.md"]);
    write(dir, "lib/new.ts");
    expect(needsPreflight(dir, "git add . && git commit -m x && git push")).toBe(true);
  });

  test("code under docs/ and a renamed-to-Markdown source file are not documentation", () => {
    expect(needsPreflight(repo(["docs/tool.mjs"]), "git push")).toBe(true);
    const dir = repo([]);
    git(dir, "mv", "base.ts", "base.md");
    git(dir, "commit", "-q", "-m", "rename");
    expect(needsPreflight(dir, "git push")).toBe(true);
  });

  test("a branch whose changes cannot be determined (no main to compare with)", () => {
    expect(needsPreflight(repo(["README.md"], "trunk"), "git push")).toBe(true);
  });

  test("no git executable: the record cannot be checked", () => {
    expect(decide({ tool_name: "Bash", tool_input: { command: "git push" }, cwd: repo() }, "", null as unknown as string))
      .toContain("scripts/preflight/preflight.mjs --quick");
  });

  test.each([
    "git push origin feature",
    "git push origin :old feature",
    "git push origin :",
    "git push --delete origin old && git push",
    "git push --tags origin :old",
  ])("a push that sends something is not a delete: %s", (command) => {
    expect(needsPreflight(repo(), command)).toBe(true);
  });
});

describe("push allowed", () => {
  test.each(["quick", "full"])("with a passing %s record for HEAD", (mode) => {
    const dir = repo();
    record(dir, { mode });
    expect(reason(dir, "git push -u origin feature")).toBe("");
  });

  test("with the record in a linked worktree's own git directory", () => {
    const dir = repo();
    const linked = `${dir}-linked`;
    made.push(linked);
    git(dir, "worktree", "add", "-q", "-b", "other", linked);
    record(dir);
    expect(needsPreflight(linked, "git push")).toBe(true);
    record(linked);
    expect(needsPreflight(linked, "git push")).toBe(false);
  });

  test("when the branch changes only documentation", () => {
    const dir = repo(["README.md", "docs/adr/x.md", "docs/shot.png"]);
    expect(reason(dir, "git push")).toBe("");
  });

  test.each([
    "git push origin --delete old",
    "git push origin -d old other",
    "git push --delete origin old 2>&1",
    "git push origin :old",
    "git push -q origin :old :other",
    "git push origin :old > log.txt",
  ])("when it only deletes remote branches: %s", (command) => {
    expect(needsPreflight(repo(), command)).toBe(false);
  });

  test("when a part of the command the hook cannot read is not a commit it can see", () => {
    const dir = repo();
    record(dir);
    expect(needsPreflight(dir, "$EDITOR notes; git push")).toBe(false);
  });

  test.each([
    "git --git-dir=/elsewhere/.git push",
    'git -C "$REPO" push',
    "GIT_DIR=/elsewhere git push",
    'echo "git push" | bash',
    '"git" push',
    "x=git; $x push",
  ])("for a step the hook cannot read: %s", (command) => {
    expect(needsPreflight(repo(), command)).toBe(false);
  });

  test.each([
    "gh pr create --title t --body b",
    "git commit -m x",
    'echo "git push"',
    "cat > notes.md <<'EOF'\nthen run git push\nEOF",
    "git stash list",
  ])("for a command that pushes nothing: %s", (command) => {
    expect(needsPreflight(repo(), command)).toBe(false);
  });

  test("for the GitHub API tools, which push no local commit", () => {
    const dir = repo();
    expect(decide({ tool_name: "mcp__github__push_files", tool_input: { files: [{ path: "lib/a.ts" }] }, cwd: dir }, "", exe)).toBeNull();
  });

  test.runIf(process.platform === "win32")("when Git Bash names the directory /c/... and it has a record", () => {
    const dir = repo();
    record(dir);
    const msys = dir.replaceAll("\\", "/").replace(/^([A-Za-z]):/, (_m, drive: string) => `/${drive.toLowerCase()}`);
    // The skill rules do not resolve this spelling and ask for their skills; only the preflight rule is under test.
    expect(needsPreflight(dir, `cd ${msys} && git push`)).toBe(false);
  });
});

const OWN_COMMAND = /run `git push` as its own command/;

describe("a commit in the pushing command is always refused", () => {
  const unreadable = [
    '[ "$(git branch --show-current)" = feature ] && git commit -am "$(cat <<\'EOF\'\nfix: x\nEOF\n)" && git push',
    '"$NODE" x.mjs && git commit -am "$(date)" && git push',
    'git lfs status; git commit -am "$(date)" && git push',
    '"git" commit -m x && git push',
  ];
  test.each(unreadable)("with a passing record: %s", (command) => {
    const dir = repo();
    record(dir);
    expect(reason(dir, command)).toMatch(OWN_COMMAND);
  });

  test("documentation too, but not a push that only deletes", () => {
    const dir = repo(["README.md"]);
    write(dir, "docs/more.md");
    expect(reason(dir, "git add docs && git commit -m x && git push")).toMatch(OWN_COMMAND);
    expect(needsPreflight(dir, "git commit -am x && git push origin :old")).toBe(false);
  });
});

describe("a command that only mentions a push", () => {
  test.each([
    'git log --grep="git push"',
    "sed -n '/git push/p' notes",
    'gh api repos/{owner}/{repo}/issues/1/comments -f body="then git push it"',
    'git log --grep="git commit" && sed -n \'/git push/p\' notes',
  ])("is allowed: %s", (command) => {
    expect(reason(repo(), command)).not.toContain("push preflight");
  });

  test.each(["bash -c 'git push'", 'git submodule foreach "git push"', 'echo "$(git push)"'])("but not one that runs it: %s", (command) => {
    expect(needsPreflight(repo(), command)).toBe(true);
  });
});

describe("a directory the hook cannot follow", () => {
  test.each<[string, (other: string) => string]>([
    ["a closed subshell", (o) => `(cd "${o}" && git status); git push`],
    ["a command substitution", (o) => `D=$(cd "${o}" && pwd); git push`],
    ["pushd", (o) => `pushd "${o}" && git push`],
    ["popd", (o) => `cd "${o}" && popd && git push`],
  ])("is refused even when both repositories have a pass: %s", (_name, command) => {
    const here = repo();
    const there = repo();
    record(here);
    record(there);
    expect(reason(here, command(there.replaceAll("\\", "/")))).toMatch(OWN_COMMAND);
  });

  test("but an open subshell is followed", () => {
    const here = repo();
    const there = repo();
    record(there);
    expect(needsPreflight(here, `(cd "${there}" && git push)`)).toBe(false);
    expect(needsPreflight(there, `(cd "${here}" && git push)`)).toBe(true);
  });
});

describe("the comparison is with origin/main only", () => {
  test("a commit on local main without origin/main needs a record", () => {
    const dir = repo([], "trunk");
    git(dir, "branch", "-m", "main");
    git(dir, "checkout", "-q", "main");
    commit(dir, "lib/a.ts");
    expect(needsPreflight(dir, "git push origin HEAD")).toBe(true);
  });
});

describe("options and redirections", () => {
  test.each([
    "git push --dry-run origin feature",
    "git push -n",
    "git push -h",
    "git push --help",
    "git push --atomic --delete origin old",
    "git push --force-with-lease origin :old",
    "git push --force-with-lease=old:abc origin :old",
    "git push origin :old 2>/dev/null",
    "git push origin :old &>log.txt",
    "git push 2>&1 origin :old >> log.txt",
  ])("needs no record: %s", (command) => {
    expect(needsPreflight(repo(), command)).toBe(false);
  });

  // https://www.gnu.org/software/bash/manual/html_node/Redirections.html: redirections may appear anywhere in a command.
  test.each([
    "git push origin :old 2>&1 HEAD:refs/heads/feature",
    "git push origin :old &>log HEAD:refs/heads/feature",
    "git push origin :old > log feature",
  ])("reads the refs after a redirection: %s", (command) => {
    expect(needsPreflight(repo(), command)).toBe(true);
  });
});

describe("git calls of the push rule", () => {
  test("carry a timeout, and a call that fails is reported as an unreadable change", () => {
    const timeouts: Array<number | undefined> = [];
    const openGit = () => (_args: string[], timeout?: number) => {
      timeouts.push(timeout);
      throw new Error("ETIMEDOUT");
    };
    const msg = pushPreflightProblem(gitSteps("git push"), tmpdir(), openGit) ?? "";
    expect(msg).toMatch(/could not be read/);
    expect(msg).not.toMatch(/carries files/);
    expect(timeouts.length).toBeGreaterThan(0);
    // Three calls at most, well inside the hook's 30 seconds.
    expect(timeouts.every((t) => t !== undefined && t > 0 && t * 3 < 15_000)).toBe(true);
  });
});

describe("the files that decide the record are gate files", () => {
  test.each([
    "scripts/preflight/preflight.mjs",
    "scripts/preflight/pushRecord.mjs",
    "scripts/preflight/sonarSteps.mjs",
    "scripts/skillEnforcement/pushPreflight.mjs",
  ])("%s", (file) => expect(classifyPaths([file]).gate).toEqual([file]));
});
