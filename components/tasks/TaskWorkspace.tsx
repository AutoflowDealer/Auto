"use client";
import Link from "next/link";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { OpenTaskList, PAGE_SIZE } from "./OpenTaskList";
import { BoardSkeleton, LoadFailure, quietLink, ScopeSwitch, useKeptTimeZone, type BoardProps } from "./TaskBoard";
import { FinishedTaskRow, type RowContext } from "./TaskList";
import { TaskStatus } from "./TaskStatus";
import { useDueSummary, useFinishedTasks, useTimeZoneAlone } from "./useTaskReads";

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
              <TaskStatus due={known} first={first} scope={scope} onScope={onScope} context={context} />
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
            <OpenTaskList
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
