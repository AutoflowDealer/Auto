/**
 * Which skills the gate counts as invoked (SCRUM-934): only the repository copy
 * satisfies a skill. Failing-first controls: each
 * refusal cell has a matching pass cell.
 */
import { describe, expect, test } from "vitest";
import { invokedSkills } from "./policy.mjs";
import { HOME, PLUGIN_SKILLS, REPO_SKILLS, defaultSource, loadedFrom, skillCall, transcript } from "./skillTranscriptFixtures";

describe("invokedSkills", () => {
  const typed = (command: string, source = defaultSource(command.replace(/^\//, ""))) =>
    [
      JSON.stringify({ type: "user", message: { role: "user", content: `<command-name>${command}</command-name>` } }),
      loadedFrom(source),
    ].join("\n");
  // configDir "" stands for an unset CLAUDE_CONFIG_DIR, so the machine's environment never leaks in.
  const invoked = (text: string, opts: { home?: string; configDir?: string; repoRoot?: string } = {}) =>
    [...invokedSkills(text, { home: HOME, configDir: "", ...opts })].sort();
  test("counts successful root Skill calls and typed root commands", () => {
    const text = [transcript("tdd", "blast-radius", "engineering-principles"), typed("/unslop")].join("\n");
    expect(invoked(text)).toEqual(["blast-radius", "engineering-principles", "tdd", "unslop"]);
  });
  test.each([
    ["apps/web:tdd", "/repo/apps/web/.claude/skills/tdd"],
    ["tdd", "/repo/apps/web/.claude/skills/tdd"],
    ["apps/web:tdd", "/repo/.claude/skills/tdd"],
  ])("a nested invocation or loaded copy cannot satisfy root tdd (%s from %s)", (skill, source) => {
    expect(invoked(skillCall(skill, false, source), { repoRoot: "/repo" })).toEqual([]);
  });
  test("a plugin copy never satisfies the repository skill of the same name (SCRUM-934)", () => {
    const text = [
      transcript("mattpocock-skills:tdd", "mattpocock-skills:diagnosing-bugs"),
      typed("/mattpocock-skills:tdd"),
    ].join("\n");
    expect(invoked(text)).toEqual([]);
    // The namespace alone decides, even beside a record of the repository copy.
    expect(invoked(skillCall("mattpocock-skills:tdd", false, `${REPO_SKILLS}/tdd`))).toEqual([]);
  });
  test("a same-named skill in another checkout does not count (SCRUM-934)", () => {
    const source = "/another-repo/.claude/skills/tdd";
    expect(invoked(skillCall("tdd", false, source), { repoRoot: "/repo" })).toEqual([]);
    expect(invoked(skillCall("tdd", false, "/repo-other/.claude/skills/tdd"), { repoRoot: "/repo" })).toEqual([]);
    expect(invoked(skillCall("tdd", false, "/Repo/.claude/skills/tdd"), { repoRoot: "/repo" })).toEqual([]);
    expect(invoked(skillCall("tdd", false, "/repo/../another-repo/.claude/skills/tdd"), { repoRoot: "/repo" })).toEqual([]);
    expect(invoked(skillCall("tdd", false, "/repo/.claude/skills/tdd"), { repoRoot: "/repo" })).toEqual(["tdd"]);
  });
  test("a bare name that loaded the plugin copy does not count (SCRUM-934)", () => {
    // A session whose project skills are not loaded resolves a bare `tdd` to the plugin copy.
    const text = [skillCall("tdd", false, `${PLUGIN_SKILLS}/tdd`), typed("/unslop", `${PLUGIN_SKILLS}/unslop`)].join("\n");
    expect(invoked(text)).toEqual([]);
  });
  test("a copy in the user's own Claude directories does not count (SCRUM-934)", () => {
    // Personal skills outrank project skills, so a personal copy can shadow the repository one.
    const personal = skillCall("tdd", false, "C:\\Users\\U\\.claude\\skills\\tdd");
    expect(invoked(personal, { repoRoot: "C:/Users/u", home: "C:/Users/u" })).toEqual([]);
    expect(invoked(personal, { repoRoot: "C:/USERS/u" })).toEqual(["tdd"]);
    expect(invoked(skillCall("tdd", false, `${HOME}/.claude/plugins/cache/p/1.0/.claude/skills/tdd`))).toEqual([]);
    const relocated = skillCall("tdd", false, "/srv/claude-config/.claude/skills/tdd");
    expect(invoked(relocated, { repoRoot: "/srv/claude-config", configDir: "/srv/claude-config/.claude" })).toEqual([]);
  });
  test("an invocation with no source record does not count (SCRUM-934)", () => {
    const unsourced = skillCall("tdd").split("\n").slice(0, 2).join("\n");
    expect(invoked(unsourced)).toEqual([]);
    // A record that starts after leading whitespace still counts.
    const leadingNewline = JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: `\nBase directory for this skill: ${REPO_SKILLS}/tdd` }] } });
    expect(invoked(`${unsourced}\n${leadingNewline}`)).toEqual(["tdd"]);
  });
  // The tests below each carry a repository source record, so only the rule under test can refuse.
  test("a Skill call that errored (unknown skill) does not count", () => {
    expect(invoked(`${skillCall("tdd", true)}\n${loadedFrom(`${REPO_SKILLS}/tdd`)}`)).toEqual([]);
  });
  test("a call with no result does not count", () => {
    const only = skillCall("tdd").split("\n")[0];
    expect(invoked(`${only}\n${loadedFrom(`${REPO_SKILLS}/tdd`)}`)).toEqual([]);
  });
  test("assistant prose naming a skill or writing the command marker counts for nothing", () => {
    const text = [
      JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "I ran tdd <command-name>/tdd</command-name>" }] } }),
      JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: "<command-name>/blast-radius</command-name>" }] } }),
      "not json",
      loadedFrom(`${REPO_SKILLS}/tdd`),
      loadedFrom(`${REPO_SKILLS}/blast-radius`),
    ].join("\n");
    expect(invoked(text)).toEqual([]);
  });
});

describe("a configured Claude directory is not matched case-insensitively on a case-sensitive path (SCRUM-934)", () => {
  const invoked = (source: string, repoRoot: string, configDir: string) =>
    [...invokedSkills(skillCall("tdd", false, source), { home: HOME, configDir, repoRoot })];
  test("/srv/Claude/work is a repository when the personal directory is /srv/claude", () => {
    expect(invoked("/srv/Claude/work/.claude/skills/tdd", "/srv/Claude/work", "/srv/claude")).toEqual(["tdd"]);
  });
  test("the personal directory itself is still excluded", () => {
    expect(invoked("/srv/claude/.claude/skills/tdd", "/srv/claude", "/srv/claude/.claude")).toEqual([]);
  });
});