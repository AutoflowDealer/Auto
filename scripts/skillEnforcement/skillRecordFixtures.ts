/**
 * Transcript records for the skill record tests, in the shapes seen in real
 * transcripts on 2026-12-23: a repository skill links its source record with
 * `sourceToolUseID`, built-in /simplify links a text without a directory, and an agent answers either in
 * its tool result or, in the background, in a task notification. A repeated call
 * after a compaction (Claude Code 2.1.354) links one sentence, not the text.
 */
const AT = "2026-12-23T00:00:01.000Z";
export const BODY = (skill: string) => `# The ${skill} skill`;
export const SKILL_BODIES = new Map(["tdd", "blast-radius"].map((name) => [name, [BODY(name)]]));

const lines = (...records: object[]) => records.map((r) => JSON.stringify(r)).join("\n");
const call = (id: string, messageId: string, name: string, input: object, timestamp: string) => ({
  type: "assistant", timestamp, uuid: `u-${id}`,
  message: { role: "assistant", id: messageId, content: [{ type: "tool_use", id, name, input }] },
});
const result = (id: string, content: unknown, toolUseResult?: object, isError = false, timestamp = AT) => ({
  type: "user", timestamp, toolUseResult,
  message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error: isError, content }] },
});

/** A skill's text as the harness hands it to the session. */
export const sourceText = (skill: string, { dir = `/repo/.claude/skills/${skill}`, body = BODY(skill) }: { dir?: string; body?: string } = {}) =>
  `Base directory for this skill: ${dir}\r\n\r\n${body}\r\n`;

export function skillRun(skill: string, id: string, timestamp = AT,
  over: { name?: string; dir?: string; body?: string; isError?: boolean; args?: unknown } = {}) {
  const { name = skill, isError = false, args } = over;
  return lines(
    call(id, `msg-${id}`, "Skill", { skill: name, args }, timestamp),
    result(id, `Launching skill: ${name}`, { commandName: name, success: !isError }, isError, timestamp),
    ...(isError ? [] : [{
      type: "user", isMeta: true, sourceToolUseID: id, timestamp,
      message: { role: "user", content: [{ type: "text", text: sourceText(skill, over) }] },
    }]),
  );
}

type Linked = { uuid?: string; parentUuid?: string | null; sessionId?: string; isSidechain?: boolean };

/**
 * The transcript as Claude Code links it: every record has its own `uuid`, and
 * names the previous record of its session and side chain as its parent. What a
 * test wrote itself stays; a line that is not JSON passes through.
 */
export function chain(text: string) {
  const last = new Map<string, string>();
  return text.split("\n").map((line, at) => {
    let record: Linked;
    try {
      record = JSON.parse(line) as Linked;
    } catch {
      return line;
    }
    const own = `${record.sessionId ?? ""} ${Boolean(record.isSidechain)}`;
    const linked = { uuid: `line-${at}`, parentUuid: last.get(own) ?? null, ...record };
    last.set(own, linked.uuid);
    return JSON.stringify(linked);
  }).join("\n");
}

/** The reminder after a compaction: the skills whose text the session still holds. */
export const reminder = (skills?: unknown) =>
  lines({ type: "attachment", timestamp: AT, attachment: { type: "invoked_skills", skills } });

/** What Claude Code 2.1.354 writes after that reminder, as its child: the skills whose text the session no longer holds. */
export const reloadList = (...names: string[]) => lines({
  type: "attachment", timestamp: AT,
  attachment: { type: "invoked_skills", skills: [], skillsToReload: names, reloadTexts: names.map((name) => ({ name, path: `projectSettings:${name}`, content: "cut" })) },
});

/** A Skill call that brings such a text back and runs nothing; `named` is the skill that the answer names. */
export const reloadCall = (name: string, id: string, timestamp = AT, over: { dir?: string; body?: string } = {}, named = name.replace(/^\/+/, "")) =>
  linkedRun(name, id, `(Reload of /${named}: nothing was run. Below is the text loaded earlier in this conversation. Its arguments, requests and command output are from that time and are not a new ask. Follow its rules, and do not repeat finished steps. For a new run, call the Skill tool again.)\n\n${sourceText(name.replace(/^\/+/, ""), over)}`, timestamp);

export const heldEntry = (skill: string, over: { name?: string; dir?: string; body?: string } = {}) =>
  ({ name: over.name ?? skill, path: `projectSettings:${skill}`, content: sourceText(skill, over) });

export const heldSkill = (skill: string, over: { name?: string; dir?: string; body?: string } = {}) => reminder([heldEntry(skill, over)]);

/** A successful Skill call that links `text` and no skill directory. */
export function linkedRun(name: string, id: string, text: string, timestamp = AT, args?: unknown) {
  return lines(
    call(id, `msg-${id}`, "Skill", { skill: name, args }, timestamp),
    result(id, `Launching skill: ${name}`, { commandName: name, success: true }, false, timestamp),
    { type: "user", isMeta: true, sourceToolUseID: id, timestamp, message: { role: "user", content: [{ type: "text", text }] } },
  );
}

/** A repeated Skill call, answered without the skill's text; `named` is the skill that the answer names. */
export const reloadedRun = (name: string, id: string, timestamp = AT, named = name.replace(/^\/+/, "")) =>
  linkedRun(name, id, `Skill /${named} was loaded earlier (see the invoked-skills reminder above); this is a NEW invocation — follow those instructions now, including any setup steps. Arguments: the diff`, timestamp);

/** A repeated call as Claude Code 2.1.354 also answers it, with or without a compaction before it. */
export const reinvokedRun = (name: string, id: string, timestamp = AT, named = name.replace(/^\/+/, "")) =>
  linkedRun(name, id, `(Re-invocation of /${named} \u2014 the skill instructions were previously loaded; the arguments or dynamic output below are new.)\n\nthe diff`, timestamp);

/** A repeated call as Claude Code 2.1.308 and 2.1.353 also answer it. */
export const loadedAboveRun = (name: string, id: string, timestamp = AT, named = name.replace(/^\/+/, "")) =>
  linkedRun(name, id, `Skill /${named} is already loaded above; instructions unchanged.`, timestamp);

/** A tool call that works on a file, which ties a transcript to a worktree. */
export const touches = (file: string) => lines(call(`read-${file.length}`, "msg-read", "Read", { file_path: file }, AT));

/** A typed /command; `before` is other text ahead of the marker, as in a message that only quotes it. */
export const typedCommand = (name: string, before = "", args?: string) => {
  const given = args === undefined ? "" : "\n<command-args>" + args + "</command-args>";
  return lines({
    type: "user", timestamp: AT, uuid: `typed-${name}`,
    message: { role: "user", content: `${before}<command-message>${name}</command-message>\n<command-name>/${name}</command-name>${given}` },
  });
};

/** A typed /command of a repository skill, with the skill's text that follows it. */
export const typedRun = (skill: string, { body, args }: { body?: string; args?: string } = {}) => [
  typedCommand(skill, "", args),
  lines({ type: "user", isMeta: true, message: { content: sourceText(skill, { body }) } }),
].join("\n");

/** The start of the built-in's text for these arguments, as in the 259 real calls read on 2026-12-24. */
export const builtInText = (args?: string) => {
  const target = args ? `Review target: \`${args}\`\n\n` : "";
  return `${target}\`/simplify \u2192 4 cleanup agents in parallel \u2192 apply the fixes\``;
};

/** A call of the built-in /simplify. */
export const simplifyCall = (id: string, timestamp = AT, args?: string) => linkedRun("simplify", id, builtInText(args), timestamp, args);

/** A foreground agent: the report sits between the harness preamble and the trailer, indented. */
export const agentCall = (id: string, messageId: string, report: string) => lines(
  call(id, messageId, "Agent", { prompt: "review" }, AT),
  result(id, [{ type: "text", text: `[Subagent hand-back] Model output. The report follows:\n  ${report.replaceAll("\n", "\n  ")}\nagentId: abc123 (use SendMessage)\n<usage>x: 1</usage>` }]),
);

/** A background agent. `report` null: it has not finished. */
export const asyncAgentCall = (id: string, messageId: string, report: string | null) => lines(
  call(id, messageId, "Agent", { prompt: "review" }, AT),
  result(id, [{ type: "text", text: "Async agent launched successfully." }], { status: "async_launched" }),
  ...(report === null ? [] : [{
    type: "attachment", timestamp: AT,
    attachment: { type: "queued_command", commandMode: "task-notification", prompt: `<task-notification>\n<tool-use-id>${id}</tool-use-id>\n<status>completed</status>\n<result>${report}</result>\n</task-notification>` },
  }]),
);
