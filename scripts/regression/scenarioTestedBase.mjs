/**
 * SCRUM-1215: the base of a tested merge, read from Git. An event's `base.sha` stays where it was when
 * main moves on, so the one rule here replaces it for the local producer and the trusted completion:
 * the first parent of a two-parent merge of the pull request head, when that parent is on main and
 * main has only moved forward to it from the event's base.
 */
import { execFileSync } from "node:child_process";
import { resolveTrustedGitExecutable } from "../trustedGit.mjs";
import { hostedReplayCandidate } from "./trustedBrowserSource.mjs";

const SHA = /^[a-f0-9]{40}$/u;
/** Written only by the fetch below: no ref an event or a pull request can supply. */
/** Where readTestedBase leaves the main it has just fetched. */
export const PROTECTED_MAIN = "refs/autoflow/scenario-main";

/** Refuses on any doubt, a Git error included. */
export function readTestedBase(root, { testedSha, headSha, eventBaseSha }) {
  const refusal = () => new Error("SCENARIO_TESTED_BASE_INVALID");
  if (![testedSha, headSha, eventBaseSha].every(value => typeof value === "string" && SHA.test(value))) throw refusal();
  const git = (...args) => execFileSync(resolveTrustedGitExecutable(), ["--no-replace-objects", ...args], {
    cwd: root, encoding: "utf8", timeout: 60_000, maxBuffer: 64 * 1024, stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  try {
    git("fetch", "--no-tags", "origin", `+refs/heads/main:${PROTECTED_MAIN}`);
    // A shallow history cuts parents off, so ancestry read from it proves nothing.
    if (git("rev-parse", "--is-shallow-repository") !== "false") throw refusal();
    const [commit, base, second, ...more] = git("rev-list", "--parents", "-n", "1", testedSha, "--").split(" ");
    if (commit !== testedSha || second !== headSha || more.length) throw refusal();
    git("merge-base", "--is-ancestor", base, PROTECTED_MAIN);
    git("merge-base", "--is-ancestor", eventBaseSha, base);
    return base;
  } catch {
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
