/**
 * SCRUM-1151 step 3:
 * - `node scripts/verify/cli.mjs plan --base <sha> --head <sha>` needs no secret and prints the plan as
 *   JSON. Exit: 0 planned or not applicable, 2 could not run.
 * - `node scripts/verify/cli.mjs run --plan <file> --out <dir>` drives the plan in CI and prints the
 *   verdict. Exit: the judge's exit code.
 *
 * Bad arguments exit 3. The map is read from this checkout.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseRawDiff } from "../ci/unitTestSelection.mjs";
import { resolveCommit, resolveGit, runGitText } from "../contractSkew/gitExecutable.mjs";
import { isRunDirectly } from "../contractSkew/runDirectly.mjs";
import { planVerify } from "./plan.mjs";
import { mapDigestOf, runVerify } from "./run.mjs";

const USAGE =
  "Usage: node scripts/verify/cli.mjs plan --base <revision> --head <revision>\n" +
  "       node scripts/verify/cli.mjs run --plan <file> --out <directory>\n";
const OPTIONS = { plan: ["--base", "--head"], run: ["--plan", "--out"] };

function parse([command, ...rest]) {
  const found = {};
  for (let i = 0; i < rest.length; i += 2) found[rest[i]] = rest[i + 1];
  const wanted = OPTIONS[command];
  const known = wanted && rest.length === 4 && wanted.every((name) => found[name]);
  return known ? { command, values: wanted.map((name) => found[name]) } : null;
}

function makePlan(root, [baseRevision, headRevision]) {
  const git = resolveGit();
  if (!git) throw new Error("git was not found");
  const base = resolveCommit(git, baseRevision, root);
  const head = resolveCommit(git, headRevision, root);
  const diff = runGitText(git, ["diff", "--raw", "-z", "--no-renames", "--no-abbrev", "--end-of-options", base, head], { cwd: root });
  const mapText = readFileSync(path.join(root, "regression/feature-map.json"), "utf8");
  return {
    version: 1,
    base,
    head,
    mapDigest: mapDigestOf(mapText),
    ...planVerify({ changed: parseRawDiff(diff), map: JSON.parse(mapText) }),
  };
}

/**
 * @param {string[]} argv
 * @param {{ root: string, stdout: { write(text: string): unknown }, stderr: { write(text: string): unknown },
 *   env?: Record<string, string | undefined> }} io
 * @returns {number}
 */
export function runCli(argv, { root, stdout, stderr, env = process.env }) {
  const wanted = parse(argv);
  if (!wanted) {
    stderr.write(USAGE);
    return 3;
  }
  try {
    if (wanted.command === "run") {
      const [planFile, out] = wanted.values;
      const plan = JSON.parse(readFileSync(path.resolve(planFile), "utf8"));
      const verdict = runVerify({ plan, out: path.resolve(out), root, env });
      stdout.write(JSON.stringify(verdict, null, 2) + "\n");
      return verdict.exitCode;
    }
    stdout.write(JSON.stringify(makePlan(root, wanted.values), null, 2) + "\n");
    return 0;
  } catch (error) {
    stderr.write(`CANNOT_RUN: ${error instanceof Error ? error.message : "unknown error"}\n`);
    return 2;
  }
}

// The shared check follows links: a command that did nothing would exit 0, which reads as a pass.
if (isRunDirectly(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  process.exitCode = runCli(process.argv.slice(2), { root, stdout: process.stdout, stderr: process.stderr });
}
