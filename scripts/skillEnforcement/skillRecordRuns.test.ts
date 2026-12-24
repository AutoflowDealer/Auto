/**
 * Which run the skill record takes (SCRUM-1239): a repeated call that links only
 * a sentence, and two changes that share one session.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { buildRecord, readRecords, run } from "./skillRecord.mjs";
import { agentCall, BODY, builtInText, chain, heldEntry, linkedRun, loadedAboveRun, reinvokedRun, reloadCall, reloadedRun, reloadList, reminder, simplifyCall, SKILL_BODIES, skillRun, touches, typedCommand, typedRun } from "./skillRecordFixtures";

const SESSION = "11111111-2222-4333-8444-555555555555";
const T1 = "2026-12-23T01:00:00.000Z";
const T2 = "2026-12-23T02:00:00.000Z";
const T3 = "2026-12-23T03:00:00.000Z";
/** A branch that starts between T1 and T2. */
const AFTER_T1 = { notBefore: Date.parse("2026-12-23T01:30:00.000Z") };

const join = (...parts: string[]) => parts.join("\n");
const build = (text: string, extra: Record<string, unknown> = {}) =>
  buildRecord({ transcripts: [{ session: SESSION, agent: "-", records: readRecords(chain(text).split("\n")) }], skillBodies: SKILL_BODIES, personalDirs: ["/home/u/.claude"], notBefore: 0, ...extra });
const calls = (text: string, extra: Record<string, unknown> = {}) => build(text, extra).lines.map((l) => l.call);
const refuses = (text: string, extra: Record<string, unknown> = {}) => expect(() => build(text, extra)).toThrow(/Unknown transcript shape: "user sourceToolUseID"/);
const agent = agentCall("a1", "m1", "Reuse: no findings.");
/** Every sentence that a repeated call can link. */
const FORMS = [["re-invocation", reinvokedRun], ["loaded earlier", reloadedRun], ["already loaded above", loadedAboveRun]] as const;

describe("a repeated call that links the re-invocation sentence", () => {
  test.each(["tdd", "/tdd", "tmp/auto-release-repeats:tdd"])("%s counts when the same transcript loaded it before", (name) => {
    expect(calls(join(skillRun("tdd", "c1", T1, { name }), reinvokedRun(name, "c2", T2)), AFTER_T1)).toEqual(["c2"]);
    expect(calls(join(skillRun("tdd", "c1", T1, { name }), reinvokedRun(name, "c2", T2), reinvokedRun(name, "c3", T3)), AFTER_T1)).toEqual(["c2"]);
  });
  test("is judged by the last text loaded before it", () => {
    const good = skillRun("tdd", "c1", T1);
    const changed = skillRun("tdd", "c0", T1, { body: "# Changed" });
    expect(calls(join(changed, good, reinvokedRun("tdd", "c2", T2)), AFTER_T1)).toEqual(["c2"]);
    expect(calls(join(good, changed, reinvokedRun("tdd", "c2", T2)), AFTER_T1)).toEqual([]);
    refuses(join(reinvokedRun("tdd", "c2", T2), good), AFTER_T1);
  });
  test("is judged by a typed command's text too", () => {
    expect(calls(join(typedRun("tdd"),reinvokedRun("tdd", "c2", T2)), AFTER_T1)).toEqual(["c2"]);
  });
  test("is refused when no earlier call of that name loaded a text that succeeded", () => {
    const again = reinvokedRun("tdd", "c2", T2);
    const [call, result, text] = skillRun("tdd", "c1", T1).split("\n");
    const [, failed] = skillRun("tdd", "c1", T1, { isError: true }).split("\n");
    for (const before of ["", skillRun("blast-radius", "c1", T1), skillRun("tdd", "c1", T1, { name: "tmp/auto-x:tdd" }), join(call, failed), join(call, failed, text), join(call, text)]) {
      refuses(join(before, again), AFTER_T1);
    }
    expect(calls(join(call, result, text, again), AFTER_T1)).toEqual(["c2"]);
  });
  test("is refused when the sentence names another skill or differs", () => {
    const load = skillRun("tdd", "c1", T1);
    refuses(join(load, reinvokedRun("tdd", "c2", T2, "blast-radius")), AFTER_T1);
    refuses(join(load, linkedRun("tdd", "c2", "(Re-invocation of /tdd - the skill instructions were previously loaded; the arguments or dynamic output below are new.)", T2)), AFTER_T1);
  });
  test("the sentence \"is already loaded above\" is judged by the text loaded before it", () => {
    const again = loadedAboveRun("tdd", "c2", T2);
    expect(calls(join(skillRun("tdd", "c1", T1), again), AFTER_T1)).toEqual(["c2"]);
    expect(calls(join(skillRun("tdd", "c1", T1, { body: "# Changed" }), again), AFTER_T1)).toEqual([]);
    refuses(again, AFTER_T1);
    refuses(join(skillRun("tdd", "c1", T1), loadedAboveRun("tdd", "c2", T2, "blast-radius")), AFTER_T1);
  });
  test("is refused when other text comes before the sentence", () => {
    const quoted = reinvokedRun("tdd", "c2", T2).replace("(Re-invocation", "Quoted: (Re-invocation");
    refuses(join(skillRun("tdd", "c1", T1), quoted), AFTER_T1);
  });
  test("after a compaction is judged by the reminder, and a newer load replaces it", () => {
    const held = reminder([heldEntry("tdd")]);
    expect(calls(join(held, reinvokedRun("tdd", "c2", T2)), AFTER_T1)).toEqual(["c2"]);
    expect(calls(join(held, skillRun("tdd", "c1", T1, { body: "# Changed" }), reinvokedRun("tdd", "c2", T2)), AFTER_T1)).toEqual([]);
    refuses(join(skillRun("tdd", "c1", T1), reminder([]), reinvokedRun("tdd", "c2", T2)), AFTER_T1);
  });

  const builtIn = simplifyCall("s1", T1);
  /** A first call of /simplify that links no text. */
  const linkedNothing = builtIn.split("\n").slice(0, 2).join("\n");
  const again = (make = reinvokedRun) => join(make("simplify", "s2", T2), agent);
  test.each(FORMS)("of the built-in /simplify counts after its first text (%s)", (_form, make) => {
    expect(calls(join(builtIn, again(make)), AFTER_T1)).toEqual(["s2"]);
    expect(calls(join(reminder([{ name: "simplify", path: "bundled:simplify", content: "Review target: x" }]), again(make)), AFTER_T1)).toEqual(["s2"]);
  });
  test.each(FORMS)("of a copy of /simplify does not count as the built-in (%s)", (_form, make) => {
    const copy = skillRun("simplify", "s1", T1);
    expect(calls(join(copy, again(make)), AFTER_T1)).toEqual([]);
    expect(calls(join(copy, reinvokedRun("simplify", "s0", T1), again(make)), AFTER_T1)).toEqual([]);
    // Real repeated calls can link the start of the command's text after the sentence.
    const withText = join(reinvokedRun("simplify", "s0", T1), simplifyCall("s0", T1).split("\n")[2]);
    expect(calls(join(copy, withText, again(make)), AFTER_T1)).toEqual([]);
  });
  test("of /simplify is refused when the first call linked nothing, failed or is not there", () => {
    const failed = builtIn.replace('"is_error":false', '"is_error":true');
    for (const before of ["", linkedNothing, failed]) refuses(join(before, again()), AFTER_T1);
  });
  test("of /simplify is refused when a third text follows the sentence and the built-in's text", () => {
    const withText = join(reinvokedRun("simplify", "s2", T2), simplifyCall("s2", T2).split("\n")[2]);
    expect(calls(join(builtIn, withText, agent), AFTER_T1)).toEqual(["s2"]);
    const third = linkedRun("simplify", "s2", "(Reload of /simplify: no work was done.)", T2).split("\n")[2];
    refuses(join(builtIn, withText, third, agent), AFTER_T1);
  });
  test("of /simplify is refused when the sentence names another skill or differs", () => {
    const altered = linkedRun("simplify", "s2", "(Re-invocation of /simplify - the skill instructions were previously loaded; the arguments or dynamic output below are new.)", T2);
    for (const before of [builtIn, skillRun("simplify", "s1", T1)]) {
      refuses(join(before, altered, agent), AFTER_T1);
      refuses(join(before, reinvokedRun("simplify", "s2", T2, "tdd"), agent), AFTER_T1);
    }
  });
  test("of a copy of /simplify is refused when the sentence differs, with the built-in's text after it or in it", () => {
    const copy = skillRun("simplify", "s1", T1);
    const altered = "(Re-invocation of /simplify - the skill instructions were previously loaded.)";
    const after = join(linkedRun("simplify", "s2", altered, T2), simplifyCall("s2", T2).split("\n")[2]);
    const inside = linkedRun("simplify", "s2", `${altered}\n\n${builtInText()}`, T2);
    for (const again of [after, inside]) refuses(join(copy, again, agent), AFTER_T1);
  });
  test("of a copy of /simplify is refused when its text does not name exactly the call's own arguments", () => {
    const copy = skillRun("simplify", "s1", T1);
    const altered = "(Re-invocation of /simplify - the skill instructions were previously loaded.)";
    const built = builtInText("the diff");
    const cases = [
      [`Review target: the diff\n\n${altered}\n\n${builtInText()}`, "the diff"],
      [`Review target: \`the diff\`\n\n${altered}\n\n${builtInText()}`, "the diff"],
      [built, "another diff"],
      [built, undefined],
      [builtInText(), "the diff"],
    ] as const;
    for (const [text, args] of cases) refuses(join(copy, linkedRun("simplify", "s2", text, T2, args), agent), AFTER_T1);
  });
  test("of the built-in /simplify counts for arguments with several lines and line ends of both kinds", () => {
    for (const [text, args] of [["one\n\ntwo", "one\n\ntwo"], ["one\ntwo", "one\r\ntwo"], ["one\r\ntwo", "one\ntwo"]]) {
      expect(calls(join(linkedRun("simplify", "s1", builtInText(text), T1, args), agent))).toEqual(["s1"]);
    }
  });
  test("a first /simplify call whose text the harness did not add is refused", () => {
    refuses(join(builtIn.replace('"isMeta":true', '"isMeta":false'), agent));
  });
  test("of the built-in /simplify counts when it was loaded after the reminder", () => {
    const copy = { name: "simplify", path: "projectSettings:simplify", content: skillRun("simplify", "x").split("\n")[2] };
    for (const held of [reminder([]), reminder([copy])]) expect(calls(join(held, builtIn, again()), AFTER_T1)).toEqual(["s2"]);
  });
  test("a first /simplify call that links no text of the built-in is refused", () => {
    refuses(join(linkedNothing, agent));
    refuses(join(linkedRun("simplify", "s1", "Review target: the diff", T1), agent));
  });
});

describe("a compaction that leaves some texts to reload", () => {
  const held = reminder([heldEntry("tdd")]);
  const again = reinvokedRun("tdd", "c3", T3);
  /** Fields of the first record of a text, such as a link that a test needs. */
  const set = (text: string, fields: object) => text.replace("{", `{${JSON.stringify(fields).slice(1, -1)},`);
  test("the parent reminder of a reload list still holds its texts", () => {
    expect(calls(join(held, reloadList("unslop"), again), AFTER_T1)).toEqual(["c3"]);
    expect(calls(join(reminder([heldEntry("tdd", { body: "# Changed" })]), reloadList("unslop"), again), AFTER_T1)).toEqual([]);
  });
  test("a text that is on the reload list is not held", () => {
    refuses(join(skillRun("tdd", "c1", T1), reminder([heldEntry("unslop")]), reloadList("tdd"), again), AFTER_T1);
    refuses(join(skillRun("tdd", "c1", T1), reloadList("tdd"), again), AFTER_T1);
    refuses(join(skillRun("tdd", "c1", T1), reminder([]), again), AFTER_T1);
  });
  test("the reminder is found when Claude Code wrote other records before the reload list", () => {
    const other = JSON.stringify({ type: "attachment", timestamp: T1, attachment: { type: "task_status" } });
    expect(calls(join(set(held, { uuid: "r1" }), other, set(reloadList("unslop"), { parentUuid: "r1" }), again), AFTER_T1)).toEqual(["c3"]);
  });
  test("a reload list without its parent reminder holds nothing", () => {
    const user = JSON.stringify({ type: "user", timestamp: T1, message: { content: "hello" } });
    refuses(join(held, user, reloadList("unslop"), again), AFTER_T1);
    for (const parentUuid of ["r2", null, 1]) refuses(join(set(held, { uuid: "r1" }), set(reloadList("unslop"), { parentUuid }), again), AFTER_T1);
  });
  test("a second list that is not only a reload list decides alone", () => {
    const mixed = reloadList("tdd").replace('"skills":[]', `"skills":[${JSON.stringify(heldEntry("unslop"))}]`);
    const empty = reloadList("tdd").replace('"skillsToReload":["tdd"],', "");
    for (const second of [reminder([]), reminder([heldEntry("unslop")]), mixed, empty]) refuses(join(held, second, again), AFTER_T1);
  });
  test("a reminder without a list of skills is refused, with a reload list after it too", () => {
    for (const skills of [undefined, null, "tdd", {}]) refuses(join(reminder(skills), reloadList("unslop"), again), AFTER_T1);
  });
  test("a reload list does not bring back a reminder that a newer one replaced", () => {
    refuses(join(held, reminder([heldEntry("unslop")]), reloadList("unslop"), again), AFTER_T1);
  });
  test("a reload list after a loaded text holds nothing", () => {
    refuses(join(held, skillRun("tdd", "c1", T1), reloadList("unslop"), again), AFTER_T1);
    refuses(join(reminder([]), skillRun("tdd", "c1", T1), reloadList("tdd"), again), AFTER_T1);
  });
  test("a skill that both the reminder and the reload list name is not held", () => {
    refuses(join(held, reloadList("tdd"), again), AFTER_T1);
    refuses(join(held, reloadList("/tdd"), again), AFTER_T1);
  });
  test("a reload list with a name that is not text holds nothing", () => {
    for (const names of ["[]", "[null,{}]", '["unslop",null]', '[""]', '["  "]', '["///"]', '[" unslop"]', '["unslop","two words"]']) {
      refuses(join(held, reloadList("unslop").replace('"skillsToReload":["unslop"]', `"skillsToReload":${names}`), again), AFTER_T1);
    }
  });
  test.each(['"isSidechain":true,', '"sessionId":"other",'])("a reminder or a reload with %s belongs to another chain", (mark) => {
    const reload = reloadCall("tdd", "c2", T2).replace('"isMeta":true,', `"isMeta":true,${mark}`);
    expect(reload).toContain(mark);
    refuses(join(reminder([]), reloadList("tdd"), reload, again), AFTER_T1);
    // Every record before the repeated call that carries the mark is of that other chain, in any pair.
    const marked = (text: string) => text.replace(/^\{/gm, `{${mark}`);
    refuses(join(marked(held), marked(reloadList("unslop")), again), AFTER_T1);
    refuses(join(marked(held), again), AFTER_T1);
    refuses(join(reminder([]), marked(skillRun("tdd", "c1", T1)), reloadList("unslop"), again), AFTER_T1);
    refuses(join(reminder([]), reloadList("tdd"), marked(reloadCall("tdd", "c2", T2)), again), AFTER_T1);
    const [callLine, resultLine, noteLine] = again.split("\n");
    refuses(join(held, callLine, resultLine, marked(noteLine)), AFTER_T1);
    // A repeated call on that chain itself reads the records of its own chain.
    expect(calls(marked(join(held, reloadList("unslop"), again)), AFTER_T1)).toEqual(["c3"]);
    expect(calls(join(marked(reminder([])), held, marked(reloadList("tdd")), again), AFTER_T1)).toEqual(["c3"]);
  });
  test("an absent side chain mark and a false one are the same chain", () => {
    expect(calls(join(set(held, { isSidechain: false }), again), AFTER_T1)).toEqual(["c3"]);
  });
  test("a branch does not read a text that another branch holds or loaded", () => {
    const root = JSON.stringify({ type: "user", uuid: "root", timestamp: T1, message: { content: "hello" } });
    const other = set(again, { parentUuid: "root" });
    refuses(join(root, held, reloadList("unslop"), other), AFTER_T1);
    refuses(join(root, held, other), AFTER_T1);
    refuses(join(root, skillRun("tdd", "c1", T1), other), AFTER_T1);
    // A changed text on that branch does not decide either.
    expect(calls(join(root, set(held, { uuid: "r1" }), skillRun("tdd", "c1", T1, { body: "# Changed" }), set(again, { parentUuid: "r1" })), AFTER_T1)).toEqual(["c3"]);
  });
  test("a link that no earlier record, or more than one record, answers holds nothing", () => {
    const linked = (parentUuid: string | null, ...rest: string[]) => join(set(held, { uuid: "r1", parentUuid }), ...rest);
    expect(calls(linked(null, reloadList("unslop"), again), AFTER_T1)).toEqual(["c3"]);
    // A path that does not reach a first record proves nothing, whatever it holds before the bad link.
    refuses(linked("before the file starts", reloadList("unslop"), again), AFTER_T1);
    refuses(linked("r1", again), AFTER_T1);
    refuses(linked("line-1", again), AFTER_T1);
    for (const list of [set(reloadList("unslop"), { uuid: "l1" }), ""]) {
      const good = join(...[linked(null), list].filter(Boolean));
      const user = JSON.stringify({ type: "user", uuid: "r1", timestamp: T1, message: { content: "hello" } });
      refuses(join(good, again, user), AFTER_T1);
      refuses(join(user, good, again), AFTER_T1);
      refuses(join(good, set(again, { parentUuid: "missing" })), AFTER_T1);
      refuses(join(again, good), AFTER_T1);
    }
    // The parent comes after the record that names it, or is the record itself.
    refuses(join(set(again, { parentUuid: "r1" }), linked("line-2")), AFTER_T1);
    refuses(set(again, { parentUuid: "u-c3" }), AFTER_T1);
    refuses(join(set(reloadList("unslop"), { uuid: "l1", parentUuid: "r1" }), again, linked("l1")), AFTER_T1);
  });
  test("a record of a type that the script does not read keeps its place on the path", () => {
    const system = JSON.stringify({ type: "system", subtype: "turn_duration", timestamp: T2 });
    expect(calls(join(held, system, again), AFTER_T1)).toEqual(["c3"]);
    expect(calls(join(held, reloadList("unslop"), system, system, again), AFTER_T1)).toEqual(["c3"]);
  });
  test("a repeated call must have one result, and its result and texts must follow it", () => {
    const [callLine, resultLine, noteLine] = again.split("\n");
    const failed = resultLine.replace('"is_error":false', '"is_error":true');
    expect(failed).not.toBe(resultLine);
    refuses(join(held, callLine, failed, noteLine, set(resultLine, { sessionId: "other" })), AFTER_T1);
    refuses(join(held, callLine, resultLine, noteLine, set(resultLine, { sessionId: "other" })), AFTER_T1);
    refuses(join(held, callLine, resultLine, resultLine, noteLine), AFTER_T1);
    // The note is beside the result, or before it, instead of below it.
    refuses(join(held, callLine, resultLine, set(noteLine, { parentUuid: "u-c3" })), AFTER_T1);
    refuses(join(held, callLine, noteLine, resultLine), AFTER_T1);
    refuses(join(set(held, { uuid: "r1" }), callLine, set(resultLine, { parentUuid: "r1" }), set(noteLine, { parentUuid: "u-c3" })), AFTER_T1);
    refuses(join(set(held, { uuid: "r1" }), callLine, resultLine, set(noteLine, { parentUuid: "r1" })), AFTER_T1);
    refuses(join(held, callLine, resultLine, noteLine.replace('"type":"user"', '"type":"attachment"')), AFTER_T1);
    refuses(join(held, callLine, resultLine, JSON.stringify({ ...JSON.parse(noteLine), message: null })), AFTER_T1);
  });
  test("a loaded text that does not follow its own call does not decide", () => {
    const [callLine, resultLine, textLine] = skillRun("tdd", "c1", T1).split("\n");
    refuses(join(held, callLine, resultLine, set(textLine, { parentUuid: "missing" }), set(again, { parentUuid: "u-c1" })), AFTER_T1);
    refuses(join(callLine, set(resultLine, { uuid: "r1" }), textLine, set(again, { parentUuid: "r1" })), AFTER_T1);
    refuses(join(held, callLine, set(resultLine, { uuid: "r1" }), set(textLine, { uuid: "t1", parentUuid: "u-c1" }), set(again, { parentUuid: "t1" })), AFTER_T1);
  });
  test.each([["load", skillRun("tdd", "c1", T1)], ["reload", reloadCall("tdd", "c1", T1)]])("the text of a %s on another branch is refused, also when the call's answer goes on beside it", (_, first) => {
    // The record after the first call is that call's child, so the first call's result and text lie on another branch.
    const second = skillRun("unslop", "c2", T2);
    const prose = JSON.stringify({ type: "assistant", timestamp: T2, message: { id: "msg-c1", role: "assistant", content: [{ type: "text", text: "Next." }] } });
    expect(calls(join(first, second, again), AFTER_T1)).toContain("c3");
    for (const next of [second, second.replace("msg-c2", "msg-c1"), prose]) {
      const [head, ...rest] = next.split("\n");
      refuses(join(first, set(head, { parentUuid: "u-c1" }), ...rest, again), AFTER_T1);
    }
  });
  test("a loaded text after the repeated call, or of a call with two results, does not decide", () => {
    const [callLine, resultLine, textLine] = skillRun("tdd", "c1", T1).split("\n");
    const [result, text] = [set(resultLine, { uuid: "r1" }), set(textLine, { uuid: "t1", parentUuid: "r1" })];
    refuses(join(callLine, result, set(again, { parentUuid: "r1" }), text), AFTER_T1);
    const repeated = set(again, { parentUuid: "t1" });
    expect(calls(join(callLine, result, text, repeated), AFTER_T1)).toEqual(["c3"]);
    refuses(join(callLine, result, text, set(resultLine, { sessionId: "other" }), repeated), AFTER_T1);
  });
  test("a second result is refused when the last one is in its place, for the repeated call and for the load", () => {
    for (const [before, run, after] of [[held, again, ""], ["", skillRun("tdd", "c1", T1), again]]) {
      const [callLine, resultLine, textLine] = run.split("\n");
      const last = set(resultLine, { parentUuid: JSON.parse(callLine).uuid });
      const whole = (...results: string[]) => join(...[before, callLine, ...results, textLine, after].filter(Boolean));
      expect(calls(whole(last), AFTER_T1)).toEqual(["c3"]);
      refuses(whole(resultLine, last), AFTER_T1);
    }
  });
  test("a record between a call and its result, or a typed command and its text, is refused", () => {
    const system = JSON.stringify({ type: "system", subtype: "turn_duration", timestamp: T2 });
    const split = (run: string) => { const [first, ...rest] = run.split("\n"); return join(first, system, ...rest); };
    for (const run of [skillRun("tdd", "c1", T1), typedRun("tdd")]) {
      expect(calls(join(run, again), AFTER_T1)).toContain("c3");
      refuses(join(split(run), again), AFTER_T1);
    }
    refuses(join(held, split(again)), AFTER_T1);
  });
  test("a second text beside a repeat note is only the built-in /simplify's own, without a reload answer in it", () => {
    const reload = (name: string) => JSON.parse(reloadCall(name, "x").split("\n")[2]).message.content[0].text as string;
    const withSecond = (name: string, text: string) => {
      const run = reinvokedRun(name, "s2", T2);
      return join(run, JSON.stringify({ ...JSON.parse(run.split("\n")[2]), message: { content: text } }), agent);
    };
    const first = simplifyCall("s1", T1);
    expect(calls(join(first, withSecond("simplify", builtInText())), AFTER_T1)).toEqual(["s2"]);
    const [callLine, resultLine, noteLine, textLine, ...rest] = withSecond("simplify", builtInText()).split("\n");
    refuses(join(first, callLine, set(resultLine, { uuid: "r2" }), noteLine, set(textLine, { parentUuid: "r2" }), ...rest), AFTER_T1);
    refuses(join(first, withSecond("simplify", `${builtInText()}\n${reload("simplify")}`)), AFTER_T1);
    refuses(join(held, withSecond("tdd", builtInText())), AFTER_T1);
    refuses(join(held, withSecond("tdd", `${builtInText()}\n${reload("tdd")}`)), AFTER_T1);
  });
  test("a note with many empty lines is read in one pass", () => {
    const long = again.replace("the diff", "\\n".repeat(100_000));
    const started = performance.now();
    expect(calls(join(held, long), AFTER_T1)).toEqual(["c3"]);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
  test("a reload list names a skill in any letter case", () => {
    refuses(join(held, reloadList("TDD"), again), AFTER_T1);
  });
  test("a repeat note does not hide a reload answer in the call's result or beside the note", () => {
    const [callLine, resultLine, noteLine] = again.split("\n");
    const withParts = (...texts: string[]) =>
      join(callLine, resultLine, noteLine.replace("}]}}", `},${texts.map((text) => JSON.stringify({ type: "text", text })).join(",")}]}}`));
    const inNote = (text: string) => join(callLine, resultLine, noteLine.replace("the diff", JSON.stringify(text).slice(1, -1)));
    const answer = "(Reload of /tdd: no work was done.)";
    const launched = '"Launching skill: tdd"';
    const inResult = [JSON.stringify([{ type: "text", text: answer }]), JSON.stringify(answer), '"Launching skill: unslop"', '"Launching skill"', `[${launched}]`]
      .map((content) => again.replace(launched, content));
    const beside = join(again, JSON.stringify({ ...JSON.parse(noteLine), message: { content: answer } }));
    const runs = [...inResult, beside, withParts(answer), withParts("(", "Reload of /tdd: x"), withParts("(reload of /tdd: x"), withParts("the diff"),
      inNote(answer), inNote(`  ${answer}`), inNote(answer.toLowerCase()), inNote(`( Reload  of /tdd: x`)];
    for (const run of runs) {
      expect(run).not.toBe(again);
      refuses(join(held, reloadList("unslop"), run), AFTER_T1);
    }
  });
  test("a repeat note counts as Claude Code writes it, as a string beside a result that names the skill", () => {
    const real = (name: string) => again.replaceAll('"skill":"tdd"', `"skill":"${name}"`).replace('"Launching skill: tdd"', `"Launching skill: ${name}"`)
      .replace(/"content":\[\{"type":"text","text":("(?:[^"\\]|\\.)*")\}\]/, '"content":$1');
    expect(real("tdd")).toMatch(/"content":"\(Re-invocation of/);
    for (const name of ["tdd", "/tdd"]) expect(calls(join(held, reloadList("unslop"), real(name)), AFTER_T1)).toEqual(["c3"]);
    // The arguments of a call can speak of a reload.
    expect(calls(join(held, real("tdd").replace("the diff", "check the (Reload of) rule")), AFTER_T1)).toEqual(["c3"]);
  });
  test("a reload is not a run and does not stop the record", () => {
    expect(calls(join(reminder([]), reloadList("tdd"), reloadCall("tdd", "c2", T2)), AFTER_T1)).toEqual([]);
    expect(calls(join(skillRun("tdd", "c1", T1), reloadCall("tdd", "c2", T2)), { notBefore: 0 })).toEqual(["c1"]);
    expect(calls(join(reloadCall("simplify", "s1", T2), agent), AFTER_T1)).toEqual([]);
  });
  test("a repeated call after a reload is judged by the text that the reload brought back", () => {
    const start = join(reminder([]), reloadList("tdd"));
    for (const name of ["tdd", "/tdd"]) expect(calls(join(start, reloadCall(name, "c2", T2), reinvokedRun(name, "c3", T3)), AFTER_T1)).toEqual(["c3"]);
    expect(calls(join(start, reloadCall("tdd", "c2", T2, { body: "# Changed" }), again), AFTER_T1)).toEqual([]);
    const failed = reloadCall("tdd", "c2", T2).replace('"is_error":false', '"is_error":true');
    refuses(join(start, failed, again), AFTER_T1);
  });
  test.each(["tdd", "simplify"])("a repeated call of /%s after a reload whose text names no folder is refused", (name) => {
    const noFolder = reloadCall(name, "c2", T2).replace("Base directory for this skill", "Folder");
    refuses(join(reminder([]), reloadList(name), noFolder, reinvokedRun(name, "c3", T3)), AFTER_T1);
  });
  test("a reload answer that does not follow its own call is refused", () => {
    const [callLine, resultLine, textLine] = reloadCall("tdd", "c2", T2).split("\n");
    expect(calls(join(callLine, resultLine, textLine), AFTER_T1)).toEqual([]);
    refuses(join(callLine, resultLine, set(textLine, { parentUuid: "missing" })), AFTER_T1);
    refuses(join(callLine, resultLine, set(textLine, { parentUuid: "u-c2" })), AFTER_T1);
    refuses(join(held, callLine, resultLine, set(textLine, { parentUuid: "u-c2" }), again), AFTER_T1);
  });
  test("a reload sentence that names another skill or differs is refused", () => {
    refuses(reloadCall("tdd", "c2", T2, {}, "unslop"), AFTER_T1);
    refuses(reloadCall("tdd", "c2", T2).replace("nothing was run", "it ran"), AFTER_T1);
  });
});

describe("a start before the branch", () => {
  const strange = (name: string) => linkedRun(name, "c1", "A sentence that the script does not know.", T1);
  test.each(["tdd", "simplify"])("of /%s with a form that the script does not know does not stop the record", (name) => {
    const own = join(strange(name), skillRun("blast-radius", "c3", T2));
    expect(calls(own, AFTER_T1)).toEqual(["c3"]);
    expect(calls(join(reminder([]), reinvokedRun(name, "c1", T1), skillRun("blast-radius", "c3", T2)), AFTER_T1)).toEqual(["c3"]);
  });
  test("the same form at or after the branch start stops it", () => {
    refuses(strange("tdd"));
    refuses(strange("simplify"));
    refuses(strange("tdd"), { notBefore: Date.parse(T1) });
  });
  test("an unreadable time stops the record whenever the branch started", () => {
    const noTime = join(strange("tdd"), skillRun("blast-radius", "c3", T2)).replace(`"timestamp":"${T1}"`, '"timestamp":"soon"');
    expect(() => build(noTime, AFTER_T1)).toThrow(/timestamp/);
  });
});

describe("two changes in one session", () => {
  const worktrees = ["E:/repo/main", "C:/tmp/auto-x", "C:/tmp/auto-x-2", "C:\\tmp\\auto-y"];
  const opened = join(touches("C:\\tmp\\auto-x\\a.mjs"), touches("C:/tmp/auto-x-2/b.mjs"), touches("/c/tmp/auto-y/cc.mjs"));
  const of = (folder: string, ...runs: string[]) => calls(join(opened, ...runs), { folder, worktrees });
  const tdd = (id: string, time: string, args?: unknown) => skillRun("tdd", id, time, { args });

  test("each worktree gets the run whose arguments name it", () => {
    const runs = [tdd("c1", T1, "Review C:\\tmp\\auto-x now"), tdd("c2", T2, "/c/tmp/auto-y diff")];
    expect(of("auto-x", ...runs)).toEqual(["c1"]);
    expect(of("auto-y", ...runs)).toEqual(["c2"]);
    expect(of("AUTO-Y", ...runs)).toEqual(["c2"]);
  });
  test("a run that names this worktree wins over an earlier one without arguments", () => {
    expect(of("auto-x", tdd("c1", T1), tdd("c2", T2, "C:/tmp/auto-x"))).toEqual(["c2"]);
    expect(of("auto-x", tdd("c1", T1, "the diff of C:/elsewhere"), tdd("c2", T2))).toEqual(["c1"]);
  });
  test("a run that names only another worktree never counts", () => {
    expect(of("auto-x", tdd("c1", T1, "C:/tmp/auto-y"))).toEqual([]);
    expect(of("auto-x", tdd("c1", T1, "C:/tmp/auto-y"), tdd("c2", T2))).toEqual(["c2"]);
    expect(of("auto-x", tdd("c1", T1, "compare C:/tmp/auto-y with C:/tmp/auto-x"))).toEqual(["c1"]);
  });
  test("a run for another worktree with a form that the script does not know does not stop the record", () => {
    const strange = (args: string) => linkedRun("tdd", "c1", "A sentence that the script does not know.", T1, args);
    expect(of("auto-x", strange("C:/tmp/auto-y"), tdd("c2", T2))).toEqual(["c2"]);
    refuses(join(opened, strange("C:/tmp/auto-x")), { folder: "auto-x", worktrees });
  });
  test("a name that only starts the same is another worktree", () => {
    const longer = tdd("c1", T1, "C:/tmp/auto-x-2/file");
    expect(of("auto-x", longer)).toEqual([]);
    expect(of("auto-x-2", longer)).toEqual(["c1"]);
    expect(of("auto-x-2", tdd("c1", T1, "C:/tmp/auto-x"))).toEqual([]);
  });
  test.each(["auto-x+two", "auto-x two", "auto-x(2)", "AUTO-X@2"])("the listed worktree %s is not auto-x", (longer) => {
    const inLonger = join(touches("C:/tmp/auto-x/a.mjs"), touches(`C:/tmp/${longer}/file.mjs`));
    const listed = (folder: string, args: string) => calls(join(inLonger, tdd("c1", T1, args)), { folder, worktrees: [...worktrees, `C:/tmp/${longer}`] });
    expect(listed("auto-x", `C:/tmp/${longer}/file`)).toEqual([]);
    expect(listed(longer, `C:/tmp/${longer}/file`)).toEqual(["c1"]);
    expect(listed(longer, "C:/tmp/auto-x")).toEqual([]);
    expect(listed("auto-x", `C:/tmp/${longer} and C:/tmp/auto-x`)).toEqual(["c1"]);
  });
  test("a full stop after the name ends it", () => {
    expect(of("auto-x", tdd("c1", T1, "Review C:/tmp/auto-y."))).toEqual([]);
    expect(of("auto-x", tdd("c1", T1, "Not C:/tmp/auto-y. Review C:/tmp/auto-x."))).toEqual(["c1"]);
    expect(of("auto-x", tdd("c1", T1, "C:/tmp/auto-x.old and C:/tmp/auto-y"))).toEqual([]);
  });
  test("an unreadable time stops the record only for a run that is not another worktree's", () => {
    const noTime = (args: string) => tdd("c1", T1, args).replace(`"timestamp":"${T1}"`, '"timestamp":"soon"');
    expect(of("auto-x", noTime("C:/tmp/auto-y"), tdd("c2", T2))).toEqual(["c2"]);
    expect(() => of("auto-x", noTime("C:/tmp/auto-x"))).toThrow(/timestamp/);
  });
  test("a run without arguments, or with arguments that are not a text, counts", () => {
    for (const args of [undefined, "", null, 5, { path: "C:/tmp/auto-y" }, ["C:/tmp/auto-y"]]) {
      expect(of("auto-x", tdd("c1", T1, args))).toEqual(["c1"]);
    }
  });
  test("a typed command's arguments are read", () => {
    const typed = (args: string) => typedRun("tdd", { args });
    expect(of("auto-x", typed("C:/tmp/auto-y\nand more"))).toEqual([]);
    expect(of("auto-y", typed("C:/tmp/auto-y\nand more"))).toEqual(["typed-tdd"]);
    expect(of("auto-x", typedCommand("simplify", "", "C:/tmp/auto-y"), agent)).toEqual([]);
  });

  const outcome = (...runs: string[]) => {
    const { lines, reports, unanswered } = build(join(opened, ...runs), { folder: "auto-x", worktrees });
    return { calls: lines.map((l) => l.call), reports, unanswered };
  };
  test("/simplify takes the reports of the run for this worktree", () => {
    const other = join(simplifyCall("s1", T1, "C:/tmp/auto-y"), agentCall("a1", "m1", "Other change."));
    const own = join(simplifyCall("s2", T2, "C:/tmp/auto-x"), agentCall("a2", "m2", "This change."));
    expect(outcome(other, own)).toEqual({ calls: ["s2"], reports: ["This change."], unanswered: false });
  });
  test("an unanswered /simplify for another worktree does not refuse this record", () => {
    expect(outcome(simplifyCall("s1", T1, "C:/tmp/auto-y"), tdd("c1", T2))).toEqual({ calls: ["c1"], reports: [], unanswered: false });
  });
  test("an unanswered /simplify for this worktree refuses, even with an answered run that names no worktree", () => {
    const own = simplifyCall("s2", T2, "C:/tmp/auto-x");
    expect(outcome(own).unanswered).toBe(true);
    expect(outcome(simplifyCall("s1", T1), agent, typedCommand("other"), own)).toEqual({ calls: [], reports: [], unanswered: true });
  });
  test("an unanswered /simplify without arguments refuses only when no run answered", () => {
    expect(outcome(simplifyCall("s1", T1)).unanswered).toBe(true);
    expect(outcome(simplifyCall("s1", T1), simplifyCall("s2", T2), agent)).toEqual({ calls: ["s2"], reports: ["Reuse: no findings."], unanswered: false });
  });
});

describe("the command, with two worktrees", () => {
  let dir = "";
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  test("--write and --verify both refuse a run for another worktree, and an empty worktree list", () => {
    dir = mkdtempSync(path.join(tmpdir(), "record-runs-"));
    const project = path.join(dir, "projects", "any-folder-name");
    mkdirSync(project, { recursive: true });
    const simplified = join(simplifyCall("s1", T1), agent);
    writeFileSync(path.join(project, `${SESSION}.jsonl`), join(touches("/work/topic-tree/a.mjs"),
      skillRun("tdd", "c1", T1, { args: "/work/other-tree" }), skillRun("tdd", "c2", T2), skillRun("tdd", "c3", T3, { args: "/work/topic-tree" }), simplified));
    let trees = "worktree /work/topic-tree\nHEAD abc\n\nworktree /work/other-tree\nHEAD def\n";
    const git = (...args: string[]) => {
      if (args[0] === "worktree") return trees;
      if (args[1] === "--show-toplevel") return "/work/topic-tree\n";
      if (args[0] === "rev-parse") return args[1] === "--abbrev-ref" ? "topic" : "a".repeat(40);
      if (args[0] === "reflog") return "topic@{1}";
      if (args[0] === "ls-tree") return ".claude/skills/tdd";
      if (args[0] === "show") return `---\nname: tdd\n---\n${BODY("tdd")}`;
      return "";
    };
    const io = { git, configDir: dir, home: "/home/u", username: "u", sessionId: SESSION, log: () => undefined };
    const body = path.join(dir, "body.md");
    writeFileSync(body, "");
    expect(run(["--write", body], io)).toBe(0);
    const written = readFileSync(body, "utf8");
    expect(written).toContain(`call c3 | ${T3}`);
    expect(run(["--verify", "--body", body], io)).toBe(0);
    const claim = (id: string, time: string) => {
      writeFileSync(body, written.replace(`call c3 | ${T3}`, `call ${id} | ${time}`));
      return run(["--verify", "--body", body], io);
    };
    expect(claim("c2", T2)).toBe(0);
    expect(claim("c1", T1)).toBe(1);
    // Exit code 2: the command could not judge the runs here.
    trees = "";
    expect(claim("c3", T3)).toBe(2);
    expect(run(["--write", body], io)).toBe(2);
  });
});
