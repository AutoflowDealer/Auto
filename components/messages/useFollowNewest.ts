import { useLayoutEffect, useRef } from "react";

/** A reader further up than this is reading older messages, and stays there. */
const NEAR_END_PX = 120;

/** How far the end of the chat is below the bottom of the window. The page itself scrolls (<main>). */
function endBelow(chat: HTMLElement, page: HTMLElement): number {
  const padding = Number.parseFloat(getComputedStyle(page).paddingBottom) || 0;
  return chat.getBoundingClientRect().bottom + padding - page.getBoundingClientRect().bottom;
}

/**
 * Opens a chat at its newest message and stays there as it grows, unless the reader went up. Sending
 * brings it back, and older messages that arrive above leave what is being read where it is.
 *
 * It follows the end of the chat, not of the page: the list beside it may be longer. Put
 * `overflow-anchor: none` on the chat, so that the browser does not correct the same change again.
 */
export function useFollowNewest({ shown, oldest, sending = 0 }: Readonly<{
  shown: boolean;
  /** The oldest message here: another one means that older messages were added above. */
  oldest: string | undefined;
  /** The number of the last message sent from here. Each is higher than the one before. */
  sending: number | undefined;
}>) {
  const chat = useRef<HTMLElement>(null);
  const below = useRef(0);
  const sent = useRef(0);

  useLayoutEffect(() => {
    const thread = chat.current;
    const page = thread?.closest("main");
    if (!shown || !thread || !page) return;
    const seen = () => {
      below.current = endBelow(thread, page);
    };
    const resized = () => {
      const now = endBelow(thread, page);
      if (below.current < NEAR_END_PX && now > 0) page.scrollTop += now;
      seen();
    };
    page.scrollTop += endBelow(thread, page);
    seen();
    const sizes = new ResizeObserver(resized);
    sizes.observe(thread);
    // The window gets lower when a banner or the keyboard opens.
    sizes.observe(page);
    page.addEventListener("scroll", seen, { passive: true });
    return () => {
      sizes.disconnect();
      page.removeEventListener("scroll", seen);
    };
  }, [shown]);

  useLayoutEffect(() => {
    const page = chat.current?.closest("main");
    if (!shown || !chat.current || !page) return;
    page.scrollTop += endBelow(chat.current, page) - below.current;
    below.current = endBelow(chat.current, page);
  }, [shown, oldest]);

  useLayoutEffect(() => {
    const page = chat.current?.closest("main");
    if (!chat.current || !page || sending <= sent.current) return;
    sent.current = sending;
    page.scrollTop += endBelow(chat.current, page);
    below.current = endBelow(chat.current, page);
  }, [sending]);
  return chat;
}
