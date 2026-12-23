// @vitest-environment node
// SCRUM-1151 step 4: `--quick`, and the record a run leaves for the push gate.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { main } from "./preflight.mjs";
import { isDocsPath } from "./pushRecord.mjs";
import { byId,defaultReadDir, defaultReadText, okApi, run } from "./preflightHarness";

const HEAD = "a".repeat(40);
const OTHER = "b".repeat(40);
const last = (h: Awaited<ReturnType<typeof run>>) => h.records.at(-1);
const changed: Array<[string, string]> = [["M", "convex/deals.ts"]];

describe("--quick", () => {
  it("does not run typecheck or sonar-lint, and says so with their own status, not PASS", async () => {
    const h = await run({ changed, quick: true });
    expect(byId(h, "typecheck").status).toBe("NOT RUN");
    expect(byId(h, "sonar-lint").status).toBe("NOT RUN");
    expect(h.calls.filter((c) => c.id === "sonar-lint" || c.id.startsWith("typecheck"))).toEqual([]);
    expect(h.out).toMatch(/NOT RUN\s+typecheck/);
    expect(h.out).toMatch(/2 not run/);
    expect(h.code).toBe(0);
  });

  it("runs every other check", async () => {
    const quick = await run({ changed, quick: true });
    const full = await run({ changed });
    const others = (h: typeof full) => h.calls.map((c) => c.id).filter((id) => id !== "sonar-lint" && !id.startsWith("typecheck"));
    expect(others(quick)).toEqual(others(full));
  });

  it("ends by saying it was a quick run, passed or failed", async () => {
    const passed = await run({ changed, quick: true });
    expect(passed.out.split("\n").at(-1)).toMatch(/^preflight passed \(quick run: sonar-lint and typecheck did not run\)$/);
    const failed = await run({ changed, quick: true, outcomes: { guardrails: { status: 1 } } });
    expect(failed.out.split("\n").at(-1)).toMatch(/^preflight FAILED \(guardrails\).*quick run/);
    expect((await run({ changed })).out.split("\n").at(-1)).toBe("preflight passed");
  });

  it("is accepted by the command line", async () => {
    const lines: string[] = [];
    const log = console.log;
    console.log = (l: string) => lines.push(l);
    try {
      const deps = {
        git: (a: string[]) => (a[0] === "merge-base" ? "abc\n" : ""),
        run: () => ({ status: 0, stdout: "" }),
        exists: () => true, readText: defaultReadText, readDir: defaultReadDir, checkApiDts: okApi, now: () => 0, writeText: () => undefined,
      };
      expect(await main(["--quick"], "/repo", deps as never)).toBe(0);
    } finally {
      console.log = log;
    }
    expect(lines.at(-1)).toMatch(/quick run/);
  });
});

describe("the record of a run", () => {
  it("is written to this worktree's own git directory with the HEAD sha, the outcome, the mode and the time", async () => {
    const h = await run({ changed, head: [HEAD] });
    expect(last(h)?.file.replaceAll("\\", "/")).toBe("/repo/.git/worktrees/wt/autoflow-preflight.json");
    expect(last(h)?.value).toEqual({ sha: HEAD, passed: true, mode: "full", time: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) });
    expect(last(await run({ changed, head: [HEAD], quick: true }))?.value.mode).toBe("quick");
  });

  it("first replaces an older pass with not passed, so a run that is killed leaves no pass", async () => {
    const h = await run({ changed, head: [HEAD] });
    expect(h.records[0].value).toMatchObject({ sha: HEAD, passed: false });
    expect(h.records).toHaveLength(2);
  });

  it("is not a pass when a check failed", async () => {
    const h = await run({ changed, outcomes: { eslint: { status: 1 } } });
    expect(last(h)?.value.passed).toBe(false);
  });

  it("is not a pass when the change set cannot be determined", async () => {
    const records: Array<{ passed: boolean }> = [];
    const deps = {
      git: (a: string[]) => { if (a[0] === "merge-base") throw new Error("no origin/main"); return a[0] === "rev-parse" ? "/repo/.git\n" : ""; },
      run: () => ({ status: 0 }), exists: () => true, readText: defaultReadText, readDir: defaultReadDir, checkApiDts: okApi, now: () => 0,
      writeText: (_f: string, t: string) => records.push(JSON.parse(t)),
    };
    const err = console.error;
    console.error = () => undefined;
    try {
      expect(await main([], "/repo", deps as never)).toBe(1);
    } finally {
      console.error = err;
    }
    expect(records.map((r) => r.passed)).toEqual([false]);
  });

  it("is not a pass when a tracked file is changed", async () => {
    const h = await run({ changed, porcelain: " M lib/a.ts\n" });
    expect(last(h)?.value.passed).toBe(false);
    expect(h.code).toBe(0);
  });

  it.each([
    ["was changed when the run started", " M lib/a.ts\n", ""],
    ["changed during the run", "", " M lib/a.ts\n"],
  ])("is not a pass when a tracked file %s", async (_when, before, after) => {
    let porcelain = before;
    const edit = () => {
      porcelain = after;
      return { status: 0 };
    };
    const h = await run({ changed, porcelain: () => porcelain, outcomes: { eslint: edit } });
    expect(last(h)?.value.passed).toBe(false);
  });

  it("is a pass with the known .gitignore hook state, or with only untracked files", async () => {
    const hook = "diff --git a/.gitignore b/.gitignore\n--- a/.gitignore\n+++ b/.gitignore\n@@ -1 +1,4 @@\n+\n+# graft's local graph cache — regenerable, not committed (run `graft build`).\n+/graft/\n";
    expect(last(await run({ changed, porcelain: " M .gitignore\n?? .ignore\n", gitignoreDiff: hook }))?.value.passed).toBe(true);
    expect(last(await run({ changed, porcelain: "?? notes.txt\n" }))?.value.passed).toBe(true);
  });

  it("is not a pass when HEAD moved during the run", async () => {
    const h = await run({ changed, head: [HEAD, OTHER] });
    expect(last(h)?.value).toMatchObject({ sha: HEAD, passed: false });
  });

  it("replaces an older pass even when the working tree cannot be read", async () => {
    const h = await run({ changed, gitFails: "status" });
    expect(h.records.map((r) => r.value.passed)).toEqual([false]);
  });

  it("says so when it cannot be written, without failing the run", async () => {
    const h = await run({ changed, gitFails: "rev-parse" });
    expect(h.out).toMatch(/could not record/i);
    expect(h.code).toBe(0);
  });
});

describe("documentation is by file type", () => {
  it.each(["README.md", "lib/NOTES.MD", "docs/a.txt", "docs/a.png", "docs/a.jpg", "docs/a.jpeg", "docs/a.gif", "docs/a.svg", "docs/a.webp", "docs/a.pdf"])("%s is", (p) => {
    expect(isDocsPath(p)).toBe(true);
  });
  it.each(["docs/build.sh", "docs/x.json", "docs/x.yml", "docs/Makefile", "docs/x.ts", "lib/a.txt"])("%s is not", (p) => {
    expect(isDocsPath(p)).toBe(false);
  });
});

describe("an older pass when the run cannot start", () => {
  const setup = (linked: boolean) => {
    const root = mkdtempSync(path.join(tmpdir(), "preflight-root-"));
    const gitDir = path.join(root, linked ? "elsewhere" : ".git");
    mkdirSync(gitDir);
    if (linked) writeFileSync(path.join(root, ".git"), "gitdir: " + gitDir + "\n");
    return { root, record: path.join(gitDir, "autoflow-preflight.json") };
  };
  const noGit = {
    git: () => { throw new Error("no git"); },
    run: () => ({ status: 0 }), exists: () => true, readText: defaultReadText, readDir: defaultReadDir, checkApiDts: okApi, now: () => 0,
    writeText: () => { throw new Error("read only"); },
  };
  const quietly = async (root: string) => {
    const spies = [vi.spyOn(console, "log").mockImplementation(() => {}), vi.spyOn(console, "error").mockImplementation(() => {})];
    try {
      return await main(["--quick"], root, noGit as never);
    } finally {
      for (const s of spies) s.mockRestore();
    }
  };

  // Emptied, not removed: Windows lets a file that another program shares for writing be truncated but not deleted.
  it.each([false, true])("is emptied, even with no git and no writable record (linked worktree: %s)", async (linked) => {
    const { root, record } = setup(linked);
    writeFileSync(record, '{"passed":true}');
    expect(await quietly(root)).toBe(1);
    expect(readFileSync(record, "utf8")).toBe("");
    rmSync(root, { recursive: true, force: true });
  });

  it("creates no record when there was none", async () => {
    const { root, record } = setup(false);
    expect(await quietly(root)).toBe(1);
    expect(existsSync(record)).toBe(false);
    rmSync(root, { recursive: true, force: true });
  });

  it("fails the run when it cannot be emptied", async () => {
    const { root, record } = setup(false);
    mkdirSync(record);
    const passing = { ...noGit, git: (a: string[]) => (a[0] === "merge-base" ? "abc\n" : ""), writeText: () => undefined };
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await main(["--quick"], root, passing as never)).toBe(1);
    log.mockRestore();
    err.mockRestore();
    rmSync(root, { recursive: true, force: true });
  });
});
