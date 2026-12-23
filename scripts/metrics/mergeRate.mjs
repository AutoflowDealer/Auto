// Merged PRs a day on main, and how many of them were reverts (SCRUM-1151 step 8).
// usage: git fetch origin && node scripts/metrics/mergeRate.mjs [--days 7]
// Reads local git history only. A fault that was fixed forward is not a revert and is not counted.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** Owner's target, 2026-12-16. */
export const TARGET_PER_DAY = 80;
const DAY_MS = 86_400_000;
const PR_NUMBER = /\(#(\d+)\)$/;

/** @typedef {{ sha: string, date: string, subject: string, body: string }} Commit */

/** Commits of main, newest first. @param {string} [cwd] @returns {Commit[]} */
export function readMain(cwd) {
  const format = "--format=%H%x1f%cI%x1f%s%x1f%b%x1e";
  const log = execFileSync("git", ["log", "origin/main", "--first-parent", format], {
    cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024,
  });
  return log.split("\x1e").map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const [sha, date, subject, body = ""] = entry.split("\x1f");
    return { sha, date, subject, body };
  });
}

/**
 * A squash commit also carries the messages of its branch, and a branch can revert its own commits.
 * So the text counts only when the commit it names is on main.
 * @param {Commit} commit @param {string[]} mainShas
 */
function isRevert(commit, mainShas) {
  if (/^revert\b/i.test(commit.subject)) return true;
  return [...commit.body.matchAll(/This reverts commit ([0-9a-f]{7,40})/g)]
    .some(([, sha]) => mainShas.some((onMain) => onMain.startsWith(sha)));
}

/** The last `days` complete UTC days, oldest first. @param {Commit[]} commits @param {number} days @param {Date} now */
export function mergeRate(commits, days, now) {
  const today = Date.parse(now.toISOString().slice(0, 10));
  const perDay = Array.from({ length: days }, (_, i) => ({
    day: new Date(today - (days - i) * DAY_MS).toISOString().slice(0, 10), merged: 0,
  }));
  const mainShas = commits.map(({ sha }) => sha);
  const reverts = [];
  for (const commit of commits) {
    const row = perDay.find(({ day }) => day === new Date(commit.date).toISOString().slice(0, 10));
    if (!row || !PR_NUMBER.test(commit.subject)) continue;
    row.merged += 1;
    if (isRevert(commit, mainShas)) reverts.push(commit.subject);
  }
  const merged = perDay.reduce((sum, row) => sum + row.merged, 0);
  return { perDay, merged, reverts };
}

/** @param {ReturnType<typeof mergeRate>} rate */
export function report({ perDay, merged, reverts }) {
  const share = merged ? `${((100 * reverts.length) / merged).toFixed(1)}%` : "no merges";
  return [
    ...perDay.map((row) => `${row.day}  ${row.merged}`),
    `merged: ${merged} PRs, ${(merged / perDay.length).toFixed(1)} a day (target ${TARGET_PER_DAY})`,
    `reverts: ${reverts.length} (${share})`,
    ...reverts.map((subject) => `  ${subject}`),
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [flag, value] = process.argv.slice(2);
  const days = flag === undefined ? 7 : Number(value);
  if ((flag !== undefined && flag !== "--days") || !Number.isInteger(days) || days < 1 || days > 366) {
    console.error("usage: node scripts/metrics/mergeRate.mjs [--days <1 to 366>]");
    process.exit(2);
  }
  console.log(report(mergeRate(readMain(), days, new Date())));
}
