"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { howLong } from "@/components/leads/leadView";
import { CarShape, carShapeFor, PersonShape } from "@/components/page-kit/CarShape";
import { StatusPanel, withValues } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import type { Ask } from "./MarketRow";
import { carOf, carWords, type MarketRow } from "./marketRows";
import { nameOf, statusOf, together } from "./rowWords";

/** People drawn over the sentence's count. The list below has everyone. */
const DRAWN = 5;

/** How many wait, who is first, and one button that answers them. */
export function MarketTop({ waiting, whole, repliesPaused, said, onAsk }: Readonly<{
  /** Whoever waits, in the order they are answered. */
  waiting: readonly MarketRow[];
  /** Both lists were read to their end. Only then is a count the count, and "nobody" an answer. */
  whole: boolean;
  repliesPaused: boolean;
  said: Wording & { now: number };
  onAsk: (row: MarketRow, ask: Ask) => void;
}>) {
  const { t, now } = said;
  const first = waiting.find(row => !repliesPaused || row.kind === "trade");
  if (waiting.length === 0)
    return (
      <StatusPanel id="market-now" calm={whole} turn={t(whole ? "SoukTurnCalm" : "SoukTurnUnsure")} sentence={t(whole ? "SoukHeadNone" : "SoukHeadNoneShown")}>
        {null}
      </StatusPanel>
    );
  const oldest = Math.min(...waiting.map((row) => row.cameAt));
  const name = first ? nameOf(first, t) : "";
  return (
    <StatusPanel
      id="market-now"
      turn={first ? withValues(t("SoukTurnFirst"), { name, what: statusOf(first, t).text }) : t("SoukTurnPaused")}
      sentence={counted(said, whole ? "SoukHeadWaiting" : "SoukHeadFloor", waiting.length, { time: howLong(said, oldest, now) })}
    >
      {first && <button type="button" aria-haspopup="dialog" onClick={() => onAsk(first, first.kind === "buyer" ? "reply" : "offer")} className={mainButton}>
        <span>{withValues(t(first.kind === "buyer" ? "SoukAnswerName" : "SoukOfferName"), { name })}</span>
      </button>}
      <ul className="mt-6 hidden gap-5 [--car-surface:var(--show-panel)] @min-[640px]:grid @min-[640px]:grid-cols-5">
        {waiting.slice(0, DRAWN).map((row) => (
          <li key={row.key} className="min-w-0 [overflow-wrap:anywhere]">
            <span aria-hidden className="mb-1.5 flex items-end gap-3">
              <PersonShape tone="accent" />
              <span className="w-14">
                <CarShape shape={carShapeFor(carOf(row))} tone="sold" />
              </span>
            </span>
            <b className="block"><bdi>{nameOf(row, t)}</bdi></b>
            <span className="block text-[0.9375rem] leading-snug text-muted-foreground">
              {together([row.kind === "buyer" ? row.request.buyerCity.trim() : "", carWords(row, t)], said.locale)}
            </span>
            <span className="block text-[0.9375rem] leading-snug text-muted-foreground">{statusOf(row, t).text}</span>
          </li>
        ))}
      </ul>
    </StatusPanel>
  );
}

/** Something the reader must know before trusting the list, in amber, and what can be done about it. */
export function MarketNotice({ text, children }: Readonly<{ text: string; children?: ReactNode }>) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 rounded-[18px] bg-[#fdf3e1] px-5 py-4 dark:bg-[#33260f]">
      <p className="min-w-0 flex-[1_1_16rem] font-bold text-(--show-amber-text)">{text}</p>
      {children}
    </div>
  );
}

/** Nobody asked for anything yet. Said only once both lists were read. */
export function MarketEmpty({ settingsHref }: Readonly<{ settingsHref: string | null }>) {
  const { t } = useLanguage();
  return (
    <section className={cn(panel, "flex flex-col items-center px-[18px] py-10 text-center @min-[640px]:px-8")}>
      <span aria-hidden className="mb-3 w-20">
        <CarShape shape="mini" tone="outline" />
      </span>
      <h2 className="text-balance text-[1.375rem] font-extrabold leading-[1.35]">{t("SoukEmpty")}</h2>
      <p data-testid="market-empty" className="mt-1 max-w-[30rem] text-pretty">{t("SoukEmptyNote")}</p>
      {settingsHref && (
        <Link href={settingsHref} className={cn(outlineButton, "mt-5")}>
          {t("SoukSettings")}
        </Link>
      )}
    </section>
  );
}

/** The page while it loads: what is needed, then rows. */
export function MarketBones() {
  const { t } = useLanguage();
  return (
    <>
      <p role="status" className="sr-only">{t("SoukWait")}</p>
      <div aria-hidden className={cn(panel, "space-y-4 px-[18px] py-[22px] @min-[640px]:p-8")}>
        <div className={cn(skeletonBar, "h-5 w-1/3")} />
        <div className={cn(skeletonBar, "h-9 w-4/5")} />
        <div className={cn(skeletonBar, "h-11 w-40")} />
      </div>
      <div aria-hidden className="border-t">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex min-h-16 items-center gap-6 border-b px-1 py-3">
            <div className={cn(skeletonBar, "h-5 w-2/5")} />
            <div className={cn(skeletonBar, "ms-auto h-4 w-24")} />
          </div>
        ))}
      </div>
    </>
  );
}
