"use client";
import Link from "next/link";
import { Fragment, useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { outlineButton } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import type { Task, TaskGroup } from "./taskDays";
import { dayText, timeText, type Said } from "./taskWords";
import type { OpenDialog, TaskAccess, TaskAction } from "./useTaskQueue";

export type RowContext = Readonly<{
  orgId: string;
  said: Said;
  access: TaskAccess;
  /** Rows of more than one person say whose each one is. */
  named: boolean;
  open: (dialog: OpenDialog) => void;
}>;

const METHOD = { PHONE: "WorkByPhone", EMAIL: "WorkByEmail", FAX: "WorkByFax" } as const;

/** What is known, in one line. An unknown fact leaves no gap. */
export function Facts({ facts }: Readonly<{ facts: ReactNode[] }>) {
  return facts.filter(Boolean).map((fact, index) => (
    <Fragment key={index}>
      {index > 0 && " · "}
      {fact}
    </Fragment>
  ));
}

/** The text opens what else can be done; the one usual answer stays beside it. */
function Row({ task, context, facts, mark, main, children }: Readonly<{
  task: Task;
  context: RowContext;
  facts: ReactNode[];
  /** How it ended, for a finished one. */
  mark?: ReactNode;
  main?: { action: TaskAction; label: string };
  children: ReactNode;
}>) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li className="border-b py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="group flex min-h-11 min-w-0 flex-[1_1_180px] items-start gap-2 rounded-lg text-start [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--show-accent-text)"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-bold group-hover:underline">
              <bdi>{task.title}</bdi>
            </span>
            <span className="block text-sm text-muted-foreground">
              <Facts
                facts={[
                  mark,
                  context.named && <b className="text-foreground"><bdi>{task.assigneeName}</bdi></b>,
                  ...facts,
                  task.customerName && <bdi>{task.customerName}</bdi>,
                  task.vehicleName && <bdi>{task.vehicleName}</bdi>,
                ]}
              />
            </span>
            {task.description && (
              <span className="block text-sm text-muted-foreground">
                <bdi>{task.description}</bdi>
              </span>
            )}
          </span>
          <ChevronDown
            aria-hidden
            className={cn("mt-1 size-5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")}
          />
        </button>
        {main && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`${main.label}: ${task.title}`}
            onClick={() => context.open({ kind: main.action, task })}
            className={outlineButton}
          >
            {main.label}
          </button>
        )}
      </div>
      <div id={id} hidden={!open} className="pb-2 pt-3">
        {open && children}
      </div>
    </li>
  );
}

export function LastNote({ note, t, className }: Readonly<{ note: string; t: Said["t"]; className?: string }>) {
  const [before, after] = t("WorkLastNote").split("{note}");
  return (
    <p className={className}>
      {before}
      <bdi>{note}</bdi>
      {after}
    </p>
  );
}

function Details({ task, context, actions }: {
  task: Task;
  context: RowContext;
  actions: readonly (readonly [action: TaskAction, label: string, allowed: boolean])[];
}) {
  const { orgId, said, access, open } = context;
  const { t } = said;
  const method = task.communicationMethod && t(METHOD[task.communicationMethod]);
  return (
    <>
      {task.statusNote && <LastNote note={task.statusNote} t={t} className="mb-3" />}
      {method && <p className="mb-3">{method}</p>}
      <div className="flex flex-wrap gap-2.5">
        {access.customers && task.customerId && task.customerName && (
          <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "contact", task })} className={outlineButton}>
            {t("WorkContact")}
          </button>
        )}
        {task.canOpenLead && task.leadId && (
          <Link prefetch={false} href={`/${orgId}/leads/${task.leadId}`} className={outlineButton}>
            {t("WorkOpenLead")}
          </Link>
        )}
        {actions.map(
          ([action, label, allowed]) =>
            allowed && (
              <button key={action} type="button" aria-haspopup="dialog" onClick={() => open({ kind: action, task })} className={outlineButton}>
                {t(label)}
              </button>
            ),
        )}
      </div>
    </>
  );
}

export function OpenTaskRow({ task, context, dated }: Readonly<{ task: Task; context: RowContext; dated: boolean }>) {
  const { said, access } = context;
  const { t } = said;
  return (
    <Row
      task={task}
      context={context}
      facts={[
        dated && dayText(said, task.dueDate),
        timeText(said, task.dueDate),
        task.priority === "HIGH" && <b className="text-(--show-accent-text)">{t("WorkUrgent")}</b>,
      ]}
      main={access.edit ? { action: "done", label: t("WorkDone") } : undefined}
    >
      <Details
        task={task}
        context={context}
        actions={[
          ["move", "WorkMove", access.edit && said.timeZone !== null],
          ["edit", "WorkEdit", access.edit],
          ["drop", "WorkDrop", access.edit],
          ["history", "WorkHistory", true],
          ["delete", "WorkDelete", access.remove],
        ]}
      />
    </Row>
  );
}

export function FinishedTaskRow({ task, context }: Readonly<{ task: Task; context: RowContext }>) {
  const { said, access } = context;
  const { t } = said;
  const done = task.status === "COMPLETED";
  return (
    <Row
      task={task}
      context={context}
      mark={
        <b className={done ? "text-[#2c664c] dark:text-[#93d3b2]" : "text-foreground"}>{t(done ? "WorkDone" : "WorkDropped")}</b>
      }
      facts={[task.closedAt !== undefined && dayText(said, task.closedAt)]}
    >
      <Details
        task={task}
        context={context}
        actions={[
          ["reopen", "WorkReopen", access.edit],
          ["history", "WorkHistory", true],
          ["delete", "WorkDelete", access.remove],
        ]}
      />
    </Row>
  );
}

const GROUP_NAMES = {
  late: "WorkLate",
  today: "WorkToday",
  tomorrow: "WorkTomorrow",
  week: "WorkWithinWeek",
  later: "WorkLater",
} as const satisfies Record<TaskGroup["key"], string>;

/** Open tasks by day. While something narrows the list, a day counts the rows shown and not the server's total. */
export function TaskGroups({ groups, narrowed, context }: Readonly<{
  groups: readonly TaskGroup[];
  narrowed: boolean;
  context: RowContext;
}>) {
  const { t } = context.said;
  return groups.map(({ key, total, rows }) => {
    const count = narrowed ? { count: rows.length, capped: false } : total;
    return (
      <section key={key} aria-labelledby={`work-${key}`}>
        <h3 id={`work-${key}`} className="flex items-baseline gap-2.5 border-b pb-2 pt-6 text-[1.0625rem] font-extrabold">
          {t(GROUP_NAMES[key])}{" "}
          <span className="text-[0.9375rem] font-medium text-muted-foreground">
            {count.capped ? interpolate(t("WorkAtLeast"), { tasks: count.count }) : count.count}
          </span>
        </h3>
        <ul>
          {rows.map((task) => (
            <OpenTaskRow key={task._id} task={task} context={context} dated={key !== "today" && key !== "tomorrow"} />
          ))}
        </ul>
      </section>
    );
  });
}
