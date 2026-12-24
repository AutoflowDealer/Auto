"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { BellOff, Users } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { counted } from "@/components/dashboard/showroom/wording";
import { useNow, When } from "@/components/page-kit/When";
import { outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import { FIRST_CHATS } from "./chatLimits";
import { useOlderChats } from "./useOlderChats";

type Chat = FunctionReturnType<typeof api.directMessages.listMyConversations>["conversations"][number];

/** Shown at once, so that the list keeps its place beside a long chat without a scroller of its own. */
const SHOWN_CHATS = 8;

/** The name a chat goes by: the group's own, or the other person's. */
export function chatName(
  chat: Pick<Chat, "type" | "name"> & { members?: ReadonlyArray<{ _id: string; name: string } | null> },
  me: string,
  t: (key: string) => string,
): string {
  if (chat.type !== "DM") return chat.name || t("TalkGroupNoName");
  return chat.members?.find((member) => member && member._id !== me)?.name ?? "…";
}

function Face({ chat, name }: { chat: Chat; name: string }) {
  return (
    <span
      aria-hidden
      className="grid size-11 shrink-0 place-items-center rounded-full border bg-(--show-page) font-bold text-muted-foreground"
    >
      {chat.type === "DM" ? [...name][0]?.toLocaleUpperCase() : <Users className="size-5" />}
    </span>
  );
}

function ChatRow({ orgId, chat, me, open, now }: { orgId: string; chat: Chat; me: string; open: boolean; now: number }) {
  const { t } = useLanguage();
  const name = chatName(chat, me, t);
  return (
    <li className="border-b">
      <Link
        prefetch={false}
        href={`/${orgId}/messages?chat=${chat._id}`}
        aria-current={open ? "true" : undefined}
        className="group flex min-h-11 items-start gap-3 rounded-xl px-2 py-3 focus-visible:outline-2 focus-visible:outline-(--show-accent-text) aria-[current]:bg-(--show-panel)"
      >
        <Face chat={chat} name={name} />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <span className="flex items-baseline justify-between gap-2">
            <bdi className="min-w-0 font-bold group-hover:underline">{name}</bdi>
            <span className="shrink-0 text-sm text-muted-foreground">
              <When at={chat.lastMessageAt} now={now} short />
            </span>
          </span>
          <span className="flex items-start justify-between gap-2 text-[0.9375rem]">
            <span className={cn("line-clamp-2 min-w-0", chat.hasUnread ? "font-bold" : "text-muted-foreground")}>
              {chat.lastMessageBody && chat.lastMessageSenderId === me && `${t("TalkYouSaid")} `}
              <bdi>{chat.lastMessageBody}</bdi>
            </span>
            {chat.hasUnread && <b className="shrink-0 text-(--show-accent-text)">{t("TalkNew")}</b>}
          </span>
          {chat.isMuted && (
            <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <BellOff aria-hidden className="size-3.5" />
              {t("TalkMutedMark")}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

export function ListSkeleton() {
  const { t } = useLanguage();
  return (
    <div>
      <p role="status" className="sr-only">
        {t("TalkLoading")}
      </p>
      {[0, 1, 2, 3].map((row) => (
        <div key={row} aria-hidden className="flex items-center gap-3 border-b px-2 py-3">
          <div className="size-11 shrink-0 animate-pulse rounded-full bg-(--show-idle)/70 motion-reduce:animate-none" />
          <div className="flex-1 space-y-2">
            <div className={cn(skeletonBar, "h-5 w-1/2")} />
            <div className={cn(skeletonBar, "h-4 w-4/5")} />
          </div>
        </div>
      ))}
    </div>
  );
}

const FILTERS = { all: "TalkAll", new: "TalkNew", groups: "TalkGroups" } as const;

/** Every chat this person is in, the newest first, and which of them have something new. */
export function ConversationList({ orgId, me, openId }: Readonly<{
  orgId: Id<"organizations">;
  me: Id<"users">;
  openId: Id<"dmConversations"> | null;
}>) {
  const { t, locale } = useLanguage();
  const now = useNow();
  const [words, setWords] = useState("");
  const [only, setOnly] = useState<keyof typeof FILTERS>("all");
  const [whole, setWhole] = useState(false);
  const [older, setOlder] = useState(false);
  const term = words.trim().toLocaleLowerCase();
  const first = useQuery(api.directMessages.listMyConversations, { orgId, limit: FIRST_CHATS });
  // `hasMore` on a shorter list means that the server stopped early, and a higher limit brings nothing.
  const olderToGet = first?.hasMore === true && first.conversations.length >= FIRST_CHATS;
  // A search or a filter looks through the older ones too, or it would say that a chat is not there.
  const wantsOlder = olderToGet && (older || term !== "" || only !== "all");
  const { answer: all, failed: olderFailed, tryAgain } = useOlderChats(orgId, wantsOlder);
  const chats = (all ?? first)?.conversations;
  const gettingOlder = wantsOlder && !all && !olderFailed;
  const someUnlisted = all ? all.hasMore : first?.hasMore === true && !olderToGet;
  if (chats === undefined) return <ListSkeleton />;
  if (chats.length === 0)
    return (
      <div className={cn(panel, "px-[18px] py-[22px]")}>
        <p className="text-lg font-bold">{t(someUnlisted ? "TalkSomeUnlisted" : "TalkNone")}</p>
        <p className="text-muted-foreground">{t("TalkNoneNote")}</p>
      </div>
    );

  const matching = chats.filter(
    (chat) =>
      (only !== "new" || chat.hasUnread) &&
      (only !== "groups" || chat.type !== "DM") &&
      (!term ||
        [chat.name, chat.lastMessageBody, ...(chat.members ?? []).map((member) => member?.name)].some((text) =>
          text?.toLocaleLowerCase().includes(term),
        )),
  );
  const shown = whole ? matching : matching.filter((chat, index) => index < SHOWN_CHATS || chat.hasUnread);
  const withNew = shown.filter((chat) => chat.hasUnread).length;
  return (
    <div className="space-y-4">
      {shown.length > 0 && (
        <p role="status" className={cn("text-lg font-bold", withNew > 0 && "text-(--show-accent-text)")}>
          {withNew > 0 ? counted({ t, locale }, "TalkWithNew", withNew) : t("TalkNothingNew")}
        </p>
      )}
      {chats.length > 1 && (
        <>
          <input
            type="search"
            aria-label={t("TalkFind")}
            placeholder={t("TalkFind")}
            value={words}
            onChange={(event) => setWords(event.target.value)}
            className="min-h-11 w-full min-w-0 rounded-full border border-input bg-(--show-page) px-[18px] py-1.5 placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
          />
          <div role="group" aria-label={t("TalkShow")} className="flex flex-wrap gap-2">
            {(Object.keys(FILTERS) as (keyof typeof FILTERS)[]).map((one) => (
              <button
                key={one}
                type="button"
                aria-pressed={only === one}
                onClick={() => setOnly(one)}
                className={cn(outlineButton, "px-4 aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)")}
              >
                {t(FILTERS[one])}
              </button>
            ))}
          </div>
        </>
      )}
      {matching.length === 0 && !gettingOlder && !olderFailed && (
        <div>
          <p role="status" className="text-muted-foreground">
            {t("TalkNoMatch")}
          </p>
          <button
            type="button"
            onClick={() => {
              setWords("");
              setOnly("all");
            }}
            className={cn(outlineButton, "mt-3")}
          >
            {t("TalkShowAll")}
          </button>
        </div>
      )}
      {matching.length > 0 && (
        <ul aria-label={t("TalkChats")} className="border-t">
          {shown.map((chat) => (
            <ChatRow key={chat._id} orgId={orgId} chat={chat} me={me} open={chat._id === openId} now={now} />
          ))}
        </ul>
      )}
      {gettingOlder && (
        <p role="status" className="text-muted-foreground">
          {t("TalkGettingOlder")}
        </p>
      )}
      {olderFailed && (
        <div role="alert">
          <p className="font-bold">{t("TalkOlderFailed")}</p>
          <button type="button" onClick={tryAgain} className={cn(outlineButton, "mt-3")}>
            {t("WorkRetry")}
          </button>
        </div>
      )}
      {!gettingOlder && (shown.length < matching.length || (olderToGet && !wantsOlder)) && (
        <button
          type="button"
          onClick={() => (shown.length < matching.length ? setWhole(true) : setOlder(true))}
          className={cn(outlineButton, "w-full")}
        >
          {t("TalkMore")}
        </button>
      )}
      {someUnlisted && shown.length === matching.length && (
        <p className="text-muted-foreground">{t("TalkSomeUnlisted")}</p>
      )}
    </div>
  );
}
