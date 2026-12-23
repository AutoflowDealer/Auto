// @vitest-environment node
// SCRUM-1237 row 1: the report of changed hunks that no changed test proves.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { canChangeBehaviour, hunksOf, isProductionCode, overlayPlugin, prove, runLimited, verdictOf, vitestCommand, withoutHunk } from "./proveRed.mjs";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function tempRoot(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prove-red-test-"));
  roots.push(root);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text);
  return root;
}

const DIFF = "diff --git a/a.ts b/a.ts\n@@ -2 +2 @@\n-const limit = 1;\n+const limit = 2;\n@@ -4 +3,0 @@\n-check();\n";

function fakeGit(args: string[]): string {
  if (args.includes("merge-base")) return "base\n";
  if (args.includes("--name-status")) return "M\0a.ts\0M\0a.test.ts\0";
  return DIFF;
}

/** Green with no substitution, and for a substituted file whose text `breaks` rejects the run goes red. */
function fakeRun(breaks: (content: string) => boolean) {
  return async (_root: string, _tests: string[], overlayPath?: string) => {
    if (!overlayPath) return true;
    const { content, marker } = JSON.parse(fs.readFileSync(overlayPath, "utf8"));
    fs.writeFileSync(marker, "loaded");
    return !breaks(content);
  };
}

describe("proveRed", () => {
  it("puts one hunk back, for a changed line and for a removed line", () => {
    const [changed, removed] = hunksOf(DIFF);
    const current = "start();\nconst limit = 2;\nend();";
    expect(withoutHunk(current, changed)).toBe("start();\nconst limit = 1;\nend();");
    expect(withoutHunk(current, removed)).toBe("start();\nconst limit = 2;\nend();\ncheck();");
  });

  it("ignores tests, generated code, and hunks that change only types, comments or styling", () => {
    expect(["lib/a.ts", "scripts/b.mjs"].filter(isProductionCode)).toHaveLength(2);
    expect(["a.test.ts", "convex/_generated/api.js", "x.d.ts", "e2e/a.ts", "a.md"].filter(isProductionCode)).toEqual([]);
    const current = "// new\ntype T = { a: string; b: number };\nexport const A = () => <p className=\"new\">{limit}</p>;\n";
    const changes = (line: number, old: string) => canChangeBehaviour("a.tsx", current, { start: line, count: 1, old: [old] });
    expect(changes(1, "// old")).toBe(false);
    expect(changes(2, "type T = { a: string };")).toBe(false);
    expect(changes(3, "export const A = () => <p className=\"old\">{limit}</p>;")).toBe(false);
    expect(changes(3, "export const A = () => <p className=\"new\">{total}</p>;")).toBe(true);
    // Error recovery prints `f(1);` for both, but the old line alone does not compile.
    expect(canChangeBehaviour("a.ts", "const x = f(1);\n", { start: 1, count: 1, old: ["const x = f(1;"] })).toBe(true);
  });

  it("names only the hunk whose removal leaves the changed tests green", async () => {
    const root = tempRoot({ "a.ts": "start();\nconst limit = 2;\nend();\n" });
    const report = await prove({ root, base: "origin/main", git: fakeGit, run: fakeRun((content) => content.includes("limit = 1")) });
    expect(report).toEqual(["UNPROVEN: a.ts:3 (tests stay green without this change)", "checked 2 hunk(s), 1 without proof"]);
  });

  it("says nothing was loaded instead of claiming a result, and refuses to report over failing tests", async () => {
    const root = tempRoot({ "a.ts": "start();\nconst limit = 2;\nend();\n" });
    expect((await prove({ root, base: "origin/main", git: fakeGit, run: async () => true }))[0]).toContain("not loaded: a.ts:2");
    await expect(prove({ root, base: "origin/main", git: fakeGit, run: async () => false })).rejects.toThrow(/fail with the change in place/);
  });

  it("does not run a comment-only or a non-compiling hunk, and counts a time-out apart", async () => {
    const root = tempRoot({ "a.ts": "// new\nif (on) {\n  go();\n}\n" });
    const diff = "@@ -1 +1 @@\n-// old\n+// new\n@@ -2,0 +2 @@\n+if (on) {\n@@ -3 +3 @@\n-  stop();\n+  go();\n";
    const git = (args: string[]) => (args.includes("-U0") ? diff : fakeGit(args));
    const report = await prove({ root, base: "origin/main", git, run: async (_r: string, _t: string[], overlay?: string) => (overlay ? "timeout" : true) });
    expect(report).toEqual([
      "not loaded: a.ts:2 (the file does not compile with only this hunk put back)",
      "checked 1 hunk(s), 0 without proof; 1 not run (listed above); 1 timed out (counted as proven)",
    ]);
  });

  it("kills a looping command and its child processes at the time limit", async () => {
    const root = tempRoot({});
    const pidFile = path.join(root, "pid");
    const loop = "for(;;){}";
    const parent = `const c=require("node:child_process").spawn(process.execPath,["-e",${JSON.stringify(loop)}]);require("node:fs").writeFileSync(${JSON.stringify(pidFile)},String(c.pid));${loop}`;
    expect(await runLimited(process.execPath, ["-e", parent], {}, 3000)).toBe("timeout");
    const pid = Number(fs.readFileSync(pidFile, "utf8"));
    await expect.poll(() => { try { process.kill(pid, 0); return "alive"; } catch { return "dead"; } }).toBe("dead");
    expect(await runLimited(process.execPath, ["-e", "process.exit(3)"], {}, 30_000)).toBe(3);
  }, 60_000);

  it("never lets a run update snapshots or write a results cache into the worktree", () => {
    const { args, env } = vitestCommand("/r", ["a.test.ts"], "/s/0.json", { ...process.env, UPDATE_SNAPSHOT: "all" });
    expect(env.UPDATE_SNAPSHOT).toBe("none");
    expect(args).toContain("--no-cache");  });

  it("counts a red run as proof only when a test failed", async () => {
    const root = tempRoot({ "a.ts": "start();\nconst limit = 2;\nend();\n", "failed.json": '{"numFailedTests":1}', "broke.json": '{"numFailedTests":0}' });
    expect(verdictOf(0, path.join(root, "none.json"))).toBe(true);
    expect(verdictOf(1, path.join(root, "failed.json"))).toBe(false);
    expect(verdictOf(1, path.join(root, "broke.json"))).toBe("broke");
    expect(verdictOf(1, path.join(root, "none.json"))).toBe("broke");
    const report = await prove({ root, base: "origin/main", git: fakeGit, run: async (_r: string, _t: string[], overlay?: string) => (overlay ? "broke" : true) });
    expect(report[0]).toBe("UNPROVEN: a.ts:2 (no test failed: the run broke before a test could judge this change)");
  });

  it("kills the command's processes when the run is interrupted", async () => {
    const root = tempRoot({});
    const pidFile = path.join(root, "pid");
    // Idle past the 8 s limit, but with its own end in case nothing kills it.
    const idle = `require("node:fs").writeFileSync(${JSON.stringify(pidFile)},String(process.pid));setTimeout(()=>{},30000)`;
    const script = path.join(root, "interrupted.mjs");
    const moduleUrl = pathToFileURL(path.resolve("scripts/preflight/proveRed.mjs")).href;
    fs.writeFileSync(script, [
      `import fs from "node:fs";`,
      `import { runLimited } from ${JSON.stringify(moduleUrl)};`,
      `setInterval(() => { if (fs.existsSync(${JSON.stringify(pidFile)})) process.emit("SIGINT", "SIGINT"); }, 200);`,
      `console.log(await runLimited(process.execPath, ["-e", ${JSON.stringify(idle)}], {}, 8000));`,
      `process.exit(0);`,
    ].join("\n"));
    let output: string;
    try {
      output = execFileSync(process.execPath, [script], { encoding: "utf8", stdio: "pipe", timeout: 40_000 });
    } catch (error) {
      output = String((error as { stdout?: string }).stdout ?? "");
    }
    expect(output).not.toContain("timeout");
    const pid = Number(fs.readFileSync(pidFile, "utf8"));
    await expect.poll(() => { try { process.kill(pid, 0); return "alive"; } catch { return "dead"; } }).toBe("dead");
  }, 60_000);

  it("serves the substituted text for that file only, and records that it was asked", () => {
    const root = tempRoot({});
    const overlayPath = path.join(root, "overlay.json");
    const marker = path.join(root, "marker");
    const file = path.join(root, "a.ts");
    fs.writeFileSync(overlayPath, JSON.stringify({ file, content: "old text", marker }));
    const plugin = overlayPlugin(overlayPath);
    expect(plugin.load(path.join(root, "b.ts"))).toBeNull();
    expect(plugin.load(`${file.replaceAll("\\", "/")}?v=1`)).toBe("old text");
    expect(fs.existsSync(marker)).toBe(true);
    expect(overlayPlugin(undefined).load(file)).toBeNull();
  });
});
