import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { DEFAULT_ROLE_TEMPLATES } from "../../convex/utils/permissions";
import { mainNavigation, settingsNavigation } from "../../lib/navigation";
import { resolveGit, runGitText } from "../contractSkew/gitExecutable.mjs";
import { featureMapProblems, routeForPage, sourceMatches } from "./featureMap.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const map = JSON.parse(readFileSync(path.join(root, "regression/feature-map.json"), "utf8"));

/** Lower this when a page moves from pending to features. It never goes up: map a new page instead. */
const PENDING_CEILING = 55;

const readFromDisk = (file: string) => {
  try {
    return readFileSync(path.join(root, file), "utf8");
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === "ENOENT" || code === "EISDIR") return null;
    throw error;
  }
};

const texts = new Map<string, string | null>();
/** A file's text, or null when there is no such file. Kept: every case walks the same few hundred files. */
const read = (file: string) => {
  if (!texts.has(file)) texts.set(file, readFromDisk(file));
  return texts.get(file) ?? null;
};

const git = resolveGit();
if (!git) throw new Error("git was not found, so the pages cannot be listed");

const repo = {
  files: runGitText(git, ["ls-files", "app", "components", "convex"], { cwd: root })
    .split("\n")
    .filter(Boolean),
  templates: DEFAULT_ROLE_TEMPLATES,
  navItems: [...mainNavigation, ...settingsNavigation],
  read,
};

const changed = (edit: (copy: typeof map) => void) => {
  const copy = structuredClone(map);
  edit(copy);
  return featureMapProblems(copy, repo);
};

/** By id, so the order of the map does not matter. */
const feature = (copy: typeof map, id: string) => copy.features.find((f: { id: string }) => f.id === id);

/** The problems when the sale wizard's only proof is `testName` in a file holding `source`. */
const provedBy = (testName: string, source: string) => {
  const copy = structuredClone(map);
  feature(copy, "sale-wizard").proof = [{ covers: "interaction", file: "proof.spec.ts", testName }];
  return featureMapProblems(copy, { ...repo, read: (file: string) => (file === "proof.spec.ts" ? source : read(file)) });
};

// The looped cases check the whole map many times, which is slow on a loaded machine.
describe("feature map", { timeout: 60_000 }, () => {
  test("lists every page and agrees with permissions, navigation and tests", () => {
    expect(featureMapProblems(map, repo)).toEqual([]);
  });

  test("the pending list only shrinks", () => {
    expect(map.pending.length).toBeLessThanOrEqual(PENDING_CEILING);
  });

  test("a new page that is not listed is reported", () => {
    const files = [...repo.files, "app/(dashboard)/[orgId]/brand-new/page.tsx"];
    expect(featureMapProblems(map, { ...repo, files })).toEqual([
      "app/(dashboard)/[orgId]/brand-new/page.tsx: neither mapped nor pending",
    ]);
  });

  test("role lists that no longer follow the permission are reported", () => {
    expect(changed((m) => feature(m, "sale-wizard").access.allowed.pop())).toEqual([
      expect.stringMatching(/^sale-wizard: allowed must be /),
    ]);
  });

  test("a rule that differs from navigation is reported", () => {
    expect(changed((m) => (feature(m, "sale-wizard").access.all = ["view:finance"]))).toContain(
      "sale-wizard: access differs from lib/navigation.ts",
    );
  });

  test("a page that forwards says where it lands, view included, and no other page does", () => {
    const must = "sales-list: its page forwards, so landsOn must be /[orgId]/deals?view=sold";
    expect(changed((m) => delete feature(m, "sales-list").landsOn)).toEqual([must]);
    expect(changed((m) => (feature(m, "sales-list").landsOn = "/[orgId]/deals"))).toEqual([must]);
    for (const landsOn of ["/[orgId]/deals", false]) {
      expect(changed((m) => (feature(m, "deals-list").landsOn = landsOn))).toEqual(["deals-list: landsOn is set, but its page does not forward"]);
    }
  });

  test("a page forwards by its code, not by its text, to a mapped screen for the same roles", () => {
    const { pageFile } = feature(map, "sales-list");
    const written = (body: string, landsOn: string, beside = "") => {
      const copy = structuredClone(map);
      feature(copy, "sales-list").landsOn = landsOn;
      const source = `export default function Page({ orgId }) { ${body} }${beside}`;
      return featureMapProblems(copy, { ...repo, read: (file: string) => (file === pageFile ? source : read(file)) });
    };
    const sold = "/[orgId]/deals?view=sold";
    const none = ["sales-list: landsOn is set, but its page does not forward"];
    expect(written("redirect (`/${orgId}/deals?view=sold`);", sold)).toEqual([]);
    expect(written("return redirect(`/${orgId}/deals?view=sold`);", sold)).toEqual([]);
    expect(written("if (orgId) return orgId; redirect(`/${orgId}/deals?view=sold`);", sold)).toEqual(none);
    expect(written("return null;", sold, " function unused(orgId) { redirect(`/${orgId}/deals?view=sold`); }")).toEqual(none);
    expect(written("// redirect(`/${orgId}/deals?view=sold`);\n return null;", sold)).toEqual(none);
    expect(written("if (!orgId) { redirect(`/${orgId}/deals?view=sold`); } return null;", sold)).toEqual(none);
    expect(written("redirect(`/${orgId}/nowhere`);", "/[orgId]/nowhere")).toEqual([
      "sales-list: it forwards to /[orgId]/nowhere, which is not a mapped screen",
    ]);
    expect(written("redirect(`/${orgId}/accounting`);", "/[orgId]/accounting")).toEqual([
      "sales-list: it forwards to /[orgId]/accounting, which other roles may open",
    ]);
  });

  test("a proof that names a missing test is reported", () => {
    expect(changed((m) => (feature(m, "sale-wizard").proof[0].testName = "no such test"))).toEqual([
      expect.stringContaining('no test named "no such test"'),
    ]);
  });

  test("a money screen without a proof is reported", () => {
    expect(changed((m) => (feature(m, "sale-wizard").proof = []))).toEqual([
      "sale-wizard: needs an interaction proof or a stated interaction gap",
    ]);
  });

  test("a quoted string that is not a test declaration is not a proof", () => {
    const missing = [expect.stringContaining('no test named "deal-identity"')];
    expect(provedBy("deal-identity", `test("opens a deal", async ({ page }) => page.getByTestId("deal-identity"));`)).toEqual(missing);
    expect(provedBy("deal-identity", `test.describe("deal-identity", () => {});`)).toEqual(missing);
  });

  test("a skipped test is not a proof", () => {
    for (const source of [
      `test.skip("saves", () => {});`,
      `test.fixme("saves", () => {});`,
      `test.describe.skip("group", () => { test("saves", () => {}); });`,
      `describe.skip("group", () => { it("saves", () => {}); });`,
    ]) {
      expect(provedBy("saves", source), source).toEqual([expect.stringContaining('no test named "saves"')]);
    }
  });

  test("test declarations and their modifiers are proofs", () => {
    for (const source of [
      `test("saves", () => {});`,
      `it.only("saves", () => {});`,
      `setup('saves', () => {});`,
      `test.each([1, 2])("saves", () => {});`,
      `test.describe("group", () => { test.fail("saves", { tag: "@x" }, () => {}); });`,
    ]) {
      expect(provedBy("saves", source), source).toEqual([]);
    }
  });

  test("a test or group switched off by Vitest options is not a proof", () => {
    for (const source of [
      `test("saves", { skip: true }, () => {});`,
      `it("saves", { todo: true }, () => {});`,
      `test("saves", { timeout: 9, fails: true, skip: true }, () => {});`,
      `test("saves", { only: true, "todo": true }, () => {});`,
      `test.each([1])("saves", { skip: true }, () => {});`,
      `test("saves", { skip: !process.env.CI }, () => {});`,
      `test("saves", { skip }, () => {});`,
      `test("saves", { ...options }, () => {});`,
      `test("saves", options, () => {});`,
      `test("saves", OPTIONS);`,
      `test("saves", options());`,
      `test("saves", () => {}, { skip: false });`,
      `test("saves", { skip: false });`,
      `test("saves");`,
      `describe("group", { skip: true }, () => { it("saves", () => {}); });`,
      `describe("group", { todo: true }, () => { it("saves", { skip: false }, () => {}); });`,
      `suite("group", options, () => { it("saves", () => {}); });`,
    ]) {
      expect(provedBy("saves", source), source).toEqual([expect.stringContaining('no test named "saves"')]);
    }
  });

  test("options that switch nothing off leave the proof", () => {
    for (const source of [
      `test("saves", { skip: false, todo: false }, () => {});`,
      `test("saves", { fails: true }, async () => {});`,
      `test("saves", () => {}, 10_000);`,
      `describe("group", { timeout: 9 }, () => { it("saves", function () {}); });`,
    ]) {
      expect(provedBy("saves", source), source).toEqual([]);
    }
  });

  /** The backend problems of the sale wizard when its page holds `page`, beside made-up files. */
  const reading = (page: string, others: Record<string, string> = {}, sources: string[] = []) => {
    const copy = structuredClone(map);
    const sale = feature(copy, "sale-wizard");
    sale.sources = [sale.pageFile, ...sources];
    const fake: Record<string, string> = { ...others, [sale.pageFile]: page };
    return featureMapProblems(copy, {
      ...repo,
      files: [...repo.files, "convex/a.ts", "convex/b.ts", "convex/nested/c.ts"],
      read: (file: string) => fake[file] ?? (file.startsWith("lib/fake") ? null : read(file)),
    }).filter((problem) => /^sale-wizard: (reads|cannot read) /.test(problem));
  };
  const API = `import { api } from "@/convex/_generated/api";\n`;
  const uncovered = (module: string) =>
    `sale-wizard: reads convex/${module}.ts, which no source covers. ` +
    `Add "convex/${module}.ts" to the sources of "sale-wizard" in regression/feature-map.json`;

  test("backend modules are followed through imports, aliases and re-exports", () => {
    const others = {
      "lib/fake/index.ts": `export * from "./hooks";`,
      "lib/fake/hooks.ts": `${API}export const useB = () => useMutation(api.b.save);`,
      "lib/fake/lazy.tsx": `import { api as backend } from "../../convex/_generated/api";\nuseQuery(backend.nested.c.get);`,
    };
    const page = `${API}import { useB } from "@/lib/fake";\nconst Lazy = dynamic(() => import("@/lib/fake/lazy"));\nuseQuery(api?.a["list"]);`;
    expect(reading(page, others)).toEqual([uncovered("a"), uncovered("b"), uncovered("nested/c")]);
    expect(reading(page, others, ["convex/a.ts", "convex/b.ts", "convex/nested/*.ts"])).toEqual([]);
  });

  test("types and internal references are not backend reads", () => {
    const page = `${API}import type { T } from "@/lib/fake/types";\nimport { internal } from "@/convex/_generated/api";\ntype R = FunctionReturnType<typeof api.a.list>;\nrun(internal.b.save);`;
    expect(reading(page, { "lib/fake/types.ts": `${API}useQuery(api.a.list);` })).toEqual([]);
  });

  test("a backend reference that cannot be read from the syntax is reported", () => {
    for (const line of [
      `useQuery(api.a[name]);`,
      `useQuery(api[name].list);`,
      `const { list } = api.a;`,
      `const backend = api;`,
      `const holder = { api };`,
      `useQuery(api.nowhere.list);`,
      `export { api };`,
      `export { api as backend } from "@/convex/_generated/api";`,
      `export * from "@/convex/_generated/api";`,
      `import * as generated from "@/convex/_generated/api";`,
      `import { anyApi } from "convex/server";`,
      `import { gone } from "@/lib/fake/gone";`,
      `import(path);`,
      `const generated = await import("@/convex/_generated/api");`,
      `const { api: lazy } = require("@/convex/_generated/api");`,
      `import * as server from "convex/server";`,
    ]) {
      expect(reading(`${API}${line}`), line).toEqual([expect.stringMatching(/^sale-wizard: cannot read /)]);
    }
  });

  test("a money or approval screen without an interaction proof or stated gap is reported", () => {
    const needs = (id: string) => [`${id}: needs an interaction proof or a stated interaction gap`];
    const renderOnly = [{ covers: "render", file: "playwright/role-audit/roles.spec.ts", testName: null, gap: "nightly" }];
    expect(changed((m) => (feature(m, "sale-wizard").proof = renderOnly))).toEqual(needs("sale-wizard"));
    expect(changed((m) => Object.assign(feature(m, "approvals"), { money: false, proof: renderOnly }))).toEqual(needs("approvals"));
    const gap = { covers: "interaction", testName: null, gap: "no interaction scenario exists" };
    expect(changed((m) => (feature(m, "sale-wizard").proof = [gap]))).toEqual([]);
    expect(changed((m) => (feature(m, "sale-wizard").proof = [{ ...gap, gap: "" }]))).toContain(
      "sale-wizard: a proof without a test name must state its gap",
    );
  });

  test("an access list that is not a list is reported", () => {
    expect(changed((m) => (feature(m, "sale-wizard").access.all = "view:sales"))).toContain(
      "sale-wizard: access all must be a list",
    );
  });

  test("a new page is noticed whatever its extension", () => {
    for (const extension of ["js", "jsx", "ts"]) {
      const page = `app/brand-new/page.${extension}`;
      expect(featureMapProblems(map, { ...repo, files: [...repo.files, page] })).toEqual([`${page}: neither mapped nor pending`]);
    }
  });

  test("routes and sources read bracketed folders literally", () => {
    expect(routeForPage("app/(dashboard)/[orgId]/deals/page.tsx")).toBe("/[orgId]/deals");
    expect(sourceMatches("app/[orgId]/**", "app/[orgId]/deals/page.tsx")).toBe(true);
    expect(sourceMatches("app/[orgId]/**", "app/o/deals/page.tsx")).toBe(false);
    expect(sourceMatches("convex/accounting*.ts", "convex/accounting/posting.ts")).toBe(false);
  });
});
