import { useLayoutEffect, useRef } from "react";

/** A reader further up than this is reading older messages, and stays there. */
const NEAR_END_PX = 140;

/**
 * Opens a conversation at its newest message, and follows it as messages come in unless the reader
 * went up. The page itself scrolls (<main>); the conversation has no scroller of its own. It goes by
 * the end of the conversation, not of the page: the list beside it may be longer.
 */
export function useNewestInView(shown: boolean) {
  const thread = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = thread.current;
    const page = element?.closest("main");
    if (!shown || !element || !page) return;
    const below = () => {
      const padding = Number.parseFloat(getComputedStyle(page).paddingBottom) || 0;
      return element.getBoundingClientRect().bottom + padding - page.getBoundingClientRect().bottom;
    };
    let last = below();
    page.scrollTop += last;
    last = below();
    const seen = () => {
      last = below();
    };
    const sizes = new ResizeObserver(() => {
      const now = below();
      if (last < NEAR_END_PX && now > 0) page.scrollTop += now;
      seen();
    });
    sizes.observe(element);
    sizes.observe(page);
    page.addEventListener("scroll", seen, { passive: true });
    return () => {
      sizes.disconnect();
      page.removeEventListener("scroll", seen);
    };
  }, [shown]);
  return thread;
}
