// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { coverageAccounting, unclassifiable } from "./coverageAccounting.mjs";
import { prVerdict } from "./prVerdict.mjs";

// SCRUM-1234: the report says WHY coverage is incomplete, so that a reader does not match message text.

const gapAt = (line: number) => ({ file: "app/a.tsx", line, identifier: "a.js:f", siteId: `app/a.tsx:${line}:3`, path: "<function>", detail: "d" });
const none = {
  callCount: 1,
  result: { coverage: { clientCallSitesUnresolved: 0 }, gaps: [] },
  censusGaps: [],
  censusOrphans: [],
  blindSurfaces: [],
};
const kindsOf = (input: Partial<Parameters<typeof coverageAccounting>[0]>) =>
  coverageAccounting({ ...none, ...input }).reasons.map((reason) => reason.kind);

describe("coverageAccounting", () => {
  test("a complete run gives no problem and no reason", () => {
    expect(coverageAccounting(none)).toEqual({ problems: [], reasons: [], validatorGaps: [] });
  });
  test.each<[string, Partial<Parameters<typeof coverageAccounting>[0]>]>([
    ["no-call-sites", { callCount: 0 }],
    ["unresolved-call-sites", { result: { coverage: { clientCallSitesUnresolved: 1 }, gaps: [] } }],
    ["census-gaps", { censusGaps: [{}] }],
    ["census-orphans", { censusOrphans: [{}] }],
    ["blind-surfaces", { blindSurfaces: ["web"] }],
  ])("%s", (kind, input) => {
    expect(kindsOf(input)).toEqual([kind]);
    expect(coverageAccounting({ ...none, ...input }).problems).toHaveLength(1);
  });
  test("a gap against a rendered spec is not the deployed backend's", () => {
    const { problems, reasons } = coverageAccounting({
      ...none,
      result: { ...none.result, gaps: [gapAt(1)] },
      candidateResult: { gaps: [gapAt(2)] },
    });
    expect(reasons).toEqual([
      { kind: "deployed-validator-gap", calls: [{ file: "app/a.tsx", line: 1, identifier: "a.js:f" }] },
      { kind: "validator-gap", calls: [{ file: "app/a.tsx", line: 2, identifier: "a.js:f" }] },
    ]);
    expect(problems).toEqual(["2 call(s) into a validator this control cannot compare (no argument validator, v.record(), empty v.union())"]);
  });
  test("an unclassifiable break carries its call", () => {
    expect(unclassifiable([gapAt(4)]).reason).toEqual({ kind: "unclassifiable", calls: [{ file: "app/a.tsx", line: 4, identifier: "a.js:f" }] });
  });
});

describe("the real comparator's report, read by the verdict", { timeout: 120_000 }, () => {
  // Under node_modules/.cache so that `convex/react` resolves as in the real tree.
  const cacheRoot = path.resolve("node_modules/.cache/skew-coverage");
  mkdirSync(cacheRoot, { recursive: true });
  const dir = mkdtempSync(path.join(cacheRoot, "p-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test("a deployed function with no validator fails only the change that edits its caller", () => {
    const put = (name: string, text: string) => {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), text);
    };
    put("tsconfig.json", JSON.stringify({ compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "Bundler", strict: true, jsx: "preserve", noEmit: true, skipLibCheck: true } }));
    put("app/a.tsx", 'import { useMutation } from "convex/react";\ndeclare const api: { a: { f: unknown } };\nexport const go = () => {\n  const f = useMutation(api.a.f);\n  return f({});\n};\n');
    const fn = { identifier: "a.js:f", functionType: "Mutation", visibility: { kind: "public" }, args: null };
    put("spec.json", JSON.stringify({ url: "https://x.convex.cloud", functions: [fn] }));
    mkdirSync(path.join(dir, "baseline"));
    const args = ["--mode", "production", "--spec", "spec.json", "--baseline", "baseline", "--json", "report.json"];
    const compared = spawnSync(process.execPath, [path.join(__dirname, "cli.mjs"), ...args], { cwd: dir, encoding: "utf8", timeout: 90_000 });
    expect(compared.status, compared.stderr).toBe(9);

    const report = JSON.parse(readFileSync(path.join(dir, "report.json"), "utf8"));
    // The empty baseline directory is drift that the base of the change reports too.
    const verdictFor = (changedFiles: string[]) => prVerdict({ exitCode: 9, report, changedFiles, baseExitCode: 9, baseReport: report }).status;
    expect([verdictFor(["app/a.tsx"]), verdictFor(["app/b.tsx"])]).toEqual(["FAIL", "WARNING"]);
  });
});
