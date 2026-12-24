/** Something that must not be cut in two, measured from the top of the paper. */
export type KeptPart = { top: number; bottom: number };

/**
 * Where a paper is cut when it is longer than one page: the bottom of each page, in order. A cut
 * that would go through a kept part moves up to the top of it. A part taller than a whole page has
 * to be cut somewhere, so it is cut at the page's end.
 */
export function pageEnds(
  total: number,
  /** How much fits on the first page, and on each one after it. */
  room: { first: number; next: number },
  kept: readonly KeptPart[],
): number[] {
  const ends: number[] = [];
  let start = 0;
  while (total - start > (ends.length ? room.next : room.first) + 1) {
    let cut = start + (ends.length ? room.next : room.first);
    for (;;) {
      const through = kept.filter(({ top, bottom }) => top > start && top < cut && bottom > cut + 1);
      if (!through.length) break;
      cut = Math.min(...through.map(({ top }) => top));
    }
    ends.push(cut);
    start = cut;
  }
  return [...ends, total];
}

/**
 * The parts of a paper that are not to be cut: every line of text, every picture, and every block
 * marked `data-paper-keep`. A heading is marked `data-paper-keep="next"`: it is not left behind at
 * the bottom of a page without the start of what it names.
 */
export function keptParts(paper: HTMLElement): KeptPart[] {
  const from = paper.getBoundingClientRect().top;
  const part = ({ top, bottom }: { top: number; bottom: number }): KeptPart => ({ top: top - from, bottom: bottom - from });
  const parts: KeptPart[] = [];

  for (const block of paper.querySelectorAll<HTMLElement>("[data-paper-keep], img")) {
    const own = block.getBoundingClientRect();
    const next = block.dataset.paperKeep === "next" ? block.nextElementSibling?.getBoundingClientRect() : undefined;
    parts.push(part({ top: own.top, bottom: next ? Math.min(next.bottom, own.bottom + own.height * 2) : own.bottom }));
  }
  const texts = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(texts.currentNode);
    // Not every place that runs this lays text out (the test browser does not).
    // A text's box is the font's, and Cairo's is taller than our lines: whole boxes would overlap
    // from line to line and leave no place to cut. What is kept is where the letters are.
    for (const { top, bottom, height } of range.getClientRects?.() ?? []) {
      if (height > 0) parts.push(part({ top: top + height * 0.2, bottom: bottom - height * 0.1 }));
    }
  }
  return parts;
}
