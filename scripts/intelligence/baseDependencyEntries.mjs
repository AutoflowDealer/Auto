/**
 * SCRUM-1151: what the trusted swarm's plan job tells the staging step about the tested merge's base.
 *
 * A tested merge built on an older main than the controller differs in a dependency file the pull request
 * never touched. When the controller contains that base, the base's own blob ids of the dependency files
 * are passed on, and stageCandidateBackend.mjs accepts a candidate file that is exactly that blob. Only
 * regular files are named. When it cannot be shown that the controller contains the base, nothing is
 * named, which leaves the staging comparison strict. A failed read of a contained base stops the job.
 */
import { appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isAncestor, resolveGit, runGitText } from "../contractSkew/gitExecutable.mjs";
import { isRunDirectly } from "../contractSkew/runDirectly.mjs";
import { DEPENDENCY_SURFACE } from "./stageCandidateBackend.mjs";

/** `<mode> blob <id>TAB<path>`, a regular non-executable file only. */
const REGULAR_ENTRY = /^100644 blob ([0-9a-f]{40,64})\t(.+)$/s;

/**
 * @param {{ repoRoot: string, base: string, controller: string }} options
 * @returns {Record<string, string> | null} blob ids by path, or null when containment could not be shown
 */
export function baseDependencyEntries({ repoRoot, base, controller }) {
  const git = resolveGit();
  if (!git || !isAncestor(git, base, controller, repoRoot)) return null;
  const listed = runGitText(git, ["ls-tree", "-z", "--full-tree", base, "--", ...DEPENDENCY_SURFACE], { cwd: repoRoot });
  const found = {};
  for (const entry of listed.split("\0")) {
    const [, id, name] = REGULAR_ENTRY.exec(entry) ?? [];
    // ls-tree lists only the paths asked for (a folder as one tree entry, which is not a match).
    if (id) found[name] = id;
  }
  return found;
}

/**
 * The workflow's entry point: environment in, at most one output line.
 * @param {Record<string, string | undefined>} env
 * @param {string} repoRoot
 * @param {{ write(text: string): unknown }} stdout
 */
export function runBaseDependencyCli(env, repoRoot, stdout) {
  const found = baseDependencyEntries({ repoRoot, base: env.BASE_SHA ?? "", controller: env.GITHUB_WORKFLOW_SHA ?? "" });
  if (!found) {
    stdout.write("It could not be shown that the controller contains the tested merge's base; the dependency comparison stays strict.\n");
    return;
  }
  stdout.write(`Dependency files named from the tested merge's base: ${Object.keys(found).length}.\n`);
  appendFileSync(env.GITHUB_OUTPUT ?? "", `base_dependencies=${JSON.stringify(found)}\n`);
}

if (isRunDirectly(import.meta.url)) {
  runBaseDependencyCli(process.env, path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), process.stdout);
}
