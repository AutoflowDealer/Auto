"use client";
import { useState } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { CustomerDetailsDialog } from "@/components/customers/CustomerDetailsDialog";
import { ChoiceField, NoteField, WhenFields } from "./TaskFields";
import { TaskDialog } from "./TaskDialog";
import { TaskHistoryDialog } from "./TaskHistoryDialog";
import { WorkDialog } from "./WorkDialog";
import { daysLater, firstInstantOf, instantOf, wallTimeOf, type Task } from "./taskDays";
import { Facts } from "./TaskList";
import { dayText, timeText, whenProblem, type Said } from "./taskWords";
import type { OpenDialog, TaskAccess, useTaskChanges } from "./useTaskQueue";

type Changes = ReturnType<typeof useTaskChanges>;
type ChangeProps = Readonly<{ task: Task; said: Said; changes: Changes; onClose: () => void }>;

function About({ task, said }: { task: Task; said: Said }) {
  return (
    <>
      <bdi className="block font-bold">{task.title}</bdi>
      <span className="text-sm text-muted-foreground">
        <Facts facts={[<bdi key="who">{task.assigneeName}</bdi>, dayText(said, task.dueDate), timeText(said, task.dueDate)]} />
      </span>
    </>
  );
}

const FOLLOW_UP_DAYS = { no: null, tomorrow: 1, week: 7 } as const;

function DoneDialog({ task, said, changes, onClose, canFollowUp }: ChangeProps & { canFollowUp: boolean }) {
  const { t, timeZone } = said;
  const [note, setNote] = useState("");
  const [followUp, setFollowUp] = useState<keyof typeof FOLLOW_UP_DAYS>("no");
  function submit() {
    const days = FOLLOW_UP_DAYS[followUp];
    if (days === null || !timeZone) return changes.finish(task, note.trim(), null);
    // Counted from today, at the time of day this task had.
    const at = { date: wallTimeOf(Date.now(), timeZone).date, time: wallTimeOf(task.dueDate, timeZone).time };
    return changes.finish(task, note.trim(), firstInstantOf(daysLater(at, days), timeZone));
  }
  return (
    <WorkDialog title={t("WorkDoneTitle")} about={<About task={task} said={said} />} ok={t("WorkDone")} onSubmit={submit} onClose={onClose}>
      <NoteField optional label={t("WorkWhatHappened")} value={note} onChange={setNote} />
      {canFollowUp && (
        <ChoiceField
          wide
          label={t("WorkFollow")}
          value={followUp}
          onChange={setFollowUp}
          options={[
            ["no", t("WorkNo")],
            ["tomorrow", t("WorkTomorrow")],
            ["week", t("WorkFollowWeek")],
          ]}
        />
      )}
    </WorkDialog>
  );
}

/** Another time for an open task, with why; or a finished one goes back on the list, at its own time or another. */
function WhenDialog({ task, said, timeZone, changes, onClose, reopen }: ChangeProps & { timeZone: string; reopen: boolean }) {
  const { t } = said;
  const [own] = useState(() => wallTimeOf(task.dueDate, timeZone));
  const [when, setWhen] = useState(own);
  const [why, setWhy] = useState("");
  const [tried, setTried] = useState(false);
  const kept = when.date === own.date && when.time === own.time;
  const at = kept ? task.dueDate : instantOf(when, timeZone);
  const noReason = !reopen && !why.trim();
  async function submit() {
    setTried(true);
    if (at === null || noReason) return false;
    return reopen ? changes.reopen(task, kept ? undefined : at) : changes.move(task, at, why.trim());
  }
  return (
    <WorkDialog
      title={t(reopen ? "WorkReopenTitle" : "WorkMove")}
      about={<About task={task} said={said} />}
      note={reopen ? t("WorkReopenNote") : undefined}
      ok={t(reopen ? "WorkReopenOk" : "WorkMoveOk")}
      onSubmit={submit}
      onClose={onClose}
    >
      <WhenFields value={when} onChange={setWhen} error={tried && at === null ? whenProblem(said, when) : undefined} />
      {!reopen && (
        <NoteField label={t("WorkWhy")} value={why} onChange={setWhy} error={tried && noReason ? t("WorkNeedWhy") : undefined} />
      )}
    </WorkDialog>
  );
}

function DropDialog({ task, said, changes, onClose }: ChangeProps) {
  const { t } = said;
  const [why, setWhy] = useState("");
  const [tried, setTried] = useState(false);
  async function submit() {
    setTried(true);
    return why.trim() ? changes.drop(task, why.trim()) : false;
  }
  return (
    <WorkDialog
      title={t("WorkDropTitle")}
      about={<About task={task} said={said} />}
      note={t("WorkDropNote")}
      ok={t("WorkDropOk")}
      onSubmit={submit}
      onClose={onClose}
    >
      <NoteField label={t("WorkWhy")} value={why} onChange={setWhy} error={tried && !why.trim() ? t("WorkNeedWhy") : undefined} />
    </WorkDialog>
  );
}

/** The one open dialog. Each kind is only for someone who may do it, whatever opened it. */
export function TaskDialogs({ dialog, orgId, me, said, access, changes, onClose }: Readonly<{
  dialog: OpenDialog;
  orgId: Id<"organizations">;
  me: Id<"users">;
  said: Said;
  access: TaskAccess;
  changes: Changes;
  onClose: () => void;
}>) {
  const { t, timeZone } = said;
  if (dialog.kind === "create" || dialog.kind === "edit") {
    const task = dialog.kind === "edit" ? dialog.task : undefined;
    // A new task needs a day and a time, and those need the dealership's clock.
    if (task ? !access.edit : !access.create || !timeZone) return null;
    return (
      <TaskDialog
        orgId={orgId}
        task={task}
        me={me}
        timeZone={timeZone}
        access={access}
        onAdd={changes.add}
        onEdit={changes.edit}
        onClose={onClose}
      />
    );
  }
  const { kind, task } = dialog;
  const shared = { task, said, changes, onClose };
  if (kind === "history") return <TaskHistoryDialog orgId={orgId} task={task} said={said} onClose={onClose} />;
  if (kind === "contact")
    return access.customers ? (
      <CustomerDetailsDialog taskContext={task.title} customerId={task.customerId ?? null} open onOpenChange={onClose} />
    ) : null;
  if (kind === "delete")
    return access.remove ? (
      <WorkDialog
        title={t("WorkDeleteTitle")}
        about={<About task={task} said={said} />}
        note={t("WorkDeleteNote")}
        ok={t("WorkDelete")}
        onSubmit={() => changes.remove(task)}
        onClose={onClose}
      />
    ) : null;
  if (!access.edit) return null;
  if (kind === "done") return <DoneDialog {...shared} canFollowUp={access.create && timeZone !== null} />;
  if (kind === "drop") return <DropDialog {...shared} />;
  return timeZone && <WhenDialog {...shared} timeZone={timeZone} reopen={kind === "reopen"} />;
}
