#!/usr/bin/env node
/**
 * SCRUM-1151: a swarm that starts after its pull request head moved has nothing
 * to certify. "Superseded" is a positive finding: an error, a timeout, an odd or
 * incomplete answer and an empty list all leave the run going as before.
 * https://docs.github.com/en/rest/pulls/pulls#list-pull-requests
 */

import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SHA = /^[a-f0-9]{40}$/u;
const PAGE_SIZE = 100;
const TIMEOUT_MS = 30_000;

export function isHeadSuperseded({ repository, headSha, headBranch, pulls }) {
  if (!SHA.test(headSha ?? "") || !Array.isArray(pulls)) return false;
  if (pulls.length === 0 || pulls.length >= PAGE_SIZE) return false;
  return pulls.every(
    (pull) =>
      Number.isSafeInteger(pull?.number) &&
      pull.base?.ref === "main" &&
      pull.head?.repo?.full_name === repository &&
      pull.head.ref === headBranch &&
      SHA.test(pull.head.sha ?? "") &&
      pull.head.sha !== headSha,
  );
}

async function findSuperseded({ env, fetchImpl, readFile }) {
  const repository = env.GITHUB_REPOSITORY;
  const run = JSON.parse(readFile(env.GITHUB_EVENT_PATH, "utf8")).workflow_run;
  if (!run?.head_branch || run.head_repository?.full_name !== repository) throw new Error("No usable run.");
  const owner = repository.split("/")[0];
  const response = await fetchImpl(
    `https://api.github.com/repos/${repository}/pulls?state=all&base=main` +
      `&head=${owner}:${encodeURIComponent(run.head_branch)}&per_page=${PAGE_SIZE}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  );
  // GitHub sends a Link header only when the listing has more than one page.
  if (response.status !== 200 || response.headers.get("link") !== null)
    throw new Error("GitHub did not give the whole listing.");
  return isHeadSuperseded({
    repository,
    headSha: run.head_sha,
    headBranch: run.head_branch,
    pulls: await response.json(),
  });
}

/** @param {{env?: Record<string, string | undefined>,
 * fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>,
 * readFile?: (file: string, encoding: "utf8") => string,
 * appendFile?: (file: string, text: string) => void, log?: (line: string) => void}} [options] */
export async function checkSwarmHead({
  env = process.env,
  fetchImpl = fetch,
  readFile = readFileSync,
  appendFile = appendFileSync,
  log = console.log,
} = {}) {
  try {
    if (!(await findSuperseded({ env, fetchImpl, readFile }))) {
      log("The triggering head is not proven superseded; the swarm continues.");
      return false;
    }
    const message = "The triggering head is superseded: no pull request from its branch into main still has it. No check is written.";
    log(message);
    appendFile(env.GITHUB_STEP_SUMMARY, `${message}\n`);
    appendFile(env.GITHUB_OUTPUT, "superseded=true\n");
    return true;
  } catch {
    // Fixed text: an error message could carry a token or candidate-chosen text.
    log("Could not tell whether the head is superseded; treating the head as current.");
    return false;
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : undefined;
if (invokedPath && invokedPath === fileURLToPath(import.meta.url)) {
  await checkSwarmHead();
}
