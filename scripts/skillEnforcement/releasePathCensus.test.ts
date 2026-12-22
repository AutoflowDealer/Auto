/**
 * Every file whose code runs in the production release path is a gate file
 * (SCRUM-1151), so a new release script fails this test until policy.mjs covers
 * it. Derivation and limits:
 * docs/adr/2026-12-23-scrum1151-release-path-files-are-gates.md
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, test } from "vitest";
import { classifyPaths } from "./policy.mjs";

const ROOT = path.resolve(__dirname, "../..");
const WORKFLOWS = [".github/workflows/deploy-production.yml", ".github/workflows/trusted-accounting-rehearsal.yml"];
const SCRIPT_PATH = /scripts\/[\w./-]+\.(?:[cm]?[jt]s|sh|py)\b/g;
const SUFFIXES = ["", ".ts", ".mjs", ".js", "/index.ts", "/index.mjs"];
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const isGateFile = (file: string) => classifyPaths([file]).gate.length === 1;
const onDisk = (file: string) => (existsSync(path.join(ROOT, file)) ? read(file) : undefined);
type Load = typeof onDisk;
const withoutComments = (workflow: string) => workflow.replace(/^\s*#.*$/gm, "");
/** What the census can read: it follows a JavaScript or TypeScript file's own calls, and no shell or Python. */
const READABLE = /\.[cm]?[jt]s$/;

/**
 * Starts in a workflow that the census cannot follow: an interpreter given
 * anything but a path under scripts/, or a command run by its relative path.
 * Allowed besides: inline `-e`, an installed dependency in the container, and a
 * container path that the same workflow mounts from scripts/.
 */
function unfollowedStarts(workflow: string): string[] {
  // A step's or job's display name runs nothing, whatever words it holds.
  const text = withoutComments(workflow).replace(/^\s*(?:-\s+)?name:.*$/gm, "");
  const followed = (argument: string) =>
    /^(?:trusted\/)?scripts\//.test(argument) || argument === "-e" || argument.startsWith("/app/node_modules/") ||
    (argument.startsWith("/audit/") && new RegExp(`scripts/[\\w./-]+:${argument.replaceAll(".", "\\.")}\\b`).test(text));
  const interpreted = [...text.matchAll(/(?<![\w./:-])(?:node|bash|sh|source|python3?|tsx|bun|deno)[ \t]+(\S+)/g)]
    .filter((match) => !followed(match[1])).map((match) => match[0]);
  const relative = text.match(/(?:^|run:|&&|;|\|)[ \t]*\.\.?\/\S+/gm) ?? [];
  return [...interpreted, ...relative];
}

/** The module specifier a node loads: a string, null when it is computed, undefined when the node loads nothing. */
function specifier(node: ts.Node): string | null | undefined {
  let argument: ts.Node | undefined;
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) argument = node.moduleSpecifier;
  else if (ts.isCallExpression(node)) {
    const callee = node.expression;
    const loads = callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === "require");
    if (!loads) return undefined;
    argument = node.arguments[0];
  }
  if (!argument) return undefined;
  return ts.isStringLiteralLike(argument) ? argument.text : null;
}

/**
 * What a file imports, and the scripts it names in a string, which is how a
 * child process is pointed at its code. Comments are not strings here.
 */
function scan(file: string, source: string, load: Load) {
  const loads: (string | null)[] = [];
  const named: string[] = [];
  const visit = (node: ts.Node) => {
    const loaded = specifier(node);
    if (loaded !== undefined) loads.push(loaded);
    if (ts.isStringLiteralLike(node) && /^[\w./-]+\.(?:[cm]?[jt]s|sh|py)$/.test(node.text)) {
      named.push(node.text, path.posix.join(path.posix.dirname(file), node.text));
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest));
  const started = named.filter((name) => name.startsWith("scripts/") && load(name) !== undefined);
  return { loads, started };
}

/** The scripts the workflows name, then everything under scripts/ that those import or start, directly or not. */
function releaseClosure(workflows = WORKFLOWS.map(read), load: Load = onDisk) {
  const entries = [...new Set(workflows.flatMap((workflow) => withoutComments(workflow).match(SCRIPT_PATH) ?? []))];
  const files = new Set(entries);
  const unreadable: string[] = [];
  for (const file of files) { // a Set visits the members added during the walk
    const source = load(file);
    if (!READABLE.test(file) || source === undefined) {
      unreadable.push(`${file}: ${source === undefined ? "no such file" : "not JavaScript, so its own calls are not read"}`);
      continue;
    }
    const { loads, started } = scan(file, source, load);
    for (const name of started) files.add(name);
    for (const loaded of loads) {
      if (loaded === null) unreadable.push(`${file}: computed import`);
      if (!loaded?.startsWith(".")) continue;
      const target = path.posix.join(path.posix.dirname(file), loaded);
      const resolved = SUFFIXES.map((suffix) => target + suffix)
        .find((candidate) => READABLE.test(candidate) && load(candidate) !== undefined);
      if (!resolved) unreadable.push(`${file}: ${loaded}`);
      else if (resolved.startsWith("scripts/")) files.add(resolved);
    }
  }
  return { entries, files: [...files].sort(), unreadable };
}

describe("release path census", () => {
  const { entries, files, unreadable } = releaseClosure();

  test("the derivation reaches the release scripts, so an empty list cannot pass", () => {
    expect(entries).toEqual(expect.arrayContaining([
      "scripts/checkReleaseAuthority.mjs",
      "scripts/rolloutRelease.mjs",
      "scripts/localConvexBackend.mjs",
    ]));
    // Reached only through an import: PR #1092 changed it and the check asked for no evidence.
    expect(files).toContain("scripts/releaseChecks.mjs");
    // Reached only through a child process: the rehearsal spawns it by name.
    expect(files).toContain("scripts/rehearsalReleaseWorker.mjs");
    expect(unreadable).toEqual([]);
  });

  test("every script in the release path is a gate file", () => {
    expect(files.filter((file) => !isGateFile(file))).toEqual([]);
  });

  // The census reads file paths only. A package script, a local action or a relative name would start code it cannot follow.
  test("the release workflows start code only by file path", () => {
    const scripts = Object.keys(JSON.parse(read("package.json")).scripts);
    for (const workflow of WORKFLOWS) {
      const text = read(workflow);
      expect(unfollowedStarts(text), workflow).toEqual([]);
      expect(text).not.toMatch(/\b(?:npm|pnpm|yarn)\s+run\b|uses:\s*["']?\.\//);
      const commands = [...text.matchAll(/\bpnpm\s+([\w:-]+)/g)].map((m) => m[1]);
      expect(commands.filter((command) => scripts.includes(command))).toEqual([]);
    }
  });

  test("a release script's test is a gate file; files outside the release path stay ordinary", () => {
    expect(isGateFile("scripts/releaseChecks.test.ts")).toBe(true);
    for (const file of ["scripts/contractSkew/cli.mjs", "scripts/contractSkew/needs-evidence-baseline/shard.json"]) {
      expect(isGateFile(file), file).toBe(false);
    }
  });

  test("the prefixes that gated before this census still gate", () => {
    for (const prefix of ["assertRelease", "checkReleaseAuthority", "verifyZeroState", "rolloutProduction"]) {
      expect(isGateFile(`scripts/${prefix}Sample.mjs`), prefix).toBe(true);
    }
  });

  test.each([
    "working-directory: scripts\n        run: node sampleHelper.mjs",
    "run: bash sample.sh",
    "run: |\n          cd scripts && python3 sample.py",
    "run: ./sample.sh",
    "run: node /audit/notMounted.mjs",
  ])("a start the census cannot follow fails it: %s", (step) => {
    expect(unfollowedStarts(step)).not.toEqual([]);
  });

  test("a shell or Python script in the release path fails the census, named by a workflow or by a script", () => {
    const synthetic = new Map([
      ["scripts/releaseSample.sh", "bash scripts/sampleHelper.sh"],
      ["scripts/releaseSample.mjs", 'spawnSync("bash", ["releaseChild.sh"]);'],
      ["scripts/releaseChild.sh", "echo child"],
    ]);
    const workflow = "run: bash scripts/releaseSample.sh\n run: node scripts/releaseSample.mjs";
    const census = releaseClosure([workflow], (file) => synthetic.get(file));
    expect(census.unreadable.filter((problem) => /not JavaScript/.test(problem)).sort()).toEqual([
      expect.stringMatching(/^scripts\/releaseChild\.sh:/),
      expect.stringMatching(/^scripts\/releaseSample\.sh:/),
    ]);
  });

  test("the name of a step is not a start, and does not hide the step's own command", () => {
    expect(unfollowedStarts("- name: Verify source inputs\n  run: node scripts/sample.mjs")).toEqual([]);
    expect(unfollowedStarts("- name: Verify source inputs\n  run: node sample.mjs")).toEqual(["node sample.mjs"]);
  });

  test("a script in a workflow comment is not a start", () => {
    expect(releaseClosure(["      # Example: node scripts/illustrative.mjs\n"], () => "").entries).toEqual([]);
  });

  test("a named script that does not exist fails by name", () => {
    expect(releaseClosure(["run: node scripts/releaseGone.mjs"], () => undefined).unreadable)
      .toEqual(["scripts/releaseGone.mjs: no such file"]);
  });
});
