import { describe, expect, test } from "vitest";
import { judge } from "./judge.mjs";

const HEAD = "a".repeat(40);
const DIGEST = "b".repeat(64);
const cell = (role: string, expected = "ready") => ({
  feature: "accounting",
  route: "/[orgId]/accounting",
  role,
  language: "en",
  viewport: "desktop",
  expect: expected,
});
const CELLS = [cell("OWNER"), cell("SALES", "denied")];
const plan = (extra = {}) => ({ head: HEAD, mapDigest: DIGEST, scope: "SELECTED", cells: CELLS, changedPending: [] as string[], ...extra });
const passed = (of = cell("OWNER")) => ({ ...of, status: "passed", attempts: 1 });
const record = (cells: unknown[] = CELLS.map((c) => passed(c)), extra = {}) => ({ head: HEAD, mapDigest: DIGEST, cells, ...extra });
const verdict = (planned: unknown, recorded: unknown) => {
  const { verdict: name, exitCode } = judge(planned, recorded);
  return `${name} ${exitCode}`;
};

describe("verify judge", () => {
  test("every required cell passed at the first attempt", () => {
    expect(verdict(plan(), record())).toBe("PASS 0");
  });

  test("a change that needs nothing is not applicable", () => {
    expect(verdict(plan({ scope: "NOT_APPLICABLE", cells: [] }), record([]))).toBe("NOT_APPLICABLE 0");
  });

  test.each([
    ["a failed cell", record([passed(), { ...passed(CELLS[1]), status: "failed" }])],
    ["a cell that passed only on retry", record([passed(), { ...passed(CELLS[1]), attempts: 2 }])],
    ["a failed cell beside a missing one", record([{ ...passed(), status: "failed" }])],
  ])("%s fails", (_name, recorded) => {
    expect(verdict(plan(), recorded)).toBe("FAIL 1");
  });

  test.each([
    ["no record", undefined],
    ["a record that is not an object", "passed"],
    ["cells that are not a list", record({} as unknown[])],
    ["another commit", record(undefined, { head: "c".repeat(40) })],
    ["another map", record(undefined, { mapDigest: "c".repeat(64) })],
    ["a cell that was not required", record([...CELLS.map((c) => passed(c)), passed(cell("MANAGER"))])],
    ["a cell for another expectation", record([passed(), passed(cell("SALES", "ready"))])],
    ["a cell recorded twice", record([passed(), passed(), passed(CELLS[1])])],
    ["a missing cell", record([passed()])],
    ["a skipped cell", record([passed(), { ...passed(CELLS[1]), status: "skipped" }])],
    ["an unknown status", record([passed(), { ...passed(CELLS[1]), status: "ok" }])],
    ["no attempt count", record([passed(), { ...CELLS[1], status: "passed" }])],
    ["an empty result", record([passed(), null])],
  ])("%s is never a pass", (_name, recorded) => {
    expect(verdict(plan(), recorded)).toBe("CANNOT_RUN 2");
  });

  test.each([
    ["no plan", undefined],
    ["a plan without a commit", plan({ head: undefined })],
    ["a plan without a map digest", plan({ mapDigest: undefined })],
    ["a plan without the pending list", plan({ changedPending: undefined })],
    ["an unknown scope", plan({ scope: "SOME" })],
    ["no cell for a code change", plan({ cells: [] })],
    ["a repeated required cell", plan({ cells: [...CELLS, CELLS[0]] })],
    ["not applicable yet listing cells", plan({ scope: "NOT_APPLICABLE" })],
  ])("%s cannot be judged", (_name, planned) => {
    expect(verdict(planned, record())).toBe("CANNOT_RUN 2");
  });

  test("a changed page that is only pending is not proven, and named", () => {
    const result = judge(plan({ changedPending: ["app/x/page.tsx"] }), record());
    expect(result).toMatchObject({ verdict: "NOT_PROVEN", exitCode: 4 });
    expect(result.reasons).toContain("app/x/page.tsx: changed, but not mapped");
  });

  test("a failure or a missing cell is reported before a pending page", () => {
    const pending = plan({ changedPending: ["app/x/page.tsx"] });
    expect(verdict(pending, record([passed(), { ...passed(CELLS[1]), status: "failed" }]))).toBe("FAIL 1");
    expect(verdict(pending, record([passed()]))).toBe("CANNOT_RUN 2");
  });

  test("the verdict names the cells and the commit it judged", () => {
    const result = judge(plan(), record([passed(), { ...passed(CELLS[1]), status: "failed" }]));
    expect(result).toMatchObject({ head: HEAD, mapDigest: DIGEST, required: 2 });
    expect(result.reasons).toEqual(["accounting /[orgId]/accounting SALES en desktop denied: failed"]);
  });
});
