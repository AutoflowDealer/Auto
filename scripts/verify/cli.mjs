/**
 * SCRUM-1151 step 3:
 * - `node scripts/verify/cli.mjs plan --base <sha> --head <sha>` needs no secret and prints the plan as
 *   JSON. Exit: 0 planned or not applicable, 2 could not run.
 * - `node scripts/verify/cli.mjs run --plan <file> --out <dir>` drives the plan in CI and prints the
 *   verdict. Exit: the judge's exit code.
 * - `node scripts/verify/cli.mjs report --pr <number>` or `report --run <id> [--attempt <n>]` reads what a
 *   swarm run published, with the GitHub CLI. Exit: the verdict's code, or the code of why there is none
 *   (report.mjs).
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
import { createGitHub, reportRun } from "./report.mjs";
import { mapDigestOf, runVerify } from "./run.mjs";

const USAGE =
  "Usage: node scripts/verify/cli.mjs plan --base <revision> --head <revision>\n" +
  "       node scripts/verify/cli.mjs run --plan <file> --out <directory>\n" +
  "       node scripts/verify/cli.mjs report --pr <number>\n" +
  "       node scripts/verify/cli.mjs report --run <id> [--attempt <number>]\n";
const ANY = /[^]/;
const NUMBER = /^[1-9]\d{0,14}$/;
/** Each command's options, the required ones first, and what each value must look like. */
const COMMANDS = {
  plan: { required: { "--base": ANY, "--head": ANY } },
  run: { required: { "--plan": ANY, "--out": ANY } },
  report: {
    required: {},
    optional: { "--run": NUMBER, "--pr": NUMBER, "--attempt": NUMBER },
    // A run or a pull request, never both; an attempt belongs to a run.
    allows: (found) => found.has("--run") !== found.has("--pr") && !(found.has("--pr") && found.has("--attempt")),
  },
};

function parse([command, ...rest]) {
  if (!Object.hasOwn(COMMANDS, command ?? "") || rest.length % 2) return null;
  const { required, optional = {}, allows = () => true } = COMMANDS[command];
  const options = { ...required, ...optional };
  const found = new Map();
  for (let i = 0; i < rest.length; i += 2) {
    const [name, value] = [rest[i], rest[i + 1]];
    if (!Object.hasOwn(options, name) || found.has(name) || !options[name].test(value)) return null;
    found.set(name, value);
  }
  if (!Object.keys(required).every((name) => found.has(name)) || !allows(found)) return null;
  return { command, values: Object.keys(options).map((name) => found.get(name)) };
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
 *   env?: Record<string, string | undefined>,
 *   github?: { api(route: string): any, download(route: string, file: string): void } }} io
 * @returns {number}
 */
export function runCli(argv, { root, stdout, stderr, env = process.env, github }) {
  const wanted = parse(argv);
  if (!wanted) {
    stderr.write(USAGE);
    return 3;
  }
  try {
    if (wanted.command === "report") {
      const [runId, prNumber, attempt] = wanted.values.map((value) => (value ? Number(value) : undefined));
      const report = reportRun({
        runId,
        prNumber,
        attempt,
        github: github ?? createGitHub({ root, env }),
      });
      stdout.write([`Outcome: ${report.outcome} (exit ${report.exitCode})`, ...report.lines, ""].join("\n"));
      return report.exitCode;
    }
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
