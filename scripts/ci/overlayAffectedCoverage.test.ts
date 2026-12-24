/**
 * SCRUM-1149 phase 2(e): an affected run covers only part of the tree, so the report Sonar reads is the base
 * commit's report with the records of the files this pull request changed taken from the affected run.
 * The git cases use a real repository; the expected reports are written out literally.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { resolveTrustedGitExecutable } from "../trustedGit.mjs";
import { changedPaths, overlayLcov, runCli } from "./overlayAffectedCoverage.mjs";

const { validateLcovSources } = createRequire(import.meta.url)("../validateLcovSources.cjs");
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "overlayAffectedCoverage.mjs");

const rec = (file: string, hits: number) => `TN:\nSF:${file}\nDA:1,${hits}\nend_of_record\n`;

const modified = (...files: string[]) => files.map((file) => ({ status: "M", path: file }));

const temps: string[] = [];
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "overlay-"));
  temps.push(dir);
  return dir;
};
afterAll(() => temps.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

describe("overlayLcov", () => {
  test("takes changed files from the affected run and everything else from the base, sorted by path", () => {
    const base = rec("convex/z.ts", 1) + rec("convex/b.ts", 2) + rec("convex/gone.ts", 3) + rec("convex/a.ts", 4);
    const affected = rec("convex/new.ts", 5) + rec("convex/b.ts", 6) + rec("convex/a.ts", 0);
    const changes = [...modified("convex/b.ts", "convex/new.ts"), { status: "D", path: "convex/gone.ts" }];
    expect(overlayLcov({ base, affected, changes })).toBe(
      "TN:\nSF:convex/a.ts\nDA:1,4\nend_of_record\n" +
        "TN:\nSF:convex/b.ts\nDA:1,6\nend_of_record\n" +
        "TN:\nSF:convex/new.ts\nDA:1,5\nend_of_record\n" +
        "TN:\nSF:convex/z.ts\nDA:1,1\nend_of_record\n",
    );
  });

  test("normalises CRLF and SF backslashes, and keeps the rest of a record byte for byte", () => {
    const base = "SF:convex\\a.ts\r\nFN:1,a\\b\r\nDA:1,1\r\nend_of_record\r\n";
    const affected = "TN:unit\r\nSF:convex\\c.ts\r\nDA:2,0  \r\nend_of_record";
    expect(overlayLcov({ base, affected, changes: modified("convex/c.ts") })).toBe(
      "SF:convex/a.ts\nFN:1,a\\b\nDA:1,1\nend_of_record\nTN:unit\nSF:convex/c.ts\nDA:2,0  \nend_of_record\n",
    );
  });

  test.each([
    ["no SF record", "", /no SF record/],
    ["only a test name", "TN:\n", /without end_of_record/],
    ["a record without SF", "TN:\nend_of_record\n", /without SF/],
    ["text outside a record", `${rec("convex/a.ts", 1)}DA:2,1\n`, /outside a record/],
    ["a record without end_of_record", "SF:convex/a.ts\nDA:1,1\n", /without end_of_record/],
    ["a record running into the next one", `SF:convex/a.ts\n${rec("convex/b.ts", 1)}`, /without end_of_record/],
    ["two SF lines in one record", "SF:convex/a.ts\nSF:convex/b.ts\nend_of_record\n", /without end_of_record/],
    // Sonar's reader would count this hit for the file of the previous record.
    ["data before the SF line", "TN:\nDA:1,99\nSF:convex/a.ts\nend_of_record\n", /before its SF line/],
    ["the same file twice", rec("convex/a.ts", 1) + rec("convex\\a.ts", 1), /more than once/],
  ])("refuses %s in either input", (_label, bad, message) => {
    const good = rec("convex/ok.ts", 1);
    expect(() => overlayLcov({ base: bad, affected: good, changes: []})).toThrow(message);
    expect(() => overlayLcov({ base: good, affected: bad, changes: []})).toThrow(message);
  });
});

// One repository: the base commit, then a head that modifies, adds, deletes and renames.
let repo = "";
let baseSha = "";
let headSha = "";
const git = (...args: string[]) =>
  execFileSync(resolveTrustedGitExecutable(), ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
  }).trim();
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};

beforeAll(() => {
  repo = tempDir();
  git("init", "-q");
  write("convex/keep.ts", "export const keep = 1;\n");
  write("convex/mod.ts", "export const mod = 1;\n");
  write("convex/gone.ts", "export const gone = 1;\n");
  write("convex/old name.ts", "export const renamed = 'same content on both sides';\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  baseSha = git("rev-parse", "HEAD");
  write("convex/mod.ts", "export const mod = 2;\n");
  write("convex/added.ts", "export const added = 1;\n");
  fs.rmSync(path.join(repo, "convex/gone.ts"));
  git("mv", "convex/old name.ts", "convex/new name.ts");
  git("add", "-A");
  git("commit", "-q", "-m", "head");
  headSha = git("rev-parse", "HEAD");
});

describe("changedPaths", () => {
  test("lists every side of the change, a rename as a delete and an add", () => {
    expect(changedPaths(repo, baseSha, headSha).map(({ status, path: file }) => ({ status, path: file }))).toEqual([
      { status: "A", path: "convex/added.ts" },
      { status: "D", path: "convex/gone.ts" },
      { status: "M", path: "convex/mod.ts" },
      { status: "A", path: "convex/new name.ts" },
      { status: "D", path: "convex/old name.ts" },
    ]);
  });

  test.each(["main", "abc123", "", undefined])("refuses %j as a commit id on either side", (sha) => {
    expect(() => changedPaths(repo, sha as string, headSha)).toThrow(/40-hex/);
    expect(() => changedPaths(repo, baseSha, sha as string)).toThrow(/40-hex/);
  });

  test("throws when git fails", () => {
    expect(() => changedPaths(repo, "0".repeat(40), headSha)).toThrow();
  });
});

const BASE_LCOV = rec("convex/keep.ts", 7) + rec("convex/mod.ts", 1) + rec("convex/gone.ts", 1) + rec("convex/old name.ts", 1);
const AFFECTED_LCOV = rec("convex/keep.ts", 0) + rec("convex/mod.ts", 9) + rec("convex/added.ts", 2) + rec("convex/new name.ts", 3);
const RESULT =
  "TN:\nSF:convex/added.ts\nDA:1,2\nend_of_record\n" +
  "TN:\nSF:convex/keep.ts\nDA:1,7\nend_of_record\n" +
  "TN:\nSF:convex/mod.ts\nDA:1,9\nend_of_record\n" +
  "TN:\nSF:convex/new name.ts\nDA:1,3\nend_of_record\n";

// Three bytes that are not UTF-8 and decode to one U+FFFD, which is three bytes too.
const BAD_UTF8 = Buffer.concat([Buffer.from("TN:"), Buffer.from([0xf0, 0x90, 0x80]), Buffer.from(`\n${BASE_LCOV.slice(4)}`)]);

type Setup = { base?: string | Buffer; affected?: string | null; manifest?: unknown; selection?: unknown; runId?: string; sha?: string; githubSha?: string };

/** The five arguments and the environment of one command line, with real files behind them. */
function setup(over: Setup = {}) {
  const root = tempDir();
  const dir = path.join(root, "coverage");
  const baseDir = path.join(root, "base");
  const selection = path.join(root, "selection.json");
  fs.mkdirSync(dir);
  fs.mkdirSync(baseDir);
  const base = over.base ?? BASE_LCOV;
  const affected = over.affected === undefined ? AFFECTED_LCOV : over.affected;
  if (affected !== null) fs.writeFileSync(path.join(dir, "lcov.info"), affected);
  fs.writeFileSync(path.join(baseDir, "lcov.info"), base);
  const manifest = "manifest" in over ? over.manifest : manifestFor({}, base);
  if (manifest !== undefined) {
    fs.writeFileSync(path.join(baseDir, "coverage-provenance.json"), typeof manifest === "string" ? manifest : JSON.stringify(manifest));
  }
  const chosen = "selection" in over ? over.selection : { mode: "affected", selected: ["convex/a.test.ts", "convex/b.test.ts"] };
  fs.writeFileSync(selection, typeof chosen === "string" ? chosen : JSON.stringify(chosen));
  const argv = [dir, baseDir, over.sha ?? baseSha, over.runId ?? "77", selection];
  const env = { GITHUB_SHA: over.githubSha ?? headSha, GITHUB_RUN_ID: "9" };
  return { dir, baseDir, argv, env };
}

const run = (over: Setup = {}) => {
  const made = setup(over);
  const lines: string[] = [];
  const out = { log: (l: string) => lines.push(l), error: (l: string) => lines.push(l) };
  const status = runCli(made.argv, made.env, out, repo);
  return { ...made, status, lines };
};

const manifestFor = (over: Record<string, unknown>, base: string | Buffer = BASE_LCOV) => ({
  sha: baseSha,
  mode: "full",
  lcovBytes: Buffer.byteLength(base),
  lcovSha256: createHash("sha256").update(base).digest("hex"),
  ...over,
});

describe("runCli", () => {
  test("writes the overlaid report, the tested merge and where it came from", () => {
    const { dir, status, lines } = run();
    expect(lines.join("\n")).not.toContain("::error::");
    expect(status).toBe(0);
    expect(fs.readFileSync(path.join(dir, "lcov.info"), "utf8")).toBe(RESULT);
    expect(fs.readFileSync(path.join(dir, "tested-merge-sha.txt"), "utf8")).toBe(`${headSha}\n`);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "coverage-provenance.json"), "utf8"))).toMatchObject({
      sha: headSha,
      run_id: "9",
      mode: "affected",
      selectedFiles: 2,
      reusedFromSha: baseSha,
      reusedFromRunId: "77",
      sfRecords: 4,
      daRecords: 4,
      lcovBytes: Buffer.byteLength(RESULT),
      lcovSha256: createHash("sha256").update(RESULT).digest("hex"),
    });
  });

  test("the written report passes the trusted LCOV validator against the head checkout", () => {
    const { dir, status } = run();
    expect(status).toBe(0);
    expect(validateLcovSources(fs.readFileSync(path.join(dir, "lcov.info"), "utf8"), { candidateRoot: repo })).toBe(4);
  });

  test.each(["queue-reuse", "docs-only"])("accepts a %s base report", (mode) => {
    expect(run({ manifest: manifestFor({ mode }) }).status).toBe(0);
  });

  test("a changed file that neither report covers is not refused", () => {
    const without = BASE_LCOV.replace(rec("convex/mod.ts", 1), "");
    expect(run({ base: without, affected: rec("convex/added.ts", 2) }).status).toBe(0);
  });

  const refusals: [string, () => Setup, RegExp][] = [
    ["a changed file that lost its coverage", () => ({ affected: rec("convex/added.ts", 2) }), /convex\/mod\.ts/],
    ["an affected report that covers a deleted file", () => ({ affected: AFFECTED_LCOV + rec("convex/gone.ts", 1) }), /deleted files: convex\/gone\.ts/],
    ["an affected report that covers a file's old name", () => ({ affected: AFFECTED_LCOV + rec("convex/old name.ts", 1) }), /deleted files: convex\/old name\.ts/],
    ["a digest of the decoded text instead of the bytes", () => ({ base: BAD_UTF8, manifest: manifestFor({}, BAD_UTF8.toString("utf8")) }), /'lcovBytes'|'lcovSha256'/],
    ["no affected lcov.info", () => ({ affected: null }), /lcov\.info/],
    ["an unreadable affected report", () => ({ affected: "junk\n" }), /outside a record/],
    ["no base manifest", () => ({ manifest: undefined }), /coverage-provenance/],
    ["a base manifest that is not JSON", () => ({ manifest: "{" }), /JSON/],
    ["a null base manifest", () => ({ manifest: "null" }), /'sha'/],
    ["a base manifest of another commit", () => ({ manifest: manifestFor({ sha: headSha }) }), /'sha'/],
    ["an affected base report", () => ({ manifest: manifestFor({ mode: "affected" }) }), /'mode'/],
    ["another byte length", () => ({ manifest: manifestFor({ lcovBytes: 1 }) }), /'lcovBytes'/],
    ["another SHA-256", () => ({ manifest: manifestFor({ lcovSha256: "0".repeat(64) }) }), /'lcovSha256'/],
    ["a short base sha", () => ({ sha: "main", manifest: manifestFor({ sha: "main" }) }), /40-hex/],
    ["a base that is not the merge's first parent", () => ({ sha: headSha, manifest: manifestFor({ sha: headSha }) }), /first parent/],
    ["a base commit git does not have", () => ({ sha: "0".repeat(40), manifest: manifestFor({ sha: "0".repeat(40) }) }), /git|bad object/i],
    ["no merge sha", () => ({ githubSha: "" }), /40-hex/],
    ["a run id that is not numeric", () => ({ runId: "x" }), /run id/],
    ["a selection that is not JSON", () => ({ selection: "{" }), /JSON/],
    ["a selection of another mode", () => ({ selection: { mode: "full", selected: ["a"] } }), /selection/],
    ["an empty selection", () => ({ selection: { mode: "affected", selected: [] } }), /selection/],
    ["a selection without a list", () => ({ selection: { mode: "affected" } }), /selection/],
    ["a selection of non-strings", () => ({ selection: { mode: "affected", selected: [1] } }), /selection/],
  ];

  test.each(refusals)("refuses %s and writes nothing", (_label, over, message) => {
    const given = over();
    const { dir, status, lines } = run(given);
    expect(status).toBe(1);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^::error::/);
    expect(lines[0]).toMatch(message);
    expect(fs.existsSync(path.join(dir, "tested-merge-sha.txt"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "coverage-provenance.json"))).toBe(false);
    if (given.affected !== null) expect(fs.readFileSync(path.join(dir, "lcov.info"), "utf8")).toBe(given.affected ?? AFFECTED_LCOV);
  });

  // A base report downloaded over the affected one would pass as fresh coverage of the changed files.
  test.each(["", `${path.sep}.`])("refuses one directory for both reports (base path ends in %j) and writes nothing", (suffix) => {
    const { baseDir, argv, env } = setup({ base: rec("convex/mod.ts", 1) });
    const error = vi.fn();
    expect(runCli([baseDir, `${baseDir}${suffix}`, ...argv.slice(2)], env, { log: vi.fn(), error }, repo)).toBe(1);
    expect(error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("the same directory"));
    expect(fs.existsSync(path.join(baseDir, "tested-merge-sha.txt"))).toBe(false);
  });
});

describe("the command line", () => {
  const spawn = (over: Setup) => {
    const made = setup(over);
    const result = spawnSync(process.execPath, [SCRIPT, ...made.argv], { cwd: repo, encoding: "utf8", env: { ...process.env, ...made.env } });
    return { ...made, result };
  };

  test("diffs the current directory and exits 0 with the report written", () => {
    const { dir, result } = spawn({});
    expect(result.status, result.stderr).toBe(0);
    expect(fs.readFileSync(path.join(dir, "lcov.info"), "utf8")).toBe(RESULT);
  });

  test("exits 1 with an ::error:: line", () => {
    const { result } = spawn({ runId: "x" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("::error::");
  });
});
