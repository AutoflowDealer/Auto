"use client";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { OptionalWidgetBoundary } from "@/components/layout/OptionalWidgetBoundary";
import { skeletonBar } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { Facts } from "./TaskList";
import type { Task } from "./taskDays";
import { dayText, logText, timeText, type Said } from "./taskWords";
import { WorkDialog } from "./WorkDialog";

function History({ orgId, task, said }: { orgId: Id<"organizations">; task: Task; said: Said }) {
  const { t } = said;
  const history = useQuery(api.tasks.getHistory, { orgId, taskId: task._id });
  if (history === undefined)
    return (
      <div role="status" className="space-y-3">
        <span className="sr-only">{t("Loading")}</span>
        <div className={cn(skeletonBar, "h-5 w-2/3")} />
        <div className={cn(skeletonBar, "h-4 w-1/3")} />
      </div>
    );
  if (history.length === 0) return <p>{t("WorkHistoryNone")}</p>;
  return (
    <ol className="border-t">
      {history.map((entry) => {
        const { done, changes } = logText(t, entry);
        return (
          <li key={entry._id} className="border-b py-3">
            <p className="font-bold">{done}</p>
            {changes.map((change) => (
              <p key={change}>{change}</p>
            ))}
            {entry.note && (
              <p>
                <bdi>{entry.note}</bdi>
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              <Facts facts={[<bdi key="who">{entry.userName}</bdi>, dayText(said, entry._creationTime), timeText(said, entry._creationTime)]} />
            </p>
          </li>
        );
      })}
    </ol>
  );
}

/** Who did what to a task, newest first. */
export function TaskHistoryDialog({ orgId, task, said, onClose }: Readonly<{
  orgId: Id<"organizations">;
  task: Task;
  said: Said;
  onClose: () => void;
}>) {
  return (
    <WorkDialog title={said.t("WorkHistory")} about={<bdi className="font-bold">{task.title}</bdi>} onClose={onClose}>
      <OptionalWidgetBoundary widget="task-history" fallback={<p role="alert">{said.t("WorkHistoryFailed")}</p>}>
        <History orgId={orgId} task={task} said={said} />
      </OptionalWidgetBoundary>
    </WorkDialog>
  );
}
