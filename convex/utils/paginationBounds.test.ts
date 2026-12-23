import { describe, expect, test } from "vitest";

import { boundedPageOptions } from "./paginationBounds";

describe("boundedPageOptions", () => {
  test("caps the rows a distant endCursor can reach", () => {
    expect(boundedPageOptions({ numItems: 1, cursor: "a", endCursor: "z" }, 100)).toEqual({
      numItems: 1,
      cursor: "a",
      endCursor: "z",
      maximumRowsRead: 100,
    });
  });

  test("lets the caller lower either bound and never raise it", () => {
    expect(boundedPageOptions({ numItems: 5000, cursor: null, maximumRowsRead: 9000 }, 100))
      .toMatchObject({ numItems: 100, maximumRowsRead: 100 });
    expect(boundedPageOptions({ numItems: 20, cursor: null, maximumRowsRead: 30 }, 100))
      .toMatchObject({ numItems: 20, maximumRowsRead: 30 });
  });

  test("turns a non-finite request into a bounded one", () => {
    expect(boundedPageOptions({ numItems: Number.NaN, cursor: null, maximumRowsRead: Number.POSITIVE_INFINITY }, 100))
      .toMatchObject({ numItems: 100, maximumRowsRead: 100 });
  });
});
