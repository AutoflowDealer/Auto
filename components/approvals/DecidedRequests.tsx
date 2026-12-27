"use client";
import { useCallback, useLayoutEffect, useRef, useState, type FocusEvent, type MouseEvent, type ReactNode, type RefCallback } from "react";
import { ChevronDown } from "lucide-react";
import { counted, dayAndMonth, weekday } from "@/components/dashboard/showroom/wording";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { withValues } from "@/components/page-kit/StatusPanel";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { When } from "@/components/page-kit/When";
import { daysLater, wallTimeOf } from "@/components/tasks/taskDays";
import { cn } from "@/lib/utils";
import { keyOf, type Decided } from "./approvalItems";
import { rowOf } from "./decidedPages";
import { RequestFacts, SaidText, type Page } from "./RequestParts";
import { factsOf, kindsNamed, questionOf, type Say } from "./requestWords";
import { useDecidedPages, type HistoryPage } from "./useDecidedPages";
import type { Decisions } from "./useDecisions";

/** The history has everything it shows; what is left out of a waiting request is not read for it. */
const ALL_THERE = { state: "ready", data: {} } as const;
const quietWhileAsking = cn(outlineButton, "aria-disabled:opacity-60");

/** A day on the dealership's calendar: "Today", "Saturday 19 December", with the year when it is another one. */
function dayNamed({ t, locale, timeZone }: Say, at: number, now: number): string {
  const day = wallTimeOf(at, timeZone);
  const today = wallTimeOf(now, timeZone);
  if (day.date === today.date) return t("MessagesToday");
  if (daysLater(day, 1).date === today.date) return t("TalkYesterday");
  const year = day.date.slice(0, 4);
  const name = `${weekday(locale, at, timeZone)} ${dayAndMonth(locale, at, timeZone)}`;
  return year === today.date.slice(0, 4) ? name : `${name} ${year}`;
}

/** What was asked, the answer in words, and who stands behind both. */
function Head({ say, item }: Readonly<{ say: Say; item: Decided }>) {
  const { t, timeZone } = say;
  const { outcome } = item;
  const [decider, asker, note] = [item.decidedByName?.trim(), item.askedByName?.trim(), item.decisionNote?.trim()];
  return (
    <span className="block min-w-0 flex-1 [overflow-wrap:anywhere]">
      <span className="grid gap-x-6 @min-[640px]:grid-cols-[minmax(0,1fr)_20rem]">
        <span className="font-bold">
          <SaidText said={questionOf(say, item)} />
        </span>
        <span>
          <span className="block">
            {decider ? withValues(t(`ApvWasBy_${outcome}`), { name: decider }) : `${t(`ApvWas_${outcome}`)} · ${t("ApvPastNoDecider")}`}
            {" · "}
            <time dateTime={new Date(item.decidedAt).toISOString()}>
              <bdi>{wallTimeOf(item.decidedAt, timeZone).time}</bdi>
            </time>
          </span>
          <span className="block text-muted-foreground">
            {asker ? withValues(t("ApvPastAsker"), { name: asker }) : t("ApvPastNoAsker")}
          </span>
        </span>
      </span>
      {note && (
        <span className="mt-1 block whitespace-pre-wrap">
          <span className="text-muted-foreground">{t("ApvPastNote")} </span>
          <bdi>{note}</bdi>
        </span>
      )}
    </span>
  );
}

/** One answered request. Its figures open under it; nothing here can be answered again. */
function Entry({ page, item, pageKey }: Readonly<{ page: Page; item: Decided; pageKey?: string }>) {
  const [open, setOpen] = useState(false);
  const head = <Head say={page.say} item={item} />;
  const more = Boolean(item.reason?.trim() || item.withheld) || factsOf(page.say, item, ALL_THERE.data).length > 0;
  const focusTarget = { "data-history-page": pageKey, tabIndex: pageKey === undefined ? undefined : -1 };
  if (!more) return <li {...focusTarget} className="flex border-b px-1 py-3 pe-9">{head}</li>;
  return (
    <li {...focusTarget} className="border-b">
      <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="group/request">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-lg px-1 py-3 focus-visible:outline-2 focus-visible:outline-(--show-accent-text) [&::-webkit-details-marker]:hidden">
          {head}
          <ChevronDown
            aria-hidden
            className="size-5 shrink-0 text-muted-foreground transition-transform group-open/request:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        {open && (
          <div className="px-1 pb-5 pt-1">
            <RequestFacts page={page} item={item} rest={ALL_THERE} />
          </div>
        )}
      </details>
    </li>
  );
}

/**
 * What a page lacks, and the way to ask it again. Both stay while the answer is on its way; the button then says so,
 * and does nothing more.
 */
function Notice({ say, part, onRetry, onBlur, triggerRef }: Readonly<{
  say: Say;
  part: HistoryPage;
  onRetry: (event: MouseEvent<HTMLButtonElement>, part: HistoryPage) => void;
  onBlur: (event: FocusEvent<HTMLButtonElement>) => void;
  triggerRef: RefCallback<HTMLButtonElement>;
}>) {
  const { lacks, asking } = part;
  if (lacks === "nothing") return null;
  const failed = lacks === "everything";
  return (
    <li data-history-page={part.key} tabIndex={-1}>
      <div role={failed ? "alert" : "status"} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
        <p className="min-w-0 font-bold text-(--show-amber-text)">
          {failed ? say.t("ApvPastFailed") : withValues(say.t("ApvPastUnread"), { kinds: kindsNamed(say, lacks) })}
        </p>
        <button
          ref={triggerRef}
          type="button"
          aria-disabled={asking}
          onClick={asking ? undefined : (event) => onRetry(event, part)}
          onBlur={onBlur}
          className={quietWhileAsking}
        >
          {say.t(asking ? "ApvPastLoading" : "WorkRetry")}
        </button>
      </div>
    </li>
  );
}

function Skeleton() {
  return (
    <div aria-hidden className="space-y-3 py-3">
      <span className={cn(skeletonBar, "block h-4 w-2/3")} />
      <span className={cn(skeletonBar, "block h-4 w-1/3")} />
    </div>
  );
}

type Receipts = Decisions["receipts"];

/** What this person answered since the page opened and the history does not show, or not yet. */
function Yours({ page: { say, now }, receipts }: Readonly<{ page: Page; receipts: Receipts }>) {
  const { t } = say;
  return (
    <div data-testid="approvals-decided">
      <h3 className="font-bold">{t("ApvPastYours")}</h3>
      <p className="text-muted-foreground">{t("ApvPastYoursNote")}</p>
      <ul className="mt-2 divide-y border-y">
        {receipts.map(({ item, status, at, note }) => (
          <li key={keyOf(item)} className="px-1 py-3">
            <p className="font-bold">
              <SaidText said={questionOf(say, item)} />
            </p>
            <p>
              {t(status === "APPROVED" ? "ApvWas_APPROVED" : "ApvWas_REFUSED")}
              {" · "}
              <When at={at} now={now} />
            </p>
            {note && (
              <p className="whitespace-pre-wrap">
                <span className="text-muted-foreground">{t("ApvPastNote")} </span>
                <bdi>{note}</bdi>
              </p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

type Pages = Pick<ReturnType<typeof useDecidedPages>, "pages" | "end" | "loading">;

/**
 * The line at the foot, also for a screen reader: what is on its way, that there is nothing, and what "Show older"
 * (`pressed`) brought. A line that repeats what is plain to see is `heard` only. A page that lacks something says
 * so itself.
 */
function saidOf({ pages, end, loading }: Pages, pressed: boolean): { key: string; heard?: boolean } | null {
  if (loading !== null) return { key: "ApvPastLoading", heard: true };
  const whole = pages.every(({ lacks }) => lacks === "nothing");
  if (whole && pages.every(({ items }) => items.length === 0)) return { key: end === "more" ? "ApvPastNoneYet" : "ApvPastNone" };
  if (!pressed || end === null) return null;
  if (end === "whole" && whole) return { key: "ApvPastEnd" };
  if (pages[pages.length - 1].items.length > 0) return { key: "ApvPastAdded", heard: true };
  return end === "more" ? { key: "ApvPastAddedNone" } : null;
}

/** The pages of the history, read from the moment this is on screen. */
function History({ page, receipts }: Readonly<{ page: Page; receipts: Receipts }>) {
  const { say, now, orgId } = page;
  const { t } = say;
  const { pages, end, loading, newer, older } = useDecidedPages(orgId);
  const [pressed, setPressed] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const focusRequest = useRef<{ trigger: HTMLButtonElement; pageKey: string; detaching?: boolean } | null>(null);
  const trackTrigger = useCallback((node: HTMLButtonElement | null) => {
    if (!node) return;
    return () => {
      const request = focusRequest.current;
      if (request?.trigger === node) request.detaching = true;
    };
  }, []);
  useLayoutEffect(() => {
    const request = focusRequest.current;
    if (!request || request.trigger.isConnected) return;
    focusRequest.current = null;
    if (document.activeElement !== document.body) return;
    const target = list.current?.querySelector<HTMLElement>(`[data-history-page="${request.pageKey}"]`);
    (target ?? list.current)?.focus({ preventScroll: true });
  });
  function rememberFocus(event: MouseEvent<HTMLButtonElement>, pageKey: string | undefined) {
    const trigger = event.currentTarget;
    focusRequest.current = pageKey !== undefined && document.activeElement === trigger ? { trigger, pageKey } : null;
  }
  function cancelFocusOnMove(event: FocusEvent<HTMLButtonElement>) {
    const request = focusRequest.current;
    // Some browsers blur a focused button as React removes it. Only an earlier blur cancels the handoff.
    if (request?.trigger === event.currentTarget && !request.detaching) focusRequest.current = null;
  }
  function retry(event: MouseEvent<HTMLButtonElement>, part: HistoryPage) {
    rememberFocus(event, part.key);
    part.retry();
  }
  // A deal can be confirmed again under the same id, and then it was asked for again, later: both times the server's.
  const askedAt = new Map(pages.flatMap(({ items }) => items.map((item) => [rowOf(item), item.askedAt] as const)));
  const yours = receipts.filter(({ item }) => (askedAt.get(rowOf(item)) ?? -Infinity) < item.askedAt);
  const said = saidOf({ pages, end, loading }, pressed);
  // What this person decided just now stands above, so beside it the list does not say that there is nothing.
  const words = said === null || (said.key === "ApvPastNone" && yours.length > 0) ? "" : t(said.key);
  // Every decision keeps the same list parent and key when a page is filled or removed.
  const entries: ReactNode[] = [];
  let lastDay: string | undefined;
  for (const part of pages) {
    for (const [index, item] of part.items.entries()) {
      const day = dayNamed(say, item.decidedAt, now);
      if (day !== lastDay) {
        entries.push(
          <li key={`day:${day}`} role="presentation">
            <h3 className="border-b pb-2 pt-3 text-muted-foreground">{day}</h3>
          </li>,
        );
        lastDay = day;
      }
      entries.push(
        <Entry
          key={rowOf(item)}
          page={page}
          item={item}
          pageKey={index === 0 && part.lacks === "nothing" ? part.key : undefined}
        />,
      );
    }
    if (part.lacks !== "nothing") {
      entries.push(<Notice key={part.key} say={say} part={part} onRetry={retry} onBlur={cancelFocusOnMove} triggerRef={trackTrigger} />);
    }
  }
  const showOlder = (event: MouseEvent<HTMLButtonElement>) => {
    setPressed(true);
    rememberFocus(event, older());
  };
  return (
    <>
      {yours.length > 0 && <Yours page={page} receipts={yours} />}
      <p role="status" className={newer ? "py-2 text-muted-foreground" : "sr-only"}>
        {newer && t("ApvPastUpdating")}
      </p>
      <ul ref={list} tabIndex={-1} aria-label={t("ApvPast")}>
        {entries}
        {loading !== null && <li aria-hidden><Skeleton /></li>}
      </ul>
      <p role="status" className={cn((words === "" || said?.heard) && "sr-only")}>
        {words}
      </p>
      {end === "more" && (
        // It stays where it is while an older page is on its way, so that focus is not lost.
        <button
          ref={trackTrigger}
          type="button"
          aria-disabled={loading !== null}
          onClick={loading === null ? showOlder : undefined}
          onBlur={cancelFocusOnMove}
          className={quietWhileAsking}
        >
          {t("ApvPastOlder")}
        </button>
      )}
    </>
  );
}

/**
 * The decided requests, closed at the foot of the page: nothing is read until someone opens it. Of what was
 * answered in this visit the closed row gives the number.
 */
export function DecidedRequests({ page, receipts }: Readonly<{ page: Page; receipts: Receipts }>) {
  const { say, orgId } = page;
  const summary = receipts.length > 0 ? counted(say, "ApvPastCount", receipts.length) : say.t("ApvPastHint");
  return (
    <ClosedRow title={say.t("ApvPast")} summary={summary}>
      <History key={orgId} page={page} receipts={receipts} />
    </ClosedRow>
  );
}
