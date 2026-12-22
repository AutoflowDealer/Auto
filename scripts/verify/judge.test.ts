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

  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  /** A row whose fields are all inherited, so a file written from it holds none of them. */
  const inherited = (of: object) => Object.create(of) as object;

  test.each([
    ["a plan whose cell list is only a hole", plan({ cells: Array(1) }), record(Array(1)), "the plan cannot be read"],
    ["plan cells that only inherit their fields", plan({ cells: CELLS.map(inherited) }), record(), "the plan cannot be read"],
    ["a plan that cannot be written to a file", plan({ extra: 1n }), record(), "the plan cannot be read"],
    ["a hole in the record", plan(), record(Object.assign(Array(3), [passed(), passed(CELLS[1])])), "the record cannot be read"],
    ["results that only inherit their fields", plan(), record(CELLS.map((c) => inherited(passed(c)))), "the record cannot be read"],
    ["a record that cannot be written to a file", plan(), record(undefined, { extra: cyclic }), "the record cannot be read"],
    ["the same cell required both ready and denied", plan({ cells: [cell("OWNER"), cell("OWNER", "denied")] }),
      record([passed(), passed(cell("OWNER", "denied"))]), "the plan requires a cell twice"],
  ])("%s is judged as a file would hold it: never a pass", (_name, planned, recorded, reason) => {
    expect(judge(planned, recorded)).toMatchObject({ verdict: "CANNOT_RUN", exitCode: 2, reasons: [reason] });
  });

  // One row per rule, and each reaches its own rule: without it the run would pass or name another reason.
  const UNREADABLE_PLAN = "the plan cannot be read";
  const UNREADABLE_RECORD = "the record cannot be read";
  const FIELDS = ["feature", "route", "role", "language", "viewport", "expect"] as const;
  const one = (changed: object, extra: object = {}) => {
    const planned = { ...cell("OWNER"), ...changed };
    return [plan({ cells: [planned] }), record([{ ...passed(planned), ...extra }])] as const;
  };
  const attempted = (attempts: unknown) => record([passed(), { ...passed(CELLS[1]), attempts }]);

  type Row = [name: string, planned: unknown, recorded: unknown, reason: string];

  test.each<Row>([
    ["no commit on either side", plan({ head: undefined }), record(undefined, { head: undefined }), UNREADABLE_PLAN],
    ["an empty commit on either side", plan({ head: "" }), record(undefined, { head: "" }), UNREADABLE_PLAN],
    ["no map digest on either side", plan({ mapDigest: undefined }), record(undefined, { mapDigest: undefined }), UNREADABLE_PLAN],
    ["an unknown scope", plan({ scope: "SOME" }), record(), UNREADABLE_PLAN],
    ["no cell list", plan({ cells: undefined }), record([]), UNREADABLE_PLAN],
    ["no pending list", plan({ changedPending: undefined }), record(), UNREADABLE_PLAN],
    ["a pending page without a name", plan({ changedPending: [""] }), record(), UNREADABLE_PLAN],
    ["a pending page that is not text", plan({ changedPending: [1] as unknown as string[] }), record(), UNREADABLE_PLAN],
    ...FIELDS.map((field): Row => [`a plan cell without its ${field}`, ...one({ [field]: "" }), UNREADABLE_PLAN]),
    ["a selected change with no cell", plan({ cells: [] }), record([]), "the plan's cells do not fit its scope"],
    ["a wide change with no cell", plan({ scope: "ALL", cells: [] }), record([]), "the plan's cells do not fit its scope"],
    ["not applicable with cells", plan({ scope: "NOT_APPLICABLE" }), record(), "the plan's cells do not fit its scope"],
    ["a cell required twice", plan({ cells: [...CELLS, CELLS[0]] }), record(), "the plan requires a cell twice"],
    ["no record", plan(), undefined, UNREADABLE_RECORD],
    ["a record without a cell list", plan(), record({} as unknown[]), UNREADABLE_RECORD],
    ["a result without a feature", plan(), record([passed(), { ...passed(CELLS[1]), feature: "" }]), UNREADABLE_RECORD],
    ["an unknown status", plan(), record([passed(), { ...passed(CELLS[1]), status: "ok" }]), UNREADABLE_RECORD],
    ["a fraction of an attempt", plan(), attempted(1.5), UNREADABLE_RECORD],
    ["an attempt count in text", plan(), attempted("1"), UNREADABLE_RECORD],
    ["no attempt", plan(), attempted(0), UNREADABLE_RECORD],
    ["a negative attempt count", plan(), attempted(-1), UNREADABLE_RECORD],
    ["another commit", plan(), record(undefined, { head: "c".repeat(40) }), "the record is for another commit"],
    ["another map", plan(), record(undefined, { mapDigest: "c".repeat(64) }), "the record is for another feature map"],
    ...FIELDS.map((field): Row => {
      const other = { ...passed(), [field]: "other" };
      const named = FIELDS.map((name) => other[name]).join(" ");
      return [`a result for another ${field}`, plan({ cells: [cell("OWNER")] }), record([other]),
        `a cell that was not required: ${named}`];
    }),
    ["a result recorded twice", plan(), record([passed(), passed(), passed(CELLS[1])]),
      "a cell recorded twice: accounting /[orgId]/accounting OWNER en desktop ready"],
  ])("refuses %s", (_name, planned, recorded, reason) => {
    expect(judge(planned, recorded)).toMatchObject({ verdict: "CANNOT_RUN", exitCode: 2, reasons: [reason] });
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
