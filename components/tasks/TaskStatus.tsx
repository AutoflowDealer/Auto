import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { weekday } from "@/components/dashboard/showroom/wording";
import { cn } from "@/lib/utils";
import type { RowContext } from "./TaskList";
import type { DueSummary, Task } from "./taskDays";
import { dayText, headline, tasksText, type Said, type Scope } from "./taskWords";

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
export function TaskStatus({ due, first, scope, onScope, context }: {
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
