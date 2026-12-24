import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveGit, runGitText } from "../contractSkew/gitExecutable.mjs";
import { baseDependencyEntries, runBaseDependencyCli } from "./baseDependencyEntries.mjs";

const git = resolveGit() as string;
let repo: string;
const commits: Record<string, string> = {};

const at = (...args: string[]) =>
  runGitText(git, ["-c", "user.name=test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd: repo }).trim();

function write(file: string, text: string) {
  mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  writeFileSync(path.join(repo, file), text);
}

function commit(name: string) {
  at("commit", "--quiet", "--allow-empty", "-m", name);
  commits[name] = at("rev-parse", "HEAD");
}

beforeAll(() => {
  repo = mkdtempSync(path.join(os.tmpdir(), "base-dependencies-"));
  at("init", "--quiet", "--initial-branch=main");
  write("package.json", "{}");
  write("convex/tsconfig.json", '{"strict":true}');
  write("convex.json", "{}");
  write("lib/money.ts", "export {};");
  at("add", "-A");
  // In the index only, so no platform has to create a link or keep an executable bit.
  const target = at("hash-object", "-w", "package.json");
  at("update-index", "--add", "--cacheinfo", `120000,${target},tsconfig.json`);
  at("update-index", "--add", "--cacheinfo", `100755,${target},pnpm-workspace.yaml`);
  commit("base");
  at("branch", "side");
  write("package.json", '{"moved":true}');
  at("add", "package.json");
  commit("controller");
  commit("newer");
  at("checkout", "--quiet", "--force", "side");
  commit("aside");
  // Dependency paths that name folders, holding files whose own names are dependency file names.
  rmSync(path.join(repo, "package.json"));
  rmSync(path.join(repo, "convex.json"));
  write("package.json/convex.json", "{}");
  write("convex.json/package.json", "{}");
  at("add", "-A", "--", "package.json", "convex.json");
  commit("folders");
}, 120_000);

afterAll(() => rmSync(repo, { recursive: true, force: true }));

const entries = (base: string, controller = commits.controller) =>
  baseDependencyEntries({ repoRoot: repo, base, controller });

describe("the base entries named to the staging step", () => {
  it("names the regular dependency files of a base the controller contains, with git's own ids", () => {
    expect(entries(commits.base)).toEqual({
      "package.json": at("rev-parse", `${commits.base}:package.json`),
      "convex.json": at("rev-parse", `${commits.base}:convex.json`),
      "convex/tsconfig.json": at("rev-parse", `${commits.base}:convex/tsconfig.json`),
    });
  });

  it("names the controller's own entries when it is the base", () => {
    expect(entries(commits.controller)?.["package.json"]).toBe(at("rev-parse", `${commits.controller}:package.json`));
  });

  it("names nothing inside a folder that has a dependency file's name", () => {
    expect(entries(commits.folders, commits.folders)).toEqual({
      "convex/tsconfig.json": at("rev-parse", `${commits.folders}:convex/tsconfig.json`),
    });
  });

  it.each(["newer", "aside"])("names nothing for a base the controller does not contain: %s", (name) => {
    expect(entries(commits[name])).toBeNull();
  });

  it("names nothing for a commit git does not have", () => {
    expect(entries("0".repeat(40))).toBeNull();
  });

  it("still runs when the step starts it through a linked path", () => {
    const holder = mkdtempSync(path.join(os.tmpdir(), "base-dependencies-link-"));
    const link = path.join(holder, "linked");
    // A junction needs no privilege on Windows; elsewhere the type is ignored.
    symlinkSync(path.resolve(import.meta.dirname, ".."), link, "junction");
    try {
      const unknown = "0".repeat(40);
      const result = spawnSync(process.execPath, [path.join(link, "intelligence/baseDependencyEntries.mjs")], {
        encoding: "utf8",
        env: { ...process.env, BASE_SHA: unknown, GITHUB_WORKFLOW_SHA: unknown, GITHUB_OUTPUT: path.join(holder, "output") },
      });
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("the dependency comparison stays strict");
    } finally {
      // The link itself first, never what it points at.
      rmSync(link, { force: true });
      rmSync(holder, { recursive: true, force: true });
    }
  });

  it("writes one output line, and none without a contained base", () => {
    const output = path.join(repo, "output.txt");
    let said = "";
    const run = (base: string) => {
      writeFileSync(output, "");
      said = "";
      const env = { BASE_SHA: base, GITHUB_WORKFLOW_SHA: commits.controller, GITHUB_OUTPUT: output };
      runBaseDependencyCli(env, repo, { write: (text: string) => (said += text) });
      return readFileSync(output, "utf8");
    };
    expect(run(commits.base)).toBe(`base_dependencies=${JSON.stringify(entries(commits.base))}\n`);
    expect(run(commits.newer)).toBe("");
    // Also what a missing or failed git ends in, so it claims no more than that.
    expect(said).toBe(
      "It could not be shown that the controller contains the tested merge's base; the dependency comparison stays strict.\n",
    );
  });
}, 60_000);
