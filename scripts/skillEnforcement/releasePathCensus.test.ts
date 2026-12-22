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
function scan(file: string) {
  const loads: (string | null)[] = [];
  const named: string[] = [];
  const visit = (node: ts.Node) => {
    const loaded = specifier(node);
    if (loaded !== undefined) loads.push(loaded);
    if (ts.isStringLiteralLike(node) && /^[\w./-]+\.[cm]?[jt]s$/.test(node.text)) {
      named.push(node.text, path.posix.join(path.posix.dirname(file), node.text));
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest));
  const started = named.filter((name) => name.startsWith("scripts/") && existsSync(path.join(ROOT, name)));
  return { loads, started };
}

/** The scripts the workflows name, then everything under scripts/ that those import or start, directly or not. */
function releaseClosure() {
  const entries = [...new Set(WORKFLOWS.flatMap((workflow) => read(workflow).match(SCRIPT_PATH) ?? []))];
  const files = new Set(entries);
  const unreadable: string[] = [];
  for (const file of files) { // a Set visits the members added during the walk
    const { loads, started } = scan(file);
    for (const name of started) files.add(name);
    for (const loaded of loads) {
      if (loaded === null) unreadable.push(`${file}: computed import`);
      if (!loaded?.startsWith(".")) continue;
      const target = path.posix.join(path.posix.dirname(file), loaded);
      const resolved = SUFFIXES.map((suffix) => target + suffix)
        .find((candidate) => /\.[cm]?[jt]s$/.test(candidate) && existsSync(path.join(ROOT, candidate)));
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

  // The census reads file paths only. A package script or a local action would start code it cannot follow.
  test("the release workflows start code only by file path", () => {
    const scripts = Object.keys(JSON.parse(read("package.json")).scripts);
    for (const workflow of WORKFLOWS) {
      const text = read(workflow);
      expect(text).not.toMatch(/\b(?:npm|pnpm|yarn)\s+run\b|uses:\s*["']?\.\//);
      const commands = [...text.matchAll(/\bpnpm\s+([\w:-]+)/g)].map((m) => m[1]);
      expect(commands.filter((command) => scripts.includes(command))).toEqual([]);
    }
  });

  test("a release script's test is a gate file; files outside the release path stay ordinary", () => {
    expect(isGateFile("scripts/releaseChecks.test.ts")).toBe(true);
    for (const file of ["scripts/contractSkew/cli.mjs", "scripts/contractSkew/needs-evidence-baseline/shard.json", "scripts/trustedGit.mjs"]) {
      expect(isGateFile(file), file).toBe(false);
    }
  });
});
