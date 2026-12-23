/**
 * Test fixture of the coverage runner suites: every test file the repository's Vitest config selects. It
 * deliberately does NOT reuse the runner's collector or excluded directories, so a runner that skips another
 * directory fails their assertions.
 */
import { readdirSync } from "node:fs";
import path from "node:path";
import { compareKeys } from "../coverageSlicePlan.mjs";

const excludedByVitest = new Set([
  "node_modules",
  ".next",
  "out",
  "build",
  "apps",
  "packages",
  ".claude",
  // Repository metadata is not test source even though Vitest's glob engine ignores it implicitly.
  ".git",
]);

export function expectedVitestCensus(directory = process.cwd(), relative = ""): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) return excludedByVitest.has(entry.name) ? [] : expectedVitestCensus(path.join(directory, entry.name), name);
      return entry.isFile() && /\.test\.tsx?$/.test(entry.name) ? [name] : [];
    })
    .sort(compareKeys);
}
