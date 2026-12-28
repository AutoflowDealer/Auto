import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import type { Said } from "../page/said";
import type { DuesView, Person } from "./duesView";
import { personName } from "./PersonRow";
import type { Owing } from "./useDuesReads";

/**
 * How much of the whole is late. Only for a whole that was read in full: a part of one has no known share. The two
 * figures are in the sentence over it, so the words beside the colours carry none.
 */
function Split({ owing: { amount, late }, asking, said: { t } }: Readonly<{ owing: Owing; asking: boolean; said: Said }>) {
  if (late <= 0 || late >= amount) return null;
  return (
    <div data-split className="max-w-[720px]">
      <div aria-hidden className="flex h-4 gap-0.5 overflow-hidden rounded-full">
        <span className="min-w-2 bg-(--show-accent)" style={{ width: `${(late / amount) * 100}%` }} />
        <span className="min-w-2 flex-1 bg-(--show-past)" />
      </div>
      <p className="mt-2.5 flex flex-wrap gap-x-6 text-[0.9375rem] text-muted-foreground">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="size-2.5 rounded-full bg-(--show-accent)" />
          {t("DuesBarLate")}
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="size-2.5 rounded-full bg-(--show-past)" />
          {t(asking ? "DuesShow_unknown" : "DuesBarNext")}
        </span>
      </p>
    </div>
  );
}

/** The one answer at the top: what customers owe us, how much of it is late, and whom to start with. */
export function DuesNow({ view, said, onStart }: Readonly<{ view: DuesView; said: Said; onStart: (person: Person) => void }>) {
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
  // The server gives the most late first.
  const first = view.state === "owed" ? view.owing.top.find(({ late }) => late > 0) : undefined;
  return (
    <StatusPanel id="dues-status" turn={view.turn} calm={view.calm} sentence={view.sentence} values={view.values}>
      {view.state === "owed" && view.owing.complete && <Split owing={view.owing} asking={view.asking} said={said} />}
      {view.note && (
        <p className={cn("max-w-[68ch]", view.state === "owed" ? "font-bold text-(--show-amber-text)" : "text-lg")}>{view.note}</p>
      )}
      <div className="mt-5 flex flex-wrap gap-2.5 empty:hidden">
        {first && (
          <button type="button" onClick={() => onStart(first)} className={mainButton}>
            {interpolate(t("DuesStart"), { name: personName(said, first) })}
          </button>
        )}
        {view.state === "unread" && view.retry && (
          <button type="button" onClick={view.retry} className={outlineButton}>
            {t("WorkRetry")}
          </button>
        )}
      </div>
    </StatusPanel>
  );
}
