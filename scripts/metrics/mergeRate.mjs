// Merged PRs a day on main, and how many of them were reverts (SCRUM-1151 step 8).
// usage: git fetch origin && node scripts/metrics/mergeRate.mjs [--days 7]
// Reads local git history only. A fault that was fixed forward is not a revert and is not counted.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { resolveTrustedGitExecutable } from "../trustedGit.mjs";

/** Owner's target, 2026-12-16. */
export const TARGET_PER_DAY = 80;
const DAY_MS = 86_400_000;
/** GitHub's subjects for a squash merge and for a merge commit. */
const PR_SUBJECT = /\(#\d+\)$|^Merge pull request #\d+ from /;

/** @typedef {{ sha: string, date: string, subject: string, body: string }} Commit */

/** Commits of main, newest first. @param {string} [cwd] @returns {Commit[]} */
export function readMain(cwd) {
  const git = (/** @type {string[]} */ ...args) =>
    execFileSync(resolveTrustedGitExecutable(), args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (git("rev-parse", "--is-shallow-repository").trim() !== "false") {
    throw new Error("This clone has no full history, so the count would be too low. Run: git fetch --unshallow origin");
  }
  // The exact ref, because a local branch can have the same name.
  const tip = git("show-ref", "--verify", "--hash", "refs/remotes/origin/main").trim();
  const log = git("log", tip,"--first-parent", "--format=%H%x1f%cI%x1f%s%x1f%b%x1e");
  return log.split("\x1e").map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const [sha, date, subject, body = ""] = entry.split("\x1f");
    return { sha, date, subject, body };
  });
}

/**
 * A squash commit also carries the messages of its branch, and a branch can revert its own commits.
 * So when git's own lines name the commits, one of them must be on main. Otherwise GitHub's title or the
 * conventional one decides. "Revert the build file" and "Revert button asks first" look the same, so other
 * titles that start with the word are unclear.
 * @param {string} title @param {string} body @param {Set<string>} mainShas @returns {"yes" | "no" | "unclear"}
 */
function isRevert(title, body, mainShas) {
  const named = [...body.matchAll(/^This reverts commit ([0-9a-f]{40})\b/gm)];
  if (named.length > 0) return named.some(([, sha]) => mainShas.has(sha)) ? "yes" : "no";
  if (/^(?:revert "|revert(?:\([^)]*\))?!?: )/i.test(title)) return "yes";
  return /^revert\b/i.test(title) ? "unclear" : "no";
}

/** The PR title; a merge commit has it on the first line of the body. @param {Commit} commit */
function prTitle({ subject, body }) {
  const mergeCommit = /^Merge pull request (#\d+) from /.exec(subject);
  return mergeCommit ? { number: `${mergeCommit[1]} `, title: body.split("\n", 1)[0] } : { number: "", title: subject };
}

/** The last `days` complete UTC days, oldest first. @param {Commit[]} commits @param {number} days @param {Date} now */
export function mergeRate(commits, days, now) {
  const today = Date.parse(now.toISOString().slice(0, 10));
  const perDay = Array.from({ length: days }, (_, i) => ({
    day: new Date(today - (days - i) * DAY_MS).toISOString().slice(0, 10), merged: 0,
  }));
  const mainShas = new Set(commits.map(({ sha }) => sha));
  /** @type {string[]} */
  const reverts = [];
  /** @type {string[]} */
  const unclear = [];
  for (const commit of commits) {
    const row = perDay.find(({ day }) => day === new Date(commit.date).toISOString().slice(0, 10));
    if (!row || !PR_SUBJECT.test(commit.subject)) continue;
    row.merged += 1;
    const { number, title } = prTitle(commit);
    const verdict = isRevert(title, commit.body, mainShas);
    if (verdict === "yes") reverts.push(number + title);
    if (verdict === "unclear") unclear.push(number + title);
  }
  const merged = perDay.reduce((sum, row) => sum + row.merged, 0);
  return { perDay, merged, reverts, unclear };
}

/** @param {ReturnType<typeof mergeRate>} rate */
export function report({ perDay, merged, reverts, unclear }) {
  const share = merged ? `${((100 * reverts.length) / merged).toFixed(1)}%` : "no merges";
  return [
    ...perDay.map((row) => `${row.day}  ${row.merged}`),
    `merged: ${merged} PRs, ${(merged / perDay.length).toFixed(1)} a day (target ${TARGET_PER_DAY})`,
    `reverts: ${reverts.length} (${share})`,
    ...reverts.map((title) => `  ${title}`),
    ...(unclear.length > 0 ? [`not counted, check by hand: ${unclear.length}`, ...unclear.map((title) => `  ${title}`)] : []),
  ].join("\n");
}

/** Null means the arguments are wrong. @param {string[]} args @returns {number | null} */
export function parseDays(args) {
  if (args.length === 0) return 7;
  const [flag, value] = args;
  if (args.length !== 2 || flag !== "--days" || !/^[1-9]\d{0,2}$/.test(value) || Number(value) > 366) return null;
  return Number(value);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const days = parseDays(process.argv.slice(2));
  if (days === null) {
    console.error("usage: node scripts/metrics/mergeRate.mjs [--days <1 to 366>]");
    process.exit(2);
  }
  console.log(report(mergeRate(readMain(), days, new Date())));
}
