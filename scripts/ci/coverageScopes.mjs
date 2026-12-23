/**
 * SCRUM-1151: the run phase writes two slice maps from one set of blobs, so each
 * report has its own units and keeps only its own files: the unit report holds
 * the coverageInclude.mjs list, the Sonar report the Sonar scope.
 */
import path from "node:path";

// The one statement of the Sonar scope: Vitest's include globs and the Sonar map's filter both come from it.
const SONAR_SCOPE = [
  ["convex", ["ts"]],
  // .cjs CI helpers have suites in scripts/, so they are measured (SCRUM-293).
  ["scripts", ["ts", "mjs", "cjs"]],
  // Guardrail checker and lint rules (SCRUM-426, SCRUM-1151). Only these two quality/ directories: the trusted
  // LCOV validator (scripts/validateLcovSources.cjs, from main) refuses any other.
  ["quality/guardrails", ["mjs"]],
  ["quality/eslint", ["mjs"]],
];

export const sonarIncludeArgs = SONAR_SCOPE.flatMap(([directory, extensions]) =>
  extensions.map((extension) => `--coverage.include=${directory}/**/*.${extension}`),
);

/** A coverage key (absolute, Windows or POSIX) as a repo-relative path with forward slashes. */
function repoRelative(root, file) {
  const paths = /^[A-Za-z]:/.test(root) ? path.win32 : path.posix;
  return paths.relative(root, file).replaceAll("\\", "/");
}

export function unitReportFiles(root, include) {
  const listed = new Set(include);
  return (file) => listed.has(repoRelative(root, file));
}

export function sonarReportFiles(root) {
  return (file) => {
    const relative = repoRelative(root, file);
    return SONAR_SCOPE.some(
      ([directory, extensions]) =>
        relative.startsWith(`${directory}/`) && extensions.some((extension) => relative.endsWith(`.${extension}`)),
    );
  };
}

/** The work units a report is made of: the unit report takes all of them, the Sonar report only the Sonar units. */
export const reportUnits = (report, units) => (report === "sonar" ? units.filter((unit) => unit.mode === "sonar") : units);
