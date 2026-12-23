/**
 * The "### Skill record" block of a PR body (SCRUM-1151): how skillRecord.mjs
 * writes it and how the skill-evidence check judges it. CI cannot read local
 * transcripts, so this checks form, coverage and order. Only `--verify` on the
 * machine that holds the transcripts proves the lines are true. See
 * docs/adr/2026-12-23-scrum1151-generated-skill-record.md.
 */

/**
 * A PR opened from this time on must carry the record; an older one keeps the
 * typed fields.
 */
export const RECORD_REQUIRED_FROM = "2026-12-23T12:00:00Z";

export const RECORD_START = "### Skill record";
export const RECORD_END = "End of skill record";
const COMMAND = "node scripts/skillEnforcement/skillRecord.mjs --write <body file>";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const LINE = new RegExp(
  String.raw`^- ([\w-]+) \| session (${UUID}) \| agent ([\w-]+) \| call ([\w-]+) \| (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z)$`,
);
// Report lines are an indented code block that starts with a bar, so report text can never be read as a heading,
// a fence or a field of the section, and an @name in it notifies nobody.
const QUOTE = "    |";

export function renderRecord({ generatedAt, folder, lines, reports }) {
  const quoted = reports.map((report) => report.split("\n").map((text) => `${QUOTE} ${text}`.trimEnd()).join("\n"));
  return [
    RECORD_START,
    "",
    `generated-at: ${generatedAt}`,
    `worktree: ${folder}`,
    "",
    ...lines.map((l) => `- ${l.skill} | session ${l.session} | agent ${l.agent} | call ${l.call} | ${l.time}`),
    "",
    "/simplify reports:",
    "",
    quoted.join(`\n${QUOTE}\n`),
    "",
    RECORD_END,
  ].join("\n");
}

/** The block's parts, or null when the text does not hold exactly one complete block. */
export function parseRecord(text) {
  const all = String(text).replaceAll("\r", "").split("\n");
  const starts = all.flatMap((l, i) => (l.trim() === RECORD_START ? [i] : []));
  const end = all.findIndex((l, i) => i > starts[0] && l.trim() === RECORD_END);
  if (starts.length !== 1 || end < 0) return null;
  const block = all.slice(starts[0] + 1, end);
  const lines = [];
  const unread = [];
  for (const text of block.filter((l) => l.startsWith("- "))) {
    const m = text.match(LINE);
    if (m) lines.push({ skill: m[1], session: m[2], agent: m[3], call: m[4], time: m[5] });
    else unread.push(text);
  }
  const generatedAt = block.map((l) => l.match(/^generated-at: ([0-9a-f]{40})$/)?.[1]).find(Boolean);
  const report = block.filter((l) => l.startsWith(QUOTE)).map((l) => l.slice(QUOTE.length + 1)).join("\n").trim();
  const folder = block.map((l) => l.match(/^worktree: (.+)$/)?.[1].trim()).find(Boolean);
  return { generatedAt, folder, lines, unread, report };
}

/** The run of /simplify must precede every signed seat report, by the report comment's own creation time. */
async function orderProblems(simplify, reviewUrls, reviewTime) {
  const times = (await Promise.all(reviewUrls.map((url) => reviewTime?.(url)))).filter((t) => Number.isFinite(t));
  if (times.length > 0 && times.length === reviewUrls.length && times.every((t) => Date.parse(simplify.time) < t)) return [];
  return ["/simplify must run before the seats: its time in the skill record has to be earlier than every signed seat report."];
}

/** @returns {Promise<string[]>} why the record that was read from the body does not satisfy the check. */
export async function recordProblems({ record, problem }, { needed, isPrCommit, reviewUrls, reviewTime }) {
  if (!record) return [problem];
  const problems = record.unread.map((l) => `This skill record line cannot be read: "${l.slice(0, 120)}".`);
  const listed = new Set(record.lines.map((l) => l.skill));
  for (const skill of new Set([...needed, "simplify"])) {
    if (!listed.has(skill)) problems.push(`The skill record has no line for ${skill}. Run it, then: ${COMMAND}`);
  }
  if (!record.generatedAt || (isPrCommit && !(await isPrCommit(record.generatedAt)))) {
    problems.push(`The skill record's "generated-at" must be a commit of this PR. Generate it again: ${COMMAND}`);
  }
  if (!record.folder) problems.push(`The skill record has no "worktree" line. Generate it again: ${COMMAND}`);
  const simplify = record.lines.find((l) => l.skill === "simplify");
  if (simplify) {
    if (!record.report) problems.push("The skill record needs the /simplify report text.");
    problems.push(...await orderProblems(simplify, reviewUrls, reviewTime));
  }
  return problems;
}
