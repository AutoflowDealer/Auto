import { afterEach, describe, expect, test, vi } from "vitest";
import { keptParts, pageEnds } from "./paperPages";

const room = { first: 100, next: 80 };

describe("cutting a long paper into pages", () => {
  test("a paper that fits is one page, also when it is a hair over", () => {
    expect(pageEnds(100, room, [])).toEqual([100]);
    expect(pageEnds(101, room, [])).toEqual([101]);
  });

  test("a longer one goes on, and every bit of it is on a page", () => {
    expect(pageEnds(250, room, [])).toEqual([100, 180, 250]);
  });

  test("a row on the edge goes whole to the next page", () => {
    expect(pageEnds(150, room, [{ top: 90, bottom: 110 }])).toEqual([90, 150]);
  });

  test("moving the cut up does not cut something above it", () => {
    expect(pageEnds(150, room, [{ top: 90, bottom: 110 }, { top: 70, bottom: 92 }])).toEqual([70, 150]);
  });

  test("the signatures move together, whatever is inside them", () => {
    const signatures = { top: 85, bottom: 130 };
    expect(pageEnds(140, room, [signatures, { top: 88, bottom: 95 }, { top: 120, bottom: 128 }])).toEqual([85, 140]);
  });

  test("a part that ends on the edge stays", () => {
    expect(pageEnds(150, room, [{ top: 80, bottom: 100 }])).toEqual([100, 150]);
  });

  test("a part taller than a page is cut at the page's end, and the cutting ends", () => {
    expect(pageEnds(300, room, [{ top: 20, bottom: 290 }])).toEqual([20, 100, 180, 260, 300]);
  });
});

describe("what of a paper is kept whole", () => {
  const original = Range.prototype.getClientRects;
  afterEach(() => {
    Range.prototype.getClientRects = original;
    vi.restoreAllMocks();
  });

  test("lines whose font boxes overlap still leave a place to cut between them", () => {
    // A line every 20, in boxes of 24: whole boxes would chain the entire text into one part.
    const lines = Array.from({ length: 10 }, (_, index) => new DOMRect(0, index * 20, 100, 24));
    Range.prototype.getClientRects = () => lines as unknown as DOMRectList;
    const paper = document.createElement("div");
    paper.textContent = "ten lines";
    const [first, second] = keptParts(paper);
    expect(first.bottom).toBeLessThan(second.top);
    expect(pageEnds(200, { first: 110, next: 110 }, keptParts(paper))).toHaveLength(2);
  });

  test("a heading is kept with the start of what it names", () => {
    const paper = document.createElement("div");
    paper.innerHTML = '<h3 data-paper-keep="next"></h3><table></table>';
    vi.spyOn(paper.children[0], "getBoundingClientRect").mockReturnValue(new DOMRect(0, 90, 100, 10));
    vi.spyOn(paper.children[1], "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 100, 500));
    expect(keptParts(paper)).toEqual([{ top: 90, bottom: 120 }]);
  });
});
