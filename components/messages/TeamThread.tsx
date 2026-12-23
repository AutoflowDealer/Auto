"use client";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowLeft, Bell, BellOff } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useNow, When } from "@/components/page-kit/When";
import { outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { toast } from "@/components/ui/sonner";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import type { AttachKind } from "./AttachRecordDialog";
import { chatName } from "./ConversationList";
import { RecordLink } from "./RecordLink";
import { TeamComposer } from "./TeamComposer";
import type { ChatOutbox } from "./useOutbox";

type ChatId = Id<"dmConversations">;
type Conversation = NonNullable<FunctionReturnType<typeof api.directMessages.getConversation>>;
type Message = FunctionReturnType<typeof api.directMessages.listMessages>["page"][number];

const PAGE_SIZE = 40;
/** A reader further up than this is reading older messages, and stays there. */
const NEAR_END_PX = 120;
/** Marks that keep a name's own direction out of the sentence's. */
const apart = (name: string) => `\u2068${name}\u2069`;

/**
 * Opens a chat at its newest message and stays there whatever makes it longer, unless the reader went
 * up. Sending brings it back. The page itself scrolls (<main>), so nothing on it has its own scroller.
 */
function useFollowNewest(shown: boolean, sending: number | undefined) {
  const place = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const thread = place.current;
    const page = thread?.closest("main");
    if (!shown || !thread || !page) return;
    let following = true;
    const toEnd = () => {
      if (following) page.scrollTop = page.scrollHeight;
    };
    const moved = () => {
      following = page.scrollHeight - page.scrollTop - page.clientHeight < NEAR_END_PX;
    };
    toEnd();
    const sizes = new ResizeObserver(toEnd);
    // Everything on the page, since the list beside the chat can make it longer too.
    sizes.observe(page.firstElementChild ?? thread);
    page.addEventListener("scroll", moved, { passive: true });
    return () => {
      sizes.disconnect();
      page.removeEventListener("scroll", moved);
    };
  }, [shown]);
  useLayoutEffect(() => {
    const page = place.current?.closest("main");
    if (page && sending !== undefined) page.scrollTop = page.scrollHeight;
  }, [sending]);
  return place;
}

function Mute({ chatId, muted }: { chatId: ChatId; muted: boolean }) {
  const { t } = useLanguage();
  const setMuted = useMutation(api.directMessages.setMuted);
  async function toggle() {
    try {
      await setMuted({ conversationId: chatId, isMuted: !muted });
      toast.success(t(muted ? "TalkSaidUnmuted" : "TalkSaidMuted"));
    } catch (error) {
      console.error(error);
      toast.error(t("WorkSaveFailed"));
    }
  }
  const Icon = muted ? BellOff : Bell;
  return (
    <button type="button" onClick={toggle} className={cn(outlineButton, "shrink-0 gap-2 px-4")}>
      <Icon aria-hidden className="size-4" />
      {t(muted ? "TalkUnmute" : "TalkMute")}
    </button>
  );
}

/** How far this person's own message got. */
function receipt({ status, seenBy = [] }: Message, chat: Conversation, t: (key: string) => string): string {
  if (chat.type !== "DM" && seenBy.length > 0)
    return seenBy.length >= chat.memberIds.length - 1
      ? t("TalkSeenByAll")
      : interpolate(t("TalkSeenBy"), { names: seenBy.map(({ name }) => apart(name)).join(t("TalkComma")) });
  return t(status === "seen" ? "TalkSeen" : status === "delivered" ? "TalkArrived" : "TalkSent");
}

function Bubble({ mine, body, extra, children }: Readonly<{ mine: boolean; body: string; extra?: ReactNode; children: ReactNode }>) {
  return (
    <li className={cn("flex max-w-[85%] flex-col @min-[640px]:max-w-[70%]", mine ? "items-end self-end" : "items-start self-start")}>
      <div
        className={cn(
          "max-w-full rounded-[18px] px-4 py-2.5 [overflow-wrap:anywhere]",
          mine ? "rounded-ee-md bg-foreground text-(--show-page)" : "rounded-es-md bg-(--show-panel)",
        )}
      >
        <p dir="auto" className="whitespace-pre-wrap">
          {body}
        </p>
        {extra}
      </div>
      <div className="mt-1 px-1 text-sm text-muted-foreground">{children}</div>
    </li>
  );
}

function ThreadSkeleton() {
  const { t } = useLanguage();
  return (
    <div className="space-y-4 py-4">
      <p role="status" className="sr-only">
        {t("Loading")}
      </p>
      {["w-3/5", "ms-auto w-2/5", "w-1/2"].map((width) => (
        <div key={width} aria-hidden className={cn(skeletonBar, "h-12 rounded-[18px]", width)} />
      ))}
    </div>
  );
}

/** One chat: who is in it, what was said, and the place to write. */
export function TeamThread({ orgId, chatId, me, kinds, outbox }: Readonly<{
  orgId: Id<"organizations">;
  chatId: ChatId;
  me: Id<"users">;
  /** The records this person may see, and so may add. */
  kinds: readonly AttachKind[];
  outbox: ChatOutbox;
}>) {
  const { t } = useLanguage();
  const now = useNow();
  const chat = useQuery(api.directMessages.getConversation, { conversationId: chatId });
  const { results, status, loadMore } = usePaginatedQuery(
    api.directMessages.listMessages,
    { conversationId: chatId },
    { initialNumItems: PAGE_SIZE },
  );
  const markRead = useMutation(api.directMessages.markRead);
  const newest = results[0]?._id;
  useEffect(() => {
    // Only what is on the screen was read.
    if (newest) markRead({ conversationId: chatId }).catch(console.error);
  }, [newest, chatId, markRead]);
  const place = useFollowNewest(Boolean(chat) && status !== "LoadingFirstPage", outbox.outgoing.at(-1)?.key);

  const back = (
    <Link
      prefetch={false}
      href={`/${orgId}/messages`}
      className="inline-flex min-h-11 items-center gap-2 font-bold underline-offset-4 hover:underline @min-[860px]:hidden"
    >
      <ArrowLeft aria-hidden className="size-5 rtl:rotate-180" />
      {t("TalkAllChats")}
    </Link>
  );
  if (chat === undefined || status === "LoadingFirstPage")
    return (
      <div>
        {back}
        <ThreadSkeleton />
      </div>
    );
  if (chat === null)
    return (
      <div>
        {back}
        <p className={cn(panel, "px-[18px] py-[22px] font-bold")}>{t("TalkClosed")}</p>
      </div>
    );

  const isGroup = chat.type !== "DM";
  const others = (chat.members ?? []).flatMap((member) => (member && member._id !== me ? [member.name] : []));
  const typing = (chat.typingUsers ?? []).flatMap((person) => (person ? [person.name] : []));
  return (
    <section ref={place} aria-labelledby="talk-name" className="flex min-w-0 flex-col @min-[860px]:min-h-[60vh]">
      {/* It sticks right under the top bar: the offsets undo the padding of the dashboard's <main>. */}
      <header className="sticky -top-3 z-10 border-b bg-(--show-page) pb-3 sm:-top-4 md:-top-6 lg:-top-8 @min-[860px]:pt-1">
        {back}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <h2 id="talk-name" className="text-lg font-extrabold leading-snug">
              <bdi>{chatName(chat, me, t)}</bdi>
            </h2>
            {isGroup && (
              <p className="line-clamp-2 text-sm text-muted-foreground">
                {[t("TalkYou"), ...others.map(apart)].join(t("TalkComma"))}
              </p>
            )}
          </div>
          <Mute chatId={chatId} muted={chat.isMuted} />
        </div>
      </header>
      {status !== "Exhausted" && (
        <button
          type="button"
          disabled={status !== "CanLoadMore"}
          onClick={() => loadMore(PAGE_SIZE)}
          className={cn(outlineButton, "mt-4 self-center")}
        >
          {t("TalkOlder")}
        </button>
      )}
      <div role="log" aria-label={t("Messages")} className="flex flex-1 flex-col justify-end py-5">
        {results.length === 0 && outbox.outgoing.length === 0 && (
          <p className="my-auto text-center text-muted-foreground">{t("TalkEmpty")}</p>
        )}
        <ul className="flex flex-col gap-3.5">
          {[...results].reverse().map((message) => {
            const mine = message.senderId === me;
            return (
              <Bubble
                key={message._id}
                mine={mine}
                body={message.body}
                extra={message.record && <RecordLink orgId={orgId} record={message.record} />}
              >
                {isGroup && !mine && (
                  <>
                    <bdi>{message.senderName}</bdi> ·{" "}
                  </>
                )}
                <When at={message._creationTime} now={now} />
                {mine && ` · ${receipt(message, chat, t)}`}
              </Bubble>
            );
          })}
          {outbox.outgoing.map(({ key, body, attached, failed }) => (
            <Bubble key={key} mine body={body} extra={attached && <bdi className="block font-bold">{attached.name}</bdi>}>
              {failed ? (
                <div role="alert" className="flex flex-wrap items-center justify-end gap-2.5">
                  <b className="text-(--show-accent-text)">{t("TalkNotSent")}</b>
                  <button type="button" onClick={() => outbox.again(key)} className={cn(outlineButton, "text-foreground")}>
                    {t("TalkAgain")}
                  </button>
                  <button type="button" onClick={() => outbox.discard(key)} className={cn(outlineButton, "text-foreground")}>
                    {t("TalkDiscard")}
                  </button>
                </div>
              ) : (
                t("TalkSending")
              )}
            </Bubble>
          ))}
        </ul>
      </div>
      <TeamComposer orgId={orgId} chatId={chatId} kinds={kinds} outbox={outbox}>
        {typing.length === 1 && interpolate(t("TalkTyping"), { name: apart(typing[0]) })}
        {typing.length > 1 && t("TalkManyTyping")}
      </TeamComposer>
    </section>
  );
}
