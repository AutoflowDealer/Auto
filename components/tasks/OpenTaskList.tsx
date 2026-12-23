import { useState } from "react";
import type { usePaginatedQuery } from "convex/react";
import { outlineButton } from "@/components/page-kit/styles";
import { counted } from "@/components/dashboard/showroom/wording";
import { useTableControls } from "@/hooks/useTableControls";
import { cn } from "@/lib/utils";
import { PrintTasks } from "./PrintTasks";
import { pressed } from "./TaskBoard";
import { NativeSelect } from "./TaskFields";
import { OpenTaskRow, TaskGroups, type RowContext } from "./TaskList";
import { groupTasks, type DueSummary, type Task } from "./taskDays";
import type { Scope } from "./taskWords";

/** How many open tasks each read brings. */
export const PAGE_SIZE = 100;

type Only = "all" | "late" | "urgent";

/** The list, with ways to narrow it. Narrowing reads every open task first, so what it finds is all there is. */
export function OpenTaskList({ rows, status, loadMore, due, scope, context }: {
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
  const shown = matching.filter(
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
