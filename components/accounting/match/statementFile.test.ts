/** What is read out of a bank's file, and what is only counted (SCRUM-1207). */
import { describe, expect, test } from "vitest";
import { alreadyHere, columnCount, columnsFor, readLines, USUAL_COLUMNS } from "./statementFile";
import type { StatementLine } from "./useMatchReads";

const HEAD = ["Date", "Text", "Amount"];
const day = Date.UTC(2026, 11, 5);

describe("reading a bank's file", () => {
  test("a day, a text and an amount become the server's own units, sign included", () => {
    const rows = [HEAD, [new Date(day), "Card fee", -2.5], ["2026-12-05", "Deposit", "1,250.750"], [new Date(day), null, " 1 000 "]];
    expect(readLines(rows, USUAL_COLUMNS, 1000)).toEqual({
      lines: [
        { statementDate: day, description: "Card fee", amountMinor: -2_500 },
        { statementDate: day, description: "Deposit", amountMinor: 1_250_750 },
        { statementDate: day, description: "", amountMinor: 1_000_000 },
      ],
      unread: 0,
      blank: 0,
    });
  });

  test.each([
    [1.001, 1000, 1_001],
    ["-64.1", 1000, -64_100],
    [4.35, 100, 435],
  ])("%s, whose product is a hair away from a whole number, becomes a whole one", (cell, factor, amountMinor) => {
    expect(Number.isInteger(Number(cell) * factor)).toBe(false);
    expect(readLines([HEAD, [new Date(day), "In", cell]], USUAL_COLUMNS, factor).lines).toEqual([{ statementDate: day, description: "In", amountMinor }]);
  });

  test("a line without a day or an amount is left out and counted", () => {
    const rows = [HEAD, ["Total", "", 5], [new Date(day), "A word", "x"], [new Date(day), "A short row"], [new Date(day), "Nothing moved", 0]];
    expect(readLines(rows, USUAL_COLUMNS, 1000)).toEqual({
      lines: [{ statementDate: day, description: "Nothing moved", amountMinor: 0 }],
      unread: 3,
      blank: 0,
    });
  });

  test.each([
    ["1e308", 1000],
    [9_007_199_254_741, 1000],
    [Number.MAX_SAFE_INTEGER + 1, 1],
    [-Number.MAX_SAFE_INTEGER - 1, 1],
  ])("%s, whose rounded whole units are not a safe integer, is left out and counted", (cell, factor) => {
    expect(readLines([HEAD, [new Date(day), "In", cell]], USUAL_COLUMNS, factor)).toEqual({ lines: [], unread: 1, blank: 0 });
  });

  test("the largest safe integer is a line", () => {
    const { lines } = readLines([HEAD, [new Date(day), "In", Number.MAX_SAFE_INTEGER]], USUAL_COLUMNS, 1);
    expect(lines.map(({ amountMinor }) => amountMinor)).toEqual([Number.MAX_SAFE_INTEGER]);
  });

  test("an empty amount is sent as zero, as it always was, and counted", () => {
    const rows = [HEAD, [new Date(day), "Went out", null], [new Date(day), "Went out", " "]];
    const line = { statementDate: day, description: "Went out", amountMinor: 0 };
    expect(readLines(rows, USUAL_COLUMNS, 1000)).toEqual({ lines: [line, line], unread: 0, blank: 2 });
  });

  test("without headings the first row is a line, and the columns are those that were chosen", () => {
    const rows = [[12.34, "Rent", new Date(day)]];
    expect(readLines(rows, { headings: false, date: 2, text: 1, amount: 0 }, 100)).toEqual({
      lines: [{ statementDate: day, description: "Rent", amountMinor: 1_234 }],
      unread: 0,
      blank: 0,
    });
    expect(columnCount([["Statement"], ...rows])).toBe(3);
  });
});

test("a column that a file does not have is not chosen, whether it was chosen before or is the usual one", () => {
  const before = { headings: false, date: 0, text: 1, amount: 4 };
  expect(columnsFor([HEAD, ["2026-12-05", "Deposit", 1, 2, 3]], before)).toEqual(before);
  expect(columnsFor([HEAD], before)).toEqual({ ...before, amount: null });
  expect(columnsFor([["Date"]], USUAL_COLUMNS)).toEqual({ headings: true, date: 0, text: null, amount: null });
});

test("a line of the file is here already only as many times as it is here", () => {
  const line = { statementDate: day, description: "Card fee", amountMinor: -2_500 };
  const here = [{ ...line, status: "MATCHED" }] as StatementLine[];
  expect(alreadyHere([line, line, { ...line, amountMinor: 2_500 }], here)).toBe(1);
  expect(alreadyHere([line], [])).toBe(0);
});
