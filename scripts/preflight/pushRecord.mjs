/**
 * What preflight and the push gate (scripts/skillEnforcement/pushPreflight.mjs) share: the record a preflight run leaves in
 * the worktree's own git directory, and which paths are documentation (SCRUM-1151 step 4,
 * docs/adr/2026-12-23-scrum1151-push-needs-preflight.md). Node built-ins only, so the hook stays cheap to start.
 */
import { readFileSync, truncateSync } from "node:fs";
import path from "node:path";

const RECORD_FILE = "autoflow-preflight.json";

export const LINT_EXTENSIONS = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"]);
/** Under docs/, only plain documents and images are "docs"; scripts and data there are not. */
const DOCS_EXTENSIONS = new Set([".md", ".txt", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".pdf"]);

/**
 * A path is documentation only when it is a Markdown file, or a document or image under docs/.
 * @param {string} p
 */
export function isDocsPath(p) {
  if (/\.md$/i.test(p)) return true;
  return p.startsWith("docs/") && DOCS_EXTENSIONS.has(path.posix.extname(p).toLowerCase());
}

/**
 * Empties the record of the worktree at `root`, without git: git may be what is broken. `.git` is the git directory, or, in a
 * linked worktree, a file naming it (https://git-scm.com/docs/gitrepository-layout). Emptied, not removed: Windows refuses to
 * delete a file another program holds open for writing, but lets it be truncated. Throws when a record is there and stays.
 * @param {string} root
 */
export function dropRecord(root) {
  let gitDir = path.join(root, ".git");
  try {
    gitDir = path.resolve(root, /^gitdir: (.+)$/m.exec(readFileSync(gitDir, "utf8"))[1].trim());
  } catch {
    // a directory, or nothing there
  }
  try {
    truncateSync(path.join(gitDir, RECORD_FILE));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

/**
 * Writes "not passed" for HEAD at once, so an older pass does not outlive a run that fails, throws or is killed. The returned
 * function writes the outcome: a pass needs every check to pass, no changed tracked file at either end, and HEAD unmoved.
 * @param {{ git: (args: string[]) => string, writeText: (file: string, text: string) => void, now: () => number,
 *   mode: "quick" | "full", trackedClean: () => boolean }} input
 * @returns {(passed: boolean) => void}
 */
export function openRecord({ git, writeText, now, mode, trackedClean }) {
  const head = () => git(["rev-parse", "HEAD"]).trim();
  // https://git-scm.com/docs/git-rev-parse: in a linked worktree this is that worktree's own git directory.
  const file = path.join(git(["rev-parse", "--absolute-git-dir"]).trim(), RECORD_FILE);
  const sha = head();
  const write = (passed) => writeText(file, `${JSON.stringify({ sha, passed, mode, time: new Date(now()).toISOString() })}\n`);
  write(false);
  const cleanAtStart = trackedClean();
  return (passed) => write(passed && cleanAtStart && trackedClean() && head() === sha);
}

/** Whether the record in `gitDir` says passed for `sha`. Throws when the record is missing or is not JSON. @param {string} gitDir @param {string} sha */
export function recordPasses(gitDir, sha) {
  const record = JSON.parse(readFileSync(path.join(gitDir, RECORD_FILE), "utf8"));
  return record?.passed === true && record.sha === sha;
}
