import { useSyncExternalStore } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { playSound } from "@/lib/messageSounds";
import { changeBox, EMPTY_BOX, newKey, unsentOf, watchUnsent, type Box, type Draft, type Outgoing } from "./unsentMessages";

/**
 * The text of one chat's draft, for the small windows. Kept with the page's drafts and not in the window,
 * so a message refused after its window was closed is there when the chat is opened again.
 */
export function useDraftText(
  orgId: Id<"organizations">,
  me: Id<"users">,
  chat: Id<"dmConversations">,
): readonly [string, (next: string | ((now: string) => string)) => void] {
  const shelf = `${orgId}:${me}`;
  const text = () => (unsentOf(shelf)[chat] ?? EMPTY_BOX).draft.body;
  const body = useSyncExternalStore(watchUnsent, text, text);
  const setBody = (next: string | ((now: string) => string)) =>
    changeBox(shelf, chat, (box) => ({
      ...box,
      draft: { ...box.draft, body: typeof next === "string" ? next : next(box.draft.body) },
    }));
  return [body, setBody];
}

export type ChatOutbox = Box & Readonly<{
  write: (draft: Partial<Draft>) => void;
  /** Sends the draft and empties it. */
  send: () => void;
  again: (key: number) => void;
  discard: (key: number) => void;
}>;

/**
 * What this person wrote in each chat of this dealership and what is still leaving it. Looking at another
 * chat or another page loses neither a draft nor a message that was not sent.
 *
 * Without a connection Convex keeps a message and sends it later, exactly once; a refusal means that
 * nothing was stored, so sending it again cannot make it appear twice.
 */
export function useOutbox(orgId: Id<"organizations">, me: Id<"users">) {
  const sendMessage = useMutation(api.directMessages.sendMessage);
  const shelf = `${orgId}:${me}`;
  const boxes = useSyncExternalStore(watchUnsent, () => unsentOf(shelf), () => unsentOf(shelf));

  const change = (id: string, next: (box: Box) => Box) => changeBox(shelf, id, next);
  const mark = (id: string, key: number, failed: boolean) =>
    change(id, (box) => ({ ...box, outgoing: box.outgoing.map((one) => (one.key === key ? { ...one, failed } : one)) }));
  const drop = (id: string, key: number) =>
    change(id, (box) => ({ ...box, outgoing: box.outgoing.filter((one) => one.key !== key) }));

  async function deliver(conversationId: Id<"dmConversations">, { key, body, attached }: Outgoing) {
    try {
      await sendMessage({ conversationId, body, ...(attached ? { record: attached.record } : {}) });
    } catch (error) {
      console.error(error);
      mark(conversationId, key, true);
      return;
    }
    // By now the chat itself holds it: a mutation resolves after the queries that show it.
    drop(conversationId, key);
    playSound("sent");
  }

  return function of(id: Id<"dmConversations">): ChatOutbox {
    const box = boxes[id] ?? EMPTY_BOX;
    return {
      ...box,
      write: (draft) => change(id, (now) => ({ ...now, draft: { ...now.draft, ...draft } })),
      send: () => {
        const message: Outgoing = { ...box.draft, body: box.draft.body.trim(), key: newKey(), failed: false };
        if (!message.body) return;
        change(id, (now) => ({ draft: EMPTY_BOX.draft, outgoing: [...now.outgoing, message] }));
        void deliver(id, message);
      },
      again: (key) => {
        const message = box.outgoing.find((one) => one.key === key);
        if (!message) return;
        mark(id, key, false);
        void deliver(id, message);
      },
      discard: (key) => drop(id, key),
    };
  };
}
