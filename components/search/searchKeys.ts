import { useSyncExternalStore } from "react";

/** The attribute that tells a screen reader which keys open the search. */
export const SEARCH_KEYS = "Control+K Meta+K";

type Keys = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

/**
 * Ctrl+K or Cmd+K. An Arabic keyboard writes another letter on that key, so there the key
 * itself counts; a Latin keyboard that has K elsewhere keeps its own.
 */
export function opensSearch({ key, code, ctrlKey, metaKey, altKey, shiftKey }: Keys): boolean {
  if (ctrlKey === metaKey || altKey || shiftKey) return false;
  return key.toLowerCase() === "k" || (code === "KeyK" && !/^[a-z]$/i.test(key));
}

const neverChanges = () => () => undefined;

/** The keys as this computer writes them; nothing until it is known which computer it is. */
export function useKeyHint(): string | null {
  return useSyncExternalStore(
    neverChanges,
    () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"),
    () => null,
  );
}
