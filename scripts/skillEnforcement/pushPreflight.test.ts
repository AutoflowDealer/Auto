// @vitest-environment node
// SCRUM-1151 step 4: a `git push` of a branch that changes code needs a passing preflight record for HEAD, and is judged by
// it only as a command on its own (docs/adr/2026-12-23-scrum1151-push-needs-preflight.md). Real throwaway repositories;
// every refusal has a matching allowance, so a gate that always blocks or never blocks turns a test red.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, test, vi } from "vitest";
import { classifyPaths } from "./policy.mjs";
import { pushPreflightProblem } from "./pushPreflight.mjs";
import { decide, gitExecutable, gitSteps } from "./skillGate.mjs";

// The hook gives each of its git calls 3 seconds. On a loaded machine that would turn these tests red for the wrong reason,
// so their calls run without it; the limits asked for are kept, and a timeout itself is tested with an injected git.
const askedTimeouts = vi.hoisted(() => [] as Array<number | undefined>);
vi.mock("node:child_process", async (load) => {
  const real = await load<typeof import("node:child_process")>();
  const execFileSync = (file: string, args: string[], options: { timeout?: number }) => {
    askedTimeouts.push(options.timeout);
    return real.execFileSync(file, args, { ...options, timeout: undefined });
  };
  return { ...real, default: real, execFileSync };
});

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

  test.each([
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

const OWN_COMMAND = /Run `git push` as its own command, with literal values/;

/** `REC` has a passing record, `CLEAN` has no change since origin/main; the command runs in a repository without a record. */
const elsewhere = (command: string) => {
  const spell = (dir: string) => dir.replaceAll("\\", "/");
  let out = command;
  if (out.includes("REC")) {
    const rec = repo();
    record(rec);
    out = out.replaceAll("REC", spell(rec));
  }
  return out.includes("CLEAN") ? out.replaceAll("CLEAN", spell(repo([]))) : out;
};

describe("refused without a record: every form a review got through or tried", () => {
  test.each([
    // PR #1118 delta review, Seat 1
    'ROOT="$(cd CLEAN && pwd)"; git push',
    'SHA="$(cd CLEAN && git rev-parse HEAD)" && git push origin HEAD',
    'echo "base: $(cd CLEAN && git rev-parse HEAD)"; git push',
    "cd REC & git push",
    "git push origin feat # not a --dry-run",
    "git push origin feat # -n",
    "git push origin feat # -h",
    "git push origin feat # --help",
    "git log -1 # don't worry\ngit push\necho 'done'",
    "echo ok # don't worry\ngit push\necho 'done'",
    '$PY gen.py; git -c user.name="A B" commit -am x && git push',
    // PR #1118 delta review, Seat 2
    "git push --dry-run --no-dry-run origin HEAD:refs/heads/feature",
    "git push -o --dry-run origin HEAD:refs/heads/feature",
    'git lfs status; "git" commit -am x && git push origin HEAD:refs/heads/feature',
    // earlier rounds
    '[ "$(git branch --show-current)" = feature ] && git commit -am "$(cat <<\'EOF\'\nfix: x\nEOF\n)" && git push',
    '[[ $(git branch --show-current) == feature ]] && git commit -am "$(cat <<\'EOF\'\nfix: x\nEOF\n)" && git push',
    '"$NODE" x.mjs && git commit -am "$(date)" && git push',
    'git lfs status; git commit -am "$(date)" && git push',
    '"git" commit -m x && git push',
    'git commit -am "$(date)" && git push',
    "git commit -am x && git push",
    "git add lib/new.ts && git commit -m x && git push",
    "git add docs && git commit -m x && git push",
    "git rm base.ts && git commit -m x && git push",
    "git commit -m docs README.md && git push",
    "git commit -am x && git push origin :old",
    '(cd "REC" && git status); git push',
    'D=$(cd "REC" && pwd); git push',
    'pushd "REC" && git push',
    'cd "REC" && popd && git push',
    '(cd "REC" && git push)',
    "git push origin :old 2>&1 HEAD:refs/heads/feature",
    "git push origin :old &>log HEAD:refs/heads/feature",
    "git push origin :old > log feature",
    // not literal, or not on its own
    'git -C "$REPO" push',
    "git --git-dir=/elsewhere/.git push",
    "GIT_DIR=/elsewhere git push",
    "git push origin $BRANCH",
    "git push origin `git branch --show-current`",
    "git push origin {feature,other}",
    "git push; echo done",
    "git push\ngit status",
    "git push && echo done",
    "git push | tee log.txt",
    "git push | tail -3 | sh",
    "git push <(true)",
    "bash -c 'git push'",
    "$EDITOR notes; git push",
  ])("%j", (command) => {
    const dir = repo();
    expect(needsPreflight(dir, elsewhere(command))).toBe(true);
  });

  test.each([
    "git commit -am x && git push",
    'git -C "$REPO" push',
    "cd . && git status && git push",
    // A glob: beside `repo1`, the shell passes `repo1` for `repo[1]`.
    "git -C repo[1] push",
    // The scan cannot read the quoted helper; the command still starts as a push.
    "git -C repo[1] -c credential.helper='!gh auth git-credential' push origin HEAD",
    "cd . && git -c credential.helper='!gh auth git-credential' push origin HEAD; echo done",
    "git status; git -c credential.helper='!f x' push",
    "git -C repo[1] \\\n  -c credential.helper='!gh auth git-credential' \\\n  push origin HEAD",
  ])("a passing record does not help, and the refusal says what to do: %j", (command) => {
    const dir = repo();
    record(dir);
    expect(reason(dir, command)).toMatch(OWN_COMMAND);
  });
});

// The value can be read in more than one way, and only one of the readings reaches the push. Bash runs each of them.
describe("a push that only another reading of an option value reaches", () => {
  const forms = [
    String.raw`bash -c 'git -C '\''/r'\'' push origin HEAD'`,
    String.raw`bash -c 'cd /r && git -C '\''sub'\'' push'`,
    String.raw`bash -c "git -C /r"' push'; echo "done"`,
    String.raw`git status; git -c user.name=$'O\'Neil' push origin HEAD && echo 'it is done'`,
    String.raw`cd repo && timeout 60 git -c user.name=$'O\'Neil' push origin HEAD; echo 'it is done'`,
    String.raw`eval true; bash -c 'git -C '\''/r'\'' push'`,
  ];
  test.each(forms)("needs a record: %s", (command) => {
    expect(needsPreflight(repo(), command)).toBe(true);
  });
  test.each([
    String.raw`git log --grep="git -C 'a b' push"`,
    String.raw`git log --grep="git -c a=\"x\" push"`,
    "eval true",
    "git frobnicate",
  ])("is not seen in %s", (command) => {
    expect(reason(repo(), command)).not.toContain("push preflight");
  });
  test("in a command with a comment, the mention counts", () => {
    expect(needsPreflight(repo(), `git log --grep="git -c a='x' push" # history`)).toBe(true);
  });
});

/** Git Bash's spelling of a Windows path; other systems keep theirs. */
const shellPath = (dir: string) => dir.replaceAll("\\", "/").replace(/^([A-Za-z]):/, (_m, drive: string) => `/${drive.toLowerCase()}`);

describe("allowed forms: judged by the record", () => {
  test.each<[string, (dir: string) => string]>([
    ["git push", () => "git push"],
    ["a remote and HEAD", () => "git push origin HEAD"],
    ["a URL and a sha", () => `git push https://github.com/AutoflowDealer/Auto.git ${"a".repeat(40)}:refs/heads/x`],
    ["after cd", (d) => `cd "${shellPath(d)}" && git push`],
    ["git -C", (d) => `git -C ${d.replaceAll("\\", "/")} push`],
    ["a pipe to tail", () => "git push 2>&1 | tail -3"],
    ["a pipe to grep", () => "git push origin HEAD 2>/dev/null | grep -v '^remote:'"],
    ["a pipe to head", () => "git push > push.log 2>&1 | head -n 5"],
    ["a credential helper", () => "git -c credential.helper='!gh auth git-credential' push origin HEAD"],
    ["a line continuation", () => "git push \\\n  origin HEAD"],
    ["an upstream ref", () => "git push origin @{u}"],
    ["a quoted bracket", (d) => (mkdirSync(path.join(d, "a[1]"), { recursive: true }), 'git -C "a[1]" push')],
    ["digits at the end of a word", () => "git push origin a2>x"],
    ["a descriptor after a ref", () => "git push origin HEAD 2>x"],
  ])("%s", (_name, command) => {
    const dir = repo();
    expect(needsPreflight(dir, command(dir)), "without a record").toBe(true);
    record(dir);
    expect(needsPreflight(dir, command(dir)), "with a record").toBe(false);
  });
});

describe("CDPATH can take a relative cd into another checkout", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("such a cd is not plain; one that starts with . or / is", () => {
    const dir = repo();
    record(dir);
    mkdirSync(path.join(dir, "lib"), { recursive: true });
    vi.stubEnv("CDPATH", "");
    expect(reason(dir, "cd lib && git push")).toBe("");
    vi.stubEnv("CDPATH", tmpdir());
    expect(reason(dir, "cd lib && git push")).toMatch(OWN_COMMAND);
    // Bash searches CDPATH for `.name` too; only `.` and `..` skip it.
    expect(reason(dir, "cd .lib && git push")).toMatch(OWN_COMMAND);
    expect(reason(dir, "cd ./lib && git push")).toBe("");
    expect(reason(dir, `cd "${shellPath(dir)}" && git push`)).not.toMatch(OWN_COMMAND);
  });
});

describe("many redirections", () => {
  // Backtracking that grows with each redirection would never finish; the limit is far above what a loaded machine needs.
  test.each<[string, string, RegExp]>([
    ["a plain push", "", /^null$/],
    ["a command that is not one", "; true", OWN_COMMAND],
  ])("60 of them are read at once: %s", (_name, tail, expected) => {
    const command = `git push --dry-run${" 2>&1".repeat(60)}${tail}`;
    const run = () => String(pushPreflightProblem(command, [{ step: "push", unknown: false }], tmpdir(), null));
    expect(runInNewContext("run()", { run }, { timeout: 30_000 })).toMatch(expected);
  });
});

describe("a command that only mentions a push", () => {
  test.each([
    'git log --grep="git push"',
    "sed -n '/git push/p' notes",
    'gh api repos/{owner}/{repo}/issues/1/comments -f body="then git push it"',
    'git log --grep="git commit" && sed -n \'/git push/p\' notes',
    // Only the count finds this one, in a folder it cannot read.
    String.raw`sed -n 's/git -C a\ b push/x/p' notes`,
  ])("is allowed: %s", (command) => {
    expect(reason(repo(), command)).not.toContain("push preflight");
  });

  test.each(["bash -c 'git push'", 'git submodule foreach "git push"', 'echo "$(git push)"'])("but not one that runs it: %s", (command) => {
    expect(needsPreflight(repo(), command)).toBe(true);
  });

  // An apostrophe in a comment opens a "quote" that can swallow a real push, so a command with a comment mentions nothing.
  test("but not in a command with a comment", () => {
    expect(needsPreflight(repo(), 'git log --grep="git push" # history')).toBe(true);
    expect(reason(repo(), 'git log --grep="#1 git push"')).not.toContain("push preflight");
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
    "git push --dry-run --force origin feature",
  ])("needs no record: %s", (command) => {
    expect(needsPreflight(repo(), command)).toBe(false);
  });

  test.each([
    "git push --dry-run --no-dry-run",
    "git push -o --dry-run origin feature",
    "git push -n --receive-pack=x origin feature",
    "git push --no-delete --delete origin old",
  ])("an unknown option needs a record: %s", (command) => {
    expect(needsPreflight(repo(), command)).toBe(true);
  });
});

describe("git calls of the push rule", () => {
  const failing = (code?: string) => {
    const timeouts: Array<number | undefined> = [];
    const openGit = () => (_args: string[], timeout?: number) => {
      timeouts.push(timeout);
      throw Object.assign(new Error("failed"), code ? { code } : {});
    };
    const msg = pushPreflightProblem("git push", gitSteps("git push"), tmpdir(), openGit) ?? "";
    return { msg, timeouts };
  };

  test("a call that fails is reported as an unreadable change", () => {
    const { msg } = failing();
    expect(msg).toMatch(/could not be read/);
    expect(msg).not.toMatch(/carries files/);
  });

  test("a call that times out says so and to retry, not that there is no record", () => {
    const { msg } = failing("ETIMEDOUT");
    expect(msg).toMatch(/did not answer within 3 seconds/);
    expect(msg).toMatch(/push again/);
    expect(msg).not.toMatch(/no passing preflight record/);
  });

  test("carry a timeout", () => {
    // Three calls at most, well inside the hook's 30 seconds.
    const inside = (t: number | undefined) => t !== undefined && t > 0 && t * 3 < 15_000;
    const { timeouts } = failing();
    expect(timeouts.length).toBeGreaterThan(0);
    expect(timeouts.every(inside)).toBe(true);
    // And through the hook itself.
    const dir = repo();
    askedTimeouts.length = 0;
    expect(needsPreflight(dir, "git push")).toBe(true);
    expect(askedTimeouts.filter(inside).length).toBeGreaterThanOrEqual(3);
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
