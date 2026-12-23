/**
 * `node scripts/preflight/proveRed.mjs [--base origin/main]` (SCRUM-1237): does a changed test fail without the change?
 *
 * For each hunk of changed production code, the old text is put back for that hunk ONLY and the changed test files run.
 * A hunk whose removal leaves them green is reported: no changed test proves it. The old text is served by a Vite
 * `load` hook (proveRed.vitest.config.mjs), so the worktree is never written to.
 *
 * A hunk that only changes types, comments, `className` or `style` is not checked.
 *
 * It is a report, not a gate: it exits 1 only when it could not check. A hunk that does not compile on its own turns the
 * tests red and so counts as proven; a test that reads source files from disk is not affected by the hook (reported as
 * "not loaded").
 */
import { spawnSync, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { constants, setPriority, tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import ts from "typescript";
import { newCodeDiffArgs } from "./diffRanges.mjs";

export const MAX_HUNKS = 20;
const CODE = /\.(?:ts|tsx|mjs|js|jsx)$/;
const NOT_PRODUCTION = /\.test\.|\.d\.ts$|^(?:test-utils|e2e|playwright|apps|packages|docs)\/|(?:^|\/)(?:_generated|__tests__|__fixtures__)\//;
export const isProductionCode = (file) => CODE.test(file) && !NOT_PRODUCTION.test(file);

/** @param {string} diffText `git diff -U0` of one file @returns {Array<{ start: number, count: number, old: string[], added: string[] }>} */
export function hunksOf(diffText) {
  const hunks = [];
  for (const line of diffText.split("\n").map((l) => l.replace(/\r$/, ""))) {
    const header = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (header) hunks.push({ start: Number(header[1]), count: Number(header[2] ?? 1), old: [], added: [] });
    else if (hunks.length && line.startsWith("-")) hunks.at(-1).old.push(line.slice(1));
    else if (hunks.length && line.startsWith("+")) hunks.at(-1).added.push(line.slice(1));
  }
  return hunks;
}

/** @type {import("typescript").TransformerFactory<import("typescript").SourceFile>} */
const dropStyling = (context) => (source) => {
  /** @type {import("typescript").Visitor} */
  const visit = (node) =>
    ts.isJsxAttribute(node) && /^(?:className|style)$/.test(node.name.getText(source)) ? undefined : ts.visitEachChild(node, visit, context);
  return /** @type {import("typescript").SourceFile} */ (ts.visitNode(source, visit));
};

/** What the file does when it runs: compiled, without types, comments, `className` or `style`. */
function runtimeText(fileName, code) {
  const compilerOptions = { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve, removeComments: true };
  return ts.transpileModule(code, { fileName, compilerOptions, transformers: { before: [dropStyling] } }).outputText;
}

/** False when putting the hunk back cannot change behaviour (types, comments, styling, layout of the text). */
export const canChangeBehaviour = (fileName, current, hunk) =>
  runtimeText(fileName, current.split(/\r?\n/).join("\n")) !== runtimeText(fileName, withoutHunk(current, hunk));

/** The file as it is, with one hunk put back. A hunk that only removed lines has count 0 and `start` is the line BEFORE the gap. */
export function withoutHunk(current, hunk) {
  const lines = current.split(/\r?\n/);
  lines.splice(hunk.count === 0 ? hunk.start : hunk.start - 1, hunk.count, ...hunk.old);
  return lines.join("\n");
}

const sameFile = (a, b) => {
  const [x, y] = [path.resolve(a), path.resolve(b)];
  return process.platform === "win32" ? x.toLowerCase() === y.toLowerCase() : x === y;
};

/** @param {string | undefined} overlayPath JSON `{ file, content, marker }`; absent means no substitution (the control run). */
export function overlayPlugin(overlayPath) {
  const overlay = overlayPath ? JSON.parse(readFileSync(overlayPath, "utf8")) : null;
  return {
    name: "prove-red-overlay",
    enforce: /** @type {const} */ ("pre"),
    load(id) {
      if (!overlay || !sameFile(id.split("?")[0], overlay.file)) return null;
      writeFileSync(overlay.marker, "loaded");
      return overlay.content;
    },
  };
}

function runTests(root, tests, overlayPath) {
  const args = ["node_modules/vitest/vitest.mjs", "run", "--root", root, "--config", "scripts/preflight/proveRed.vitest.config.mjs", "--maxWorkers=1", ...tests.map((t) => `./${t}`)];
  const env = { ...process.env, PROVE_RED_OVERLAY: overlayPath ?? "" };
  const r = spawnSync(process.execPath, args, { cwd: root, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error || typeof r.status !== "number") throw new Error(`vitest did not finish: ${r.error?.message ?? r.signal}`);
  return r.status === 0;
}

/** @returns {string[]} one line per hunk that no changed test proves, then a summary line */
export function prove({ root, base, git, run = runTests }) {
  const mergeBase = git(["merge-base", "HEAD", base]).trim();
  const changed = git(["diff", "--name-status", "--no-renames", "-z", mergeBase]).split("\0").filter(Boolean);
  const files = [];
  for (let i = 0; i + 1 < changed.length; i += 2) if (changed[i] !== "D") files.push({ status: changed[i], file: changed[i + 1] });
  const tests = files.map((f) => f.file).filter((f) => /\.test\.tsx?$/.test(f) && !/^(?:apps|packages)\//.test(f));
  // A new file has no old text to put back.
  const targets = files.filter((f) => f.status === "M" && isProductionCode(f.file)).flatMap(({ file }) => {
    const current = readFileSync(path.join(root, file), "utf8");
    return hunksOf(git(newCodeDiffArgs(mergeBase, file))).filter((hunk) => canChangeBehaviour(file, current, hunk)).map((hunk) => ({ file, hunk }));
  });
  if (tests.length === 0 || targets.length === 0) return [`nothing to check: ${tests.length} changed test file(s), ${targets.length} changed hunk(s)`];
  if (!run(root, tests)) throw new Error("the changed tests fail with the change in place; make them pass first");

  const report = [];
  const scratch = mkdtempSync(path.join(tmpdir(), "prove-red-"));
  try {
    for (const [i, { file, hunk }] of targets.slice(0, MAX_HUNKS).entries()) {
      const marker = path.join(scratch, `${i}.loaded`);
      const overlayPath = path.join(scratch, `${i}.json`);
      const content = withoutHunk(readFileSync(path.join(root, file), "utf8"), hunk);
      writeFileSync(overlayPath, JSON.stringify({ file: path.join(root, file), content, marker }));
      const green = run(root, tests, overlayPath);
      if (!existsSync(marker) && green) report.push(`not loaded: ${file}:${hunk.start} (no changed test imports this file)`);
      else if (green) report.push(`UNPROVEN: ${file}:${hunk.start} (tests stay green without this change)`);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const skipped = targets.length - MAX_HUNKS;
  const rest = skipped > 0 ? `; ${skipped} hunk(s) NOT checked (limit ${MAX_HUNKS})` : "";
  return [...report, `checked ${Math.min(targets.length, MAX_HUNKS)} hunk(s), ${report.length} without proof${rest}`];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { base: { type: "string", default: "origin/main" } } });
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
  try {
    for (const line of prove({ root, base: values.base, git })) console.log(line);
  } catch (error) {
    console.log(`not checked: ${error instanceof Error ? error.message : "unknown error"}`);
    process.exitCode = 1;
  }
}
