import { describe, expect, test } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { askAgain, FIRST, nextAsks, PAGE, readOlder, type Answer, type Ask } from "./olderPages";

const rows = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => ({
    quoteId: `q${from + index}` as Id<"quotes">, customerName: null, vehicle: null, price: 1, financed: false, mine: true,
    createdAt: 0, outcome: "CLOSED" as const,
  }));
const page = (from: number, count: number, cursor: string | null, facts: object = {}) =>
  ({ currency: "JOD", page: rows(from, count), isDone: false, continueCursor: cursor, complete: true, ...facts }) as Answer;

describe("which pages are asked for", () => {
  const two: Ask[] = [{ cursor: null, size: PAGE }, { cursor: "a", size: PAGE }];

  test("nothing changes while the only page is on its way", () => {
    expect(nextAsks(FIRST, [undefined], 20)).toBe(FIRST);
  });

  test("a page cut short is asked for again from its own cursor, smaller, and never as if it were the end", () => {
    const cut = page(0, 3, null, { complete: false });
    expect(nextAsks(FIRST, [cut], 20)).toEqual([{ cursor: null, size: 6 }]);
    expect(nextAsks(two, [page(0, 5, "a"), page(5, 1, "a", { complete: false })], 20)).toEqual([two[0], { cursor: "a", size: 6 }]);
  });

  test("one row that cannot be read stops the asking, and says so", () => {
    const one: Ask[] = [{ cursor: null, size: 1 }];
    const cut = [page(0, 0, null, { complete: false })];
    expect(nextAsks(one, cut, 20)).toBe(one);
    expect(readOlder(one, cut).state).toBe("failed");
    expect(nextAsks(askAgain(one), [undefined], 20)).toEqual([{ cursor: null, size: 2 }]);
  });

  test("an empty page is not the end: the next one is asked for", () => {
    expect(nextAsks(FIRST, [page(0, 0, "a")], 20)).toEqual(two);
  });

  test("enough rows, or the last page, asks for no more", () => {
    expect(nextAsks(FIRST, [page(0, 25, "a")], 20)).toBe(FIRST);
    expect(nextAsks(FIRST, [page(0, 3, null, { isDone: true })], 20)).toBe(FIRST);
    expect(nextAsks(two, [page(0, 3, null, { isDone: true }), undefined], 20)).toEqual(FIRST);
  });

  test("when the page before ends elsewhere, what followed it is asked for from there", () => {
    expect(nextAsks(two, [page(0, 5, "b"), page(5, 5, null, { isDone: true })], 20)).toEqual([
      two[0],
      { cursor: "b", size: PAGE },
    ]);
  });

  test("asks that settle stay settled, whatever the sizes", () => {
    // 60 quotes; the server refuses a page over 10 until it is asked for less.
    const server = ({ cursor, size }: Ask): Answer => {
      const from = Number(cursor ?? 0);
      if (size > 10) return page(from, 2, cursor, { complete: false });
      const to = Math.min(60, from + size);
      return page(from, to - from, to === 60 ? null : `${to}`, { isDone: to === 60 });
    };
    let asks: readonly Ask[] = FIRST;
    let turns = 0;
    for (; turns < 100; turns++) {
      const next = nextAsks(asks, asks.map(server), 1000);
      if (next === asks) break;
      asks = next;
    }
    expect(turns).toBeLessThan(100);
    const read = readOlder(asks, asks.map(server));
    expect(read.state).toBe("done");
    expect(read.rows.map((row) => row.quoteId)).toEqual(rows(0, 60).map((row) => row.quoteId));
  });
});

describe("what the answers say", () => {
  const two: Ask[] = [{ cursor: null, size: PAGE }, { cursor: "a", size: PAGE }];

  test("a failure keeps the rows before it and is never the end", () => {
    const read = readOlder(two, [page(0, 2, "a"), new Error("x")]);
    expect(read).toMatchObject({ state: "failed", currency: "JOD" });
    expect(read.rows).toHaveLength(2);
  });

  test("a quote two pages repeat is shown once", () => {
    expect(readOlder(two, [page(0, 3, "a"), page(2, 3, null, { isDone: true })]).rows).toHaveLength(5);
  });
});
