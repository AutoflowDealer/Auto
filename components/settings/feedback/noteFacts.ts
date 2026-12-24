import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { isNavPathActive, mainNavigation, navLabelKey, settingsEntry, settingsNavigation } from "@/lib/navigation";

/** One note as its sender sees it. */
export type Note = FunctionReturnType<typeof api.feedback.myList>[number];
export type Kind = "ALL" | Note["type"];
export type State = "ALL" | Note["status"];

export const matches = (note: Note, kind: Kind, state: State) =>
  (kind === "ALL" || note.type === kind) && (state === "ALL" || note.status === state);

/**
 * The key of the name the menu gives the page a note was sent from: the nearest page above a record,
 * so a note from one car says "Cars". Null for a page the menu does not have. The stored path starts
 * with the dealership's id.
 */
export function pageNameKey(path: string): string | null {
  const inside = `/${path.split("/").slice(2).join("/")}`;
  const found = [...mainNavigation, ...settingsNavigation, settingsEntry]
    .filter((item) => isNavPathActive(inside, item.href))
    .sort((one, other) => other.href.length - one.href.length)[0];
  return found ? navLabelKey(found) : null;
}
