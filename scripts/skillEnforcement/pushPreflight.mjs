/**
 * The push half of the skill gate (SCRUM-1151 step 4): a readable `git push` of a branch that changes more than
 * documentation needs a passing preflight record for HEAD in the pushed worktree's git directory.
 * docs/adr/2026-12-23-scrum1151-push-needs-preflight.md gives the decision and its limits. A guard on mistakes: the record
 * can be written by hand.
 */
import path from "node:path";
import { isDocsPath, recordPasses } from "../preflight/pushRecord.mjs";

/** Options that do not add anything to what a push sends. */
const PLAIN_PUSH_FLAGS = new Set(["-q", "--quiet", "-v", "--verbose", "--porcelain", "--progress", "-f", "--force", "--no-verify", "--atomic"]);
/** Options under which git sends nothing at all. */
const SENDS_NOTHING = new Set(["-n", "--dry-run", "-h", "--help"]);
const DYNAMIC = /[$`~]/;
// A redirection and its target, or a quoted string (kept). The shell takes redirections out from anywhere in a command:
// https://www.gnu.org/software/bash/manual/html_node/Redirections.html
const REDIRECTION = /("[^"]*"|'[^']*')|(?:(?<![^\s])\d+)?(?:&>>?|>&|<&|>>|>\||>|<)\s*(?:"[^"]*"|'[^']*'|[^\s;&|()<>]+)?/g;

/** The words after `git push` without their redirections. @param {string} tail */
export const withoutRedirections = (tail) => tail.replace(REDIRECTION, (_match, quoted) => quoted ?? " ");

/**
 * Whether the words after `git push` can change no file a preflight run judges: a dry run or help, or only deletes of remote
 * refs (`--delete`/`-d` with a remote and a name, or only `:name` refspecs). Anything not understood needs a record.
 * https://git-scm.com/docs/git-push
 * @param {Array<{ text: string, dynamic: boolean }> | null} words
 */
export function needsNoRecord(words) {
  if (!words) return false;
  if (words.some((w) => SENDS_NOTHING.has(w.text))) return true;
  if (words.some((w) => w.dynamic)) return false;
  let flagged = false;
  const names = [];
  for (const { text } of words) {
    if (text === "--delete" || text === "-d") flagged = true;
    else if (PLAIN_PUSH_FLAGS.has(text) || text.split("=")[0] === "--force-with-lease") continue;
    else if (text.startsWith("-")) return false;
    else names.push(text);
  }
  const refs = names.slice(1);
  return refs.length > 0 && (flagged || refs.every((ref) => /^:./.test(ref)));
}

/** Git Bash spells `C:\x` as `/c/x`, which Node does not resolve. */
const fromShell = (dir) => (process.platform === "win32" ? dir.replace(/^\/([a-z])(?=\/|$)/i, "$1:") : dir);

/** Per call: three calls stay well inside the hook's 30 seconds (.claude/settings.json), after the skill rules' own fetch. */
const GIT_TIMEOUT = 3000;

/** The branch since origin/main. Throws when git cannot say. @param {(args: string[]) => string[]} git */
function changedPaths(git) {
  const base = git(["merge-base", "origin/main", "HEAD"])[0];
  return git(["-c", "core.quotePath=false", "diff", "--name-only", "--no-renames", base, "HEAD"]);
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

const COMMITS = "The same command makes a commit, which no preflight run has seen. Commit first, then run `git push` as its own command.";
const LOST_DIR = "The repository this push runs in cannot be told after `pushd`, `popd` or a `cd` inside parentheses. Run `git push` as its own command.";

function refusal(why) {
  return [
    "Blocked by the push preflight (.claude/skills/README.md, Enforcement).",
    why,
    "A push of code needs a passing record for HEAD. In that repository, after the commit:",
    "  node scripts/preflight/preflight.mjs --quick",
    "It takes a few minutes, so run it in the background. When it passes, run `git push` as its own command.",
  ].join("\n");
}

/**
 * @param {Array<{ step: string, dirs: string[], opaque: boolean, unknown: boolean, fallback?: boolean, mention?: boolean,
 *   lostDir?: boolean, noRecord?: boolean }>} steps
 * @param {string} cwd @param {((dir: string) => (args: string[], timeout?: number) => string[]) | null} openGit null when there is no git
 * @returns {string | null} why the command is refused
 */
export function pushPreflightProblem(steps, cwd, openGit) {
  // `fallback` marks the commit and push gitSteps adds for a part nobody can read; it is not a commit seen in the command.
  const commits = steps.some((s) => s.step === "commit" && !s.fallback && !s.mention);
  for (const { step, dirs, opaque, unknown, mention, lostDir, noRecord } of steps) {
    // A step the hook cannot read is left to the skill rules: denying it would deny harmless commands.
    if (step !== "push" || unknown || mention || noRecord) continue;
    if (commits) return refusal(COMMITS);
    if (lostDir) return refusal(LOST_DIR);
    if (opaque || dirs.some((d) => DYNAMIC.test(d))) continue;
    const dir = dirs.reduce((from, d) => path.resolve(from, fromShell(d)), cwd);
    const open = openGit?.(dir);
    const git = open && ((args) => open(args, GIT_TIMEOUT));
    // The record first: a passing push needs no diff.
    if (git && hasPassingRecord(git)) continue;
    let changed = null;
    try {
      changed = git ? changedPaths(git) : null;
    } catch {
      // not a repository, no origin/main, or git failed or timed out: the change is unknown
    }
    if (changed?.every(isDocsPath)) continue;
    const what = changed ? "This push carries files that are not documentation" : "What this push changes since origin/main could not be read";
    return refusal(`${what}, and there is no passing preflight record for HEAD (${dir}).`);
  }
  return null;
}
