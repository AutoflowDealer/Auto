// @vitest-environment node
// SCRUM-1237 row 1: the report of changed hunks that no changed test proves.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { canChangeBehaviour, hunksOf, isProductionCode, overlayPlugin, prove, withoutHunk } from "./proveRed.mjs";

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
  return (_root: string, _tests: string[], overlayPath?: string) => {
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
    const changes = (line: number, old: string) => canChangeBehaviour("a.tsx", current, { start: line, count: 1, old: [old], added: [] });
    expect(changes(1, "// old")).toBe(false);
    expect(changes(2, "type T = { a: string };")).toBe(false);
    expect(changes(3, "export const A = () => <p className=\"old\">{limit}</p>;")).toBe(false);
    expect(changes(3, "export const A = () => <p className=\"new\">{total}</p>;")).toBe(true);
  });

  it("names only the hunk whose removal leaves the changed tests green", () => {
    const root = tempRoot({ "a.ts": "start();\nconst limit = 2;\nend();\n" });
    const report = prove({ root, base: "origin/main", git: fakeGit, run: fakeRun((content) => content.includes("limit = 1")) });
    expect(report).toEqual(["UNPROVEN: a.ts:3 (tests stay green without this change)", "checked 2 hunk(s), 1 without proof"]);
  });

  it("says nothing was loaded instead of claiming a result, and refuses to report over failing tests", () => {
    const root = tempRoot({ "a.ts": "start();\nconst limit = 2;\nend();\n" });
    expect(prove({ root, base: "origin/main", git: fakeGit, run: () => true })[0]).toContain("not loaded: a.ts:2");
    expect(() => prove({ root, base: "origin/main", git: fakeGit, run: () => false })).toThrow(/fail with the change in place/);
  });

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
