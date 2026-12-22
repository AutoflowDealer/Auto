import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Page, TestInfo } from "@playwright/test";

/**
 * Runs a sign-in setup in a second Playwright run whose report, output and console are thrown away,
 * so nothing about it can be published. The reported test only starts that run and checks its result:
 * it opens no page and makes no Playwright call, so there is no step, log or snapshot to keep.
 */

/** Set for the private run only: the throwaway folder it may write to. */
const PRIVATE_DIR = "E2E_PRIVATE_SIGN_IN_DIR";
/** On top of the configured test time: start and stop of the private run. */
export const CHILD_GRACE_MS = 20_000;
/** The most each system command of a kill may take; it is then stopped by a signal it cannot ignore. */
export const KILL_COMMAND_MS = 5_000;
/** How long to wait for a killed run to be gone before reporting without it. */
export const CLOSE_WAIT_MS = 10_000;
// The test limit leaves 2 x 20 s: child limit 20 + kill 5 + wait 10 leaves 5 for the folder cleanup.

/** Everything a failed sign-in can say. Nothing else leaves the private run. */
export const STAGES = {
  "not-started": "the private sign-in run did not start",
  "page-did-not-load": "the sign-in page did not load",
  "identifier-field-missing": "the identifier field did not appear",
  "password-step": "the identifier and password step did not get past the sign-in page",
  "code-step": "the verification code step did not finish",
  "app-did-not-open": "the app did not open after sign-in",
  "no-dealership":
    "the account signed in but belongs to no dealership on this deployment; check the E2E bootstrap step (scripts/e2ePreviewBootstrap.mjs)",
  "session-not-saved": "the run ended without saving a signed-in session",
  timeout: "the private sign-in run did not finish in time",
} as const;
export type Stage = keyof typeof STAGES;

/** Records how far the sign-in got. */
export function markStage(stage: Stage): void {
  const dir = process.env[PRIVATE_DIR];
  if (dir) writeFileSync(path.join(dir, "stage"), stage);
}

type Seat = { storagePath: string; signIn: (page: Page) => Promise<void> };

/**
 * The body of one `setup(...)`. `prepare` runs in both runs and makes no Playwright call beyond
 * `setup.skip`, so a seat that is not provisioned stays a visible skip.
 */
export function privately(prepare: () => Seat) {
  if (process.env[PRIVATE_DIR]) {
    return async ({ page }: { page: Page }, testInfo: TestInfo) => {
      refuseUnlessDiscarded(testInfo, process.env[PRIVATE_DIR]!);
      await prepare().signIn(page);
    };
  }
  // Playwright reads the fixtures from the parameter pattern: none here, so no browser is opened.
  // eslint-disable-next-line no-empty-pattern
  return async ({}, testInfo: TestInfo) => {
    const { storagePath } = prepare();
    rmSync(storagePath, { force: true });
    const stage = await runPrivately(testInfo, storagePath);
    if (stage) throw new Error(`Sign-in failed: ${STAGES[stage]}.`);
  };
}

/** The private run must keep nothing outside its own folder, however it was started. */
function refuseUnlessDiscarded(testInfo: TestInfo, dir: string): void {
  const reports = testInfo.config.reporter.some(([name]) => name !== "null");
  const outside = !isInside(dir, testInfo.project.outputDir);
  if (reports || outside) {
    throw new Error("The private sign-in run only starts with no reporter and its output in its own folder.");
  }
}

/** `paths` is the platform's path module; a test passes the Windows one. */
export function isInside(dir: string, target: string, paths: typeof path.posix = path): boolean {
  const relative = paths.relative(dir, target);
  // On Windows, the way to another drive is an absolute path.
  return !relative.startsWith("..") && !paths.isAbsolute(relative);
}

/** Returns nothing on success, otherwise how far the run got. */
async function runPrivately(testInfo: TestInfo, storagePath: string): Promise<Stage | undefined> {
  // A configured timeout of 0 means none (local debugging); CI always has one.
  const budget = testInfo.timeout || (process.env.CI ? 60_000 : 0);
  testInfo.setTimeout(budget && budget + 2 * CHILD_GRACE_MS);
  // The system temporary folder: no workflow uploads it, so a leftover cannot be published either.
  const dir = mkdtempSync(path.join(os.tmpdir(), "private-sign-in-"));
  try {
    markIn(dir, "not-started");
    const args = [
      require.resolve("@playwright/test/cli"), "test",
      "-c", testInfo.config.configFile!,
      `--project=${testInfo.project.name}`, "--no-deps", "--retries=0", "--reporter=null",
      `--timeout=${budget}`, `--output=${path.join(dir, "output")}`,
      "-g", `${testInfo.title}$`,
    ];
    const exit = await runToEnd(args, childEnv(dir), budget && budget + CHILD_GRACE_MS);
    if (exit === "killed") return "timeout";
    if (exit === 0 && holdsSession(storagePath)) return undefined;
    return exit === 0 ? "session-not-saved" : reachedStage(dir);
  } finally {
    discard(dir);
  }
}

/** A process that outlived its kill can hold files open; that must not replace the result. */
function discard(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    console.warn("The private sign-in folder could not be removed.");
  }
}

/** An error of its own would name files or repeat their content, so there is none. */
function reachedStage(dir: string): Stage {
  try {
    const reached = readFileSync(path.join(dir, "stage"), "utf8");
    return Object.hasOwn(STAGES, reached) ? (reached as Stage) : "not-started";
  } catch {
    return "not-started";
  }
}

function markIn(dir: string, stage: Stage): void {
  writeFileSync(path.join(dir, "stage"), stage);
}

/**
 * The parent's environment (credentials, egress proxy, base URL) without the settings by which a
 * nested run could write into the parent's reports, traces or job summary. Temporary files go to the
 * private folder, so a browser profile left by a killed run is removed with it.
 */
export function childEnv(dir: string): NodeJS.ProcessEnv {
  const parentOnly =
    /^(TEST_WORKER_INDEX|TEST_PARALLEL_INDEX|PW_TEST_|PWTEST_|PLAYWRIGHT_(HTML|JSON|BLOB|JUNIT|LIST|DOT|LINE|TRACING)_|GITHUB_(STEP_SUMMARY|OUTPUT|ENV)$|DEBUG)/;
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !parentOnly.test(name)));
  const temporary = { TEMP: dir, TMP: dir, TMPDIR: dir };
  return { ...(inherited as NodeJS.ProcessEnv), ...temporary, [PRIVATE_DIR]: dir, PLAYWRIGHT_SKIP_WEBSERVER: "1" };
}

/**
 * Runs node with its output discarded. After `limitMs` (0: never) the whole process tree is killed.
 * A kill that fails is not reported, and the wait for the exit is bounded.
 */
export function runToEnd(
  args: string[],
  env: NodeJS.ProcessEnv,
  limitMs: number,
  kill: (pid: number) => void = killTree,
): Promise<number | "killed"> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { env, stdio: "ignore", detached: process.platform !== "win32" });
    let killed = false;
    let giveUp: NodeJS.Timeout | undefined;
    const timer = limitMs
      ? setTimeout(() => {
          killed = true;
          try {
            kill(child.pid!);
          } catch {
            // Its message would carry the command; the caller reports the timeout.
          }
          giveUp = setTimeout(() => {
            child.unref();
            done(null);
          }, CLOSE_WAIT_MS);
        }, limitMs)
      : undefined;
    const done = (code: number | null) => {
      clearTimeout(timer);
      clearTimeout(giveUp);
      resolve(killed ? "killed" : (code ?? 1));
    };
    child.on("error", () => done(1));
    child.on("close", done);
  });
}

/**
 * Kills a process and everything it started. Browsers lead process groups of their own on Linux, so
 * the descendants are listed (while the tree is still whole) and killed one by one.
 */
export function killTree(pid: number): void {
  if (process.platform === "win32") {
    const taskkill = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");
    execFileSync(taskkill, ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", timeout: KILL_COMMAND_MS, killSignal: "SIGKILL" });
    return;
  }
  for (const target of [...descendants(pid), pid]) {
    try {
      process.kill(target, "SIGKILL");
    } catch {
      // Already gone.
    }
  }
}

function descendants(pid: number): number[] {
  const parents: [number, number][] = existsSync("/proc/self/stat")
    ? readdirSync("/proc")
        .filter((name) => /^\d+$/.test(name))
        .flatMap((name): [number, number][] => {
          try {
            const stat = readFileSync(`/proc/${name}/stat`, "utf8");
            // Fields after the command name, which may itself hold spaces: state, parent id.
            return [[Number(name), Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1])]];
          } catch {
            return [];
          }
        })
    : execFileSync("/bin/ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8", timeout: KILL_COMMAND_MS, killSignal: "SIGKILL" })
        .trim()
        .split("\n")
        .map((line) => line.trim().split(/\s+/).map(Number) as [number, number]);
  const childrenOf = (parent: number): number[] =>
    parents.filter(([, up]) => up === parent).flatMap(([child]) => [...childrenOf(child), child]);
  return childrenOf(pid);
}

/** A missing or broken file holds none. A parse error would repeat what the file says. */
export function holdsSession(storagePath: string): boolean {
  try {
    const saved = JSON.parse(readFileSync(storagePath, "utf8")) as { cookies?: { name: string }[] };
    return Boolean(saved.cookies?.some((cookie) => cookie.name.startsWith("__session")));
  } catch {
    return false;
  }
}
