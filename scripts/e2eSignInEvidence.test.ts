import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import {
  CHILD_GRACE_MS,
  CLOSE_WAIT_MS,
  KILL_COMMAND_MS,
  childEnv,
  holdsSession,
  isInside,
  killTree,
  runToEnd,
} from "../playwright/fixtures/privateSignIn";

/** Sign-in must stay out of recorded evidence in every Playwright config. */
const repoRoot = path.resolve(import.meta.dirname, "..");
const SIGN_IN_SPEC = path.join(repoRoot, "playwright/tests/auth.setup.ts");
const RECORDERS = ["trace", "video", "screenshot"] as const;

type Pattern = string | RegExp;
type Use = Partial<Record<(typeof RECORDERS)[number], unknown>>;
type Project = {
  name?: string;
  testDir?: string;
  testMatch?: Pattern | Pattern[];
  testIgnore?: Pattern | Pattern[];
  use?: Use;
};
type Config = Project & { projects?: Project[] };

// Playwright's default testMatch; a setup file is only picked up when named.
const DEFAULT_MATCH = /\.(spec|test)\.[cm]?[jt]sx?$/;

const matches = (patterns: Pattern | Pattern[], file: string) =>
  [patterns].flat().some((pattern) =>
    typeof pattern === "string" ? path.matchesGlob(file, `**/${pattern}`) : pattern.test(file),
  );

function runsSignIn(config: Config, project: Project): boolean {
  const testDir = path.resolve(repoRoot, project.testDir ?? config.testDir ?? ".");
  if (path.relative(testDir, SIGN_IN_SPEC).startsWith("..")) return false;
  const file = SIGN_IN_SPEC.replaceAll("\\", "/");
  if (matches(project.testIgnore ?? config.testIgnore ?? [], file)) return false;
  return matches(project.testMatch ?? config.testMatch ?? DEFAULT_MATCH, file);
}

const configFiles = readdirSync(repoRoot).filter((name) => /^playwright.*\.config\.[cm]?[jt]s$/.test(name));

// The configs decide what to record when they load, so they are loaded as CI loads them.
const previousCi = process.env.CI;
process.env.CI = "true";
const allProjects = (
  await Promise.all(
    configFiles.map(async (file) => {
      const config: Config = (await import(pathToFileURL(path.join(repoRoot, file)).href)).default;
      return (config.projects ?? [config]).map((project) => ({
        file,
        project: project.name,
        signsIn: runsSignIn(config, project),
        use: { ...config.use, ...project.use } as Use,
      }));
    }),
  )
).flat();
if (previousCi === undefined) delete process.env.CI;
else process.env.CI = previousCi;
const signInProjects = allProjects.filter((entry) => entry.signsIn);
describe("sign-in evidence", () => {
  test("the configs that sign in are found", () => {
    expect(signInProjects.map((entry) => entry.file)).toEqual(
      expect.arrayContaining(["playwright.config.ts", "playwright.scenarios.config.ts", "playwright.role-audit.config.ts"]),
    );
  });

  test.each(signInProjects)("$file project $project records nothing during sign-in", ({ use }) => {
    for (const recorder of RECORDERS) expect(use[recorder] ?? "off", recorder).toBe("off");
  });

  const testsDir = path.join(repoRoot, "playwright/tests");
  const setupFiles = readdirSync(testsDir).filter((name) => /\.setup\.ts$/.test(name));

  test.each(setupFiles)("%s signs in only inside the private run", (name) => {
    const source = readFileSync(path.join(testsDir, name), "utf8");
    const registered = source.match(/^setup(\.\w+)?\(.*$/gm) ?? [];
    expect(registered.length).toBeGreaterThan(0);
    // A setup body that takes a page would be reported, with its steps, errors and snapshots.
    expect(registered.filter((line) => !/^setup\("[^"]+", privately\(\(\) => \{$/.test(line))).toEqual([]);
  });
});

/**
 * Every project, not only those that declare a saved session: a spec can open a signed-in context of
 * its own, and that context is traced under its project's setting.
 */
describe("traces in CI", () => {
  test.each(allProjects)("$file project $project records no trace", ({ use }) => {
    expect(use.trace ?? "off").toBe("off");
  });
});

/** The attack handlers write their own trace archives beside the evidence they upload. */
describe("uploaded swarm evidence", () => {
  const workflows = path.join(repoRoot, ".github/workflows");
  type Step = { uses?: string; with?: { name?: string; path?: string } };
  const uploads = readdirSync(workflows)
    .flatMap((file) => {
      const workflow = parse(readFileSync(path.join(workflows, file), "utf8")) as { jobs?: Record<string, { steps?: Step[] }> };
      return Object.values(workflow.jobs ?? {}).flatMap((job) => job.steps ?? []);
    })
    .filter((step) => step.uses?.startsWith("actions/upload-artifact@"))
    .map((step) => ({ name: step.with?.name ?? "", entries: (step.with?.path ?? "").split("\n").map((line) => line.trim()).filter(Boolean) }));

  const covers = (entry: string, file: string) => {
    const pattern = entry.replace(/^\.\//, "").replace(/\/$/, "");
    return pattern === "." || file.startsWith(`${pattern}/`) || path.matchesGlob(file, pattern) || path.matchesGlob(file, `${pattern}/**`);
  };
  const uploaded = (entries: string[], file: string) =>
    entries.some((entry) => !entry.startsWith("!") && covers(entry, file)) &&
    !entries.some((entry) => entry.startsWith("!") && covers(entry.slice(1), file));

  const mission = "trusted/swarm/run-1/worker-1/mission";
  const archives = [`${mission}/trace.zip`, `${mission}/approver/trace.zip`, `${mission}/another-name.zip`];

  test("the swarm evidence upload is found", () => {
    expect(uploads.filter((step) => uploaded(step.entries, `${mission}/backend-state.json`))).not.toEqual([]);
  });

  test.each(archives)("no upload includes %s", (archive) => {
    expect(uploads.filter((step) => uploaded(step.entries, archive)).map((step) => step.name)).toEqual([]);
  });
});

/** A private sign-in run that overruns is stopped with everything it started, browsers included. */
test("killTree stops grandchildren that lead their own process group", async () => {
  const idle = "setInterval(() => {}, 1000)";
  const middle = `const c = require("node:child_process").spawn(process.execPath, ["-e", "${idle}"], { detached: true, stdio: "ignore" }); console.log(c.pid); ${idle}`;
  const child = spawn(process.execPath, ["-e", middle], { stdio: ["ignore", "pipe", "ignore"] });
  const grandchild = await new Promise<number>((resolve) => child.stdout.once("data", (chunk) => resolve(Number(chunk))));
  killTree(child.pid!);
  const alive = (pid: number) => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  await expect.poll(() => [alive(child.pid!), alive(grandchild)], { timeout: 10_000 }).toEqual([false, false]);
}, 30_000);

test("a kill that fails ends the wait anyway, without its error", async () => {
  let survivor = 0;
  const result = await runToEnd(["-e", "setInterval(() => {}, 1000)"], process.env, 500, (pid) => {
    survivor = pid;
    throw new Error(`Command failed: taskkill /pid ${pid}`);
  });
  process.kill(survivor, "SIGKILL");
  expect(result).toBe("killed");
}, 30_000);

test("an output folder on another drive is outside the private folder", () => {
  expect(isInside("C:\\temp\\private", "C:\\temp\\private\\output", path.win32)).toBe(true);
  expect(isInside("C:\\temp\\private", "D:\\work\\test-results", path.win32)).toBe(false);
  expect(isInside("/tmp/private", "/tmp/other", path.posix)).toBe(false);
});

test("the private run keeps its temporary files, browser profile included, in its own folder", () => {
  const dir = path.join(os.tmpdir(), "private-sign-in-x");
  expect(childEnv(dir)).toMatchObject({ TEMP: dir, TMP: dir, TMPDIR: dir });
});

test("a slow kill and the wait after it stay inside the test's own margin", () => {
  // The child's limit uses one grace; the kill command and the bounded wait must fit in the other.
  expect(KILL_COMMAND_MS + CLOSE_WAIT_MS).toBeLessThan(CHILD_GRACE_MS);
});

test("a system command that does not end is stopped with a signal it cannot ignore", () => {
  const source = readFileSync(path.join(repoRoot, "playwright/fixtures/privateSignIn.ts"), "utf8");
  const calls = source.split("\n").filter((line) => line.includes("execFileSync(") && !line.includes("import"));
  expect(calls).toHaveLength(2);
  for (const call of calls) expect(call).toContain('timeout: KILL_COMMAND_MS, killSignal: "SIGKILL"');
});

test("a session file that cannot be read says nothing about its content", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "session-file-"));
  try {
    const file = path.join(dir, "user.json");
    writeFileSync(file, '{"cookies":[{"name":"__session","value":made-up-value');
    expect(holdsSession(file)).toBe(false);
    expect(holdsSession(path.join(dir, "absent.json"))).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
