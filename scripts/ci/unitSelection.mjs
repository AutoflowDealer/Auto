/**
 * SCRUM-1149 phase 2(d): the affected test selection the coverage runner reads, and the slice count that goes with it
 * (docs/adr/2026-12-17-scrum1149-affected-unit-tests.md, sections 4 and 5).
 *
 * Every doubt about the plan throws: the runner never falls back to a smaller or to the full set on its own.
 */
import { readFileSync } from "node:fs";

// 24, up from 16, for the 24-slice matrix of the Tests workflow (the Team plan allows 60 concurrent jobs).
export const MAX_SLICES = 24;
const MIN_SLICES = 2;
// ADR section 5: one slice does about 1.7 model seconds per wall second, and should take about 185 wall seconds.
const MODEL_SECONDS_PER_SLICE = 1.7 * 185;

/**
 * The plan `{ mode: "affected", selected: [paths], sliceCount }` at `file`; extra keys are ignored. `census` holds every
 * test file the runner batches. The authority suite is not in it but may be selected: it is dropped from the result,
 * because it always runs as its own unit.
 */
export function readUnitSelection(file, census, authorityTest) {
  const refuse = (reason) => {
    throw new Error(`The unit selection ${file} ${reason}`);
  };
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    refuse(`cannot be read: ${error.message}`);
  }
  let plan;
  try {
    plan = JSON.parse(text);
  } catch (error) {
    refuse(`is not valid JSON: ${error.message}`);
  }
  if (plan?.mode !== "affected") refuse('is refused: mode must be "affected".');
  const { selected, sliceCount } = plan;
  if (!Array.isArray(selected) || selected.length === 0 || !selected.every((entry) => typeof entry === "string")) {
    refuse("is refused: selected must be a non-empty array of file paths.");
  }
  const chosen = new Set();
  for (const entry of selected) {
    if (chosen.has(entry)) refuse(`names a file more than once: ${entry}`);
    chosen.add(entry);
  }
  const known = new Set([...census, authorityTest]);
  const unknown = selected.filter((entry) => !known.has(entry));
  if (unknown.length > 0) refuse(`names paths that are not test files of this tree: ${unknown.join(", ")}`);
  if (!Number.isInteger(sliceCount) || sliceCount < MIN_SLICES || sliceCount > MAX_SLICES) {
    refuse(`is refused: sliceCount must be an integer from ${MIN_SLICES} to ${MAX_SLICES}.`);
  }
  return { selected: census.filter((entry) => chosen.has(entry)), sliceCount };
}

/** ADR section 5, over the planner's work units (onceUnitsFor): their model seconds, and no more slices than units. */
export function affectedSliceCount(units) {
  const seconds = units.reduce((sum, unit) => sum + unit.cost, 0);
  return Math.max(MIN_SLICES, Math.min(MAX_SLICES, units.length, Math.ceil(seconds / MODEL_SECONDS_PER_SLICE)));
}
