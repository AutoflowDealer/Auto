import { useEffect, useState, useSyncExternalStore } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

function watchTab(changed: () => void) {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
}

/**
 * Tells the others that this person read the chat, and only when they could: the tab is in front and the
 * end of the chat is in view. Put the returned ref on an element of its own right after the newest message.
 * Only what was on screen is read: a message that reaches the server meanwhile stays new.
 * A chat that is folded, hidden or scrolled up has no end in view, and one still loading has no `newest`.
 */
export function useReadReceipt(conversationId: Id<"dmConversations">, newest: Id<"dmMessages"> | undefined) {
  const markRead = useMutation(api.directMessages.markRead);
  const [end, setEnd] = useState<HTMLElement | null>(null);
  /** The message that was the newest while the end was in view. */
  const [seen, setSeen] = useState<Id<"dmMessages">>();
  const tabInFront = useSyncExternalStore(watchTab, () => document.visibilityState === "visible", () => false);

  useEffect(() => {
    if (!end || !newest) return;
    // Watched anew for each newest message: where the end was before it came says nothing about it.
    const watch = new IntersectionObserver((looks) => setSeen(looks.at(-1)?.isIntersecting ? newest : undefined));
    watch.observe(end);
    return () => {
      watch.disconnect();
      setSeen(undefined);
    };
  }, [end, newest]);

  const read = tabInFront && seen === newest ? newest : undefined;
  useEffect(() => {
    if (read) markRead({ conversationId, seenMessageId: read }).catch(console.error);
  }, [read, conversationId, markRead]);
  return setEnd;
}
