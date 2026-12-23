"use client";
import { useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { toast } from "@/components/ui/sonner";
import { outlineButton } from "@/components/page-kit/styles";
import { LastNote } from "./TaskList";
import type { Task } from "./taskDays";
import { dayText, timeText, type Said } from "./taskWords";

/** On paper: this list alone, black on white, whatever the page looks like. */
const PAPER =
  "@media print{body>:not(#tasks-print){display:none!important}html,body{overflow:visible!important;height:auto!important;background:white!important}#tasks-print{display:block!important;color:black}#tasks-print li{break-inside:avoid}}";

/** Prints the tasks as they are listed now. `partial` when the screen shows only some of them. */
export function PrintTasks({ tasks, heading, partial, said }: Readonly<{
  tasks: readonly Task[];
  heading: string;
  partial: boolean;
  said: Said;
}>) {
  const { t, locale } = said;
  const [printing, setPrinting] = useState(false);
  async function print() {
    try {
      flushSync(() => setPrinting(true));
      await document.fonts.ready;
      window.print();
    } catch (error) {
      console.error(error);
      toast.error(t("WorkPrintFailed"));
    } finally {
      setPrinting(false);
    }
  }
  return (
    <>
      <button type="button" disabled={printing} onClick={print} className={outlineButton}>
        {t("WorkPrint")}
      </button>
      {printing &&
        createPortal(
          <div id="tasks-print" className="hidden font-cairo" dir={locale === "ar" ? "rtl" : "ltr"}>
            <style>{PAPER}</style>
            <h1 className="text-xl font-bold">{heading}</h1>
            <p>
              {dayText(said, said.today)}
              {partial && ` · ${t("WorkPrintPart")}`}
            </p>
            <ol className="mt-4 border-t">
              {tasks.map((task) => (
                <li key={task._id} className="border-b py-2 text-sm [overflow-wrap:anywhere]">
                  <strong>
                    <bdi>{task.title}</bdi>
                  </strong>
                  <p>
                    {dayText(said, task.dueDate)} · {timeText(said, task.dueDate)} · <bdi>{task.assigneeName}</bdi>
                    {task.customerName && (
                      <>
                        {" · "}
                        <bdi>{task.customerName}</bdi>
                      </>
                    )}
                    {task.vehicleName && (
                      <>
                        {" · "}
                        <bdi>{task.vehicleName}</bdi>
                      </>
                    )}
                    {task.priority === "HIGH" && ` · ${t("WorkUrgent")}`}
                  </p>
                  {task.description && (
                    <p>
                      <bdi>{task.description}</bdi>
                    </p>
                  )}
                  {task.statusNote && <LastNote note={task.statusNote} t={t} />}
                </li>
              ))}
            </ol>
          </div>,
          document.body,
        )}
    </>
  );
}
