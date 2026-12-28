import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import type { Said } from "../page/said";
import { week, whoseCheque, type ChequeRow, type ChequesView, type Day } from "./chequesView";

function DayBox({ day: { name, state, words }, isToday, said: { t } }: Readonly<{ day: Day; isToday: boolean; said: Said }>) {
  return (
    <li
      data-day={state}
      className={cn(
        "min-w-0 rounded-[14px] border px-2 py-2.5 text-center text-[0.9375rem] leading-snug [overflow-wrap:anywhere]",
        state === "some" ? "border-(--show-accent) bg-(--show-page)" : "border-dashed border-(--show-pill) text-muted-foreground",
      )}
    >
      <span className="block font-bold">{isToday ? t("ChequesToday") : name}</span>{" "}
      <span className={cn("block", state === "some" && "font-extrabold")}>{words}</span>
    </li>
  );
}

/** The one answer at the top: how many cheques we hold, which of them go to the bank today, and the week ahead. */
export function ChequesNow({ view, said, onDeposit }: Readonly<{
  view: ChequesView;
  said: Said;
  /** Absent for someone who may look but not record. */
  onDeposit?: (cheque: ChequeRow) => void;
}>) {
  const { t } = said;
  if (view.state === "loading")
    return (
      <div role="status" className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
        <span className="sr-only">{view.sentence}</span>
        <div aria-hidden className="space-y-5">
          <div className={cn(skeletonBar, "h-5 w-1/4")} />
          <div className={cn(skeletonBar, "h-9 w-4/5")} />
          <div className={cn(skeletonBar, "h-4 w-3/5")} />
        </div>
      </div>
    );
  const first = view.state === "ready" ? view.first : undefined;
  const hasWeek = view.state === "ready" && view.held.rows.length > 0;
  return (
    <StatusPanel id="cheques-status" turn={view.turn} calm={view.calm} sentence={view.sentence} values={view.values}>
      {hasWeek && (
        <ul aria-label={t("ChequesWeek")} className="grid grid-cols-2 gap-2 @min-[480px]:grid-cols-4 @min-[900px]:grid-cols-7">
          {week(said, view.held).map((day, index) => (
            <DayBox key={day.key} day={day} isToday={index === 0} said={said} />
          ))}
        </ul>
      )}
      {view.notes.map((note) => (
        <p key={note} className={cn("max-w-[68ch]", hasWeek && "mt-4", view.calm ? "text-lg" : "font-bold text-(--show-amber-text)")}>
          {note}
        </p>
      ))}
      <div className="mt-5 flex flex-wrap gap-2.5 empty:hidden">
        {first && onDeposit && (
          <button type="button" aria-haspopup="dialog" onClick={() => onDeposit(first)} className={mainButton}>
            {interpolate(t("ChequesStart"), { name: whoseCheque(said, first) })}
          </button>
        )}
        {view.state === "unread" && (
          <button type="button" onClick={view.retry} className={outlineButton}>
            {t("WorkRetry")}
          </button>
        )}
      </div>
    </StatusPanel>
  );
}
