/**
 * SCRUM-1151 step 3, part 2: which screens a change has to be verified on. Pure: a change list and the
 * feature map in, the required cells out. Nothing is driven and nothing is judged here.
 * Design: docs/adr/2026-12-22-scrum1151-runtime-verify.md.
 */
import { classifyChange } from "../ci/unitTestSelection.mjs";
import { sourceMatches } from "./featureMap.mjs";

/** Files many screens are built on. A screen listing one in its sources does not narrow it. */
const SHARED = [
  /^app\/(.*\/)?layout\.(tsx|ts|jsx|js)$/,
  /^components\/(ui|providers)\//,
  /^components\/ConvexClientProvider\.tsx$/,
  // Every backend file: modules import and call each other, which the map's sources do not follow.
  /^convex\//,
];
const VIEWPORTS = { desktop: { width: 1440, height: 900 }, phone: { width: 375, height: 812 } };
const FULL_MATRIX = [["en", "desktop"], ["en", "phone"], ["ar", "desktop"], ["ar", "phone"]];
/** A plan over every screen runs these two; the full run covers the rest. */
const WIDE_MATRIX = [["en", "desktop"], ["ar", "phone"]];

/**
 * One screen to drive. The plan file carries these to the spec.
 * @typedef {{ feature: string, route: string, role: string, language: "en" | "ar", viewport: "desktop" | "phone",
 *   size: { width: number, height: number }, expect: "ready" | "denied",
 *   lands: string }} Cell  `lands` is where the screen is judged: another route when the page only forwards
 */

/** One fixed order, so a plan does not depend on the order of its input. */
function byName(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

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

/** The driver fills in the dealership only. It has no address for one car or one customer. */
const canOpen = (feature) => !feature.route.replace("[orgId]", "").includes("[");

/**
 * Which screens have a changed file among their sources, and which file (the first by name, so the order
 * of the change list does not matter) makes the plan cover every other screen too.
 */
function select(files, features) {
  const owns = (feature, file) => feature.sources.some((source) => sourceMatches(source, file));
  const direct = new Set(features.filter((feature) => files.some((file) => owns(feature, file))));
  const wideBecause = [...files]
    .sort(byName)
    .find((file) => SHARED.some((shared) => shared.test(file)) || !features.some((feature) => owns(feature, file)));
  return { direct, wideBecause };
}

/** The unit tests' own rule for "documentation no test reads", asked of one file. */
const isDocumentation = (entry) =>
  classifyChange({ event: "pull_request", changed: [entry], baseCoverageAvailable: true }).mode === "docs-only";
function cellsFor(feature, roles, matrix) {
  const cells = roles.flatMap((role) =>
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
        lands: feature.landsOn ?? feature.route,
      })),
  );
  // Screen by screen: another screen's cells must not hide one that lost its own.
  if (cells.length !== roles.length * matrix.length) {
    throw new CannotPlan(`${feature.id} does not offer every language its plan has to cover`);
  }
  return cells;
}

/**
 * @param {{ changed: { status: string, path: string, oldMode: string, newMode: string }[], map: any }} input
 * @returns {{ scope: "NOT_APPLICABLE" | "SELECTED" | "ALL", reason: string,
 *   cells: Cell[], changedPending: string[], notExercised: string[] }}
 * @throws {CannotPlan}
 */
export function planVerify({ changed, map }) {
  assertUsable(map);
  if (!changed.length) throw new CannotPlan("the change list is empty");
  // Judged file by file, so one more file can only add cells.
  // A file a screen lists as its source is matched first: that screen reads it, whatever its kind.
  const listed = (file) => map.features.some((feature) => feature.sources.some((source) => sourceMatches(source, file)));
  const code = changed.filter((entry) => listed(entry.path) || !isDocumentation(entry)).map((entry) => entry.path);
  if (!code.length) {
    const reason = "only documentation no test reads changed";
    return { scope: "NOT_APPLICABLE", reason, cells: [], changedPending: [], notExercised: [] };
  }
  const screens = map.features.filter(canOpen);
  // A file that only a screen of one record uses belongs to no screen here, so the plan covers them all.
  const { direct, wideBecause } = select(code, screens);
  const { direct: changedScreens } = select(code, map.features);
  const unopened = map.features.filter((feature) => !canOpen(feature) && (wideBecause || changedScreens.has(feature)));
  // A screen changed directly gets every combination; the others are added by a wide plan, with two.
  const cells = screens.flatMap((feature) => {
    if (direct.has(feature)) return cellsFor(feature, map.roles, FULL_MATRIX);
    return wideBecause ? cellsFor(feature, map.roles, WIDE_MATRIX) : [];
  });
  if (!cells.length) throw new CannotPlan("no cell is required for a code change");
  const changedPending = [...new Set(code.filter((file) => map.pending.includes(file)))].sort(byName);
  const narrowed = wideBecause && direct.size < screens.length;
  const notExercised = [
    ...changedPending.map((file) => `${file}: changed, but not mapped`),
    `${map.pending.length} pages are not mapped`,
    ...unopened.map(({ route }) => `${route}: needs the address of one record, so no cell opens it`),
    ...(narrowed ? ["on screens with no changed source, Arabic desktop and English phone are left to the full run"] : []),
  ];
  return {
    scope: wideBecause ? "ALL" : "SELECTED",
    reason: wideBecause ? `${wideBecause} is shared or belongs to no mapped screen a plan can open` : "every changed file belongs to a mapped screen",
    cells,
    changedPending,
    notExercised,
  };
}
