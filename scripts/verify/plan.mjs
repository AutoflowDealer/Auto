/**
 * SCRUM-1151 step 3, part 2: which screens a change has to be verified on. Pure: a change list and the
 * feature map in, the required cells out. Nothing is driven and nothing is judged here.
 * Design: docs/adr/2026-12-22-scrum1151-runtime-verify.md.
 */
import { classifyChange, isDocsOnlyPath } from "../ci/unitTestSelection.mjs";
import { sourceMatches } from "./featureMap.mjs";

/** Files many screens are built on. A screen listing one in its sources does not narrow it. */
const SHARED = [
  /^app\/(.*\/)?layout\.(tsx|ts|jsx|js)$/,
  /^components\/(ui|providers)\//,
  /^components\/ConvexClientProvider\.tsx$/,
  /^convex\/schema\.ts$/,
  /^convex\/utils\//,
];
const VIEWPORTS = { desktop: "1440x900", phone: "375x812" };
const FULL_MATRIX = [["en", "desktop"], ["en", "phone"], ["ar", "desktop"], ["ar", "phone"]];
/** A plan over every screen runs these two; the full run covers the rest. */
const WIDE_MATRIX = [["en", "desktop"], ["ar", "phone"]];

/** A plan that cannot be made. The command reports it as "could not run", never as a pass. */
export class CannotPlan extends Error {}

function assertUsable(map) {
  const { features, pending, roles } = map ?? {};
  if (!Array.isArray(features) || !features.length || !Array.isArray(pending) || !Array.isArray(roles) || !roles.length) {
    throw new CannotPlan("the feature map has no features, pending list or roles");
  }
  for (const { id, route, sources, languages, access } of features) {
    const lists = [sources, languages, access?.allowed, access?.denied];
    if (!id || !route || !lists.every(Array.isArray)) throw new CannotPlan(`the map entry ${id} is incomplete`);
    const undecided = roles.filter((role) => access.allowed.includes(role) === access.denied.includes(role));
    if (undecided.length) throw new CannotPlan(`${id} does not say whether ${undecided.join(", ")} may open it`);
  }
}

/** The screens the changed files select. `wideBecause` is set when that is all of them. */
function select(files, features) {
  const selected = new Set();
  for (const file of files) {
    const owners = SHARED.some((shared) => shared.test(file))
      ? []
      : features.filter((feature) => feature.sources.some((source) => sourceMatches(source, file)));
    if (!owners.length) return { selected: features, wideBecause: `${file} is shared or belongs to no mapped screen` };
    owners.forEach((feature) => selected.add(feature));
  }
  return { selected: features.filter((feature) => selected.has(feature)) };
}

function cellsFor(feature, roles, matrix) {
  return roles.flatMap((role) =>
    matrix
      .filter(([language]) => feature.languages.includes(language))
      .map(([language, viewport]) => ({
        feature: feature.id,
        route: feature.route,
        role,
        language,
        viewport,
        size: VIEWPORTS[viewport],
        expect: feature.access.allowed.includes(role) ? "ready" : "denied",
      })),
  );
}

/**
 * @param {{ changed: { status: string, path: string, oldMode: string, newMode: string }[], map: any }} input
 * @returns {{ scope: "NOT_APPLICABLE" | "SELECTED" | "ALL", reason: string,
 *   cells: { feature: string, route: string, role: string, language: string, viewport: string, size: string, expect: string }[],
 *   notExercised: string[] }}
 * @throws {CannotPlan}
 */
export function planVerify({ changed, map }) {
  assertUsable(map);
  if (!changed.length) throw new CannotPlan("the change list is empty");
  // The unit tests' own rule for "documentation no test reads".
  if (classifyChange({ event: "pull_request", changed, baseCoverageAvailable: true }).mode === "docs-only") {
    return { scope: "NOT_APPLICABLE", reason: "only documentation no test reads changed", cells: [], notExercised: [] };
  }
  const code = changed.map((entry) => entry.path).filter((file) => !isDocsOnlyPath(file));
  const { selected, wideBecause } = select(code.length ? code : changed.map((entry) => entry.path), map.features);
  const matrix = wideBecause ? WIDE_MATRIX : FULL_MATRIX;
  const cells = selected.flatMap((feature) => cellsFor(feature, map.roles, matrix));
  if (!cells.length) throw new CannotPlan("no cell is required for a code change");
  const notExercised = [
    ...code.filter((file) => map.pending.includes(file)).map((file) => `${file}: changed, but not mapped`),
    `${map.pending.length} pages are not mapped`,
    ...(wideBecause ? ["Arabic on desktop and English on a phone are left to the full run"] : []),
  ];
  return {
    scope: wideBecause ? "ALL" : "SELECTED",
    reason: wideBecause ?? "every changed file belongs to a mapped screen",
    cells,
    notExercised,
  };
}
