// SCRUM-1178: a client-side navigation changes the address before the new page
// renders, so after Back the previous page is briefly on screen under a route the
// role may not open. This says which content of a guarded address is that
// leftover: the same element, unchanged, that was on screen under an address the
// role may open, and only for CARRY_OVER_MS. It runs in the page; the memory
// stays there, is never published, and a new document starts with none.
import { STRAY_CONTENT, type AddressKind } from "./signedInRules.ts";

/**
 * How long leftover content is excused. Measured on a static export with a
 * server answering 1.2 s late: the denial was on screen 2.5 s after Back. Half
 * of the 10 s the denial itself is given.
 */
export const CARRY_OVER_MS = 5000;

export interface CarryPage {
  document: Document;
  location: { pathname: string };
  performance: { now(): number };
  MutationObserver: typeof MutationObserver;
  __autoflowCarry?: Memory;
}

interface Memory {
  /** What each element held when last on screen under a permitted address. */
  seen: WeakMap<Element, string>;
  /** Appeared or changed under a guarded address: never excused again. */
  tainted: WeakSet<Element>;
  /** When the address was first found guarded, until a permitted one. */
  guardedSince: number | null;
}

/** Markup plus what a control holds, which markup does not show. */
function signature(element: Element): string {
  const controls = [element, ...element.querySelectorAll("input, textarea, select")];
  const held = controls.map((control) => {
    const { value, checked } = control as HTMLInputElement;
    return [value, checked];
  });
  return `${element.outerHTML}${JSON.stringify(held)}`;
}

function note(
  page: CarryPage,
  memory: Memory,
  addressOf: (pathname: string) => AddressKind,
): number {
  const address = addressOf(page.location.pathname);
  if (address === "other") return 0;
  const elements = [...page.document.querySelectorAll(STRAY_CONTENT)];
  if (address === "permitted") {
    memory.guardedSince = null;
    for (const element of elements) {
      if (!memory.tainted.has(element)) memory.seen.set(element, signature(element));
    }
    return 0;
  }
  const now = page.performance.now();
  memory.guardedSince ??= now;
  const unchanged = elements.filter((element) => {
    if (memory.seen.get(element) === signature(element)) return true;
    memory.seen.delete(element);
    memory.tainted.add(element);
    return false;
  });
  return now - memory.guardedSince < CARRY_OVER_MS ? unchanged.length : 0;
}

/**
 * How many content elements of the page are leftovers of a permitted page. The
 * first call also starts watching the document, so that what renders between two
 * captured states is known under the address it rendered at. The watch only reads.
 */
export function readCarriedContent(
  page: CarryPage,
  addressOf: (pathname: string) => AddressKind,
): number {
  let memory = page.__autoflowCarry;
  if (memory === undefined) {
    const created: Memory = { seen: new WeakMap(), tainted: new WeakSet(), guardedSince: null };
    memory = page.__autoflowCarry = created;
    new page.MutationObserver(() => note(page, created, addressOf)).observe(page.document, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  }
  return note(page, memory, addressOf);
}
