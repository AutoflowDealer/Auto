import type { MessageRecord } from "./RecordLink";

/** What is chosen to go with a message, under the name it was found by. */
export type Attached = { record: MessageRecord; name: string };
export type Draft = { body: string; attached: Attached | null };
/** A message on its way, or one the server refused. A sent one is in the chat itself. */
export type Outgoing = Draft & { key: number; failed: boolean };
/** What one chat has that is not sent. */
export type Box = Readonly<{ draft: Draft; outgoing: readonly Outgoing[] }>;
type Boxes = Readonly<Record<string, Box>>;

export const EMPTY_BOX: Box = { draft: { body: "", attached: null }, outgoing: [] };
const NONE: Boxes = {};

/**
 * What was written and not sent, by person and dealership. It is in this tab's memory only, so it outlives
 * the page it was written on and never reaches the browser's storage, where the next person could find it.
 */
const shelves = new Map<string, Boxes>();
const listeners = new Set<() => void>();
let lastKey = 0;

/** Asks before the tab closes. Browsers advise listening only while there is something to lose. */
const askFirst = (event: BeforeUnloadEvent) => event.preventDefault();

function changed() {
  const waiting = [...shelves.values()].some((boxes) =>
    Object.values(boxes).some(
      ({ draft, outgoing }) => outgoing.length > 0 || draft.body.trim() !== "" || draft.attached !== null,
    ),
  );
  if (waiting) window.addEventListener("beforeunload", askFirst);
  else window.removeEventListener("beforeunload", askFirst);
  for (const listener of listeners) listener();
}

export function watchUnsent(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const unsentOf = (shelf: string): Boxes => shelves.get(shelf) ?? NONE;

export function changeBox(shelf: string, chat: string, next: (box: Box) => Box) {
  const boxes = unsentOf(shelf);
  shelves.set(shelf, { ...boxes, [chat]: next(boxes[chat] ?? EMPTY_BOX) });
  changed();
}

export const newKey = () => ++lastKey;

/** On sign-out: whoever signs in next in this tab starts with nothing. */
export function forgetUnsent() {
  if (shelves.size === 0) return;
  shelves.clear();
  changed();
}
