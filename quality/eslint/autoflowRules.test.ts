// SCRUM-1151: every agent correction that can be checked deterministically is a
// lint rule whose message names the fix. These tests lint code through the REAL
// eslint.config.mjs, so they prove the rules are wired into `pnpm lint` and not
// only that the rule functions work.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ESLint } from "eslint";
import { describe, expect, test } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const TIMEOUT = 180_000;

const eslint = new ESLint({ cwd: ROOT, overrideConfigFile: path.join(ROOT, "eslint.config.mjs") });

async function messagesFor(code: string, repoPath: string, ruleId: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(ROOT, repoPath) });
  return result.messages.filter((message) => message.ruleId === ruleId).map((message) => message.message);
}

const GRANDFATHERED = JSON.parse(readFileSync(path.join(ROOT, "quality/eslint/grandfathered.json"), "utf8")) as Record<string, string[] | string>;

describe("autoflow/no-suppression-comments", () => {
  const rule = "autoflow/no-suppression-comments";

  test("names the fix for NOSONAR, coverage-ignore pragmas and @ts-nocheck", async () => {
    const nosonar = await messagesFor("export const a = 1; // NOSONAR\n", "lib/probe.ts", rule);
    expect(nosonar.join("\n")).toContain("fix the finding Sonar reported");
    const c8 = await messagesFor("/* c8 ignore next */\nexport const a = 1;\n", "lib/probe.ts", rule);
    expect(c8.join("\n")).toContain("cover the branch with a test");
    const nocheck = await messagesFor("// @ts-nocheck\nexport const a = 1;\n", "lib/probe.ts", rule);
    expect(nocheck.join("\n")).toContain("type the file");
  }, TIMEOUT);

  test("ignores the same words inside strings", async () => {
    expect(await messagesFor('export const a = "// NOSONAR and c8 ignore";\n', "lib/probe.ts", rule)).toEqual([]);
  }, TIMEOUT);
});

describe("autoflow/literal-mock-targets", () => {
  const rule = "autoflow/literal-mock-targets";
  const header = 'import { vi } from "vitest";\n';
  // Spelled indirectly so the pilot-parity census does not read these fixtures as real mocks.
  const MOCK = ["vi", "mock"].join(".");
  const DO_MOCK = ["vi", "doMock"].join(".");

  test("rejects a computed spyOn method name and says to write one spy per method", async () => {
    const code = `${header}["log", "warn"].map((level) => vi.spyOn(console, level));\n`;
    const messages = await messagesFor(code, "lib/probe.test.ts", rule);
    expect(messages.join("\n")).toContain("one vi.spyOn(target, \"log\") per method");
  }, TIMEOUT);

  test("rejects a computed vi.mock specifier", async () => {
    const code = `${header}const name = "./x";\n${MOCK}(name, () => ({}));\n${DO_MOCK}(\`./\${name}\`, () => ({}));\n`;
    const messages = await messagesFor(code, "lib/probe.test.ts", rule);
    expect(messages.join("\n")).toContain("string-literal module specifier");
    expect(messages.map((message) => message.includes("doMock"))).toEqual([false, true]);
  }, TIMEOUT);

  test("accepts literal targets", async () => {
    const code = `${header}vi.spyOn(console, "log");\nvi.mock("./x", () => ({}));\n${MOCK}(\`./y\`, () => ({}));\nvi.mock(import("./z"), () => ({}));\n`;
    expect(await messagesFor(code, "lib/probe.test.ts", rule)).toEqual([]);
  }, TIMEOUT);

  test("a suite labelled NON-PILOT-CERTIFYING is left to the census", async () => {
    const code = `// NON-PILOT-CERTIFYING\n${header}const name = "./x";\n${MOCK}(name, () => ({}));\n`;
    expect(await messagesFor(code, "lib/probe.test.ts", rule)).toEqual([]);
  }, TIMEOUT);

  test("does not apply outside test files", async () => {
    const code = `${header}${MOCK}(name, () => ({}));\n`;
    expect(await messagesFor(code, "lib/probe.ts", rule)).toEqual([]);
  }, TIMEOUT);
});

describe("autoflow/no-skipped-or-focused-tests", () => {
  const rule = "autoflow/no-skipped-or-focused-tests";

  test("rejects .only and names the damage", async () => {
    const messages = await messagesFor('it.only("a", () => {});\n', "lib/probe.test.ts", rule);
    expect(messages.join("\n")).toContain("disables every other test in the file");
  }, TIMEOUT);

  test("rejects every skip spelling and says a skip is a failure", async () => {
    const code = [
      'it.skip("a", () => {});',
      'describe.skip("b", () => {});',
      'xit("c", () => {});',
      'test.describe.skip("d", () => {});',
      'it.todo("e");',
      'test.fixme("f", () => {});',
    ].join("\n");
    const messages = await messagesFor(`${code}\n`, "lib/probe.test.ts", rule);
    expect(messages).toHaveLength(code.split("\n").length);
    expect(messages.join("\n")).toContain("counts that as a failure");
  }, TIMEOUT);

  test("accepts ordinary tests, platform gates and skips named in strings", async () => {
    const code = 'it("a", () => { expect("it.skip(x)").toBeTruthy(); });\ndescribe.skipIf(process.platform === "win32")("b", () => {});\n';
    expect(await messagesFor(code, "lib/probe.test.ts", rule)).toEqual([]);
  }, TIMEOUT);
});

describe("autoflow/no-fixed-sleep", () => {
  const rule = "autoflow/no-fixed-sleep";

  test("rejects page.waitForTimeout and names the replacements", async () => {
    const messages = await messagesFor("await page.waitForTimeout(500);\n", "playwright/probe.spec.ts", rule);
    expect(messages.join("\n")).toContain("await expect(locator).toBeVisible()");
  }, TIMEOUT);

  test("accepts condition-based waits", async () => {
    const code = "await expect(page.getByRole('button')).toBeVisible();\nawait page.waitForResponse('**/x');\n";
    expect(await messagesFor(code, "playwright/probe.spec.ts", rule)).toEqual([]);
  }, TIMEOUT);
});

describe("ORGANIZATION_DELETION_STEPS manifest", () => {
  const syntaxRule = "no-restricted-syntax";

  test("rejects a spread entry and says to keep literal objects", async () => {
    const code = "const OTHER = [];\nexport const ORGANIZATION_DELETION_STEPS = [{ kind: 'x' }, ...OTHER];\n";
    const messages = await messagesFor(code, "convex/adminOrgs.ts", syntaxRule);
    expect(messages.join("\n")).toContain("literal object");
  }, TIMEOUT);

  test("accepts literal entries, and a spread into a different list", async () => {
    const code = "const OTHER = [];\nexport const ORGANIZATION_DELETION_STEPS = [{ kind: 'x' }];\nexport const PRE_DRAIN_STEPS = [...OTHER];\n";
    expect(await messagesFor(code, "convex/adminOrgs.ts", syntaxRule)).toEqual([]);
  }, TIMEOUT);
});

describe("autoflow/no-check-then-use-file", () => {
  const rule = "autoflow/no-check-then-use-file";
  const messages = (code: string) => messagesFor(code, "scripts/probe.mjs", rule);

  test("rejects the read CodeQL refused in PR 1067 and names the fix", async () => {
    const code = 'const read = (full) => (existsSync(full) && statSync(full).isFile() ? readFileSync(full, "utf8") : null);\n';
    const found = await messages(code);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("`existsSync(full)`");
    expect(found[0]).toContain('"ENOENT"');
  }, TIMEOUT);

  test("rejects the lstat read of PR 1073 and the conditional read of PR 1107", async () => {
    const staged = "function f(p) { const s = lstatSync(p); if (!s.isFile()) throw new Error(); return readFileSync(p); }\n";
    const found = await messages(staged);
    expect(found).toHaveLength(1);
    // lstat refuses a link; the named fix must not turn that into reading through it.
    expect(found[0]).toContain("O_NOFOLLOW");
    expect((await messages("const h = (p) => existsSync(p) && readFileSync(p);\n"))[0]).not.toContain("O_NOFOLLOW");
    // PR 1073 checked existence first; the later lstat still has to shape the fix.
    const both = await messages("const k = (p) => existsSync(p) && lstatSync(p).isFile() ? readFileSync(p) : null;\n");
    expect(both[0]).toContain("`lstatSync` refuses a symlink");
    const record = 'function g(o, r) { writeFileSync(o.write, r(existsSync(o.write) ? readFileSync(o.write, "utf8") : "")); }\n';
    expect(await messages(record)).toHaveLength(1);
  }, TIMEOUT);

  test("accepts a single read, a descriptor, another path and a check in another function", async () => {
    const code = [
      'function a(p) { try { return readFileSync(p, "utf8"); } catch (error) { if (error.code === "ENOENT") return ""; throw error; } }',
      'function b(p) { const fd = openSync(p, "r"); return fstatSync(fd).isFile() ? readFileSync(fd) : null; }',
      "function c(p, q) { return existsSync(p) ? readFileSync(q) : null; }",
      "function d(p) { return existsSync(p); }",
      "function e(p) { return readFileSync(p); }",
      "",
    ].join("\n");
    expect(await messages(code)).toEqual([]);
  }, TIMEOUT);
});

describe("grandfathered.json only shrinks", () => {
  const rules = Object.keys(GRANDFATHERED).filter((key) => Array.isArray(GRANDFATHERED[key]));

  test("every listed file still breaks the rule it is listed under", async () => {
    const stale: string[] = [];
    for (const rule of rules) {
      const files = GRANDFATHERED[rule] as string[];
      if (files.length === 0) continue;
      const strict = new ESLint({
        cwd: ROOT,
        overrideConfigFile: path.join(ROOT, "eslint.config.mjs"),
        overrideConfig: [{ files, rules: { [rule]: "error" } }],
      });
      const results = await strict.lintFiles(files);
      for (const result of results) {
        if (!result.messages.some((message) => message.ruleId === rule)) stale.push(`${rule}: ${path.relative(ROOT, result.filePath)}`);
      }
    }
    expect(stale, "remove these from quality/eslint/grandfathered.json").toEqual([]);
  }, 600_000);
});
