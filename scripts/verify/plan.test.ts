import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DOCS_ONLY_PREFIXES } from "../ci/unitTestSelection.mjs";
import { resolveGit, runGitText } from "../contractSkew/gitExecutable.mjs";
import { runCli } from "./cli.mjs";
import { CannotPlan, planVerify } from "./plan.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const map = JSON.parse(readFileSync(path.join(root, "regression/feature-map.json"), "utf8"));

/** Built, not written out: a test that names a docs-only folder is taken to read it. */
const NOTES = `${DOCS_ONLY_PREFIXES[0]}notes.md`;
const changedFile = (file: string) => ({ status: "M", path: file, oldMode: "100644", newMode: "100644" });
const plan = (...files: string[]) => planVerify({ changed: files.map(changedFile), map });
/** A screen whose address names one record cannot be opened by a plan. */
const opened = map.features.filter((feature: { route: string }) => !feature.route.replace("[orgId]", "").includes("["));
const routes = (result: ReturnType<typeof plan>) => [...new Set(result.cells.map((cell) => cell.route))];

describe("verify plan", () => {
  test("a change inside one screen's sources selects that screen in every role, language and viewport", () => {
    // A file only one screen imports: `CostAccessNote` is also on the Reports screen.
    const result = plan("components/accounting/assets/AssetsPage.tsx");
    expect(result.scope).toBe("SELECTED");
    expect(routes(result)).toEqual(["/[orgId]/accounting"]);
    expect(result.cells).toHaveLength(6 * 2 * 2);
    for (const cell of result.cells) {
      const allowed = ["OWNER", "ACCOUNTANT", "SENIOR_ACCOUNTANT"].includes(cell.role);
      expect(cell.expect, cell.role).toBe(allowed ? "ready" : "denied");
    }
  });

  test("an old address is judged on the screen it forwards to, every other screen on its own address", () => {
    const { cells } = plan("convex/schema.ts");
    const forwarded = cells.filter((cell) => cell.feature === "sales-list");
    expect(forwarded).toHaveLength(6 * 2);
    for (const cell of forwarded) expect([cell.route, cell.lands]).toEqual(["/[orgId]/sales/sales", "/[orgId]/deals?view=sold"]);
    for (const cell of cells.filter(({ feature }) => feature !== "sales-list")) expect(cell.lands, cell.feature).toBe(cell.route);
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
    expect(routes(result)).toHaveLength(opened.length);
    expect(result.cells).toHaveLength(opened.length * 6 * 2);
    expect(new Set(result.cells.map((cell) => `${cell.language} ${cell.viewport}`))).toEqual(
      new Set(["en desktop", "ar phone"]),
    );
    expect(result.notExercised).toContain("on screens with no changed source, Arabic desktop and English phone are left to the full run");
  });

  const key = (cell: ReturnType<typeof plan>["cells"][number]) => [cell.feature, cell.role, cell.language, cell.viewport, cell.expect].join(" ");
  const SAMPLES = [
    "components/sales/QuotePrintTemplate.tsx",
    "components/accounting/CostAccessNote.tsx",
    "app/(dashboard)/[orgId]/settings/layout.tsx",
    "convex/schema.ts",
    "lib/money.ts",
    NOTES,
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

  test("a backend module also reaches the screens that read it through another module", () => {
    // The Deals list calls sales and applications; applications imports collections.
    const result = plan("convex/collections.ts");
    const count = (feature: string) => result.cells.filter((cell) => cell.feature === feature).length;
    expect(result.scope).toBe("ALL");
    expect([count("sale-wizard"), count("accounting"), count("deals-list")]).toEqual([24, 24, 12]);
  });

  test("a screen changed directly keeps every combination beside a shared file", () => {
    const result = plan("app/(dashboard)/[orgId]/settings/layout.tsx", "components/sales/QuotePrintTemplate.tsx");
    const count = (feature: string) => result.cells.filter((cell) => cell.feature === feature).length;
    expect(result.scope).toBe("ALL");
    expect([count("settings-finance"), count("sale-wizard"), count("accounting")]).toEqual([24, 24, 12]);
  });

  test("a documentation file of an unusual kind does not narrow or widen by its neighbour", () => {
    const linked = { status: "M", path: NOTES, oldMode: "100644", newMode: "120000" };
    const code = changedFile("components/accounting/CostAccessNote.tsx");
    const alone = planVerify({ changed: [linked], map }).cells.map(key);
    const together = new Set(planVerify({ changed: [linked, code], map }).cells.map(key));
    expect(alone.filter((cell) => !together.has(cell))).toEqual([]);
  });

  test("the changed pages that are only pending are listed as such", () => {
    expect(plan(map.pending[1], map.pending[0]).changedPending).toEqual([map.pending[0], map.pending[1]].sort((a: string, b: string) => (a < b ? -1 : 1)));
    expect(plan("lib/money.ts").changedPending).toEqual([]);
  });

  test("a changed page that is only listed as pending is named as not exercised", () => {
    const page = map.pending[0];
    expect(plan(page).notExercised).toContain(`${page}: changed, but not mapped`);
  });

  test("a screen of one record gets no cell, is named, and its own files widen the plan", () => {
    const page = "app/(dashboard)/[orgId]/vehicles/[vehicleId]/page.tsx";
    const left = "/[orgId]/vehicles/[vehicleId]: needs the address of one record, so no cell opens it";
    const own = plan(page);
    expect(own.scope).toBe("ALL");
    expect(routes(own)).toHaveLength(opened.length);
    expect(routes(own)).not.toContain("/[orgId]/vehicles/[vehicleId]");
    expect(own.notExercised).toContain(left);
    const shared = plan("components/vehicles/a.tsx");
    expect(routes(shared)).toEqual(["/[orgId]/vehicles"]);
    expect(shared.notExercised).toContain(left);
    expect(plan("components/accounting/assets/AssetsPage.tsx").notExercised).not.toContain(left);
  });

  test("documentation no test reads is not applicable", () => {
    expect(plan(NOTES)).toMatchObject({ scope: "NOT_APPLICABLE", cells: [] });
  });

  test("a documentation file a screen lists in its sources selects that screen", () => {
    const listed = structuredClone(map);
    listed.features[2].sources.push(NOTES);
    const result = planVerify({ changed: [changedFile(NOTES)], map: listed });
    expect(result.scope).toBe("SELECTED");
    expect(routes(result)).toEqual([listed.features[2].route]);
  });

  test.each([[[]], [["en"]]])("a selected screen whose languages are %j cannot be planned, whatever else is selected", (languages) => {
    const narrowed = structuredClone(map);
    narrowed.features[2].languages = languages;
    const changed = [changedFile("components/accounting/CostAccessNote.tsx"), changedFile("components/deals/a.tsx")];
    expect(() => planVerify({ changed, map: narrowed })).toThrow(CannotPlan);
  });

  test("two paths that only compare equal by locale give the same plan in either order", () => {
    expect(plan("lib/caf\u00e9.ts", "lib/cafe\u0301.ts")).toEqual(plan("lib/cafe\u0301.ts", "lib/caf\u00e9.ts"));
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

  test("started through a linked path it still runs, and never ends silently with 0", () => {
    const holder = mkdtempSync(path.join(os.tmpdir(), "verify-link-"));
    const link = path.join(holder, "linked");
    // A junction needs no privilege on Windows; elsewhere the type is ignored.
    symlinkSync(path.join(root, "scripts"), link, "junction");
    try {
      const args = [path.join(link, "verify/cli.mjs"), "plan", "--base", "no-such-revision", "--head", "HEAD"];
      const result = spawnSync(process.execPath, args, { encoding: "utf8" });
      expect(result.stderr).toContain("CANNOT_RUN");
      expect(result.status).toBe(2);
    } finally {
      // The link itself first, never what it points at.
      rmSync(link, { force: true });
      rmSync(holder, { recursive: true, force: true });
    }
  });

  test("a script Node reads from stdin can import it", () => {
    const moduleUrl = pathToFileURL(path.join(root, "scripts/verify/cli.mjs")).href;
    const script = `await import(${JSON.stringify(moduleUrl)});\nconsole.log("imported");\n`;
    const result = spawnSync(process.execPath, ["--input-type=module", "-"], { encoding: "utf8", input: script });
    expect(result.stderr).toBe("");
    expect(result.stdout).toBe("imported\n");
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
