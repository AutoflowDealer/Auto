/**
 * SCRUM-1151 step 3, part 6: what screen verification said about one run of the swarm workflow, read with
 * the GitHub CLI. Read only. It never says more than the run proved: every answer that is not a published
 * verdict has its own outcome and exit code. Design: docs/adr/2026-12-22-scrum1151-runtime-verify.md.
 *
 * Everything that comes from GitHub is printed as data and never followed. Of the artifact only
 * `verdict.json` is read, through a pipe; the evidence is not extracted or decrypted.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdtempSync, openSync, readSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { matchesTrustedRunArtifact } from "../intelligence/trustedG5Artifact.mjs";
import { PR_E2E_CHECK } from "../intelligence/trustedPrE2eGate.mjs";
import { matchesTrustedRunIdentity } from "../regression/trustedBrowserReceipt.mjs";
import { EXIT } from "./judge.mjs";
import { cellTitle } from "./results.mjs";

export const REPORT_EXIT = Object.freeze({
  ...EXIT,
  NOT_FINISHED: 5,
  SKIPPED: 6,
  NOTHING_PUBLISHED: 7,
  EXPIRED: 8,
  OTHER_COMMIT: 9,
  UNTRUSTED: 10,
  GITHUB_UNAVAILABLE: 11,
});

/** The names this command shares with the workflows. A test holds them to the workflow text. */
export const NAMES = Object.freeze({
  workflow: "browser-attack-swarm.yml",
  admissionWorkflow: ".github/workflows/authenticated-pr-e2e.yml",
  startJob: "authenticated-pr-e2e-start",
  prepareJob: "trusted-plan",
  buildJobs: ["exact-candidate-source-data", "exact-candidate-build"],
  screenPlanJob: "verify-plan",
  screenJobPrefix: "verify-screens-",
  screenWorker: "verify",
  artifactPrefix: "trusted-verify-screens",
  verdictFile: "verdict.json",
  evidenceFile: "evidence.tar.gpg",
});
const SHA = /^[a-f0-9]{40}$/;
const UNZIP = process.platform === "win32" ? "C:/Program Files/Git/usr/bin/unzip.exe" : "/usr/bin/unzip";
const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
const MAX_VERDICT_BYTES = 2 * 1024 * 1024;
const MAX_LINE = 360;
const MAX_LISTED = 500;

const GH_CANDIDATES = {
  win32: ["C:\\Program Files\\GitHub CLI\\gh.exe"],
  darwin: ["/opt/homebrew/bin/gh", "/usr/local/bin/gh", "/usr/bin/gh"],
  linux: ["/usr/bin/gh", "/usr/local/bin/gh"],
};

export class GitHubError extends Error {
  /** @param {string} message @param {number | null} status the HTTP status, or null when GitHub did not answer */
  constructor(message, status) {
    super(message);
    this.name = "GitHubError";
    this.status = status;
  }
}

/** An answer that ends the report. */
class Answer extends Error {
  /** @param {keyof typeof REPORT_EXIT} outcome @param {string[]} lines */
  constructor(outcome, lines) {
    super(outcome);
    this.outcome = outcome;
    this.lines = lines;
  }
}
const stop = (outcome, ...lines) => {
  throw new Answer(outcome, lines);
};

/**
 * Read-only calls to the repository of the checkout at `root`, with the caller's `gh` sign-in.
 *
 * @param {{ root: string, env?: Record<string, string | undefined>,
 *   exec?: (file: string, args: string[], options: any) => any, exists?: (file: string) => boolean }} input
 */
export function createGitHub({ root, env = process.env, exec = execFileSync, exists = existsSync }) {
  const get = (route, options) => {
    const gh = (GH_CANDIDATES[process.platform] ?? GH_CANDIDATES.linux).find((file) => exists(file));
    if (!gh) throw new Error("the GitHub CLI was not found");
    // GH_REPO would point the placeholders at another repository.
    const { GH_REPO: _ignored, ...rest } = env;
    try {
      return exec(gh, ["api", "--hostname", "github.com", "--method", "GET", `repos/{owner}/{repo}${route}`], {
        cwd: root,
        env: { ...rest, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" },
        ...options,
      });
    } catch (error) {
      const said = String(error?.stderr ?? "").trim() || String(error?.message);
      const status = /\(HTTP (\d{3})\)/.exec(said)?.[1];
      throw new GitHubError(said, status ? Number(status) : null);
    }
  };
  return {
    /** @param {string} route */
    api: (route) => JSON.parse(String(get(route, { maxBuffer: 8 * 1024 * 1024, timeout: 30_000, stdio: ["ignore", "pipe", "pipe"] }))),
    /** @param {string} route @param {string} file */
    download(route, file) {
      const target = openSync(file, "wx");
      try {
        get(route, { timeout: 300_000, stdio: ["ignore", target, "pipe"] });
      } finally {
        closeSync(target);
      }
    },
  };
}

const text = z.string();
const cellSchema = z.object({
  feature: text,
  route: text,
  role: text,
  language: text,
  viewport: text,
  expect: text,
  status: z.enum(["passed", "failed", "skipped"]),
  attempts: z.number().int().positive(),
});
/** NOT_APPLICABLE is absent: the job runs only when screens were selected, so it cannot publish it. */
const verdictSchema = z.object({
  verdict: z.enum(["PASS", "FAIL", "CANNOT_RUN", "NOT_PROVEN"]),
  exitCode: z.number(),
  reasons: z.array(text),
  // Published with every verdict, also when the run wrote none.
  prNumber: z.number().int().positive(),
  prHead: z.string().regex(SHA),
  testedSha: z.string().regex(SHA),
  head: text.nullish(),
  controllerSha: text.nullish(),
  required: z.number().int().optional(),
  executed: z.number().int().optional(),
  cells: z.array(cellSchema).optional(),
  notExercised: z.array(text).optional(),
});

/** Why a PASS does not hold together, or null. */
function passFault(verdict, job) {
  const { cells = [], head, testedSha } = verdict;
  if (job.conclusion !== "success") return `the job that published it ended ${job.conclusion}`;
  if (!cells.length || verdict.required !== cells.length || verdict.executed !== cells.length) {
    return "its cells are not the required and executed cells";
  }
  if (!cells.every((cell) => cell.status === "passed" && cell.attempts === 1)) return "a cell did not pass at its first attempt";
  if (verdict.reasons.length || !verdict.notExercised) return "it has reasons, or does not say what was left out";
  if (head !== testedSha) return "it does not name one tested commit";
  return null;
}

function parseVerdict(json, { run, job }) {
  let parsed;
  try {
    parsed = verdictSchema.safeParse(JSON.parse(json));
  } catch {
    stop("UNTRUSTED", "verdict.json is not JSON.");
  }
  if (!parsed.success || parsed.data.exitCode !== EXIT[parsed.data.verdict]) {
    stop("UNTRUSTED", "verdict.json does not have the shape the screen job publishes.");
  }
  const verdict = parsed.data;
  const claimsPass = verdict.verdict === "PASS";
  let fault = claimsPass ? passFault(verdict, job) : null;
  // A pass has to name the controller. Any other verdict may leave it out, but may not name another one.
  if (!fault && (claimsPass || verdict.controllerSha) && verdict.controllerSha !== run.head_sha) {
    fault = "it names another controller commit than the run's";
  }
  if (fault) stop("UNTRUSTED", `verdict.json says ${verdict.verdict}, but ${fault}.`);
  return verdict;
}

/** The run of the asked attempt, only if it is this repository's swarm workflow run from `main`. */
function trustedRun(github, repository, runId, attempt) {
  const workflow = github.api(`/actions/workflows/${NAMES.workflow}`);
  const run = github.api(attempt ? `/actions/runs/${runId}/attempts/${attempt}` : `/actions/runs/${runId}`);
  const asked = attempt ?? run?.run_attempt;
  const identity = { runId, attempt: asked, workflowId: workflow?.id, repositoryId: repository?.id, controllerSha: run?.head_sha };
  // An answer with a missing id must not match an expectation that is missing too.
  const known = [identity.attempt, identity.workflowId, identity.repositoryId].every((id) => Number.isSafeInteger(id));
  if (!known || !SHA.test(run?.head_sha ?? "") || !matchesTrustedRunIdentity(run, identity)) {
    stop("UNTRUSTED", `Run ${runId} is not a run of ${NAMES.workflow} from this repository's main branch.`);
  }
  return { repository, run, attempt: asked };
}

function inventory(payload, field) {
  const entries = payload?.[field];
  if (!Array.isArray(entries) || entries.length !== payload.total_count) {
    stop("UNTRUSTED", `GitHub listed only part of the ${field}.`);
  }
  return entries;
}

/** Why the screen job was skipped. GitHub reports a skipped job as successful. */
function skipReason(run, jobs) {
  const ended = (name) => jobs.find((job) => job?.name === name)?.conclusion ?? "missing";
  const { startJob, prepareJob, buildJobs, screenPlanJob } = NAMES;
  if (run.conclusion === "cancelled") return "the run was cancelled";
  if (ended(startJob) === "skipped") return "the run was not for a pull request from this repository (a fork, or a push)";
  if (ended(startJob) === "success" && ended(prepareJob) === "skipped") {
    return "the Playwright run that started it did not succeed, or named no pull request, or its head was superseded";
  }
  const failed = [startJob, prepareJob, ...buildJobs, screenPlanJob].find((name) => ended(name) !== "success");
  if (failed) return `an earlier job did not succeed: ${failed} ended ${ended(failed)}`;
  return "every earlier job succeeded, so by the job's condition the plan selected no screen";
}

/** The screen job of this attempt, when it ran. */
function screenJob(github, { run, attempt }) {
  const jobs = inventory(github.api(`/actions/runs/${run.id}/attempts/${attempt}/jobs?per_page=100`), "jobs");
  // A skipped matrix job keeps the unexpanded name.
  const screens = jobs.filter((job) => String(job?.name).startsWith(NAMES.screenJobPrefix));
  if (screens.length > 1) stop("UNTRUSTED", "The run has more than one verify-screens job.");
  if (!screens.length) stop("NOTHING_PUBLISHED", "This run attempt has no verify-screens job, so it verified no screen.");
  const [job] = screens;
  if (job.conclusion === "skipped") stop("SKIPPED", `verify-screens was skipped: ${skipReason(run, jobs)}.`);
  if (job.name !== `${NAMES.screenJobPrefix}${NAMES.screenWorker}` || job.run_id !== run.id) {
    stop("UNTRUSTED", "The job GitHub lists is not this run's verify-screens job.");
  }
  return job;
}

/** The one artifact this job of this run published. The name alone is not trusted. */
function screenArtifact(github, { repository, run, attempt, job }) {
  const name = `${NAMES.artifactPrefix}-${run.id}-${attempt}`;
  const listed = inventory(github.api(`/actions/runs/${run.id}/artifacts?name=${name}&per_page=100`), "artifacts");
  if (!listed.length) {
    const earlier = attempt > 1 ? [`If this attempt did not run the job again, ask with --attempt ${attempt - 1}.`] : [];
    stop("NOTHING_PUBLISHED", `verify-screens ended ${job.conclusion} and GitHub lists no artifact ${name} for this attempt.`, ...earlier);
  }
  const [artifact] = listed;
  const made = Date.parse(artifact?.created_at);
  const expected = { artifactId: artifact?.id, repositoryId: repository.id, runId: run.id, controllerSha: run.head_sha };
  // Expiry is its own answer, so it is left out of the ownership check and asked after it.
  const belongs =
    listed.length === 1 &&
    Number.isSafeInteger(artifact.id) &&
    matchesTrustedRunArtifact({ ...artifact, expired: false }, expected, name) &&
    made >= Date.parse(job.started_at) &&
    made <= Date.parse(job.completed_at);
  if (!belongs) stop("UNTRUSTED", `Artifact ${name} was not made by this run's verify-screens job.`);
  if (artifact.expired !== false) stop("EXPIRED", `Artifact ${name} expired at ${artifact.expires_at}.`);
  return artifact;
}

function unzip(args) {
  return execFileSync(UNZIP, args, { encoding: "utf8", env: {}, maxBuffer: MAX_VERDICT_BYTES, timeout: 30_000, stdio: ["ignore", "pipe", "pipe"] });
}

function digestOf(file) {
  const hash = createHash("sha256");
  const chunk = Buffer.alloc(1024 * 1024);
  const source = openSync(file, "r");
  try {
    for (let size = readSync(source, chunk); size > 0; size = readSync(source, chunk)) hash.update(chunk.subarray(0, size));
  } finally {
    closeSync(source);
  }
  return `sha256:${hash.digest("hex")}`;
}

/** `verdict.json` and whether sealed evidence lies beside it. Nothing else leaves the archive. */
function readArchive(github, artifact) {
  if (!(artifact.size_in_bytes <= MAX_ARCHIVE_BYTES)) stop("UNTRUSTED", "The artifact is larger than this command reads.");
  if (!existsSync(UNZIP)) throw new Error("unzip was not found");
  const folder = mkdtempSync(path.join(os.tmpdir(), "verify-report-"));
  try {
    const archive = path.join(folder, "artifact.zip");
    try {
      github.download(`/actions/artifacts/${artifact.id}/zip`, archive);
    } catch (error) {
      if (error?.status === 410) stop("EXPIRED", `Artifact ${artifact.name} is gone (HTTP 410).`);
      throw error;
    }
    if (digestOf(archive) !== artifact.digest) stop("UNTRUSTED", "The downloaded bytes are not the ones GitHub lists for the artifact.");
    try {
      const names = unzip(["-Z1", archive]).split(/\r?\n/);
      if (names.filter((name) => name === NAMES.verdictFile).length !== 1) throw new Error("no single verdict.json");
      return { json: unzip(["-p", archive, NAMES.verdictFile]), sealed: names.includes(NAMES.evidenceFile) };
    } catch {
      return stop("UNTRUSTED", "The artifact holds no single readable verdict.json within its size limit.");
    }
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  }
}

function section(title, items) {
  // A list the verdict does not carry is not an empty one.
  if (!items) return [`${title}: not stated`];
  if (!items.length) return [`${title}: none`];
  const more = items.length > MAX_LISTED ? [`  and ${items.length - MAX_LISTED} more`] : [];
  return [`${title}:`, ...items.slice(0, MAX_LISTED).map((item) => `  - ${item}`), ...more];
}

function describeVerdict(verdict) {
  const cells = verdict.cells?.map((cell) =>
    `${cell.status} ${cellTitle(cell)}${cell.attempts > 1 ? ` (${cell.attempts} attempts)` : ""}`,
  );
  return [
    ...section("Reasons", verdict.reasons),
    `Pull request: #${verdict.prNumber} at head ${verdict.prHead}`,
    `Tested commit: ${verdict.testedSha}`,
    `Controller commit: ${verdict.controllerSha ?? "none"}`,
    `Cells required: ${verdict.required ?? "unknown"}, executed: ${verdict.executed ?? "unknown"}`,
    ...section("Cells", cells),
    ...section("Not exercised", verdict.notExercised),
    ...(verdict.verdict === "PASS" ? ["A PASS means the listed screens rendered. It does not show that their actions work."] : []),
  ];
}

function evidenceLines({ repository, run }, artifact, sealed) {
  if (!sealed) return ["Encrypted evidence: none in the artifact"];
  return [
    `Encrypted evidence: ${NAMES.evidenceFile} in artifact ${artifact.name}, until ${artifact.expires_at}`,
    `  https://github.com/${repository.full_name}/actions/runs/${run.id}/artifacts/${artifact.id}`,
    `  gh run download ${run.id} --name ${artifact.name} --dir <folder>`,
  ];
}

/**
 * The run the swarm's check names for the pull request's current head. The check is only a pointer: the
 * verdict has to name the same pull request and head. GitHub sets the check's details URL to the check's
 * own page, so the run is read from `external_id` (`g5:<pull request>:<run>:<attempt>`).
 */
function pointedRun(github, repository, prNumber, header) {
  const pull = github.api(`/pulls/${prNumber}`);
  const head = pull?.head?.sha;
  if (pull?.number !== prNumber || !SHA.test(head ?? "")) stop("UNTRUSTED", `GitHub did not answer with pull request #${prNumber}.`);
  header.push(`Asked for pull request #${prNumber}, current head ${head}`);
  if (pull.head.repo?.id !== repository.id) stop("SKIPPED", "The pull request comes from a fork, which the swarm does not verify.");
  const route = `/commits/${head}/check-runs?check_name=${PR_E2E_CHECK}&filter=all&per_page=100`;
  const [newest] = inventory(github.api(route), "check_runs")
    .filter((check) => check?.name === PR_E2E_CHECK && check.app?.slug === "github-actions")
    .flatMap((check) => {
      const [, pr, runId, attempt] = /^g5:(\d+):([1-9]\d{0,14}):([1-9]\d{0,14})$/.exec(check.external_id ?? "") ?? [];
      return Number(pr) === prNumber ? [{ runId: Number(runId), attempt: Number(attempt) }] : [];
    })
    .sort((a, b) => b.runId - a.runId || b.attempt - a.attempt);
  if (!newest) stop("NOTHING_PUBLISHED", `There is no ${PR_E2E_CHECK} check that names a run, so no run is linked to this head.`);
  // Before the swarm starts, the check names the admission run.
  if (github.api(`/actions/runs/${newest.runId}`)?.path === NAMES.admissionWorkflow) {
    stop("NOTHING_PUBLISHED", `The check still names the admission run ${newest.runId}: the swarm has not taken this head yet.`);
  }
  return { ...newest, head };
}

/** The verdict and its lines. `header` collects what is known so far, for an answer that stops early. */
function answerFor(github, { runId, attempt, prNumber }, header) {
  const repository = github.api("");
  const target = prNumber ? pointedRun(github, repository, prNumber, header) : { runId, attempt };
  const found = trustedRun(github, repository, target.runId, target.attempt);
  header.push(`Run ${target.runId}, attempt ${found.attempt}: https://github.com/${repository.full_name}/actions/runs/${target.runId}`);
  if (found.run.status !== "completed") stop("NOT_FINISHED", `The run is ${found.run.status}. It has no result to read yet.`);
  const job = screenJob(github, found);
  const artifact = screenArtifact(github, { ...found, job });
  const { json, sealed } = readArchive(github, artifact);
  const verdict = parseVerdict(json, { run: found.run, job });
  // Every passed cell leaves a screenshot, so a pass without sealed evidence does not hold together.
  if (verdict.verdict === "PASS" && !sealed) stop("UNTRUSTED", "verdict.json says PASS, but there is no sealed evidence.");
  const lines = [...describeVerdict(verdict), ...evidenceLines(found, artifact, sealed)];
  if (prNumber && (verdict.prNumber !== prNumber || verdict.prHead !== target.head)) {
    stop("OTHER_COMMIT", `The verdict is not about the pull request and head asked for. It says ${verdict.verdict} about the one below.`, ...lines);
  }
  return { outcome: verdict.verdict, lines };
}

/** One line of output from anything: no control or direction characters, and a bounded length. */
function printable(line) {
  const flat = line.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ");
  return flat.length > MAX_LINE ? `${flat.slice(0, MAX_LINE)}...` : flat;
}

/**
 * @param {{ runId?: number, attempt?: number, prNumber?: number,
 *   github: { api(route: string): any, download(route: string, file: string): void } }} input one of `runId`
 *   and `prNumber`
 * @returns {{ outcome: keyof typeof REPORT_EXIT, exitCode: number, lines: string[] }}
 */
export function reportRun({ github, ...asked }) {
  const header = [];
  let answer;
  try {
    answer = answerFor(github, asked, header);
  } catch (error) {
    if (error instanceof Answer) {
      answer = error;
    } else if (error instanceof GitHubError) {
      header.length = 0;
      const how = error.status ? `GitHub refused the request (HTTP ${error.status})` : "GitHub could not be reached";
      answer = { outcome: "GITHUB_UNAVAILABLE", lines: [`${how}: ${error.message}`] };
    } else {
      header.length = 0;
      // A local fault. Its message can quote what GitHub sent, so it is printed like the rest.
      answer = { outcome: "CANNOT_RUN", lines: [`The report could not be made: ${error instanceof Error ? error.message : "unknown error"}`] };
    }
  }
  return { outcome: answer.outcome, exitCode: REPORT_EXIT[answer.outcome], lines: [...header, ...answer.lines].map(printable) };
}
