/**
 * Skill-enforcement policy: which paths are sensitive, which skills each step
 * needs. Shared by the Claude Code hook (skillGate.mjs) and the PR check
 * (checkPrSkillEvidence.mjs) so the two cannot drift. Skills rank below
 * AGENTS.md; this file only makes the table in .claude/skills/README.md
 * mechanical. It never replaces the two-seat review.
 */
import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import { asLines } from "./transcriptLines.mjs";

/**
 * Default deny: every file under `convex/` is treated as money, permission,
 * tenancy or schema code unless it is generated or not source. A name list
 * missed claims.ts, customers.ts, branches.ts and others, and a missed file
 * takes the no-evidence pass, so the safe default is the whole backend.
 */
const BACKEND_EXEMPT_PREFIXES = ["convex/_generated/"];
const NON_SOURCE_EXTENSIONS = [".md", ".txt", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".ico"];
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

const GATE_EXACT = new Set(["AGENTS.md", "regression/rulings.json"]);
// scripts/preflight/: the push gate trusts the record a preflight run writes (docs/adr/2026-12-23-scrum1151-push-needs-preflight.md).
const GATE_PREFIXES = [".github/", ".claude/", "scripts/skillEnforcement/", "scripts/intelligence/", "scripts/ci/", "scripts/preflight/"];
/**
 * Name prefixes under scripts/ for the code that the production release path
 * runs, so a test file named after a script counts with it.
 * releasePathCensus.test.ts derives that code from the release workflows and
 * fails until a new file is covered here. contractSkew/ is listed file by file:
 * most of that directory is the pull-request skew check and its evidence.
 */
const GATE_SCRIPTS = [
  "accounting",
  "assertRelease",
  "assertSelfHostedDeployEnv",
  "checkReleaseAuthority",
  "contractSkew/compareCodeUnits",
  "contractSkew/contractTree",
  "contractSkew/fetchSpec",
  "contractSkew/gitExecutable",
  "contractSkew/liveEvidence",
  "contractSkew/runDirectly",
  "contractSkew/specIndex",
  "e2ePreviewBootstrap",
  "localConvexBackend",
  "receiptEvidenceRollout",
  "rehearsalReleaseWorker",
  "release",
  "resolveReleaseTarget",
  "rolloutProduction",
  "rolloutRelease",
  "validateAccountingReleaseEvidence",
  "verifyZeroState",
  "zeroState",
];

const CODE_EXTENSIONS = [".ts", ".tsx", ".js", ".mjs", ".cjs"];

function isGate(p) {
  if (GATE_EXACT.has(p) || GATE_PREFIXES.some((x) => p.startsWith(x))) return true;
  return p.startsWith("scripts/") && GATE_SCRIPTS.some((x) => p.slice("scripts/".length).startsWith(x));
}

function isMoney(p) {
  if (!p.startsWith("convex/") || BACKEND_EXEMPT_PREFIXES.some((x) => p.startsWith(x))) return false;
  return !NON_SOURCE_EXTENSIONS.some((e) => p.toLowerCase().endsWith(e));
}

/**
 * `sensitive` drives the hook and the PR check. `behaviour` is the part of it
 * that is not a test file: only a change with an empty `behaviour` list (test
 * files and docs) may use the "No behaviour change" form instead of a red run.
 */
export function classifyPaths(paths) {
  const out = { sensitive: [], behaviour: [], gate: [], code: [] };
  for (const raw of paths) {
    const p = raw.replace(/^\.\//, "");
    if (!p) continue;
    if (isGate(p)) out.gate.push(p);
    if (isMoney(p)) {
      out.sensitive.push(p);
      if (!TEST_FILE.test(p)) out.behaviour.push(p);
    }
    if (CODE_EXTENSIONS.some((e) => p.endsWith(e))) out.code.push(p);
  }
  return out;
}

/** Skills a step needs given what it touches. Returns [{skill, why}]. */
export function requiredSkills(step, classes) {
  const need = new Map();
  const add = (skill, why) => need.has(skill) || need.set(skill, why);
  const sensitive = classes.sensitive.length > 0;
  const gate = classes.gate.length > 0;
  if (step === "commit" || step === "push") {
    if (sensitive) {
      add("tdd", "money/permission code changed: a failing-first test is required");
      add("blast-radius", "money/permission code changed");
    }
    if (gate) add("blast-radius", "gate or production-safeguard file changed");
  }
  if (step === "pr") {
    add("technical-writing", "PR body is a document");
    add("unslop", "PR body is prose");
    if (sensitive || gate) {
      add("two-axis-review", "run before requesting review seats");
      add("engineering-principles", "money/gate change: verify before declaring done");
    }
  }
  return [...need].map(([skill, why]) => ({ skill, why }));
}

// Plugin and nested invocations keep their namespaces. The gate names root skills.
export const normSkill = (skill) => String(skill).replace(/^\/+/, "");
const COMMAND_MARKER = /<command-name>\/?([^<\s]+)<\/command-name>/g;
const SOURCE_RECORD = /^Base directory for this skill: ([^\n]+)/;
const normalizeSourcePath = (value) => {
  const slashes = value.trim().replaceAll("\\", "/");
  const windows = /^(?:[a-z]:\/|\/\/[^/]+\/)/i.test(slashes);
  const normalized = windows
    ? win32.normalize(slashes).replaceAll("\\", "/").toLowerCase()
    : posix.normalize(slashes);
  return normalized.endsWith("/") ? normalized.slice(0, -1) : normalized;
};

/**
 * The repository skill that a source record proves loaded, or null. Claude Code
 * starts a user-role text block with "Base directory for this skill: <dir>"
 * after every skill it loads. A bare name falls back to a plugin copy when the
 * project's skills are not loaded, and a personal skill outranks a project one.
 * The gate recognizes the root skill directory from the checkout that loaded
 * the hook. `repoClaudeDir` is null when that directory is personal, so
 * personal skill directories and the plugin cache never match.
 */
function repositorySkillAt(dir, repoClaudeDir) {
  const m = normalizeSourcePath(dir).match(/^(.*\/\.claude)\/skills\/([^/]+)$/);
  return m && m[1] === repoClaudeDir ? m[2] : null;
}

function parseLine(line) {
  try {
    return line.trim() ? JSON.parse(line) : null;
  } catch {
    return null;
  }
}

function userTexts(msg) {
  if (typeof msg?.content === "string") return [msg.content];
  const blocks = Array.isArray(msg?.content) ? msg.content : [];
  return blocks.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text);
}

const isSkillCall = (b) => b?.type === "tool_use" && b.name === "Skill" && b.input?.skill && b.id;
const isAnsweredResult = (b) => b?.type === "tool_result" && b.tool_use_id && !b.is_error;

function loadedSkill(text, repoClaudeDir) {
  const source = text.trimStart().match(SOURCE_RECORD);
  return source ? repositorySkillAt(source[1], repoClaudeDir) : null;
}

/** Adds one user-role message's results, typed commands and source records to `found`. */
function collectUser(msg, blocks, found, repoClaudeDir) {
  for (const b of blocks) if (isAnsweredResult(b)) found.answered.add(b.tool_use_id);
  for (const t of userTexts(msg)) {
    for (const m of t.matchAll(COMMAND_MARKER)) found.seen.add(normSkill(m[1]));
    const skill = loadedSkill(t, repoClaudeDir);
    if (skill) found.loaded.add(skill);
  }
}

function collectRecord(rec, found, repoClaudeDir) {
  const msg = rec?.message;
  const role = msg?.role ?? rec?.type;
  const blocks = Array.isArray(msg?.content) ? msg.content : [];
  if (role === "assistant") {
    for (const b of blocks) if (isSkillCall(b)) found.calls.set(b.id, normSkill(b.input.skill));
  } else if (role === "user") {
    collectUser(msg, blocks, found, repoClaudeDir);
  }
}

/**
 * Skills invoked in a Claude Code JSONL transcript. Two sources count, and only
 * these two:
 *  - an assistant `Skill` tool call whose tool_result came back without error
 *    (an unknown or failed skill is not an invocation);
 *  - a `<command-name>/skill</command-name>` marker in a user-role message that
 *    is not a tool result, which is how the harness records a typed /skill.
 * Assistant prose that merely contains the marker text counts for nothing.
 * Either source counts only when a source record shows the repository copy of
 * that skill loaded (SCRUM-934); no record means no proof of which copy ran.
 * `transcript` is the text or an iterable of its lines; one line is parsed at a time.
 */
export function invokedSkills(transcript, {
  home = homedir(),
  configDir = process.env.CLAUDE_CONFIG_DIR,
  repoRoot = process.env.CLAUDE_PROJECT_DIR ?? process.cwd(),
} = {}) {
  const personalDirs = [`${home}/.claude`, configDir].filter(Boolean).map(normalizeSourcePath);
  const claudeDir = `${normalizeSourcePath(repoRoot)}/.claude`;
  const personal = personalDirs.some((p) => claudeDir === p || claudeDir.startsWith(`${p}/`));
  const repoClaudeDir = personal ? null : claudeDir;
  // calls: tool_use id -> skill; answered: tool_use ids with a successful result.
  const found = { calls: new Map(), answered: new Set(), seen: new Set(), loaded: new Set() };
  for (const line of asLines(transcript)) collectRecord(parseLine(line), found, repoClaudeDir);
  for (const [id, skill] of found.calls) if (found.answered.has(id)) found.seen.add(skill);
  return new Set([...found.seen].filter((skill) => found.loaded.has(skill)));
}
