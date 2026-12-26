"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
function Entry({ page, item }: Readonly<{ page: Page; item: Decided }>) {
  const [open, setOpen] = useState(false);
  const head = <Head say={page.say} item={item} />;
  const more = Boolean(item.reason?.trim() || item.withheld) || factsOf(page.say, item, ALL_THERE.data).length > 0;
  if (!more) return <li className="flex border-b px-1 py-3 pe-9">{head}</li>;
  return (
    <li className="border-b">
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

/** One page's answers under their days. `under` is the day that the list above already ended with. */
function Days({ page, items, under }: Readonly<{ page: Page; items: readonly Decided[]; under?: string }>) {
  const { say, now } = page;
  const days: { name: string; items: Decided[] }[] = [];
  for (const item of items) {
    const name = dayNamed(say, item.decidedAt, now);
    const last = days.at(-1);
    if (last?.name === name) last.items.push(item);
    else days.push({ name, items: [item] });
  }
  return days.map(({ name, items: answers }) => (
    <div key={name}>
      {name !== under && <h3 className="border-b pb-2 pt-3 text-muted-foreground">{name}</h3>}
      <ul>
        {answers.map((item) => (
          <Entry key={rowOf(item)} page={page} item={item} />
        ))}
      </ul>
    </div>
  ));
}

/**
 * What a page lacks, and the way to ask it again. Both stay while the answer is on its way; the button then says so,
 * and does nothing more.
 */
function Notice({ say, part }: Readonly<{ say: Say; part: HistoryPage }>) {
  const { lacks, asking, retry } = part;
  if (lacks === "nothing") return null;
  const failed = lacks === "everything";
  return (
    <div role={failed ? "alert" : "status"} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <p className="min-w-0 font-bold text-(--show-amber-text)">
        {failed ? say.t("ApvPastFailed") : withValues(say.t("ApvPastUnread"), { kinds: kindsNamed(say, lacks) })}
      </p>
      <button type="button" aria-disabled={asking} onClick={asking ? undefined : retry} className={quietWhileAsking}>
        {say.t(asking ? "ApvPastLoading" : "WorkRetry")}
      </button>
    </div>
  );
}

/**
 * One page's place in the list. The button that asked for the page can be gone when the answer comes; focus is then
 * lost, and goes to the page that came, of several to the one asked for last. Focus that the person moved elsewhere stays there, and one who had none
 * gets none.
 */
function Place({ asking, children }: Readonly<{ asking: boolean; children: ReactNode }>) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!asking) return;
    const here = place.current;
    const hadFocus = document.activeElement !== document.body;
    return () => {
      if (hadFocus && document.activeElement === document.body) here?.focus({ preventScroll: true });
    };
  }, [asking]);
  return (
    <div ref={place} tabIndex={-1} className="outline-none">
      {children}
    </div>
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
  const { pages, end, loading, newer, wanted, older } = useDecidedPages(orgId);
  const [pressed, setPressed] = useState(false);
  // A deal can be confirmed again under the same id, and then it was asked for again, later: both times the server's.
  const askedAt = new Map(pages.flatMap(({ items }) => items.map((item) => [rowOf(item), item.askedAt] as const)));
  const yours = receipts.filter(({ item }) => (askedAt.get(rowOf(item)) ?? -Infinity) < item.askedAt);
  const lastDays = pages.map(({ items }) => (items.length > 0 ? dayNamed(say, items[items.length - 1].decidedAt, now) : undefined));
  const said = saidOf({ pages, end, loading }, pressed);
  // What this person decided just now stands above, so beside it the list does not say that there is nothing.
  const words = said === null || (said.key === "ApvPastNone" && yours.length > 0) ? "" : t(said.key);
  const places = pages.map((part, index) => (
    <Place key={part.key} asking={part.asking && (wanted ?? part.key) === part.key}>
      <Days page={page} items={part.items} under={lastDays.slice(0, index).findLast(Boolean)} />
      <Notice say={say} part={part} />
    </Place>
  ));
  // In the same list, so that the page that comes takes the place of its own bars.
  if (loading !== null)
    places.push(
      <Place key={loading} asking={wanted === loading}>
        <Skeleton />
      </Place>,
    );
  const showOlder = () => {
    setPressed(true);
    older();
  };
  return (
    <>
      {yours.length > 0 && <Yours page={page} receipts={yours} />}
      <p role="status" className={newer ? "py-2 text-muted-foreground" : "sr-only"}>
        {newer && t("ApvPastNewer")}
      </p>
      <div>{places}</div>
      <p role="status" className={cn((words === "" || said?.heard) && "sr-only")}>
        {words}
      </p>
      {end === "more" && (
        // It stays where it is while an older page is on its way, so that focus is not lost.
        <button type="button" aria-disabled={loading !== null} onClick={loading === null ? showOlder : undefined} className={quietWhileAsking}>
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
