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
  test("is empty without a parent, an own id or a record that the parent id names", () => {
    expect(pathOf({ uuid: "a" })).toEqual([]);
    expect(pathOf({ uuid: "a" }, { uuid: "b", parentUuid: null })).toEqual([]);
    expect(pathOf({ uuid: "a" }, { parentUuid: "a" })).toEqual([]);
    expect(pathOf({ uuid: "a" }, { uuid: "b", parentUuid: "missing" })).toEqual([]);
    expect(pathOf({}, { uuid: "b" })).toEqual([]);
  });
  test("ends at an id that two records have, for the parent and for the record itself", () => {
    expect(pathOf({ uuid: "a" }, { uuid: "a" }, { uuid: "b", parentUuid: "a" })).toEqual([]);
    expect(pathOf({ uuid: "a" }, { uuid: "a" }, { uuid: "a" }, { uuid: "b", parentUuid: "a" })).toEqual([]);
    expect(pathOf({ uuid: "a" }, { uuid: "b" }, { uuid: "b", parentUuid: "a" })).toEqual([]);
  });
  test("goes only to earlier records, so a cycle ends it", () => {
    expect(pathOf({ uuid: "a", parentUuid: "a" })).toEqual([]);
    expect(pathOf({ uuid: "a", parentUuid: "c" }, { uuid: "b", parentUuid: "a" }, { uuid: "c", parentUuid: "b" })).toEqual(["b", "a"]);
  });
  test("stays in the session and on the same side chain", () => {
    expect(pathOf({ uuid: "a", sessionId: "s" }, { uuid: "b", parentUuid: "a", sessionId: "t" })).toEqual([]);
    expect(pathOf({ uuid: "a", isSidechain: true }, { uuid: "b", parentUuid: "a" })).toEqual([]);
    expect(pathOf({ uuid: "a", isSidechain: false }, { uuid: "b", parentUuid: "a" })).toEqual(["a"]);
  });
});

test("a record is under each record of its path, and under no other", () => {
  const [a, b, x, c] = [{ uuid: "a" }, { uuid: "b", parentUuid: "a" }, { uuid: "x", parentUuid: "a" }, { uuid: "c", parentUuid: "b" }];
  const { isUnder } = recordPaths([a, b, x, c]);
  expect([isUnder(c, b), isUnder(c, a)]).toEqual([true, true]);
  expect([isUnder(c, x), isUnder(c, c), isUnder(a, c), isUnder(a, a)]).toEqual([false, false, false, false]);
});
