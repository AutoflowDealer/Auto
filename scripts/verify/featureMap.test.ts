import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { DEFAULT_ROLE_TEMPLATES } from "../../convex/utils/permissions";
import { mainNavigation, settingsNavigation } from "../../lib/navigation";
import { resolveGit } from "../contractSkew/gitExecutable.mjs";
import { featureMapProblems, routeForPage, sourceMatches } from "./featureMap.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const map = JSON.parse(readFileSync(path.join(root, "regression/feature-map.json"), "utf8"));

/** Lower this when a page moves from pending to features. It never goes up: map a new page instead. */
const PENDING_CEILING = 72;

const read = (file: string) => {
  const full = path.join(root, file);
  return existsSync(full) && statSync(full).isFile() ? readFileSync(full, "utf8") : null;
};

const repo = {
  files: execFileSync(resolveGit(), ["ls-files", "app", "components", "convex"], { cwd: root, encoding: "utf8" })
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
    expect(changed((m) => m.features[0].access.allowed.pop())).toEqual([
      expect.stringMatching(/^sale-wizard: allowed must be /),
    ]);
  });

  test("a rule that differs from navigation is reported", () => {
    expect(changed((m) => (m.features[0].access.all = ["view:finance"]))).toContain(
      "sale-wizard: access differs from lib/navigation.ts",
    );
  });

  test("a proof that names a missing test is reported", () => {
    expect(changed((m) => (m.features[0].proof[0].testName = "no such test"))).toEqual([
      expect.stringContaining('no test named "no such test"'),
    ]);
  });

  test("a money screen without a proof is reported", () => {
    expect(changed((m) => (m.features[0].proof = []))).toEqual(["sale-wizard: a money screen needs a proof"]);
  });

  test("routes and sources read bracketed folders literally", () => {
    expect(routeForPage("app/(dashboard)/[orgId]/deals/page.tsx")).toBe("/[orgId]/deals");
    expect(sourceMatches("app/[orgId]/**", "app/[orgId]/deals/page.tsx")).toBe(true);
    expect(sourceMatches("app/[orgId]/**", "app/o/deals/page.tsx")).toBe(false);
    expect(sourceMatches("convex/accounting*.ts", "convex/accounting/posting.ts")).toBe(false);
  });
});
