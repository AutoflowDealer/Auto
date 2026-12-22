import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Stages the PR candidate's Convex backend as DATA for a trusted deploy
 * (SCRUM-350 Option C).
 *
 * The Convex preview credential is project-wide (run 36114902831), so the
 * candidate backend may only be deployed by code the candidate cannot change.
 * This runs with no credential at all and produces a directory the trusted CLI
 * deploys from inside a container that sees nothing else:
 *
 * - only `convex/`, `lib/` and `packages/shared/src/` are taken from the
 *   candidate — the backend's import closure (convex/ reaches lib/, and lib/
 *   reaches the `@autoflow/shared` workspace package through its trusted
 *   node_modules link). Anything else it reaches for is absent, so the bundle
 *   fails closed, and auditStagedBackendInputs.mjs refuses every read channel
 *   found so far (it models the CLI; unknown channels are tracked in SCRUM-745);
 * - every dependency, CLI-configuration, package-metadata and tsconfig file is
 *   TRUSTED's copy, and a PR that changes one is refused: its lockfile would
 *   decide which code runs beside the key, and a tsconfig's `paths` can point
 *   the bundler anywhere, so no other tsconfig or jsconfig is staged. The
 *   candidate's copy must be byte-identical to TRUSTED's, or, when main has
 *   moved the file since, be the blob the tested merge's base holds for it
 *   (BASE_DEPENDENCIES, named by baseDependencyEntries.mjs only for a base that
 *   TRUSTED already contains);
 * - symlinks, hard links and special files are refused (a link is how a file
 *   outside the stage gets read into the bundle), as are `.wasm` files (the
 *   Convex bundler loads them as raw bytes) and nested `package.json` files
 *   (they change module resolution inside the tree).
 *
 * Refusals name a fixed reason and a repository-relative path, never file
 * contents: the output reaches public Actions logs.
 */

export const STAGED_DIRECTORIES = Object.freeze(["convex", "lib", "packages/shared/src"]);
export const DEPENDENCY_SURFACE = Object.freeze([
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "convex.json",
  // The root config resolves lib/'s "@/..." imports; a candidate change to it
  // would deploy a backend resolved differently from the candidate's (Sol R2).
  "tsconfig.json",
  // Inside or beside the staged directories; esbuild reads them to resolve.
  "convex/tsconfig.json",
  "packages/shared/package.json",
  "packages/shared/tsconfig.json",
]);
const RESOLUTION_CONFIG = /^(ts|js)config.*\.json$/i;

export class StageRefusal extends Error {
  constructor(message) {
    super(message);
    this.name = "StageRefusal";
  }
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

const BLOB_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/**
 * The blob ids of the tested merge's base, by path: empty when there is no value, null when the value is
 * not exactly that shape.
 */
function parseBaseDependencies(text) {
  let value;
  try {
    value = JSON.parse(text || "{}");
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  const valid = entries.every(([name, id]) => DEPENDENCY_SURFACE.includes(name) && typeof id === "string" && BLOB_ID.test(id));
  return valid ? new Map(entries) : null;
}

/** The id git gives these bytes as a blob, in the object format the expected id is written in. */
function blobId(bytes, expected) {
  const algorithm = expected.length === 40 ? "sha1" : "sha256";
  return createHash(algorithm).update("blob " + bytes.length + "\0").update(bytes).digest("hex");
}

/**
 * The bytes of a regular file, opened once and checked on that handle: null when there is no such
 * file, undefined when it is something else. A link is not followed where the platform can say so.
 */
function readRegularFile(file) {
  let handle;
  try {
    handle = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    if (error.code === "ELOOP") return undefined;
    throw error;
  }
  try {
    return fstatSync(handle).isFile() ? readFileSync(handle) : undefined;
  } finally {
    closeSync(handle);
  }
}

/** Trusted's copy of a dependency file, null when it has none. Anything but a regular file is refused. */
function readTrusted(trustedRoot, name) {
  const bytes = readRegularFile(path.join(trustedRoot, name));
  if (bytes === undefined) throw new StageRefusal("Trusted " + name + " is not a regular file.");
  return bytes;
}

/** Trusted's bytes by name, the ones compared here and the ones to stage. */
function assertDependencySurfaceUnchanged(candidateRoot, trustedRoot, base) {
  const staged = new Map();
  for (const name of DEPENDENCY_SURFACE) {
    const candidate = readRegularFile(path.join(candidateRoot, name));
    const trusted = readTrusted(trustedRoot, name);
    if ((candidate === null) !== (trusted === null)) {
      throw new StageRefusal(
        "Candidate " + (candidate === null ? "removes" : "adds") + " " + name +
          "; the trusted lane deploys only with trusted dependencies.",
      );
    }
    if (candidate === null) continue;
    if (candidate === undefined) {
      throw new StageRefusal("Candidate " + name + " is not a regular file.");
    }
    const keptFromBase = base.has(name) && blobId(candidate, base.get(name)) === base.get(name);
    if (!trusted?.equals(candidate) && !keptFromBase) {
      throw new StageRefusal(
        "Candidate changes " + name +
          "; the trusted lane deploys only with trusted dependencies.",
      );
    }
    staged.set(name, trusted);
  }
  return staged;
}
function collectFiles(candidateRoot, relativeDir, files) {
  const absoluteDir = path.join(candidateRoot, relativeDir);
  const entries = readdirSync(absoluteDir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  for (const entry of entries) {
    const relative = relativeDir + "/" + entry.name;
    if (entry.name === "." || entry.name === ".." || /[\\/\0]/.test(entry.name)) {
      throw new StageRefusal("Candidate path has an unsafe name: " + relative);
    }
    const stat = lstatSync(path.join(candidateRoot, relative));
    if (stat.isSymbolicLink()) {
      throw new StageRefusal("Candidate backend contains a symlink: " + relative);
    }
    if (stat.isDirectory()) {
      if (entry.name === "node_modules") {
        throw new StageRefusal("Candidate backend contains node_modules: " + relative);
      }
      collectFiles(candidateRoot, relative, files);
      continue;
    }
    if (!stat.isFile()) {
      throw new StageRefusal("Candidate backend contains a special file: " + relative);
    }
    if (stat.nlink !== 1) {
      throw new StageRefusal("Candidate backend contains a hard link: " + relative);
    }
    if (DEPENDENCY_SURFACE.includes(relative)) {
      // Compared byte-for-byte above; trusted's copy is staged below.
      continue;
    }
    if (RESOLUTION_CONFIG.test(entry.name)) {
      throw new StageRefusal("Candidate backend contains a resolution config: " + relative);
    }
    if (entry.name === "package.json") {
      throw new StageRefusal("Candidate backend contains a nested package.json: " + relative);
    }
    if (entry.name.toLowerCase().endsWith(".wasm")) {
      throw new StageRefusal("Candidate backend contains a .wasm file: " + relative);
    }
    files.push(relative);
  }
}

/**
 * @param {{ candidateRoot: string, trustedRoot: string, baseDependencies?: string, stageRoot: string, testedSha?: string }} options
 * @returns {{ version: 1, testedSha: string | null, files: Array<{ path: string, sha256: string, bytes: number }> }}
 */
export function stageCandidateBackend({ candidateRoot, trustedRoot, baseDependencies, stageRoot, testedSha }) {
  for (const [label, value] of [
    ["CANDIDATE_ROOT", candidateRoot],
    ["TRUSTED_ROOT", trustedRoot],
    ["STAGE_ROOT", stageRoot],
  ]) {
    if (!value || !path.isAbsolute(value)) {
      throw new StageRefusal(label + " must be an absolute path.");
    }
  }
  if (existsSync(stageRoot) && readdirSync(stageRoot).length > 0) {
    throw new StageRefusal("STAGE_ROOT must be empty; refusing to mix stages.");
  }

  const base = parseBaseDependencies(baseDependencies) ?? new Map();
  const dependencies = assertDependencySurfaceUnchanged(candidateRoot, trustedRoot, base);

  const files = [];
  for (const directory of STAGED_DIRECTORIES) {
    // lstat follows symlinked ANCESTORS (packages/ -> elsewhere), so check
    // every segment, not just the leaf.
    let walked = candidateRoot;
    for (const segment of directory.split("/")) {
      walked = path.join(walked, segment);
      if (lstatSync(walked).isSymbolicLink()) {
        throw new StageRefusal("Candidate " + directory + "/ has a symlinked path segment.");
      }
    }
    const stat = lstatSync(path.join(candidateRoot, directory));
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new StageRefusal("Candidate " + directory + "/ is not a plain directory.");
    }
    collectFiles(candidateRoot, directory, files);
  }

  const manifest = [];
  for (const relative of files) {
    const source = path.join(candidateRoot, relative);
    const target = path.join(stageRoot, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    const bytes = readFileSync(source);
    writeFileSync(target, bytes, { flag: "wx" });
    manifest.push({ path: relative, sha256: sha256(bytes), bytes: bytes.length });
  }
  // Trusted copies the CLI and esbuild read from the stage.
  for (const [name, bytes] of dependencies) {
    mkdirSync(path.dirname(path.join(stageRoot, name)), { recursive: true });
    writeFileSync(path.join(stageRoot, name), bytes, { flag: "wx" });
  }
  // The mount point for the trusted node_modules. Created here so docker never
  // has to create it inside a read-only bind.
  mkdirSync(path.join(stageRoot, "node_modules"), { recursive: true });

  return { version: 1, testedSha: testedSha ?? null, files: manifest };
}

/**
 * The workflow's entry point: environment in, fixed text out, an exit code.
 * Exported so the tests exercise it in-process.
 * @param {Record<string, string | undefined>} env
 * @param {{ write(text: string): unknown }} stdout
 * @param {{ write(text: string): unknown }} stderr
 * @returns {number}
 */
export function runStageCli(env, stdout, stderr) {
  // Never the value: it reaches public logs.
  if (parseBaseDependencies(env.BASE_DEPENDENCIES) === null) {
    stdout.write("BASE_DEPENDENCIES was not readable and is ignored; the dependency comparison stays strict.\n");
  }
  try {
    const manifest = stageCandidateBackend({
      candidateRoot: env.CANDIDATE_ROOT ?? "",
      trustedRoot: env.TRUSTED_ROOT ?? "",
      baseDependencies: env.BASE_DEPENDENCIES,
      stageRoot: env.STAGE_ROOT ?? "",
      testedSha: env.TESTED_SHA,
    });
    if (env.STAGE_MANIFEST_PATH) {
      writeFileSync(env.STAGE_MANIFEST_PATH, JSON.stringify(manifest, null, 2) + "\n");
    }
    stdout.write(
      "Staged " + manifest.files.length + " candidate backend files from " +
        STAGED_DIRECTORIES.join("/, ") + "/ with trusted dependencies.\n",
    );
    return 0;
  } catch (error) {
    stderr.write(
      (error instanceof StageRefusal
        ? error.message
        : "Staging failed unexpectedly (" + String(error?.code ?? "no code") + ").") + "\n",
    );
    return 1;
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : undefined;
if (invokedPath && invokedPath === fileURLToPath(import.meta.url)) {
  const code = runStageCli(process.env, process.stdout, process.stderr);
  if (code !== 0) process.exit(code);
}
