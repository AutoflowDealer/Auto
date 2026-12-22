/**
 * SCRUM-1151 step 3, part 2: `node scripts/verify/cli.mjs plan --base <sha> --head <sha>`.
 * Needs no secret. Prints the plan as JSON. The map is read from this checkout.
 *
 * Exit: 0 planned or not applicable, 2 could not run, 3 bad arguments.
 */
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseRawDiff } from "../ci/unitTestSelection.mjs";
import { resolveCommit, resolveGit, runGitText } from "../contractSkew/gitExecutable.mjs";
import { planVerify } from "./plan.mjs";

const USAGE = "Usage: node scripts/verify/cli.mjs plan --base <revision> --head <revision>\n";

function revisions([command, ...rest]) {
  const found = {};
  for (let i = 0; i < rest.length; i += 2) found[rest[i]] = rest[i + 1];
  const known = command === "plan" && rest.length === 4 && found["--base"] && found["--head"];
  return known ? { base: found["--base"], head: found["--head"] } : null;
}

function makePlan(root, wanted) {
  const git = resolveGit();
  if (!git) throw new Error("git was not found");
  const base = resolveCommit(git, wanted.base, root);
  const head = resolveCommit(git, wanted.head, root);
  const diff = runGitText(git, ["diff", "--raw", "-z", "--no-renames", "--no-abbrev", "--end-of-options", base, head], { cwd: root });
  const mapText = readFileSync(path.join(root, "regression/feature-map.json"), "utf8").replaceAll("\r\n", "\n");
  return {
    version: 1,
    base,
    head,
    mapDigest: createHash("sha256").update(mapText).digest("hex"),
    ...planVerify({ changed: parseRawDiff(diff), map: JSON.parse(mapText) }),
  };
}

/**
 * @param {string[]} argv
 * @param {{ root: string, stdout: { write(text: string): unknown }, stderr: { write(text: string): unknown } }} io
 * @returns {number}
 */
export function runCli(argv, { root, stdout, stderr }) {
  const wanted = revisions(argv);
  if (!wanted) {
    stderr.write(USAGE);
    return 3;
  }
  try {
    stdout.write(JSON.stringify(makePlan(root, wanted), null, 2) + "\n");
    return 0;
  } catch (error) {
    stderr.write(`CANNOT_RUN: ${error instanceof Error ? error.message : "unknown error"}\n`);
    return 2;
  }
}

// Real paths on both sides: started through a link, the two spellings differ, and a command that then
// did nothing would exit 0, which reads as a pass.
const here = fileURLToPath(import.meta.url);
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(here)) {
  const root = path.resolve(path.dirname(here), "../..");
  process.exitCode = runCli(process.argv.slice(2), { root, stdout: process.stdout, stderr: process.stderr });
}
