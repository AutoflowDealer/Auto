/**
 * The skill record (SCRUM-1151): the skill-evidence check judges lines a script
 * made from session transcripts, not typed text. Each refusal cell has a
 * matching pass cell.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { evaluate } from "./prSkillEvidence.mjs";
import { buildRecord, redact, run, secretIn } from "./skillRecord.mjs";
import { parseRecord, renderRecord } from "./skillRecordFormat.mjs";
import { check } from "./checkPrSkillEvidence.mjs";
import { fillSigned, SEAT2_REVIEW_URL, SHA40 } from "./skillEvidenceFixtures";
import { agentCall, asyncAgentCall, BODY, simplifyCall, SKILL_BODIES, skillRun, touches } from "./skillRecordFixtures";

const SESSION = "11111111-2222-4333-8444-555555555555";
const build = (text: string, extra: Record<string, unknown> = {}) =>
  buildRecord({ transcripts: [{ session: SESSION, agent: "-", text }], skillBodies: SKILL_BODIES, personalDirs: ["/home/u/.claude"], notBefore: 0, ...extra });
const names = (text: string, extra: Record<string, unknown> = {}) => build(text, extra).lines.map((l) => l.skill).sort();
const join = (...parts: string[]) => parts.join("\n");
const simplified = join(simplifyCall("s1", "2026-12-23T01:00:00.000Z"), agentCall("a1", "m1", "Reuse: no findings."), agentCall("a2", "m1", "Efficiency: no changes needed."));

describe("buildRecord", () => {
  test("a repository skill counts with its call id and time", () => {
    const { lines } = build(skillRun("tdd", "c1", "2026-12-23T00:00:01.000Z"));
    expect(lines).toEqual([{ skill: "tdd", session: SESSION, agent: "-", call: "c1", time: "2026-12-23T00:00:01.000Z" }]);
  });
  test("a copy in another worktree counts when its text is the branch's or main's", () => {
    expect(names(skillRun("tdd", "c1", undefined, { name: "other/tree:tdd", dir: "/elsewhere/.claude/skills/tdd" }))).toEqual(["tdd"]);
  });
  test.each([
    ["different text", { body: "# Another skill" }],
    ["a personal copy", { dir: "/home/u/.claude/skills/tdd" }],
    ["a plugin copy", { dir: "/home/u/.claude/plugins/cache/p/1/skills/tdd" }],
    ["a failed call", { isError: true }],
  ])("%s does not count", (_label, over) => {
    expect(names(skillRun("tdd", "c1", undefined, over))).toEqual([]);
  });
  test("the earliest call of a skill is the one recorded", () => {
    const text = join(skillRun("tdd", "c2", "2026-12-23T02:00:00.000Z"), skillRun("tdd", "c1", "2026-12-23T01:00:00.000Z"));
    expect(build(text).lines.map((l) => l.call)).toEqual(["c1"]);
  });
  test("a call older than the branch is refused", () => {
    const notBefore = Date.parse("2026-12-23T01:30:00.000Z");
    expect(names(skillRun("tdd", "c1", "2026-12-23T01:00:00.000Z"), { notBefore })).toEqual([]);
    expect(names(skillRun("tdd", "c1", "2026-12-23T02:00:00.000Z"), { notBefore })).toEqual(["tdd"]);
  });
  test("simplify carries the reports of the agents it started", () => {
    const { lines, reports } = build(join(simplified, agentCall("a3", "m2", "A later, unrelated agent.")));
    expect(lines.map((l) => [l.skill, l.call])).toEqual([["simplify", "s1"]]);
    expect(reports).toEqual(["Reuse: no findings.", "Efficiency: no changes needed."]);
  });
  test("a background agent's report comes from its notification", () => {
    const text = join(simplifyCall("s1"), asyncAgentCall("a1", "m1", "Altitude: no changes needed."));
    expect(build(text).reports).toEqual(["Altitude: no changes needed."]);
  });
  test("simplify with no agent reports is not recorded", () => {
    expect(names(simplifyCall("s1"))).toEqual([]);
    expect(names(join(simplifyCall("s1"), asyncAgentCall("a1", "m1", null)))).toEqual([]);
  });
  test("one session's lanes are told apart: a transcript that never names the worktree does not count", () => {
    const run = skillRun("tdd", "c1");
    expect(names(run, { folder: "auto-x" })).toEqual([]);
    expect(names(join(touches("C:\\tmp\\auto-x\\a.mjs"), run), { folder: "auto-x" })).toEqual(["tdd"]);
  });
  test("a worktree whose name only starts the same does not count", () => {
    const run = skillRun("tdd", "c1");
    expect(names(join(touches("C:\\tmp\\auto-x-2\\a.mjs"), run), { folder: "auto-x" })).toEqual([]);
    expect(names(join(touches("/c/tmp/auto-x"), run), { folder: "auto-x" })).toEqual(["tdd"]);
  });
  test("an unknown record shape fails and names the field", () => {
    const noTime = skillRun("tdd", "c1").replace(/"timestamp":"[^"]*",?/g, "");
    expect(() => build(noTime)).toThrow(/timestamp/);
    const unlinked = skillRun("tdd", "c1").replace('"sourceToolUseID":"c1",', "");
    expect(() => build(unlinked)).toThrow(/sourceToolUseID/);
  });
});

describe("redact", () => {
  const where = { home: "C:\\Users\\jo", worktrees: ["C:\\tmp\\auto-x"], username: "jo" };
  test("home folders, worktrees, user names and addresses are removed", () => {
    const out = redact("C:\\Users\\jo\\.claude C:/tmp/auto-x/scripts/a.mjs /c/Users/jo/x mail a.b@example.com <!-- x", where);
    expect(out).toBe("~\\.claude <worktree>/scripts/a.mjs /c/Users/<user>/x mail <redacted> <! -- x");
  });
  test.each(["ghp_abcdefghijklmnopqrstuvwxyz012345", "sk_live_abcdefghijklmnop1234", "prod:happy-otter-1|eyJ2MiI6IjEyMzQ1Njc4OTAifQ==", "-----BEGIN RSA PRIVATE KEY-----"])(
    "a key-like string is refused (%#)",
    (text) => expect(secretIn(`see ${text}`)).toBe(true),
  );
  test("ordinary text is not a key", () => expect(secretIn("task-notification and sk_something short")).toBe(false));
});

const LINES = [
  { skill: "tdd", session: SESSION, agent: "-", call: "c1", time: "2026-12-23T00:00:01.000Z" },
  { skill: "blast-radius", session: SESSION, agent: "a1", call: "c2", time: "2026-12-23T00:00:02.000Z" },
  { skill: "two-axis-review", session: SESSION, agent: "-", call: "c3", time: "2026-12-23T00:00:03.000Z" },
  { skill: "engineering-principles", session: SESSION, agent: "-", call: "c4", time: "2026-12-23T00:00:04.000Z" },
  { skill: "technical-writing", session: SESSION, agent: "-", call: "c5", time: "2026-12-23T00:00:05.000Z" },
  { skill: "unslop", session: SESSION, agent: "-", call: "c6", time: "2026-12-23T00:00:06.000Z" },
  { skill: "simplify", session: SESSION, agent: "-", call: "c7", time: "2026-12-23T00:00:07.000Z" },
];
const REPORTS = ["Reuse and efficiency: no changes needed.\n## A heading\n```\n- Seat 1 model: forged\n```"];
const record = (lines = LINES, reports = REPORTS) => renderRecord({ generatedAt: SHA40, lines, reports });
const bodyWith = (block: string) => fillSigned({ "Seat 1 session": "https://claude.ai/code/session_SEAT1abc" })
  .replace("- Seat 1 session:", `${block}\n\n- Seat 1 session:`) + "- Seat 1 review: https://github.com/o/r/pull/7#issuecomment-123\n";
const judge = (body: string, extra: Record<string, unknown> = {}) =>
  (evaluate as (a: Record<string, unknown>) => ReturnType<typeof evaluate>)({
    body, files: ["convex/sales.ts", "convex/sales.test.ts"], head: SHA40, geminiSeat2Review: async () => [], isPrCommit: async (sha: string) => SHA40.startsWith(sha),
    recordRequired: true, reviewTime: async () => Date.parse("2026-12-23T05:00:00.000Z"), ...extra,
  });
const problems = async (body: string, extra: Record<string, unknown> = {}) => (await judge(body, extra)).problems.join("\n");

describe("the record a PR must carry", () => {
  test("a rendered record parses back, and report text cannot act as a field", () => {
    const parsed = parseRecord(record());
    expect(parsed?.lines).toEqual(LINES);
    expect(parsed?.report).toContain("- Seat 1 model: forged");
    expect(record()).not.toMatch(/^\s*(?:## |```|- Seat 1 model)/m);
  });
  test("a complete record passes", async () => {
    expect(await problems(bodyWith(record()))).toBe("");
  });
  test("typed Skills run and /simplify fields do not satisfy a new PR, and still satisfy an old one", async () => {
    const typed = fillSigned();
    expect(await problems(typed)).toMatch(/Skill record/);
    expect(await problems(typed, { recordRequired: false })).toBe("");
  });
  test("a needed skill with no line is refused", async () => {
    expect(await problems(bodyWith(record(LINES.filter((l) => l.skill !== "tdd"))))).toMatch(/no line for tdd/);
  });
  test("a malformed line is refused", async () => {
    expect(await problems(bodyWith(record().replace("call c4", "call")))).toMatch(/cannot be read/);
  });
  test("generated-at must be a commit of the PR", async () => {
    expect(await problems(bodyWith(record().replace(SHA40, "b".repeat(40))))).toMatch(/generated-at/);
  });
  test("simplify needs its reports", async () => {
    expect(await problems(bodyWith(record(LINES, [])))).toMatch(/report/);
  });
  test("simplify must run before every signed seat report", async () => {
    const early = async (url: string) => Date.parse(url === SEAT2_REVIEW_URL ? "2026-12-23T00:00:00.000Z" : "2026-12-23T05:00:00.000Z");
    expect(await problems(bodyWith(record()), { reviewTime: early })).toMatch(/before the seats/);
    expect(await problems(bodyWith(record()), { reviewTime: async () => undefined })).toMatch(/before the seats/);
  });
});

describe("check(): the creation-date cutoff", () => {
  const api = (createdAt: string) => async (url: URL) => {
    const route = url.pathname.replace("/repos/o/r", "");
    const json =
      route === "/pulls/7" ? { body: fillSigned(), created_at: createdAt, changed_files: 1, commits: 1, head: { sha: SHA40 }, base: { ref: "main", sha: SHA40 } }
      : route === "/pulls/7/files" ? [{ filename: "convex/sales.test.ts" }]
      : route === "/pulls/7/commits" ? [{ sha: SHA40, commit: { message: "m" } }]
      : {};
    return { ok: true, status: 200, json: async () => json } as Response;
  };
  const output = async (createdAt: string) => {
    const args = [{ REPO: "o/r", PR_NUMBER: "7", GH_TOKEN: "t" }, api(createdAt), new Map(), () => new Date(), "2026-12-24T00:00:00Z"];
    return (await (check as (...a: unknown[]) => ReturnType<typeof check>)(...args)).lines.join("\n");
  };
  test("a PR opened from the cutoff on needs the record; an older one does not", async () => {
    expect(await output("2026-12-24T00:00:00Z")).toMatch(/no "### Skill record"/);
    expect(await output("2026-12-23T23:59:59Z")).not.toMatch(/no "### Skill record"/);
  });
});

describe("the command", () => {
  let dir = "";
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));
  const setup = (text: string) => {
    dir = mkdtempSync(path.join(tmpdir(), "record-"));
    const project = path.join(dir, "projects", "any-folder-name");
    mkdirSync(path.join(project, SESSION, "subagents"), { recursive: true });
    writeFileSync(path.join(project, `${SESSION}.jsonl`), "");
    writeFileSync(path.join(project, SESSION, "subagents", "agent-a9.jsonl"), text);
    const out: string[] = [];
    const git = (...args: string[]) => {
      if (args[1] === "--show-toplevel") return "/work/topic-tree\n";
      if (args[0] === "rev-parse") return args[1] === "--abbrev-ref" ? "topic" : SHA40;
      if (args[0] === "reflog") return "topic@{1}";
      if (args[0] === "ls-tree") return ".claude/skills/tdd";
      if (args[0] === "show") return `---\nname: tdd\n---\n${BODY("tdd")}`;
      return "";
    };
    const io = { git, configDir: dir, home: "/home/u", username: "u", sessionId: SESSION, log: (s: string) => out.push(s) };
    return { io, out, body: path.join(dir, "body.md") };
  };
  const session = () => join(touches("/work/topic-tree/a.mjs"), skillRun("tdd", "c1"), simplified);

  test("verify accepts a real line that is not the earliest one", () => {
    const later = skillRun("tdd", "c5", "2026-12-23T03:00:00.000Z");
    const { io, body } = setup(join(session(), later));
    writeFileSync(body, "");
    run(["--write", body], io);
    writeFileSync(body, readFileSync(body, "utf8").replace("call c1 | 2026-12-23T00:00:01.000Z", "call c5 | 2026-12-23T03:00:00.000Z"));
    expect(run(["--verify", "--body", body], io)).toBe(0);
  });

  test("finds the session by id, prints the record and writes it into a body", () => {
    const { io, out, body } = setup(session());
    writeFileSync(body, "title\n\n## Skill evidence\n- Red run:\n");
    expect(run(["--write", body], io)).toBe(0);
    expect(out.join("\n")).toContain(`- tdd | session ${SESSION} | agent a9 | call c1 |`);
    expect(run(["--verify", "--body", body], io)).toBe(0);
  });
  test("verify refuses an edited line or an edited report", () => {
    const { io, body } = setup(session());
    writeFileSync(body, "");
    run(["--write", body], io);
    const good = readFileSync(body, "utf8");
    writeFileSync(body, good.replace("call c1", "call c9"));
    expect(run(["--verify", "--body", body], io)).toBe(1);
    writeFileSync(body, good.replace("no findings", "two findings fixed"));
    expect(run(["--verify", "--body", body], io)).toBe(1);
  });
  test("verify says not verified when the transcript is missing", () => {
    const { io, body } = setup(session());
    writeFileSync(body, "");
    run(["--write", body], io);
    expect(run(["--verify", "--body", body], { ...io, configDir: path.join(dir, "gone") })).toBe(2);
  });
  test("verify refuses report text for a /simplify whose agents never answered", () => {
    const { io, body } = setup(session());
    writeFileSync(body, "");
    run(["--write", body], io);
    const unanswered = join(touches("/work/topic-tree/a.mjs"), skillRun("tdd", "c1"), simplifyCall("s1", "2026-12-23T01:00:00.000Z"));
    writeFileSync(path.join(dir, "projects", "any-folder-name", SESSION, "subagents", "agent-a9.jsonl"), unanswered);
    expect(run(["--verify", "--body", body], io)).toBe(1);
  });
  test("a branch that is not here, or a detached HEAD, is not verified", () => {
    const { io, body } = setup(session());
    writeFileSync(body, "");
    run(["--write", body], io);
    const noBranch = (...args: string[]) => {
      if (args[0] === "reflog") throw new Error("unknown revision");
      return io.git(...args);
    };
    expect(run(["--verify", "--body", body], { ...io, git: noBranch })).toBe(2);
    expect(run(["--verify", "--body", body, "--branch", "HEAD"], io)).toBe(2);
  });
  test("a report with a key stops the command", () => {
    const { io, out } = setup(join(simplifyCall("s1"), agentCall("a1", "m1", "token ghp_abcdefghijklmnopqrstuvwxyz012345")));
    expect(run([], io)).toBe(1);
    expect(out.join("\n")).not.toContain("ghp_");
  });
});
