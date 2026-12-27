/** The top of the page: how much there is and where, and moving it. */
import type { ReactNode } from "react";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { MinorAmount } from "../page/MoneyLine";
import type { Said } from "../page/said";
import type { CashView, Place } from "./cashView";

/** More places than this are read faster in the list under the panel. */
const MOST_BARS = 6;

type Bar = Readonly<{ key: string; name: string; box: boolean; amount: { minor: number; currency: string } }>;

/** The places above zero, whose bars can be compared: at least two, and all in one currency. */
function barsOf(places: readonly Place[]): Bar[] {
  const bars = places.flatMap(({ key, name, amount, bank }) =>
    amount !== null && amount !== "hidden" && amount.minor > 0 ? [{ key, name, box: !bank, amount }] : [],
  );
  const oneCurrency = new Set(bars.map(({ amount }) => amount.currency)).size === 1;
  return oneCurrency && bars.length > 1 && bars.length <= MOST_BARS ? bars : [];
}

function PlaceBars({ bars, said }: Readonly<{ bars: readonly Bar[]; said: Said }>) {
  const longest = Math.max(...bars.map(({ amount }) => amount.minor));
  return (
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-y-3 @min-[640px]:grid-cols-[minmax(0,auto)_minmax(8rem,1fr)_auto] @min-[640px]:gap-x-6">
      {bars.map(({ key, name, box, amount }) => (
        <li
          key={key}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 [overflow-wrap:anywhere] @min-[640px]:col-span-full @min-[640px]:grid @min-[640px]:grid-cols-subgrid @min-[640px]:gap-x-6"
        >
          <bdi>{name}</bdi>
          <div aria-hidden className="order-last w-full @min-[640px]:order-none">
            <div
              className={cn("h-2.5 min-w-1 rounded-[5px] @min-[640px]:h-3.5", box ? "bg-(--show-accent)" : "bg-[#2c664c] dark:bg-[#93d3b2]")}
              style={{ width: `${(amount.minor / longest) * 100}%` }}
            />
          </div>
          <span className="ms-auto text-end font-bold">
            <MinorAmount amount={amount} said={said} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function words(view: CashView, adds: boolean): Readonly<{ sentence: string; values?: Readonly<Record<string, string>>; note?: string | null }> {
  switch (view.state) {
    case "loading":
      return { sentence: "CashPageReading" };
    case "failed":
      return { sentence: "CashPageUnread" };
    case "empty":
      return adds ? { sentence: "CashPageStart", note: "CashPageStartNote" } : { sentence: "CashPageNoBank" };
    case "ready":
      return view;
  }
}

export function CashNow({ view, said, adds, onRetry, children }: Readonly<{
  view: CashView;
  said: Said;
  /** This person can add the first bank. */
  adds: boolean;
  onRetry: () => void;
  /** The buttons. They keep one place through every state, so a window opened from one outlives the reads. */
  children: ReactNode;
}>) {
  const { t } = said;
  const { sentence, values, note } = words(view, adds);
  return (
    <StatusPanel id="cash-status" turn={view.state === "empty" && adds ? t("CashPageStartTurn") : undefined} sentence={t(sentence)} values={values}>
      <div role="status" className="empty:hidden">
        {view.state === "loading" && (
          <div aria-hidden className="space-y-4">
            <div className={cn(skeletonBar, "h-4 w-4/5")} />
            <div className={cn(skeletonBar, "h-4 w-3/5")} />
          </div>
        )}
      </div>
      {note && <p className="mb-4 text-muted-foreground">{t(note)}</p>}
      {view.state === "ready" && <PlaceBars bars={barsOf(view.places)} said={said} />}
      <div className="mt-6 flex flex-wrap gap-2.5 empty:hidden">
        {children}
        {view.state === "failed" && (
          <button type="button" onClick={onRetry} className={outlineButton}>
            {t("WorkRetry")}
          </button>
        )}
      </div>
    </StatusPanel>
  );
}
