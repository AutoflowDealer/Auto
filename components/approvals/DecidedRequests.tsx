"use client";
import { useState, type ReactNode } from "react";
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
import { useDecidedPages, type HistoryPart } from "./useDecidedPages";
import type { Decisions } from "./useDecisions";

/** The history has everything it shows; what is left out of a waiting request is not read for it. */
const ALL_THERE = { state: "ready", data: {} } as const;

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

function Notice({ say, role, retry, children }: Readonly<{ say: Say; role: "alert" | "status"; retry: () => void; children: ReactNode }>) {
  return (
    <div role={role} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <p className="min-w-0 font-bold text-(--show-amber-text)">{children}</p>
      <button type="button" onClick={retry} className={outlineButton}>
        {say.t("WorkRetry")}
      </button>
    </div>
  );
}

function PartOf({ page, part, under }: Readonly<{ page: Page; part: HistoryPart; under?: string }>) {
  const { say } = page;
  if (part.kind === "items") return <Days page={page} items={part.items} under={under} />;
  if (part.kind === "loading")
    return (
      <div role="status" className="space-y-3 py-3">
        <span className="sr-only">{say.t("ApvPastLoading")}</span>
        <span aria-hidden className={cn(skeletonBar, "block h-4 w-2/3")} />
        <span aria-hidden className={cn(skeletonBar, "block h-4 w-1/3")} />
      </div>
    );
  if (part.kind === "failed")
    return (
      <Notice say={say} role="alert" retry={part.retry}>
        {say.t("ApvPastFailed")}
      </Notice>
    );
  return (
    <Notice say={say} role="status" retry={part.retry}>
      {withValues(say.t("ApvPastUnread"), { kinds: kindsNamed(say, part.kinds) })}
    </Notice>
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

/** The pages of the history, read from the moment this is on screen. */
function History({ page, receipts }: Readonly<{ page: Page; receipts: Receipts }>) {
  const { say, now, orgId } = page;
  const { t } = say;
  const { parts, end, older } = useDecidedPages(orgId);
  const listed = new Set(parts.flatMap((part) => (part.kind === "items" ? part.items.map(rowOf) : [])));
  const yours = receipts.filter(({ item }) => !listed.has(rowOf(item)));
  const last = parts.at(-1);
  // The button stays where it is while an older page is on its way, so that focus is not lost.
  const asking = end === null && last?.kind === "loading" && last.page > 0;
  const lastDays = parts.map((part) => (part.kind === "items" ? dayNamed(say, part.items[part.items.length - 1].decidedAt, now) : undefined));
  return (
    <>
      {yours.length > 0 && <Yours page={page} receipts={yours} />}
      <div>
        {parts.map((part, index) => (
          <PartOf key={`${part.page}:${part.kind}`} page={page} part={part} under={lastDays.slice(0, index).findLast(Boolean)} />
        ))}
      </div>
      {parts.length === 0 && end === "more" && <p>{t("ApvPastNoneYet")}</p>}
      {parts.length === 0 && end === "whole" && yours.length === 0 && <p>{t("ApvPastNone")}</p>}
      {(end === "more" || asking) && (
        <button type="button" aria-disabled={asking} onClick={asking ? undefined : older} className={cn(outlineButton, "aria-disabled:opacity-60")}>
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
