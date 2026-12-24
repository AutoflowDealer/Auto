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
  const [inView, setInView] = useState(false);
  const tabInFront = useSyncExternalStore(watchTab, () => document.visibilityState === "visible", () => false);

  useEffect(() => {
    if (!end) return;
    const watch = new IntersectionObserver((seen) => setInView(seen.at(-1)?.isIntersecting ?? false));
    watch.observe(end);
    return () => {
      watch.disconnect();
      setInView(false);
    };
  }, [end]);

  const read = tabInFront && inView ? newest : undefined;
  useEffect(() => {
    if (read) markRead({ conversationId, seenMessageId: read }).catch(console.error);
  }, [read, conversationId, markRead]);
  return setEnd;
}
