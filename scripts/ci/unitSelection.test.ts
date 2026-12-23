/**
 * SCRUM-1149 phase 2(d): the affected selection the coverage runner reads
 * (docs/adr/2026-12-17-scrum1149-affected-unit-tests.md, section 4).
 */
import { afterEach, describe, expect, test } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { readUnitSelection } from "./unitSelection.mjs";

const AUTHORITY = "convex/unifiedDealFeeAuthority.test.ts";
const CENSUS = ["convex/d.test.ts", "lib/a.test.ts", "lib/b.test.ts"];

const scratch: string[] = [];
afterEach(() => {
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function planFile(text: string): string {
  const directory = mkdtempSync(path.join(os.tmpdir(), "autoflow-unit-selection-"));
  scratch.push(directory);
  const file = path.join(directory, "plan.json");
  writeFileSync(file, text);
  return file;
}

const read = (plan: unknown) => readUnitSelection(planFile(JSON.stringify(plan)), CENSUS, AUTHORITY);
const valid = { mode: "affected", selected: ["lib/b.test.ts", "convex/d.test.ts"], sliceCount: 3 };
const digestOf = (files: string[]) => createHash("sha256").update(JSON.stringify(files)).digest("hex");

describe("readUnitSelection", () => {
  test("returns the selected files in census order with the plan's slice count, ignoring extra keys", () => {
    const selected = ["convex/d.test.ts", "lib/b.test.ts"];
    expect(read({ ...valid, reason: "static closure" })).toEqual({ selected, sliceCount: 3, digest: digestOf(selected) });
  });

  test("the digest is of the files the planner gets: not of the plan's order, its authority entry or its other keys", () => {
    const { digest } = read(valid);
    expect(read({ mode: "affected", selected: [AUTHORITY, "convex/d.test.ts", "lib/b.test.ts"], sliceCount: 5, extra: 1 }).digest).toBe(digest);
    expect(read({ ...valid, selected: ["lib/a.test.ts", "convex/d.test.ts"] }).digest).not.toBe(digest);
  });

  test("accepts the authority suite and leaves it out of the files: it always runs as its own unit", () => {
    expect(read({ ...valid, selected: [AUTHORITY, "lib/a.test.ts"] })).toMatchObject({ selected: ["lib/a.test.ts"], sliceCount: 3 });
    expect(read({ ...valid, selected: [AUTHORITY] })).toMatchObject({ selected: [], sliceCount: 3 });
  });

  test.each([2, 24])("accepts the slice count %i", (sliceCount) => {
    expect(read({ ...valid, sliceCount }).sliceCount).toBe(sliceCount);
  });

  test("a file that cannot be read is refused", () => {
    expect(() => readUnitSelection(path.join(os.tmpdir(), "autoflow-no-such-plan.json"), CENSUS, AUTHORITY)).toThrow(/unit selection.*cannot be read/);
  });

  test("invalid JSON is refused", () => {
    expect(() => readUnitSelection(planFile("{"), CENSUS, AUTHORITY)).toThrow(/unit selection.*not valid JSON/);
  });

  test.each([
    ["a plan that is not an object", null, /mode must be "affected"/],
    ["another mode", { ...valid, mode: "full" }, /mode must be "affected"/],
    ["no selected list", { mode: "affected", sliceCount: 3 }, /non-empty array of file paths/],
    ["an empty selection", { ...valid, selected: [] }, /non-empty array of file paths/],
    ["a selection that is not a list", { ...valid, selected: "lib/a.test.ts" }, /non-empty array of file paths/],
    ["an entry that is not a string", { ...valid, selected: ["lib/a.test.ts", 7] }, /non-empty array of file paths/],
    ["a duplicate", { ...valid, selected: ["lib/a.test.ts", "lib/a.test.ts"] }, /more than once: lib\/a\.test\.ts/],
    ["a duplicate authority entry", { ...valid, selected: [AUTHORITY, AUTHORITY] }, /more than once/],
    ["a path outside the census", { ...valid, selected: ["lib/a.test.ts", "lib/zz.test.ts"] }, /not test files of this tree: lib\/zz\.test\.ts/],
    ["no slice count", { mode: "affected", selected: ["lib/a.test.ts"] }, /sliceCount must be an integer from 2 to 24/],
    ["one slice", { ...valid, sliceCount: 1 }, /sliceCount must be/],
    ["25 slices", { ...valid, sliceCount: 25 }, /sliceCount must be/],
    ["a fractional slice count", { ...valid, sliceCount: 2.5 }, /sliceCount must be/],
    ["a slice count in text", { ...valid, sliceCount: "3" }, /sliceCount must be/],
  ])("refuses %s", (_name, plan, message) => {
    expect(() => read(plan)).toThrow(message);
  });
});
