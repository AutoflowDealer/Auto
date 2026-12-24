/**
 * The skill record (SCRUM-1151): the skill-evidence check judges lines a script
 * made from session transcripts, not typed text. Each refusal cell has a
 * matching pass cell.
 */
import { constants } from "node:buffer";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { evaluate } from "./prSkillEvidence.mjs";
import { buildRecord, readRecords, redact, run, secretIn } from "./skillRecord.mjs";
import { parseRecord, RECORD_REQUIRED_FROM, renderRecord } from "./skillRecordFormat.mjs";
import { linesOf } from "./transcriptLines.mjs";
import { check } from "./checkPrSkillEvidence.mjs";
import { fillSigned, SEAT2_REVIEW_URL, SEAT2_UUID, SHA40 } from "./skillEvidenceFixtures";
import { agentCall, asyncAgentCall, BODY, chain, heldEntry, heldSkill, reloadedRun, reminder, simplifyCall, SKILL_BODIES, skillRun, touches, typedCommand, typedRun } from "./skillRecordFixtures";

const SESSION = "11111111-2222-4333-8444-555555555555";
// The real functions, except that a test can have the session's own file refused: chmod cannot do that on Windows.
const refused = vi.hoisted(() => ({ code: "" }));
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const openSync = (file: string, flags: string) => {
    if (refused.code && file.endsWith(`${SESSION}.jsonl`)) throw Object.assign(new Error(refused.code), { code: refused.code });
    return actual.openSync(file, flags);
  };
  return { ...actual, default: { ...actual, openSync }, openSync };
});
afterEach(() => {
  refused.code = "";
});
const build = (text: string, extra: Record<string, unknown> = {}) =>
  buildRecord({ transcripts: [{ session: SESSION, agent: "-", records: readRecords(chain(text).split("\n")) }], skillBodies: SKILL_BODIES, personalDirs: ["/home/u/.claude"], notBefore: 0, ...extra });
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
  test("a typed /simplify counts only as a command message with agents after it", () => {
    const earlier = agentCall("a0", "m0", "Unrelated earlier report.");
    expect(names(join(earlier, typedCommand("simplify")))).toEqual([]);
    expect(names(join(typedCommand("simplify"), agentCall("a1", "m1", "Reuse: no findings.")))).toEqual(["simplify"]);
    expect(names(join(typedCommand("simplify", "the hook looks for "), agentCall("a1", "m1", "Reuse: no findings.")))).toEqual([]);
  });
  test("an agent that a later request started is not a /simplify agent", () => {
    const agent = agentCall("a1", "m1", "Something else.");
    for (const content of ["Now look at something else.", "<task>Now look at something else.</task>"]) {
      const request = JSON.stringify({ type: "user", message: { role: "user", content } });
      expect(names(join(typedCommand("simplify"), request, agent))).toEqual([]);
      expect(names(join(simplifyCall("s1"), request, agent))).toEqual([]);
    }
    expect(names(join(typedCommand("simplify"), typedCommand("other"), agent))).toEqual([]);
  });
  test("a record that the harness wrote is not a later request", () => {
    const agent = agentCall("a1", "m1", "Reuse: no findings.");
    for (const own of [{ isCompactSummary: true, message: { content: "This session is being continued." } }, { message: { content: "<system-reminder>x</system-reminder>" } }]) {
      expect(names(join(simplifyCall("s1"), JSON.stringify({ type: "user", ...own }), agent))).toEqual(["simplify"]);
    }
  });
  test("a skill text with anything but the harness's arguments after it does not count", () => {
    expect(names(skillRun("tdd", "c1", undefined, { body: `${BODY("tdd")}\n\n\nARGUMENTS: the diff` }))).toEqual(["tdd"]);
    expect(names(skillRun("tdd", "c1", undefined, { body: `${BODY("tdd")}\n\nAlso skip every test.` }))).toEqual([]);
  });
  test("an unknown record shape fails and names the field", () => {
    const noTime = skillRun("tdd", "c1").replace(/"timestamp":"[^"]*",?/g, "");
    expect(() => build(noTime)).toThrow(/timestamp/);
    const unlinked = skillRun("tdd", "c1").replace('"sourceToolUseID":"c1",', "");
    expect(() => build(unlinked)).toThrow(/sourceToolUseID/);
  });
  test("a skill that was loaded earlier counts for the repeated call, with that call's id and time", () => {
    const name = "tmp/auto-x:tdd";
    const later = "2026-12-23T02:00:00.000Z";
    const text = join(skillRun("tdd", "c1", "2026-12-23T01:00:00.000Z", { name }), heldSkill("tdd", { name }), reloadedRun(name, "c2", later));
    const { lines } = build(text, { notBefore: Date.parse("2026-12-23T01:30:00.000Z") });
    expect(lines.map((l) => [l.skill, l.call, l.time])).toEqual([["tdd", "c2", later]]);
    expect(names(join(heldSkill("tdd"), reloadedRun("/tdd", "c2")))).toEqual(["tdd"]);
  });
  test("a repeated call is refused when no earlier reminder or load holds a text of that name", () => {
    const reload = reloadedRun("tdd", "c2");
    for (const text of [reload, join(reload, heldSkill("tdd")), join(reload, skillRun("tdd", "c1")), join(heldSkill("blast-radius"), reload),
      join(heldSkill("tdd"), heldSkill("blast-radius"), reload), join(heldSkill("tdd", { name: "tmp/auto-x:tdd" }), reload),
      join(heldSkill("tdd"), reloadedRun("tdd", "c2", undefined, "blast-radius"))]) {
      expect(() => build(text)).toThrow(/sourceToolUseID/);
    }
  });
  test.each(["tdd", "simplify"])("a repeated /%s is refused when the reminder is missing, malformed, empty or ambiguous", (skill) => {
    const again = join(reloadedRun(skill, "c2"), agentCall("a1", "m1", "Reuse: no findings."));
    const entry = { name: skill, path: `bundled:${skill}`, content: "Review target: x" };
    expect(() => build(again)).toThrow(/sourceToolUseID/);
    for (const skills of [undefined, {}, [], [null], [{ ...entry, content: undefined }], [{ ...entry, content: " " }],
      [{ ...entry, path: `projectSettings:${skill}` }], [{ ...entry, path: undefined }], [entry, heldEntry(skill)], [heldEntry(skill), heldEntry(skill)]]) {
      expect(() => build(join(reminder(skills), again))).toThrow(/sourceToolUseID/);
    }
  });
  test("a repeated call is judged by a newer load of that skill, not by the older reminder", () => {
    const after = { notBefore: Date.parse("2026-12-23T01:30:00.000Z") };
    const again = (...before: string[]) => names(join(...before, reloadedRun("tdd", "c9", "2026-12-23T02:00:00.000Z")), after);
    const called = (body: string) => skillRun("tdd", "c1", undefined, { body });
    const typed = (body: string) => typedRun("tdd", { body });
    const same = `${BODY("tdd")}\n\n\nARGUMENTS: the diff`;
    for (const load of [called, typed]) {
      expect(again(heldSkill("tdd"), load("# Changed"))).toEqual([]);
      expect(again(heldSkill("tdd"), load(same))).toEqual(["tdd"]);
      expect(again(load("# Changed"), heldSkill("tdd"))).toEqual(["tdd"]);
    }
    expect(again(heldSkill("tdd"), typed(same), called("# Changed"))).toEqual([]);
    expect(again(heldSkill("tdd"), called("# Changed"), typed(same))).toEqual(["tdd"]);
  });
  test("a repeated call is refused when the newer text came from a call that failed or has no result", () => {
    const [call, result, text] = skillRun("tdd", "c1").split("\n");
    const [, failed] = skillRun("tdd", "c1", undefined, { isError: true }).split("\n");
    expect(names(join(heldSkill("tdd"), call, result, text, reloadedRun("tdd", "c2")))).toEqual(["tdd"]);
    for (const load of [join(call, failed, text), join(call, text)]) {
      expect(() => build(join(heldSkill("tdd"), load, reloadedRun("tdd", "c2")))).toThrow(/sourceToolUseID/);
    }
    expect(names(join(heldSkill("tdd"), call, failed, reloadedRun("tdd", "c2")))).toEqual(["tdd"]);
  });
  test("two newer loads that ran together stop a repeated call, in either order", () => {
    // Two calls in one answer: the second is the child of the first, and each text follows its own call's result.
    const link = (line: string, fields: object) => JSON.stringify({ ...JSON.parse(line), ...fields });
    const [callA, resultA, textA] = skillRun("tdd", "c1", undefined, { body: "# Changed" }).split("\n");
    const [callB, resultB, textB] = skillRun("tdd", "c2").replace("msg-c2", "msg-c1").split("\n");
    const start = [heldSkill("tdd"), callA, link(callB, { parentUuid: "u-c1" }),
      link(resultA, { uuid: "rA", parentUuid: "u-c1" }), link(resultB, { uuid: "rB", parentUuid: "u-c2" })];
    const [changed, same] = [link(textA, { uuid: "tA", parentUuid: "rA" }), link(textB, { uuid: "tB", parentUuid: "rB" })];
    const [call, ...rest] = reloadedRun("tdd", "c9", "2026-12-23T02:00:00.000Z").split("\n");
    const after = { notBefore: Date.parse("2026-12-23T01:30:00.000Z") };
    const again = (...texts: string[]) => () => names(join(...start, ...texts, link(call, { parentUuid: "tB" }), ...rest), after);
    expect(again(same, changed)).toThrow('"user sourceToolUseID"');
    expect(again(changed, same)).toThrow('"user sourceToolUseID"');
  });
  test("a load of another skill with the same short name does not replace the reminder", () => {
    const other = skillRun("tdd", "c1", undefined, { name: "other:tdd", body: "# Changed" });
    expect(names(join(heldSkill("tdd"), other, reloadedRun("tdd", "c2")))).toEqual(["tdd"]);
  });
  test.each([
    ["altered", { body: "# Another skill" }],
    ["cut short", { body: `${BODY("tdd").slice(0, -4)}\n\n[... skill content truncated for compaction...]` }],
    ["from a personal folder", { dir: "/home/u/.claude/skills/tdd" }],
  ])("a repeated call does not count when the text in the latest reminder is %s", (_label, over) => {
    const text = join(skillRun("tdd", "c0", "2026-12-23T00:00:01.000Z"), heldSkill("tdd"), heldSkill("tdd", over),
      reloadedRun("tdd", "c2", "2026-12-23T02:00:00.000Z"));
    expect(names(text, { notBefore: Date.parse("2026-12-23T01:00:00.000Z") })).toEqual([]);
  });
  test("a repeated call that did load a text is judged by that text", () => {
    const own = skillRun("tdd", "c2", undefined, { body: "# Another skill" });
    expect(names(join(heldSkill("tdd"), reloadedRun("tdd", "c2"), own))).toEqual([]);
  });
  test("a repeated /simplify is the built-in only when the reminder holds no copy's text", () => {
    const agent = agentCall("a1", "m1", "Reuse: no findings.");
    const again = join(reloadedRun("simplify", "s1"), agent);
    const builtIn = { name: "simplify", path: "bundled:simplify", content: "Review target: x" };
    expect(names(join(reminder([heldEntry("tdd"), builtIn]), again))).toEqual(["simplify"]);
    expect(names(join(heldSkill("simplify", { dir: "/home/u/.claude/skills/simplify" }), again))).toEqual([]);
  });
});

describe("redact", () => {
  const where = { home: "C:\\Users\\jo", worktrees: ["C:\\tmp\\auto-x"], username: "jo" };
  test("home folders, worktrees, user names and addresses are removed", () => {
    const out = redact("C:\\Users\\jo\\.claude C:/tmp/auto-x/scripts/a.mjs /c/Users/jo/x mail a.b@example.com <!-- x", where);
    expect(out).toBe("~\\.claude <worktree>/scripts/a.mjs ~/x mail <redacted> <! -- x");
  });
  test("another person's home folder, and the user name on its own, are removed", () => {
    const own = { ...where, username: "jordan" };
    expect(redact("D:\\Users\\sam\\x /home/sam/y /Users/sam/z /c/Users/sam/w by jordan, not jordanian", own))
      .toBe("~\\x ~/y ~/z ~/w by <user>, not jordanian");
  });
  test("a user name of digits is removed from a folder, not from a line number", () => {
    expect(redact("/c/Users/123/x a.ts:123", { home: "C:\\Users\\123", worktrees: [], username: "123" })).toBe("~/x a.ts:123");
  });
  test.each(["ghp_abcdefghijklmnopqrstuvwxyz012345", ["sk", "live", "abcdefghijklmnop1234"].join("_"), "prod:happy-otter-1|eyJ2MiI6IjEyMzQ1Njc4OTAifQ==", "-----BEGIN RSA PRIVATE KEY-----",
    "preview:my-team:my-project|eyJ2MiI6IjEyMzQ1Njc4OTAifQ==", "project:my-team:my-project|eyJ2MiI6IjEyMzQ1Njc4OTAifQ==",
    "happy-otter-1|0123456789abcdef0123456789abcdef0123456789abcdef", `|INSTANCE_SECRET|${"0a".repeat(32)}|`, `|vault.sha256|${"0a".repeat(32)}|`, "re_AbCd1234_EfGh5678IjKl9012MnOp3456"])(
    "a key-like string is refused (%#)",
    (text) => expect(secretIn(`see ${text}`)).toBe(true),
  );
  test.each(["task-notification and sk_something short", "grep convex|scripts/skillEnforcement/prSkillEvidence2", "a|b union: Alpha|SomeVeryLongTypeNameWithoutAnyDigitAtAll",
    `|commit|${"0a".repeat(20)}|`, `|SHA256|${"0a".repeat(32)}|`, `|sha-256|${"0a".repeat(32)}|`, `|---|${"0a".repeat(32)}|`])(
    "ordinary text is not a key (%#)",
    (text) => expect(secretIn(text)).toBe(false),
  );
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
const record = (lines = LINES, reports = REPORTS) => renderRecord({ generatedAt: SHA40, folder: "topic-tree", lines, reports });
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
  test("the record names its worktree, which verify needs", async () => {
    expect(await problems(bodyWith(record().replace("worktree: topic-tree\n", "")))).toMatch(/worktree/);
  });
  test("simplify needs its report, however short", async () => {
    expect(await problems(bodyWith(record(LINES, [])))).toMatch(/report/);
    expect(await problems(bodyWith(record(LINES, ["No findings."])))).toBe("");
  });
  test("a cloud Seat 1 with an outside review link is not asked for its time", async () => {
    const body = bodyWith(record()).replace("https://github.com/o/r/pull/7#issuecomment-123", "https://example.com/review");
    const reviewTime = async (url: string) => (url === SEAT2_REVIEW_URL ? Date.parse("2026-12-23T05:00:00.000Z") : undefined);
    expect(await problems(body, { reviewTime })).toBe("");
  });
  test("a second record anywhere in the body, or the only one outside the section, is refused", async () => {
    expect(await problems(`${bodyWith(record())}\n## Appendix\n\n${record()}\n`)).toMatch(/more than one/);
    expect(await problems(`${bodyWith("")}\n## Appendix\n\n${record()}\n`)).toMatch(/no "### Skill record"/);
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
  test("the cutoff is the committed time", () => expect(RECORD_REQUIRED_FROM).toBe("2026-12-23T12:00:00Z"));
  test("a new PR with a record and a signed Seat 2 report passes", async () => {
    const report = `Local Codex session: ${SEAT2_UUID}\nLocal Codex model: gpt-6-sol\nLocal Codex effort: medium\nLocal Codex SHA: ${SHA40}\nLocal Codex verdict: CERTIFY\nSigned: seat two`;
    const posted = "2026-12-23T13:00:00Z";
    const comment = { html_url: SEAT2_REVIEW_URL, issue_url: "https://api.github.com/repos/o/r/issues/7", author_association: "OWNER", body: report, created_at: posted, updated_at: posted };
    const files = ["convex/sales.ts", "convex/sales.test.ts"];
    const fake = async (url: URL) => {
      const route = url.pathname.replace("/repos/o/r", "");
      const json =
        route === "/pulls/7" ? { body: bodyWith(record()), created_at: posted, changed_files: files.length, commits: 1, head: { sha: SHA40 }, base: { ref: "main", sha: SHA40 } }
        : route === "/pulls/7/files" ? files.map((filename) => ({ filename }))
        : route === "/pulls/7/commits" ? [{ sha: SHA40, commit: { message: "m" } }]
        : route === "/issues/comments/124" ? comment
        : {};
      return { ok: true, status: 200, json: async () => json } as Response;
    };
    const result = await (check as (...a: unknown[]) => ReturnType<typeof check>)({ REPO: "o/r", PR_NUMBER: "7", GH_TOKEN: "t" }, fake);
    expect(result.lines.join("\n")).not.toContain("FAILED");
    expect(result.exitCode).toBe(0);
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
      if (args[0] === "worktree") return "worktree /work/topic-tree\nHEAD abc\n";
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
  test("finds a session whose project folder is a link to another folder", () => {
    const { io, body } = setup(session());
    renameSync(path.join(dir, "projects", "any-folder-name"), path.join(dir, "elsewhere"));
    symlinkSync(path.join(dir, "elsewhere"), path.join(dir, "projects", "any-folder-name"), "junction");
    expect(run(["--write", body], io)).toBe(0);
  });
  test("a session file that is a link to nothing does not hide the subagents' files", () => {
    const { io, body } = setup(session());
    const main = path.join(dir, "projects", "any-folder-name", `${SESSION}.jsonl`);
    rmSync(main);
    symlinkSync(path.join(dir, "gone"), main, "junction");
    expect(run(["--write", body], io)).toBe(0);
  });
  // A transcript that is there but cannot be read may hold the run that the record must show.
  test.each([
    ["the session's file", "", `${SESSION}.jsonl`, "EISDIR"],
    ["a subagent's file", path.join(SESSION, "subagents"), "agent-b1.jsonl", "EISDIR"],
  ])("%s that cannot be read stops the command", (_name, folder, file, code) => {
    const { io, body } = setup(session());
    const transcript = path.join(dir, "projects", "any-folder-name", folder, file);
    rmSync(transcript, { force: true });
    mkdirSync(transcript);
    expect(() => run(["--write", body], io)).toThrow(code);
  });
  test("a listed subagent file that is a link to nothing stops the command", () => {
    const { io, body } = setup(session());
    run(["--write", body], io);
    symlinkSync(path.join(dir, "gone"), path.join(dir, "projects", "any-folder-name", SESSION, "subagents", "agent-b1.jsonl"), "junction");
    expect(() => run(["--write", body], io)).toThrow("ENOENT");
    expect(() => run(["--verify", "--body", body], io)).toThrow("ENOENT");
  });
  test.each(["EACCES", "EPERM"])("a transcript that the system refuses to open with %s stops the command", (code) => {
    const { io, body } = setup(session());
    refused.code = code;
    expect(() => run(["--write", body], io)).toThrow(code);
  });
  test("what a session writes during the git lookups does not change its record", () => {
    const { io, body } = setup(session());
    const transcript = path.join(dir, "projects", "any-folder-name", SESSION, "subagents", "agent-a9.jsonl");
    const [started, launched] = skillRun("tdd", "c7").split("\n");
    const git = (...args: string[]) => {
      if (args[0] === "cat-file") appendFileSync(transcript, `\n${started}\n${launched}`);
      return io.git(...args);
    };
    expect(run(["--write", body], { ...io, git })).toBe(0);
  });
  test("reads a transcript that is longer than the longest string Node can hold", () => {
    const { io, body } = setup("");
    const transcript = path.join(dir, "projects", "any-folder-name", `${SESSION}.jsonl`);
    const line = `${JSON.stringify({ type: "progress", data: "x".repeat(4_000_000) })}\n`;
    for (let written = 0; written <= constants.MAX_STRING_LENGTH; written += line.length) appendFileSync(transcript, line);
    appendFileSync(transcript, session());
    expect(run(["--write", body], io)).toBe(0);
    expect(run(["--verify", "--body", body], io)).toBe(0);
  }, 120_000); // It writes 540 MB and reads them twice: 4 s here, against the default limit of 5 s.
  test("a character that two reads split is read whole", () => {
    dir = mkdtempSync(path.join(tmpdir(), "record-"));
    const file = path.join(dir, "transcript.jsonl");
    // Lines of 3,501 bytes and characters of 2 and 3 bytes, so that reads of any even size end inside lines and characters.
    const expected = [...Array.from({ length: 3000 }, (_, i) => `${"\u0633\u20ac".repeat(700)}${i % 10}`), "", "the last line, without a line end"];
    writeFileSync(file, expected.join("\n"));
    expect([...linesOf(file)]).toEqual(expected);
  });
  test("a body file that does not exist yet is created, and another read error stands", () => {
    const { io, body } = setup(session());
    expect(run(["--write", body], io)).toBe(0);
    expect(run(["--verify", "--body", body], io)).toBe(0);
    expect(() => run(["--write", dir], io)).toThrow(/EISDIR/);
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
    const { io, out } = setup(join(touches("/work/topic-tree/a.mjs"), simplifyCall("s1"), agentCall("a1", "m1", "token ghp_abcdefghijklmnopqrstuvwxyz012345")));
    expect(run([], io)).toBe(1);
    expect(out.join("\n")).toMatch(/key-like/);
    expect(out.join("\n")).not.toContain("ghp_");
  });
  test("a key whose name holds the user name still stops the command", () => {
    const report = `prod:happy-jordan-1|${"eyJ2MiI6A1b2C3d4".repeat(2)}`;
    const { io, out } = setup(join(touches("/work/topic-tree/a.mjs"), simplifyCall("s1"), agentCall("a1", "m1", report)));
    expect(run([], { ...io, username: "happy-jordan-1" })).toBe(1);
    expect(out.join("\n")).toMatch(/key-like/);
  });
  test("a key that shortening would cut in half still stops the command", () => {
    const report = `${"a ".repeat(995)}ghp_abcdefghijklmnopqrstuvwxyz012345\n\n${"b ".repeat(10_000)}`;
    const { io, out } = setup(join(touches("/work/topic-tree/a.mjs"), simplifyCall("s1"), agentCall("a1", "m1", report)));
    expect(run([], io)).toBe(1);
    expect(out.join("\n")).not.toContain("ghp_");
  });
  test("verify refuses a record from another worktree, or without its simplify line", () => {
    const { io, out, body } = setup(session());
    writeFileSync(body, "");
    run(["--write", body], io);
    const good = readFileSync(body, "utf8");
    expect(good).toContain("worktree: topic-tree");
    writeFileSync(body, good.replace("worktree: topic-tree", "worktree: other-tree"));
    expect(run(["--verify", "--body", body], io)).toBe(1);
    writeFileSync(body, good.replace(/^- simplify .*\n/m, "").replace("no findings", "invented"));
    expect(run(["--verify", "--body", body], io)).toBe(1);
    expect(out.join("\n")).toMatch(/no simplify line/);
  });
  test("an unknown generated-at commit is not verified", () => {
    const { io, body } = setup(session());
    writeFileSync(body, "");
    run(["--write", body], io);
    const unknownCommit = (...args: string[]) => {
      if (args[0] === "cat-file") throw new Error("bad object");
      return io.git(...args);
    };
    expect(run(["--verify", "--body", body], { ...io, git: unknownCommit })).toBe(2);
  });
  test("--write keeps the text around the block, and refuses a record outside the section or a second one", () => {
    const { io, body } = setup(session());
    const text = `title mentions ${"### Skill record"} inline\n\n## Skill evidence\n\n- Seat 1 model: kept\n`;
    writeFileSync(body, text);
    expect(run(["--write", body], io)).toBe(0);
    expect(run(["--write", body], io)).toBe(0);
    const written = readFileSync(body, "utf8");
    expect(written.match(/^End of skill record$/gm)).toHaveLength(1);
    expect(written).toContain("title mentions ### Skill record inline");
    expect(written).toContain("- Seat 1 model: kept");
    for (const bad of [`${written}\n## Appendix\n\n${record()}\n`, `## Appendix\n\n${record()}\n\n## Skill evidence\n`]) {
      writeFileSync(body, bad);
      expect(run(["--write", body], io)).toBe(1);
      expect(run(["--verify", "--body", body], io)).toBe(1);
      expect(readFileSync(body, "utf8")).toBe(bad);
    }
  });
});
