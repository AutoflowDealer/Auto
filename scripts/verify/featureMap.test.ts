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
const PENDING_CEILING = 72;

/** A file's text, or null when there is no such file. */
const read = (file: string) => {
  try {
    return readFileSync(path.join(root, file), "utf8");
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === "ENOENT" || code === "EISDIR") return null;
    throw error;
  }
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

describe("feature map", () => {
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

  test("a proof that names a missing test is reported", () => {
    expect(changed((m) => (feature(m, "sale-wizard").proof[0].testName = "no such test"))).toEqual([
      expect.stringContaining('no test named "no such test"'),
    ]);
  });

  test("a money screen without a proof is reported", () => {
    expect(changed((m) => (feature(m, "sale-wizard").proof = []))).toEqual(["sale-wizard: a money screen needs a proof"]);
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
