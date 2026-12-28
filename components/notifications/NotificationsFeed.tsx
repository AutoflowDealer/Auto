"use client";
import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { useMutation, usePaginatedQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Ellipsis } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { accountingHref, mayOpenRequests } from "@/components/accounting/accountingParts";
import { counted } from "@/components/dashboard/showroom/wording";
import { CalmLine } from "@/components/page-kit/StatusPanel";
import { useNow, When } from "@/components/page-kit/When";
import { outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { NativeSelect } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { getCodedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { CATEGORY_ICONS } from "@/lib/notifications/icons";
import { renderNotification } from "@/lib/notifications/render";
import { NOTIFICATION_CATEGORIES, type NotificationCategory } from "@/lib/notifications/types";
import { usePermissions } from "@/hooks/use-permissions";
import { mayOpen } from "@/lib/navigation";
import { cn } from "@/lib/utils";

type OrgId = Id<"organizations">;
type Notice = FunctionReturnType<typeof api.notifications.listPage>["page"][number];

const PAGE_SIZE = 20;

export const ABOUT = {
  sales: "TellAboutSales",
  inventory: "TellAboutInventory",
  finance: "TellAboutFinance",
  operations: "TellAboutOperations",
  team: "TellAboutTeam",
  social: "TellAboutSocial",
  system: "TellAboutSystem",
} as const satisfies Record<NotificationCategory, string>;

/**
 * The types that ask for something (`ASKS` in convex/notifications.ts). One of them without `needsAction`
 * is one the server could not follow to its record, so nobody knows whether it still waits.
 */
const ASKING = new Set([
  "approval.requested",
  "collection.approval_requested",
  "depositRequest.created",
  "vehicle.status_request_created",
  "vehicle.create_requested",
  "vehicle.update_requested",
  "task.assigned",
  "task.due_soon",
]);

/** Where it is settled. These requests are on a page inside the one their stored link opens. */
function placeOf({ type, link }: Notice): string | undefined {
  return type === "collection.approval_requested" && link?.endsWith("/accounting") ? `${link}/collection-requests` : link;
}

/** Each change says when it was not saved, and returns whether it was. */
function useNoticeChanges(orgId: OrgId) {
  const { t } = useLanguage();
  const markAsRead = useMutation(api.notifications.markAsRead);
  const archive = useMutation(api.notifications.archive);
  const markAllAsRead = useMutation(api.notifications.markAllAsRead);
  const archiveRead = useMutation(api.notifications.archiveRead);
  /** `going` is said instead when the server did the first part of many and goes on with the rest by itself. */
  async function save(change: Promise<{ hasMore: boolean } | null>, said?: string, going?: string): Promise<boolean> {
    let result;
    try {
      result = await change;
    } catch (error) {
      toast.error(getCodedErrorMessage(error, t) ?? t("WorkSaveFailed"));
      return false;
    }
    if (result?.hasMore && going) toast.info(t(going));
    else if (said) toast.success(t(said));
    return true;
  }
  return {
    read: (notificationId: Notice["_id"]) => save(markAsRead({ orgId, notificationId })),
    clear: (notificationId: Notice["_id"]) => save(archive({ orgId, notificationId }), "TellSaidCleared"),
    readAll: () => save(markAllAsRead({ orgId }), "TellSaidAllRead", "TellSaidReading"),
    clearRead: () => save(archiveRead({ orgId }), "TellSaidCleared", "TellSaidClearing"),
  };
}
type Changes = ReturnType<typeof useNoticeChanges>;

function NoticeRow({ notice, href, now, old, changes }: Readonly<{
  notice: Notice;
  /** Only an address this person may open. */
  href: string | undefined;
  now: number;
  old: boolean;
  changes: Changes;
}>) {
  const { t, locale, arabicWording } = useLanguage();
  const [more, setMore] = useState(false);
  const id = useId();
  const { title, message } = notice.type
    ? renderNotification(locale, notice.type, notice.data, arabicWording === "standard" ? t : undefined)
    : { title: notice.title ?? "", message: notice.message ?? "" };
  const Icon = notice.category && CATEGORY_ICONS[notice.category as NotificationCategory];
  const text = (
    <>
      <bdi className={cn("block group-hover:underline", notice.isRead ? "font-semibold" : "font-extrabold")}>{title}</bdi>
      {message && <bdi className="block text-[0.9375rem] text-muted-foreground">{message}</bdi>}
    </>
  );
  return (
    <li data-notice={notice.isRead ? "read" : "unread"} className="border-b py-3 [overflow-wrap:anywhere]">
      <div className="flex items-start gap-3">
        {Icon && (
          <Icon
            aria-hidden
            className={cn("mt-1 size-5 shrink-0", notice.isRead ? "text-muted-foreground" : "text-(--show-accent-text)")}
          />
        )}
        <div className="min-w-0 flex-1">
          {href ? (
            <Link
              prefetch={false}
              href={href}
              onClick={() => {
                if (!notice.isRead) void changes.read(notice._id);
              }}
              className="group block min-h-11 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--show-accent-text)"
            >
              {text}
            </Link>
          ) : (
            text
          )}
          <p className="text-sm text-muted-foreground">
            {!notice.isRead && (
              <>
                <b className="text-(--show-accent-text)">{t("TellNew")}</b> ·{" "}
              </>
            )}
            <When at={notice._creationTime} now={now} />
          </p>
          {notice.needsAction === false && (
            <p className="text-sm font-bold text-[#2c664c] dark:text-[#93d3b2]">{t("TellSettled")}</p>
          )}
          {notice.needsAction === true && !href && <p className="text-sm font-bold">{t("TellCannotOpen")}</p>}
        </div>
        {!(old && notice.isRead) && (
          <button
            type="button"
            aria-expanded={more}
            aria-controls={id}
            aria-label={interpolate(t("TellRowMore"), { title })}
            onClick={() => setMore(!more)}
            className="-my-1 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
          >
            <Ellipsis aria-hidden className="size-5" />
          </button>
        )}
      </div>
      <div id={id} hidden={!more} className="pt-3">
        <div className="flex flex-wrap gap-2.5">
          {!notice.isRead && (
            <button type="button" onClick={() => changes.read(notice._id)} className={outlineButton}>
              {t("TellMarkRead")}
            </button>
          )}
          {!old && (
            <button type="button" onClick={() => changes.clear(notice._id)} className={outlineButton}>
              {t("TellClear")}
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

function Group({ title, strong, children }: Readonly<{ title: string; strong?: boolean; children: ReactNode }>) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className={cn("border-b pb-2 text-lg font-extrabold", strong && "text-(--show-accent-text)")}>
        {title}
      </h2>
      <ul>{children}</ul>
    </section>
  );
}

function FeedSkeleton() {
  const { t } = useLanguage();
  return (
    <div>
      <p role="status" className="sr-only">
        {t("TellLoading")}
      </p>
      {[0, 1, 2, 3].map((row) => (
        <div key={row} aria-hidden className="space-y-2 border-b py-4">
          <div className={cn(skeletonBar, "h-5 w-1/2")} />
          <div className={cn(skeletonBar, "h-4 w-3/4")} />
        </div>
      ))}
    </div>
  );
}

function Empty({ title, note }: { title: string; note?: string }) {
  return (
    <div className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
      <p className="text-lg font-bold">{title}</p>
      {note && <p className="text-muted-foreground">{note}</p>}
    </div>
  );
}

/** What needs this person first, then the rest; or, when `old`, the ones cleared away. */
export function NotificationsFeed({ orgId, old }: Readonly<{ orgId: OrgId; old: boolean }>) {
  const { t, locale } = useLanguage();
  const now = useNow();
  const changes = useNoticeChanges(orgId);
  const { permissions, isOwner, isLoading } = usePermissions();
  const [about, setAbout] = useState("");
  const [asking, setAsking] = useState(false);
  const { results, status, loadMore } = usePaginatedQuery(
    api.notifications.listPage,
    { orgId, category: about || undefined, showArchived: old },
    { initialNumItems: PAGE_SIZE },
  );
  if (isLoading) return <FeedSkeleton />;
  const allRead = status === "Exhausted";
  const openable = (notice: Notice) => {
    const place = placeOf(notice);
    // The page of requests asks for more than the section it is in.
    if (place === accountingHref(orgId, "collection-requests") && !mayOpenRequests(permissions)) return undefined;
    return place && mayOpen(place, orgId, permissions, isOwner) ? place : undefined;
  };
  // Something this person cannot get to does not need them, and it is not over either: the row says which.
  const forThem = (notice: Notice) => notice.needsAction === true && openable(notice) !== undefined;
  const needs = results.filter(forThem);
  const rest = results.filter((notice) => !forThem(notice));
  const unsure = rest.some(({ type, needsAction }) => needsAction ?? ASKING.has(type ?? ""));
  const waiting = counted({ t, locale }, "TellNeeds", needs.length);
  const readButWaiting = needs.filter((notice) => notice.isRead).length;
  const rows = (notices: Notice[]) =>
    notices.map((notice) => (
      <NoticeRow key={notice._id} notice={notice} href={openable(notice)} now={now} old={old} changes={changes} />
    ));
  // Both work on all of them, so they are offered only while all of them are listed.
  const forAll = !old && about === "" && results.length > 0;

  return (
    // These `data-` marks are read by playwright/scenarios/cross-screen-oracle.spec.ts.
    <div data-notices={status} data-notices-listed={results.length} className="space-y-6">
      {(results.length > 0 || about !== "") && (
        <div className="flex flex-wrap items-center gap-2.5">
          <NativeSelect
            aria-label={t("TellAbout")}
            value={about}
            onChange={setAbout}
            options={[["", t("TellEverything")], ...NOTIFICATION_CATEGORIES.map((one) => [one, t(ABOUT[one])] as const)]}
            className="min-h-11 w-full rounded-full border border-(--show-pill) bg-(--show-page) ps-4 py-1 font-bold focus-visible:outline-2 focus-visible:outline-(--show-accent-text) dark:[color-scheme:dark]"
          />
          {forAll && (!allRead || results.some((notice) => !notice.isRead)) && (
            <button type="button" onClick={changes.readAll} className={outlineButton}>
              {t("TellMarkAll")}
            </button>
          )}
          {forAll && (!allRead || results.some((notice) => notice.isRead)) && (
            <button
              type="button"
              onClick={() => (readButWaiting > 0 || !allRead ? setAsking(true) : void changes.clearRead())}
              className={outlineButton}
            >
              {t("TellClearRead")}
            </button>
          )}
        </div>
      )}
      {status === "LoadingFirstPage" && <FeedSkeleton />}
      {!old && about === "" && allRead && results.length > 0 && needs.length === 0 && !unsure && (
        <CalmLine>{t("TellCalm")}</CalmLine>
      )}
      {needs.length > 0 && (
        <Group strong title={allRead ? waiting : interpolate(t("TellAtLeast"), { waiting })}>
          {rows(needs)}
        </Group>
      )}
      {rest.length > 0 && (old ? <ul className="border-t">{rows(rest)}</ul> : <Group title={t("TellInform")}>{rows(rest)}</Group>)}
      {allRead &&
        results.length === 0 &&
        (about !== "" ? (
          <Empty title={t("TellNoneAbout")} />
        ) : old ? (
          <Empty title={t("TellOldNone")} />
        ) : (
          <Empty title={t("TellNone")} note={t("TellNoneNote")} />
        ))}
      {(status === "CanLoadMore" || status === "LoadingMore") && (
        <button
          type="button"
          disabled={status === "LoadingMore"}
          onClick={() => loadMore(PAGE_SIZE)}
          className={cn(outlineButton, "w-full")}
        >
          {t("TellMore")}
        </button>
      )}
      {asking && (
        <WorkDialog
          title={t("TellClearTitle")}
          note={
            <>
              {readButWaiting > 0 && counted({ t, locale }, "TellClearSome", readButWaiting)}{" "}
              {!allRead && t("TellClearUnseen")}
            </>
          }
          ok={t("TellClearOk")}
          onSubmit={changes.clearRead}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  );
}
