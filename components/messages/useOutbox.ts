import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { playSound } from "@/lib/messageSounds";
import type { MessageRecord } from "./RecordLink";

/** What is chosen to go with a message, under the name it was found by. */
export type Attached = { record: MessageRecord; name: string };
type Draft = { body: string; attached: Attached | null };
/** A message on its way, or one the server refused. A sent one is in the chat itself. */
export type Outgoing = Draft & { key: number; failed: boolean };
type Box = { draft: Draft; outgoing: Outgoing[] };

const EMPTY: Box = { draft: { body: "", attached: null }, outgoing: [] };

export type ChatOutbox = Box & Readonly<{
  write: (draft: Partial<Draft>) => void;
  /** Sends the draft and empties it. */
  send: () => void;
  again: (key: number) => void;
  discard: (key: number) => void;
}>;

/**
 * What is written in each chat and what is still leaving it. It lives above the open chat, so
 * looking at another chat loses neither a draft nor a message that was not sent.
 *
 * Without a connection Convex keeps a message and sends it later, exactly once; a refusal means that
 * nothing was stored, so sending it again cannot make it appear twice.
 */
export function useOutbox() {
  const sendMessage = useMutation(api.directMessages.sendMessage);
  const [boxes, setBoxes] = useState<Record<string, Box>>({});
  const [nextKey, setNextKey] = useState(1);

  const change = (id: string, next: (box: Box) => Box) =>
    setBoxes((all) => ({ ...all, [id]: next(all[id] ?? EMPTY) }));

  async function deliver(conversationId: Id<"dmConversations">, { key, body, attached }: Outgoing) {
    try {
      await sendMessage({ conversationId, body, ...(attached ? { record: attached.record } : {}) });
    } catch (error) {
      console.error(error);
      change(conversationId, (box) => ({
        ...box,
        outgoing: box.outgoing.map((one) => (one.key === key ? { ...one, failed: true } : one)),
      }));
      return;
    }
    // By now the chat itself holds it: a mutation resolves after the queries that show it.
    change(conversationId, (box) => ({ ...box, outgoing: box.outgoing.filter((one) => one.key !== key) }));
    playSound("sent");
  }

  return function of(id: Id<"dmConversations">): ChatOutbox {
    const box = boxes[id] ?? EMPTY;
    return {
      ...box,
      write: (draft) => change(id, (now) => ({ ...now, draft: { ...now.draft, ...draft } })),
      send: () => {
        const message: Outgoing = { ...box.draft, body: box.draft.body.trim(), key: nextKey, failed: false };
        if (!message.body) return;
        setNextKey(nextKey + 1);
        change(id, (now) => ({ draft: EMPTY.draft, outgoing: [...now.outgoing, message] }));
        void deliver(id, message);
      },
      again: (key) => {
        const message = box.outgoing.find((one) => one.key === key);
        if (!message) return;
        change(id, (now) => ({
          ...now,
          outgoing: now.outgoing.map((one) => (one.key === key ? { ...one, failed: false } : one)),
        }));
        void deliver(id, message);
      },
      discard: (key) => change(id, (now) => ({ ...now, outgoing: now.outgoing.filter((one) => one.key !== key) })),
    };
  };
}
