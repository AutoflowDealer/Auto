import { useCallback, useEffect, useRef, useState } from "react";
import { useAction, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { toast } from "@/components/ui/sonner";
import { getCodedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { usePlatformName } from "./AccountsCheck";
import { conversationId, type Conversation } from "./conversation";
import { sendFailureKind, type SendFailureKind } from "./sendFailure";
import { useAccountTrouble, type AccountTrouble } from "./useAccountTrouble";

type DraftId = Id<"aiDrafts">;

/** What is being written to one person: a private message, or the answer to one comment. */
export type ReplyDraft = Readonly<{
  text: string;
  /** The conversation it was typed in, for the mark in the list. */
  at?: string;
  /** The suggestion the text came from, and how it read when it was put in. */
  origin?: { draftId: DraftId; inserted: string };
  /** The suggestion that was asked for. It is dealt with once: put in, or held because of typed text. */
  asked?: { draftId: DraftId; outcome?: "in" | "held" };
  asking?: boolean;
  askFailed?: boolean;
  sending?: boolean;
  failure?: SendFailure;
  /** The reader opened the box although the account is known to be in trouble. */
  tryingAnyway?: boolean;
}>;

export type SendFailure = Readonly<{
  kind: SendFailureKind;
  /** The server's own reason in the reader's language, where it gave one that can be translated. */
  coded: string | null;
  /** When the customer had last written. A newer message opens the box again. */
  answering: number;
  /** What was sent. */
  text: string;
  /** The reader looked and says it did not arrive. */
  checked?: boolean;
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

/** A comment's text goes by the comment alone: the post it is under can be filled in later. */
export function replyKey(conversation: Conversation, eventId: string | null): string {
  return eventId === null ? conversationId(conversation) : `${conversation.platform}#${eventId}`;
}

/** A suggestion may go in only while nothing typed would be lost. */
export function hasRoom({ text, origin }: ReplyDraft): boolean {
  return text.trim() === "" || text === origin?.inserted;
}

/** No clear answer came back, so the reply may have arrived. It is never called "not sent". */
export const mayHaveArrived = (failure: SendFailure | undefined) => failure?.kind === "unknown" && failure.coded === null;

/** The same text is not sent a second time until the reader says that the first did not arrive. */
export const needsChecking = ({ failure, text }: ReplyDraft) =>
  failure !== undefined && mayHaveArrived(failure) && !failure.checked && failure.text.trim() === text.trim();

/** What the list says about replies being written in a conversation. */
export type ReplyMark = "NotSent" | "Unknown" | "Sending" | "Unsent";

/**
 * Every reply being written on this page. It lives above the list and the conversations, so that
 * text, a send on its way and a refusal stay with their conversation when the reader moves on.
 *
 * Text leaves only through `send`. A suggestion is put in the box and never sent.
 */
export function useReplies(orgId: Id<"organizations">, openId: string | null) {
  const { t } = useLanguage();
  const platformName = usePlatformName();
  const [drafts, setDrafts] = useState<Readonly<Record<string, ReplyDraft>>>({});
  const { trouble, accountsSeen, found, works } = useAccountTrouble();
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

  async function send(target: ReplyTarget): Promise<void> {
    const { platform } = target.conversation;
    const key = replyKey(target.conversation, target.eventId);
    const draft = drafts[key] ?? EMPTY;
    if (!draft.text.trim() || needsChecking(draft) || onTheirWay.current.has(key)) return;
    onTheirWay.current.add(key);
    change(key, (now) => ({ ...now, sending: true, failure: undefined }));
    try {
      await post(target, draft);
      sent.current.set(key, (sent.current.get(key) ?? 0) + 1);
      works(platform);
      // Only what was sent leaves the box: what was typed meanwhile is the next reply.
      change(key, (now) => ({ text: now.text === draft.text ? "" : now.text, at: now.at, asking: now.asking }));
      toast.success(t(target.eventId === null ? "SocSent" : "SocPosted"));
    } catch (error) {
      console.error("Social reply failed", error);
      const failure: SendFailure = {
        kind: sendFailureKind(error), coded: getCodedErrorMessage(error, t), answering: target.answering, text: draft.text,
      };
      const account = failure.kind === "off" || failure.kind === "signin" ? failure.kind : null;
      if (account) found(platform, account);
      change(key, (now) => ({ ...now, sending: false, failure, tryingAnyway: now.tryingAnyway && !account }));
      if (open.current !== conversationId(target.conversation))
        toast.error(
          interpolate(t(mayHaveArrived(failure) ? "SocUnknownTo" : "SocNotSentTo"), {
            name: target.name,
            platform: platformName(platform),
          }),
        );
    } finally {
      onTheirWay.current.delete(key);
    }
  }

  async function suggest({ conversation, eventId }: ReplyTarget) {
    const { customerId, platform } = conversation;
    const key = replyKey(conversation, eventId);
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
    type: ({ conversation, eventId }: ReplyTarget, text: string) =>
      change(replyKey(conversation, eventId), (now) => ({
        ...now, text, at: conversationId(conversation), origin: text.trim() ? now.origin : undefined,
      })),
    /** The reader wants to try again after a refusal that closed the box. An unanswered send stays unanswered. */
    reopen: (key: string) =>
      change(key, (now) => ({
        ...now, failure: mayHaveArrived(now.failure) ? now.failure : undefined, tryingAnyway: true,
      })),
    /** The reader looked on the platform: the reply is not there, so it may be sent again. */
    didNotArrive: (key: string) =>
      change(key, (now) => (now.failure ? { ...now, failure: { ...now.failure, checked: true } } : now)),
    /** What a refused send showed about each account. It holds for every conversation there. */
    trouble,
    accountsSeen,
    send,
    suggest,
    arrived,
    putHeldIn,
    markOf(conversation: Conversation): ReplyMark | null {
      const id = conversationId(conversation);
      const here = Object.entries(drafts).flatMap(([key, draft]) => (key === id || draft.at === id ? [draft] : []));
      if (here.some(({ sending }) => sending)) return "Sending";
      const failed = here.filter(({ failure, text }) => failure && text.trim());
      if (failed.length) return failed.some(({ failure }) => mayHaveArrived(failure)) ? "Unknown" : "NotSent";
      return here.some(({ text }) => text.trim()) ? "Unsent" : null;
    },
  };
}
export type Replies = ReturnType<typeof useReplies>;

/** Why the box is closed after a refusal, given when the customer last wrote. */
export function closedBy(draft: ReplyDraft, answering: number, account: AccountTrouble | undefined) {
  if (account && !draft.tryingAnyway) return account;
  return draft.failure?.kind === "window" && answering <= draft.failure.answering ? "window" : null;
}
