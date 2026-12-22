import { useCallback, useSyncExternalStore } from "react";

/** Where the side bar shows: the `shell-bar` variant in globals.css says the same. */
export const SIDE_BAR_SHOWS = "(width >= 48rem) and (height >= 25rem)";

/** Whether the window matches `query` now; undefined where it cannot be asked (the server). */
export function useMediaQuery(query: string): boolean | undefined {
  const subscribe = useCallback(
    (changed: () => void) => {
      const media = window.matchMedia?.(query);
      media?.addEventListener("change", changed);
      return () => media?.removeEventListener("change", changed);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(query).matches,
    () => undefined,
  );
}
