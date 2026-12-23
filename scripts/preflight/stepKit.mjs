/**
 * What every preflight step shares: running one child command and mapping its outcome to PASS/FAIL (a command that cannot run is a
 * FAIL, never a skip), the missing-file check, and the NOT APPLICABLE result. Split out of preflight.mjs (SCRUM-1011) so step
 * modules can use it without importing the runner.
 *
 * @typedef {{ id: string, command: string, args: string[], cwd?: string }} RunSpec
 * @typedef {{ status: number | null, stdout?: string, stderr?: string, error?: Error }} RunOutcome
 * @typedef {{ run: (spec: RunSpec) => RunOutcome, exists: (p: string) => boolean }} KitDeps
 * @typedef {{ id: string, title?: string, status: "PASS" | "FAIL" | "NOT APPLICABLE", detail: string, fix: string[], warnings?: string[] }} StepResult
 */
import path from "node:path";

export const TAIL_LINES = 30;
/** A Node option, so it goes before the script: https://nodejs.org/api/cli.html#--max-old-space-sizesize-in-mib */
export const NODE_HEAP_FLAG = "--max-old-space-size=8192";

/**
 * The `file` of every entry in a `const <table> = [ {...}, ... ];` literal, read as text so the list is never copied into this
 * folder. Anything it cannot parse throws (the caller reports a FAIL).
 * @param {string} source @param {string} table @param {string} sourcePath
 * @returns {string[]}
 */
export function pinnedFilesIn(source, table, sourcePath) {
  const opening = new RegExp(`${table}[^=]*=\\s*\\[`).exec(source);
  if (!opening) throw new Error(`no ${table} table in ${sourcePath}`);
  const rest = source.slice(opening.index + opening[0].length);
  const end = rest.search(/\r?\n\](?: as const)?;/);
  if (end === -1) throw new Error(`the end of the ${table} table in ${sourcePath} was not found`);
  const body = rest.slice(0, end);
  // Quoted or unquoted `file` key; every `{` is one entry, and an entry without a parsable file fails closed.
  const pinned = [...body.matchAll(/["']?\bfile["']?\s*:\s*"([^"]+)"/g)].map((m) => m[1]);
  const entries = (body.match(/\{/g) ?? []).length;
  if (pinned.length === 0) throw new Error(`${table} in ${sourcePath} lists no files`);
  if (pinned.length !== entries) throw new Error(`${table} in ${sourcePath} has ${entries} entries but ${pinned.length} parsable files`);
  // An entry that is not written in place (a name, a spread) cannot be read here, so it must not be dropped.
  const other = body.replaceAll(/\{[^{}]*\}/g, "").replaceAll(/\/\/.*|\/\*[\s\S]*?\*\//g, "").replaceAll(/[\s,]/g, "");
  if (other !== "") throw new Error(`${table} in ${sourcePath} has an entry that is not written in place: ${other.slice(0, 60)}`);
  return pinned;
}

/** @param {RunOutcome} o */
export function combinedTail(o) {
  const errText = o.stderr ? `\n${o.stderr}` : "";
  const text = `${o.stdout ?? ""}${errText}`.replaceAll("\r", "").trim();
  const lines = text.split("\n");
  if (lines.length <= TAIL_LINES) return text;
  return [`... (${lines.length - TAIL_LINES} earlier lines omitted)`, ...lines.slice(-TAIL_LINES)].join("\n");
}

/**
 * Run one command; map every outcome to PASS/FAIL. A spawn error or a missing exit status is "cannot run", a FAIL.
 * @param {KitDeps} deps @param {RunSpec} spec
 * @returns {{ ok: boolean, cannotRun: boolean, status: number | null, text: string, stdout?: string }}
 */
export function execute(deps, spec) {
  const outcome = deps.run(spec);
  if (outcome.error || typeof outcome.status !== "number") {
    const why = outcome.error?.message ?? "no exit status (killed by a signal?)";
    return { ok: false, cannotRun: true, status: null, text: `cannot run \`${spec.command} ${spec.args.join(" ")}\`: ${why}` };
  }
  return { ok: outcome.status === 0, cannotRun: false, status: outcome.status, text: combinedTail(outcome), stdout: outcome.stdout ?? "" };
}

/** @param {KitDeps} deps @param {string} root @param {string[]} rels */
export function missingFiles(deps, root, rels) {
  return rels.filter((rel) => !deps.exists(path.join(root, ...rel.split("/"))));
}

/**
 * @param {KitDeps} deps @param {string} root @param {string} id @param {string} title @param {string[]} requiredFiles
 * @param {RunSpec[]} specs @param {(r: { status: number | null, text: string }) => string[]} fixFor
 * @returns {StepResult}
 */
export function commandCheck(deps, root, id, title, requiredFiles, specs, fixFor) {
  const missing = missingFiles(deps, root, requiredFiles);
  if (missing.length) {
    return { id, title, status: "FAIL", detail: `cannot run: ${missing.join(", ")} not found (run pnpm install, or check out the repository files)`, fix: ["pnpm install --frozen-lockfile"] };
  }
  let lastLine = "";
  for (const spec of specs) {
    const r = execute(deps, spec);
    if (!r.ok) return { id, title, status: "FAIL", detail: r.text, fix: r.cannotRun ? [`make \`${spec.command}\` runnable, then re-run preflight`] : fixFor(r) };
    lastLine = r.text.split("\n").findLast((l) => l.trim())?.trim().slice(0, 110) ?? "";
  }
  return { id, title, status: "PASS", detail: lastLine, fix: [] };
}

/** @param {string} id @param {string} detail @returns {StepResult} */
export function notApplicable(id, detail) {
  return { id, status: "NOT APPLICABLE", detail, fix: [] };
}
