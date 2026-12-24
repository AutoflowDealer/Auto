"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePaginatedQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { counted } from "@/components/dashboard/showroom/wording";
import { outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useNow, When } from "@/components/page-kit/When";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import { accountsHref, type Accounts } from "./AccountsCheck";
import { CarName } from "./CarName";
import { conversationHref, conversationId, type Conversation, type Platform } from "./conversation";
import { EVERYTHING, isNarrowed, ListTools, type ListChoices } from "./listTools";
import type { Replies } from "./useReplies";

type Row = FunctionReturnType<typeof api.socialInbox.listConversations>["page"][number];
const PAGE_SIZE = 25;
/** Shown at once, so that the list keeps its place beside a conversation without a scroller of its own. */
const SHOWN_ROWS = 8;

const conversationOf = ({ customerId, platform, conversationKind, conversationPostId }: Row): Conversation => ({
  customerId, platform, kind: conversationKind, postId: conversationPostId,
});

/** What the top of the page says. Null while the list is loading or shows only some conversations. */
export type Summary = Readonly<{
  empty: boolean;
  waiting: number;
  /** Every conversation was read, so the count is exact and the oldest is known. */
  exact: boolean;
  allAnswered: boolean;
  /** The one that has waited longest among those read. */
  startHref: string | null;
  startAt: number;
  onInstagram: boolean;
  onFacebook: boolean;
}> | null;

const MARK_TEXT = { NotSent: "SocTagNotSent", Sending: "SocTagSending", Unsent: "SocTagUnsent" } as const;

function ConversationLink({ orgId, row, open, now, replies }: Readonly<{
  orgId: string;
  row: Row;
  open: boolean;
  now: number;
  replies: Replies;
}>) {
  const { t, locale } = useLanguage();
  const name = row.senderDisplayName || t("UnknownCustomer");
  const conversation = conversationOf(row);
  const mark = replies.markOf(conversation);
  return (
    <li className="border-b">
      <Link
        prefetch={false}
        scroll={false}
        href={conversationHref(orgId, conversation)}
        aria-current={open ? "true" : undefined}
        className="group flex min-h-11 items-start gap-3 rounded-xl px-2 py-3 focus-visible:outline-2 focus-visible:outline-(--show-accent-text) aria-[current]:bg-(--show-panel)"
      >
        <span
          aria-hidden
          className="grid size-11 shrink-0 place-items-center rounded-full border bg-(--show-page) font-bold text-muted-foreground"
        >
          {[...name][0]?.toLocaleUpperCase()}
        </span>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <span className="flex items-baseline justify-between gap-2">
            <bdi className="min-w-0 font-bold group-hover:underline">{name}</bdi>
            <span className="shrink-0 text-sm text-muted-foreground">
              <When at={row.latestCreationTime} now={now} short />
            </span>
          </span>
          <span className="block text-sm text-muted-foreground">
            {t(`SocWhere_${row.platform}_${row.conversationKind}`)}
            {row.eventCount > 1 && ` · ${counted({ t, locale }, "SocMessageCount", row.eventCount)}`}
          </span>
          <span className="flex items-start justify-between gap-2 text-[0.9375rem]">
            <bdi className={cn("line-clamp-2 min-w-0", !row.needsReply && "text-muted-foreground")}>{row.latestText || t("SocNoText")}</bdi>
            {row.needsReply && <b className="shrink-0 text-(--show-accent-text)">{t("SocTagWaiting")}</b>}
          </span>
          {row.vehicleSummary && (
            <span className="block text-sm text-muted-foreground">
              <CarName car={row.vehicleSummary} others={row.vehicleCount - 1} />
            </span>
          )}
          {mark && <b className="block text-sm text-(--show-amber-text)">{t(MARK_TEXT[mark])}</b>}
        </span>
      </Link>
    </li>
  );
}

function ListBones() {
  const { t } = useLanguage();
  return (
    <div>
      <p role="status" className="sr-only">{t("Loading")}</p>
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

/** Nobody has written yet. Connecting is offered only when an account is known to be off. */
function NothingYet({ orgId, accounts }: { orgId: string; accounts: Accounts }) {
  const { t } = useLanguage();
  const off = accounts !== null && !(accounts.instagram.connected && accounts.facebook.connected);
  return (
    <div className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
      <p className="text-lg font-bold">{t("SocEmptyTitle")}</p>
      <p className="text-muted-foreground">{t(off ? "SocEmptyConnect" : "SocEmptyConnected")}</p>
      {off && (
        <Link href={accountsHref(orgId)} className={cn(outlineButton, "mt-4 w-fit")}>
          {t("SocConnect")}
        </Link>
      )}
    </div>
  );
}

function useSummary(rows: readonly Row[], status: string, choices: ListChoices, orgId: string, onSummary: (summary: Summary) => void) {
  const waiting = rows.filter((row) => row.needsReply);
  const longest = waiting.reduce<Row | null>((first, row) => (first && first.latestCreationTime <= row.latestCreationTime ? first : row), null);
  const known = status !== "LoadingFirstPage" && !isNarrowed(choices) && choices.show !== "done";
  const exact = status === "Exhausted";
  // "All answered" and "nothing yet" are read from every conversation, not from those that wait.
  const whole = exact && choices.show === "all";
  const empty = whole && rows.length === 0;
  const allAnswered = whole && rows.length > 0 && waiting.length === 0;
  const count = waiting.length;
  const startHref = longest ? conversationHref(orgId, conversationOf(longest)) : null;
  const startAt = longest?.latestCreationTime ?? 0;
  const from = (platform: Platform) => rows.some((row) => row.platform === platform);
  const onInstagram = from("instagram");
  const onFacebook = from("facebook");
  useEffect(() => {
    onSummary(known ? { empty, waiting: count, exact, allAnswered, startHref, startAt, onInstagram, onFacebook } : null);
    return () => onSummary(null);
  }, [known, empty, count, exact, allAnswered, startHref, startAt, onInstagram, onFacebook, onSummary]);
}

/** Every conversation, those that wait first, and ways to find one. */
export function ConversationPane({ orgId, openId, choices, onChoices, accounts, replies, onSummary }: Readonly<{
  orgId: Id<"organizations">;
  openId: string | null;
  choices: ListChoices;
  onChoices: (choices: ListChoices) => void;
  accounts: Accounts;
  replies: Replies;
  onSummary: (summary: Summary) => void;
}>) {
  const { t } = useLanguage();
  const now = useNow();
  const [shownRows, setShownRows] = useState(SHOWN_ROWS);
  const { results, status, loadMore } = usePaginatedQuery(
    api.socialInbox.listConversations,
    {
      orgId,
      platform: choices.platform || undefined,
      kind: choices.kind || undefined,
      hasVehicle: choices.car ? choices.car === "with" : undefined,
      needsReply: choices.show === "all" ? undefined : choices.show === "waiting",
    },
    { initialNumItems: PAGE_SIZE },
  );
  const rows: readonly Row[] = results ?? [];
  useSummary(rows, status, choices, orgId, onSummary);

  const cut = status !== "Exhausted";
  const loading = status === "LoadingFirstPage";
  const term = choices.search.trim().toLowerCase();
  const matching = rows.filter(
    (row) =>
      !term ||
      [row.senderDisplayName, row.latestText, row.vehicleSummary, row.latestSenderHandle].some((text) => text?.toLowerCase().includes(term)),
  );
  // The server gives the newest first. Those that wait come before the rest, the longest waiting on top.
  const waiting = matching.filter((row) => row.needsReply);
  if (!choices.newestFirst) waiting.sort((a, b) => a.latestCreationTime - b.latestCreationTime);
  const ordered = [...waiting, ...matching.filter((row) => !row.needsReply)];
  const shown = ordered.slice(0, shownRows);
  const plain = !term && !isNarrowed(choices);

  if (!loading && !cut && rows.length === 0 && plain && choices.show === "all") return <NothingYet orgId={orgId} accounts={accounts} />;

  function more() {
    setShownRows(shownRows + SHOWN_ROWS);
    if (shownRows + SHOWN_ROWS > ordered.length && status === "CanLoadMore") loadMore(PAGE_SIZE);
  }
  const none = cut ? "SocNoneInLoaded" : plain && choices.show === "waiting" ? "SocNoneWaiting" : "SocNoneMatch";
  return (
    <div className="space-y-4">
      <ListTools
        choices={choices}
        onChange={(next) => {
          setShownRows(SHOWN_ROWS);
          onChoices(next);
        }}
      />
      {loading ? (
        <ListBones />
      ) : ordered.length === 0 ? (
        <div>
          <p role="status" className="text-muted-foreground">{t(none)}</p>
          <button type="button" onClick={() => onChoices(EVERYTHING)} className={cn(outlineButton, "mt-3")}>
            {t("SocShowEverything")}
          </button>
        </div>
      ) : (
        <ul aria-label={t("SocList")} className="border-t">
          {shown.map((row) => {
            const id = conversationId(conversationOf(row));
            return <ConversationLink key={id} orgId={orgId} row={row} open={id === openId} now={now} replies={replies} />;
          })}
        </ul>
      )}
      {!loading && (shown.length < ordered.length || cut) && (
        <div>
          <button
            type="button"
            disabled={status === "LoadingMore"}
            onClick={more}
            className={cn(outlineButton, "w-full disabled:opacity-50")}
          >
            {t(status === "LoadingMore" ? "Loading" : "SocLoadMore")}
          </button>
          {cut && <p className="mt-2 text-sm text-muted-foreground">{t("SocLoadedOnly")}</p>}
        </div>
      )}
    </div>
  );
}
