import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { runCli } from "./cli.mjs";
import { createGitHub, GitHubError, NAMES, REPORT_EXIT, reportRun } from "./report.mjs";

const RUN = 500;
const REPO = 77;
const CONTROLLER = "c".repeat(40);
const TESTED = "a".repeat(40);
const NAME = `trusted-verify-screens-${RUN}-1`;
const PR = 12;
const PR_HEAD = "e".repeat(40);
const gate = (external_id: string, extra = {}) => ({ name: "authenticated-pr-e2e", app: { slug: "github-actions" }, external_id, ...extra });

/** A stored (uncompressed) zip, enough for unzip to list and read. */
function zip(entries: Record<string, string>) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const data = Buffer.from(text);
    const file = Buffer.from(name);
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0);
    fields.writeUInt32LE(crc32(data), 10);
    fields.writeUInt32LE(data.length, 14);
    fields.writeUInt32LE(data.length, 18);
    fields.writeUInt16LE(file.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04"), fields, file, data]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    centrals.push(Buffer.concat([Buffer.from("PK\x01\x02"), Buffer.from([20, 0]), fields, tail, file]));
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06");
  end.writeUInt16LE(centrals.length, 8);
  end.writeUInt16LE(centrals.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const cell = (role: string, extra = {}) => ({
  feature: "deals-list",
  route: "/[orgId]/deals",
  role,
  language: "en",
  viewport: "desktop",
  expect: "ready",
  status: "passed",
  attempts: 1,
  ...extra,
});
const passing = {
  verdict: "PASS",
  exitCode: 0,
  reasons: [],
  prNumber: PR,
  prHead: PR_HEAD,
  head: TESTED,
  mapDigest: "d".repeat(64),
  required: 2,
  testedSha: TESTED,
  controllerSha: CONTROLLER,
  executed: 2,
  cells: [cell("OWNER"), cell("SALES")],
  notExercised: ["41 pages are not mapped"],
};

const job = (name: string, conclusion = "success") => ({
  name,
  run_id: RUN,
  status: "completed",
  conclusion,
  started_at: "2026-12-23T10:00:00Z",
  completed_at: "2026-12-23T10:20:00Z",
});
const EARLIER = [
  "authenticated-pr-e2e-start",
  "trusted-plan",
  "exact-candidate-source-data",
  "exact-candidate-build",
  "verify-plan",
];
/** GitHub does not expand the matrix name of a job it skipped. */
const jobsWith = (screens: string | null, changed: Record<string, string> = {}) => [
  ...EARLIER.map((name) => job(name, changed[name])),
  ...(screens === null
    ? []
    : [job(screens === "skipped" ? "verify-screens-${{ matrix.worker_index }}" : "verify-screens-verify", screens)]),
];

type World = {
  run?: Record<string, unknown>;
  jobs?: unknown[];
  verdict?: unknown;
  entries?: Record<string, string>;
  artifact?: Record<string, unknown> | null;
  fail?: { route: RegExp; error: Error };
  headRepo?: number;
  checks?: unknown[];
};

function fakeGitHub(world: World = {}) {
  const { run, jobs = jobsWith("success"), verdict = passing, entries, artifact = {}, fail } = world;
  const { headRepo = REPO, checks = [gate(`g5:${PR}:${RUN}:1`)] } = world;
  const bytes = zip(entries ?? { "verdict.json": JSON.stringify(verdict), "evidence.tar.gpg": "sealed" });
  const listed =
    artifact === null
      ? []
      : [
          {
            id: 9,
            name: NAME,
            expired: false,
            size_in_bytes: bytes.length,
            digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
            created_at: "2026-12-23T10:19:00Z",
            expires_at: "2027-01-06T10:19:00Z",
            workflow_run: { id: RUN, repository_id: REPO, head_repository_id: REPO, head_branch: "main", head_sha: CONTROLLER },
            ...artifact,
          },
        ];
  const guard = (route: string) => {
    if (fail?.route.test(route)) throw fail.error;
  };
  const answer = (route: string): unknown => {
    if (route === "") return { id: REPO, full_name: "o/r" };
    if (route === "/actions/workflows/browser-attack-swarm.yml") return { id: 3 };
    if (route === `/pulls/${PR}`) return { number: PR, head: { sha: PR_HEAD, repo: { id: headRepo } } };
    if (route === `/commits/${PR_HEAD}/check-runs?check_name=authenticated-pr-e2e&filter=all&per_page=100`) {
      return { total_count: checks.length, check_runs: checks };
    }
    if (route === "/actions/runs/400") return { id: 400, path: ".github/workflows/authenticated-pr-e2e.yml" };
    if (route.includes("/jobs?")) return { total_count: jobs.length, jobs };
    if (route.includes("/artifacts?")) {
      const wanted = new URL(route, "https://x").searchParams.get("name");
      const artifacts = listed.filter((entry) => entry.name === wanted);
      return { total_count: artifacts.length, artifacts };
    }
    return {
      id: RUN,
      run_attempt: 1,
      workflow_id: 3,
      path: ".github/workflows/browser-attack-swarm.yml",
      event: "workflow_run",
      status: "completed",
      conclusion: "success",
      head_branch: "main",
      head_sha: CONTROLLER,
      repository: { id: REPO },
      head_repository: { id: REPO },
      ...run,
    };
  };
  return {
    api(route: string) {
      guard(route);
      return answer(route);
    },
    download(route: string, file: string) {
      guard(route);
      writeFileSync(file, bytes);
    },
  };
}

type Asked = { attempt?: number; prNumber?: number };
const BY_PR = { prNumber: PR };
const ask = (world: World = {}, extra: Asked = {}) => reportRun({ runId: RUN, github: fakeGitHub(world), ...extra });
const outcomeOf = (world: World = {}, extra: Asked = {}) => {
  const { outcome, exitCode } = ask(world, extra);
  return `${outcome} ${exitCode}`;
};
const textOf = (world: World = {}, extra: Asked = {}) => ask(world, extra).lines.join("\n");

describe("verify report: a published verdict", () => {
  test("keeps the judge's exit codes and gives each new outcome its own", () => {
    expect(REPORT_EXIT).toEqual({
      PASS: 0,
      NOT_APPLICABLE: 0,
      FAIL: 1,
      CANNOT_RUN: 2,
      NOT_PROVEN: 4,
      NOT_FINISHED: 5,
      SKIPPED: 6,
      NOTHING_PUBLISHED: 7,
      EXPIRED: 8,
      OTHER_COMMIT: 9,
      UNTRUSTED: 10,
      GITHUB_UNAVAILABLE: 11,
    });
  });

  test("a pass says what ran, what did not, the commits and where the evidence is", () => {
    expect(outcomeOf()).toBe("PASS 0");
    const text = textOf();
    expect(text).toContain("passed deals-list /[orgId]/deals OWNER en desktop ready");
    expect(text).toContain("41 pages are not mapped");
    expect(text).toContain(`Tested commit: ${TESTED}`);
    expect(text).toContain(`Pull request: #${PR} at head ${PR_HEAD}`);
    expect(text).toContain(`Encrypted evidence: evidence.tar.gpg in artifact ${NAME}`);
    expect(text).toContain("https://github.com/o/r/actions/runs/500/artifacts/9");
    expect(text).toContain("It does not show that their actions work");
  });

  test.each([
    ["FAIL", 1],
    ["CANNOT_RUN", 2],
    ["NOT_PROVEN", 4],
  ])("%s keeps exit code %i and its reasons, from a red job too", (name, code) => {
    const verdict = { ...passing, verdict: name, exitCode: code, reasons: ["deals-list: why"] };
    const world = { verdict, jobs: jobsWith("failure") };
    expect(outcomeOf(world)).toBe(`${name} ${code}`);
    expect(textOf(world)).toContain("deals-list: why");
  });

  test("a run that wrote no verdict is read as published", () => {
    const verdict = { verdict: "CANNOT_RUN", exitCode: 2, reasons: ["the run wrote no verdict"], prNumber: PR, prHead: PR_HEAD, testedSha: TESTED };
    const world = { verdict, jobs: jobsWith("failure") };
    expect(outcomeOf(world)).toBe("CANNOT_RUN 2");
    expect(textOf(world)).toContain("Cells: not stated");
  });

  test("text from the artifact cannot add a line, colour the terminal or run long", () => {
    const reason = `x\nOutcome: PASS (exit 0)\r\u001b[2J\u202e${"y".repeat(2000)}`;
    const lines = ask({ verdict: { ...passing, verdict: "FAIL", exitCode: 1, reasons: [reason] } }).lines;
    expect(lines.filter((line) => line.startsWith("Outcome:"))).toEqual([]);
    expect(lines.join("")).not.toMatch(/[\n\r\u001b\u202e]/);
    expect(Math.max(...lines.map((line) => line.length))).toBeLessThan(400);
  });
});

describe("verify report: no verdict is never a pass", () => {
  test("a run that is not finished", () => {
    expect(outcomeOf({ run: { status: "in_progress", conclusion: null } })).toBe("NOT_FINISHED 5");
  });

  test.each([
    ["a fork or a push", { "authenticated-pr-e2e-start": "skipped" }, "not for a pull request from this repository"],
    ["a failed Playwright run", { "trusted-plan": "skipped" }, "the Playwright run that started it did not succeed"],
    ["a superseded head", { "trusted-plan": "skipped" }, "or its head was superseded"],
    ["a failed earlier job", { "exact-candidate-build": "failure" }, "exact-candidate-build ended failure"],
    ["a failed plan", { "verify-plan": "failure" }, "verify-plan ended failure"],
    ["no selected screen", {}, "the plan selected no screen"],
  ])("a skipped job: %s", (_name, changed, reason) => {
    const world = { jobs: jobsWith("skipped", changed), artifact: null };
    expect(outcomeOf(world)).toBe("SKIPPED 6");
    expect(textOf(world)).toContain(reason);
  });

  test.each([
    ["a green job", { jobs: jobsWith("success"), artifact: null }, "verify-screens ended success"],
    ["a red job", { jobs: jobsWith("failure"), artifact: null }, "verify-screens ended failure"],
    ["a run without the job", { jobs: jobsWith(null) }, "has no verify-screens job"],
  ])("nothing published: %s", (_name, world, reason) => {
    expect(outcomeOf(world)).toBe("NOTHING_PUBLISHED 7");
    expect(textOf(world)).toContain(reason);
  });

  test("an expired artifact", () => {
    expect(outcomeOf({ artifact: { expired: true } })).toBe("EXPIRED 8");
    const gone = { fail: { route: /\/zip$/, error: new GitHubError("Gone", 410) } };
    expect(outcomeOf(gone)).toBe("EXPIRED 8");
  });

  test("a pass without sealed evidence", () => {
    expect(outcomeOf({ entries: { "verdict.json": JSON.stringify(passing) } })).toBe("UNTRUSTED 10");
  });

  test("a local fault is CANNOT_RUN, and its message is printed as data", () => {
    const fail = { route: /jobs/, error: new SyntaxError("bad\nOutcome: PASS (exit 0)") };
    expect(outcomeOf({ fail })).toBe("CANNOT_RUN 2");
    expect(textOf({ fail }).split("\n").filter((line) => line.startsWith("Outcome:"))).toEqual([]);
  });

  test.each([
    ["refused", new GitHubError("Not Found", 404), "GitHub refused the request (HTTP 404)"],
    ["unreachable", new GitHubError("dial tcp: lookup failed", null), "GitHub could not be reached"],
  ])("GitHub %s", (_name, error, reason) => {
    for (const route of [/^$/, /\/runs\/500$/, /jobs/, /artifacts\?/, /\/zip$/]) {
      const world = { fail: { route, error } };
      expect(outcomeOf(world)).toBe("GITHUB_UNAVAILABLE 11");
      expect(textOf(world)).toContain(reason);
    }
  });
});

describe("verify report: what it will not believe", () => {
  test.each([
    ["another workflow", { workflow_id: 4 }],
    ["another workflow file", { path: ".github/workflows/other.yml" }],
    ["another event", { event: "pull_request" }],
    ["a controller off main", { head_branch: "feature" }],
    ["another repository", { repository: { id: 1 } }],
    ["a fork's run", { head_repository: { id: 1 } }],
    ["another run attempt", { run_attempt: 2 }],
  ])("%s", (_name, run) => {
    expect(outcomeOf({ run }, { attempt: 1 })).toBe("UNTRUSTED 10");
  });

  const own = { id: RUN, repository_id: REPO, head_repository_id: REPO, head_branch: "main", head_sha: CONTROLLER };
  test.each([
    ["an artifact of another run", { workflow_run: { ...own, id: 1 } }],
    ["an artifact of another repository", { workflow_run: { ...own, repository_id: 1 } }],
    ["an artifact of another controller", { workflow_run: { ...own, head_sha: TESTED } }],
    ["an artifact made outside the job", { created_at: "2026-12-23T09:00:00Z" }],
    ["bytes that are not the listed ones", { digest: `sha256:${"0".repeat(64)}` }],
    ["an artifact over the size limit", { size_in_bytes: 1e9 }],
  ])("%s", (_name, artifact) => {
    expect(outcomeOf({ artifact })).toBe("UNTRUSTED 10");
  });

  test.each([
    ["a job that only starts with the name", job("verify-screens-unrelated")],
    ["a job of another run", { ...job("verify-screens-verify"), run_id: 1 }],
  ])("%s", (_name, listed) => {
    expect(outcomeOf({ jobs: [...jobsWith(null), listed] })).toBe("UNTRUSTED 10");
  });

  test("a controller commit that nothing names", () => {
    const world = {
      run: { head_sha: undefined },
      artifact: { workflow_run: { ...own, head_sha: undefined } },
      verdict: { ...passing, controllerSha: undefined },
    };
    expect(outcomeOf(world)).toBe("UNTRUSTED 10");
  });

  test("two screen jobs", () => {
    expect(outcomeOf({ jobs: [...jobsWith("success"), job("verify-screens-verify")] })).toBe("UNTRUSTED 10");
  });

  test.each<[string, Record<string, string>]>([
    ["no verdict.json", { "evidence.tar.gpg": "sealed" }],
    ["a verdict.json only under a folder", { "a/verdict.json": JSON.stringify(passing) }],
    ["text that is not JSON", { "verdict.json": "PASS" }],
    ["a verdict.json over the size limit", { "verdict.json": JSON.stringify(passing) + " ".repeat(3 * 1024 * 1024) }],
  ])("%s", (_name, entries) => {
    expect(outcomeOf({ entries })).toBe("UNTRUSTED 10");
  });

  test.each([
    ["an unknown verdict", { verdict: "GREEN" }],
    ["an exit code that is not the verdict's", { verdict: "FAIL", exitCode: 0 }],
    ["NOT_APPLICABLE, which this job cannot publish", { verdict: "NOT_APPLICABLE" }],
    ["reasons that are not text", { reasons: [1] }],
    ["a pass with no cell", { cells: [], required: 0, executed: 0 }],
    ["a pass with a cell missing", { required: 3 }],
    ["a pass with a failed cell", { cells: [cell("OWNER"), cell("SALES", { status: "failed" })] }],
    ["a pass on a retry", { cells: [cell("OWNER"), cell("SALES", { attempts: 2 })] }],
    ["a pass with a reason", { reasons: ["x"] }],
    ["a pass whose record is for another commit", { head: "b".repeat(40) }],
    ["a pass of another controller", { controllerSha: TESTED }],
    ["a pass that does not list what was left out", { notExercised: undefined }],
    ["no pull request number", { prNumber: undefined }],
    ["no pull request head", { prHead: undefined }],
    ["a pull request head that is no commit", { prHead: "main" }],
    ["no tested commit", { verdict: "CANNOT_RUN", exitCode: 2, testedSha: undefined }],
  ])("%s", (_name, change) => {
    expect(outcomeOf({ verdict: { ...passing, ...change } })).toBe("UNTRUSTED 10");
  });

  test.each(["failure", "cancelled"])("a pass from a job that ended %s", (conclusion) => {
    expect(outcomeOf({ jobs: jobsWith(conclusion) })).toBe("UNTRUSTED 10");
  });
});

describe("verify report: by pull request", () => {
  const answerOf = (world: World = {}) => outcomeOf(world, BY_PR);
  const linesOf = (world: World = {}) => textOf(world, BY_PR);

  test("finds the run the head's check names and reports its verdict", () => {
    expect(answerOf()).toBe("PASS 0");
    expect(linesOf()).toContain(`Asked for pull request #${PR}, current head ${PR_HEAD}`);
  });

  test("takes the newest run when the head has more than one record", () => {
    expect(answerOf({ checks: [gate(`g5:${PR}:400:1`), gate(`g5:${PR}:${RUN}:1`)] })).toBe("PASS 0");
  });

  test.each([
    ["another head", { prHead: "b".repeat(40) }],
    ["another pull request", { prNumber: PR + 1 }],
  ])("a verdict about %s is not the answer", (_name, change) => {
    const world = { verdict: { ...passing, ...change } };
    expect(answerOf(world)).toBe("OTHER_COMMIT 9");
    expect(linesOf(world)).toContain("not about the pull request and head asked for");
  });

  test.each([
    ["no check on the head", [], "no run is linked to this head"],
    ["only the admission run", [gate(`g5:${PR}:400:1`)], "the swarm has not taken this head yet"],
    ["a check of another app", [gate(`g5:${PR}:${RUN}:1`, { app: { slug: "other" } })], "no run is linked to this head"],
    ["a check of another pull request", [gate(`g5:${PR + 1}:${RUN}:1`)], "no run is linked to this head"],
    ["a check that names no run", [gate("forged")], "no run is linked to this head"],
  ])("%s", (_name, checks, reason) => {
    expect(answerOf({ checks })).toBe("NOTHING_PUBLISHED 7");
    expect(linesOf({ checks })).toContain(reason);
  });

  test("a pull request from a fork is skipped", () => {
    expect(answerOf({ headRepo: 1 })).toBe("SKIPPED 6");
  });

  test("a run that is not finished, and a GitHub that refuses", () => {
    expect(answerOf({ run: { status: "in_progress" } })).toBe("NOT_FINISHED 5");
    for (const route of [/pulls/, /check-runs/]) {
      expect(answerOf({ fail: { route, error: new GitHubError("Not Found", 404) } })).toBe("GITHUB_UNAVAILABLE 11");
    }
  });
});

describe("verify report: the names it shares with the workflow", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const workflow = readFileSync(path.join(root, ".github/workflows/browser-attack-swarm.yml"), "utf8").replaceAll("\r\n", "\n");
  const publisherFile = path.join(root, "scripts/verify/publish.mjs");

  type Step = { uses?: string; with?: { name?: string; path?: string } };
  type Job = { name?: string; strategy?: { matrix?: { worker_index?: string[] } }; steps?: Step[] };
  const jobs: Record<string, Job> = parse(workflow).jobs;
  const jobNames = Object.values(jobs).map((entry) => entry.name);

  test("the workflow files and the earlier jobs", () => {
    expect(existsSync(path.join(root, ".github/workflows", NAMES.workflow))).toBe(true);
    expect(existsSync(path.join(root, NAMES.admissionWorkflow))).toBe(true);
    expect(jobNames).toEqual(expect.arrayContaining([NAMES.startJob, NAMES.prepareJob, ...NAMES.buildJobs]));
  });

  test("the screen job, the artifact and its files", () => {
    const publisher = readFileSync(publisherFile, "utf8");
    const screens = jobs["verify-screens"];
    const upload = screens?.steps?.find((step) => step.uses?.startsWith("actions/upload-artifact@"))?.with;
    expect(jobNames).toContain(NAMES.screenPlanJob);
    expect(screens?.name).toBe(`${NAMES.screenJobPrefix}\${{ matrix.worker_index }}`);
    expect(screens?.strategy?.matrix?.worker_index).toEqual([NAMES.screenWorker]);
    expect(upload?.name).toBe(`${NAMES.artifactPrefix}-\${{ github.run_id }}-\${{ github.run_attempt }}`);
    for (const file of [NAMES.verdictFile, NAMES.evidenceFile]) {
      expect(upload?.path).toContain(`verify-public/${file}\n`);
      expect(publisher).toContain(`"${file}"`);
    }
  });
});

describe("verify report: the command", () => {
  const run = (argv: string[], github = fakeGitHub()) => {
    const out: string[] = [];
    const sink = { write: (text: string) => out.push(text) };
    const code = runCli(argv, { root: ".", stdout: sink, stderr: sink, github });
    return { code, text: out.join("") };
  };

  test("prints the outcome first and exits with its code", () => {
    const { code, text } = run(["report", "--run", "500"]);
    expect(code).toBe(0);
    expect(text.split("\n")[0]).toBe("Outcome: PASS (exit 0)");
    expect(run(["report", "--pr", String(PR)]).code).toBe(0);
    expect(run(["report", "--run", "500", "--attempt", "1"]).code).toBe(0);
  });

  test.each([
    [["report"]],
    [["report", "--run", "0"]],
    [["report", "--run", "5/jobs"]],
    [["report", "--run", "500", "--run", "501"]],
    [["report", "--run", "500", "--attempt", "x"]],
    [["report", "--run", "500", "--commit", "a".repeat(40)]],
    [["report", "--run", "500", "--pr", "1"]],
    [["report", "--pr", "1", "--attempt", "1"]],
    [["report", "--attempt", "1"]],
    [["report", "--pr", "x"]],
  ])("bad arguments exit 3: %j", (argv) => {
    expect(run(argv).code).toBe(3);
  });

  test("anything unexpected is CANNOT_RUN, never a pass", () => {
    const broken = fakeGitHub({ fail: { route: /jobs/, error: new TypeError("boom") } });
    expect(run(["report", "--run", "500"], broken).code).toBe(2);
  });
});

describe("verify report: the GitHub transport", () => {
  type Options = { cwd: string; env: Record<string, string | undefined> };
  const gh = (exec: (file: string, args: string[], options: Options) => unknown) =>
    createGitHub({ root: "/checkout", env: { GH_REPO: "other/repo", PATH: "p" }, exec, exists: () => true });

  test("only reads, from the checkout's own repository", () => {
    const calls: { file: string; args: string[]; options: Options }[] = [];
    gh((file, args, options) => {
      calls.push({ file, args, options });
      return Buffer.from("{}");
    }).api("/actions/runs/5");
    expect(calls[0].file).toMatch(/gh(\.exe)?$/);
    expect(calls[0].args).toEqual(["api", "--hostname", "github.com", "--method", "GET", "repos/{owner}/{repo}/actions/runs/5"]);
    expect(calls[0].options.cwd).toBe("/checkout");
    expect(calls[0].options.env.GH_REPO).toBeUndefined();
  });

  test.each([
    ["gh: Not Found (HTTP 404)", 404],
    ["error connecting to api.github.com", null],
  ])("an error '%s' keeps its HTTP status", (stderr, status) => {
    const github = gh(() => {
      throw Object.assign(new Error("Command failed"), { stderr: Buffer.from(stderr) });
    });
    expect(() => github.api("")).toThrow(expect.objectContaining({ name: "GitHubError", status }));
  });
});
