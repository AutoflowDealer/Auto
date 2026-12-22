// SCRUM-1178: the literal labels our own client code gives console.error, read
// from this checkout. The repository is public, so a label taken from its source
// is safe to publish; the text that follows it in a real message never is.
// Only console.error: Bombadil 0.8.0's `consoleErrors` extractor keeps level
// "error" alone and joins the first line of each string argument with a space
// (browser/defaults/properties, shipped in the binary).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveTrustedGitExecutable } from "../trustedGit.mjs";

const FOLDERS = ["app", "components", "lib", "hooks"];
const MIN_LABEL_LENGTH = 8;
const SOURCE_FILE = /\.(?:tsx?|jsx?)$/;
const TEST_FILE = /\.(?:test|spec)\.|(?:^|\/)(?:__tests__|node_modules)\//;
// Not `new URL("../../", import.meta.url)`: Vite rewrites that form into an asset URL.
export const repoRoot = () => join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The static start of a console.error first argument, or null when it has none. */
function staticStart(ts, argument) {
  if (argument === undefined) return null;
  // `whole`: the literal is the entire first argument, so only a space may follow it.
  const whole = ts.isStringLiteral(argument) || ts.isNoSubstitutionTemplateLiteral(argument);
  if (!whole && !ts.isTemplateExpression(argument)) return null;
  const text = whole ? argument.text : argument.head.text;
  const [label] = text.split("\n");
  return { label, whole: whole || label !== text };
}

function labelsIn(ts, path, source) {
  const found = [];
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.expression.getText() === "console" &&
      node.expression.name.text === "error"
    ) {
      const start = staticStart(ts, node.arguments[0]);
      if (start && start.label.length >= MIN_LABEL_LENGTH) found.push(start);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true));
  return found;
}

// Reading every client file takes seconds on a busy machine; git names the few
// that mention console.error at once. Without git (or a match) all are listed.
function filesToRead(root, resolveGit) {
  try {
    return execFileSync(resolveGit(), ["grep", "-l", "-z", "-F", "console.error", "--", ...FOLDERS], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .split("\0")
      .filter(Boolean);
  } catch {
    return FOLDERS.filter((folder) => existsSync(join(root, folder))).flatMap((folder) =>
      // A directory may be named like a source file (a route such as `sitemap.ts`).
      readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll("\\", "/")),
    );
  }
}

const sourceFiles = (root, resolveGit) =>
  filesToRead(root, resolveGit).filter((path) => SOURCE_FILE.test(path) && !TEST_FILE.test(path));

/**
 * Every label with the files that use it, longest first. Any failure gives no
 * labels: a message is then classified without them.
 */
export function readConsoleLabels(root, resolveGit = resolveTrustedGitExecutable) {
  try {
    root ??= repoRoot();
    const ts = createRequire(import.meta.url)("typescript");
    const labels = new Map();
    for (const path of sourceFiles(root, resolveGit).sort((a, b) => a.localeCompare(b))) {
      const source = readFileSync(join(root, path), "utf8");
      if (!source.includes("console.error")) continue;
      for (const { label, whole } of labelsIn(ts, path, source)) {
        const seen = labels.get(label) ?? { label, whole, files: [] };
        if (!seen.files.includes(path)) seen.files.push(path);
        seen.whole &&= whole;
        labels.set(label, seen);
      }
    }
    return [...labels.values()].sort((a, b) => b.label.length - a.label.length);
  } catch {
    return [];
  }
}
