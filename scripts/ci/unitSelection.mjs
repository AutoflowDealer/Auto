/**
 * SCRUM-1149 phase 2(d): the affected test selection the coverage runner reads
 * (docs/adr/2026-12-17-scrum1149-affected-unit-tests.md, section 4).
 *
 * Every doubt about the plan throws: the runner never falls back to a smaller or to the full set on its own.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const refusal = (file, reason) => new Error(`The unit selection ${file} ${reason}`);

/** The plan `{ mode: "affected", selected: [paths], sliceCount }` at `file`, each path once; extra keys are ignored. */
export function readSelectionPlan(file) {
  const refuse = (reason) => {
    throw refusal(file, reason);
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
  return { selected, sliceCount };
}

/**
 * The plan at `file` against this tree. `census` holds every test file the runner batches. The authority suite is not in
 * it but may be selected: it is dropped from the result, because it always runs as its own unit. `digest` names the
 * returned files, for the slice maps' identity.
 */
export function readUnitSelection(file, census, authorityTest) {
  const { selected, sliceCount } = readSelectionPlan(file);
  const known = new Set([...census, authorityTest]);
  const unknown = selected.filter((entry) => !known.has(entry));
  if (unknown.length > 0) throw refusal(file, `names paths that are not test files of this tree: ${unknown.join(", ")}`);
  const chosen = new Set(selected);
  const files = census.filter((entry) => chosen.has(entry));
  return { selected: files, sliceCount, digest: createHash("sha256").update(JSON.stringify(files)).digest("hex") };
}
