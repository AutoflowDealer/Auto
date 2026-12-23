"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowLeft, Bell, BellOff } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useNow, When } from "@/components/page-kit/When";
import { outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { attachedName, type AttachKind } from "./AttachRecordDialog";
import { chatName } from "./ConversationList";
import { RecordLink } from "./RecordLink";
import { TeamComposer } from "./TeamComposer";
import { useFollowNewest } from "./useFollowNewest";
import type { ChatOutbox } from "./useOutbox";
import { useReadReceipt } from "./useReadReceipt";

type ChatId = Id<"dmConversations">;
type Conversation = NonNullable<FunctionReturnType<typeof api.directMessages.getConversation>>;
type Message = FunctionReturnType<typeof api.directMessages.listMessages>["page"][number];

const PAGE_SIZE = 40;
/** In a larger group the first few names are shown, and the rest open from there. */
const SHOWN_NAMES = 4;
/** Marks that keep a name's own direction out of the sentence's. */
const apart = (name: string) => `\u2068${name}\u2069`;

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

/** Who is in a group, this person first. */
function Names({ names }: { names: readonly string[] }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const all = names.length <= SHOWN_NAMES + 1;
  return (
    <div className="text-sm text-muted-foreground">
      <p>{(all ? names : names.slice(0, SHOWN_NAMES)).map(apart).join(t("TalkComma"))}</p>
      {!all && (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          className="min-h-11 font-bold underline underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
        >
          {interpolate(t("TalkAllNames"), { n: names.length })}
        </button>
      )}
      {open && (
        <WorkDialog title={t("TalkGroupWho")} onClose={() => setOpen(false)}>
          <ul className="space-y-2">
            {names.map((name, at) => (
              <li key={at}>
                <bdi>{name}</bdi>
              </li>
            ))}
          </ul>
        </WorkDialog>
      )}
    </div>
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
  // The address can name a chat of another dealership this person is in too. It is opened from there only.
  const open = chat?.orgId === orgId;
  const thread = useFollowNewest({
    shown: open && status !== "LoadingFirstPage",
    oldest: results.at(-1)?._id,
    sending: outbox.outgoing.at(-1)?.key,
  });
  const end = useReadReceipt(chatId, open ? results[0]?._id : undefined);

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
  if (chat === null || !open)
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
    <section ref={thread} aria-labelledby="talk-name" className="flex min-w-0 flex-col [overflow-anchor:none] @min-[860px]:min-h-[60vh]">
      {/* It sticks right under the top bar: the offsets undo the padding of the dashboard's <main>. */}
      <header className="sticky -top-3 z-10 border-b bg-(--show-page) pb-3 sm:-top-4 md:-top-6 lg:-top-8 @min-[860px]:pt-1">
        {back}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <h2 id="talk-name" className="text-lg font-extrabold leading-snug">
              <bdi>{chatName(chat, me, t)}</bdi>
            </h2>
            {isGroup && <Names names={[t("TalkYou"), ...others]} />}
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
            <Bubble
              key={key}
              mine
              body={body}
              extra={attached && <bdi className="block font-bold">{attachedName(t, kinds, attached)}</bdi>}
            >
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
      {/* After the composer, which covers the newest message while the reader is further up. */}
      <div ref={end} aria-hidden className="h-px shrink-0" />
    </section>
  );
}
