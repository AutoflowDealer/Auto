/**
 * `node scripts/preflight/proveRed.mjs [--base origin/main]` (SCRUM-1237): does a changed test fail without the change?
 *
 * For each hunk of changed production code, the old text is put back for that hunk ONLY and the changed test files run.
 * A hunk whose removal leaves them green is reported: no changed test proves it. The old text is served by a Vite
 * `load` hook (proveRed.vitest.config.mjs), so the worktree is never written to.
 *
 * A hunk that only changes types, comments, `className` or `style` is not checked.
 *
 * It is a report, not a gate: it exits 1 only when it could not check. A hunk that does not compile on its own is not
 * run, and a test that reads source files from disk is not affected by the hook (both reported as "not loaded").
 */
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { constants, setPriority, tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import ts from "typescript";
import { resolveGit } from "../contractSkew/gitExecutable.mjs";
import { isRunDirectly } from "../contractSkew/runDirectly.mjs";
import { newCodeDiffArgs } from "./diffRanges.mjs";

export const MAX_HUNKS = 20;
const CONTROL_TIMEOUT_MS = 10 * 60_000;
// Absolute, so `PATH` does not choose the program (Sonar S4036).
const TASKKILL = path.join(process.env.SystemRoot ?? "C:/Windows", "System32", "taskkill.exe");
const CODE = /\.(?:ts|tsx|mjs|js|jsx)$/;
const NOT_PRODUCTION = /\.test\.|\.d\.ts$|^(?:test-utils|e2e|playwright|apps|packages|docs)\/|(?:^|\/)(?:_generated|__tests__|__fixtures__)\//;
export const isProductionCode = (file) => CODE.test(file) && !NOT_PRODUCTION.test(file);

/** @param {string} diffText `git diff -U0` of one file @returns {Array<{ start: number, count: number, old: string[] }>} */
export function hunksOf(diffText) {
  const hunks = [];
  for (const line of diffText.split("\n").map((l) => l.replace(/\r$/, ""))) {
    const header = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (header) hunks.push({ start: Number(header[1]), count: Number(header[2] ?? 1), old: [] });
    else if (hunks.length && line.startsWith("-")) hunks.at(-1).old.push(line.slice(1));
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

const compiles = (fileName, code) =>
  ts.transpileModule(code, { fileName, reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.Preserve, module: ts.ModuleKind.ESNext } }).diagnostics?.length === 0;

/**
 * False when putting the hunk back cannot change behaviour (types, comments, styling, layout of the text). A result that
 * does not compile is never "no change": TypeScript's error recovery can print the same output for it.
 */
export function canChangeBehaviour(fileName, current, hunk) {
  const reverted = withoutHunk(current, hunk);
  return !compiles(fileName, reverted) || runtimeText(fileName, current.replaceAll("\r\n", "\n")) !== runtimeText(fileName, reverted);
}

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

/**
 * Run a command with a time limit. Old code put back can loop for ever, so on time-out the whole process tree is killed
 * (Vitest's workers are child processes).
 * @returns {Promise<number | "timeout">} the exit status, or "timeout"
 */
export function runLimited(command, args, options, timeoutMs) {
  return new Promise((resolve, reject) => {
    const posix = process.platform !== "win32";
    const child = spawn(command, args, { ...options, stdio: "ignore", detached: posix });
    let timedOut = false;
    const killTree = () => {
      if (!posix) return void spawnSync(TASKKILL, ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") throw error; // ESRCH: the group has already gone
      }
    };
    // A detached group does not receive the terminal's Ctrl+C, so pass it on, then let it stop this process too.
    const interrupted = (signal) => {
      killTree();
      process.kill(process.pid, signal);
    };
    const signals = ["SIGINT", "SIGTERM"];
    for (const signal of signals) process.once(signal, interrupted);
    const timer = setTimeout(() => {
      timedOut = true;
      killTree();
    }, timeoutMs);
    const finished = () => {
      clearTimeout(timer);
      for (const signal of signals) process.off(signal, interrupted);
    };
    child.on("error", (error) => {
      finished();
      reject(error);
    });
    child.on("exit", (status, signal) => {
      finished();
      if (timedOut) resolve("timeout");
      else if (typeof status === "number") resolve(status);
      else reject(new Error(`vitest did not finish: ${signal}`));
    });
  });
}

const reportOf = (overlayPath) => `${overlayPath}.report.json`;

/**
 * The run must not write into the worktree: no results cache, and no snapshot is created or updated even when the
 * caller's shell sets `UPDATE_SNAPSHOT`.
 */
export function vitestCommand(root, tests, overlayPath, inherited = process.env) {
  const report = overlayPath ? ["--reporter=json", `--outputFile=${reportOf(overlayPath)}`] : [];
  return {
    args: ["node_modules/vitest/vitest.mjs", "run", "--root", root, "--config", "scripts/preflight/proveRed.vitest.config.mjs", "--maxWorkers=1", "--bail=1", "--no-cache", ...report, ...tests.map((t) => `./${t}`)],
    env: { ...inherited, PROVE_RED_OVERLAY: overlayPath ?? "", UPDATE_SNAPSHOT: "none" },
  };
}

/** @returns {boolean | "broke"} true when green; false when a test failed; "broke" when the run is red and none did */
export function verdictOf(status, reportPath) {
  if (status === 0) return true;
  try {
    return JSON.parse(readFileSync(reportPath, "utf8")).numFailedTests > 0 ? false : "broke";
  } catch (error) {
    if (error.code === "ENOENT") return "broke"; // the run died before writing its report
    throw error;
  }
}

async function runTests(root, tests, overlayPath, timeoutMs) {
  const { args, env } = vitestCommand(root, tests, overlayPath);
  const status = await runLimited(process.execPath, args, { cwd: root, env }, timeoutMs);
  if (status === "timeout") return status;
  // The control run has no substitution and no report: it is only green or not.
  return overlayPath ? verdictOf(status, reportOf(overlayPath)) : status === 0;
}

/** @returns {Promise<string[]>} one line per hunk that no changed test proves, then a summary line */
export async function prove({ root, base, git, run = runTests }) {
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
  const started = Date.now();
  if ((await run(root, tests, undefined, CONTROL_TIMEOUT_MS)) !== true) throw new Error("the changed tests fail with the change in place; make them pass first");
  // A hunk whose old text runs far longer than the control was noticed by the tests (as mutation tools count it).
  const timeoutMs = Math.max(60_000, 3 * (Date.now() - started));

  const report = [];
  let timedOut = 0;
  let notRun = 0;
  const scratch = mkdtempSync(path.join(tmpdir(), "prove-red-"));
  try {
    for (const [i, { file, hunk }] of targets.slice(0, MAX_HUNKS).entries()) {
      const marker = path.join(scratch, `${i}.loaded`);
      const overlayPath = path.join(scratch, `${i}.json`);
      const content = withoutHunk(readFileSync(path.join(root, file), "utf8"), hunk);
      if (!compiles(file, content)) {
        report.push(`not loaded: ${file}:${hunk.start} (the file does not compile with only this hunk put back)`);
        notRun++;
        continue;
      }
      writeFileSync(overlayPath, JSON.stringify({ file: path.join(root, file), content, marker }));
      const green = await run(root, tests, overlayPath, timeoutMs);
      if (green === "timeout") timedOut++;
      else if (!existsSync(marker) && green === true) report.push(`not loaded: ${file}:${hunk.start} (no changed test imports this file)`);
      else if (green === "broke") report.push(`UNPROVEN: ${file}:${hunk.start} (no test failed: the run broke before a test could judge this change)`);
      else if (green) report.push(`UNPROVEN: ${file}:${hunk.start} (tests stay green without this change)`);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const skipped = targets.length - MAX_HUNKS;
  const slow = timedOut ? `; ${timedOut} timed out (counted as proven)` : "";
  const listed = notRun ? `; ${notRun} not run (listed above)` : "";
  const rest = listed + slow + (skipped > 0 ? `; ${skipped} hunk(s) NOT checked (limit ${MAX_HUNKS})` : "");
  return [...report, `checked ${Math.min(targets.length, MAX_HUNKS) - notRun} hunk(s), ${report.length - notRun} without proof${rest}`];
}

if (isRunDirectly(import.meta.url)) {
  const { values } = parseArgs({ options: { base: { type: "string", default: "origin/main" } } });
  setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
  delete process.env.GIT_DIFF_OPTS; // it would add context lines to `-U0` (see diffRanges.mjs)
  try {
    const gitPath = resolveGit();
    if (!gitPath) throw new Error("git was not found in its install locations; set CONTRACT_SKEW_GIT to its absolute path");
    const root = execFileSync(gitPath, ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
    const git = (args) => execFileSync(gitPath, args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    for (const line of await prove({ root, base: values.base, git })) console.log(line);
  } catch (error) {
    console.log(`not checked: ${error instanceof Error ? error.message : "unknown error"}`);
    process.exitCode = 1;
  }
}
