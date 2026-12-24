/**
 * Writes the "### Skill record" block of a PR body from Claude Code session
 * transcripts, so nobody types which skills ran (SCRUM-1151). Run it in the
 * worktree of the change:
 *
 *   node scripts/skillEnforcement/skillRecord.mjs [--session <id>]... [--branch <name>] [--write <body file>]
 *   node scripts/skillEnforcement/skillRecord.mjs --verify --body <body file> [--branch <name>]
 *
 * Exit codes: 0 done or verified, 1 refused or different, 2 not verified (a
 * transcript, the branch or the worktree list is missing here).
 *
 * The transcript format is internal to Claude Code and changes between
 * versions (https://code.claude.com/docs/en/sessions), so a shape this script
 * does not know stops it. It never prints a partial record.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normSkill } from "./policy.mjs";
import { readRecord, SECTION } from "./prSkillEvidence.mjs";
import { RECORD_END, RECORD_START, parseRecord, renderRecord } from "./skillRecordFormat.mjs";
import { linesOf } from "./transcriptLines.mjs";
import { resolveTrustedGitExecutable } from "../trustedGit.mjs";

const SOURCE_RECORD = /^Base directory for this skill: ([^\n]+)\n/;
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REPORT_LIMIT = 20_000;
const SECRETS = [
  /\b(?:gh[pousr]_|github_pat_)\w{20,}/,
  /\b(?:sk|pk|rk|whsec)[-_](?:(?:live|test|proj|ant)[-_])?[A-Za-z0-9_-]{16,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[abprs]-[\w-]{10,}/,
  /\beyJ[\w-]{8,}\.eyJ[\w-]{8,}\./,
  /\bre_[A-Za-z0-9]{6,}_?[A-Za-z0-9]{16,}/,
  // Convex: a deploy key names its deployment or team and project; a self-hosted admin key is "name|token".
  /\b(?:prod|dev|preview|project):[\w.-]+(?::[\w.-]+)*\|[\w+/=-]{20,}/,
  // No "/", at least one digit and not a commit id or a value labelled SHA256, so that a path, a name or a table cell is not taken for a token.
  /\b[\w-]{3,}\|(?![0-9a-f]{40}(?![\w+=/-]))(?!(?<=(?<![^\s|])[Ss][Hh][Aa]-?256\|)[0-9a-f]{64}(?![\w+=/-]))(?=[\w+=-]*\d)[\w+=-]{32,}(?![\w+=/-])/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

class Refusal extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}
const unknown = (field) => new Refusal(`Unknown transcript shape: "${field}" is missing or has another form. No record was made.`);

export const secretIn = (text) => SECRETS.some((pattern) => pattern.test(text));

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
/** A folder in either slash style, any letter case. */
const folderPattern = (folder) => new RegExp(folder.split(/[\\/]+/).map(escapeRegExp).join(String.raw`[\\/]+`), "gi");

/** Removes what names this machine or a person, and keeps the text from closing anything in the PR body. */
export function redact(text, { home, worktrees, username }) {
  let out = String(text).replaceAll("\r", "").replaceAll("<!--", "<! --");
  for (const tree of [...worktrees].sort((a, b) => b.length - a.length)) out = out.replace(folderPattern(tree), "<worktree>");
  out = out.replace(folderPattern(home), "~");
  // Anyone's home folder, in any of its spellings, then this machine's user name wherever it stands as a word.
  out = out.replace(/(?:\b[a-z]:[\\/]+|(?<![\w.~])(?:\/[a-z])?\/)(?:Users|home)[\\/]+[^\\/\s"'`<>|:*?]+/gi, "~");
  // A name of digits alone stays: as a word it is a line number far more often than a person.
  if (/\D/.test(username ?? "")) out = out.replace(new RegExp(String.raw`(?<![A-Za-z0-9_])${escapeRegExp(username)}(?![A-Za-z0-9_])`, "gi"), "<user>");
  return out.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "<redacted>");
}

function contentOf(record) {
  const content = record.message?.content;
  if (typeof content === "string") return [{ type: "text", text: content }];
  return Array.isArray(content) ? content : [];
}

/** The records that carry the conversation: user and assistant messages, and queued notifications. */
export function readRecords(lines) {
  const records = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue; // a line still being written
    }
    if (["user", "assistant", "attachment"].includes(record.type)) records.push(record);
  }
  return records;
}

const textOf = (blocks) => (typeof blocks === "string" ? blocks : (blocks ?? []).filter((b) => b?.type === "text").map((b) => b.text).join("\n"));
const blocksOf = (records, type) =>
  records.flatMap((record, at) => (record.type === type ? contentOf(record).map((block) => ({ record, at, block })) : []));

/** A foreground agent's report without the harness preamble, indentation and trailer. */
function foregroundReport(text) {
  let body = text;
  if (body.startsWith("[Subagent hand-back]")) {
    const marker = "The report follows:\n";
    const at = body.indexOf(marker);
    if (at < 0) throw unknown("Agent tool_result hand-back");
    body = body.slice(at + marker.length).replace(/^ {2}/gm, "");
  }
  const trailer = body.lastIndexOf("\nagentId: ");
  return (trailer < 0 ? body : body.slice(0, trailer)).trim();
}

/** A background agent's report, from the notification that names its call; null when it did not complete. */
function notifiedReport(records, id) {
  for (const record of records) {
    const text = record.type === "attachment" ? record.attachment?.prompt : textOf(record.message?.content);
    if (typeof text !== "string" || !text.startsWith("<task-notification>") || !text.includes(`<tool-use-id>${id}</tool-use-id>`)) continue;
    if (!text.includes("<status>completed</status>")) return null;
    return text.match(/<result>([\s\S]*)<\/result>/)?.[1].trim() ?? null;
  }
  return null;
}

function agentReport(records, results, id) {
  const found = results.get(id);
  if (!found || found.block.is_error) return null;
  const text = textOf(found.block.content);
  if (found.record.toolUseResult?.status === "async_launched" || text.startsWith("Async agent launched")) {
    return notifiedReport(records, id);
  }
  return foregroundReport(text) || null;
}

/** Someone's next message or typed command, not a user record that the harness wrote itself. */
const isNextRequest = (record) => {
  if (record.type !== "user" || record.isMeta || record.isCompactSummary) return false;
  const text = textOf(record.message?.content).trim();
  return text !== "" && !/^<(?:task-notification|system-reminder|local-command-)/.test(text);
};

/** The reports of the agents started first after /simplify, before any other skill or request; null unless every one answered. */
function simplifyReports({ records, calls, results }, start, index) {
  const at = records.indexOf(start.record);
  const request = records.findIndex((r, i) => i > at && isNextRequest(r));
  const later = calls.slice(index + 1);
  const stop = later.findIndex((c) => c.block.name === "Skill" || (request >= 0 && c.at > request));
  const agents = (stop < 0 ? later : later.slice(0, stop)).filter((c) => c.block.name === "Agent");
  if (agents.length === 0) return null;
  const turn = (c) => c.record.message?.id ?? c.record.requestId;
  if (!turn(agents[0])) throw unknown("assistant message.id");
  const reports = agents.filter((c) => turn(c) === turn(agents[0])).map((c) => agentReport(records, results, c.block.id));
  return reports.every(Boolean) ? reports : null;
}

/** Skill runs started by a Skill call, and typed /commands. */
function skillStarts(records) {
  const calls = blocksOf(records, "assistant").filter((c) => c.block.type === "tool_use");
  const typed = records.flatMap((record) => {
    if (record.type !== "user" || record.isMeta) return [];
    // Only a command message itself; a message that merely quotes the marker ran nothing.
    const text = textOf(record.message?.content);
    const name = text.match(/^\s*(?:<command-message>[^<]*<\/command-message>\s*)?<command-name>\/?([^<\s]+)<\/command-name>/)?.[1];
    if (!name) return [];
    const args = text.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1];
    return [{ name, args, id: record.uuid, record, typed: true }];
  });
  const called = calls.map((c, index) => ({ c, index })).filter(({ c }) => c.block.name === "Skill").map(({ c, index }) => {
    const name = c.block.input?.skill;
    if (typeof name !== "string" || !c.block.id) throw unknown("tool_use input.skill");
    return { name, args: c.block.input.args, id: c.block.id, record: c.record, index };
  });
  return { calls, starts: [...called, ...typed] };
}

/** What a repeated Skill call can link instead of the skill's text (Claude Code 2.1.308 to 2.1.354). The second form follows a compaction. */
const repeatNotes = (name) => [
  `Skill /${normSkill(name)} is already loaded above; instructions unchanged.`,
  `Skill /${normSkill(name)} was loaded earlier (see the invoked-skills reminder above); this is a NEW invocation — follow those instructions now, including any setup steps.`,
  `(Re-invocation of /${normSkill(name)} \u2014 the skill instructions were previously loaded; the arguments or dynamic output below are new.)`,
];
const isRepeatNote = (text, name) => repeatNotes(name).some((note) => text.startsWith(note));

/** The text of a record whose content is one string or one text part, or undefined. */
const onlyText = ({ message: { content } = {} }) => (Array.isArray(content) && content.length !== 1 ? undefined : textOf(content));

/** The directory and text of a loaded skill, or undefined: the text of a built-in command names no directory. */
function parseSource(content) {
  const text = textOf(content).replaceAll("\r", "");
  const header = text.match(SOURCE_RECORD);
  return header ? { dir: header[1].trim().replaceAll("\\", "/"), body: text.slice(header[0].length).trim() } : undefined;
}

/** The records that the harness adds for a start: the two after a typed command, or those that name the Skill call. */
function linkedTo(records, start) {
  const at = records.indexOf(start.record);
  return start.typed ? records.slice(at + 1, at + 3) : records.filter((r) => r.sourceToolUseID === start.id);
}

/** The source that the start itself loaded, with the record that carries it, or undefined. */
const loadOf = (records, start) =>
  linkedTo(records, start).filter((r) => r.type === "user")
    .map((record) => ({ start, record, source: parseSource(record.message?.content) })).find((load) => load.source);

const isRepeat = (records, start) => linkedTo(records, start).some((r) => isRepeatNote(textOf(r.message?.content), start.name));

/** True when a text starts as all 259 built-in /simplify texts read on 2026-12-24 did: the call's exact arguments, then the marker. */
function isBuiltInSimplify(text, args) {
  const target = args ? `Review target: \`${args}\`\n\n` : "";
  return text.replaceAll("\r", "").startsWith(`${target}\`/simplify \u2192 `.replaceAll("\r", ""));
}

/** The built-in /simplify's text that a first call linked. Only the first linked text decides: after an unknown one, a later text can be a copy's. */
function builtInLoadOf(records, start) {
  if (normSkill(start.name) !== "simplify" || isRepeat(records, start)) return undefined;
  const record = linkedTo(records, start).find((r) => r.type === "user");
  return record?.isMeta && isBuiltInSimplify(textOf(record.message?.content), start.args) ? { start, record, source: undefined } : undefined;
}

/** True for a typed command, and for a Skill call that has a result without an error. */
function succeeded(start, results) {
  const result = results.get(start.id);
  return start.typed || Boolean(result && !result.block.is_error);
}

/** What Claude Code 2.1.354 puts before a text that a compaction dropped and that a Skill call brings back. */
const reloadNote = (name) =>
  `(Reload of /${normSkill(name)}: nothing was run. Below is the text loaded earlier in this conversation. Its arguments, requests and command output are from that time and are not a new ask. Follow its rules, and do not repeat finished steps. For a new run, call the Skill tool again.)\n\n`;

/** The text that a reload brought back, with the record that carries it, or undefined when the start is not a reload. */
function reloadOf(records, start) {
  const note = reloadNote(start.name);
  const record = linkedTo(records, start).find((r) => r.type === "user" && sameChain(r, start.record) && textOf(r.message?.content).startsWith(note));
  return record && { start, record, source: parseSource(textOf(record.message.content).slice(note.length)) ?? null };
}

/** True for the form of all 266 repeated calls read on 2026-12-24: a result that names the skill, a note of one text, then at most the built-in's text. */
function isPlainRepeat(records, start, results) {
  const [note, second, ...more] = linkedTo(records, start).map((r) => (r.type === "user" && sameChain(r, start.record) && onlyText(r)) || "");
  return results.get(start.id)?.block.content === `Launching skill: ${start.name}` && isRepeatNote(note ?? "", start.name) &&
    !/^\s*\(\s*reload\s+of\b/im.test(note) && more.length === 0 && (second === undefined || isBuiltInSimplify(second, start.args));
}

/** True when both records belong to the same session, and both or neither to a side chain. */
const sameChain = (a, b) => a.sessionId === b.sessionId && Boolean(a.isSidechain) === Boolean(b.isSidechain);
const isReminder = (record) => record?.type === "attachment" && record.attachment?.type === "invoked_skills";
const isReloadList = ({ attachment: { skills, skillsToReload: names } }) => Array.isArray(skills) && skills.length === 0 &&
  Array.isArray(names) && names.length > 0 && names.every((name) => typeof name === "string" && /^\/?[^\s/]\S*$/.test(name));

/**
 * The place of the reminder that decides on this skill, or -1. A list of skills to reload holds no text. When it does not
 * name the skill and its parent is the reminder just before it, that reminder decides. No other record may have the parent's
 * id, and the parent's own parent may not come after it.
 */
function reminderFor(records, name) {
  const at = records.findLastIndex(isReminder);
  const last = records[at];
  if (at < 0 || !isReloadList(last) || last.attachment.skillsToReload.some((n) => normSkill(n).toLowerCase() === name.toLowerCase())) return at;
  const before = records.slice(0, at).findLastIndex(isReminder);
  const parent = records[before];
  const clash = (r, i) => i !== before && r.uuid && (r.uuid === parent.uuid || (i > before && r.uuid === parent.parentUuid));
  return parent?.uuid && parent.uuid === last.parentUuid && !records.some(clash) ? before : at;
}

/**
 * The text of a repeated call's skill that the session still held, read from the records of the call's own chain only.
 * The last text of that skill that arrived since the latest invoked-skills reminder, or since the start of a transcript
 * without one, decides, and it stops when that text's call failed or has no result, or when a reload names no directory.
 * Without such a text it stops unless a reminder has one text for the skill. A listed text without a directory must be the built-in's.
 */
function heldSourceOf(records, start, results) {
  const name = normSkill(start.name);
  const before = records.slice(0, records.indexOf(start.record)).filter((r) => sameChain(r, start.record));
  const at = reminderFor(before, name);
  const newer = before.slice(at + 1);
  const last = skillStarts(newer).starts.filter((s) => normSkill(s.name) === name)
    .map((s) => loadOf(newer, s) ?? reloadOf(newer, s) ?? builtInLoadOf(newer, s)).filter(Boolean)
    .sort((a, b) => newer.indexOf(a.record) - newer.indexOf(b.record)).at(-1);
  if (last && (last.source === null || !succeeded(last.start, results))) throw unknown("user sourceToolUseID");
  if (last) return last.source;
  const listed = before[at]?.attachment.skills;
  const [held, ...others] = Array.isArray(listed) ? listed.filter((s) => typeof s?.name === "string" && normSkill(s.name) === name) : [];
  const source = typeof held?.content === "string" && held.content.trim() ? parseSource(held.content) : null;
  if (source === null || others.length > 0 || (!source && held.path !== `bundled:${name}`)) throw unknown("user sourceToolUseID");
  return source;
}

/**
 * What a run is judged by: the source it loaded, or for a repeated Skill call the text the session still held.
 * Undefined for the built-in /simplify and for a typed command without a source. Stops on a Skill call that links neither.
 */
function sourceOf(records, start, results) {
  const loaded = loadOf(records, start)?.source;
  if (loaded || start.typed) return loaded;
  if (isPlainRepeat(records, start, results)) return heldSourceOf(records, start, results);
  if (builtInLoadOf(records, start)) return undefined;
  throw unknown("user sourceToolUseID");
}

/** True when the run loaded this repository's text of the skill, from a `.claude/skills` folder that is not personal. */
function loadedRepositorySkill(source, name, texts, personalDirs) {
  const dir = source.dir.toLowerCase().replace(/\/$/, "");
  const personal = personalDirs.some((p) => dir.startsWith(`${p.replaceAll("\\", "/").toLowerCase()}/`));
  // Nothing may follow the skill's text but the arguments that the harness appends.
  return !personal && dir.endsWith(`/.claude/skills/${name.toLowerCase()}`) &&
    texts.some((t) => source.body.startsWith(t) && /^(?:$|\n+ARGUMENTS: )/.test(source.body.slice(t.length)));
}

/** One qualifying run per start, or null. */
function runOf(start, context) {
  const { records, calls, results, skillBodies, personalDirs } = context;
  const name = normSkill(start.name).split(":").pop();
  const isSimplify = normSkill(start.name) === "simplify";
  if (!isSimplify && !skillBodies.has(name)) return null;
  if (!succeeded(start, results)) return null;
  if (reloadOf(records, start)) return null; // A reload runs nothing.
  const source = sourceOf(records, start, results);
  if (isSimplify) {
    // A copy of /simplify names its folder as the source; the built-in has none.
    if (source) return null;
    // For a typed command, the reports belong to the calls after the last call that precedes it.
    const at = records.indexOf(start.record);
    const index = start.typed ? calls.findLastIndex((c) => c.at < at) : start.index;
    const reports = simplifyReports(context, start, index);
    return { skill: "simplify", reports, unanswered: !reports };
  }
  return source && loadedRepositorySkill(source, name, skillBodies.get(name), personalDirs) ? { skill: name } : null;
}

/** Where a folder name ends. A full stop that ends a sentence also ends the name. */
const NAME_END = String.raw`(?![\w-]|\.\w)`;

/** The folder as a whole path segment: "auto-x" is not "auto-x-2", nor a longer name in `names` such as "auto-x two". */
function segmentOf(folder, names) {
  const longer = names.filter((name) => name.length > folder.length && name.toLowerCase().startsWith(folder.toLowerCase()))
    .map((name) => `(?!${escapeRegExp(name.slice(folder.length))}${NAME_END})`);
  return new RegExp(String.raw`[\\/]${escapeRegExp(folder)}${NAME_END}${longer.join("")}`, "i");
}

/**
 * Every qualifying run in one transcript at or after `notBefore`; none when `folder` is given and no tool call names it.
 * A run whose arguments name another of the `worktrees` and not `folder` is not one; `namesFolder` marks arguments that name `folder`.
 */
function runsIn({ session, agent, records }, { skillBodies, personalDirs, notBefore, folder, worktrees = [] }) {
  const { calls, starts } = skillStarts(records);
  // path.win32 accepts both separators on every system.
  const names = worktrees.map((tree) => path.win32.basename(tree)).filter(Boolean);
  const named = folder && segmentOf(folder, names);
  if (named && !calls.some((c) => named.test(JSON.stringify(c.block.input ?? {})))) return [];
  const others = named ? names.filter((name) => name.toLowerCase() !== folder.toLowerCase()).map((name) => segmentOf(name, names)) : [];
  const results = new Map(blocksOf(records, "user").filter((r) => r.block.type === "tool_result").map((r) => [r.block.tool_use_id, r]));
  const context = { records, calls, results, skillBodies, personalDirs };
  return starts.flatMap((start) => {
    // A run for another worktree, or from before the branch, is not this change's, so its form is not judged.
    const args = typeof start.args === "string" ? start.args : "";
    const namesFolder = Boolean(named && named.test(args));
    if (!namesFolder && others.some((other) => other.test(args))) return [];
    const time = start.record.timestamp;
    if (!Number.isFinite(Date.parse(time))) throw unknown("timestamp");
    if (Date.parse(time) < notBefore) return [];
    const found = runOf(start, context);
    return found ? [{ ...found, namesFolder, session, agent, call: start.id, time }] : [];
  });
}

/** Every qualifying run of the branch, oldest first. */
function qualifyingRuns({ transcripts, ...rules }) {
  return transcripts.flatMap((t) => runsIn(t, rules)).sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}

const lineOf = ({ skill, session, agent, call, time }) => ({ skill, session, agent, call, time });

/**
 * One run of each skill, and the /simplify reports: the earliest answered run among those whose arguments name the folder,
 * or, when no run's arguments do, the earliest answered run.
 * @returns {{lines: {skill:string, session:string, agent:string, call:string, time:string}[], reports: string[], unanswered: boolean}}
 */
export function buildRecord(input) {
  const runs = qualifyingRuns(input);
  const taken = new Map();
  let unanswered = false;
  for (const skill of new Set(runs.map((r) => r.skill))) {
    const all = runs.filter((r) => r.skill === skill);
    const named = all.filter((r) => r.namesFolder);
    const first = (named.length > 0 ? named : all).find((r) => !r.unanswered);
    // Only /simplify can be unanswered.
    if (first) taken.set(skill, first);
    else unanswered = true;
  }
  return {
    lines: [...taken.values()].map(lineOf),
    reports: taken.get("simplify")?.reports ?? [],
    unanswered,
  };
}

/**
 * The session's own transcript, if this project folder has one. Any other error stands: a transcript that is there but
 * cannot be read may hold a run that the record must show.
 */
function sessionRecords(file) {
  try {
    return [readRecords(linesOf(file))];
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes(error.code)) return [];
    throw error;
  }
}

/** The session's own file and its subagents' files, found by id in any project folder and read at once. */
function findTranscripts(configDir, session) {
  if (!SESSION_ID.test(session)) throw new Refusal(`"${session}" is not a session id.`);
  const projects = path.join(configDir, "projects");
  const found = [];
  for (const folder of existsSync(projects) ? readdirSync(projects) : []) {
    const own = sessionRecords(path.join(projects, folder, `${session}.jsonl`));
    found.push(...own.map((records) => ({ session, agent: "-", records })));
    const agents = path.join(projects, folder, session, "subagents");
    for (const name of existsSync(agents) ? readdirSync(agents, { recursive: true }) : []) {
      const agent = path.basename(name).match(/^agent-([\w-]+)\.jsonl$/)?.[1];
      if (agent) found.push({ session, agent, records: readRecords(linesOf(path.join(agents, name))) });
    }
  }
  return found;
}

const withoutFrontmatter = (text) => text.replaceAll("\r", "").replace(/^---\n[\s\S]*?\n---\n/, "").trim();

/** name -> the texts of that skill that count: origin/main's and the recorded commit's. */
function repositorySkills(git, refs) {
  const bodies = new Map();
  for (const ref of refs) {
    for (const entry of git("ls-tree", "-d", "--name-only", ref, ".claude/skills/").split("\n").filter(Boolean)) {
      const name = entry.split("/").pop();
      const text = withoutFrontmatter(git("show", `${ref}:.claude/skills/${name}/SKILL.md`));
      if (text) bodies.set(name, [...(bodies.get(name) ?? []), text]);
    }
  }
  return bodies;
}

/** When the branch got its first own reflog entry: nothing done before that belongs to this change. */
function branchStart(git, branch) {
  // A detached HEAD's reflog reaches back over other work, so it is not a branch.
  if (branch === "HEAD") throw new Refusal("No branch is checked out: pass --branch <name>.", 2);
  let entries = "";
  try {
    entries = git("reflog", "show", "--date=unix", "--format=%gd", branch);
  } catch {
    // git does not know the branch here; the check below says so
  }
  const oldest = entries.split("\n").filter(Boolean).at(-1);
  const seconds = Number(oldest?.match(/@\{(\d+)\}$/)?.[1]);
  if (!Number.isFinite(seconds)) throw new Refusal(`Branch ${branch} has no reflog here, so its start is unknown.`, 2);
  return seconds * 1000;
}

/** A report set over the limit keeps each report's first paragraph. */
const shortened = (reports) =>
  reports.join("").length <= REPORT_LIMIT ? reports : reports.map((r) => `${r.split("\n\n")[0].slice(0, 2000)}\n(shortened)`);

/** What the transcripts of these sessions are judged against. */
function evidenceOf(sessions, { branch, generatedAt }, io) {
  const transcripts = sessions.flatMap((session) => {
    const found = findTranscripts(io.configDir, session);
    if (found.length === 0) throw new Refusal(`No transcript of session ${session} on this machine.`, 2);
    return found;
  });
  try {
    io.git("cat-file", "-e", `${generatedAt}^{commit}`);
  } catch {
    throw new Refusal(`Commit ${generatedAt} is not in this repository here.`, 2);
  }
  return {
    transcripts,
    skillBodies: repositorySkills(io.git, [generatedAt, "origin/main"]),
    personalDirs: [`${io.home}/.claude`, io.configDir],
    notBefore: branchStart(io.git, branch),
    worktrees: worktreesOf(io.git),
  };
}

/** This repository's worktrees. Git always lists at least one, so an empty list was not read and would exclude no run. */
function worktreesOf(git) {
  const trees = git("worktree", "list", "--porcelain").split("\n").filter((l) => l.startsWith("worktree ")).map((l) => l.slice("worktree ".length).trim());
  if (trees.length === 0) throw new Refusal("git worktree list names no worktree.", 2);
  return trees;
}

/** Reports as they are published: redacted, shortened when long, and refused when one holds a key. */
function publishable(reports, io) {
  const worktrees = worktreesOf(io.git);
  const redacted = reports.map((r) => redact(r, { home: io.home, worktrees, username: io.username }));
  // Before shortening and before redaction too: a cut key, or one whose name was redacted, is no longer recognised.
  if ([...reports, ...redacted].some(secretIn)) throw new Refusal("A /simplify report holds a key-like string. Nothing was printed.");
  return shortened(redacted);
}

/** The rendered record of the change in this worktree. */
function generate(sessions, at, io) {
  const folder = path.basename(io.git("rev-parse", "--show-toplevel").trim());
  const { lines, reports, unanswered } = buildRecord({ ...evidenceOf(sessions, at, io), folder });
  if (unanswered) throw new Refusal("/simplify ran, but its agents' reports are not all in the transcript.");
  if (lines.length === 0) throw new Refusal(`No skill run for ${folder} since branch ${at.branch} was created.`);
  return renderRecord({ generatedAt: at.generatedAt, folder, lines, reports: publishable(reports, io) });
}

/** The body with its record replaced, or added under "## Skill evidence". Only the lines of the block change. */
function withRecord(body, record) {
  const all = body.split("\n");
  const start = all.findIndex((l) => l.trim() === RECORD_START);
  if (start >= 0) {
    const read = readRecord(body);
    if (!read.record) throw new Refusal(`${read.problem}\nThe body was not changed.`);
    const end = all.findIndex((l, i) => i > start && l.trim() === RECORD_END);
    return [...all.slice(0, start), record, ...all.slice(end + 1)].join("\n");
  }
  const at = body.indexOf(SECTION);
  if (at < 0) return `${body.trimEnd()}\n\n${SECTION}\n\n${record}\n`;
  return `${body.slice(0, at + SECTION.length)}\n\n${record}\n${body.slice(at + SECTION.length)}`;
}

function verify(body, branch, io) {
  const { record: claimed, problem } = readRecord(body);
  if (!claimed) throw new Refusal(problem);
  if (!claimed.generatedAt || !claimed.folder) throw new Refusal("The record names no generated-at commit or no worktree.");
  const simplify = claimed.lines.find((l) => l.skill === "simplify");
  if (!simplify) throw new Refusal("skill record DIFFERS\nthe record has no simplify line");
  const sessions = [...new Set(claimed.lines.map((l) => l.session))];
  const at = { branch, generatedAt: claimed.generatedAt };
  // Every claimed line has to be a real run, under the writer's folder rule; it need not be the earliest one.
  // A /simplify whose agents never answered is not evidence: it would let any report text pass.
  const runs = qualifyingRuns({ ...evidenceOf(sessions, at, io), folder: claimed.folder }).filter((r) => !r.unanswered);
  const key = (l) => Object.values(lineOf(l)).join(" | ");
  const real = new Map(runs.map((r) => [key(r), r]));
  const differences = claimed.lines.map(key).filter((k) => !real.has(k)).map((k) => `not in the transcripts: ${k}`);
  differences.push(...claimed.unread.map((l) => `unreadable line: ${l}`));
  const reports = real.get(key(simplify))?.reports;
  if (reports) {
    const expected = parseRecord(renderRecord({ ...at, folder: claimed.folder, lines: [], reports: publishable(reports, io) })).report;
    if (claimed.report !== expected) differences.push("the /simplify report text is not the text in the transcripts");
  }
  if (differences.length > 0) throw new Refusal(["skill record DIFFERS", ...differences].join("\n"));
  return `skill record verified: ${claimed.lines.length} lines`;
}

/** A body file that does not exist yet is empty; any other read error stands. */
function readOrEmpty(file) {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
}

function parseArgs(argv) {
  const options = { sessions: [] };
  for (let i = 0; i < argv.length; i++) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (flag === "--verify") options.verify = true;
    else if (["--session", "--branch", "--write", "--body"].includes(flag) && value) {
      if (flag === "--session") options.sessions.push(value);
      else options[flag.slice(2)] = value;
      i++;
    } else throw new Refusal(`Unknown or incomplete argument: ${flag}`);
  }
  return options;
}

export function run(argv, io) {
  try {
    const options = parseArgs(argv);
    const branch = options.branch ?? io.git("rev-parse", "--abbrev-ref", "HEAD").trim();
    if (options.verify) {
      if (!options.body) throw new Refusal("--verify needs --body <file>.");
      io.log(verify(readFileSync(options.body, "utf8"), branch, io));
      return 0;
    }
    const sessions = options.sessions.length > 0 ? options.sessions : [io.sessionId].filter(Boolean);
    if (sessions.length === 0) throw new Refusal("No session: pass --session <id>.");
    const record = generate(sessions, { branch, generatedAt: io.git("rev-parse", branch).trim() }, io);
    if (options.write) writeFileSync(options.write, withRecord(readOrEmpty(options.write), record));
    io.log(record);
    return 0;
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    io.log(error.message);
    return error.exitCode;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const git = resolveTrustedGitExecutable();
  process.exitCode = run(process.argv.slice(2), {
    git: (...args) => execFileSync(git, args, { encoding: "utf8", maxBuffer: 1 << 26 }),
    configDir: process.env.CLAUDE_CONFIG_DIR ?? path.join(homedir(), ".claude"),
    home: homedir(),
    username: userInfo().username,
    sessionId: process.env.CLAUDE_CODE_SESSION_ID,
    log: (text) => console.log(text),
  });
}
