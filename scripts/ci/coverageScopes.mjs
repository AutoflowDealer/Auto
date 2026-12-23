/**
 * SCRUM-1151: the run phase writes two slice maps from one set of blobs, so each
 * map keeps only the files of its own report: the unit report holds the
 * `coverage.include` list of vitest.config.ts, the Sonar report the Sonar scope.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

// Strings are matched first so that `"**\/*.ts"` is never read as a comment.
const stringsOrComments = /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;

/**
 * Reads `coverage.include` from vitest.config.ts. It accepts one array of quoted,
 * literal, repo-relative paths and throws on anything else: a list read
 * differently from how Vitest reads it would change what the gate measures.
 */
export function readCoverageInclude(configPath) {
  const refuse = (why) => {
    throw new Error(`${configPath}: ${why}`);
  };
  const source = readFileSync(configPath, "utf8").replace(stringsOrComments, (_match, text) => text ?? "");
  // Same length as `source`, with string contents blanked, so braces and keys are only found in code.
  const code = source.replace(stringsOrComments, (text) => `"${"_".repeat(text.length - 2)}"`);
  const blocks = [...code.matchAll(/\bcoverage\s*:\s*\{/g)];
  if (blocks.length !== 1) refuse(`expected one coverage block, found ${blocks.length}.`);
  const start = blocks[0].index + blocks[0][0].length;
  let end = start;
  for (let depth = 1; depth > 0; end += 1) {
    if (end >= code.length) refuse("the coverage block is not closed.");
    if (code[end] === "{") depth += 1;
    if (code[end] === "}") depth -= 1;
  }
  const block = code.slice(start, end);
  if (block.includes("...")) refuse("the coverage block holds a spread, which could replace the include list.");
  const keys = [...source.slice(start, end).matchAll(/(?<![\w$])["']?include["']?\s*:/g)];
  if (keys.length !== 1) refuse(`expected one coverage include array, found ${keys.length}.`);
  const array = /^\s*\[([^\]]*)\]\s*(?=[,}])/.exec(source.slice(start + keys[0].index + keys[0][0].length, end));
  if (!array) refuse("coverage include is not a plain array literal.");
  const items = array[1].split(",").map((item) => item.trim());
  if (items.at(-1) === "") items.pop();
  if (items.length === 0) refuse("coverage include is empty.");
  const files = items.map((item) => {
    const file = /^(["'])([\w.\-/]+)\1$/.exec(item)?.[2];
    if (!file || file.split("/").some((part) => part === "" || part === "." || part === "..")) {
      refuse(`coverage include entry ${JSON.stringify(item)} is not a quoted, literal, repo-relative path.`);
    }
    return file;
  });
  const repeated = files.find((file, index) => files.indexOf(file) !== index);
  if (repeated) refuse(`coverage include names ${repeated} twice.`);
  return files;
}

/** A coverage key (absolute, Windows or POSIX) as a repo-relative path with forward slashes. */
function repoRelative(root, file) {
  const paths = /^[A-Za-z]:/.test(root) ? path.win32 : path.posix;
  return paths.relative(root, file).replaceAll("\\", "/");
}

export function unitReportFiles(root, include) {
  const listed = new Set(include);
  return (file) => listed.has(repoRelative(root, file));
}

export function sonarReportFiles(root) {
  return (file) => /^(?:convex|scripts|quality\/guardrails|quality\/eslint)\//.test(repoRelative(root, file));
}
