import { describe, expect, test } from "vitest";
import { recordPaths } from "./recordPath.mjs";

type Link = { uuid?: string; parentUuid?: string | null; sessionId?: string; isSidechain?: boolean };

/** The ids above the last record, nearest first. */
const pathOf = (...records: Link[]) => {
  const last = records.at(-1);
  if (!last) throw new Error("a path needs a record");
  return recordPaths(records).above(last).map((record: Link) => record.uuid);
};

describe("the path of a record", () => {
  test("is its parent, that record's parent, and so on", () => {
    expect(pathOf({ uuid: "a", parentUuid: null }, { uuid: "b", parentUuid: "a" }, { uuid: "x", parentUuid: "a" }, { uuid: "c", parentUuid: "b" })).toEqual(["b", "a"]);
  });
  test("is empty unless every link holds up to a record that names no parent", () => {
    const cut = [{ uuid: "a", parentUuid: "before the file starts" }, { uuid: "b", parentUuid: "a" }, { uuid: "c", parentUuid: "b" }];
    expect(pathOf(...cut)).toEqual([]);
    expect(pathOf({ uuid: "a", parentUuid: null }, ...cut.slice(1))).toEqual(["b", "a"]);
    for (const parentUuid of ["", 0, false]) expect(pathOf({ uuid: "a", parentUuid: parentUuid as string }, ...cut.slice(1))).toEqual([]);
  });
  test("is empty without a parent, an own id or a record that the parent id names", () => {
    expect(pathOf({ uuid: "a" })).toEqual([]);
    expect(pathOf({ uuid: "a" }, { uuid: "b", parentUuid: null })).toEqual([]);
    expect(pathOf({ uuid: "a" }, { parentUuid: "a" })).toEqual([]);
    expect(pathOf({ uuid: "a" }, { uuid: "b", parentUuid: "missing" })).toEqual([]);
    expect(pathOf({}, { uuid: "b" })).toEqual([]);
  });
  test("is empty when two records have an id on it, for the parent and for the record itself", () => {
    expect(pathOf({ uuid: "a" }, { uuid: "a" }, { uuid: "b", parentUuid: "a" })).toEqual([]);
    expect(pathOf({ uuid: "a" }, { uuid: "a" }, { uuid: "a" }, { uuid: "b", parentUuid: "a" })).toEqual([]);
    expect(pathOf({ uuid: "a" }, { uuid: "b" }, { uuid: "b", parentUuid: "a" })).toEqual([]);
  });
  test("goes only to earlier records, so a cycle leaves it empty", () => {
    expect(pathOf({ uuid: "a", parentUuid: "a" })).toEqual([]);
    expect(pathOf({ uuid: "a", parentUuid: "a" }, { uuid: "b", parentUuid: "a" })).toEqual([]);
    expect(pathOf({ uuid: "a", parentUuid: "c" }, { uuid: "b", parentUuid: "a" }, { uuid: "c", parentUuid: "b" })).toEqual([]);
  });
  test("stays in the session and on the same side chain", () => {
    expect(pathOf({ uuid: "a", sessionId: "s" }, { uuid: "b", parentUuid: "a", sessionId: "t" })).toEqual([]);
    expect(pathOf({ uuid: "a", isSidechain: true }, { uuid: "b", parentUuid: "a" })).toEqual([]);
    expect(pathOf({ uuid: "a", isSidechain: false }, { uuid: "b", parentUuid: "a" })).toEqual(["a"]);
  });
});

test("records are a line when each is the direct parent of the next", () => {
  const [a, b, x, c] = [{ uuid: "a" }, { uuid: "b", parentUuid: "a" }, { uuid: "x", parentUuid: "a" }, { uuid: "c", parentUuid: "b" }];
  const { isLine } = recordPaths([a, b, x, c]);
  expect([isLine([a, b, c]), isLine([a, b]), isLine([b, c])]).toEqual([true, true, true]);
  expect([isLine([a, c]), isLine([a, b, x]), isLine([c, b]), isLine([a, a]), isLine([a, undefined]), isLine([undefined, a])]).toEqual(Array(6).fill(false));
});
