import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { resolveGit, runGitText } from "../contractSkew/gitExecutable.mjs";
import { runCli } from "./cli.mjs";
import { CannotPlan, planVerify } from "./plan.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const map = JSON.parse(readFileSync(path.join(root, "regression/feature-map.json"), "utf8"));

const changedFile = (file: string) => ({ status: "M", path: file, oldMode: "100644", newMode: "100644" });
const plan = (...files: string[]) => planVerify({ changed: files.map(changedFile), map });
const routes = (result: ReturnType<typeof plan>) => [...new Set(result.cells.map((cell) => cell.route))];

describe("verify plan", () => {
  test("a change inside one screen's sources selects that screen in every role, language and viewport", () => {
    const result = plan("components/accounting/CostAccessNote.tsx");
    expect(result.scope).toBe("SELECTED");
    expect(routes(result)).toEqual(["/[orgId]/accounting"]);
    expect(result.cells).toHaveLength(6 * 2 * 2);
    for (const cell of result.cells) {
      const allowed = ["OWNER", "ACCOUNTANT", "SENIOR_ACCOUNTANT"].includes(cell.role);
      expect(cell.expect, cell.role).toBe(allowed ? "ready" : "denied");
    }
  });

  test.each([
    "convex/schema.ts",
    "convex/utils/permissions.ts",
    "components/ui/button.tsx",
    "components/providers/OrgProvider.tsx",
    "lib/money.ts",
    "playwright/tests/sales.spec.ts",
  ])("%s selects every mapped screen, in the narrower matrix it names", (file) => {
    const result = plan(file);
    expect(result.scope).toBe("ALL");
    expect(routes(result)).toHaveLength(map.features.length);
    expect(result.cells).toHaveLength(map.features.length * 6 * 2);
    expect(new Set(result.cells.map((cell) => `${cell.language} ${cell.viewport}`))).toEqual(
      new Set(["en desktop", "ar phone"]),
    );
    expect(result.notExercised).toContain("on screens with no changed source, Arabic desktop and English phone are left to the full run");
  });

  const key = (cell: Record<string, string>) => [cell.feature, cell.role, cell.language, cell.viewport, cell.expect].join(" ");
  const SAMPLES = [
    "components/sales/QuotePrintTemplate.tsx",
    "components/accounting/CostAccessNote.tsx",
    "app/(dashboard)/[orgId]/settings/layout.tsx",
    "convex/schema.ts",
    "lib/money.ts",
    "docs/agents/notes.md",
    map.pending[0] as string,
  ];

  test("adding a file to a change never removes a required cell, in any order", () => {
    for (const first of SAMPLES) {
      for (const second of SAMPLES) {
        const both = plan(first, second);
        const required = new Set(both.cells.map(key));
        const lost = plan(first).cells.map(key).filter((cell) => !required.has(cell));
        expect(lost, `${first} then ${second}`).toEqual([]);
        expect(plan(second, first), `${second} before ${first}`).toEqual(both);
      }
    }
  });

  test("a screen changed directly keeps every combination beside a shared file", () => {
    const result = plan("app/(dashboard)/[orgId]/settings/layout.tsx", "components/sales/QuotePrintTemplate.tsx");
    const count = (feature: string) => result.cells.filter((cell) => cell.feature === feature).length;
    expect(result.scope).toBe("ALL");
    expect([count("settings-finance"), count("sale-wizard"), count("accounting")]).toEqual([24, 24, 12]);
  });

  test("a documentation file of an unusual kind does not narrow or widen by its neighbour", () => {
    const linked = { status: "M", path: "docs/agents/notes.md", oldMode: "100644", newMode: "120000" };
    const code = changedFile("components/accounting/CostAccessNote.tsx");
    const alone = planVerify({ changed: [linked], map }).cells.map(key);
    const together = new Set(planVerify({ changed: [linked, code], map }).cells.map(key));
    expect(alone.filter((cell) => !together.has(cell))).toEqual([]);
  });

  test("the changed pages that are only pending are listed as such", () => {
    expect(plan(map.pending[1], map.pending[0]).changedPending).toEqual([map.pending[0], map.pending[1]].sort((a: string, b: string) => a.localeCompare(b, "en")));
    expect(plan("lib/money.ts").changedPending).toEqual([]);
  });

  test("a changed page that is only listed as pending is named as not exercised", () => {
    const page = map.pending[0];
    expect(plan(page).notExercised).toContain(`${page}: changed, but not mapped`);
  });

  test("documentation no test reads is not applicable", () => {
    expect(plan("docs/agents/notes.md")).toMatchObject({ scope: "NOT_APPLICABLE", cells: [] });
  });

  test("an empty change list cannot be planned", () => {
    expect(() => plan()).toThrow(CannotPlan);
  });

  test("a map that leaves a role undecided cannot be planned", () => {
    const broken = structuredClone(map);
    broken.features[0].access.denied = [];
    broken.features[0].access.allowed = ["OWNER"];
    expect(() => planVerify({ changed: [changedFile("convex/schema.ts")], map: broken })).toThrow(CannotPlan);
  });
});

// Each case starts git, which is slow on a loaded machine.
describe("verify plan command", { timeout: 60_000 }, () => {
  // A repository of its own: a CI checkout may hold a single commit.
  let repo: string;
  beforeAll(() => {
    const git = resolveGit();
    if (!git) throw new Error("git was not found");
    repo = mkdtempSync(path.join(os.tmpdir(), "verify-plan-"));
    const at = (...args: string[]) =>
      runGitText(git, ["-c", "user.name=test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args], { cwd: repo });
    const write = (file: string, text: string) => {
      mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
      writeFileSync(path.join(repo, file), text);
    };
    at("init", "--quiet");
    write("regression/feature-map.json", JSON.stringify(map));
    at("add", "-A");
    at("commit", "--quiet", "-m", "map");
    write("components/accounting/Note.tsx", "export {};\n");
    at("add", "-A");
    at("commit", "--quiet", "-m", "screen");
  }, 60_000);
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  const run = (...argv: string[]) => {
    const out: string[] = [];
    const sink = { write: (text: string) => out.push(text) };
    return { code: runCli(argv, { root: repo, stdout: sink, stderr: sink }), text: out.join("") };
  };

  test.each([[[]], [["run"]], [["plan", "--base", "HEAD"]], [["plan", "--base", "HEAD", "--head"]]])(
    "bad arguments %j exit 3",
    (argv) => expect(run(...argv).code).toBe(3),
  );

  test("a revision git cannot read exits 2, never as a pass", () => {
    const result = run("plan", "--base", "no-such-revision", "--head", "HEAD");
    expect(result.code).toBe(2);
    expect(result.text).toContain("CANNOT_RUN");
  });

  test("an empty range exits 2", () => {
    expect(run("plan", "--base", "HEAD", "--head", "HEAD").code).toBe(2);
  });

  test("a real range prints the plan with the commits and the map it used", () => {
    const result = run("plan", "--base", "HEAD~1", "--head", "HEAD");
    expect(result.code, result.text).toBe(0);
    expect(JSON.parse(result.text)).toMatchObject({
      base: expect.stringMatching(/^[0-9a-f]{40}$/),
      head: expect.stringMatching(/^[0-9a-f]{40}$/),
      mapDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
      scope: "SELECTED",
    });
  });
});
