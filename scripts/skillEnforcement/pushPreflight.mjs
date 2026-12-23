/**
 * The push half of the skill gate (SCRUM-1151 step 4): a readable `git push` of a branch that changes more than
 * documentation needs a passing preflight record for HEAD in the pushed worktree's git directory.
 * docs/adr/2026-12-23-scrum1151-push-needs-preflight.md gives the decision and its limits. A guard on mistakes: the record
 * can be written by hand.
 */
import path from "node:path";
import { isDocsPath, recordPasses } from "../preflight/pushRecord.mjs";

/** Options that do not add anything to what a push sends. */
const PLAIN_PUSH_FLAGS = new Set(["-q", "--quiet", "-v", "--verbose", "--porcelain", "--progress", "-n", "--dry-run", "-f", "--force", "--no-verify"]);
/** The agent hook's own edits; a `git add` in the pushing command is not expected to pick them up. */
const HOOK_FILES = new Set([".gitignore", ".ignore"]);
const DYNAMIC = /[$`~]/;

/**
 * Whether the words after `git push` only delete remote refs: `--delete`/`-d` with a remote and a name, or only `:name`
 * refspecs. Anything not understood is not a delete. https://git-scm.com/docs/git-push
 * @param {Array<{ text: string, dynamic: boolean }> | null} words
 */
export function deletesOnly(words) {
  if (!words || words.some((w) => w.dynamic)) return false;
  let flagged = false;
  const names = [];
  let target = false;
  for (const { text } of words) {
    if (target || /^\d*(>>?|<)$/.test(text)) {
      // a redirection operator, then the file it names
      target = !target;
      continue;
    }
    if (text === "--delete" || text === "-d") flagged = true;
    else if (PLAIN_PUSH_FLAGS.has(text) || /^\d*[<>]/.test(text)) continue;
    else if (text.startsWith("-")) return false;
    else names.push(text);
  }
  const refs = names.slice(1);
  return refs.length > 0 && (flagged || refs.every((ref) => /^:./.test(ref)));
}

/** Git Bash spells `C:\x` as `/c/x`, which Node does not resolve. */
const fromShell = (dir) => (process.platform === "win32" ? dir.replace(/^\/([a-z])(?=\/|$)/i, "$1:") : dir);

/**
 * What the push can carry: the branch since main, plus, when the same command commits, everything the working tree could put
 * in that commit. Null when there is no main to compare with.
 * @param {(args: string[]) => string[]} git @param {boolean} commits
 */
function changedPaths(git, commits) {
  let base;
  for (const ref of ["origin/main", "main"]) {
    try {
      base = git(["merge-base", ref, "HEAD"])[0];
    } catch {
      continue;
    }
    if (base) break;
  }
  if (!base) return null;
  const files = git(["-c", "core.quotePath=false", "diff", "--name-only", "--no-renames", base, "HEAD"]);
  if (!commits) return files;
  const pending = git(["-c", "core.quotePath=false", "status", "--porcelain", "--no-renames", "--untracked-files=all"]);
  return files.concat(pending.map((line) => line.slice(3)).filter((file) => !HOOK_FILES.has(file)));
}

/** @param {(args: string[]) => string[]} git */
function hasPassingRecord(git) {
  try {
    const [sha, gitDir] = git(["rev-parse", "HEAD", "--absolute-git-dir"]);
    return recordPasses(gitDir, sha);
  } catch {
    return false;
  }
}

function refusal(dir, commits) {
  return [
    "Blocked by the push preflight (.claude/skills/README.md, Enforcement).",
    `This push carries files that are not documentation, and ${commits ? "the same command makes a commit, which no preflight run has seen" : "there is no passing preflight record for HEAD"} (${dir}).`,
    "Commit first, then run this in that repository, after the commit:",
    "  node scripts/preflight/preflight.mjs --quick",
    "It takes a few minutes, so run it in the background. When it passes, run `git push` as its own command.",
  ].join("\n");
}

/**
 * @param {Array<{ step: string, dirs: string[], opaque: boolean, unknown: boolean, deleteOnly?: boolean }>} steps
 * @param {string} cwd @param {((dir: string) => (args: string[]) => string[]) | null} openGit null when there is no git
 * @returns {string | null} why the command is refused
 */
export function pushPreflightProblem(steps, cwd, openGit) {
  // An unknown commit beside an unknown push is the fallback for a part nobody can read, not a commit seen in the command.
  const unreadable = steps.some((s) => s.step === "push" && s.unknown);
  const commits = steps.some((s) => s.step === "commit" && !(s.unknown && unreadable));
  for (const { step, dirs, opaque, unknown, deleteOnly } of steps) {
    // A step the hook cannot read is left to the skill rules: denying it would deny harmless commands.
    if (step !== "push" || deleteOnly || unknown || opaque || dirs.some((d) => DYNAMIC.test(d))) continue;
    const dir = dirs.reduce((from, d) => path.resolve(from, fromShell(d)), cwd);
    const git = openGit?.(dir);
    // The record first: a passing push needs no diff.
    if (!commits && git && hasPassingRecord(git)) continue;
    let changed = null;
    try {
      changed = git ? changedPaths(git, commits) : null;
    } catch {
      // not a repository, or git failed: the change is unknown
    }
    if (changed?.every(isDocsPath)) continue;
    return refusal(dir, commits);
  }
  return null;
}
