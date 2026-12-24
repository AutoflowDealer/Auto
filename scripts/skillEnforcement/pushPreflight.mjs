/**
 * The push half of the skill gate (SCRUM-1151 step 4): a `git push` of a branch that changes more than documentation needs a
 * passing preflight record for HEAD, and only a plain push is judged by it; a push written any other way is refused.
 * docs/adr/2026-12-23-scrum1151-push-needs-preflight.md gives the decision and its limits.
 */
import path from "node:path";
import { isDocsPath, recordPasses } from "../preflight/pushRecord.mjs";

/** Options that do not add anything to what a push sends, those that delete, and those under which it sends nothing. */
const PLAIN_PUSH_FLAGS = new Set(["-q", "--quiet", "-v", "--verbose", "--porcelain", "--progress", "-f", "--force", "--force-with-lease", "--no-verify", "--atomic"]);
const DELETES = new Set(["-d", "--delete"]);
const SENDS_NOTHING = new Set(["-n", "--dry-run", "-h", "--help"]);

// A word the shell passes on as written (https://www.gnu.org/software/bash/manual/html_node/Quoting.html), a redirection with
// its target, any number of both, and the one accepted command: `[cd <path> &&] git [-C <path>] [-c <key=value>] push ...`.
const WORD = String.raw`(?:"(?:\\[^"$\x60\\\n]|[^"$\x60\\\n])*"|'[^'\n]*'|[^\s"'$\x60#;&|()<>\\*?[])+`;
// Digits are a file descriptor only as a whole word before `<` or `>`. One reading each keeps the match from backtracking.
const REDIRECT = String.raw`(?:&>>?|(?:(?<=[ \t])\d+)?(?:>>|>\||>&|<&|>|<))[ \t]*${WORD}`;
const REST = String.raw`(?:[ \t]*${REDIRECT}|[ \t]+(?!\d+[<>])${WORD})*`;
const PLAIN_PUSH = new RegExp(
  String.raw`^(?:cd[ \t]+(${WORD})[ \t]*&&[ \t]*)?git((?:[ \t]+-[Cc][ \t]+${WORD})*)[ \t]+push(${REST})(?:[ \t]*\|[ \t]*(?:tail|head|grep)${REST})?$`,
);
// A command that starts as a push, whatever its words expand to and whatever follows.
const ANY_WORD = String.raw`(?:"(?:\\[\s\S]|[^"\\])*"|'[^']*'|\\[\s\S]|[^\s"'\\;&|()<>])+`;
const STARTS_AS_PUSH = new RegExp(
  String.raw`^\s*(?:cd[ \t]+${ANY_WORD}[ \t]*&&\s*)?git(?:[ \t]+-[Cc][ \t]+${ANY_WORD})*[ \t]+push(?![^\s;&|()<>])`,
);
const PARTS = new RegExp(`${REDIRECT}|(${WORD})`, "g");
/** The words of a matched part, unquoted and without its redirections. */
const words = (part = "") => [...part.matchAll(PARTS)].flatMap(([, word]) => (word ? [word.replace(/"([^"]*)"|'([^']*)'/g, "$1$2")] : []));

/** The command with its continued lines joined, as the shell reads it. @param {string} command */
const joinLines = (command) => command.replace(/\\\r?\n/g, "");

/** The command as a plain push, or null. @param {string} command @returns {{ dirs: string[], args: string[] } | null} */
function plainPush(command) {
  const text = joinLines(command).trim();
  // `~` and `{a,b}` outside quotes expand; `@{u}` does not.
  if (/(?:^|\s)~|\{[^\s}]*(?:,|\.\.)/.test(text.replace(/"[^"]*"|'[^']*'/g, "_"))) return null;
  const found = PLAIN_PUSH.exec(text);
  if (!found) return null;
  const [cd, options] = [words(found[1]), words(found[2])];
  // With CDPATH set, Bash may enter another checkout for a relative `cd` target not starting with `.` or `..`.
  if (process.env.CDPATH && cd.some((d) => !path.isAbsolute(fromShell(d)) && !/^\.\.?(\/|$)/.test(d))) return null;
  const dirs = [...cd, ...options.filter((_word, i) => i % 2 && options[i - 1] === "-C")];
  return { dirs, args: words(found[3]) };
}

const COMMENT = /(\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"|'[^']*')|(?<![^\s;&|()<>])#.*/g;
/** The command without its comments. @param {string} command */
export const withoutComments = (command) => command.replace(COMMENT, (_match, kept) => kept ?? "");

/**
 * Whether a push with these arguments can change no file a preflight run judges: a dry run or help, or only deletes of remote
 * refs (`--delete`/`-d` with a remote and a name, or only `:name` refspecs). An option not listed here needs a record, because
 * it may undo another (`--no-dry-run`) or take it as its value (`-o`). https://git-scm.com/docs/git-push
 * @param {string[]} args
 */
function needsNoRecord(args) {
  const flags = args.filter((a) => a.startsWith("-"));
  if (!flags.every((f) => SENDS_NOTHING.has(f) || DELETES.has(f) || PLAIN_PUSH_FLAGS.has(f.split("=")[0]))) return false;
  const refs = args.filter((a) => !a.startsWith("-")).slice(1);
  return flags.some((f) => SENDS_NOTHING.has(f)) || (refs.length > 0 && (flags.some((f) => DELETES.has(f)) || refs.every((r) => /^:./.test(r))));
}

/** Git Bash spells `C:\x` as `/c/x`, which Node does not resolve. */
const fromShell = (dir) => (process.platform === "win32" ? dir.replace(/^\/([a-z])(?=\/|$)/i, "$1:") : dir);

/** Per call: three calls stay well inside the hook's 30 seconds (.claude/settings.json), after the skill rules' own fetch. */
const GIT_TIMEOUT = 3000;

/** Throws only when git timed out, which says nothing about the record. @param {(args: string[]) => string[]} git */
function hasPassingRecord(git) {
  try {
    const [sha, gitDir] = git(["rev-parse", "HEAD", "--absolute-git-dir"]);
    return recordPasses(gitDir, sha);
  } catch (error) {
    if (error.code === "ETIMEDOUT") throw error;
    return false;
  }
}

const blocked = (...lines) => ["Blocked by the push preflight (.claude/skills/README.md, Enforcement).", ...lines].join("\n");
const HOW = [
  "A push of code needs a passing record for HEAD. In that repository, after the commit:",
  "  node scripts/preflight/preflight.mjs --quick",
  "It takes a few minutes, so run it in the background. When it passes, run `git push` as its own command.",
];
const NOT_PLAIN = "Run `git push` as its own command, with literal values: `[cd <dir> &&] git push ...`, then at most one pipe to tail, head or grep.";

/**
 * @param {string} command the whole shell command
 * @param {Array<{ step: string, unknown: boolean, seen?: boolean, mention?: boolean }>} steps what the skill gate's scan sees in it; `seen` is a push in an unknown folder
 * @param {string} cwd @param {((dir: string) => (args: string[], timeout?: number) => string[]) | null} openGit null when there is no git
 * @returns {string | null} why the command is refused
 */
export function pushPreflightProblem(command, steps, cwd, openGit) {
  const push = plainPush(command);
  if (!push) {
    // Elsewhere in a command, a step the hook cannot read is left to the skill rules: denying it would deny harmless commands.
    const seen = STARTS_AS_PUSH.test(joinLines(command)) || steps.some((s) => s.step === "push" && (!s.unknown || s.seen) && !s.mention);
    return seen ? blocked(NOT_PLAIN, ...HOW) : null;
  }
  if (needsNoRecord(push.args)) return null;
  const dir = push.dirs.reduce((from, d) => path.resolve(from, fromShell(d)), cwd);
  const open = openGit?.(dir);
  const git = open && ((args) => open(args, GIT_TIMEOUT));
  let changed = null;
  try {
    // The record first: a passing push needs no diff.
    if (git && hasPassingRecord(git)) return null;
    if (git) {
      const base = git(["merge-base", "origin/main", "HEAD"])[0];
      changed = git(["-c", "core.quotePath=false", "diff", "--name-only", "--no-renames", base, "HEAD"]);
    }
  } catch (error) {
    if (error.code === "ETIMEDOUT") {
      return blocked(`git did not answer within ${GIT_TIMEOUT / 1000} seconds in ${dir}, so the push could not be checked. The machine is busy: run the push again.`);
    }
    // not a repository, no origin/main, or git failed: the change is unknown
  }
  if (changed?.every(isDocsPath)) return null;
  const what = changed ? "This push carries files that are not documentation" : "What this push changes since origin/main could not be read";
  return blocked(`${what}, and there is no passing preflight record for HEAD (${dir}).`, ...HOW);
}
