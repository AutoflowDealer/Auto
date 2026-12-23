"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { usePaginatedQuery } from "convex/react";
import { ChevronDown } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { counted, weekday } from "@/components/dashboard/showroom/wording";
import { useTableControls } from "@/hooks/useTableControls";
import { cn } from "@/lib/utils";
import { PrintTasks } from "./PrintTasks";
import { NativeSelect } from "./TaskFields";
import { FinishedTaskRow,OpenTaskRow, TaskGroups, type RowContext } from "./TaskList";
import { groupTasks, type DueSummary, type Task } from "./taskDays";
import { dayText, headline, tasksText, type Said, type Scope } from "./taskWords";
import { useDueSummary, useFinishedTasks, useTimeZoneAlone } from "./useTaskReads";

const PAGE_SIZE = 100;
const quietLink =
  "inline-flex min-h-11 items-center text-muted-foreground underline decoration-(--show-pill) underline-offset-4 hover:text-foreground";
const pressed = "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)";

export type BoardProps = Readonly<{
  orgId: Id<"organizations">;
  me: Id<"users">;
  scope: Scope;
  onScope: (scope: Scope) => void;
  context: Omit<RowContext, "named" | "said">;
  /** The words and the dealership's clock: the one this board's read said, or else one known from elsewhere. */
  say: (timeZone: string | null, dayStart?: number) => Said;
  /** The dealership's settings, which may say the clock, are not here yet. */
  settingsComing: boolean;
  /** Keeps a clock a read said, for when the other board's read fails. */
  onTimeZone: (timeZone: string) => void;
  /** The open dialog, on the same clock as the page it was opened from. */
  dialogs: (said: Said) => ReactNode;
}>;

function useKeptTimeZone(timeZone: string | null, onTimeZone: BoardProps["onTimeZone"]) {
  useEffect(() => {
    if (timeZone) onTimeZone(timeZone);
  }, [timeZone, onTimeZone]);
}

function ScopeSwitch({ scope, onScope, t }: Pick<BoardProps, "scope" | "onScope"> & Pick<Said, "t">) {
  return (
    <div role="group" aria-label={t("WorkWhose")} className="flex flex-wrap gap-2">
      {(["mine", "team"] as const).map((one) => (
        <button
          key={one}
          type="button"
          aria-pressed={scope === one}
          onClick={() => onScope(one)}
          className={cn(outlineButton, pressed)}
        >
          {t(one === "mine" ? "WorkMine" : "WorkTeam")}
        </button>
      ))}
    </div>
  );
}

function BoardSkeleton({ label }: Readonly<{ label: string }>) {
  return (
    <div className="space-y-7">
      <p role="status" className="sr-only">
        {label}
      </p>
      <div aria-hidden className={cn(panel, "space-y-4 px-[18px] py-[22px] @min-[640px]:p-8")}>
        <div className={cn(skeletonBar, "h-5 w-1/3")} />
        <div className={cn(skeletonBar, "h-9 w-4/5")} />
        <div className={cn(skeletonBar, "h-5 w-1/2")} />
        <div className={cn(skeletonBar, "h-11 w-40")} />
      </div>
      <div aria-hidden>
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex items-center justify-between gap-6 border-t py-4">
            <div className="flex-1 space-y-2">
              <div className={cn(skeletonBar, "h-5 w-1/2")} />
              <div className={cn(skeletonBar, "h-4 w-1/3")} />
            </div>
            <div className={cn(skeletonBar, "h-11 w-24")} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Today and the six days after it. A phone keeps the rest of the week closed under one line. */
function Week({ due: { days, timeZone }, said }: { due: DueSummary; said: Said }) {
  const { t, locale } = said;
  const name = (start: number, index: number) => (index === 0 ? t("WorkToday") : weekday(locale, start, timeZone));
  const what = (day: DueSummary["days"][number]) => (day.count === 0 ? t("WorkFree") : tasksText(said, "WorkTasks", day));
  const ahead = days.slice(1).reduce(
    (sum, day) => ({ count: sum.count + day.count, capped: sum.capped || day.capped }),
    { count: 0, capped: false },
  );
  return (
    <>
      <ol aria-label={t("WorkWeek")} className="mt-6 hidden grid-cols-7 gap-2 @min-[720px]:grid">
        {days.map((day, index) => (
          <li
            key={day.start}
            className={cn(
              "min-w-0 rounded-[14px] border px-2 py-2.5 text-center text-sm leading-[1.45] [overflow-wrap:anywhere]",
              index === 0 && day.count > 0 && "border-transparent bg-(--show-cash) text-(--show-page) [&_small]:text-(--show-cash-soft)",
              index > 0 && (day.count > 0 ? "bg-(--show-page)" : "border-dashed text-muted-foreground"),
              index === 0 && day.count === 0 && "border-transparent bg-[#eaf3ee] text-[#2c664c] dark:bg-[#1a2b22] dark:text-[#93d3b2]",
            )}
          >
            <b className="block text-base">{name(day.start, index)}</b>
            <small className="block text-sm">{dayText(said, day.start)}</small>
            <small className="block text-sm">{what(day)}</small>
          </li>
        ))}
      </ol>
      <details className="group mt-5 border-t @min-[720px]:hidden">
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-2.5 pt-2 focus-visible:outline-2 focus-visible:outline-(--show-accent-text) [&::-webkit-details-marker]:hidden">
          <b>{t("WorkSeeWeek")}</b>
          <span className="text-sm text-muted-foreground">{what({ start: 0, ...ahead })}</span>
          <ChevronDown aria-hidden className="ms-auto size-5 text-muted-foreground group-open:rotate-180" />
        </summary>
        <dl>
          {days.slice(1).map((day, index) => (
            <div key={day.start} className="flex justify-between gap-3 border-t py-2">
              <dt>
                {name(day.start, index + 1)} {dayText(said, day.start)}
              </dt>
              <dd className={day.count > 0 ? "font-bold" : "text-muted-foreground"}>{what(day)}</dd>
            </div>
          ))}
        </dl>
      </details>
    </>
  );
}

/** What is needed now, whose turn it is, and the one task to start with. */
function Status({ due, first, scope, onScope, context }: {
  due: DueSummary;
  first: Task | undefined;
  scope: Scope;
  onScope: (scope: Scope) => void;
  context: RowContext;
}) {
  const { said, access, open, orgId } = context;
  const { t } = said;
  const { turn, calm, none, sentence, values } = headline(said, scope, due, first);
  const facts = first && [first.customerName, first.vehicleName, first.description].filter(Boolean);
  return (
    <StatusPanel id="work-status" turn={turn} calm={calm} sentence={sentence} values={values}>
      {!calm && first && (
        <div className="[overflow-wrap:anywhere]">
          <p className="text-lg font-bold">
            <bdi>{first.title}</bdi>
          </p>
          {facts?.map((fact) => (
            <p key={fact} className="text-[0.9375rem] text-muted-foreground">
              <bdi>{fact}</bdi>
            </p>
          ))}
          <div className="mt-4 flex flex-wrap gap-2.5">
            {access.edit && (
              <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "done", task: first })} className={mainButton}>
                {t("WorkMarkDone")}
              </button>
            )}
            {first.canOpenLead && first.leadId ? (
              <Link prefetch={false} href={`/${orgId}/leads/${first.leadId}`} className={outlineButton}>
                {t("WorkOpenLead")}
              </Link>
            ) : (
              access.customers &&
              first.customerId &&
              first.customerName && (
                <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "contact", task: first })} className={outlineButton}>
                  {t("WorkContact")}
                </button>
              )
            )}
          </div>
        </div>
      )}
      {!none ? (
        <Week due={due} said={said} />
      ) : (
        <>
          {access.create && <p className="text-muted-foreground">{t("WorkNoneNote")}</p>}
          {scope === "mine" && (
            <button type="button" onClick={() => onScope("team")} className={cn(outlineButton, "mt-4")}>
              {t("WorkSeeTeam")}
            </button>
          )}
        </>
      )}
    </StatusPanel>
  );
}

type Only = "all" | "late" | "urgent";

/** The list, with ways to narrow it. Narrowing reads every open task first, so what it finds is all there is. */
function OpenList({ rows, status, loadMore, due, scope, context }: {
  rows: Task[];
  status: ReturnType<typeof usePaginatedQuery>["status"];
  loadMore: (count: number) => void;
  due: DueSummary | null;
  scope: Scope;
  context: RowContext;
}) {
  const { said } = context;
  const { t } = said;
  const lateEnd = due?.days[0].start;
  const [chosen, setOnly] = useState<Only>("all");
  // Without today's start nothing says what is late, so that choice waits until it is there again.
  const only = chosen === "late" && lateEnd === undefined ? "all" : chosen;
  const [person, setPerson] = useState("");
  const { search, setSearch, rows: matching = [], isAutoLoading } = useTableControls<Task>({
    data: rows,
    searchFields: (task) => [
      task.title,
      task.description,
      task.customerName,
      task.vehicleName,
      task.assigneeName,
      task.statusNote,
    ],
    pagination: { status, loadMore, batchSize: PAGE_SIZE, exhaustWhen: only !== "all" || person !== "" },
  });
  const people = [...new Map(rows.map((task) => [task.assignedTo as string, task.assigneeName] as const))];
  const shown =matching.filter(
    (task) =>
      (person === "" || task.assignedTo === person) &&
      (only !== "urgent" || task.priority === "HIGH") &&
      (only !== "late" || lateEnd === undefined || task.dueDate < lateEnd),
  );
  const narrowed = search.trim() !== "" || only !== "all" || person !== "";
  const filters: Only[] = lateEnd === undefined ? ["all", "urgent"] : ["all", "late", "urgent"];
  const label = { all: "WorkAll", late: "WorkLate", urgent: "WorkUrgent" } as const;
  function showAll() {
    setSearch("");
    setOnly("all");
    setPerson("");
  }
  return (
    <section aria-labelledby="work-list">
      <h2 id="work-list" className="sr-only">
        {t("WorkAllOpen")}
      </h2>
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          type="search"
          aria-label={t("WorkSearch")}
          placeholder={t("WorkSearch")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="min-h-11 min-w-0 flex-[1_1_230px] rounded-full border border-input bg-(--show-page) px-[18px] py-1.5 placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[640px]:max-w-[340px]"
        />
        <div role="group" aria-label={t("WorkShow")} className="flex flex-wrap gap-2">
          {filters.map((one) => (
            <button
              key={one}
              type="button"
              aria-pressed={only === one}
              onClick={() => setOnly(one)}
              className={cn(outlineButton, pressed, "px-4")}
            >
              {t(label[one])}
            </button>
          ))}
        </div>
        {scope === "team" && people.length > 1 && (
          <NativeSelect
            aria-label={t("WorkWhoDoes")}
            value={person}
            onChange={setPerson}
            options={[["", t("WorkEveryone")], ...people]}
            className="min-h-11 w-full max-w-56 rounded-full border border-(--show-pill) bg-(--show-page) ps-4 py-1 font-bold focus-visible:outline-2 focus-visible:outline-(--show-accent-text) dark:[color-scheme:dark]"
          />
        )}
        <div className="ms-auto">
          {shown.length > 0 && said.timeZone && (
            <PrintTasks tasks={shown} heading={t("Tasks")} partial={status !== "Exhausted"} said={said} />
          )}
        </div>
      </div>
      <div role="status" className="text-muted-foreground">
        {narrowed && <p className="pt-4">{isAutoLoading ? t("WorkFinding") : counted(said, "WorkFound", shown.length)}</p>}
      </div>
      {narrowed && !isAutoLoading && shown.length === 0 && (
        <button type="button" onClick={showAll} className={cn(outlineButton, "mt-3")}>
          {t("WorkShowAll")}
        </button>
      )}
      {due ? (
        <TaskGroups groups={groupTasks(shown, due)} narrowed={narrowed} context={context} />
      ) : (
        <ul className="mt-5 border-t">
          {shown.map((task) => (
            <OpenTaskRow key={task._id} task={task} context={context} dated />
          ))}
        </ul>
      )}
      {!isAutoLoading && status !== "Exhausted" && (
        <button
          type="button"
          disabled={status !== "CanLoadMore"}
          onClick={() => loadMore(PAGE_SIZE)}
          className={cn(outlineButton, "mt-4 w-full")}
        >
          {t("WorkMore")}
        </button>
      )}
    </section>
  );
}

/** Open tasks: what is needed now, then every one of them by day. */
export function OpenTasks({ orgId, me, scope, onScope, context: given, say, settingsComing, onTimeZone, dialogs }: BoardProps) {
  const assignedTo = scope === "mine" ? me : undefined;
  const { read: due, timeZone } = useDueSummary({ orgId, assignedTo });
  const clockMissing = due.state === "failed" && !settingsComing && say(timeZone).timeZone === null;
  const askedAlone = useTimeZoneAlone(orgId, me, clockMissing);
  useKeptTimeZone(timeZone ?? askedAlone, onTimeZone);
  const { results, status, loadMore } = usePaginatedQuery(
    api.tasks.list,
    { orgId, assignedTo, status: "PENDING", byDue: true },
    { initialNumItems: PAGE_SIZE },
  );
  const known = due.state === "ready" ? due.data : null;
  const said = say(timeZone, known?.days[0].start);
  const { t } = said;
  const allRead = status === "Exhausted";
  const context: RowContext = { ...given, said, named: scope === "team" };
  const loading = status === "LoadingFirstPage" || due.state === "loading";
  const first = results[0];
  const waiting = known !== null && known.late.count + known.days[0].count > 0;
  return (
    <PageFrame className="space-y-6">
      <PageHead
        title={t("Tasks")}
        note={t(scope === "mine" ? "WorkIntroMine" : "WorkIntroTeam")}
        action={
          given.access.create &&
          said.timeZone && (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => given.open({ kind: "create" })}
              // One main button on the page: the first task's, while there is one to do.
              className={!loading && !(waiting && given.access.edit) ? mainButton : outlineButton}
            >
              {t("WorkNew")}
            </button>
          )
        }
      />
      <ScopeSwitch scope={scope} onScope={onScope} t={t} />
      {loading ? (
        <BoardSkeleton label={t("WorkLoading")} />
      ) : (
        <>
          {/* That a day is free is said only once the whole list was read. */}
          {known &&
            (allRead || waiting ? (
              <Status due={known} first={first} scope={scope} onScope={onScope} context={context} />
            ) : (
              <StatusPanel id="work-status" sentence={t("WorkHeadUnread")}>
                <p className="text-muted-foreground">{t("WorkUnreadNote")}</p>
              </StatusPanel>
            ))}
          {due.state === "refreshing" && (
            <StatusPanel id="work-status" sentence={t("WorkHeadRefreshing")}>
              {first && <p className="text-muted-foreground">{t("WorkUnknownNote")}</p>}
            </StatusPanel>
          )}
          {due.state === "failed" && (
            <StatusPanel id="work-status" turn={t("WorkTurnUnknown")} sentence={t("WorkHeadUnknown")}>
              {first && <p className="text-muted-foreground">{t("WorkUnknownNote")}</p>}
              <button type="button" onClick={due.retry} className={cn(outlineButton, "mt-4")}>
                {t("WorkRetry")}
              </button>
            </StatusPanel>
          )}
          {(first || !allRead) && (
            <OpenList
              key={scope}
              rows={results}
              status={status}
              loadMore={loadMore}
              due={known}
              scope={scope}
              context={context}
            />
          )}
        </>
      )}
      <p>
        <Link prefetch={false} href={`/${orgId}/tasks?view=done`} className={quietLink}>
          {t("WorkSeeFinished")}
        </Link>
      </p>
      {dialogs(said)}
    </PageFrame>
  );
}

/** Tasks finished or dropped lately, each with its day, and the way to put one back. */
export function FinishedTasks({ orgId, me, scope, onScope, context: given, say, onTimeZone, dialogs }: BoardProps) {
  const { read, timeZone } = useFinishedTasks({ orgId, assignedTo: scope === "mine" ? me : undefined });
  useKeptTimeZone(timeZone, onTimeZone);
  const said = say(timeZone);
  const { t } = said;
  const context: RowContext = { ...given, said, named: scope === "team" };
  return (
    <PageFrame className="space-y-6">
      <div>
        <Link prefetch={false} href={`/${orgId}/tasks`} className={quietLink}>
          {t("WorkBackToTasks")}
        </Link>
        <PageHead title={t("WorkFinishedTitle")} note={t("WorkFinishedNote")} />
      </div>
      <ScopeSwitch scope={scope} onScope={onScope} t={t} />
      {read.state === "loading" && <BoardSkeleton label={t("WorkLoading")} />}
      {read.state === "failed" && <LoadFailure said={said} onRetry={read.retry} />}
      {read.state === "ready" && (
        <section aria-labelledby="work-finished">
          <h2 id="work-finished" className="sr-only">
            {t("WorkFinishedTitle")}
          </h2>
          {read.data.rows.length === 0 ? (
            <p className={cn(panel, "px-[18px] py-[22px] font-bold @min-[640px]:px-8")}>{t("WorkFinishedNone")}</p>
          ) : (
            <ul className="border-t">
              {read.data.rows.map((task) => (
                <FinishedTaskRow key={task._id} task={task} context={context} />
              ))}
            </ul>
          )}
          {read.data.capped && <p className="mt-3 text-muted-foreground">{t("WorkFinishedCapped")}</p>}
        </section>
      )}
      {dialogs(said)}
    </PageFrame>
  );
}

/** Nothing was read: said so, never shown as an empty list. */
export function LoadFailure({ said: { t }, onRetry }: Readonly<{ said: Pick<Said, "t">; onRetry: () => void }>) {
  return (
    <div role="alert" className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
      <p className="text-lg font-bold">{t("WorkFailed")}</p>
      <button type="button" onClick={onRetry} className={cn(outlineButton, "mt-4")}>
        {t("WorkRetry")}
      </button>
    </div>
  );
}
