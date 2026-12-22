/**
 * SCRUM-1215: the base of a tested merge, read from Git. An event's `base.sha` stays where it was when
 * main moves on, so the one rule here replaces it for the local producer and the trusted completion:
 * the first parent of a two-parent merge of the pull request head, when that parent is on main and
 * main has only moved forward to it from the event's base.
 */
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { resolveTrustedGitExecutable } from "../trustedGit.mjs";
import { hostedReplayCandidate } from "./trustedBrowserSource.mjs";

const SHA = /^[a-f0-9]{40}$/u;
/** The main readTestedBase has just fetched. Only its fetch writes this: no event or pull request names it. */
const PROTECTED_MAIN = "refs/autoflow/scenario-main";

/** Refuses on any doubt, a Git error included. */
export function readTestedBase(root, { testedSha, headSha, eventBaseSha }) {
  const refusal = () => new Error("SCENARIO_TESTED_BASE_INVALID");
  if (![testedSha, headSha, eventBaseSha].every(value => typeof value === "string" && SHA.test(value))) throw refusal();
  // `--no-replace-objects` leaves grafts in force; a graft file that cannot exist turns them off.
  const env = { ...process.env, GIT_GRAFT_FILE: path.join(os.devNull, "no-grafts") };
  const git = (...args) => execFileSync(resolveTrustedGitExecutable(), ["--no-replace-objects", ...args], {
    cwd: root, env, encoding: "utf8", timeout: 60_000, maxBuffer: 64 * 1024, stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  // A shallow history cuts parents off, so ancestry read from it proves nothing.
  const shallow = () => git("rev-parse", "--is-shallow-repository") !== "false";
  try {
    // Playwright fetches the event's base with `--depth=1` in CI, which makes a full checkout shallow.
    // Git refuses `--unshallow` on a complete repository, so it is asked for only when it applies.
    git("fetch", "--no-tags", ...(shallow() ? ["--unshallow"] : []), "origin", `+refs/heads/main:${PROTECTED_MAIN}`);
    if (shallow()) throw refusal();
    const [commit, base, second, ...more] = git("rev-list", "--parents", "-n", "1", testedSha, "--").split(" ");
    if (commit !== testedSha || second !== headSha || more.length) throw refusal();
    git("merge-base", "--is-ancestor", base, PROTECTED_MAIN);
    git("merge-base", "--is-ancestor", eventBaseSha, base);
    return base;
  } catch (error) {
    // The verdict stays a bare code. The job log keeps what Git said, or which rule refused.
    console.error(error);
    throw refusal();
  }
}

/** What the local producer certifies: the event's identity, on the base the tested merge really has. */
export function localScenarioCandidate(root, env) {
  const candidate = hostedReplayCandidate(env, env.BASE_SHA);
  if (!candidate) return null;
  const { testedSha, headSha, baseSha: eventBaseSha } = candidate;
  return { ...candidate, baseSha: readTestedBase(root, { testedSha, headSha, eventBaseSha }) };
}
