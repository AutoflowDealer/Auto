import { useCallback, useEffect, useRef, useState } from "react";
import { useAction, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { toast } from "@/components/ui/sonner";
import { getCodedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { conversationId, type Conversation } from "./conversation";
import { closesBox, sendFailureKind, type SendFailureKind } from "./sendFailure";

type DraftId = Id<"aiDrafts">;

/** What is being written to one person: a private message, or the answer to one comment. */
export type ReplyDraft = Readonly<{
  text: string;
  /** The suggestion the text came from, and how it read when it was put in. */
  origin?: { draftId: DraftId; inserted: string };
  /** The suggestion that was asked for. It is dealt with once: put in, or held because of typed text. */
  asked?: { draftId: DraftId; outcome?: "in" | "held" };
  asking?: boolean;
  askFailed?: boolean;
  sending?: boolean;
  failure?: SendFailure;
}>;

export type SendFailure = Readonly<{
  kind: SendFailureKind;
  /** The server's own reason in the reader's language, where it gave one that can be translated. */
  coded: string | null;
  /** When the customer had last written. A newer message opens the box again. */
  answering: number;
}>;

export type ReplyTarget = Readonly<{
  conversation: Conversation;
  /** The comment it answers. A private reply has none. */
  eventId: string | null;
  name: string;
  /** When the customer last wrote. */
  answering: number;
}>;

const EMPTY: ReplyDraft = { text: "" };

export function replyKey(conversation: Conversation, eventId: string | null): string {
  return `${conversationId(conversation)}#${eventId ?? ""}`;
}

/** A suggestion may go in only while nothing typed would be lost. */
export function hasRoom({ text, origin }: ReplyDraft): boolean {
  return text.trim() === "" || text === origin?.inserted;
}

/** What the list says about replies being written in a conversation. */
export type ReplyMark = "NotSent" | "Sending" | "Unsent";

/**
 * Every reply being written on this page. It lives above the list and the conversations, so that
 * text, a send on its way and a refusal stay with their conversation when the reader moves on.
 *
 * Text leaves only through `send`. A suggestion is put in the box and never sent.
 */
export function useReplies(orgId: Id<"organizations">, openId: string | null) {
  const { t } = useLanguage();
  const [drafts, setDrafts] = useState<Readonly<Record<string, ReplyDraft>>>({});
  const sendInstagram = useAction(api.instagramEngagement.sendInstagramDirectMessage);
  const sendFacebook = useAction(api.facebookEngagement.sendFacebookDirectMessage);
  const answerInstagram = useAction(api.instagramEngagement.replyToInstagramComment);
  const answerFacebook = useAction(api.facebookEngagement.replyToFacebookComment);
  const requestDraft = useMutation(api.aiDrafts.requestDraft);
  // State shows a send; only a ref is already set when a second Enter comes before React renders.
  const onTheirWay = useRef(new Set<string>());
  /** Goes up with every reply sent, so that a late suggestion cannot fill the box it emptied. */
  const sent = useRef(new Map<string, number>());
  const open = useRef(openId);
  useEffect(() => {
    open.current = openId;
  }, [openId]);

  const change = useCallback((key: string, next: (now: ReplyDraft) => ReplyDraft) => {
    setDrafts((all) => ({ ...all, [key]: next(all[key] ?? EMPTY) }));
  }, []);

  function post({ conversation: { customerId, platform }, eventId }: ReplyTarget, { text, origin }: ReplyDraft) {
    if (eventId !== null) {
      return platform === "facebook"
        ? answerFacebook({ orgId, facebookEventId: eventId as Id<"facebookEvents">, message: text.trim() })
        : answerInstagram({ orgId, instagramEventId: eventId as Id<"instagramEvents">, message: text.trim() });
    }
    return platform === "facebook"
      ? sendFacebook({ orgId, customerId, message: text, aiDraftId: origin?.draftId })
      : sendInstagram({ orgId, customerId, message: text, aiDraftId: origin?.draftId });
  }

  async function send(target: ReplyTarget): Promise<boolean> {
    const key = replyKey(target.conversation, target.eventId);
    const draft = drafts[key] ?? EMPTY;
    if (!draft.text.trim() || onTheirWay.current.has(key)) return false;
    onTheirWay.current.add(key);
    change(key, (now) => ({ ...now, sending: true, failure: undefined }));
    try {
      await post(target, draft);
      sent.current.set(key, (sent.current.get(key) ?? 0) + 1);
      // Only what was sent leaves the box: what was typed meanwhile is the next reply.
      change(key, (now) => ({ text: now.text === draft.text ? "" : now.text, asking: now.asking }));
      toast.success(t(target.eventId === null ? "SocSent" : "SocPosted"));
      return true;
    } catch (error) {
      console.error("Social reply failed", error);
      const failure = { kind: sendFailureKind(error), coded: getCodedErrorMessage(error, t), answering: target.answering };
      change(key, (now) => ({ ...now, sending: false, failure }));
      if (open.current !== conversationId(target.conversation))
        toast.error(interpolate(t("SocNotSentTo"), { name: target.name }));
      return false;
    } finally {
      onTheirWay.current.delete(key);
    }
  }

  async function suggest({ conversation: { customerId, platform }, ...target }: ReplyTarget) {
    const key = replyKey({ customerId, platform, kind: "dm", postId: null }, target.eventId);
    const sentBefore = sent.current.get(key);
    change(key, (now) => ({ ...now, asking: true, askFailed: false }));
    try {
      const { draftId } = await requestDraft({ orgId, customerId, platform });
      change(key, (now) => ({
        ...now,
        asking: false,
        asked: sent.current.get(key) === sentBefore ? { draftId } : now.asked,
      }));
    } catch (error) {
      console.error("Reply suggestion failed", error);
      change(key, (now) => ({ ...now, asking: false, askFailed: true }));
    }
  }

  /** A suggestion is here. It goes in where there is room; otherwise it waits for `putHeldIn`. */
  const arrived = useCallback(
    (key: string, draftId: DraftId, text: string) =>
      change(key, (now) => {
        if (now.asked?.draftId !== draftId || now.asked.outcome) return now;
        return hasRoom(now)
          ? { ...now, text, origin: { draftId, inserted: text }, asked: { draftId, outcome: "in" } }
          : { ...now, asked: { draftId, outcome: "held" } };
      }),
    [change],
  );

  const putHeldIn = (key: string, draftId: DraftId, text: string) =>
    change(key, (now) =>
      hasRoom(now) ? { ...now, text, origin: { draftId, inserted: text }, asked: { draftId, outcome: "in" } } : now,
    );

  return {
    of: (key: string): ReplyDraft => drafts[key] ?? EMPTY,
    // An emptied box holds nothing of the suggestion any more, so its id stops going with a send.
    type: (key: string, text: string) =>
      change(key, (now) => ({ ...now, text, origin: text.trim() ? now.origin : undefined })),
    /** The reader wants to try again after a refusal that closed the box. */
    reopen: (key: string) => change(key, (now) => ({ ...now, failure: undefined })),
    send,
    suggest,
    arrived,
    putHeldIn,
    markOf(conversation: Conversation): ReplyMark | null {
      const start = replyKey(conversation, null);
      const here = Object.entries(drafts).flatMap(([key, draft]) => (key.startsWith(start) ? [draft] : []));
      if (here.some(({ sending }) => sending)) return "Sending";
      if (here.some(({ failure, text }) => failure && text.trim())) return "NotSent";
      return here.some(({ text }) => text.trim()) ? "Unsent" : null;
    },
  };
}
export type Replies = ReturnType<typeof useReplies>;

/** Whether a refusal still keeps the box closed, given when the customer last wrote. */
export function staysClosed(failure: SendFailure | undefined, answering: number) {
  if (!failure || !closesBox(failure.kind)) return null;
  return failure.kind === "window" && answering > failure.answering ? null : failure.kind;
}
