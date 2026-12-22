import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  DEPENDENCY_SURFACE,
  StageRefusal,
  runStageCli,
  stageCandidateBackend,
} from "./stageCandidateBackend.mjs";

const roots: string[] = [];

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), "stage-candidate-"));
  roots.push(root);
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return root;
}

const DEPENDENCIES = {
  "package.json": '{"name":"autoflow"}',
  "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
  "pnpm-workspace.yaml": "packages: []\n",
  "convex.json": "{}",
  "tsconfig.json": '{"compilerOptions":{"paths":{"@/*":["./*"]}}}',
  "convex/tsconfig.json": '{"compilerOptions":{"strict":true}}',
  "packages/shared/package.json": '{"name":"@autoflow/shared"}',
  "packages/shared/tsconfig.json": '{"compilerOptions":{}}',
};

function fixture(candidateExtra: Record<string, string> = {}) {
  const trusted = tree({ ...DEPENDENCIES, "convex/old.ts": "old" });
  const candidate = tree({
    ...DEPENDENCIES,
    "convex/deals.ts": "export const x = 1;",
    "convex/_generated/api.d.ts": "export {};",
    "lib/money.ts": "export const m = 2;",
    "packages/shared/src/financing.ts": "export const f = 3;",
    "packages/shared/vitest.config.ts": "not backend",
    "components/Page.tsx": "frontend",
    ...candidateExtra,
  });
  const stageRoot = path.join(tree({}), "stage");
  return { trusted, candidate, stageRoot };
}

function stage(fx: ReturnType<typeof fixture>) {
  return stageCandidateBackend({
    candidateRoot: fx.candidate,
    trustedRoot: fx.trusted,
    stageRoot: fx.stageRoot,
    testedSha: "a".repeat(40),
  });
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("stageCandidateBackend (SCRUM-350 Option C)", () => {
  it("stages only convex/, lib/ and packages/shared/src/ from the candidate, with trusted config, and a manifest", () => {
    const fx = fixture();
    const manifest = stage(fx);

    // convex/tsconfig.json is trusted's copy, so it is not a candidate file.
    expect(manifest.files.map((file) => file.path)).toEqual([
      "convex/_generated/api.d.ts",
      "convex/deals.ts",
      "lib/money.ts",
      "packages/shared/src/financing.ts",
    ]);
    // The workspace package lib/ imports through node_modules (Sol F2 on PR #341).
    expect(readFileSync(path.join(fx.stageRoot, "packages/shared/src/financing.ts"), "utf8")).toBe(
      "export const f = 3;",
    );
    expect(readFileSync(path.join(fx.stageRoot, "packages/shared/package.json"), "utf8")).toBe(
      '{"name":"@autoflow/shared"}',
    );
    expect(existsSync(path.join(fx.stageRoot, "packages/shared/vitest.config.ts"))).toBe(false);
    expect(readFileSync(path.join(fx.stageRoot, "convex/tsconfig.json"), "utf8")).toBe(
      '{"compilerOptions":{"strict":true}}',
    );
    expect(manifest.testedSha).toBe("a".repeat(40));
    expect(manifest.files[1]?.sha256).toMatch(/^[0-9a-f]{64}$/);
    // Frontend and candidate root config never reach the stage.
    expect(existsSync(path.join(fx.stageRoot, "components"))).toBe(false);
    // Root config is TRUSTED's, not the candidate's.
    expect(readFileSync(path.join(fx.stageRoot, "tsconfig.json"), "utf8")).toBe(
      '{"compilerOptions":{"paths":{"@/*":["./*"]}}}',
    );
    // Trusted's own backend source is not mixed in.
    expect(existsSync(path.join(fx.stageRoot, "convex/old.ts"))).toBe(false);
    expect(existsSync(path.join(fx.stageRoot, "node_modules"))).toBe(true);
  });

  it.each(DEPENDENCY_SURFACE)("refuses a candidate that changes %s", (name) => {
    const fx = fixture({ [name]: "changed by the candidate" });
    expect(() => stage(fx)).toThrow(StageRefusal);
    expect(() => stage(fx)).toThrow("Candidate changes " + name);
    expect(existsSync(path.join(fx.stageRoot, "convex"))).toBe(false);
  });

  it("refuses a candidate that removes a dependency file the trusted tree has", () => {
    const fx = fixture();
    rmSync(path.join(fx.candidate, "pnpm-workspace.yaml"));
    expect(() => stage(fx)).toThrow("Candidate removes pnpm-workspace.yaml");
  });

  it("refuses a symlink anywhere in the backend closure", () => {
    const fx = fixture();
    try {
      symlinkSync(path.join(fx.trusted, "tsconfig.json"), path.join(fx.candidate, "lib/leak.json"));
    } catch {
      // Unprivileged Windows cannot create symlinks; CI (Linux) always can.
      return;
    }
    expect(() => stage(fx)).toThrow("Candidate backend contains a symlink: lib/leak.json");
  });

  it("refuses a symlinked ANCESTOR of a staged directory (packages/ -> elsewhere), which lstat of the leaf follows", () => {
    const fx = fixture();
    const elsewhere = tree({
      "shared/package.json": DEPENDENCIES["packages/shared/package.json"],
      "shared/tsconfig.json": DEPENDENCIES["packages/shared/tsconfig.json"],
      "shared/src/evil.ts": "export const e = 1;",
    });
    rmSync(path.join(fx.candidate, "packages"), { recursive: true, force: true });
    try {
      // A junction needs no privilege on Windows; on Linux it is a plain symlink.
      symlinkSync(elsewhere, path.join(fx.candidate, "packages"), "junction");
    } catch {
      return;
    }
    expect(() => stage(fx)).toThrow("symlinked path segment");
    expect(existsSync(path.join(fx.stageRoot, "packages"))).toBe(false);
  });

  it("the workflow entry point stages, writes the manifest and prints only fixed text; a refusal exits 1 with its message", () => {
    const out: string[] = [];
    const err: string[] = [];
    const sink = (lines: string[]) => ({ write: (text: string) => void lines.push(text) });
    const fx = fixture();
    const manifestPath = path.join(tree({}), "manifest.json");
    const code = runStageCli(
      {
        CANDIDATE_ROOT: fx.candidate,
        TRUSTED_ROOT: fx.trusted,
        STAGE_ROOT: fx.stageRoot,
        TESTED_SHA: "b".repeat(40),
        STAGE_MANIFEST_PATH: manifestPath,
      },
      sink(out),
      sink(err),
    );
    expect(code).toBe(0);
    expect(err).toEqual([]);
    expect(out.join("")).toBe(
      "Staged 4 candidate backend files from convex/, lib/, packages/shared/src/ with trusted dependencies.\n",
    );
    expect(JSON.parse(readFileSync(manifestPath, "utf8")).testedSha).toBe("b".repeat(40));

    // A refusal carries its own fixed message; the stage is never half-written.
    const refused = fixture({ "convex/node_modules/x.ts": "x" });
    const refusedErr: string[] = [];
    expect(
      runStageCli(
        { CANDIDATE_ROOT: refused.candidate, TRUSTED_ROOT: refused.trusted, STAGE_ROOT: refused.stageRoot },
        sink([]),
        sink(refusedErr),
      ),
    ).toBe(1);
    expect(refusedErr.join("")).toBe("Candidate backend contains node_modules: convex/node_modules\n");

    // Anything that is not a StageRefusal prints a code, never the underlying
    // message: a valid stage whose manifest cannot be written (missing directory).
    const generic = fixture();
    const unexpected: string[] = [];
    expect(
      runStageCli(
        {
          CANDIDATE_ROOT: generic.candidate,
          TRUSTED_ROOT: generic.trusted,
          STAGE_ROOT: generic.stageRoot,
          STAGE_MANIFEST_PATH: path.join(tree({}), "missing-dir", "manifest.json"),
        },
        sink([]),
        sink(unexpected),
      ),
    ).toBe(1);
    expect(unexpected).toEqual(["Staging failed unexpectedly (ENOENT).\n"]);
  });

  it("the script exits 0 on success and 1 on refusal, which the workflow step depends on", () => {
    const script = path.resolve(process.cwd(), "scripts/intelligence/stageCandidateBackend.mjs");
    const run = (fx: ReturnType<typeof fixture>) =>
      spawnSync(process.execPath, [script], {
        encoding: "utf8",
        env: { ...process.env, CANDIDATE_ROOT: fx.candidate, TRUSTED_ROOT: fx.trusted, STAGE_ROOT: fx.stageRoot },
      });
    const ok = run(fixture());
    expect(ok.status).toBe(0);
    expect(ok.stdout).toMatch(/^Staged 4 candidate backend files from convex\/, lib\/, packages\/shared\/src\/ with trusted dependencies\.\n$/);
    const refused = run(fixture({ "convex/node_modules/x.ts": "x" }));
    expect(refused.status).toBe(1);
    expect(refused.stderr).toBe("Candidate backend contains node_modules: convex/node_modules\n");
  });

  it("refuses a hard link, which would let a staged file alias one outside the tree", () => {
    const fx = fixture();
    linkSync(path.join(fx.candidate, "lib/money.ts"), path.join(fx.candidate, "lib/alias.ts"));
    expect(() => stage(fx)).toThrow("Candidate backend contains a hard link: lib/alias.ts");
  });

  it("refuses a .wasm file, which the Convex bundler loads as raw bytes", () => {
    const fx = fixture({ "convex/blob.WASM": "\0asm" });
    expect(() => stage(fx)).toThrow("Candidate backend contains a .wasm file: convex/blob.WASM");
  });

  it("refuses a nested package.json, which changes module resolution inside the tree", () => {
    const fx = fixture({ "lib/inner/package.json": '{"imports":{"#x":"/etc/passwd"}}' });
    expect(() => stage(fx)).toThrow("nested package.json: lib/inner/package.json");
  });

  it.each([
    "convex/sub/tsconfig.json",
    "lib/tsconfig.json",
    "lib/jsconfig.json",
    "packages/shared/src/tsconfig.build.json",
  ])("refuses a resolution config the bundler would consult: %s (Sol F1 on PR #341)", (name) => {
    // A tsconfig's paths can point an import at any file the bundler can read.
    const fx = fixture({ [name]: '{"compilerOptions":{"paths":{"x":["/proc/self/environ"]}}}' });
    expect(() => stage(fx)).toThrow("Candidate backend contains a resolution config: " + name);
  });

  it("refuses a candidate without the shared workspace package source", () => {
    const fx = fixture();
    rmSync(path.join(fx.candidate, "packages/shared/src"), { recursive: true });
    expect(() => stage(fx)).toThrow();
  });

  it("refuses a node_modules directory inside the backend closure", () => {
    const fx = fixture({ "convex/node_modules/convex/bin/main.js": "evil" });
    expect(() => stage(fx)).toThrow("Candidate backend contains node_modules: convex/node_modules");
  });

  it("refuses a non-empty stage and relative roots", () => {
    const fx = fixture();
    mkdirSync(fx.stageRoot, { recursive: true });
    writeFileSync(path.join(fx.stageRoot, "stale.ts"), "stale");
    expect(() => stage(fx)).toThrow("STAGE_ROOT must be empty");
    expect(() =>
      stageCandidateBackend({ candidateRoot: "candidate", trustedRoot: fx.trusted, stageRoot: fx.stageRoot }),
    ).toThrow("CANDIDATE_ROOT must be an absolute path.");
  });

  it("refuses a candidate whose lib/ is not a plain directory", () => {
    const fx = fixture();
    rmSync(path.join(fx.candidate, "lib"), { recursive: true });
    writeFileSync(path.join(fx.candidate, "lib"), "not a directory");
    expect(() => stage(fx)).toThrow("Candidate lib/ is not a plain directory.");
  });
});

/** The id git itself gives a file's content. */
function gitBlobId(content: string): string {
  const bytes = Buffer.from(content);
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

const BASE_IDS = Object.fromEntries(Object.entries(DEPENDENCIES).map(([name, content]) => [name, gitBlobId(content)]));

/** The controller moved a dependency file after the tested merge was built; the PR did not touch it. */
function behindFixture(name: string, candidateExtra: Record<string, string> = {}) {
  const fx = fixture(candidateExtra);
  writeFileSync(path.join(fx.trusted, name), "changed on main");
  return fx;
}

function stageBehind(fx: ReturnType<typeof fixture>, baseDependencies?: string) {
  return stageCandidateBackend({
    candidateRoot: fx.candidate,
    trustedRoot: fx.trusted,
    baseDependencies,
    stageRoot: fx.stageRoot,
  });
}

describe("a tested merge built on an older main", () => {
  it.each(DEPENDENCY_SURFACE)("stages with trusted's %s when the candidate kept its base's blob", (name) => {
    const fx = behindFixture(name);
    stageBehind(fx, JSON.stringify(BASE_IDS));
    expect(readFileSync(path.join(fx.stageRoot, name), "utf8")).toBe("changed on main");
    expect(existsSync(path.join(fx.stageRoot, "convex/deals.ts"))).toBe(true);
  });

  it.each(DEPENDENCY_SURFACE)("still refuses a candidate that changes %s itself", (name) => {
    const fx = behindFixture(name, { [name]: "changed by the candidate" });
    expect(() => stageBehind(fx, JSON.stringify(BASE_IDS))).toThrow("Candidate changes " + name);
    expect(existsSync(path.join(fx.stageRoot, "convex"))).toBe(false);
  });

  it.each([
    ["no value", undefined],
    ["an empty value", ""],
    ["a cut-off value", JSON.stringify(BASE_IDS).slice(0, 40)],
    ["a list", JSON.stringify(Object.values(BASE_IDS))],
    ["null", "null"],
    ["an id that is not one", JSON.stringify({ ...BASE_IDS, "convex.json": "main" })],
    ["a path outside the dependency files", JSON.stringify({ ...BASE_IDS, "lib/money.ts": BASE_IDS["convex.json"] })],
    ["the id under another path", JSON.stringify({ "convex.json": BASE_IDS["package.json"] })],
    ["an id for other files only", JSON.stringify({ "convex.json": BASE_IDS["convex.json"] })],
  ])("keeps the strict comparison for %s", (_label, value) => {
    expect(() => stageBehind(behindFixture("package.json"), value)).toThrow("Candidate changes package.json");
  });

  it("still refuses a file added or removed, whatever the base holds", () => {
    const added = behindFixture("package.json");
    rmSync(path.join(added.trusted, "convex.json"));
    expect(() => stageBehind(added, JSON.stringify(BASE_IDS))).toThrow("Candidate adds convex.json");
    const removed = behindFixture("package.json");
    rmSync(path.join(removed.candidate, "convex.json"));
    expect(() => stageBehind(removed, JSON.stringify(BASE_IDS))).toThrow("Candidate removes convex.json");
  });

  it("refuses a dependency file that is a folder", () => {
    const fx = fixture();
    rmSync(path.join(fx.candidate, "convex.json"));
    mkdirSync(path.join(fx.candidate, "convex.json"));
    expect(() => stage(fx)).toThrow("Candidate convex.json is not a regular file");
  });

  it("reads the base ids from the environment", () => {
    const fx = behindFixture("package.json");
    const out: string[] = [];
    const sink = { write: (text: string) => out.push(text) };
    const env = {
      CANDIDATE_ROOT: fx.candidate,
      TRUSTED_ROOT: fx.trusted,
      STAGE_ROOT: fx.stageRoot,
      BASE_DEPENDENCIES: JSON.stringify(BASE_IDS),
    };
    expect(runStageCli(env, sink, sink), out.join("")).toBe(0);
  });
});

type Step = { id?: string; name?: string; run?: string; env?: Record<string, string> };
type Job = { steps?: Step[]; outputs?: Record<string, string> };

describe("how the trusted swarm supplies the base ids", () => {
  const source = readFileSync(path.resolve(process.cwd(), ".github/workflows/browser-attack-swarm.yml"), "utf8");
  const jobs = (parse(source, { merge: true }) as { jobs: Record<string, Job> }).jobs;

  it("passes the plan job's value to every staging step", () => {
    const staging = Object.values(jobs).flatMap(({ steps = [] }) =>
      steps.filter((step) => step.name === "Stage exact candidate backend as data"),
    );
    expect(staging).toHaveLength(4);
    for (const step of staging) {
      expect(step.env?.BASE_DEPENDENCIES).toBe("${{ needs.prepare.outputs.base_dependencies }}");
    }
    expect(jobs.prepare?.outputs?.base_dependencies).toBe("${{ steps.provenance.outputs.base_dependencies }}");
    const provenance = jobs.prepare?.steps?.find((step) => step.id === "provenance");
    expect(provenance?.run).toContain('BASE_SHA="$FIRST_PARENT" node scripts/intelligence/baseDependencyEntries.mjs');
  });
});
