import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, test } from "vitest";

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

const signInProjects = (
  await Promise.all(
    configFiles.map(async (file) => {
      const config: Config = (await import(pathToFileURL(path.join(repoRoot, file)).href)).default;
      return (config.projects ?? [config])
        .filter((project) => runsSignIn(config, project))
        .map((project) => ({ file, project: project.name, use: { ...config.use, ...project.use } as Use }));
    }),
  )
).flat();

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

  test.each(setupFiles)("%s enters no sign-in value through a reported input method", (name) => {
    const source = readFileSync(path.join(testsDir, name), "utf8");
    // The only typed value allowed here is the name of a dealership the setup creates.
    const typed = [...source.matchAll(/\b(\w+)\.(?:fill|type|pressSequentially|insertText|press|toHaveValue)\(/g)];
    expect(typed.map((match) => match[1]).filter((target) => target !== "dealershipNameField")).toEqual([]);
  });
});
